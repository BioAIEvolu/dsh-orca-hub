import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createOrcaHub } from '../src/hub.ts'
import { OrcaRunBindings, defaultStatePath, resolveStatePath } from '../src/bindings.ts'
import { OrcaJournal } from '../src/journal.ts'
import { createOrcaHubHandler } from '../src/tools.ts'
import { OrcaAdapter } from '../src/orca-adapter.ts'
import type { OrcaSpawnInput, OrcaSpawnOutput } from '../src/orca-adapter.ts'

const baseEnv: NodeJS.ProcessEnv = { PATH: '', ORCA_CLI_PATH: 'D:/fake/orca.exe' }

function scriptSpawn(script: Record<string, Partial<OrcaSpawnOutput>>) {
  const calls: OrcaSpawnInput[] = []
  const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    calls.push(input)
    const argv = input.args.join(' ')
    const hit = Object.entries(script).find(([key]) => argv.includes(key))
    return { exitCode: 0, stdout: '', stderr: '', ...(hit?.[1] ?? { exitCode: 0, stdout: '{"ok":true,"result":{}}' }) }
  }
  return { spawn, calls }
}

test('run bindings persist across instances and track the active run', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fnnp-bindings-'))
  const statePath = join(dir, 'state.json')
  const first = new OrcaRunBindings(statePath)
  first.bind('run_a', { objective: 'first goal' })
  first.bind('run_b', { objective: 'second goal' })
  assert.equal(first.active(), 'run_b')
  assert.ok(existsSync(statePath))

  const second = new OrcaRunBindings(statePath)
  assert.equal(second.active(), 'run_b')
  assert.deepEqual(second.list().map((row) => row.runId), ['run_b', 'run_a'])
  assert.equal(second.get('run_a')?.objective, 'first goal')
  assert.equal(second.setActive('run_a'), true)
  assert.equal(second.active(), 'run_a')
  assert.equal(second.setActive('run_missing'), false)
  rmSync(dir, { recursive: true, force: true })
})

test('a corrupt store is quarantined and the hub starts clean', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fnnp-bindings-'))
  const statePath = join(dir, 'state.json')
  writeFileSync(statePath, '{ not json', 'utf8')
  const bindings = new OrcaRunBindings(statePath)
  assert.equal(bindings.active(), undefined)
  assert.notEqual(bindings.lastError, undefined)
  assert.ok(!existsSync(statePath), 'corrupt file should be renamed away')
  rmSync(dir, { recursive: true, force: true })
})

test('journal keeps a bounded ring and filters by kind and run', () => {
  const journal = new OrcaJournal(3)
  journal.append({ at: 1, kind: 'run-created', phase: 'done', runId: 'run_a' })
  journal.append({ at: 2, kind: 'worker-started', phase: 'planned', runId: 'run_a' })
  journal.append({ at: 3, kind: 'task-created', phase: 'done', runId: 'run_b' })
  journal.append({ at: 4, kind: 'worker-started', phase: 'done', runId: 'run_a' })
  assert.equal(journal.size(), 3)
  const rows = journal.list()
  assert.deepEqual(rows.map((row) => row.at), [4, 3, 2])
  assert.deepEqual(journal.list({ runId: 'run_a', kind: 'worker-started' }).map((row) => row.at), [4, 2])
})

test('hub records bindings and journal entries for run-create and bind-run', async () => {
  const { spawn } = scriptSpawn({
    'run-create': { stdout: '{"ok":true,"result":{"runId":"run_new","objective":"build it"}}' },
    'run-use': { stdout: '{"ok":true,"result":{"id":"run_old"}}' },
  })
  const dir = mkdtempSync(join(tmpdir(), 'fnnp-hub-'))
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn, statePath: join(dir, 'state.json') })
  const created = await hub.createRun('build it')
  assert.equal(created.runId, 'run_new')
  assert.equal(hub.activeRunId(), 'run_new')
  await hub.bindRun('run_old')
  assert.equal(hub.activeRunId(), 'run_old')
  const bindings = hub.listBindings()
  assert.deepEqual(bindings.map((row) => row.runId), ['run_old', 'run_new'])
  const planned = hub.ledger({ kind: 'run-created', limit: 10 })
  assert.ok(planned.some((row) => row.phase === 'planned'))
  assert.ok(planned.some((row) => row.phase === 'done' && row.runId === 'run_new'))
  assert.ok(hub.ledger({ kind: 'run-created', runId: 'run_new' }).every((row) => row.runId === 'run_new'))
  rmSync(dir, { recursive: true, force: true })
})

