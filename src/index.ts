import { createOrcaHub, type OrcaHubOptions } from './hub.ts'
import { registerEmbeddedSkill } from './embedded-skill.ts'
import { resolveStatePath } from './bindings.ts'
import type { DsBotMountOptions } from './dsbot-plugin.ts'
import { createDshOrcaTool } from './tools.ts'
import { createMessageReturnWatcher } from './message-return-watcher.ts'
import { createReturnLedger } from './return-ledger.ts'
import { deliverBuiltinWake } from './return-wake.ts'
import { dirname, join } from 'node:path'
import { spawn as nodeSpawn } from 'node:child_process'
import { isRecord } from './errors.ts'

/** Orca 的 delivery.payload 是 JSON 字符串（不是对象）——解析后再取 dispatchId。 */
function deliveryPayloadRecord(value: unknown): Record<string, unknown> | undefined {
  if (isRecord(value)) return value
  if (typeof value !== 'string' || value.trim() === '') return undefined
  try { const parsed: unknown = JSON.parse(value); return isRecord(parsed) ? parsed : undefined } catch { return undefined }
}

export const name = 'dsh-orca-hub'

export interface MessageReturnConfig {
  /** W2689: default true (out-of-box) — absence of messageReturn enables the watcher with defaults; explicit false opts out. */
  enabled?: boolean
  /** Run ids to watch from the start (additional runs can be started via the hub). */
  runs?: Array<{ runId: string; mailbox?: string; runtimeId?: string }>
  /** Delivery callback (e.g. the host's in-process deliver). May return a Promise; false/throw = keep pending. */
  onDelivery?: (delivery: Record<string, unknown>) => boolean | void | Promise<boolean>
  /** State transitions (running/backoff/reconciled-required/overflow/exited). */
  onReturnState?: (state: Record<string, unknown>) => void
  /** Durable JSONL path; defaults to return-pending.jsonl next to the state file. */
  ledgerFilePath?: string
  /** Watcher tuning passthrough (caps, window, backoff, binary). */
  watcher?: Record<string, unknown>
  /** W2698/W2701: built-in in-process wake (session affinity → agent.followup). Default true; ignored when an explicit onDelivery callback is configured. */
  wake?: boolean
}

export interface DshOrcaHubConfig extends OrcaHubOptions, DsBotMountOptions {
  /** Optional: run entry point used for tests/fakes. */
  registerTool?: (tool: unknown) => unknown
  /** W2330 phase 3 / W2689: message-return wiring. Default ON (out-of-box); set enabled:false to opt out. */
  messageReturn?: MessageReturnConfig
}

export const inject = ['tools']

type HostCtx = {
  tools?: { register?: (tool: unknown) => unknown }
  get?: (name: string) => unknown
  [key: string]: unknown
}

export interface ApplyResult {
  /** True once dsh_orca_hub is registered through ctx.tools.register. */
  dshTool: boolean
  /** True when the message-return wiring was enabled (W2330). */
  messageReturn?: boolean
}

