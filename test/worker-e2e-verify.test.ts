import assert from 'node:assert/strict'
import { test } from 'node:test'
import { evaluateWorkerE2e, isValidWorkerSessionId } from '../src/worker-e2e-verify.ts'

const SID = '11111111-2222-4333-8444-555555555555'
function goodEvidence() {
  return {
    expected: { runId: 'run_demo_01', dispatchId: 'ctx_demo_01', workerSessionId: SID },
    events: [
      { source: 'orca-hub', type: 'worker-started', runId: 'run_demo_01', dispatchId: 'ctx_demo_01' },
      { source: 'orca-hub', type: 'worker-result', runId: 'run_demo_01', dispatchId: 'ctx_demo_01', workerSessionId: SID },
      { source: 'orca-hub', type: 'worker-stopped', runId: 'run_demo_01', dispatchId: 'ctx_demo_01', workerSessionId: SID },
    ],
    agentListOrcaSessionId: SID,
    affinity: { workers: { run_demo_01: SID } },
    liveExternalSessions: [SID],
    cleanup: { externalSessions: 0, eventRows: 0, worktreeExists: false, branchExists: false, terminalExists: false },
  }
}

test('worker-e2e verify: complete evidence passes every check', () => {
  const r = evaluateWorkerE2e(goodEvidence())
  assert.equal(r.ok, true, JSON.stringify(r.checks.filter((c) => !c.ok)))
  assert.ok(r.checks.find((c) => c.id === 'worker-result-workerSessionId')?.ok)
  assert.ok(r.checks.find((c) => c.id === 'live-external-session')?.ok)
  assert.ok(r.checks.find((c) => c.id === 'cleanup-external-sessions')?.ok)
})

test('worker-e2e verify: worker-result missing workerSessionId fails', () => {
  const e = goodEvidence()
  delete (e.events[1] as Record<string, unknown>).workerSessionId
  const r = evaluateWorkerE2e(e)
  assert.equal(r.ok, false)
  assert.equal(r.checks.find((c) => c.id === 'worker-result-workerSessionId')?.ok, false)
})

test('worker-e2e verify: handle-like workerSessionId and cleanup not zero fail', () => {
  assert.equal(isValidWorkerSessionId('term_abc'), false)
  assert.equal(isValidWorkerSessionId('dispatch:ctx_1'), false)
  const e = goodEvidence()
  ;(e.events[1] as Record<string, unknown>).workerSessionId = 'term_abc'
  ;(e as Record<string, unknown>).cleanup = { externalSessions: 1, eventRows: 4, worktreeExists: true, branchExists: false, terminalExists: false }
  const r = evaluateWorkerE2e(e)
  assert.equal(r.ok, false)
  assert.equal(r.checks.find((c) => c.id === 'worker-result-workerSessionId')?.ok, false)
  assert.equal(r.checks.find((c) => c.id === 'cleanup-external-sessions')?.ok, false)
  assert.equal(r.checks.find((c) => c.id === 'cleanup-leftovers')?.ok, false)
})

test('worker-e2e verify: agent-list mismatch and wrong event order fail', () => {
  const e = goodEvidence()
  ;(e as Record<string, unknown>).agentListOrcaSessionId = '22222222-2222-4333-8444-555555555555'
  e.events = [e.events[1], e.events[0], e.events[2]]
  const r = evaluateWorkerE2e(e)
  assert.equal(r.ok, false)
  assert.equal(r.checks.find((c) => c.id === 'agent-list-match')?.ok, false)
  assert.equal(r.checks.find((c) => c.id === 'event-order')?.ok, false)
})
