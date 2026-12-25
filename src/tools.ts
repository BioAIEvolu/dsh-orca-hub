import { OrcaHubError, isRecord } from './errors.ts'
import { losslessValue } from './parse.ts'
import type { OrcaHub, OrcaHubOptions } from './hub.ts'
import { p1Switch } from './tools-p1.ts'
import { linearSwitch } from './tools-linear.ts'
import { jiraSwitch } from './tools-jira.ts'
import { googleSwitch } from './tools-google.ts'
import { slackSwitch } from './tools-slack.ts'
import { emulatorSwitch } from './tools-emulator.ts'
import { readonlySwitch } from './tools-readonly.ts'
import { browserSwitch } from './tools-browser.ts'
import { computerSwitch } from './tools-computer.ts'
import { t3dSwitch } from './tools-t3d.ts'
import { fail, requiredString, type HubToolDeps } from './tools-shared.ts'
import { PER_ACTION_KEYS } from './tools-action-keys.ts'
import { remoteOf } from './tools-shared.ts'
import { redactDeep } from './errors.ts'

// W2154 A3: the action surface lives in tools-actions.ts (800-line budget);
// re-exported here so every importer keeps its import path.
import { DESCRIPTION, ORCA_HUB_OUTPUT_SCHEMA, ORCA_HUB_PARAMETER_SCHEMA, ORCA_HUB_PARAMETERS } from './tools-actions.ts'
export { HUB_ACTIONS, ORCA_HUB_OUTPUT_SCHEMA, ORCA_HUB_PARAMETER_SCHEMA, ORCA_HUB_PARAMETERS } from './tools-actions.ts'

/**
 * R1: selector verbs resolve the Orca workspace from the process cwd when no --run
 * is given; the DSH host cwd never matches an Orca workspace, so without a
 * deliberately configured cwd the call would die with selector_ambiguous. Fail
 * fast with the actionable guidance instead.
 */
function requireExplicitSelector(hub: OrcaHub, action: string, args: Record<string, unknown>): string | undefined {
  if (typeof args.runId === 'string' && args.runId.trim() !== '') return args.runId
  if (hub.cwdConfigured()) return undefined
  throw new OrcaHubError(
    'invalid-argument',
    `${action} without runId needs an explicit selector: pass runId (run-bindings lists the active run), or configure cwd (adapter cwd option / ORCA_CWD)`,
  )
}

