import test from 'node:test'
import assert from 'node:assert/strict'
import { createOrcaHub, type HubExternalEvent } from '../src/hub.ts'
import type { OrcaSpawnInput, OrcaSpawnOutput } from '../src/orca-adapter.ts'
import { createOrcaHubHandler, createDsBotPluginSpec } from '../src/index.ts'

function scriptSpawn(script: Record<string, Partial<OrcaSpawnOutput>>) {
  const calls: OrcaSpawnInput[] = []
  const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    calls.push(input)
    const argv = input.args.join(' ')
    const hit = Object.entries(script).find(([key]) => argv.includes(key))
    const out = hit?.[1] ?? { exitCode: 0, stdout: '{"ok":true,"result":{}}' }
    return { exitCode: 0, stdout: '', stderr: '', ...out }
  }
  return { spawn, calls }
}

const baseEnv: NodeJS.ProcessEnv = { PATH: '', ORCA_CLI_PATH: 'D:/fake/orca.exe' }

test('hub actions map to Orca and emit events only after success', async () => {
  const events: HubExternalEvent[] = []
  const { spawn, calls } = scriptSpawn({
    'run-create': { stdout: '{"ok":true,"result":{"runId":"run_abc","objective":"goal"}}' },
    'task-create': { stdout: '{"ok":true,"result":{"taskId":"task_1","status":"ready"}}' },
    'worker-start': { stdout: '{"ok":true,"result":{"dispatchId":"ctx_1","taskId":"task_1","runId":"run_abc","state":"ready","agent":"codex","workspace":"wt1"}}' },
  })
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn, onEvent: (e) => events.push(e) })
  const handler = createOrcaHubHandler({ hub })
  let res = await handler({ action: 'run-create', objective: 'goal' })
  assert.equal(res.ok, true)
  assert.equal((res.data as Record<string, unknown>).runId, 'run_abc')
  res = await handler({ action: 'task-create', runId: 'run_abc', spec: 'do it', title: 'Do' })
  assert.equal((res.data as Record<string, unknown>).taskId, 'task_1')
  res = await handler({ action: 'worker-start', runId: 'run_abc', taskId: 'task_1', agent: 'codex', worktree: 'new-top-level', name: 'w1' })
  assert.equal((res.data as Record<string, unknown>).dispatchId, 'ctx_1')
  assert.deepEqual(events.map(e => e.kind), ['run-created', 'task-created', 'worker-started'])
  assert.equal(calls.length, 3)
})

test('handler fails closed and returns structured errors', async () => {
  const { spawn } = scriptSpawn({
    'worker-start': { exitCode: 0, stdout: '{"ok":false,"error":{"code":"runtime_error","message":"agent not installed"}}' },
  })
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn })
  const handler = createOrcaHubHandler({ hub })
  const res = await handler({ action: 'worker-start', taskId: 't1', agent: 'dsh' })
  assert.equal(res.ok, false)
  assert.equal((res.error as Record<string, unknown>).code, 'runtime-error')
  const missing = await handler({ action: 'run-create' })
  assert.equal(missing.ok, false)
  assert.equal((missing.error as Record<string, unknown>).code, 'invalid-argument')
})

test('DS Bot plugin spec carries single-hub prompt and dsh_orca_hub tool prefix', () => {
  const spec = createDsBotPluginSpec({})
  assert.equal(spec.id, 'dsh-orca-hub')
  assert.deepEqual(spec.toolPrefixes, ['dsh_orca_hub'])
  assert.equal(spec.supportsPerBot, true)
  assert.ok(spec.description.includes('Orca'))
})
test('hub fails closed when Orca omits the id', async () => {
  const spawn = async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' })
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn })
  await assert.rejects(() => hub.createRun('goal'), (e: unknown) => (e as { code?: string }).code === 'unparseable')
  await assert.rejects(() => hub.createTask({ spec: 's' }), (e: unknown) => (e as { code?: string }).code === 'unparseable')
  await assert.rejects(() => hub.startWorker({ taskId: 't', agent: 'codex' }), (e: unknown) => (e as { code?: string }).code === 'unparseable')
})

