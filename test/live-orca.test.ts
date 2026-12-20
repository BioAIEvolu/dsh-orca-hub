import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { OrcaAdapter } from '../src/orca-adapter.ts'

// Live contract tests run only when explicitly enabled and an isolated Orca runtime
// exposes src\orca-runtime.json. They never spawn agents or touch the user's default Orca profile.
const profile = process.env.ORCA_TEST_PROFILE
const runtimeJson = profile ? join(profile, 'orca-runtime.json') : ''
const enabled = process.env.ORCA_LIVE_TEST === '1' && !!profile && existsSync(runtimeJson)
const fromHandle = process.env.ORCA_TEST_FROM ?? ''

test('live Orca contract: status/run/task reads are JSON and fail closed', { skip: !enabled || !fromHandle }, async () => {
  const adapter = new OrcaAdapter({
    binary: process.env.ORCA_CLI_PATH,
    env: { ...process.env, ORCA_USER_DATA_PATH: profile! },
    from: fromHandle,
    timeoutMs: 30000,
  })
  const status = await adapter.status()
  assert.equal(status.verb, 'status')
  const runs = await adapter.runList()
  assert.ok(Array.isArray(runs.result.runs))
  const created = await adapter.runCreate('dsh-orca-hub live contract ' + Date.now())
  const runId = created.result.runId
  assert.match(String(runId), /^run_/)
  const task = await adapter.taskCreate({ spec: 'contract task', taskTitle: 'contract', run: String(runId) })
  const taskId = task.result.taskId
  assert.match(String(taskId), /^task_/)
  const listed = await adapter.taskList({ run: String(runId) })
  assert.ok(Array.isArray(listed.result.tasks))
  await assert.rejects(
    () => adapter.workerStop('ctx_does_not_exist'),
    (error: unknown) => error instanceof Error && (error as { code?: string }).code === 'runtime-error',
  )
})