export function createOrcaHubHandler(deps: HubToolDeps) {
  // W2095: every receipt passes a final lossless pass — the host's remote-value
  // gate rejects undefined members/BigInt that JSON.stringify would silently hide.
  const handle = async (args: Record<string, unknown> = {}, ctx?: { callerSessionId?: string }): Promise<Record<string, unknown>> => {
    const action = args.action
    // W2177 建议3：显式拒绝动作不读取的键（不许静默丢弃——sheets 位置参数漏发
    // 长期被测试写成期望的根因）。allowed 集 = 源码静态分析的每动作读取键。
    if (typeof action === 'string' && PER_ACTION_KEYS[action]) {
      const unknown = Object.keys(args).filter((k) => k !== 'action' && !PER_ACTION_KEYS[action].includes(k))
      if (unknown.length > 0) {
        return { ok: false, error: { code: 'invalid-argument', message: action + ' does not read: ' + unknown.join(', ') } }
      }
    }
    if (action !== 'bot-create' && Array.isArray(args.worktree)) {
      return { ok: false, error: { code: 'invalid-argument', message: action + ' worktree must be a string' } }
    }
    try {
      // W2127/W2129: P1 branches live in tools-p1.ts, Linear in tools-linear.ts — line budget.
      const p1 = typeof action === 'string' ? await p1Switch(action, args, deps) : undefined
      if (p1 !== undefined) return p1
      const lin = typeof action === 'string' ? await linearSwitch(action, args, deps) : undefined
      if (lin !== undefined) return lin
      const jira = typeof action === 'string' ? await jiraSwitch(action, args, deps) : undefined
      if (jira !== undefined) return jira
      const goog = typeof action === 'string' ? await googleSwitch(action, args, deps) : undefined
      if (goog !== undefined) return goog
      const slack = typeof action === 'string' ? await slackSwitch(action, args, deps) : undefined
      if (slack !== undefined) return slack
      const emu = typeof action === 'string' ? await emulatorSwitch(action, args, deps) : undefined
      if (emu !== undefined) return emu
      const ro = typeof action === 'string' ? await readonlySwitch(action, args, deps) : undefined
      if (ro !== undefined) return ro
      const br = typeof action === 'string' ? await browserSwitch(action, args, deps) : undefined
      if (br !== undefined) return br
      const pc = typeof action === 'string' ? await computerSwitch(action, args, deps) : undefined
      if (pc !== undefined) return pc
      const t3d = typeof action === 'string' ? await t3dSwitch(action, args, deps) : undefined
      if (t3d !== undefined) return t3d
      switch (action) {
        case 'status':
          return { ok: true, action, data: await deps.hub.status(remoteOf(args)) }
        case 'run-create':
          return { ok: true, action, data: await deps.hub.createRun(requiredString(args, 'objective'), remoteOf(args)) }
        case 'run-show':
          return { ok: true, action, data: await deps.hub.runShow(requiredString(args, 'runId'), remoteOf(args)) }
        case 'run-list':
          return { ok: true, action, data: await deps.hub.listRuns(remoteOf(args)) }
        case 'run-use':
          return { ok: true, action, data: await deps.hub.bindRun(requiredString(args, 'runId'), remoteOf(args)) }
        case 'task-create':
          return { ok: true, action, data: await deps.hub.createTask({
            runId: typeof args.runId === 'string' ? args.runId : undefined,
            spec: requiredString(args, 'spec'),
            title: typeof args.title === 'string' ? args.title : undefined,
            displayName: typeof args.displayName === 'string' ? args.displayName : undefined,
            deps: Array.isArray(args.deps) ? args.deps.map(String) : (typeof args.deps === 'string' ? args.deps : undefined),
            parent: typeof args.parent === 'string' ? args.parent : undefined,
            ...remoteOf(args),
          }) }
        case 'task-list':
          requireExplicitSelector(deps.hub, 'task-list', args)
          return { ok: true, action, data: await deps.hub.listTasks({
            runId: typeof args.runId === 'string' ? args.runId : undefined,
            status: typeof args.status === 'string' ? args.status : undefined,
            ready: args.ready === true,
            brief: args.brief === true,
            ...remoteOf(args),
          }) }
        case 'task-update':
          // W2283 Batch 1：--note 模式（omit --id、≤500、不带 status）与 --status 模式互斥。
          if (args.note !== undefined && (args.status !== undefined || args.taskId !== undefined || args.result !== undefined)) {
            return fail('invalid-argument', 'task-update --note cannot be combined with --status/--result/--id (help Notes: active workers only)')
          }
          return { ok: true, action, data: await deps.hub.updateTask({
            ...(args.note !== undefined ? { note: requiredString(args, 'note') } : { taskId: requiredString(args, 'taskId'), status: requiredString(args, 'status') }),
            result: typeof args.result === 'string' ? args.result : undefined,
            runId: typeof args.runId === 'string' ? args.runId : undefined,
            ...remoteOf(args),
          }) }
        case 'worker-start':
          if (args.on !== undefined && typeof args.on !== 'string') return fail('invalid-argument', 'worker-start --on must be a string server selector (help: --on <saved-environment>), not a boolean')
          // W2443: agent is optional when the profile sets workerDefaults.agent —
          // the hub resolves the config default; without one the same required error
          // surfaces as before (fail-closed, no silent fallback).
          if (typeof args.agent !== 'string' && typeof deps.hub.workerAgentDefault !== 'string') {
            return fail('invalid-argument', 'worker-start requires agent (no config default set)')
          }
          return { ok: true, action, data: await deps.hub.startWorker({
            runId: typeof args.runId === 'string' ? args.runId : undefined,
            taskId: typeof args.taskId === 'string' ? args.taskId : undefined,
            spec: typeof args.spec === 'string' ? args.spec : undefined,
            agent: typeof args.agent === 'string' ? args.agent : undefined,
            model: typeof args.model === 'string' ? args.model : undefined,
            effort: typeof args.effort === 'string' ? args.effort : undefined,
            worktree: typeof args.worktree === 'string' ? args.worktree : undefined,
            name: typeof args.name === 'string' ? args.name : undefined,
            repo: typeof args.repo === 'string' ? args.repo : undefined,
            baseBranch: typeof args.baseBranch === 'string' ? args.baseBranch : undefined,
            setup: typeof args.setup === 'string' ? args.setup : undefined,
            title: typeof args.title === 'string' ? args.title : undefined,
            displayName: typeof args.displayName === 'string' ? args.displayName : undefined,
            deps: Array.isArray(args.deps) ? args.deps.map(String) : (typeof args.deps === 'string' ? args.deps : undefined),
            parent: typeof args.parent === 'string' ? args.parent : undefined,
            keepOpen: args.keepOpen === true,
            timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined,
            item: typeof args.item === 'number' ? args.item : undefined,
            on: typeof args.on === 'string' ? args.on : undefined,
            retryOf: typeof args.retryOf === 'string' ? args.retryOf : undefined,
            for: typeof args.for === 'string' ? args.for : undefined,
            comment: typeof args.comment === 'string' ? args.comment : undefined,
            ...remoteOf(args),
          }) }
        case 'worker-show':
          return { ok: true, action, data: await deps.hub.showWorker(requiredString(args, 'dispatchId'), remoteOf(args)) }
        case 'worker-read':
          return { ok: true, action, data: await deps.hub.readWorker(requiredString(args, 'dispatchId'), {
            source: typeof args.source === 'string' ? args.source : undefined,
            cursor: typeof args.cursor === 'string' ? args.cursor : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            ...remoteOf(args),
          }) }
        case 'worker-stop':
          return { ok: true, action, data: await deps.hub.stopWorker(requiredString(args, 'dispatchId'), remoteOf(args)) }
        case 'worker-release':
          return { ok: true, action, data: await deps.hub.releaseWorker(requiredString(args, 'dispatchId'), remoteOf(args)) }
        case 'worker-wait': {
          // schema 一直把 timeoutMs 描述为 worker-wait 的参数，但 handler 只读 maxWaitMs；
          // 现在两个名字都接受（同义，同传须一致），maxWaitMs 保持兼容。
          if (args.timeoutMs !== undefined && typeof args.timeoutMs !== 'number') return fail('invalid-argument', 'worker-wait timeoutMs must be a number, got ' + typeof args.timeoutMs)
          if (args.timeoutMs !== undefined && args.maxWaitMs !== undefined && args.timeoutMs !== args.maxWaitMs) return fail('invalid-argument', 'worker-wait timeoutMs and maxWaitMs must match when both are passed')
          const waitMs = typeof args.timeoutMs === 'number' ? args.timeoutMs : typeof args.maxWaitMs === 'number' ? args.maxWaitMs : undefined
          return { ok: true, action, data: await deps.hub.waitWorker(requiredString(args, 'dispatchId'), {
            maxWaitMs: waitMs,
            pollMs: typeof args.pollMs === 'number' ? args.pollMs : undefined,
          }) }
        }
        case 'run-bindings': {
          // W2095: validate bindings against the live Orca run list — a stale
          // activeRunId (run removed from Orca) is cleared and reported, never
          // silently reused. run-list being unreachable degrades the check without
          // failing the receipt.
          const activeBefore = deps.hub.activeRunId()
          const bindings = deps.hub.listBindings()
          const data: Record<string, unknown> = { activeRunId: activeBefore, bindings }
          try {
            const runs = await deps.hub.listRuns()
            const ids = new Set(runs.map((run) => String(run.id)))
            data.liveRunIds = [...ids]
            const stale = bindings.map((b) => b.runId).filter((id) => !ids.has(id))
            if (stale.length > 0) data.staleRunIds = stale
            if (activeBefore !== undefined && !ids.has(activeBefore)) {
              const cleared = deps.hub.clearActiveRun()
              data.activeRunId = deps.hub.activeRunId()
              if (cleared !== undefined) { data.activeRunIdCleared = cleared; data.note = 'activeRunId cleared: the run no longer exists in Orca (stale binding)' }
            }
          } catch (error) {
            data.verificationError = error instanceof Error ? error.message : String(error)
          }
          return { ok: true, action, data }
        }
        case 'ledger-list':
          return { ok: true, action, data: await Promise.resolve(deps.hub.ledger({
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            kind: typeof args.kind === 'string' ? args.kind : undefined,
          })) }
        case 'gate-create':
          return { ok: true, action, data: await deps.hub.createGate({
            taskId: requiredString(args, 'taskId'),
            question: requiredString(args, 'question'),
            options: Array.isArray(args.options) ? args.options.map(String) : (typeof args.options === 'string' ? args.options : undefined),
            ...remoteOf(args),
          }) }
        case 'gate-resolve':
          return { ok: true, action, data: await deps.hub.resolveGate(requiredString(args, 'gateId'), requiredString(args, 'resolution'), remoteOf(args)) }
        case 'gate-list':
          requireExplicitSelector(deps.hub, 'gate-list', args)
          return { ok: true, action, data: await deps.hub.listGates(typeof args.runId === 'string' ? args.runId : undefined, remoteOf(args)) }
        case 'inbox':
          requireExplicitSelector(deps.hub, 'inbox', args)
          return { ok: true, action, data: await deps.hub.inbox(typeof args.runId === 'string' ? args.runId : undefined, remoteOf(args)) }
        case 'return-pending':
          // W2333 方案 A：账本只读出口（纯账本动作，不 spawn CLI）。返回即消费（幂等）。
          return { ok: true, action, data: await deps.hub.returnPendingList(typeof args.runId === 'string' ? args.runId : undefined) }
        case 'return-rebind': {
          if (args.confirm !== true) return fail('invalid-argument', 'return-rebind requires confirm:true')
          const out = deps.hub.returnAffinity.rebind(requiredString(args, 'runId'), requiredString(args, 'toSessionId'), {
            actor: ctx?.callerSessionId ?? '',
            reason: typeof args.reason === 'string' ? args.reason : undefined,
          })
          if (!out.ok && out.error === 'not-owner') return fail('policy', 'return-rebind: only the current owner session may transfer this run')
          return { ok: true, action, data: out }
        }
        case 'terminal-list':
          return { ok: true, action, data: await deps.hub.adapter.terminalList(typeof args.worktree === 'string' ? args.worktree : undefined) }
        case 'terminal-create':
          return { ok: true, action, data: await deps.hub.createSenderTerminal({
            worktree: typeof args.worktree === 'string' ? args.worktree : undefined,
            title: typeof args.title === 'string' ? args.title : undefined,
            command: typeof args.command === 'string' ? args.command : undefined,
            keepOpen: args.keepOpen === true,
          }) }
        default:
          return fail('invalid-argument', `Unknown action: ${String(action)}`)
      }
    } catch (error) {
      if (error instanceof OrcaHubError) return fail(error.code, error.message, error.detail)
      if (isRecord(error) && typeof error.message === 'string') return fail('runtime-error', error.message)
      return fail('runtime-error', error instanceof Error ? error.message : String(error))
    }
  }
  return async (args: Record<string, unknown> = {}, ctx?: { callerSessionId?: string }): Promise<Record<string, unknown>> => {
    const receipt = await handle(args, ctx)
    // Cookie values are intentionally caller-visible for this confirmed read,
    // but must not enter the event or ledger sinks in the hub method.
    if (args.action === 'cookie-get' && receipt.ok === true) {
      const redacted = redactDeep(receipt) as Record<string, unknown>
      return losslessValue({ ...redacted, data: receipt.data }) as Record<string, unknown>
    }
    // W2131 A5: deep-redact URL userinfo on every receipt (success included) —
    // hub data can echo authenticated URLs just like error paths do.
    return losslessValue(redactDeep(receipt)) as Record<string, unknown>
  }
}

