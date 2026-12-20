import test from 'node:test'
import assert from 'node:assert/strict'
import type { OrcaSpawnInput, OrcaSpawnOutput } from '../src/orca-adapter.ts'
import { OrcaAdapter, createOrcaAdapter, type OrcaAdapterOptions } from '../src/orca-adapter.ts'
import { OrcaHubError } from '../src/errors.ts'

function fakeSpawn(responses: Array<Partial<OrcaSpawnOutput>>) {
  const calls: OrcaSpawnInput[] = []
  const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    calls.push(input)
    const next = responses.shift() ?? { exitCode: 0, stdout: '{"ok":true,"result":{}}' }
    return { exitCode: 0, stdout: '', stderr: '', ...next }
  }
  return { spawn, calls }
}

function envWith(path = 'D:/fake/orca.exe'): NodeJS.ProcessEnv {
  return { PATH: '', ORCA_CLI_PATH: path }
}

test('parse envelope ok and rejects prose/partial values', async () => {
  const opts: OrcaAdapterOptions = { binary: process.execPath, env: envWith(), from: 'term_x' }
  const adapter = new OrcaAdapter({ ...opts, dryRun: false, spawn: fakeSpawn([{ stdout: '{"ok":true,"result":{"runId":"run_1","objective":"o"}}' }]).spawn })
  const call = await adapter.runCreate('ship it')
  assert.equal(call.result.runId, 'run_1')
  const bad = new OrcaAdapter({ ...opts, spawn: fakeSpawn([{ stdout: 'not json' }]).spawn })
  await assert.rejects(() => bad.status(), (e: unknown) => e instanceof OrcaHubError && e.code === 'unparseable')
})

test('every orchestration verb passes --json and sender flags only where needed', async () => {
  const { spawn, calls } = fakeSpawn([])
  const adapter = new OrcaAdapter({ env: envWith(), from: 'term_a', spawn, workerBaseBranchAuto: false })
  await adapter.runCreate('goal')
  await adapter.taskCreate({ spec: 'spec', run: 'run_1', deps: '[]' })
  await adapter.taskList({ run: 'run_1' })
  await adapter.taskList({})
  await adapter.workerStart({ task: 'task_1', agent: 'codex', worktree: 'new-top-level', name: 'w1' })
  await adapter.workerShow('d1')
  await adapter.workerRead('d1', 'auto', 'c1', 20)
  await adapter.workerStop('d1')
  await adapter.workerRelease('d1')
  await adapter.gateCreate({ task: 'task_1', question: 'ok?' })
  await adapter.gateResolve('g1', 'yes')
  await adapter.gateList('run_1')
  await adapter.inbox('run_1')
  assert.equal(calls.length, 13)
  for (const c of calls) {
    assert.ok(c.args[0])
    assert.ok(c.args.includes('--json'), c.args.join(' '))
  }
  const runCall = calls[0]!.args
  assert.deepEqual(runCall.slice(1, 2), ['orchestration'])
  assert.equal(runCall[2], 'run-create')
  assert.ok(runCall.includes('--from'))
  const taskListRun = calls[2]!.args
  assert.ok(!taskListRun.includes('--from'), 'task-list --run is run-scoped and skips sender')
  const taskListGlobal = calls[3]!.args
  assert.ok(taskListGlobal.includes('--from'), 'task-list without --run uses sender')
  const worker = calls[4]!.args
  assert.ok(worker.includes('--task') && worker.includes('--agent') && worker.includes('codex'))
})

test('workerStart requires agent and task/spec; run-create requires objective', async () => {
  const adapter = new OrcaAdapter({ env: envWith(), from: 'term_a', spawn: fakeSpawn([]).spawn })
  await assert.rejects(() => adapter.workerStart({ task: 't', agent: '' } as never), (e: unknown) => e instanceof OrcaHubError && e.code === 'no-agent')
  await assert.rejects(() => adapter.workerStart({ agent: 'codex' } as never), (e: unknown) => e instanceof OrcaHubError && e.code === 'invalid-argument')
  await assert.rejects(() => adapter.runCreate(''), (e: unknown) => e instanceof OrcaHubError && e.code === 'invalid-argument')
})

