import test from 'node:test'
import fs, { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
      if (terminalListCount === 1) return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { terminals: [{ handle: 'term_dead', title: 'DS Bot Orca Hub', connected: true, verdict: 'live' }] } }), stderr: '' }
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

test('non-live coordinator terminals are never adopted — explicit no-sender error', async () => {
  const { spawn, calls } = fakeSpawn([{ stdout: JSON.stringify({ ok: true, result: { terminals: [
    { handle: 'term_exited', title: 'DS Bot Orca Hub', connected: false, verdict: 'exited' },
    { handle: 'term_unknown', title: 'DS Bot Orca Hub' },
  ] } }) }])
  const { OrcaAdapterCore } = await import('../src/orca-adapter-core.ts')
  const adapter = new (class extends OrcaAdapterCore {})({ spawn, env: { ORCA_TERMINAL_HANDLE: '' } })
  await assert.rejects(() => adapter.ensureSender(), (error: unknown) => {
    const e = error as OrcaHubError
    assert.equal(e.code, 'no-sender')
    assert.match(e.message, /none is live\/connected/)
    assert.match(e.message, /term_exited/)
    assert.match(e.message, /term_unknown/)
    return true
  })
  assert.equal((adapter as unknown as { senderHandle: string | undefined }).senderHandle, undefined)
  assert.equal(calls.length, 1, 'only terminal-list; never selects an exited row or falls into terminal-create')
  assert.ok(calls.every((c) => !c.args.join(' ').includes('terminal create')))
})

test('multiple live coordinator terminals fail closed — no silent pick', async () => {
  const { spawn, calls } = fakeSpawn([{ stdout: JSON.stringify({ ok: true, result: { terminals: [
    { handle: 'term_live_a', title: 'DS Bot Orca Hub', connected: true, verdict: 'live' },
    { handle: 'term_live_b', title: 'DS Bot Orca Hub', connected: true, verdict: 'live' },
    { handle: 'term_exited', title: 'DS Bot Orca Hub', connected: false, verdict: 'exited' },
  ] } }) }])
  const { OrcaAdapterCore } = await import('../src/orca-adapter-core.ts')
  const adapter = new (class extends OrcaAdapterCore {})({ spawn, env: { ORCA_TERMINAL_HANDLE: '' } })
  await assert.rejects(() => adapter.ensureSender(), (error: unknown) => {
    const e = error as OrcaHubError
    assert.match(e.message, /Multiple live "DS Bot Orca Hub" terminals found/)
    assert.match(e.message, /term_live_a/)
    assert.match(e.message, /term_live_b/)
    return true
  })
  assert.equal((adapter as unknown as { senderHandle: string | undefined }).senderHandle, undefined)
  assert.equal(calls.length, 1, 'fail-closed: no terminal-create after ambiguity')
})

test('unique live coordinator terminal is adopted among exited ones', async () => {
  const { spawn, calls } = fakeSpawn([{ stdout: JSON.stringify({ ok: true, result: { terminals: [
    { handle: 'term_exited', title: 'DS Bot Orca Hub', connected: false, verdict: 'exited' },
    { handle: 'term_live', title: 'DS Bot Orca Hub', connected: true, verdict: 'live' },
  ] } }) }])
  const { OrcaAdapterCore } = await import('../src/orca-adapter-core.ts')
  const adapter = new (class extends OrcaAdapterCore {})({ spawn, env: { ORCA_TERMINAL_HANDLE: '' } })
  assert.equal(await adapter.ensureSender(), 'term_live')
  assert.equal(calls.length, 1, 'terminal-list only; no create')
  assert.equal(calls.filter((c) => c.args.join(' ').includes('terminal create')).length, 0)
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
test('W2428 P1-1: base branch resolves from the ORCA REGISTRY (worktree-list branch of the --repo main checkout), not the plugin cwd', async () => {
  const repoDir = mkdtempSync(join(tmpdir(), 'w2428-reg-'))
  try {
    const repoId = '11111111-2222-3333-4444-555555555555'
    const calls: OrcaSpawnInput[] = []
    const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
      calls.push(input)
      const argv = input.args.join(' ')
      if (argv.includes('worktree-list') || argv.includes('worktree list')) return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { worktrees: [
        { repoId: 'other-repo', path: 'C:/elsewhere', branch: 'refs/heads/other', isMainWorktree: true },
        { repoId, path: repoDir, branch: 'refs/heads/pilot-branch', head: 'abc123', isMainWorktree: true },
        { repoId, path: repoDir + '/wt-child', branch: 'refs/heads/child', isMainWorktree: false },
      ] } }), stderr: '' }
      return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
    }
    // cwd = a plain temp dir (not a git checkout) — the cwd probe finds nothing,
    // so the ONLY way to get a base branch is the repo registry.
    const adapter = new OrcaAdapter({ env: envWith(), cwd: repoDir, from: 'term_a', spawn })
    await adapter.workerStart({ task: 't1', agent: 'codex', worktree: 'new-top-level', repo: 'id:' + repoId })
    const ws = calls.find((c) => c.args.join(' ').includes('worker-start'))!
    const bi = ws.args.indexOf('--base-branch')
    assert.ok(bi >= 0, 'registry branch found even though cwd is not a git checkout (W2426 P1-1)')
    assert.equal(ws.args[bi + 1], 'pilot-branch', 'branch from the registry row (refs/heads/ stripped), main worktree preferred')
    // no repo selector → registry cannot resolve; falls back to the cwd probe (which also fails here)
    await adapter.workerStart({ task: 't2', agent: 'codex', worktree: 'new-top-level' })
    const ws2 = calls.filter((c) => c.args.join(' ').includes('worker-start')).pop()!
    assert.equal(ws2.args.includes('--base-branch'), false, 'no repo selector and cwd not a checkout → CLI default (documented fallback)')
  } finally {
    rmSync(repoDir, { recursive: true, force: true })
  }
})

