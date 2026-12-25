import fs from 'node:fs'
import path from 'node:path'

/**
 * W2698/W2701/W2703: session affinity for return-wake.
 * - runs: runId → sessionId. Only the run creator sets it (successful run-create path);
 *   later calls from other sessions cannot overwrite. Explicit owner-only return-rebind transfers are audited in rebinds[].
 * - woken: delivery keys (ledger requestId = runtimeId/runId/deliveryId) whose
 *   followup was already enqueued — retries of the same delivery never wake twice.
 * - No lastCaller fallback: an unknown/missing runId stays ledger-only (never guess).
 * Persisted at return-affinity.json next to the state file. Writes happen only on
 * change and are debounced; a process-exit hook flushes pending state so affinity
 * is not lost on normal exit. Memory stays authoritative; a failed write is retried
 * by the next flush and never rolls back the in-memory map.
 */
export interface AffinityRebindRecord {
  at: string
  runId: string
  from: string
  to: string
  actor: string
  reason?: string
}

export interface AffinityData {
  runs: Record<string, string>
  woken?: Record<string, true>
  /** runId → orca worker session id (orca_session_id from worker-start); omitted from disk when empty. */
  workers?: Record<string, string | string[]>
  /** Explicit owner-transfer audit trail (oldest→newest, bounded at 200 records). */
  rebinds?: AffinityRebindRecord[]
}

const RUN_CAP = 200
const WOKEN_CAP = 500
const PERSIST_DEBOUNCE_MS = 300

/** Affinity file lives next to the state file; memory-only when statePath is unset/null. */
export function affinityPathFor(statePath?: string | null): string | null {
  if (typeof statePath !== 'string' || statePath === '') return null
  return path.join(path.dirname(statePath), 'return-affinity.json')
}

export class ReturnAffinity {
  private data: AffinityData = { runs: {} }
  private readonly filePath: string | null | undefined
  private dirty = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private lastPersistAt = 0
  private writes = 0