/** W2698/W2701: the calling session id from the tool exec (DSH Agent or a bare id). */
function callerSessionId(exec: unknown): string | undefined {
  const agent = (exec as { agent?: unknown } | undefined)?.agent
  if (typeof agent === 'string' && agent !== '') return agent
  if (agent && typeof agent === 'object') {
    const id = (agent as { id?: unknown }).id
    if (typeof id === 'string' && id !== '') return id
  }
  return undefined
}

/** W2698/W2701: a run id learned from one tool result (run-create returns data.runId). */
function resultRunId(result: unknown): string | undefined {
  if (!result || typeof result !== 'object') return undefined
  const data = (result as { data?: unknown }).data
  if (data && typeof data === 'object') {
    const rid = (data as { runId?: unknown }).runId
    if (typeof rid === 'string' && rid !== '') return rid
    const id = (data as { id?: unknown }).id
    if (typeof id === 'string' && id.startsWith('run-')) return id
  }
  const rid2 = (result as { runId?: unknown }).runId
  return typeof rid2 === 'string' && rid2 !== '' ? rid2 : undefined
}

/** Build the DSH defineTool-compatible object without importing a host package. */
export function createDshOrcaTool(deps: HubToolDeps, defineTool?: (spec: Record<string, unknown>) => unknown): unknown {
  const handler = createOrcaHubHandler(deps)
  const spec = {
    // W2279：统一工具名 dsh_orca_hub（DS Bot 插件与 DSH bundle 同名；单一工具面）。
    name: 'dsh_orca_hub',
    description: DESCRIPTION,
    parameters: ORCA_HUB_PARAMETER_SCHEMA,
    // PTC 调度器只有 isConcurrencySafe(args)===true 才并行；默认未声明=exclusive，两个 worker-wait 就会串行。
    // 只把纯等待轮询的 worker-wait 标为可并发（其它 action 维持 exclusive）。
    isConcurrencySafe: (args: Record<string, unknown> = {}) => args.action === 'worker-wait',
    output: {
      schema: ORCA_HUB_OUTPUT_SCHEMA,
      render: (_args: unknown, value: unknown) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute: async (args: Record<string, unknown> = {}, exec?: unknown) => {
      // Only a successful run-create by the calling session creates the return-wake affinity.
      // Other actions (run-show/run-list/status/...) never write it — a reader cannot claim a run.
      const caller = callerSessionId(exec)
      const result = await handler(args, { callerSessionId: caller })
      if (caller && args.action === 'run-create' && result.ok === true) {
        const runId = resultRunId(result)
        if (runId) { try { deps.hub.noteRunCreator(caller, runId) } catch { /* affinity is best-effort */ } }
      }
      return result
    },
  }
  return defineTool ? defineTool(spec) : spec
}

export type { OrcaHubOptions }
