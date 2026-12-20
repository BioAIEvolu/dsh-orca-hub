import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { OrcaAdapter } from '../src/orca-adapter.ts'

// Live E2E against an isolated headless Orca runtime. Never touches the user's Orca profile.
const profile = process.env.ORCA_TEST_PROFILE
const enabled = process.env.ORCA_LIVE_TEST === '1' && !!profile && existsSync(join(profile, 'orca-runtime.json'))
const fromHandle = process.env.ORCA_TEST_FROM ?? ''
const agent = process.env.ORCA_TEST_AGENT ?? 'codex'

test('live E2E: run -> task -> worker-start -> task-list -> stop/release', { skip: !enabled || !fromHandle, timeout: 240000 }, async () => {
  const adapter = new OrcaAdapter({
    binary: process.env.ORCA_CLI_PATH,
    env: { ...process.env, ORCA_USER_DATA_PATH: profile! },
    from: fromHandle,
    timeoutMs: 120000,
  })
  const suffix = Date.now().toString(36)
  const run = await adapter.runCreate('dsh-orca-hub E2E ' + suffix)
  const runId = String(run.result.runId)
  assert.match(runId, /^run_/)

  const task = await adapter.taskCreate({ spec: 'E2E worker task ' + suffix, taskTitle: 'E2E ' + suffix, run: runId })
  const taskId = String(task.result.taskId)
  assert.match(taskId, /^task_/)

  const started = await adapter.workerStart({
    task: taskId,
    run: runId,
    agent,
    worktree: 'new-top-level',
    name: 'e2e-' + suffix,
    timeoutMs: 180000,
  })
  const dispatchId = String(started.result.dispatchId)
  assert.match(dispatchId, /^ctx_/)
  assert.equal(started.result.taskId, taskId)
  assert.equal(started.result.runId, runId)
  // An agent that is slow to boot reports 'starting' (still live); both mean the dispatch exists.
  assert.ok(['ready', 'starting', 'starting_agent'].includes(String(started.result.state)), String(started.result.state))
  assert.ok(typeof started.result.terminal === 'string' || typeof started.result.workspace === 'string')

  // Observation stays JSON and reports the dispatch back.
  const shown = await adapter.workerShow(dispatchId)
  assert.equal(shown.result.dispatchId, dispatchId)
  assert.equal(shown.result.taskId, taskId)
  assert.ok(typeof shown.result.state === 'string')

  const tasks = await adapter.taskList({ run: runId })
  const rows = tasks.result.tasks as Array<Record<string, unknown>>
  assert.ok(rows.some((row) => row.id === taskId && row.status === 'dispatched'), JSON.stringify(rows))

  // Read output only while the worker identity is still live; a stopped worker's
  // terminal no longer resolves to its exact process by design (worker_identity_changed).
  try {
    await adapter.workerRead(dispatchId, 'terminal', undefined, 3)
  } catch (error) {
    const code = (error as { detail?: { orcaCode?: string } }).detail?.orcaCode
    assert.ok([
      'worker_identity_changed',
      'archive_unavailable',
      'output_empty',
    ].includes(String(code)), String(code))
  }

  const stopped = await adapter.workerStop(dispatchId)
  assert.equal(stopped.result.state, 'stopped')
  const released = await adapter.workerRelease(dispatchId)
  assert.ok(['released', 'already_released', 'retained', 'release_pending'].includes(String(released.result.state)))
})