test('hub normalizes nested Orca envelopes for task and worker', async () => {
  const { spawn } = scriptSpawn({
    'task-create': { stdout: '{"ok":true,"result":{"task":{"id":"task_n","status":"ready","title":"N"}}}' },
    'worker-start': { stdout: '{"ok":true,"result":{"dispatchId":"ctx_n","taskId":"task_n","runId":"run_n","state":"ready","agent":"kimi"}}' },
  })
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn })
  const task = await hub.createTask({ spec: 's', runId: 'run_n' })
  assert.equal(task.taskId, 'task_n')
  const worker = await hub.startWorker({ taskId: 'task_n', agent: 'kimi', runId: 'run_n' })
  assert.equal(worker.dispatchId, 'ctx_n')
  assert.equal(worker.agent, 'kimi')
})
test('gate-create fails closed when Orca omits the gate id', async () => {
  const spawn = async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' })
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn })
  await assert.rejects(() => hub.createGate({ taskId: 't', question: 'q' }), (e: unknown) => (e as { code?: string }).code === 'unparseable')
})
test('resolveSenderHandle reads the first Orca terminal handle; createSenderTerminal needs one', async () => {
  const { spawn } = scriptSpawn({
    'terminal list': { stdout: '{"ok":true,"result":{"terminals":[{"handle":"term_first"},{"handle":"term_second"}]}}' },
    'terminal create': { stdout: '{"ok":true,"result":{"handle":"term_new"}}' },
  })
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn })
  assert.equal(await hub.resolveSenderHandle(), 'term_first')
  assert.equal(await hub.createSenderTerminal({ title: 'chief' }), 'term_new')

  const missing = createOrcaHub({ env: baseEnv, from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }) })
  await assert.rejects(() => missing.createSenderTerminal({}), (e: unknown) => (e as { code?: string }).code === 'unparseable')
})

test('terminal-list/terminal-create tool actions are wired', async () => {
  const { spawn } = scriptSpawn({
    'terminal list': { stdout: '{"ok":true,"result":{"terminals":[{"handle":"term_first"}]}}' },
    'terminal create': { stdout: '{"ok":true,"result":{"handle":"term_new"}}' },
  })
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn })
  const handler = createOrcaHubHandler({ hub })
  const listed = await handler({ action: 'terminal-list' })
  assert.equal(listed.ok, true)
  const created = await handler({ action: 'terminal-create', title: 'chief' })
  assert.equal(created.ok, true)
  assert.equal((created.data as Record<string, unknown>).handle ?? created.data, 'term_new')
})

test('W2420 defect 3: worker spec carries the ORCA_TERMINAL_HANDLE hygiene line (idempotent)', async () => {
  const { spawn, calls } = scriptSpawn({
    'worker-start': { stdout: '{"ok":true,"result":{"dispatchId":"ctx_h","taskId":"task_h","state":"ready","agent":"codex"}}' },
  })
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn })
  await hub.startWorker({ taskId: 'task_h', agent: 'codex', spec: '实现某功能并跑测试' })
  const specCall = calls.find((c) => c.args.join(' ').includes('worker-start'))!
  const specIdx = specCall.args.indexOf('--spec')
  const spec = specCall.args[specIdx + 1]
  assert.ok(spec.includes('unset ORCA_TERMINAL_HANDLE'), 'W2420: the hygiene line tells the worker to clear the inherited variable')
  assert.ok(spec.includes('Remove-Item Env:ORCA_TERMINAL_HANDLE'), 'PowerShell variant included')
  // idempotent: a spec that already mentions the variable is passed through untouched
  await hub.startWorker({ taskId: 'task_h2', agent: 'codex', spec: '自定义说明（已含 ORCA_TERMINAL_HANDLE 处理）' })
  const spec2Idx = calls.find((c) => c.args.join(' ').includes('task_h2'))!.args.indexOf('--spec')
  const spec2 = calls.find((c) => c.args.join(' ').includes('task_h2'))!.args[spec2Idx + 1]
  assert.equal(spec2.includes('环境卫生（固定追加）'), false, 'no duplicate hygiene line when the caller already handles it')
})