test('fail-closed on non-zero exit and ok:false envelopes; no invented ids', async () => {
  const failExit = new OrcaAdapter({ env: envWith(), from: 'term_a', spawn: fakeSpawn([{ exitCode: 1, stderr: 'boom', stdout: '{"ok":false,"error":{"code":"invalid_argument","message":"bad"}}' }]).spawn })
  await assert.rejects(() => failExit.workerShow('d1'), (e: unknown) => e instanceof OrcaHubError && e.code === 'runtime-error')
  const noSender = new OrcaAdapter({ env: { ...envWith(), ORCA_TERMINAL_HANDLE: '' }, spawn: fakeSpawn([]).spawn })
  await assert.rejects(() => noSender.runCreate('x'), (e: unknown) => e instanceof OrcaHubError && e.code === 'no-sender')
  const okFalse = new OrcaAdapter({ env: envWith(), from: 'term_a', spawn: fakeSpawn([{ stdout: '{"ok":false,"error":{"code":"runtime_error","message":"not installed"}}' }]).spawn })
  await assert.rejects(() => okFalse.workerStart({ task: 't', agent: 'dsh' }), (e: unknown) => e instanceof OrcaHubError && e.code === 'runtime-error')
})

test('dryRun records argv and never calls spawn', async () => {
  const { spawn, calls } = fakeSpawn([])
  const adapter = new OrcaAdapter({ env: envWith(), dryRun: true, spawn })
  const result = await adapter.runCreate('goal')
  assert.equal(result.result.dryRun, true)
  assert.equal(result.args[0], 'orchestration')
  assert.equal(result.args[1], 'run-create')
  assert.equal(calls.length, 0)
})
test('terminal verbs map to the orca terminal group and never take --from', async () => {
  const { spawn, calls } = fakeSpawn([])
  const adapter = new OrcaAdapter({ env: envWith(), from: 'term_a', spawn })
  await adapter.terminalList()
  await adapter.terminalCreate({ worktree: 'path:/p', title: 'chief', command: 'cmd', keepOpen: true })
  assert.equal(calls.length, 2)
  const listArgs = calls[0]!.args
  assert.deepEqual(listArgs.slice(1, 3), ['terminal', 'list'])
  assert.ok(!listArgs.includes('--from'))
  const createArgs = calls[1]!.args
  assert.deepEqual(createArgs.slice(1, 3), ['terminal', 'create'])
  assert.ok(createArgs.includes('--worktree') && createArgs.includes('--title') && createArgs.includes('--keep-open'))
  assert.ok(!createArgs.includes('--from'))
})


// ---------- W2401: stale coordinator handle (autoFrom liveness) ----------

test('W2401: stale cached autoFrom → stable_pane_required → invalidate → re-discover → retry once with the new handle', async () => {
  const calls: string[][] = []
  let terminalListCount = 0
  const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    const argv = input.args.join(' ')
    calls.push(input.args)
    if (argv.includes('terminal list')) {
      terminalListCount += 1
      if (terminalListCount === 1) return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { terminals: [{ handle: 'term_dead', title: 'DS Bot Orca Hub' }] } }), stderr: '' }
      return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { terminals: [] } }), stderr: '' }
    }
    if (argv.includes('terminal create')) return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { handle: 'term_new' } }), stderr: '' }
    if (argv.includes('run-create')) {
      if (argv.includes('term_dead')) return { exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'stable_pane_required', message: 'The coordinator terminal has no stable pane identity.' } }), stderr: '' }
      return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { runId: 'run_ok' } }), stderr: '' }
    }
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
  }
  const { OrcaAdapterCore } = await import('../src/orca-adapter-core.ts')
  const adapter = new (class extends OrcaAdapterCore {})({ spawn, env: { ORCA_TERMINAL_HANDLE: '' } })
  const receipt = await adapter.call('run-create', ['objective o'])
  assert.equal((receipt.result as { runId: string }).runId, 'run_ok', 'recovered on the same action call')
  const creates = calls.filter((a) => a.join(' ').includes('run-create'))
  assert.equal(creates.length, 2, 'exactly one retry')
  assert.ok(creates[0]!.join(' ').includes('term_dead'), 'first attempt used the stale cache')
  assert.ok(creates[1]!.join(' ').includes('term_new'), 'retry used the freshly created handle')
  assert.equal(terminalListCount, 2, 'probe + re-discovery')
  assert.equal((adapter as unknown as { senderHandle: string }).senderHandle, 'term_new', 'cache now holds the live handle')
})

