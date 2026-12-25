/**
 * Supplement worker orcaSessionId from orca agent list via exact paneKey
 * bridge (worker-start.terminal handle -> terminal list tabId:leafId -> agent list paneKey).
 * Pure matcher negative controls + hub integration (immediate, delayed backfill,
 * ambiguity refusal, cancel on release, default OFF zero extra CLI, per-dispatch precision).
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createOrcaHub } from '../src/hub.ts'
import { createOrcaHubHandler } from '../src/tools.ts'
import { attach } from '../src/index.ts'
import { ReturnAffinity, affinityPathFor } from '../src/return-affinity.ts'
import { extractWorkerTerminalHandle, matchWorkerSessionInLists, normalizeWorktreeId } from '../src/worker-session-lookup.ts'

type SpawnOut = { exitCode: number; stdout: string; stderr: string }
type SpawnIn = { args: string[]; cwd?: string }
const ws = (resp: unknown): SpawnOut => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: resp }), stderr: '' })
const wsFail = (msg = 'boom'): SpawnOut => ({ exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'err', message: msg } }), stderr: '' })
const mkd = () => fs.mkdtempSync(path.join(os.tmpdir(), 'w2745-lk-'))

function readEvents(file: string): Array<Record<string, unknown>> {
  if (!fs.existsSync(file)) return []
  return fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l) as Record<string, unknown>)
}
function fakeHost(services: Record<string, unknown>, registered: Array<Record<string, unknown>>) {
  return { tools: { register: (tool: Record<string, unknown>) => { registered.push(tool); return () => {} } }, get: (name: string) => services[name] }
}
const fakeWatcherSpawn = () => ({ on() { return this }, stdout: { on() { return this } }, stderr: { on() { return this } }, kill() {}, exit() {}, pid: 1 })
function mrCfg(dir: string, onDelivery?: (d: Record<string, unknown>) => boolean | void | Promise<boolean>) {
  return {
    enabled: true,
    ledgerFilePath: path.join(dir, 'return-pending.jsonl'),
    ...(onDelivery ? { onDelivery } : {}),
    watcher: { binary: 'orca-fake', minReopenMs: 0, spawnFn: fakeWatcherSpawn },
  }
}

function manualTimers() {
  const queue: Array<{ fn: () => void; cancelled: boolean }> = []
  const api = {
    setTimer: (fn: () => void, _ms: number) => { const h = { fn, cancelled: false }; queue.push(h); return h },
    clearTimer: (h: unknown) => { (h as { cancelled: boolean }).cancelled = true },
    pendingCount: () => queue.filter((h) => !h.cancelled).length,
    runOne: async (): Promise<boolean> => {
      const h = queue.find((x) => !x.cancelled)
      if (!h) return false
      h.cancelled = true
      h.fn()
      for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r))
      return true
    },
    drain: async (): Promise<number> => {
      let n = 0
      while (await api.runOne()) { n++; if (n > 200) throw new Error('timer loop did not converge') }
      return n
    },
  }
  return api
}

interface FakeWorld {
  startResults: Record<string, unknown>[]
  terminals: unknown[]
  agents: unknown[]
  terminalFails?: boolean
  agentFails?: boolean
}
function commandSpawn(world: FakeWorld, calls: string[][]) {
  const starts = [...world.startResults]
  return async (input: SpawnIn): Promise<SpawnOut> => {
    const args = input.args.slice(1)
    calls.push(args)
    if (args[0] === 'orchestration' && args[1] === 'worker-start') return ws(starts.length > 1 ? starts.shift()! : starts[0]!)
    if (args[0] === 'terminal' && args[1] === 'list') return world.terminalFails ? wsFail('terminal list down') : ws({ terminals: world.terminals })
    if (args[0] === 'agent' && args[1] === 'list') return world.agentFails ? wsFail('agent list down') : ws({ agents: world.agents })
    if (args[0] === 'orchestration' && (args[1] === 'worker-release' || args[1] === 'worker-stop')) return ws({ released: true })
    return ws({})
  }
}

const WS_OK = { dispatchId: 'ctx_lk1', runId: 'run_lk1', state: 'starting', agent: 'codex', terminal: 'term_aaa-111', workspace: 'repo1::C:/wt/w1' }
const T_ROWS = [
  { handle: 'term_other', tabId: 't-other', leafId: 'l-other', worktreeId: 'repo1::C:/wt/w1' },
  { handle: 'term_aaa-111', tabId: 'tA', leafId: 'lA', worktreeId: 'repo1::C:/wt/w1' },
]
const AGENT_ROW = { orcaSessionId: 'uuid-from-list-1', kind: 'terminal', agent: 'codex', worktreeId: 'repo1::C:/wt/w1', paneKey: 'tA:lA' }

test('extractWorkerTerminalHandle only reads top-level terminal/terminalHandle with term_ prefix', () => {
  assert.equal(extractWorkerTerminalHandle({ terminal: 'term_abc-1' }), 'term_abc-1')
  assert.equal(extractWorkerTerminalHandle({ terminalHandle: 'term_def-2' }), 'term_def-2')
  assert.equal(extractWorkerTerminalHandle({ terminal: '  term_sp-3  ' }), 'term_sp-3')
  assert.equal(extractWorkerTerminalHandle({ launch: { outcome: { handle: 'term_nested_only' } } }), undefined, 'launch.outcome.handle never used as lookup trigger')
  assert.equal(extractWorkerTerminalHandle({ terminal: 'not-a-handle' }), undefined)
  assert.equal(extractWorkerTerminalHandle({ terminal: '4c13bc77-46e3-4e25-a8c4-3f5418c3ac2b' }), undefined)
  assert.equal(extractWorkerTerminalHandle(undefined), undefined)
})

test('pure matcher: exact paneKey bridge ignores decoy agents in same worktree', () => {
  const terminals = [...T_ROWS, { handle: 'term_zzz', tabId: 'tA', leafId: 'lX', worktreeId: 'repo1::C:/wt/other' }]
  const agents = [
    { orcaSessionId: 'uuid-decoy-other-term', kind: 'terminal', agent: 'codex', worktreeId: 'repo1::C:/wt/w1', paneKey: 't-other:l-other' },
    { orcaSessionId: 'uuid-decoy-wrong-leaf', kind: 'terminal', agent: 'codex', worktreeId: 'repo1::C:/wt/w1', paneKey: 'tA:lX' },
    { ...AGENT_ROW },
  ]
  const bs = String.fromCharCode(92)
  const r = matchWorkerSessionInLists({ terminalHandle: 'term_aaa-111', workspace: 'repo1::c:' + bs + 'wt' + bs + 'w1', expectedAgent: 'Codex', terminals, agents })
  assert.deepEqual(r, { ok: true, sessionId: 'uuid-from-list-1', paneKey: 'tA:lA' })
  assert.equal(normalizeWorktreeId('c:' + bs + 'Users' + bs + 'x' + bs + 'wt'), 'C:/Users/x/wt')
})

test('pure matcher refuses ambiguity (duplicate agent rows on pane or duplicate terminal rows)', () => {
  const dupAgent = matchWorkerSessionInLists({
    terminalHandle: 'term_aaa-111',
    terminals: T_ROWS,
    agents: [AGENT_ROW, { ...AGENT_ROW, orcaSessionId: 'uuid-other-session' }],
  })
  assert.deepEqual(dupAgent, { ok: false, reason: 'agent-ambiguous' })
  const dupTerm = matchWorkerSessionInLists({
    terminalHandle: 'term_aaa-111',
    terminals: [T_ROWS[1], T_ROWS[1]],
    agents: [AGENT_ROW],
  })
  assert.deepEqual(dupTerm, { ok: false, reason: 'terminal-ambiguous' })
})

test('pure matcher refuses missing/null/handle-like session ids and non-terminal kind', () => {
  for (const bad of [null, '', undefined, 'term_fake_session', 'dispatch:ctx_1', 123]) {
    const r = matchWorkerSessionInLists({ terminalHandle: 'term_aaa-111', terminals: T_ROWS, agents: [{ ...AGENT_ROW, orcaSessionId: bad }] })
    assert.equal(r.ok, false, 'bad session id rejected: ' + String(bad))
    if (!r.ok) assert.equal(r.reason, 'session-id-missing-or-invalid')
  }
  assert.deepEqual(matchWorkerSessionInLists({ terminalHandle: 'term_aaa-111', terminals: T_ROWS, agents: [{ ...AGENT_ROW, kind: 'chat' }] }), { ok: false, reason: 'kind-mismatch' })
})

test('pure matcher refuses worktree or agent type mismatch, bad list shapes never throw', () => {
  assert.deepEqual(matchWorkerSessionInLists({ terminalHandle: 'term_aaa-111', workspace: 'repo1::C:/wt/DIFFERENT', terminals: T_ROWS, agents: [AGENT_ROW] }), { ok: false, reason: 'worktree-mismatch' })
  assert.deepEqual(matchWorkerSessionInLists({ terminalHandle: 'term_aaa-111', terminals: T_ROWS, agents: [{ ...AGENT_ROW, worktreeId: 'repo1::C:/wt/OTHER' }] }), { ok: false, reason: 'worktree-mismatch' })
  assert.deepEqual(matchWorkerSessionInLists({ terminalHandle: 'term_aaa-111', expectedAgent: 'codex', terminals: T_ROWS, agents: [{ ...AGENT_ROW, agent: 'claude' }] }), { ok: false, reason: 'agent-mismatch' })
  assert.deepEqual(matchWorkerSessionInLists({ terminalHandle: 'term_missing', terminals: T_ROWS, agents: [AGENT_ROW] }), { ok: false, reason: 'terminal-not-found' })
  assert.deepEqual(matchWorkerSessionInLists({ terminalHandle: 'term_aaa-111', terminals: {}, agents: {} }), { ok: false, reason: 'bad-list-shape' })
})

test('hub immediate lookup fills worker-started and worker-stopped and persists affinity workers', async () => {
  const dir = mkd()
  try {
    const calls: string[][] = []
    const world: FakeWorld = { startResults: [{ ...WS_OK }], terminals: T_ROWS, agents: [AGENT_ROW] }
    const statePath = path.join(dir, 'state.json')
    const hub = createOrcaHub({ from: 'term_coord', spawn: commandSpawn(world, calls), statePath, externalEvents: { enabled: true } })
    hub.noteRunCreator('session-caller-w33', 'run_lk1')
    const handler = createOrcaHubHandler({ hub })
    const r = await handler({ action: 'worker-start', agent: 'codex', spec: 'reply OK only', runId: 'run_lk1' })
    assert.equal(r.ok, true)
    const rRel = await handler({ action: 'worker-release', dispatchId: 'ctx_lk1' })
    assert.equal(rRel.ok, true)
    const evs = readEvents(path.join(dir, 'external-events.jsonl'))
    assert.deepEqual(evs.map((e) => e.type), ['worker-started', 'worker-stopped'])
    for (const e of evs) {
      assert.equal(e.workerSessionId, 'uuid-from-list-1')
      assert.equal(e.callerSessionId, 'session-caller-w33')
      assert.equal(e.dispatchId, 'ctx_lk1')
    }
    assert.ok(calls.some((c) => c[0] === 'terminal' && c[1] === 'list') && calls.some((c) => c[0] === 'agent' && c[1] === 'list'))
    assert.equal(hub.returnAffinity.flush(), true)
    const aff = JSON.parse(fs.readFileSync(path.join(dir, 'return-affinity.json'), 'utf8')) as { workers?: Record<string, string> }
    assert.equal(aff.workers?.run_lk1, 'uuid-from-list-1')
    assert.equal(new ReturnAffinity(affinityPathFor(statePath)).workerSessionFor('run_lk1'), 'uuid-from-list-1')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('hub delayed backfill (agent list initially null) never blocks startWorker, fills affinity + result + stop without extra started line', async () => {
  const dir = mkd()
  try {
    const mt = manualTimers()
    const calls: string[][] = []
    const world: FakeWorld = { startResults: [{ ...WS_OK, dispatchId: 'ctx_late', runId: 'run_late' }], terminals: T_ROWS, agents: [{ ...AGENT_ROW, orcaSessionId: null }] }
    const hub = createOrcaHub({
      from: 'term_coord',
      spawn: commandSpawn(world, calls),
      statePath: path.join(dir, 'state.json'),
      externalEvents: { enabled: true },
      workerSessionLookup: { intervalMs: 100, maxAttempts: 20, setTimer: mt.setTimer, clearTimer: mt.clearTimer },
    })
    const registered: Array<Record<string, unknown>> = []
    const { dispose } = await attach(fakeHost({}, registered) as never, {
      hub, from: 'term_coord',
      externalEvents: { enabled: true },
      messageReturn: mrCfg(dir, async () => true),
    } as never)
    try {
      const handler = createOrcaHubHandler({ hub })
      hub.noteRunCreator('session-caller-late', 'run_late')
      const r = await handler({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_late' })
      assert.equal(r.ok, true, 'startWorker succeeds immediately even while agent list session is null')
      let evs = readEvents(path.join(dir, 'external-events.jsonl'))
      assert.equal(evs.length, 1)
      assert.equal(evs[0]!.type, 'worker-started')
      assert.ok(!('workerSessionId' in evs[0]!), 'started emitted without session id before agent reports, never guessed')
      assert.equal(mt.pendingCount(), 1, 'one bounded background poll scheduled')

      // Simulate hooks trust dismissal + agent first report: agent list now has orcaSessionId.
      world.agents = [{ ...AGENT_ROW, orcaSessionId: 'uuid-late-99' }]
      assert.equal(await mt.runOne(), true, 'one background tick runs')
      assert.equal(mt.pendingCount(), 0, 'background poll stops immediately once resolved')
      assert.equal(hub.returnAffinity.workerSessionFor('run_late'), 'uuid-late-99')
      const aff = JSON.parse(fs.readFileSync(path.join(dir, 'return-affinity.json'), 'utf8')) as { workers?: Record<string, string> }
      assert.equal(aff.workers?.run_late, 'uuid-late-99', 'backfill flushed workers to return-affinity.json')

      const deliver = (hub as unknown as { onReturnDelivery: (d: Record<string, unknown>) => Promise<boolean> }).onReturnDelivery
      assert.equal(await deliver({ runtimeId: 'rt', runId: 'run_late', deliveryId: 'msg-late-1', type: 'worker_done', subject: 'done', payload: { dispatchId: 'ctx_late' } }), true)
      await handler({ action: 'worker-release', dispatchId: 'ctx_late' })
      evs = readEvents(path.join(dir, 'external-events.jsonl'))
      assert.deepEqual(evs.map((e) => e.type), ['worker-started', 'worker-result', 'worker-stopped'], 'no duplicate worker-started from backfill')
      assert.ok(!('workerSessionId' in evs[0]!), 'append-only history never rewritten')
      assert.equal(evs[1]!.workerSessionId, 'uuid-late-99', 'worker-result carries backfilled workerSessionId')
      assert.equal(evs[2]!.workerSessionId, 'uuid-late-99', 'worker-stopped carries backfilled workerSessionId')
      assert.equal(evs[1]!.callerSessionId, 'session-caller-late')
    } finally { dispose() }
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('hub ambiguity guard: conflicting session ids on same paneKey never picked even after full backfill budget', async () => {
  const dir = mkd()
  try {
    const mt = manualTimers()
    const calls: string[][] = []
    const world: FakeWorld = {
      startResults: [{ ...WS_OK, dispatchId: 'ctx_amb', runId: 'run_amb' }],
      terminals: T_ROWS,
      agents: [AGENT_ROW, { ...AGENT_ROW, orcaSessionId: 'uuid-conflict-b' }],
    }
    const hub = createOrcaHub({
      from: 'term_coord', spawn: commandSpawn(world, calls),
      statePath: path.join(dir, 'state.json'),
      externalEvents: { enabled: true },
      workerSessionLookup: { intervalMs: 100, maxAttempts: 3, setTimer: mt.setTimer, clearTimer: mt.clearTimer },
    })
    const handler = createOrcaHubHandler({ hub })
    await handler({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_amb' })
    const agentCallsAfterStart = calls.filter((c) => c[0] === 'agent').length
    await mt.drain()
    assert.equal(mt.pendingCount(), 0, 'backfill exhausts budget and stops (no infinite polling)')
    assert.equal(hub.returnAffinity.workerSessionFor('run_amb'), undefined, 'ambiguous candidates never guessed into affinity')
    assert.equal(hub.workerSessionMissReason('ctx_amb'), 'agent-ambiguous', 'missing is explicitly recorded as diagnostic reason, never guessed')
    await handler({ action: 'worker-release', dispatchId: 'ctx_amb' })
    const evs = readEvents(path.join(dir, 'external-events.jsonl'))
    assert.ok(evs.every((e) => !('workerSessionId' in e)), 'no event claims a guessed workerSessionId')
    hub.returnAffinity.flush()
    if (fs.existsSync(path.join(dir, 'return-affinity.json'))) {
      const affRaw = JSON.parse(fs.readFileSync(path.join(dir, 'return-affinity.json'), 'utf8')) as Record<string, unknown>
      assert.ok(!('workers' in affRaw) || Object.keys(affRaw.workers as object).length === 0, 'affinity workers stays empty')
    }
    assert.ok(agentCallsAfterStart >= 1)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('hub cancel on release stops pending backfill so no further list CLI calls fire after release', async () => {
  const dir = mkd()
  try {
    const mt = manualTimers()
    const calls: string[][] = []
    const world: FakeWorld = { startResults: [{ ...WS_OK, dispatchId: 'ctx_cancel', runId: 'run_cancel' }], terminals: T_ROWS, agents: [{ ...AGENT_ROW, orcaSessionId: null }] }
    const hub = createOrcaHub({
      from: 'term_coord', spawn: commandSpawn(world, calls),
      statePath: path.join(dir, 'state.json'),
      externalEvents: { enabled: true },
      workerSessionLookup: { intervalMs: 100, maxAttempts: 50, setTimer: mt.setTimer, clearTimer: mt.clearTimer },
    })
    const handler = createOrcaHubHandler({ hub })
    await handler({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_cancel' })
    assert.equal(mt.pendingCount(), 1)
    await handler({ action: 'worker-release', dispatchId: 'ctx_cancel' })
    assert.equal(mt.pendingCount(), 0, 'release cancels pending backfill timer')
    const listCallsBefore = calls.filter((c) => c[0] === 'agent' || (c[0] === 'terminal' && c[1] === 'list')).length
    await mt.drain()
    const listCallsAfter = calls.filter((c) => c[0] === 'agent' || (c[0] === 'terminal' && c[1] === 'list')).length
    assert.equal(listCallsAfter, listCallsBefore, 'zero extra list CLI calls after release')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('hub default OFF and legacy launch.outcome.handle-only response make ZERO extra list CLI calls', async () => {
  const dir = mkd()
  try {
    const callsOff: string[][] = []
    const hubOff = createOrcaHub({
      from: 'term_x', spawn: commandSpawn({ startResults: [{ ...WS_OK, dispatchId: 'ctx_off_t' }], terminals: T_ROWS, agents: [AGENT_ROW] }, callsOff),
      statePath: path.join(dir, 'off', 'state.json'),
      externalEvents: { enabled: false },
    })
    await createOrcaHubHandler({ hub: hubOff })({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_off_t' })
    assert.equal(callsOff.length, 1, 'externalEvents OFF: exactly one CLI call (worker-start only)')
    assert.equal(callsOff[0]![1], 'worker-start')

    const callsLegacy: string[][] = []
    const legacyStart = { dispatchId: 'ctx_leg', launch: { outcome: { kind: 'terminal', handle: 'term_only_handle' } } }
    const hubOn = createOrcaHub({
      from: 'term_x', spawn: commandSpawn({ startResults: [legacyStart], terminals: T_ROWS, agents: [AGENT_ROW] }, callsLegacy),
      statePath: path.join(dir, 'on', 'state.json'),
      externalEvents: { enabled: true },
    })
    await createOrcaHubHandler({ hub: hubOn })({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_leg' })
    assert.equal(callsLegacy.length, 1, 'legacy response without top-level terminal handle does not trigger extra CLI calls')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('multi-worker under one runId: worker-stopped and worker-result resolve by exact dispatchId (not last writer)', async () => {
  const dir = mkd()
  try {
    const calls: string[][] = []
    let mode = 1
    const seqSpawn = async (input: SpawnIn): Promise<SpawnOut> => {
      const args = input.args.slice(1)
      calls.push(args)
      if (args[0] === 'orchestration' && args[1] === 'worker-start') return ws({ ...WS_OK, dispatchId: 'ctx_m' + mode, runId: 'run_multi', terminal: 'term_m' + mode, workspace: 'repo1::C:/wt/m' + mode })
      if (args[0] === 'terminal' && args[1] === 'list') return ws({ terminals: [{ handle: 'term_m' + mode, tabId: 'tm' + mode, leafId: 'lm' + mode, worktreeId: 'repo1::C:/wt/m' + mode }] })
      if (args[0] === 'agent' && args[1] === 'list') return ws({ agents: [{ orcaSessionId: 'osid-worker-' + mode, kind: 'terminal', agent: 'codex', worktreeId: 'repo1::C:/wt/m' + mode, paneKey: 'tm' + mode + ':lm' + mode }] })
      if (args[0] === 'orchestration' && args[1] === 'worker-release') return ws({ released: true })
      return ws({})
    }
    const hub = createOrcaHub({ from: 'term_coord', spawn: seqSpawn, statePath: path.join(dir, 'state.json'), externalEvents: { enabled: true } })
    const registered: Array<Record<string, unknown>> = []
    const { dispose } = await attach(fakeHost({}, registered) as never, { hub, from: 'term_coord', externalEvents: { enabled: true }, messageReturn: mrCfg(dir, async () => true) } as never)
    try {
      const h = createOrcaHubHandler({ hub })
      mode = 1; await h({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_multi' })
      mode = 2; await h({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_multi' })
      const deliver = (hub as unknown as { onReturnDelivery: (d: Record<string, unknown>) => Promise<boolean> }).onReturnDelivery
      await deliver({ runtimeId: 'rt', runId: 'run_multi', deliveryId: 'm1-done', type: 'worker_done', payload: { dispatchId: 'ctx_m1' } })
      await deliver({ runtimeId: 'rt', runId: 'run_multi', deliveryId: 'm2-done', type: 'worker_done', payload: { dispatchId: 'ctx_m2' } })
      await h({ action: 'worker-release', dispatchId: 'ctx_m1' })
      await h({ action: 'worker-release', dispatchId: 'ctx_m2' })
      const evs = readEvents(path.join(dir, 'external-events.jsonl'))
      const r1 = evs.find((e) => e.type === 'worker-result' && e.dispatchId === 'ctx_m1')
      const r2 = evs.find((e) => e.type === 'worker-result' && e.dispatchId === 'ctx_m2')
      const s1 = evs.find((e) => e.type === 'worker-stopped' && e.dispatchId === 'ctx_m1')
      const s2 = evs.find((e) => e.type === 'worker-stopped' && e.dispatchId === 'ctx_m2')
      assert.equal(r1?.workerSessionId, 'osid-worker-1')
      assert.equal(r2?.workerSessionId, 'osid-worker-2')
      assert.equal(s1?.workerSessionId, 'osid-worker-1')
      assert.equal(s2?.workerSessionId, 'osid-worker-2')
    } finally { dispose() }
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('lookup CLI failures never throw, never block startWorker, and do not poison affinity', async () => {
  const dir = mkd()
  try {
    const calls: string[][] = []
    const world: FakeWorld = { startResults: [{ ...WS_OK, dispatchId: 'ctx_cli_err', runId: 'run_cli_err' }], terminals: T_ROWS, agents: [AGENT_ROW], terminalFails: true, agentFails: true }
    const hub = createOrcaHub({ from: 'term_coord', spawn: commandSpawn(world, calls), statePath: path.join(dir, 'state.json'), externalEvents: { enabled: true } })
    const r = await createOrcaHubHandler({ hub })({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_cli_err' })
    assert.equal(r.ok, true)
    assert.equal(hub.returnAffinity.workerSessionFor('run_cli_err'), undefined)
    const evs = readEvents(path.join(dir, 'external-events.jsonl'))
    assert.equal(evs.length, 1)
    assert.equal(evs[0]!.type, 'worker-started')
    assert.ok(!('workerSessionId' in evs[0]!))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
test('同 run 双 worker 的 return-affinity.workers 保留全部 workerSessionId（string→string[]，可重载）', async () => {
  const dir = mkd()
  try {
    const calls: string[][] = []
    const WS_B = { dispatchId: 'ctx_dual_b', runId: 'run_dual', state: 'starting', agent: 'codex', terminal: 'term_dual-b', workspace: 'repo1::C:/wt/w1' }
    const WS_C = { dispatchId: 'ctx_dual_c', runId: 'run_dual', state: 'starting', agent: 'codex', terminal: 'term_dual-c', workspace: 'repo1::C:/wt/w1' }
    const world: FakeWorld = {
      startResults: [WS_B, WS_C],
      terminals: [
        { handle: 'term_dual-b', tabId: 'tb', leafId: 'lb', worktreeId: 'repo1::C:/wt/w1' },
        { handle: 'term_dual-c', tabId: 'tc', leafId: 'lc', worktreeId: 'repo1::C:/wt/w1' },
      ],
      agents: [
        { orcaSessionId: 'uuid-dual-b', kind: 'terminal', agent: 'codex', worktreeId: 'repo1::C:/wt/w1', paneKey: 'tb:lb' },
        { orcaSessionId: 'uuid-dual-c', kind: 'terminal', agent: 'codex', worktreeId: 'repo1::C:/wt/w1', paneKey: 'tc:lc' },
      ],
    }
    const statePath = path.join(dir, 'state.json')
    const hub = createOrcaHub({ from: 'term_coord', spawn: commandSpawn(world, calls), statePath, externalEvents: { enabled: true } })
    const handler = createOrcaHubHandler({ hub })
    const rb = await handler({ action: 'worker-start', agent: 'codex', spec: 'b', runId: 'run_dual' })
    const rc = await handler({ action: 'worker-start', agent: 'codex', spec: 'c', runId: 'run_dual' })
    assert.equal(rb.ok, true); assert.equal(rc.ok, true)
    assert.deepEqual(hub.returnAffinity.workerSessionsFor('run_dual'), ['uuid-dual-b', 'uuid-dual-c'], 'both worker session ids kept')
    assert.equal(hub.returnAffinity.workerSessionFor('run_dual'), undefined, 'ambiguous run-level value is not a wrong single pick')
    assert.equal(hub.workerSessionForExternal('ctx_dual_b', 'run_dual'), 'uuid-dual-b')
    assert.equal(hub.workerSessionForExternal('ctx_dual_c', 'run_dual'), 'uuid-dual-c')
    assert.equal(hub.returnAffinity.flush(), true)
    const raw = JSON.parse(fs.readFileSync(path.join(dir, 'return-affinity.json'), 'utf8')) as { workers?: Record<string, string | string[]> }
    assert.deepEqual(raw.workers?.run_dual, ['uuid-dual-b', 'uuid-dual-c'], 'persisted workers is string[] for same-run multi worker')
    const reloaded = new ReturnAffinity(affinityPathFor(statePath))
    assert.deepEqual(reloaded.workerSessionsFor('run_dual'), ['uuid-dual-b', 'uuid-dual-c'], 'reloaded both')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('同 run 三 worker 的 return-affinity.workers 支持任意 N（string→string[]，可重载）', async () => {
  const dir = mkd()
  try {
    const calls: string[][] = []
    const WS_1 = { dispatchId: 'ctx_tri_1', runId: 'run_tri', state: 'starting', agent: 'codex', terminal: 'term_tri-1', workspace: 'repo1::C:/wt/t1' }
    const WS_2 = { dispatchId: 'ctx_tri_2', runId: 'run_tri', state: 'starting', agent: 'codex', terminal: 'term_tri-2', workspace: 'repo1::C:/wt/t2' }
    const WS_3 = { dispatchId: 'ctx_tri_3', runId: 'run_tri', state: 'starting', agent: 'codex', terminal: 'term_tri-3', workspace: 'repo1::C:/wt/t3' }
    const world: FakeWorld = {
      startResults: [WS_1, WS_2, WS_3],
      terminals: [
        { handle: 'term_tri-1', tabId: 't1', leafId: 'l1', worktreeId: 'repo1::C:/wt/t1' },
        { handle: 'term_tri-2', tabId: 't2', leafId: 'l2', worktreeId: 'repo1::C:/wt/t2' },
        { handle: 'term_tri-3', tabId: 't3', leafId: 'l3', worktreeId: 'repo1::C:/wt/t3' },
      ],
      agents: [
        { orcaSessionId: 'uuid-tri-1', kind: 'terminal', agent: 'codex', worktreeId: 'repo1::C:/wt/t1', paneKey: 't1:l1' },
        { orcaSessionId: 'uuid-tri-2', kind: 'terminal', agent: 'codex', worktreeId: 'repo1::C:/wt/t2', paneKey: 't2:l2' },
        { orcaSessionId: 'uuid-tri-3', kind: 'terminal', agent: 'codex', worktreeId: 'repo1::C:/wt/t3', paneKey: 't3:l3' },
      ],
    }
    const statePath = path.join(dir, 'state.json')
    const hub = createOrcaHub({ from: 'term_coord', spawn: commandSpawn(world, calls), statePath, externalEvents: { enabled: true } })
    const handler = createOrcaHubHandler({ hub })
    for (let i = 0; i < 3; i++) {
      const r = await handler({ action: 'worker-start', agent: 'codex', spec: 'tri-' + i, runId: 'run_tri' })
      assert.equal(r.ok, true)
    }
    assert.deepEqual(hub.returnAffinity.workerSessionsFor('run_tri'), ['uuid-tri-1', 'uuid-tri-2', 'uuid-tri-3'], 'all three worker session ids kept')
    assert.equal(hub.returnAffinity.workerSessionFor('run_tri'), undefined, 'ambiguous run-level value is not a wrong single pick')
    assert.equal(hub.workerSessionForExternal('ctx_tri_1', 'run_tri'), 'uuid-tri-1')
    assert.equal(hub.workerSessionForExternal('ctx_tri_2', 'run_tri'), 'uuid-tri-2')
    assert.equal(hub.workerSessionForExternal('ctx_tri_3', 'run_tri'), 'uuid-tri-3')
    assert.equal(hub.returnAffinity.flush(), true)
    const raw = JSON.parse(fs.readFileSync(path.join(dir, 'return-affinity.json'), 'utf8')) as { workers?: Record<string, string | string[]> }
    assert.deepEqual(raw.workers?.run_tri, ['uuid-tri-1', 'uuid-tri-2', 'uuid-tri-3'], 'persisted workers is a 3-element string[]')
    const reloaded = new ReturnAffinity(affinityPathFor(statePath))
    assert.deepEqual(reloaded.workerSessionsFor('run_tri'), ['uuid-tri-1', 'uuid-tri-2', 'uuid-tri-3'], 'reloaded all three')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
