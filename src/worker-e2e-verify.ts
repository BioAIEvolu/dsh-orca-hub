/**
 * Deterministic checks for a dsh-orca-hub worker end-to-end verification
 * (post-run evidence JSON). Pure data in, pass/fail checks out — no I/O.
 */

export interface WorkerE2eCheck {
  id: string
  ok: boolean
  detail: string
}

export interface WorkerE2eResult {
  ok: boolean
  checks: WorkerE2eCheck[]
}

type Rec = Record<string, unknown>

function isRec(v: unknown): v is Rec {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : []
}

const NON_SESSION_HANDLE = /^(?:term_|terminal:|dispatch:|run:)/i

export function isValidWorkerSessionId(v: unknown): boolean {
  if (typeof v !== 'string') return false
  const s = v.trim()
  return s !== '' && s.length <= 128 && !NON_SESSION_HANDLE.test(s)
}

function liveSessionsOf(value: unknown): string[] {
  const out: string[] = []
  for (const row of asArray(value)) {
    if (typeof row === 'string') out.push(row)
    else if (isRec(row)) {
      const s = row.workerSessionId ?? row.session ?? row.sessionId
      if (typeof s === 'string') out.push(s)
    }
  }
  return out
}

/**
 * Evaluate a worker-e2e evidence snapshot.
 * Required shape (see docs/embedded-skill.md):
 *   expected: { runId?, dispatchId?, workerSessionId? },
 *   events: the JSONL rows read back from external-events.jsonl,
 *   agentListOrcaSessionId: independent agent list row's orcaSessionId,
 *   affinity: parsed return-affinity.json,
 *   liveExternalSessions: session ids seen in Agent Office live.js before cleanup,
 *   cleanup: { externalSessions, eventRows, worktreeExists, branchExists, terminalExists }.
 */
export function evaluateWorkerE2e(input: unknown): WorkerE2eResult {
  const root: Rec = isRec(input) ? input : {}
  const expected: Rec = isRec(root.expected) ? root.expected : {}
  const events = asArray(root.events).filter(isRec)
  const byType = (t: string): Rec[] => events.filter((e) => e.type === t)
  const results = byType('worker-result')
  const stopped = byType('worker-stopped')
  const expectedSid = typeof expected.workerSessionId === 'string' ? expected.workerSessionId : undefined
  const agentSid = typeof root.agentListOrcaSessionId === 'string' ? root.agentListOrcaSessionId : undefined
  const wantSid = expectedSid ?? agentSid
  const checks: WorkerE2eCheck[] = []
  const add = (id: string, ok: boolean, detail: string): void => { checks.push({ id, ok, detail }) }

  add('worker-started', byType('worker-started').length > 0, 'worker-started event present=' + (byType('worker-started').length > 0))

  const resultSid = results.find((e) => isValidWorkerSessionId(e.workerSessionId))?.workerSessionId
  add('worker-result-workerSessionId', typeof resultSid === 'string' && (wantSid === undefined || resultSid === wantSid), 'worker-result workerSessionId=' + String(resultSid ?? '(missing)') + ' expected=' + String(wantSid ?? '(any valid)'))

  const stoppedSid = stopped.find((e) => isValidWorkerSessionId(e.workerSessionId))?.workerSessionId
  add('worker-stopped-workerSessionId', typeof stoppedSid === 'string' && (wantSid === undefined || stoppedSid === wantSid), 'worker-stopped workerSessionId=' + String(stoppedSid ?? '(missing)'))

  add('agent-list-match', agentSid !== undefined && isValidWorkerSessionId(agentSid) && typeof resultSid === 'string' && resultSid === agentSid, 'agentListOrcaSessionId=' + String(agentSid ?? '(missing)') + ' equals worker-result=' + String(typeof resultSid === 'string' ? resultSid : '(missing)'))

  const affinity = isRec(root.affinity) ? root.affinity : undefined
  const workers = affinity && isRec(affinity.workers) ? affinity.workers : undefined
  const runId = typeof expected.runId === 'string' ? expected.runId : (typeof results[0]?.runId === 'string' ? results[0].runId : undefined)
  const affVal = runId && workers ? workers[runId] : undefined
  const affSids = typeof affVal === 'string' ? [affVal] : Array.isArray(affVal) ? affVal.filter((x): x is string => typeof x === 'string') : []
  add('affinity-workers', typeof resultSid === 'string' && affSids.includes(resultSid), 'affinity.workers[' + String(runId ?? '(no runId)') + ']=' + JSON.stringify(affVal ?? null))

  const live = liveSessionsOf(root.liveExternalSessions)
  add('live-external-session', resultSid !== undefined && live.includes(String(resultSid)), 'liveExternalSessions=' + JSON.stringify(live))

  const cleanup = isRec(root.cleanup) ? root.cleanup : {}
  add('cleanup-external-sessions', cleanup.externalSessions === 0, 'cleanup.externalSessions=' + String(cleanup.externalSessions))
  add('cleanup-leftovers', cleanup.eventRows === 0 && cleanup.worktreeExists === false && cleanup.branchExists === false && cleanup.terminalExists === false,
    'cleanup=' + JSON.stringify({ eventRows: cleanup.eventRows, worktreeExists: cleanup.worktreeExists, branchExists: cleanup.branchExists, terminalExists: cleanup.terminalExists }))
  add('no-worker-failed', byType('worker-failed').length === 0, 'worker-failed events=' + byType('worker-failed').length)

  const idx = (t: string): number => events.findIndex((e) => e.type === t)
  const starts = idx('worker-started'), res = idx('worker-result'), stp = idx('worker-stopped')
  add('event-order', starts >= 0 && res > starts && stp > res, 'indices start/result/stopped=' + starts + '/' + res + '/' + stp)

  return { ok: checks.every((c) => c.ok), checks }
}
