import { isRecord } from './errors.ts'
import { extractWorkerSessionId } from './external-events.ts'

/**
 * Orca 1.4.321 worker-start / worker-show responses
 * omit orca_session_id; `orca agent list` exposes it as `orcaSessionId` keyed by
 * `paneKey` (tabId:leafId, kind='terminal'), while `orca terminal list` maps a
 * `term_...` handle (worker-start result `terminal`) to exact `tabId` + `leafId`.
 * Join is strictly on these exact keys — never guess by worktree/name/time alone,
 * and never treat a `term_` handle as a session id. Ambiguous or missing rows stay
 * unmatched (workerSessionId omitted).
 */

export type WorkerSessionMatch = { ok: true; sessionId: string; paneKey: string } | { ok: false; reason: string }

const TERMINAL_HANDLE_RE = /^term_[A-Za-z0-9-]{1,80}$/

function strOrUndef(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const s = v.trim()
  return s === '' ? undefined : s
}

function arrayFieldOf(value: unknown, keys: string[]): unknown[] | undefined {
  if (Array.isArray(value)) return value
  if (!isRecord(value)) return undefined
  for (const k of keys) if (Array.isArray(value[k])) return value[k] as unknown[]
  return undefined
}

/** Top-level terminal handle on a worker-start result (never launch.outcome.handle). */
export function extractWorkerTerminalHandle(result: Record<string, unknown> | undefined): string | undefined {
  if (!isRecord(result)) return undefined
  for (const key of ['terminal', 'terminalHandle']) {
    const s = strOrUndef(result[key])
    if (s && TERMINAL_HANDLE_RE.test(s)) return s
  }
  return undefined
}

/** Normalize a worktreeId for exact equality (separator and drive-letter case only). */
export function normalizeWorktreeId(value: unknown): string | undefined {
  const s = strOrUndef(value)
  if (!s) return undefined
  const unified = s.replace(/\\/g, '/')
  const fixDrive = (p: string) => (/^[A-Za-z]:/.test(p) ? p[0]!.toUpperCase() + p.slice(1) : p)
  const sep = unified.indexOf('::')
  return sep >= 0 ? unified.slice(0, sep + 2) + fixDrive(unified.slice(sep + 2)) : fixDrive(unified)
}

function paneKeyOfTermRow(row: Record<string, unknown>): string | undefined {
  const tabId = strOrUndef(row.tabId)
  const leafId = strOrUndef(row.leafId)
  if (!tabId || !leafId || tabId.includes(':') || leafId.includes(':')) return undefined
  return tabId + ':' + leafId
}

/** Exact terminal-handle -> paneKey -> agent-list row matcher (refuses ambiguity). */
export function matchWorkerSessionInLists(input: {
  terminalHandle?: string
  workspace?: string
  expectedAgent?: string
  terminals?: unknown
  agents?: unknown
}): WorkerSessionMatch {
  const termHandle = strOrUndef(input.terminalHandle)
  if (!termHandle || !TERMINAL_HANDLE_RE.test(termHandle)) return { ok: false, reason: 'no-terminal-handle' }
  const terminals = arrayFieldOf(input.terminals, ['terminals'])
  const agents = arrayFieldOf(input.agents, ['agents'])
  if (!terminals || !agents) return { ok: false, reason: 'bad-list-shape' }

  const termRows = terminals.filter((r): r is Record<string, unknown> => isRecord(r) && r.handle === termHandle)
  if (termRows.length === 0) return { ok: false, reason: 'terminal-not-found' }
  if (termRows.length > 1) return { ok: false, reason: 'terminal-ambiguous' }
  const tRow = termRows[0]!
  const paneKey = paneKeyOfTermRow(tRow)
  if (!paneKey) return { ok: false, reason: 'terminal-pane-missing' }

  const wTerm = normalizeWorktreeId(tRow.worktreeId)
  const wStart = normalizeWorktreeId(input.workspace)
  if (wTerm && wStart && wTerm !== wStart) return { ok: false, reason: 'worktree-mismatch' }

  const samePane = agents.filter((r): r is Record<string, unknown> => isRecord(r) && r.paneKey === paneKey)
  if (samePane.length === 0) return { ok: false, reason: 'agent-not-found' }
  const termCands = samePane.filter((r) => r.kind === 'terminal')
  if (termCands.length !== samePane.length || termCands.length === 0) return { ok: false, reason: 'kind-mismatch' }
  if (termCands.length > 1) return { ok: false, reason: 'agent-ambiguous' }
  const aRow = termCands[0]!

  const wAgent = normalizeWorktreeId(aRow.worktreeId)
  if (wTerm && wAgent && wTerm !== wAgent) return { ok: false, reason: 'worktree-mismatch' }
  const expAgent = strOrUndef(input.expectedAgent)
  const gotAgent = strOrUndef(aRow.agent)
  if (expAgent && gotAgent && expAgent.toLowerCase() !== gotAgent.toLowerCase()) return { ok: false, reason: 'agent-mismatch' }

  const sid = extractWorkerSessionId({ orcaSessionId: aRow.orcaSessionId })
  if (!sid) return { ok: false, reason: 'session-id-missing-or-invalid' }
  return { ok: true, sessionId: sid, paneKey }
}

interface AffinityLike {
  noteWorkerSession: (runId: string | undefined, workerSessionId: string | undefined) => boolean
  workerSessionFor: (runId?: string) => string | undefined
  flush: () => boolean
}

