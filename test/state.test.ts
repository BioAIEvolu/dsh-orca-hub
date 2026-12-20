import test from 'node:test'
import assert from 'node:assert/strict'
import { ORCA_TASK_STATUSES, TASK_TRANSITIONS, canTransition, isTaskStatus, reachableFromPending, nextStatuses } from '../src/state.ts'

test('state machine is total and refuses unknown statuses', () => {
  for (const from of ORCA_TASK_STATUSES) {
    assert.ok(Array.isArray(TASK_TRANSITIONS[from]))
    for (const to of ORCA_TASK_STATUSES) {
      assert.equal(typeof canTransition(from, to), 'boolean')
    }
  }
  assert.equal(canTransition('pending', 'completed'), false)
  assert.equal(canTransition('unknown', 'ready'), false)
  assert.equal(isTaskStatus('nope'), false)
  assert.deepEqual(nextStatuses('completed'), [])
})

test('completed is terminal and all states are reachable from pending', () => {
  assert.deepEqual(TASK_TRANSITIONS.completed, [])
  const reachable = reachableFromPending()
  for (const s of ORCA_TASK_STATUSES) assert.ok(reachable.includes(s), s)
})

// Exhaustive property: no self-loops are declared and only terminal is completed.
test('no self transitions except none; completed has no outgoing', () => {
  for (const from of ORCA_TASK_STATUSES) {
    assert.ok(!TASK_TRANSITIONS[from].includes(from as never), from)
  }
  assert.deepEqual(TASK_TRANSITIONS.completed, [])
})
