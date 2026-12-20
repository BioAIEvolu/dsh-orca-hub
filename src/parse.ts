import { OrcaHubError, isRecord } from './errors.ts'

export interface ParsedOutput {
  ok: boolean
  result?: Record<string, unknown>
  error?: { code?: string; message?: string; data?: Record<string, unknown> }
  raw?: unknown
}

/**
 * R13: numbers that cannot survive a JSON round-trip make host tool results
 * unserializable ("value is not lossless JSON"). Map non-finite numbers to null
 * and integers beyond the safe range to their digit string; everything else
 * passes through unchanged.
 */
export function losslessValue(value: unknown): unknown {
  // W2095: the host's remote-value gate (isRemoteJsonValue) rejects undefined
  // property values, BigInt and non-plain shapes — JSON.stringify silently hides
  // the first two, so normalize helpers that write explicit `legacy: undefined`
  // style keys produce receipts the host refuses. Drop undefined/function/symbol
  // members, map holes to null in arrays, and stringify BigInt values.
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    if (Object.is(value, -0)) return 0
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) return String(value)
    return value
  }
  // W2102: Array.from walks holes (unlike Array.prototype.map, which skips and
  // preserves them), so sparse-array holes really do become null and the result
  // is dense — as the comment above and the host contract both require.
  if (Array.isArray(value)) return Array.from(value, (item) => item === undefined ? null : losslessValue(item))
  if (isRecord(value)) {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined || typeof item === 'function' || typeof item === 'symbol') continue
      out[key] = losslessValue(item)
    }
    return out
  }
  return value
}