test('W2428 P1-2: TASK creation carries the hygiene line too — task-based worker starts are covered', async () => {
  const { spawn, calls } = scriptSpawn({
    'task-create': { stdout: '{"ok":true,"result":{"taskId":"task_hyg","status":"ready"}}' },
  })
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn })
  const task = await hub.createTask({ spec: '实现某功能并跑测试', runId: 'run_hyg' })
  assert.equal(task.taskId, 'task_hyg')
  const tc = calls.find((c) => c.args.join(' ').includes('task-create'))!
  const specIdx = tc.args.indexOf('--spec')
  const taskSpec = tc.args[specIdx + 1]
  assert.ok(taskSpec.includes('unset ORCA_TERMINAL_HANDLE'), 'W2428: the TASK content carries the hygiene line (task-based starts read it from the task)')
  // a worker started against this task then needs no extra spec — the task already carries it
  const { spawn: spawn2, calls: calls2 } = scriptSpawn({
    'worker-start': { stdout: '{"ok":true,"result":{"dispatchId":"ctx_hyg","taskId":"task_hyg","state":"ready","agent":"codex"}}' },
  })
  const hub2 = createOrcaHub({ env: baseEnv, from: 'term_x', spawn: spawn2 })
  await hub2.startWorker({ taskId: 'task_hyg', agent: 'codex' })
  const ws = calls2.find((c) => c.args.join(' ').includes('worker-start'))!
  assert.equal(ws.args.includes('--spec'), false, 'task-based start has no --spec — hygiene came from the task content')
})

test('W2443: worker-start defaults from config — agent/model/effort fill omitted fields; explicit values win; no default keeps the required error', async () => {
  const { spawn, calls } = scriptSpawn({
    'worker-start': { stdout: '{"ok":true,"result":{"dispatchId":"ctx_w2443","taskId":"task_d","state":"ready","agent":"codex"}}' },
  })
  const hub = createOrcaHub({ env: baseEnv, from: 'term_x', spawn, workerDefaults: { agent: 'codex', model: 'auto/kimi-k3.1-pro' } })
  // agent omitted → config default codex; model omitted → config default auto/kimi-k3.1-pro
  const w1 = await hub.startWorker({ taskId: 'task_d' })
  const argv1 = calls[0]!.args.join(' ')
  assert.ok(argv1.includes('--agent codex'), 'agent default applied')
  assert.ok(argv1.includes('--model auto/kimi-k3.1-pro'), 'model default applied (kimi agent cannot take --model; codex can)')
  // explicit values win
  const w2 = await hub.startWorker({ taskId: 'task_d2', agent: 'claude', model: 'my-model', effort: 'high' })
  const argv2 = calls[1]!.args.join(' ')
  assert.ok(argv2.includes('--agent claude'), 'explicit agent wins')
  assert.ok(argv2.includes('--model my-model'), 'explicit model wins')
  assert.ok(argv2.includes('--effort high'), 'explicit effort wins')
  // no config default + no agent → the same fail-closed error
  const hub2 = createOrcaHub({ env: baseEnv, from: 'term_x', spawn })
  await assert.rejects(() => hub2.startWorker({ taskId: 'task_x' }), (e: unknown) => (e as { code?: string }).code === 'no-agent')
  // effort default applies when configured and not given
  const hub3 = createOrcaHub({ env: baseEnv, from: 'term_x', spawn, workerDefaults: { agent: 'codex', effort: 'max' } })
  await hub3.startWorker({ taskId: 'task_d3' })
  assert.ok(calls[2]!.args.join(' ').includes('--effort max'), 'effort default applied')
})