export interface WorkerSessionRegistryOptions {
  listTerminals: () => Promise<unknown>
  listAgents: () => Promise<unknown>
  intervalMs?: number
  maxAttempts?: number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

interface PendingSpec {
  terminalHandle: string
  runId?: string
  workspace?: string
  expectedAgent?: string
}

/**
 * Holds per-dispatch resolved session ids plus bounded background backfill when
 * `agent list` has not yet assigned orcaSessionId (e.g. hooks-trust prompt open).
 * Never blocks startWorker on human prompts; background timers are unref'd and
 * cancelled on success, budget exhaustion, release/stop, or cancelAll().
 */
export class WorkerSessionRegistry {
  private readonly affinity: AffinityLike
  private readonly opts: WorkerSessionRegistryOptions
  private readonly byDispatch = new Map<string, string>()
  private readonly pending = new Map<string, { timer: unknown; spec: PendingSpec }>()
  private readonly lastMiss = new Map<string, string>()

  constructor(affinity: AffinityLike, opts: WorkerSessionRegistryOptions) {
    this.affinity = affinity
    this.opts = opts
  }

  private defaultSetTimer(fn: () => void, ms: number): unknown {
    const t = setTimeout(fn, ms)
    t.unref?.()
    return t
  }

  private defaultClearTimer(h: unknown): void {
    clearTimeout(h as Parameters<typeof clearTimeout>[0])
  }

  private schedule(key: string, spec: PendingSpec, nextAttempt: number): void {
    const interval = this.opts.intervalMs !== undefined && this.opts.intervalMs > 0 ? this.opts.intervalMs : 3000
    const setT = this.opts.setTimer ?? ((fn: () => void, ms: number) => this.defaultSetTimer(fn, ms))
    const timer = setT(() => {
      if (this.pending.has(key)) void this.tick(key, nextAttempt)
    }, interval)
    this.pending.set(key, { timer, spec })
  }

  private async lookupOnce(spec: PendingSpec): Promise<WorkerSessionMatch> {
    try {
      const [termRes, agentRes] = await Promise.all([this.opts.listTerminals(), this.opts.listAgents()])
      return matchWorkerSessionInLists({
        terminalHandle: spec.terminalHandle,
        ...(spec.workspace !== undefined ? { workspace: spec.workspace } : {}),
        ...(spec.expectedAgent !== undefined ? { expectedAgent: spec.expectedAgent } : {}),
        terminals: termRes,
        agents: agentRes,
      })
    } catch {
      return { ok: false, reason: 'lookup-cli-error' }
    }
  }

  private record(dispatchId: string, runId: string | undefined, sessionId: string, flushNow: boolean): void {
    this.byDispatch.set(dispatchId, sessionId)
    if (runId !== undefined) {
      this.affinity.noteWorkerSession(runId, sessionId)
      if (flushNow) { try { this.affinity.flush() } catch { /* best-effort persistence */ } }
    }
  }

  private async tick(key: string, attempt: number): Promise<void> {
    const entry = this.pending.get(key)
    if (!entry) return
    const maxAttempts = this.opts.maxAttempts !== undefined && this.opts.maxAttempts > 0 ? this.opts.maxAttempts : 120
    const res = await this.lookupOnce(entry.spec)
    if (!this.pending.has(key)) return // cancelled while lookup was in flight
    if (res.ok) {
      this.cancel(key)
      this.record(key, entry.spec.runId, res.sessionId, true)
      return
    }
    this.lastMiss.set(key, res.reason)
    if (attempt >= maxAttempts) {
      this.cancel(key)
      return
    }
    this.schedule(key, entry.spec, attempt + 1)
  }

  /** Called inside startWorker for each successful worker-start. */
  async onStart(input: { dispatchId: string; runId?: string; result: Record<string, unknown>; agent?: string; externalEnabled: boolean }): Promise<string | undefined> {
    const direct = extractWorkerSessionId(input.result)
    if (direct !== undefined) {
      this.record(input.dispatchId, input.runId, direct, false)
      return direct
    }
    if (!input.externalEnabled) return undefined
    const termHandle = extractWorkerTerminalHandle(input.result)
    if (!termHandle) return undefined
    const ws = strOrUndef(input.result.workspace) ?? strOrUndef(input.result.worktreeId)
    const ag = strOrUndef(input.agent) ?? strOrUndef(input.result.agent)
    const spec: PendingSpec = {
      terminalHandle: termHandle,
      ...(input.runId !== undefined ? { runId: input.runId } : {}),
      ...(ws !== undefined ? { workspace: ws } : {}),
      ...(ag !== undefined ? { expectedAgent: ag } : {}),
    }
    const first = await this.lookupOnce(spec)
    if (first.ok) {
      this.record(input.dispatchId, input.runId, first.sessionId, false)
      return first.sessionId
    }
    this.lastMiss.set(input.dispatchId, first.reason)
    if (!this.pending.has(input.dispatchId)) this.schedule(input.dispatchId, spec, 1)
    return undefined
  }

  forDispatch(dispatchId?: string, runId?: string): string | undefined {
    if (typeof dispatchId === 'string' && this.byDispatch.has(dispatchId)) return this.byDispatch.get(dispatchId)
    return runId !== undefined ? this.affinity.workerSessionFor(runId) : undefined
  }

  cancel(dispatchId: string): void {
    const entry = this.pending.get(dispatchId)
    if (!entry) return
    if (entry.timer !== undefined) (this.opts.clearTimer ?? ((h: unknown) => this.defaultClearTimer(h)))(entry.timer)
    this.pending.delete(dispatchId)
  }

  cancelAll(): void {
    for (const key of [...this.pending.keys()]) this.cancel(key)
  }

  missReason(dispatchId: string): string | undefined {
    return this.lastMiss.get(dispatchId)
  }
}