test('W2401: alive cached handle → no re-discovery, throttle avoids a second probe', async () => {
  const calls: string[][] = []
  let terminalListCount = 0
  const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    const argv = input.args.join(' ')
    calls.push(input.args)
    if (argv.includes('terminal list')) {
      terminalListCount += 1
      return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { terminals: [{ handle: 'term_alive', title: 'DS Bot Orca Hub', connected: true }] } }), stderr: '' }
    }
    if (argv.includes('terminal create')) { calls.push(['UNEXPECTED terminal-create']); return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { handle: 'x' } }), stderr: '' } }
    if (argv.includes('run-create')) return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { runId: 'run_ok' } }), stderr: '' }
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
  }
  const { OrcaAdapterCore } = await import('../src/orca-adapter-core.ts')
  const adapter = new (class extends OrcaAdapterCore {})({ spawn, env: { ORCA_TERMINAL_HANDLE: '' } })
  await adapter.ensureSender()
  assert.equal((adapter as unknown as { senderHandle: string }).senderHandle, 'term_alive')
  const afterFirst = terminalListCount // discovery listing (not a liveness probe)
  await adapter.ensureSender()
  const afterSecond = terminalListCount
  assert.ok(afterSecond > afterFirst, 'second call probes liveness once (first verification)')
  await adapter.ensureSender()
  assert.equal(terminalListCount, afterSecond, 'throttled: no third probe within the window')
  assert.equal(calls.filter((a) => a.join(' ').includes('terminal create')).length, 0, 'alive handle → no re-creation')
})

test('W2401: probe failure counts as dead (dispatch rule) → cache cleared', async () => {
  const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    if (input.args.join(' ').includes('terminal-list')) return { exitCode: 1, stdout: 'boom', stderr: '' }
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
  }
  const { OrcaAdapterCore } = await import('../src/orca-adapter-core.ts')
  const adapter = new (class extends OrcaAdapterCore {})({ spawn, env: { ORCA_TERMINAL_HANDLE: '' } })
  ;(adapter as unknown as { autoFrom?: string }).autoFrom = 'term_dead'
  await assert.rejects(() => adapter.ensureSender(), /no-sender|coordinator terminal handle/, 'probe failure = dead → rediscovery attempted → throws')
  assert.equal((adapter as unknown as { senderHandle: string | undefined }).senderHandle, undefined, 'cache cleared, nothing adopted')
})


// ---------- W2420: pilot defects (base branch, vm-env-doctor no-envelope) ----------

test('W2420 defect 2: worker-start new-top-level defaults --base-branch to the cwd\'s CURRENT branch (real git probe)', async () => {
  const { spawn, calls } = fakeSpawn([])
  // workerBaseBranchAuto defaults ON; cwd = this repo checkout (a real git repo, branch main).
  // The probe spawns REAL git, so keep a working PATH and pin the cwd to this checkout.
  const adapter = new OrcaAdapter({ env: { ...envWith(), PATH: process.env.PATH }, cwd: 'D:/Project/DSH/dsh-orca-hub', from: 'term_a', spawn })
  await adapter.workerStart({ task: 'task_1', agent: 'codex', worktree: 'new-top-level', name: 'w1' })
  const ws = calls.find((c) => c.args.join(' ').includes('worker-start'))!
  const bi = ws.args.indexOf('--base-branch')
  assert.ok(bi >= 0, 'W2420: --base-branch is defaulted for new-top-level (was repo default branch master in W2402)')
  assert.equal(ws.args[bi + 1], 'main', 'the base is the cwd CURRENT branch (this repo checks out main)')
  // pinned base wins over the probe
  await adapter.workerStart({ task: 'task_2', agent: 'codex', worktree: 'new-top-level', name: 'w2', baseBranch: 'release/1' })
  const ws2 = calls.filter((c) => c.args.join(' ').includes('worker-start')).pop()!
  const bi2 = ws2.args.indexOf('--base-branch')
  assert.equal(ws2.args[bi2 + 1], 'release/1', 'explicit --base-branch wins')
})

