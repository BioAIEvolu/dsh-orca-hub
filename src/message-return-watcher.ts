/**
 * Message-return watcher (W2323 §4.1; rewritten per W2331 final review).
 *
 * One supervised child per active Run mailbox:
 *   orca orchestration check --run <id> --peek --json --wait --timeout-ms <window>
 *
 * Real CLI shape (Orca 1.4.312, source-verified by W2331 — live sample pending a
 * coordinator terminal): the child prints ONE indented JSON document when the
 * wait ends (envelope keys id/ok/result/_meta); messages live in
 * result.messages[] and each carries id, type, from_handle, subject, body,
 * payload, run_id. stderr carries _keepalive blocks. The watcher therefore
 * parses the WHOLE document on exit — never line-by-line.
 *
 * Window semantics (W2331 blocker 1): a normal exit (code 0) reopens the child
 * immediately; only failures (non-zero exit, spawn error) back off
 * (1s×2^n capped at 60s) and a success resets the backoff counter. Every spawn
 * failure is handled — the spawnErrored flag is cleared on relaunch.
 *
 * Binary resolution goes through the adapter's resolveOrcaBinary (W2331 blocker
 * 3: a bare "orca" is not on PATH).
 *
 * Safety: --peek only (never --ack); delivery ids de-duplicated; runtimeId
 * continuity pinned at the FIRST observation (not just start()); logs carry
 * ids/types/timings only; the watcher is inert until start().
 */
