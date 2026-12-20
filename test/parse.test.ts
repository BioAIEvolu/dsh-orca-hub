import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeRun, normalizeTask, normalizeWorker } from '../src/parse.ts'

test('normalizeRun accepts run.id and runId envelope shapes', () => {
  assert.equal(normalizeRun({ run: { id: 'run_1', objective: 'o' } })?.id, 'run_1')
  assert.equal(normalizeRun({ runId: 'run_2' })?.id, 'run_2')
  assert.equal(normalizeRun({ run: { id: 'run_3' } })?.objective, undefined)
})

test('normalizeTask accepts task.id and taskId envelope shapes', () => {
  assert.equal(normalizeTask({ task: { id: 'task_1', status: 'ready', title: 'T' } })?.id, 'task_1')
  assert.equal(normalizeTask({ taskId: 'task_2', status: 'pending' })?.id, 'task_2')
})

test('normalizeWorker accepts worker-start and worker-show dispatch shapes', () => {
  const start = normalizeWorker({ dispatchId: 'ctx_1', taskId: 'task_1', runId: 'run_1', state: 'ready', agent: 'claude', terminal: 'term_1' })
  assert.equal(start?.dispatchId, 'ctx_1')
  assert.equal(start?.taskId, 'task_1')
  assert.equal(start?.runId, 'run_1')
  assert.equal(start?.agent, 'claude')
  const show = normalizeWorker({ dispatch: { id: 'ctx_2', taskId: 'task_2', runId: 'run_2' }, worker: { state: 'working', stage: 'input_accepted' }, projection: { runId: 'run_2' } })
  assert.equal(show?.dispatchId, 'ctx_2')
  assert.equal(show?.taskId, 'task_2')
  assert.equal(show?.runId, 'run_2')
  assert.equal(show?.state, 'working')
})

test('R13: losslessValue maps non-finite and oversized integers to serializable forms', async () => {
  const { losslessValue, parseOrcaJson } = await import('../src/parse.ts')
  assert.equal(losslessValue(1e999), null)
  assert.equal(losslessValue(-1e999), null)
  assert.equal(Object.is(losslessValue(-0), -0), false)
  assert.equal(losslessValue(123456789012345678901), '123456789012345680000')
  assert.equal(losslessValue(0.25), 0.25)
  assert.equal(losslessValue(42), 42)
  const nested = losslessValue({ a: [1, { b: 1e999 }], c: Number.POSITIVE_INFINITY })
  assert.deepEqual(nested, { a: [1, { b: null }], c: null })
  // real-shaped CLI envelope: parse applies the normalization automatically
  const parsed = parseOrcaJson('{"ok":true,"result":{"runId":"run_x","tokens":1e999,"total":12345678901234567890}}')
  assert.equal((parsed.result as Record<string, unknown>).tokens, null)
  assert.equal((parsed.result as Record<string, unknown>).total, '12345678901234567000')
})
