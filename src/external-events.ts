import fs from 'node:fs'
import path from 'node:path'
import { isRecord, redactDeep } from './errors.ts'

/**
 * External collaborator event stream — a generic JSONL
 * file Agent Office (or any local consumer) can read to visualize Orca workers.
 *
 * Default OFF (hard acceptance: nothing is written and no file/directory is created
 * unless externalEvents.enabled === true and a target file path resolves). One JSON object
 * per line:
 *   { source, type, at, runId?, dispatchId?, workerSessionId?, callerSessionId?, subject?, detail? }
 * Minimal metadata only — never worker prompt/body, commands, paths or credentials.
 */
export type ExternalEventType =
  | 'worker-started'
  | 'worker-result'
  | 'worker-stopped'
  | 'worker-failed'

export interface ExternalEvent {
  source: 'orca-hub'
  type: ExternalEventType
  /** ISO-8601 timestamp string. */
  at: string
  runId?: string
  dispatchId?: string
  /** orca_session_id from the worker-start response when present (never a term_ handle). */
  workerSessionId?: string
  /** DS Bot session that used the hub tool (run affinity caller). */
  callerSessionId?: string
  subject?: string
  detail?: Record<string, unknown>
}

export interface ExternalEventsConfig {
  /** Default false — nothing written, no file created. */
  enabled?: boolean
  /** Explicit JSONL path; defaults to external-events.jsonl next to the state file. */
  filePath?: string
}

const MAX_SEEN = 2000
const MAX_SUBJECT_CHARS = 160

/** Default path next to state.json; null when statePath is unset (never cwd-relative). */
export function defaultExternalEventsPath(statePath?: string | null): string | null {
  if (typeof statePath !== 'string' || statePath === '') return null
  return path.join(path.dirname(statePath), 'external-events.jsonl')
}

// Values that name a terminal/run/dispatch mailbox handle are NOT an orca_session_id.
const NON_SESSION_HANDLE_RE = /^(?:term_|terminal:|dispatch:|run:)/i
const SESSION_ID_KEYS = [
  'orca_session_id',
  'orcaSessionId',
  'assignee_orca_session_id',
  'assigneeOrcaSessionId',
  'agent_session_id',
  'agentSessionId',
  'session_id',
  'sessionId',
]

function sessionIdFromContainer(container: Record<string, unknown> | undefined): string | undefined {
  if (!container) return undefined
  for (const key of SESSION_ID_KEYS) {
    const v = container[key]
    if (typeof v !== 'string') continue
    const s = v.trim()
    if (s === '' || s.length > 128 || NON_SESSION_HANDLE_RE.test(s)) continue
    return s
  }
  return undefined
}

/**
 * Extract orca_session_id from a worker-start result (raw unwrapped result or merged hub result).
 * Never falls back to launch.outcome.handle / terminal handles; returns undefined when absent.
 */
export function extractWorkerSessionId(result: Record<string, unknown> | undefined): string | undefined {
  if (!isRecord(result)) return undefined
  const launch = isRecord(result.launch) ? result.launch : undefined
  const outcome = launch && isRecord(launch.outcome) ? launch.outcome : undefined
  const raw = isRecord(result.raw) ? result.raw : undefined
  const containers: Array<Record<string, unknown> | undefined> = [
    result,
    isRecord(result.worker) ? result.worker : undefined,
    launch,
    outcome,
    isRecord(result.session) ? result.session : undefined,
    raw,
    raw && isRecord(raw.launch) ? raw.launch : undefined,
  ]
  for (const c of containers) {
    const id = sessionIdFromContainer(c)
    if (id !== undefined) return id
  }
  return undefined
}

function cleanOptString(v: string | undefined, maxChars = 200): string | undefined {
  if (typeof v !== 'string') return undefined
  const s = v.trim()
  if (s === '') return undefined
  return s.length > maxChars ? s.slice(0, maxChars) : s
}

/** Build a JSON-safe, redacted, minimal-metadata event object with no undefined members. */
export function sanitizeExternalEvent(event: ExternalEvent): ExternalEvent {
  const clean: ExternalEvent = { source: 'orca-hub', type: event.type, at: String(event.at || new Date().toISOString()) }
  const runId = cleanOptString(event.runId)
  const dispatchId = cleanOptString(event.dispatchId)
  const workerSessionId = cleanOptString(event.workerSessionId, 128)
  const callerSessionId = cleanOptString(event.callerSessionId)
  const subject = cleanOptString(event.subject, MAX_SUBJECT_CHARS)
  if (runId !== undefined) clean.runId = runId
  if (dispatchId !== undefined) clean.dispatchId = dispatchId
  if (workerSessionId !== undefined && !NON_SESSION_HANDLE_RE.test(workerSessionId)) clean.workerSessionId = workerSessionId
  if (callerSessionId !== undefined) clean.callerSessionId = callerSessionId
  if (subject !== undefined) clean.subject = subject
  if (isRecord(event.detail)) {
    const detail: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(event.detail)) {
      if (v === undefined || v === null || typeof v === 'function' || typeof v === 'symbol') continue
      if (typeof v === 'string') detail[k] = v.slice(0, 200)
      else if (typeof v === 'number' || typeof v === 'boolean') detail[k] = v
    }
    if (Object.keys(detail).length > 0) clean.detail = detail
  }
  return redactDeep(clean) as ExternalEvent
}

export class ExternalEventWriter {
  private readonly seen = new Set<string>()
  readonly filePath: string | null
  constructor(filePath: string | null) {
    this.filePath = typeof filePath === 'string' && filePath !== '' ? filePath : null
  }
  get enabled(): boolean {
    return typeof this.filePath === 'string' && this.filePath !== ''
  }

  private remember(key: string): void {
    this.seen.add(key)
    if (this.seen.size > MAX_SEEN) {
      const oldest = this.seen.values().next().value
      if (typeof oldest === 'string') this.seen.delete(oldest)
    }
  }

  /**
   * Append one sanitized JSONL event; NEVER throws — visualization must not break hub flows.
   * Returns true only when a line was actually written; false when disabled, duplicate or on
   * write failure. A failed write does NOT consume the dedupe key.
   */
  append(event: ExternalEvent, dedupeKey?: string): boolean {
    if (!this.enabled || typeof this.filePath !== 'string') return false
    const key = typeof dedupeKey === 'string' && dedupeKey !== '' ? dedupeKey : undefined
    if (key !== undefined && this.seen.has(key)) return false
    try {
      const line = JSON.stringify(sanitizeExternalEvent(event)) + '\n'
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      fs.appendFileSync(this.filePath, line, 'utf8')
      if (key !== undefined) this.remember(key)
      return true
    } catch {
      return false
    }
  }
}