import { spawn as nodeSpawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import { resolveOrcaBinary } from './orca-adapter-core.ts'

export const WATCHER_STATES = {
  RUNNING: 'running',
  BACKOFF: 'backoff',
  RECONCILED_REQUIRED: 'reconciled-required',
  STOPPED: 'stopped',
  OVERFLOW: 'overflow',
  EXITED: 'exited',
}

const DEFAULTS = {
  maxOutputBytes: 10 * 1024 * 1024,
  maxBufferedDeliveries: 200,
  waitWindowMs: 240_000,
  backoffBaseMs: 1_000,
  backoffMaxMs: 60_000,
}

/** Deterministic idempotent request key (three stable segments — W2329). */
export function requestIdOf(d: Record<string, unknown> | null | undefined): string {
  return [d?.runtimeId ?? '-', d?.runId ?? '-', d?.deliveryId ?? d?.messageId ?? '-'].join('/')
}

/**
 * Normalize ONE message from result.messages[] into a delivery.
 * Keeps the full field set (W2331 blocker 1: the host must know which worker
 * to read for the authoritative body — W2323 §4.1.6/7).
 */
export function normalizeMessage(msg: unknown, runId: string): { delivery: Record<string, unknown> | null; reason?: string } {
  const m: Record<string, unknown> = msg as Record<string, unknown>
  if (!m || typeof m !== 'object' || Array.isArray(m)) return { delivery: null, reason: 'not-object' }
  const id = typeof m.id === 'string' ? m.id : (typeof m.deliveryId === 'string' ? m.deliveryId : null)
  if (id === null || id === '') return { delivery: null, reason: 'no-message-id' }
  return {
    delivery: {
      runtimeId: typeof m.runtimeId === 'string' ? m.runtimeId : null,
      runId: typeof m.run_id === 'string' ? m.run_id : (typeof m.runId === 'string' ? m.runId : runId),
      mailbox: null,
      deliveryId: id,
      type: typeof m.type === 'string' ? m.type : 'unknown',
      fromHandle: typeof m.from_handle === 'string' ? m.from_handle : null,
      subject: typeof m.subject === 'string' ? m.subject : null,
      body: typeof m.body === 'string' ? m.body : null,
      payload: m.payload ?? null,
      observedAt: Date.now(),
    },
  }
}

/**
 * Parse one whole check --json document (envelope id/ok/result/_meta) into deliveries.
 * @param {string} text - the full stdout the child printed on exit.
 * @param {string} runId - the watched run.
 * @returns {{ deliveries: Array<Record<string, unknown>>, envelopeOk: boolean | null, error?: Record<string, unknown>, unrecognized: number }}
 */
export function parseCheckDocument(text: string, runId: string): {
  deliveries: Array<Record<string, unknown>>
  envelopeOk: boolean | null
  error?: Record<string, unknown>
  unrecognized: number
} {
  const out: Array<Record<string, unknown>> = []
  let envelopeOk: boolean | null = null
  let error: Record<string, unknown> | undefined
  let unrecognized = 0
  let doc: Record<string, unknown>
  try { doc = JSON.parse(text) as Record<string, unknown> } catch { return { deliveries: out, envelopeOk, unrecognized: text.trim() === '' ? 0 : 1 } }
  envelopeOk = doc.ok === true ? true : (doc.ok === false ? false : null)
  if (doc.ok === false && doc.error && typeof doc.error === 'object') error = doc.error as Record<string, unknown>
  const result = doc.result
  const messages = (result && typeof result === 'object' && !Array.isArray(result) && Array.isArray((result as Record<string, unknown>).messages))
    ? (result as Record<string, unknown>).messages as unknown[]
    : (Array.isArray(result) ? result : [])
  for (const msg of messages) {
    const { delivery, reason } = normalizeMessage(msg, runId)
    if (delivery === null) { unrecognized += 1; continue }
    out.push(delivery)
  }
  return { deliveries: out, envelopeOk, error, unrecognized }
}

export interface WatcherOptions {
  spawnFn?: (binary: string, args: string[], opts: Record<string, unknown>) => unknown
  now?: () => number
  schedule?: (fn: () => void, delayMs: number) => unknown
  log?: (event: string, detail?: Record<string, unknown>) => void
  config?: Record<string, unknown>
  onDelivery?: (delivery: Record<string, unknown>) => void
  consumeFn?: (spec: { runId: string }) => void
  onState?: (state: Record<string, unknown>) => void
  /** W2393 (W2392 live verify): the check --terminal must carry the COORDINATOR
   * TERMINAL HANDLE (stable pane) — 'run:<runId>' is refused by Orca 1.4.315 with
   * stable_pane_required. The provider is consulted at EVERY launch (so a handle
   * that appears later is picked up on the next window); when it returns nothing
   * the window does not spawn and retries via the normal backoff path. */
  terminalHandleProvider?: () => string | undefined | Promise<string | undefined>
  /** W2401: called ONCE per window when its output carries stable_pane_required —
   * the wiring drops the cached coordinator handle so the next relaunch re-resolves. */
  onTerminalInvalid?: () => void
}

/** The child-process surface the watcher uses (fake-friendly). */
interface NodeChildProcessLike {
  stdout?: { on?: (ev: string, fn: (chunk: Buffer) => void) => unknown } | null
  stderr?: { on?: (ev: string, fn: (chunk: Buffer) => void) => unknown } | null
  on?: (ev: string, fn: ((code?: number) => void) | ((err: unknown) => void)) => unknown
  kill?: () => void
  pid?: number
  exited?: Promise<number>
}

interface WatcherRecord {
  watcherId: string
  runId: string
  runtimeId: string | null
  observedRuntimeId: string | null
  child: NodeChildProcessLike | null
  killed: boolean
  stopped: boolean
  backoffAttempt: number
  stdoutBytes: number
  stderrBytes: number
  stdoutText: string
  deliveries: number
  keepalives: number
  unrecognized: number
  overflow: boolean
  spawnErrored: boolean
  /** W2339: ids of the last content window (sorted, comma-joined) for same-batch detection. */
  lastDeliveryIds: string | null
  /** W2339: how many consecutive windows returned the SAME unread batch. */
  reopenStreak: number
  launchedAt: number
  /** W2393: coordinator terminal handle resolved at launch (null = no window spawned). */
  terminalHandle: string | null
  /** W2401: stable_pane_required already reported for the CURRENT window. */
  terminalInvalidNotified: boolean
}

export function createMessageReturnWatcher(options: WatcherOptions = {}): {
  start: (spec: { runId: string; mailbox?: string; runtimeId?: string }) => { watcherId: string }
  stop: (runId?: string) => void
  dispose: () => void
  snapshot: () => Record<string, unknown>
  drainBuffered: () => Array<Record<string, unknown>>
  argvFor: (record: WatcherRecord) => string[]
} {
  const {
    spawnFn = (binary: string, args: string[]) => nodeSpawn(binary, args, { windowsHide: true }),
    now = () => Date.now(),
    schedule = (fn: () => void, delayMs: number) => { const t = setTimeout(fn, delayMs); if (typeof t?.unref === 'function') t.unref(); return t },
    log = () => {},
    config = {},
    onDelivery = () => {},
    onState = () => {},
    terminalHandleProvider: topLevelTerminalHandleProvider,
  } = options
  // W2337 lesson (consumeFn): honour BOTH positions — the live wiring passes
  // host-resolved things inside config, direct-construction tests pass them as
  // top-level options.
  const terminalHandleProvider = typeof topLevelTerminalHandleProvider === 'function'
    ? topLevelTerminalHandleProvider
    : (typeof config.terminalHandleProvider === 'function' ? (config.terminalHandleProvider as () => string | undefined) : undefined)

  const maxOutputBytes = Number(config.maxOutputBytes) > 0 ? Number(config.maxOutputBytes) : DEFAULTS.maxOutputBytes
  const maxBufferedDeliveries = Number(config.maxBufferedDeliveries) > 0 ? Number(config.maxBufferedDeliveries) : DEFAULTS.maxBufferedDeliveries
  const waitWindowMs = Number(config.waitWindowMs) > 0 ? Number(config.waitWindowMs) : DEFAULTS.waitWindowMs
  const backoffBaseMs = Number(config.backoffBaseMs) > 0 ? Number(config.backoffBaseMs) : DEFAULTS.backoffBaseMs
  const backoffMaxMs = Number(config.backoffMaxMs) > 0 ? Number(config.backoffMaxMs) : DEFAULTS.backoffMaxMs
  const minReopenMs = config.minReopenMs !== undefined ? Math.max(0, Number(config.minReopenMs)) : 500
  // W2337 blocker B (W2336 review N2): the live wiring used to pass consumeFn as
  // a TOP-LEVEL option, which the watcher never read — the consume step made
  // zero CLI calls and the hot loop never stopped. Both positions are honoured
  // now: config.consumeFn (where the live wiring puts it) and options.consumeFn
  // (kept for direct-construction tests).
  const consumeFn = typeof config.consumeFn === 'function'
    ? (config.consumeFn as (spec: { runId: string }) => void)
    : (typeof options.consumeFn === 'function' ? options.consumeFn : null)
  // W2401: same dual-position rule as consumeFn (W2337 lesson).
  const onTerminalInvalid = typeof config.onTerminalInvalid === 'function'
    ? (config.onTerminalInvalid as () => void)
    : (typeof options.onTerminalInvalid === 'function' ? options.onTerminalInvalid : null)
  /** W2331 blocker 3: default binary goes through the adapter's resolution. */
  const binary = typeof config.binary === 'string' && config.binary !== ''
    ? config.binary
    : resolveOrcaBinary({ env: process.env as Record<string, string | undefined> })

  const children = new Map<string, WatcherRecord>()
  const delivered = new Set<string>()
  const buffered: Array<Record<string, unknown>> = []
  let bufferDropped = 0
  let seq = 0

  function emitState(watcherId: string, state: string, detail?: Record<string, unknown>) {
    onState({ watcherId, state, ...detail })
  }

  function stopChild(record: WatcherRecord, reason: string) {
    if (record.killed) return
    record.killed = true
    try { record.child?.kill?.() } catch { /* already gone */ }
    log('watcher.child.stopped', { watcherId: record.watcherId, reason })
  }

  function start(spec: { runId: string; mailbox?: string; runtimeId?: string }) {
    const runId = typeof spec?.runId === 'string' ? spec.runId : ''
    if (runId === '') throw new Error('watcher start requires runId')
    if (children.has(runId)) return { watcherId: children.get(runId)!.watcherId }
    const watcherId = 'watch-' + (++seq)
    const record: WatcherRecord = {
      watcherId, runId, runtimeId: spec?.runtimeId ?? null, observedRuntimeId: null,
      child: null, killed: false, stopped: false, backoffAttempt: 0,
      stdoutBytes: 0, stderrBytes: 0, stdoutText: '',
      deliveries: 0, keepalives: 0, unrecognized: 0, overflow: false, spawnErrored: false, launchedAt: 0,
      lastDeliveryIds: null, reopenStreak: 0,
      terminalHandle: null,
      terminalInvalidNotified: false,
    }
    children.set(runId, record)
    launch(record)
    return { watcherId }
  }

  function argvFor(record: WatcherRecord): string[] {
    // W2393 (W2392 live verify): --terminal carries the coordinator terminal
    // HANDLE — 'run:<runId>' is refused with stable_pane_required. Records only
    // reach argvFor through launch(), which gates on a resolved handle; a
    // synthetic record without one degrades to no --terminal (never 'run:').
    const head = record.terminalHandle
      ? ['orchestration', 'check', '--terminal', record.terminalHandle]
      : ['orchestration', 'check']
    return [...head, '--run', record.runId, '--peek', '--full', '--json', '--wait', '--timeout-ms', String(waitWindowMs)]
  }

  function launch(record: WatcherRecord) {
    // W2401: resolve the provider; a Promise-returning provider (hub liveness
    // re-resolution) continues out of band — sync providers keep synchronous
    // spawn semantics (existing tests rely on them).
    let resolvedHandle: string | undefined | Promise<string | undefined>
    try { resolvedHandle = typeof terminalHandleProvider === 'function' ? terminalHandleProvider() : undefined } catch { resolvedHandle = undefined }
    if (resolvedHandle !== null && resolvedHandle !== undefined && typeof (resolvedHandle as Promise<unknown>).then === 'function') {
      void Promise.resolve(resolvedHandle).then((h) => {
        if (record.stopped || record.killed || !children.has(record.runId)) return
        launchWithHandle(record, typeof h === 'string' && h.trim() !== '' ? h : null)
      }).catch(() => {
        if (record.stopped || record.killed || !children.has(record.runId)) return
        launchWithHandle(record, null)
      })
      return
    }
    launchWithHandle(record, typeof resolvedHandle === 'string' && resolvedHandle.trim() !== '' ? resolvedHandle : null)
  }

  function launchWithHandle(record: WatcherRecord, handle: string | null) {
    record.terminalHandle = handle
    if (record.terminalHandle === null) {
      // W2393/W2401: no coordinator handle — no doomed spawn; retry via the
      // normal backoff path (a handle appearing later is picked up next window).
      record.backoffAttempt += 1
      const delay = Math.min(backoffBaseMs * 2 ** (record.backoffAttempt - 1), backoffMaxMs)
      log('watcher.no-terminal-handle', { watcherId: record.watcherId, runId: record.runId, attempt: record.backoffAttempt })
      emitState(record.watcherId, WATCHER_STATES.BACKOFF, { runId: record.runId, reason: 'no-terminal-handle', attempt: record.backoffAttempt, delayMs: delay })
      schedule(() => {
        if (record.stopped || record.killed) return
        if (!children.has(record.runId)) return
        launch(record)
      }, delay)
      return
    }
    record.terminalInvalidNotified = false
    // W2331 blocker 3: every relaunch clears the spawn-failure flag.
    record.spawnErrored = false
    record.stdoutBytes = 0
    record.stderrBytes = 0
    record.stdoutText = ''
    record.launchedAt = now()
    const decoder = new StringDecoder('utf-8')
    const child = spawnFn(binary, argvFor(record), { runId: record.runId, watcherId: record.watcherId }) as NodeChildProcessLike
    record.child = child
    emitState(record.watcherId, WATCHER_STATES.RUNNING, { runId: record.runId, pid: child.pid ?? null })

    // stdout accumulates toward the document; keepalive-looking stdout lines are
    // counted (the real CLI prints them on stderr, but the classification is pinned).
    child.stdout?.on?.('data', (chunk: Buffer) => {
      if (record.stopped || record.killed) return
      record.stdoutBytes += chunk.length
      if (record.stdoutBytes > maxOutputBytes) {
        record.overflow = true
        emitState(record.watcherId, WATCHER_STATES.OVERFLOW, { runId: record.runId, stdoutBytes: record.stdoutBytes })
        stopChild(record, 'output-cap')
        return
      }
      record.stdoutText += decoder.write(chunk)
      if (/_keepalive|_heartbeat/.test(chunk.toString('utf8'))) record.keepalives += 1
    })

    child.stderr?.on?.('data', (chunk: Buffer) => {
      if (record.stopped || record.killed) return
      record.stderrBytes += chunk.length
      if (record.stderrBytes + record.stdoutBytes > maxOutputBytes) {
        emitState(record.watcherId, WATCHER_STATES.OVERFLOW, { runId: record.runId })
        stopChild(record, 'output-cap')
        return
      }
      if (/_keepalive|_heartbeat/.test(chunk.toString('utf8'))) record.keepalives += 1
    })

    const onExit = (code?: number) => {
      if (record.stopped) return
      const normalExit = code === 0 || code === undefined
      // Parse the WHOLE document once (W2331 blocker 1).
      const text = record.stdoutText.slice(0, maxOutputBytes)
      record.stdoutText = ''
      const parsed = parseCheckDocument(text, record.runId)
      record.unrecognized += parsed.unrecognized
      for (const delivery of parsed.deliveries) handleDelivery(record, delivery)
      emitState(record.watcherId, WATCHER_STATES.EXITED, { runId: record.runId, code: code ?? null, envelopeOk: parsed.envelopeOk, deliveries: parsed.deliveries.length, error: parsed.error })
      if (record.stopped || record.killed) return
      if (record.overflow) return
      if (record.killed) return
      // W2331 blocker 1: normal exit → reopen; failures → bounded backoff.
      if (normalExit && parsed.envelopeOk !== false) {
        if (parsed.deliveries.length === 0) { record.lastDeliveryIds = null; record.reopenStreak = 0 }
        record.backoffAttempt = 0
        // W2335 blocker B: consume the batch after peek to mark it read
        // W2339: same-batch backoff — if the SAME unread batch keeps coming back
        // (the consume step failed or is fenced), reopen with a bounded backoff
        // instead of a fixed 500 ms loop. A different batch or an empty window
        // resets the streak.
        const batchIds = parsed.deliveries.map((d) => String(d.deliveryId)).sort().join(',')
        if (batchIds === record.lastDeliveryIds) record.reopenStreak += 1
        else record.reopenStreak = 0
        if (parsed.deliveries.length > 0) record.lastDeliveryIds = batchIds
        if (parsed.deliveries.length > 0 && consumeFn !== null) {
          try { consumeFn({ runId: record.runId }) } catch { /* ledger de-duplicates */ }
        }
        // W2335 blocker B: min reopen interval >=500ms prevents hot loop;
        // W2339: a repeating unread batch backs off exponentially, capped.
        const elapsed = now() - record.launchedAt
        let reopenDelay = Math.max(0, minReopenMs - elapsed)
        if (record.reopenStreak > 0) {
          const backoff = Math.min(backoffBaseMs * 2 ** (record.reopenStreak - 1), backoffMaxMs)
          if (backoff > reopenDelay) reopenDelay = backoff
          emitState(record.watcherId, WATCHER_STATES.BACKOFF, { runId: record.runId, reason: 'same-batch-unread', streak: record.reopenStreak, delayMs: backoff })
        }
        if (reopenDelay > 0) {
          schedule(() => {
            if (record.stopped || record.killed) return
            if (!children.has(record.runId)) return
            launch(record)
          }, reopenDelay)
        } else {
          launch(record)
        }
        return
      }
      // W2401: a stale coordinator handle surfaces as stable_pane_required —
      // tell the wiring ONCE per window so it drops the cached handle; the next
      // relaunch re-resolves (the provider may go async) and comes back live.
      // (Read from `text` — onExit already moved stdoutText into it and cleared.)
      if (typeof onTerminalInvalid === 'function' && !record.terminalInvalidNotified && (text || '').includes('stable_pane_required')) {
        record.terminalInvalidNotified = true
        try { onTerminalInvalid() } catch { /* wiring hook must not break the watcher */ }
      }
      record.backoffAttempt += 1
      const delay = Math.min(backoffBaseMs * 2 ** (record.backoffAttempt - 1), backoffMaxMs)
      emitState(record.watcherId, WATCHER_STATES.BACKOFF, { runId: record.runId, attempt: record.backoffAttempt, delayMs: delay })
      schedule(() => {
        if (record.stopped || record.killed) return
        if (!children.has(record.runId)) return
        launch(record)
      }, delay)
    }
    child.on?.('exit', onExit)
    // W2330/W2331: spawn errors (Orca unavailable/restarting/upgrade) follow the
    // same path — never silent; the flag clears on the next relaunch.
    child.on?.('error', (err: unknown) => {
      if (record.stopped || record.killed || record.spawnErrored) return
      record.spawnErrored = true
      const msg = err instanceof Error ? err.message : String(err ?? 'unknown')
      log('watcher.child.spawn-error', { watcherId: record.watcherId, runId: record.runId, message: msg.slice(0, 120) })
      onExit(1)
    })
    if (typeof child.exited?.then === 'function') child.exited.then(onExit, onExit)
  }

  function handleDelivery(record: WatcherRecord, delivery: Record<string, unknown>) {
    // runtimeId continuity: pinned at the FIRST observation, not only at start()
    // (W2331: an Orca restart mid-watch was invisible before).
    if (record.observedRuntimeId === null && delivery.runtimeId !== null) record.observedRuntimeId = delivery.runtimeId as string
    if (record.runtimeId !== null && delivery.runtimeId !== null && delivery.runtimeId !== record.runtimeId) {
      log('watcher.runtime.changed', { watcherId: record.watcherId, from: record.runtimeId, to: delivery.runtimeId })
      emitState(record.watcherId, WATCHER_STATES.RECONCILED_REQUIRED, { runId: record.runId, expectedRuntimeId: record.runtimeId, seenRuntimeId: delivery.runtimeId })
      record.stopped = true
      stopChild(record, 'runtime-changed')
      return
    }
    if (record.observedRuntimeId !== null && delivery.runtimeId !== null && delivery.runtimeId !== record.observedRuntimeId) {
      emitState(record.watcherId, WATCHER_STATES.RECONCILED_REQUIRED, { runId: record.runId, expectedRuntimeId: record.observedRuntimeId, seenRuntimeId: delivery.runtimeId })
      record.stopped = true
      stopChild(record, 'runtime-changed')
      return
    }
    const reqId = requestIdOf(delivery)
    if (delivered.has(reqId)) { record.deliveries += 1; return }
    delivered.add(reqId)
    record.deliveries += 1
    try { onDelivery(delivery) } catch {
      if (buffered.length >= maxBufferedDeliveries) { buffered.shift(); bufferDropped += 1 }
      buffered.push(delivery)
    }
  }

  function stop(runId?: string) {
    for (const [key, record] of [...children.entries()]) {
      if (runId !== undefined && key !== runId) continue
      record.stopped = true
      stopChild(record, 'stop-called')
      emitState(record.watcherId, WATCHER_STATES.STOPPED, { runId: key })
      children.delete(key)
    }
  }

  function dispose() {
    stop()
    delivered.clear()
    buffered.length = 0
  }

  function snapshot() {
    return {
      runs: [...children.entries()].map(([runId, r]) => ({
        runId, watcherId: r.watcherId, killed: r.killed, stopped: r.stopped,
        deliveries: r.deliveries, keepalives: r.keepalives, unrecognized: r.unrecognized,
        stdoutBytes: r.stdoutBytes, stderrBytes: r.stderrBytes, overflow: r.overflow,
        backoffAttempt: r.backoffAttempt, observedRuntimeId: r.observedRuntimeId, reopenStreak: r.reopenStreak,
        terminalHandle: r.terminalHandle,
      })),
      deliveredCount: delivered.size,
      bufferedCount: buffered.length,
      bufferDropped,
    }
  }

  function drainBuffered() { return buffered.splice(0, buffered.length) }

  return { start, stop, dispose, snapshot, drainBuffered, argvFor }
}