test('W2428 P2-3: vm-env-doctor REFUSES an error envelope (runtime unavailable is not a report)', async () => {
  const { spawn } = fakeSpawn([{ exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'runtime_unavailable', message: 'APPDATA is not set' } }) }])
  const adapter = createOrcaAdapter({ env: envWith(), from: 'term_a', spawn })
  await assert.rejects(() => adapter.vmEnvDoctor({}), (e: unknown) => {
    const err = e as { code?: string; message?: string }
    assert.equal(err.code, 'runtime-error')
    assert.match(err.message ?? '', /runtime_unavailable: APPDATA is not set/)
    return true
  })
})

test('W2428 M6/M7 guards: workerBaseBranchAuto=false is honoured; invalid registry branches are rejected', async () => {
  const repoDir = mkdtempSync(join(tmpdir(), 'w2428-guard-'))
  try {
    const repoId = 'aaaa1111-2222-3333-4444-555555555555'
    const calls: OrcaSpawnInput[] = []
    const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
      calls.push(input)
      const argv = input.args.join(' ')
      if (argv.includes('worktree-list') || argv.includes('worktree list')) return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { worktrees: [{ repoId, path: repoDir, branch: 'HEAD', isMainWorktree: true }] } }), stderr: '' }
      return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
    }
    // M6: auto=false → no probe at all, no --base-branch
    const a1 = new OrcaAdapter({ env: envWith(), cwd: repoDir, from: 'term_a', spawn, workerBaseBranchAuto: false })
    await a1.workerStart({ task: 't1', agent: 'codex', worktree: 'new-top-level', repo: 'id:' + repoId })
    const w1 = calls.filter((c) => c.args.join(' ').includes('worker-start')).pop()!
    assert.equal(w1.args.includes('--base-branch'), false, 'workerBaseBranchAuto=false honoured')
    assert.equal(calls.length, 1, 'only the worker-start call — no registry/probe CLI calls when the feature is off')
    // M7: branch 'HEAD' (invalid) → rejected, no --base-branch
    calls.length = 0
    const a2 = new OrcaAdapter({ env: envWith(), cwd: repoDir, from: 'term_a', spawn })
    await a2.workerStart({ task: 't2', agent: 'codex', worktree: 'new-top-level', repo: 'id:' + repoId })
    const w2 = calls.filter((c) => c.args.join(' ').includes('worker-start')).pop()!
    assert.equal(w2.args.includes('--base-branch'), false, 'HEAD is not a branch — rejected')
  } finally {
    rmSync(repoDir, { recursive: true, force: true })
  }
})

test('W2420 defect 2: worker-start new-top-level defaults --base-branch to the checkout\'s CURRENT branch (temp git repo; env-independent)', async () => {
  // W2428 (W2426 P2-4): no hardcoded repo path, no PATH dependence — the test
  // creates its own git repo (deterministic branch) and injects the absolute
  // git binary; skips cleanly when git is absent on the machine.
  let gitAbs = ''
  try { gitAbs = (await import('node:child_process')).execSync('where git 2>nul || which git', { encoding: 'utf8' }).split('\n')[0].trim() } catch {}
  if (gitAbs === '') return // skip: git unavailable on this machine
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const repoDir = mkdtempSync(join(tmpdir(), 'w2420-base-'))
  try {
    const { execFileSync } = await import('node:child_process')
    const g = (args: string[]) => execFileSync(gitAbs, args, { cwd: repoDir, env: { ...process.env, HOME: repoDir, USERPROFILE: repoDir }, encoding: 'utf8' })
    g(['init', '-b', 'w2420-branch'])
    g(['config', 'user.email', 'w2420@test'])
    g(['config', 'user.name', 'w2420'])
    fs.writeFileSync(join(repoDir, 'seed.txt'), 'seed', 'utf8')
    g(['add', '.'])
    g(['commit', '-m', 'seed'])
    const { spawn, calls } = fakeSpawn([])
    // cwd = the temp checkout (a REAL git repo whose branch is w2420-branch)
    const adapter = new OrcaAdapter({ env: envWith(), cwd: repoDir, from: 'term_a', spawn, gitBinary: gitAbs })
    await adapter.workerStart({ task: 'task_1', agent: 'codex', worktree: 'new-top-level', name: 'w1' })
    const ws = calls.find((c) => c.args.join(' ').includes('worker-start'))!
    const bi = ws.args.indexOf('--base-branch')
    assert.ok(bi >= 0, 'W2420: --base-branch defaulted for new-top-level')
    assert.equal(ws.args[bi + 1], 'w2420-branch', 'the base is the checkout CURRENT branch (deterministic temp repo)')
    // pinned base wins
    await adapter.workerStart({ task: 'task_2', agent: 'codex', worktree: 'new-top-level', name: 'w2', baseBranch: 'release/1' })
    const ws2 = calls.filter((c) => c.args.join(' ').includes('worker-start')).pop()!
    const bi2 = ws2.args.indexOf('--base-branch')
    assert.equal(ws2.args[bi2 + 1], 'release/1', 'explicit --base-branch wins')
  } finally {
    rmSync(repoDir, { recursive: true, force: true })
  }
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