test('W2420 defect 2b: existing-worktree starts never carry --base-branch (creation flags are rejected there)', async () => {
  const { spawn, calls } = fakeSpawn([])
  const adapter = new OrcaAdapter({ env: envWith(), from: 'term_a', spawn })
  await adapter.workerStart({ task: 'task_1', agent: 'codex', worktree: 'current' })
  await adapter.workerStart({ task: 'task_2', agent: 'codex' })
  for (const c of calls.filter((x) => x.args.join(' ').includes('worker-start'))) {
    assert.equal(c.args.includes('--base-branch'), false, 'no base probe/flag without a new worktree')
  }
})

test('W2420 defect 4: vm-env-doctor no-envelope — the FLAT doctor report becomes the result (exit 0 and exit 1 forms)', async () => {
  const doctorReport = { worktreePath: 'D:\\Project\\DSH', ok: true, checks: [{ id: 'tool.git', status: 'pass' }, { id: 'workspace.path', status: 'fail' }] }
  {
    const { spawn, calls } = fakeSpawn([{ exitCode: 0, stdout: JSON.stringify(doctorReport) }])
    const adapter = createOrcaAdapter({ env: envWith(), from: 'term_a', spawn })
    const receipt = await adapter.vmEnvDoctor({})
    assert.equal((receipt.result as { ok: boolean }).ok, true, 'doctor\'s own verdict surfaces')
    assert.deepEqual((receipt.result as { checks: Array<{ id: string }> }).checks.map((x) => x.id), ['tool.git', 'workspace.path'])
    assert.ok(calls[0]!.args.join(' ').includes('doctor'), 'still speaks the vm env doctor command')
  }
  {
    // exit 1 + ok:false is still a RESULT (the doctor ran and reported findings), not a CLI failure
    const failing = { ...doctorReport, ok: false }
    const { spawn } = fakeSpawn([{ exitCode: 1, stdout: JSON.stringify(failing) }])
    const adapter = createOrcaAdapter({ env: envWith(), from: 'term_a', spawn })
    const receipt = await adapter.vmEnvDoctor({})
    assert.equal((receipt.result as { ok: boolean }).ok, false, 'findings report survives a non-zero exit')
  }
  {
    // non-JSON output still fails closed
    const { spawn } = fakeSpawn([{ exitCode: 0, stdout: 'not json at all' }])
    const adapter = createOrcaAdapter({ env: envWith(), from: 'term_a', spawn })
    await assert.rejects(() => adapter.vmEnvDoctor({}), /vm-env-doctor did not return JSON/)
  }
})

test('W2401: explicit config from is never silently swapped (stable_pane_required propagates, no probe)', async () => {
  const calls: string[][] = []
  const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    const argv = input.args.join(' ')
    calls.push(input.args)
    if (argv.includes('run-create')) return { exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'stable_pane_required', message: 'dead explicit handle' } }), stderr: '' }
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
  }
  const { OrcaAdapterCore } = await import('../src/orca-adapter-core.ts')
  const adapter = new (class extends OrcaAdapterCore {})({ spawn, from: 'term_explicit' })
  await assert.rejects(() => adapter.call('run-create', ['objective o']), /stable_pane_required/)
  const creates = calls.filter((a) => a.join(' ').includes('run-create'))
  assert.equal(creates.length, 1, 'explicit identity: no auto-retry')
  assert.equal(calls.filter((a) => a.join(' ').includes('terminal-list')).length, 0, 'explicit identity: no probe')
})

test('W2401: multi-candidate fail-closed survives the re-resolve path (stale cache → discovery hits ambiguity)', async () => {
  const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    const argv = input.args.join(' ')
    if (argv.includes('terminal list')) return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { terminals: [] } }), stderr: '' }
    if (argv.includes('terminal create')) return { exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'selector_ambiguous', message: 'Multiple workspaces matched.', data: { workspaces: [{ selector: 'path:D:/a' }, { selector: 'path:D:/b' }] } } }), stderr: '' }
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
  }
  const { OrcaAdapterCore } = await import('../src/orca-adapter-core.ts')
  const adapter = new (class extends OrcaAdapterCore {})({ spawn, env: { ORCA_TERMINAL_HANDLE: '' } })
  ;(adapter as unknown as { autoFrom?: string }).autoFrom = 'term_dead'
  await assert.rejects(() => adapter.ensureSender(), /matched multiple Orca workspaces/)
  assert.equal((adapter as unknown as { senderHandle: string | undefined }).senderHandle, undefined, 'fail-closed: no handle adopted')
})