/** Attach the hub to a host context. Returns the dispose function and what was wired. */
export async function attach(host: HostCtx, config: DshOrcaHubConfig = {}): Promise<{ dispose: () => void; result: ApplyResult }> {
  // W2319（用户 18:35 裁定）：单一插件条目。bundle 无条件注册 dsh_orca_hub，
  // 不再走 DS Bot 原生插件注册（dsBotPlugins 注入/registerDsBotPlugin 路径已删，
  // 插件页不再出现「Orca Hub」条目）。编排约定已并入工具描述（tools-actions.ts DESCRIPTION）。
  // The raw dsh_orca_hub tool stays a plain remote control: bindings persist only when
  // statePath is configured here or via ORCA_HUB_STATE_PATH.
  const hub = config.hub ?? createOrcaHub({ ...config, statePath: resolveStatePath(config.statePath) })
  const log = (event: string, detail?: Record<string, unknown>) => {
    if (process.env.DSH_GUARD_HOOK_VERBOSE === '1' || process.env.DSH_ORCA_VERBOSE === '1') console.log('[dsh-orca-hub]', event, detail ? JSON.stringify(detail) : '')
  }
  const disposers: Array<() => void> = []
  const result: ApplyResult = { dshTool: false }

  // Bundled skill: registered through the host's skills registry when present (ctx.get, never a hard inject).
  const disposeEmbeddedSkill = registerEmbeddedSkill(host)
  if (disposeEmbeddedSkill) disposers.push(disposeEmbeddedSkill)

  // W2279: single tool name dsh_orca_hub; W2319: single ENTRY — the bundle-side
  // registration below is unconditional (also visible in DS Bot sessions).
  const toolSpec = createDshOrcaTool({ hub }, undefined)
  const tools = host.tools
  if (tools && typeof tools.register === 'function') {
    // Call as a method: Cordis/tools.register reads this.layers.
    const disposeTool = tools.register(toolSpec)
    if (typeof disposeTool === 'function') disposers.push(disposeTool as () => void)
    result.dshTool = true
  } else if (typeof config.registerTool === 'function') {
    config.registerTool(toolSpec)
    result.dshTool = true
  } else {
    throw new TypeError('dsh-orca-hub requires ctx.tools.register')
  }

  // W2689 (user 09:50): out-of-box ON — absence of messageReturn config now
  // enables the return wiring with defaults; explicit enabled:false opts out.
  const mrEnabled = config.messageReturn?.enabled !== false
  const mrConfig: MessageReturnConfig = config.messageReturn ?? {}
  if (mrEnabled) {
    const mrConfig: MessageReturnConfig = config.messageReturn ?? {}
    const stateFile = resolveStatePath(config.statePath)
    // W2332: no explicit ledger path + no state file → memory-only ledger (never cwd-relative residue).
    const ledgerFilePath = mrConfig.ledgerFilePath ?? (typeof stateFile === 'string' ? join(dirname(stateFile), 'return-pending.jsonl') : undefined)
    const ledger = createReturnLedger({ filePath: ledgerFilePath, log: (event, detail) => log('return-ledger.' + event, detail) })
    // W2698/W2701 (W2693 option A): built-in in-process wake. The bundle is a
    // cordis plugin — attach's host ctx exposes the same primitives ds-bot's
    // deliverWake uses (ctx.get('sessionController').resolveAgent / ctx.get('agents'),
    // then agent.followup(message) → send → inbox.enqueue). Zero new process,
    // zero port, zero extra polling. A wake failure throws into deliver's catch
    // below → ledger.markFailed → the record stays PENDING for return-pending
    // reconciliation; no session affinity → the same ledger-only fallback.
    const builtinWakeEnabled = typeof mrConfig.onDelivery !== 'function' && mrConfig.wake !== false
    const deliver = async (delivery: Record<string, unknown>): Promise<boolean> => {
      const rec = ledger.recordPending(delivery)
      if (rec.status === 'delivered') return true // already delivered — idempotent skip
      // External collaborator result — record on OBSERVING a real worker_done,
      // decoupled from DS Bot wake delivery outcome (even if wake fails below, result observation stands).
      // Deduped by delivery requestId (runtimeId/runId/deliveryId): ledger duplicate guard + writer key.
      if (rec.duplicate !== true && delivery.type === 'worker_done') {
        const runId = typeof delivery.runId === 'string' && delivery.runId !== '' ? delivery.runId : undefined
        const callerSessionId = runId ? hub.wakeTargetSessionFor(runId) : undefined
        const payload = deliveryPayloadRecord(delivery.payload)
        const payloadDispatchId = payload && typeof payload.dispatchId === 'string' && payload.dispatchId !== '' ? payload.dispatchId : undefined
        const dispatchId = payloadDispatchId ?? hub.externalDispatchIdForHandle(typeof delivery.fromHandle === 'string' ? delivery.fromHandle : undefined) ?? hub.externalDispatchIdForRun(runId)
        const workerSessionId = hub.workerSessionForExternal(dispatchId, runId)
        try {
          hub.externalEvents.append({
            source: 'orca-hub',
            type: 'worker-result',
            at: new Date().toISOString(),
            ...(runId !== undefined ? { runId } : {}),
            ...(dispatchId !== undefined ? { dispatchId } : {}),
            ...(workerSessionId !== undefined ? { workerSessionId } : {}),
            ...(callerSessionId !== undefined ? { callerSessionId } : {}),
            ...(typeof delivery.subject === 'string' && delivery.subject !== '' ? { subject: delivery.subject } : {}),
            detail: { deliveryType: 'worker_done' },
          }, 'worker-result:' + rec.requestId)
        } catch { /* external events never break delivery */ }
      }
      let deliverer: ((d: Record<string, unknown>) => boolean | void | Promise<boolean>) | undefined
      if (typeof mrConfig.onDelivery === 'function') deliverer = mrConfig.onDelivery
      else if (builtinWakeEnabled) {
        deliverer = async (d) => {
          // W2703: per-delivery idempotency key (ledger requestId = runtimeId/runId/deliveryId).
          // A delivery whose followup was already enqueued never wakes twice — even if a
          // previous attempt ended with a flush gap or the ledger record was reset to pending.
          const deliveryKey = rec.requestId
          if (hub.returnAffinity.hasWoken(deliveryKey)) return true
          const sessionId = hub.wakeTargetSessionFor(typeof d.runId === 'string' ? d.runId : undefined)
          if (!sessionId) throw new Error('no session affinity (ledger-only)')
          const woke = await deliverBuiltinWake(host, sessionId, d)
          if (!woke.ok) throw new Error(String(woke.reason ?? 'wake failed').slice(0, 200))
          if (woke.flushed === false) log('return.wake.flush-false', { runId: d.runId ?? null, deliveryKey })
          hub.returnAffinity.markWoken(deliveryKey)
          try { hub.returnAffinity.flush() } catch { /* best-effort */ }
          return true
        }
      }
      if (!deliverer) {
        // W2331 blocker 3: YAML config cannot provide functions. Without a
        // deliverer the delivery stays PENDING in the ledger (never lost) —
        // the in-box query/reconciliation path picks it up.
        ledger.markFailed(rec.requestId, 'no deliverer configured (ledger-only sink)')
        return false
      }
      try {
        const ok = await deliverer(delivery) // await Promise results (W2331)
        if (ok) { ledger.markDelivered(rec.requestId); return true }
        ledger.markFailed(rec.requestId, 'deliverer reported failure')
        return false
      } catch (error) {
        ledger.markFailed(rec.requestId, String((error as Error).message).slice(0, 200))
        return false
      }
    }

    const watcher = createMessageReturnWatcher({
      // W2393: the peek/consume --terminal is the hub's coordinator terminal
      // HANDLE, resolved fresh at every launch (a late-appearing autoSender
      // handle is picked up on the next window). W2401: sync value when the
      // cache holds a handle (zero extra CLI); a Promise (liveness-verified
      // re-resolution) only when the cache is empty or was just invalidated.
      terminalHandleProvider: () => {
        const cached = hub.senderHandle
        if (cached) return cached
        return hub.ensureSenderHandle().catch(() => undefined)
      },
      // W2401: a peek window that fails with stable_pane_required means the
      // cached handle died — drop it so the next relaunch re-resolves.
      onTerminalInvalid: () => { hub.invalidateSender() },
      // Injectable spawnFn lives on config.watcher (tests); live default is nodeSpawn.
      spawnFn: typeof mrConfig.watcher?.spawnFn === 'function'
        ? (mrConfig.watcher.spawnFn as (binary: string, args: string[]) => unknown)
        : (binary: string, args: string[]) => nodeSpawn(binary, args, { windowsHide: true, env: process.env, cwd: process.env.ORCA_CWD ?? process.env.USERPROFILE }),
      log: (event, detail) => log(event, detail),
      onDelivery: (delivery) => {
        // Fire-and-forget: the ledger is the state of record — recordPending
        // wrote PENDING first, and deliver() flips it after the await settles.
        void deliver(delivery).catch(() => {})
      },
      onState: (state) => {
        try { mrConfig.onReturnState?.(state) } catch { /* host callback must not break the watcher */ }
        if (state.state === 'reconciled-required') log('return.reconciled-required', state)
      },
      config: {
        binary: (typeof mrConfig.watcher?.binary === 'string' && mrConfig.watcher.binary !== '') ? mrConfig.watcher.binary
          : (typeof config.binary === 'string' && config.binary !== '' ? config.binary
          : undefined), // undefined → watcher defaults to the adapter's resolveOrcaBinary
        ...mrConfig.watcher,
        // W2337 blocker B (W2336 review N2/N3): consumeFn lives INSIDE config —
        // as a top-level option the watcher never read it (live consume calls
        // were 0). The call is a default-mode check (no --all, no --peek): help
        // orchestration_check.txt says --all "does not mark read"; the default
        // mode CONSUMES the batch under the run's own --terminal identity, so
        // the next peek window comes back empty and the reopen loop stops
        // instead of merely being rate-limited.
        // W2339 (W2338 blocker): the consume step must NOT go through
        // hub.checkMail — that records the returned messages as "Bot-consumed"
        // and flips the pending records the watcher JUST wrote into delivered
        // (same dedup key), so return-pending comes back empty. It calls the
        // dedicated consumeMailForReturn: adapter only, no ledger, no journal.
        consumeFn: (spec: { runId: string }) => {
          // W2393 (W2392 live verify): the consume check needs the coordinator
          // TERMINAL HANDLE too ('run:<id>' is refused with stable_pane_required).
          // No handle → no consume call; the peek windows keep returning the same
          // batch and the watcher's reopen-streak logic rate-limits until a handle
          // appears (the W2393 provider picks it up on the next relaunch).
          const handle = hub.senderHandle
          if (!handle || typeof hub.consumeMailForReturn !== 'function') return
          void hub.consumeMailForReturn({ terminal: handle, run: spec.runId }).catch(() => {})
        },
      },
    })
    hub.returnLedger = ledger
    hub.returnWatcher = watcher
    hub.onReturnDelivery = async (delivery) => deliver(delivery)
    // W2393: check --terminal needs a coordinator terminal handle. Resolve one up
    // front ("先 ensureSender()" per the W2383 autosender logic — auto-creates only
    // when the CLI offers exactly one candidate workspace, else fails closed);
    // failure only logs — the watchers back off and the provider picks up the
    // handle on a later relaunch once one exists.
    if (!hub.senderHandle && typeof hub.adapter.ensureSender === 'function') {
      void hub.adapter.ensureSender().catch((error: unknown) => {
        log('return.sender.unresolved', { error: String((error as Error).message).slice(0, 200) })
      })
    }
    for (const run of mrConfig.runs ?? []) {
      try { watcher.start(run) } catch (error) {
        log('return.start.failed', { runId: run.runId, error: String((error as Error).message) })
      }
    }
    // W2420 (W2402 defect 1) + W2428 (W2426 P2-1/P2-2): a plugin content change
    // reloads the bundle — the new hub instance only knows config.messageReturn.runs
    // (static; often empty), so IN-PROGRESS runs lost their watcher. Reconcile from
    // TWO persisted sources: runs with UNDELIVERED ledger records (their mail would
    // otherwise be lost) and persisted RUN BINDINGS (covers runs created before the
    // reload whose first mail has not arrived yet — W2426 F1c). Delivered-only runs
    // are deliberately NOT re-watched: a permanent watcher per finished run would
    // accumulate CLI processes forever (W2426 P2-2). A stale binding (deleted run)
    // backs off in bounded windows and is harmless.
    try {
      const configured = new Set((mrConfig.runs ?? []).map((r) => r.runId))
      const reconcileIds = new Set<string>()
      for (const runId of ledger.knownPendingRunIds()) reconcileIds.add(runId)
      try { for (const binding of hub.listBindings()) { if (typeof binding.runId === 'string' && binding.runId.trim() !== '') reconcileIds.add(binding.runId) } } catch (error) {
        log('return.reconcile.bindings.failed', { error: String((error as Error).message).slice(0, 200) })
      }
      for (const runId of reconcileIds) {
        if (configured.has(runId)) continue
        try { watcher.start({ runId }); log('return.reconciled.watcher', { runId }) } catch (error) {
          log('return.reconcile.failed', { runId, error: String((error as Error).message) })
        }
      }
    } catch (error) {
      log('return.reconcile.failed', { error: String((error as Error).message) })
    }
    disposers.push(() => watcher.dispose())
    result.messageReturn = true
    log('return.enabled', { runs: (mrConfig.runs ?? []).length, ledgerFilePath })
  }

  return {
    result,
    dispose() {
      for (const dispose of disposers) {
        try { dispose() } catch {}
      }
    },
  }
}

export async function apply(ctx: HostCtx, config: DshOrcaHubConfig = {}): Promise<() => void> {
  const { dispose } = await attach(ctx, config)
  console.log('[dsh-orca-hub] dsh_orca_hub registered (bundle tool, single entry — W2319)')
  return dispose
}

export { createOrcaHub, createDshOrcaTool }
export { registerDsBotPlugin, resolveDsBotPluginsService, createDsBotPluginSpec } from './dsbot-plugin.ts'
export { OrcaRunBindings, defaultStatePath, resolveStatePath } from './bindings.ts'
export { OrcaJournal } from './journal.ts'
export { createOrcaHubHandler, ORCA_HUB_PARAMETER_SCHEMA, ORCA_HUB_OUTPUT_SCHEMA } from './tools.ts'
export * from './errors.ts'
export * from './parse.ts'
export * from './orca-adapter.ts'
export * from './types.ts'
