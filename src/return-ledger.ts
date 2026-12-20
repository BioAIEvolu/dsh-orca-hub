/**
 * Return ledger (W2329 phase 2b; W2323 §4.1.5/6).
 *
 * Durable, bounded journal of observed deliveries and their disposition, kept
 * for idempotent delivery and post-restart reconciliation (W2326 B2).
 *
 * Storage discipline (W2323 §4.1.5, amended W2337 per user decision): the
 * ledger ALSO stores message content (fromHandle/subject/body/payload) so a
 * restart neither loses pending long messages nor re-delivers delivered ones.
 * Every record passes the shared redaction layer (redactDeep) BEFORE it reaches
 * the in-memory map or the file — key-shaped strings inside bodies are masked
 * on disk and in every later read; the tool egress layer redacts again (both
 * layers are idempotent). Original (un-redacted) bodies never touch disk.
 *
 * The file is JSONL (one record per line) and is replayed on construction, so
 * a Host restart sees the same de-duplication set and pending list as before.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { redactDeep } from './errors.ts'

export const RETURN_STATUS = {
  PENDING: 'pending',
  DELIVERED: 'delivered',
  FAILED: 'failed',
}

const MAX_RECORDS = 5_000

/** Deterministic, idempotent request id (same shape as the watcher's helper). */
export function requestKey(d: Record<string, unknown> | ReturnDelivery | null | undefined): string {
  // W2329: three stable segments, identical to the watcher's requestIdOf — the
  // mailbox is anchored by the watcher invocation, not the payload.
  return [d?.runtimeId ?? '-', d?.runId ?? '-', d?.deliveryId ?? d?.messageId ?? '-'].join('/')
}

/**
 * Create a ledger bound to one JSONL file.
 * @param {object} options
 * @param {string} options.filePath - durable JSONL path (created on first write).
 * @param {() => number} [options.now] - injectable clock.
 * @param {(event: string, detail?: object) => void} [options.log] - diagnostic sink.
 */