/** Parse the stable Orca CLI --json envelope without accepting prose or partial values. */
export function parseOrcaJson(stdout: string): ParsedOutput {
  const text = String(stdout ?? '').trim()
  if (!text) throw new OrcaHubError('unparseable', 'Orca CLI returned empty stdout')
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    throw new OrcaHubError('unparseable', `Orca CLI did not return JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (!isRecord(raw)) throw new OrcaHubError('unparseable', 'Orca CLI JSON envelope must be an object')
  const ok = raw.ok === true
  const result = isRecord(raw.result) ? raw.result : undefined
  if (ok && result === undefined) throw new OrcaHubError('unparseable', 'Orca CLI returned ok:true without an object result')
  if (!ok && !isRecord(raw.error)) throw new OrcaHubError('unparseable', 'Orca CLI returned ok:false without an error object')
  const rawError = isRecord(raw.error)
    ? {
        code: typeof raw.error.code === 'string' ? raw.error.code : undefined,
        message: typeof raw.error.message === 'string' ? raw.error.message : undefined,
        ...(isRecord(raw.error.data) ? { data: losslessValue(raw.error.data) as Record<string, unknown> } : {}),
      }
    : undefined
  // W2095: ParsedOutput members must never carry explicit undefined values — the
  // host's lossless gate rejects them even though JSON.stringify hides them.
  const error = rawError === undefined ? undefined
    : Object.fromEntries(Object.entries(rawError).filter(([, v]) => v !== undefined)) as typeof rawError
  return { ok, result: result === undefined ? undefined : losslessValue(result) as Record<string, unknown>, error, raw: losslessValue(raw) }
}

export function stringField(record: Record<string, unknown> | undefined, ...keys: string[]): string | undefined {
  if (!record) return undefined
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim() !== '') return value
  }
  return undefined
}

export function nestedRecord(record: Record<string, unknown> | undefined, ...keys: string[]): Record<string, unknown> | undefined {
  if (!record) return undefined
  for (const key of keys) {
    const value = record[key]
    if (isRecord(value)) return value
  }
  return undefined
}

export function arrayField<T = unknown>(record: Record<string, unknown> | undefined, ...keys: string[]): T[] | undefined {
  if (!record) return undefined
  for (const key of keys) {
    const value = record[key]
    if (Array.isArray(value)) return value as T[]
  }
  return undefined
}

export function normalizeRun(raw: unknown): Record<string, unknown> | undefined {
  if (!isRecord(raw)) return undefined
  const run = nestedRecord(raw, 'run') ?? raw
  const id = stringField(raw, 'id', 'runId', 'run_id') ?? stringField(run, 'id', 'runId', 'run_id')
  if (!id) return undefined
  const objective = stringField(raw, 'objective') ?? stringField(run, 'objective')
  const legacy = raw.legacy === true || run.legacy === true ? true : undefined
  return {
    id,
    ...(objective !== undefined ? { objective } : {}),
    ...(legacy !== undefined ? { legacy } : {}),
    raw,
  }
}

export function normalizeTask(raw: unknown): Record<string, unknown> | undefined {
  if (!isRecord(raw)) return undefined
  const task = nestedRecord(raw, 'task') ?? raw
  const id = stringField(raw, 'id', 'taskId', 'task_id') ?? stringField(task, 'id', 'taskId', 'task_id')
  if (!id) return undefined
  const status = stringField(raw, 'status') ?? stringField(task, 'status') ?? 'unknown'
  const title = stringField(raw, 'title', 'task_title', 'taskTitle', 'display_name')
    ?? stringField(task, 'title', 'task_title', 'taskTitle', 'display_name')
  const displayName = stringField(raw, 'display_name', 'displayName') ?? stringField(task, 'display_name', 'displayName')
  const assignee = stringField(raw, 'assignee_handle', 'assigneeHandle') ?? stringField(task, 'assignee_handle', 'assigneeHandle')
  const spec = stringField(raw, 'spec') ?? stringField(task, 'spec')
  return {
    id,
    status,
    ...(title !== undefined ? { title } : {}),
    ...(displayName !== undefined ? { displayName } : {}),
    ...(assignee !== undefined ? { assignee } : {}),
    ...(spec !== undefined ? { spec } : {}),
    raw,
  }
}

export function normalizeWorker(raw: unknown): Record<string, unknown> | undefined {
  if (!isRecord(raw)) return undefined
  const dispatch = nestedRecord(raw, 'dispatch')
  const worker = nestedRecord(raw, 'worker')
  const dispatchId = stringField(raw, 'dispatchId', 'dispatch_id')
    ?? stringField(dispatch, 'dispatchId', 'dispatch_id', 'id')
    ?? stringField(worker, 'dispatchId', 'dispatch_id', 'id')
    ?? stringField(raw, 'id')
  if (!dispatchId) return undefined
  const run = nestedRecord(raw, 'run')
  const taskId = stringField(raw, 'taskId', 'task_id') ?? stringField(dispatch, 'taskId', 'task_id') ?? stringField(worker, 'taskId', 'task_id')
  const runId = stringField(raw, 'runId', 'run_id') ?? stringField(dispatch, 'runId', 'run_id') ?? stringField(worker, 'runId', 'run_id') ?? stringField(run, 'id')
  const state = stringField(raw, 'state', 'status') ?? stringField(worker, 'state', 'status') ?? stringField(dispatch, 'state', 'status')
  const stage = stringField(raw, 'stage') ?? stringField(worker, 'stage')
  const liveness = stringField(raw, 'liveness')
  const activity = stringField(raw, 'activity')
  const agent = stringField(raw, 'agent') ?? stringField(worker, 'agent')
  const mode = stringField(raw, 'mode', 'modeDetail') ?? stringField(worker, 'mode')
  const terminal = stringField(raw, 'terminal', 'assignee_handle', 'terminalHandle')
    ?? stringField(worker, 'terminal', 'assignee_handle', 'terminalHandle')
    ?? stringField(dispatch, 'assignee_handle', 'assigneeHandle')
  const workspace = stringField(raw, 'workspace', 'worktree') ?? stringField(worker, 'workspace', 'worktree')
  return {
    dispatchId,
    ...(taskId !== undefined ? { taskId } : {}),
    ...(runId !== undefined ? { runId } : {}),
    ...(state !== undefined ? { state } : {}),
    ...(stage !== undefined ? { stage } : {}),
    ...(liveness !== undefined ? { liveness } : {}),
    ...(activity !== undefined ? { activity } : {}),
    ...(agent !== undefined ? { agent } : {}),
    ...(mode !== undefined ? { mode } : {}),
    ...(terminal !== undefined ? { terminal } : {}),
    ...(workspace !== undefined ? { workspace } : {}),
    raw,
  }
}