test('worker-wait polls until the state leaves the active set', async () => {
  let shows = 0
  const { spawn } = scriptSpawn({})
  const pollSpawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    calls.push(input)
    shows += 1
    const state = shows >= 3 ? 'completed' : 'running'
    return { exitCode: 0, stdout: '{"ok":true,"result":{"dispatchId":"ctx_w","state":"' + state + '"}}', stderr: '' }
  }
  const calls: OrcaSpawnInput[] = []
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn: pollSpawn })
  const result = await hub.waitWorker('ctx_w', { maxWaitMs: 5000, pollMs: 10 })
  assert.equal(result.state, 'completed')
  const wait = result.wait as { polls: number; timedOut: boolean }
  assert.equal(wait.timedOut, false)
  assert.ok(wait.polls >= 3)
})

test('worker-wait reports timeout without throwing', async () => {
  const { spawn } = scriptSpawn({
    'worker-show': { stdout: '{"ok":true,"result":{"dispatchId":"ctx_w","state":"running"}}' },
  })
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn })
  const result = await hub.waitWorker('ctx_w', { maxWaitMs: 400, pollMs: 50 })
  assert.equal(result.state, 'running')
  const wait = result.wait as { timedOut: boolean; elapsedMs: number }
  assert.equal(wait.timedOut, true)
  assert.ok(wait.elapsedMs >= 300)
})

test('worker-wait surfaces a fail-closed error state for a dead dispatch', async () => {
  const { spawn } = scriptSpawn({
    'worker-show': { exitCode: 0, stdout: '{"ok":false,"error":{"code":"worker_identity_changed","message":"terminal identity changed"}}' },
  })
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn })
  const result = await hub.waitWorker('ctx_dead', { maxWaitMs: 1000, pollMs: 50 })
  assert.equal(result.state, 'error')
  assert.equal(result.orcaCode, 'worker_identity_changed')
})

test('selector_ambiguous failures gain a run hint and the active binding', async () => {
  const { spawn } = scriptSpawn({
    'gate-list': { exitCode: 0, stdout: '{"ok":false,"error":{"code":"selector_ambiguous","message":"More than one Orca workspace matched the current directory"}}' },
  })
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn, statePath: null })
  hub.bindings.bind('run_bound', { objective: 'bound' })
  await assert.rejects(
    () => hub.listGates(),
    (error: unknown) => {
      const err = error as { message?: string; detail?: { activeRunId?: string } }
      return err.message?.includes('pass runId (active binding: run_bound)') === true && err.detail?.activeRunId === 'run_bound'
    },
  )
})

test('adapter passes the configured cwd to the Orca spawn (R1)', async () => {
  const seen: string[] = []
  const spawnStub = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    seen.push(input.cwd ?? '(none)')
    return { exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }
  }
  const explicit = new OrcaAdapter({ env: baseEnv, spawn: spawnStub, cwd: 'D:/work/project' })
  await explicit.status()
  const envBased = new OrcaAdapter({ env: { ...baseEnv, ORCA_CWD: 'D:/elsewhere' }, spawn: spawnStub })
  await envBased.status()
  const fallback = new OrcaAdapter({ env: baseEnv, spawn: spawnStub })
  await fallback.status()
  assert.deepEqual(seen, ['D:/work/project', 'D:/elsewhere', process.cwd()])
})

test('statePath resolution: explicit wins over env, null opts out, env falls back to default', () => {
  assert.equal(resolveStatePath('D:/custom/state.json', {}), 'D:/custom/state.json')
  assert.equal(resolveStatePath(undefined, { ORCA_HUB_STATE_PATH: 'D:/env/state.json' }), 'D:/env/state.json')
  assert.equal(resolveStatePath(null, {}), undefined)
  const fallback = resolveStatePath(undefined, {})
  assert.ok(fallback !== undefined && fallback.includes('orca-hub'))
  assert.equal(defaultStatePath().includes('orca-hub'), true)
})