  constructor(filePath?: string | null) {
    this.filePath = filePath
    if (!filePath) return
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as AffinityData
      if (raw && typeof raw === 'object' && raw.runs && typeof raw.runs === 'object') {
        const runs: Record<string, string> = {}
        for (const [k, v] of Object.entries(raw.runs)) if (typeof v === 'string' && v !== '') runs[k] = v
        const woken: Record<string, true> = {}
        if (raw.woken && typeof raw.woken === 'object') for (const [k, v] of Object.entries(raw.woken)) if (v === true) woken[k] = true
        const workers: Record<string, string | string[]> = {}
        if (raw.workers && typeof raw.workers === 'object') for (const [k, v] of Object.entries(raw.workers)) {
          if (typeof v === 'string' && v !== '') workers[k] = v
          else if (Array.isArray(v)) { const a = v.filter((x): x is string => typeof x === 'string' && x !== ''); if (a.length === 1) workers[k] = a[0]!; else if (a.length > 1) workers[k] = a }
        }
        const rebinds: AffinityRebindRecord[] = []
        if (Array.isArray(raw.rebinds)) for (const v of raw.rebinds) {
          if (v && typeof v === 'object' && typeof v.at === 'string' && typeof v.runId === 'string' && typeof v.from === 'string' && typeof v.to === 'string' && typeof v.actor === 'string') rebinds.push({ at: v.at, runId: v.runId, from: v.from, to: v.to, actor: v.actor, ...(typeof v.reason === 'string' ? { reason: v.reason } : {}) })
        }
        this.data = {
          runs,
          ...(Object.keys(woken).length > 0 ? { woken } : {}),
          ...(Object.keys(workers).length > 0 ? { workers } : {}),
          ...(rebinds.length > 0 ? { rebinds } : {}),
        }
      }
    } catch { /* missing/corrupt file → empty affinity (memory fallback) */ }
    registerFlush(this)
  }

  /** Record a run's creator session (successful run-create path only). Change-only: returns true when a new mapping was added. */
  note(sessionId: string, runId?: string): boolean {
    if (typeof sessionId !== 'string' || sessionId === '') return false
    if (typeof runId !== 'string' || runId === '') return false
    if (Object.prototype.hasOwnProperty.call(this.data.runs, runId)) return false
    this.data.runs[runId] = sessionId
    const keys = Object.keys(this.data.runs)
    if (keys.length > RUN_CAP) for (const k of keys.slice(0, keys.length - RUN_CAP)) delete this.data.runs[k]
    this.touch()
    return true
  }

  /**
   * Explicit, auditable ownership transfer: only the current owner may hand a run to another session.
   * Returns ok=false and changes nothing on any rejection (no-binding / missing-actor / not-owner).
   */
  rebind(runId: string, toSessionId: string, meta: { actor?: string; reason?: string } = {}): { ok: boolean; changed: boolean; from?: string; to?: string; error?: string } {
    if (typeof runId !== 'string' || runId === '') return { ok: false, changed: false, error: 'invalid-run-id' }
    if (typeof toSessionId !== 'string' || toSessionId === '') return { ok: false, changed: false, error: 'invalid-session-id' }
    const from = this.data.runs[runId]
    if (from === undefined) return { ok: false, changed: false, error: 'no-binding' }
    if (typeof meta.actor !== 'string' || meta.actor === '') return { ok: false, changed: false, error: 'missing-actor' }
    if (meta.actor !== from) return { ok: false, changed: false, from, to: toSessionId, error: 'not-owner' }
    if (from === toSessionId) return { ok: true, changed: false, from, to: toSessionId }
    this.data.runs[runId] = toSessionId
    const reason = typeof meta.reason === 'string' && meta.reason.trim() !== '' ? meta.reason.trim().slice(0, 200) : undefined
    const rec: AffinityRebindRecord = { at: new Date().toISOString(), runId, from, to: toSessionId, actor: meta.actor, ...(reason !== undefined ? { reason } : {}) }
    if (!this.data.rebinds) this.data.rebinds = []
    this.data.rebinds.push(rec)
    if (this.data.rebinds.length > 200) this.data.rebinds.splice(0, this.data.rebinds.length - 200)
    this.touch()
    return { ok: true, changed: true, from, to: toSessionId }
  }

  /** Read the explicit rebind audit trail (all runs, or one). */
  rebindsFor(runId?: string): AffinityRebindRecord[] {
    const all = this.data.rebinds ?? []
    return runId === undefined ? all.map((r) => ({ ...r })) : all.filter((r) => r.runId === runId).map((r) => ({ ...r }))
  }

  forRun(runId?: string): string | undefined {
    return typeof runId === 'string' && this.data.runs[runId] ? this.data.runs[runId] : undefined
  }

  /** Whether this delivery key already had its followup enqueued (idempotent retry guard). */
  hasWoken(deliveryKey: string): boolean {
    return typeof deliveryKey === 'string' && this.data.woken?.[deliveryKey] === true
  }

  /** Remember that this delivery key was enqueued. Change-only; returns true when newly recorded. */
  markWoken(deliveryKey: string): boolean {
    if (typeof deliveryKey !== 'string' || deliveryKey === '') return false
    if (!this.data.woken) this.data.woken = {}
    if (this.data.woken[deliveryKey] === true) return false
    this.data.woken[deliveryKey] = true
    const keys = Object.keys(this.data.woken)
    if (keys.length > WOKEN_CAP) for (const k of keys.slice(0, keys.length - WOKEN_CAP)) delete this.data.woken[k]
    this.touch()
    return true
  }

  /** Completed disk writes (diagnostics/tests). */
  get persistCount(): number { return this.writes }

  private touch(): void {
    this.dirty = true
    if (!this.filePath) return
    if (this.timer) return
    const wait = Math.max(0, PERSIST_DEBOUNCE_MS - (Date.now() - this.lastPersistAt))
    this.timer = setTimeout(() => { this.timer = null; this.flush() }, wait)
    ;(this.timer as unknown as { unref?: () => void }).unref?.()
  }

  /** Persist the latest in-memory state now (no-op when nothing changed). */
  flush(): boolean {
    if (this.timer) { clearTimeout(this.timer); this.timer = null }
    if (!this.dirty) return true
    if (!this.filePath) { this.dirty = false; return true }
    try {
      const tmp = this.filePath + '.tmp'
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8')
      fs.renameSync(tmp, this.filePath)
      this.dirty = false
      this.lastPersistAt = Date.now()
      this.writes += 1
      return true
    } catch { return false }
  }
  /** Record a run's Orca worker session id (change-only debounced persist; true when changed). */
  noteWorkerSession(runId: string | undefined, workerSessionId: string | undefined): boolean {
    if (typeof runId !== 'string' || runId.trim() === '') return false
    if (typeof workerSessionId !== 'string' || workerSessionId.trim() === '') return false
    const rk = runId.trim(), ws = workerSessionId.trim()
    if (!this.data.workers) this.data.workers = {}
    const cur = this.data.workers[rk]
    if (cur === ws || (Array.isArray(cur) && cur.includes(ws))) return false
    if (cur === undefined) this.data.workers[rk] = ws
    else if (Array.isArray(cur)) cur.push(ws)
    else this.data.workers[rk] = [cur, ws]
    const keys = Object.keys(this.data.workers)
    if (keys.length > RUN_CAP) for (const k of keys.slice(0, keys.length - RUN_CAP)) delete this.data.workers[k]
    this.touch()
    return true
  }

  /** Persisted Orca worker session id for a run (orca_session_id), when known AND unambiguous. */
  workerSessionFor(runId?: string): string | undefined {
    if (typeof runId !== 'string' || !this.data.workers) return undefined
    const v = this.data.workers[runId]
    return typeof v === 'string' ? v : undefined
  }

  /** all persisted worker session ids for a run (multi-worker runs keep every one). */
  workerSessionsFor(runId?: string): string[] {
    if (typeof runId !== 'string' || !this.data.workers) return []
    const v = this.data.workers[runId]
    return typeof v === 'string' ? [v] : Array.isArray(v) ? [...v] : []
  }

}

const pendingFlush = new Set<ReturnAffinity>()
let exitHooked = false
function registerFlush(affinity: ReturnAffinity): void {
  pendingFlush.add(affinity)
  if (exitHooked) return
  exitHooked = true
  try { process.once('exit', () => { for (const item of pendingFlush) { try { item.flush() } catch {} } }) } catch {}
}