export interface ReturnLedgerOptions {
  filePath?: string
  now?: () => number
  log?: (event: string, detail?: Record<string, unknown>) => void
}
export interface ReturnDelivery {
  runtimeId?: string | null
  runId?: string | null
  mailbox?: string | null
  deliveryId?: string | null
  messageId?: string | null
  type?: string
  fromHandle?: string | null
  subject?: string | null
  body?: string | null
  payload?: unknown
}
export function createReturnLedger(options: ReturnLedgerOptions) {
  const filePath = options?.filePath
  // W2332: filePath is optional — undefined means a memory-only ledger (no disk
  // writes at all). Used when the host has no state file to anchor beside.
  const now = options?.now ?? (() => Date.now())
  const log = options?.log ?? (() => {})

  /** id → latest record (replayed from disk on construction). */
  const byId = new Map()
  let appended = 0

  function replay() {
    if (typeof filePath !== 'string' || filePath === '' || !existsSync(filePath)) return
    let raw = ''
    try { raw = readFileSync(filePath, 'utf8') } catch { return }
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (trimmed === '') continue
      try {
        const rec = JSON.parse(trimmed)
        if (rec && typeof rec === 'object' && typeof rec.requestId === 'string') byId.set(rec.requestId, rec)
      } catch { /* one damaged line is tolerated; the rest still replays */ }
    }
    log('ledger.replayed', { file: filePath, records: byId.size })
  }
  replay()

  function append(record: Record<string, unknown>) {
    if (typeof filePath !== 'string' || filePath === '') return // memory-only
    try {
      mkdirSync(dirname(filePath), { recursive: true })
      // W2337 blocker D (W2336 review N8): no per-line cap — a 5,000-char body
      // used to be SILENTLY dropped here (no file line, no error), so the
      // message vanished from return-pending after a restart. Bounded growth
      // stays with MAX_RECORDS via compact(); a long body is a long line now.
      const line = JSON.stringify(record)
      appendFileSync(filePath, line + '\n', 'utf8')
      appended += 1
    } catch { /* persistence failure must not throw into the delivery path */ }
  }

  /**
   * Compact the file to the latest record per id (bounded growth).
   * W2331: undelivered records are NEVER evicted — compact keeps every pending
   * record and trims only the oldest delivered ones beyond the cap.
   */
  function compact() {
    if (typeof filePath !== 'string' || filePath === '') return // memory-only
    if (byId.size > MAX_RECORDS) {
      const all = [...byId.values()]
      const pendingRecords = all.filter((r) => r.status !== RETURN_STATUS.DELIVERED)
      const deliveredRecords = all.filter((r) => r.status === RETURN_STATUS.DELIVERED)
      const keepDelivered = deliveredRecords.slice(-Math.max(0, MAX_RECORDS - pendingRecords.length))
      byId.clear()
      for (const rec of [...pendingRecords, ...keepDelivered]) byId.set(rec.requestId, rec)
      log('ledger.compacted', { keptPending: pendingRecords.length, keptDelivered: keepDelivered.length, evicted: deliveredRecords.length - keepDelivered.length })
    }
    try {
      const tmp = filePath + '.tmp'
      const body = [...byId.values()].map((r) => JSON.stringify(r)).join('\n')
      if (existsSync(filePath)) renameSync(filePath, filePath + '.old')
      writeFileSync(tmp, body, 'utf8')
      renameSync(tmp, filePath)
      try { if (existsSync(filePath + '.old')) unlinkSync(filePath + '.old') } catch { /* advisory */ }
      log('ledger.compacted', { records: byId.size })
    } catch { /* advisory only */ }
  }

  /**
   * Record an observed delivery as pending. Idempotent: an id already
   * delivered stays delivered; an id already pending is not duplicated.
   * @param {object} delivery - { runtimeId, runId, mailbox, deliveryId, type? }.
   * @returns {{ requestId: string, status: string, duplicate: boolean }}
   */
  function recordPending(delivery: ReturnDelivery) {
    const requestId = requestKey(delivery)
    const existing = byId.get(requestId)
    if (existing?.status === RETURN_STATUS.DELIVERED) return { requestId, status: RETURN_STATUS.DELIVERED, duplicate: true }
    if (existing?.status === RETURN_STATUS.PENDING) return { requestId, status: RETURN_STATUS.PENDING, duplicate: true }
    const raw = {
      requestId,
      status: RETURN_STATUS.PENDING,
      runtimeId: delivery?.runtimeId ?? null,
      runId: delivery?.runId ?? null,
      mailbox: delivery?.mailbox ?? null,
      deliveryId: delivery?.deliveryId ?? delivery?.messageId ?? null,
      type: typeof delivery?.type === 'string' ? delivery.type : 'unknown',
      // W2335: preserve message content fields — the host needs these to find the worker
      fromHandle: typeof delivery?.fromHandle === 'string' ? delivery.fromHandle : null,
      subject: typeof delivery?.subject === 'string' ? delivery.subject : null,
      body: typeof delivery?.body === 'string' ? delivery.body : null,
      payload: delivery?.payload ?? null,
      observedAt: new Date(now()).toISOString(),
    }
    // W2337: redact BEFORE the map and the file — both store the same masked
    // record, so a restart replays exactly what an in-process read would see.
    const rec = redactDeep(raw) as typeof raw
    byId.set(requestId, rec)
    append(rec)
    if (appended >= 500) { appended = 0; compact() }
    return { requestId, status: rec.status, duplicate: false }
  }

  /** Mark a request delivered (idempotent). */
  function markDelivered(requestId: string) {
    const rec = byId.get(requestId)
    if (!rec) return false
    if (rec.status === RETURN_STATUS.DELIVERED) return true
    rec.status = RETURN_STATUS.DELIVERED
    rec.deliveredAt = new Date(now()).toISOString()
    append(rec)
    return true
  }

  /** Mark a request failed (stays pending for reconciliation retries). */
  function markFailed(requestId: string, reason?: string) {
    const rec = byId.get(requestId)
    if (!rec) return false
    rec.status = RETURN_STATUS.PENDING
    rec.lastError = String(reason ?? '').slice(0, 200)
    rec.failedAt = new Date(now()).toISOString()
    append(redactDeep(rec) as Record<string, unknown>)
    return true
  }

  /** Whether an id was already delivered. */
  function isDelivered(requestId: string) { return byId.get(requestId)?.status === RETURN_STATUS.DELIVERED }

  /**
   * Mark a delivery as already consumed by an in-band read (Bot's own
   * check/inbox): record pending then flip to delivered in one step. This is
   * the W2333 reconciliation hook — messages the Bot consumed through its own
   * mailbox reads never re-deliver from the ledger.
   * @param {object} delivery - { runtimeId, runId, deliveryId, type?, ... }.
   * @returns {{ requestId: string, status: string }}
   */
  function markSeen(delivery: Record<string, unknown>) {
    const rec = recordPending(delivery)
    markDelivered(rec.requestId)
    return { requestId: rec.requestId, status: RETURN_STATUS.DELIVERED }
  }

  /** Pending list, optionally filtered by run. */
  function listPending(runId?: string | null) {
    return [...byId.values()].filter((r) => r.status === RETURN_STATUS.PENDING && (runId === undefined || r.runId === runId))
  }

  /** Diagnostics (ids/timings only). */
  function snapshot() { return { records: byId.size, pending: listPending().length, file: filePath } }

  /** W2420 (W2402 defect 1): distinct runIds seen across ALL records (any status) —
   * the reload/restart reconciliation source for watchers of in-progress runs.
   * Bounded: byId is compact-capped (MAX_RECORDS). */
  function knownRunIds(): string[] {
    const out = new Set<string>()
    for (const rec of byId.values()) {
      if (typeof rec.runId === 'string' && rec.runId.trim() !== '') out.add(rec.runId)
    }
    return [...out]
  }

  /** W2428 (W2426 P2-2): distinct runIds that still have UNDELIVERED records — the
   * reconciliation source that does NOT accumulate finished runs forever. */
  function knownPendingRunIds(): string[] {
    const out = new Set<string>()
    for (const rec of byId.values()) {
      if (rec.status === RETURN_STATUS.PENDING && typeof rec.runId === 'string' && rec.runId.trim() !== '') out.add(rec.runId)
    }
    return [...out]
  }

  return { recordPending, markDelivered, markFailed, markSeen, isDelivered, listPending, snapshot, requestKey, knownRunIds, knownPendingRunIds }
}