test('tool surface exposes run-bindings, ledger-list and worker-wait', async () => {
  const { spawn } = scriptSpawn({
    'run-create': { stdout: '{"ok":true,"result":{"runId":"run_tool","objective":"tool goal"}}' },
    // W2095: run-bindings 校验绑定是否仍在 Orca run 列表里——stub 必须含 run_tool，
    // 否则 stale 清理会（正确地）清掉 activeRunId。
    'run-list': { stdout: '{"ok":true,"result":{"runs":[{"id":"run_tool","objective":"tool goal"}]}}' },
    'worker-show': { stdout: '{"ok":true,"result":{"dispatchId":"ctx_t","state":"completed"}}' },
  })
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  const created = await handler({ action: 'run-create', objective: 'tool goal' })
  assert.equal(created.ok, true)
  const bindings = await handler({ action: 'run-bindings' })
  assert.equal(bindings.ok, true)
  assert.equal((bindings.data as Record<string, unknown>).activeRunId, 'run_tool')
  const ledger = await handler({ action: 'ledger-list', limit: 5 })
  assert.equal(ledger.ok, true)
  assert.ok(Array.isArray((ledger.data as unknown[])) && (ledger.data as unknown[]).length > 0)
  const waited = await handler({ action: 'worker-wait', dispatchId: 'ctx_t', maxWaitMs: 1000, pollMs: 50 })
  assert.equal(waited.ok, true)
  assert.equal((waited.data as Record<string, unknown>).state, 'completed')
})

test('R13: tool results stay lossless-JSON serializable on hostile Orca numbers', async () => {
  const { spawn } = scriptSpawn({
    'run-create': { stdout: '{"ok":true,"result":{"runId":"run_big","objective":"goal","huge":123456789012345678901,"weird":1e999,"nest":{"deeper":[-0,42]}}}' },
    'run-use': { stdout: '{"ok":true,"result":{"id":"run_big"}}' },
  })
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  const res = await handler({ action: 'run-create', objective: 'goal' })
  assert.equal(res.ok, true)
  const data = res.data as Record<string, unknown>
  assert.equal(data.huge, '123456789012345680000')
  const nest = data.nest as Record<string, unknown>
  assert.deepEqual(nest.deeper, [0, 42])
  // every number in the payload survives a JSON round trip (the lossless property the host enforces)
  const round = JSON.parse(JSON.stringify(res)) as unknown
  const walk = (value: unknown): void => {
    if (typeof value === 'number') { assert.ok(Number.isFinite(value), 'non-finite leaked'); assert.ok(Number.isSafeInteger(value) || !Number.isInteger(value), 'unsafe integer leaked') }
    else if (Array.isArray(value)) value.forEach(walk)
    else if (value && typeof value === 'object') Object.values(value).forEach(walk)
  }
  walk(round)
  await hub.bindRun('run_big')
})

test('R1: selector verbs without runId fail fast with guidance unless cwd is configured', async () => {
  const { spawn } = scriptSpawn({})
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  for (const action of ['gate-list', 'task-list', 'inbox']) {
    const res = await handler({ action })
    assert.equal(res.ok, false, action)
    const err = res.error as Record<string, unknown>
    assert.equal(err.code, 'invalid-argument')
    assert.ok(String(err.message).includes('run-bindings'), action + ' guidance')
    assert.ok(String(err.message).includes('ORCA_CWD'), action + ' cwd hint')
  }
  // with cwd configured the call reaches Orca (fake returns ok envelope)
  const hub2 = createOrcaHub({ env: baseEnv, from: 'term_x', spawn, cwd: 'D:/work/project', statePath: null })
  const handler2 = createOrcaHubHandler({ hub: hub2 })
  const ok = await handler2({ action: 'gate-list' })
  assert.equal(ok.ok, true)
})
