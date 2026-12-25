/**
 * External collaborator event stream (JSONL, default OFF) + orca_session_id affinity.
 * Node:test, fake CLI per the house recordingSpawn pattern.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createOrcaHub } from '../src/hub.ts'
import { createOrcaHubHandler, createDshOrcaTool } from '../src/tools.ts'
import { attach } from '../src/index.ts'
import {
  ExternalEventWriter,
  defaultExternalEventsPath,
  extractWorkerSessionId,
  sanitizeExternalEvent,
  type ExternalEvent,
} from '../src/external-events.ts'
import { ReturnAffinity, affinityPathFor } from '../src/return-affinity.ts'

type SpawnOut = { exitCode: number; stdout: string; stderr: string }
type SpawnIn = { args: string[]; cwd?: string }

function recordingSpawn(responses: SpawnOut[] = []) {
  const calls: SpawnIn[] = []
  const queue = [...responses]
  const spawn = async (input: SpawnIn): Promise<SpawnOut> => {
    calls.push(input)
    return queue.length > 0 ? queue.shift()! : { exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }
  }
  return { spawn, calls }
}

const mkd = () => fs.mkdtempSync(path.join(os.tmpdir(), 'w2725-ext-'))

const ws = (resp: Record<string, unknown>): SpawnOut => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: resp }), stderr: '' })
const wsFail = (message = 'nope'): SpawnOut => ({ exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'boom', message } }), stderr: '' })

function readEvents(file: string): Array<Record<string, unknown>> {
  if (!fs.existsSync(file)) return []
  return fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l) as Record<string, unknown>)
}

function fakeHost(services: Record<string, unknown>, registered: Array<Record<string, unknown>>) {
  return {
    tools: { register: (tool: Record<string, unknown>) => { registered.push(tool); return () => {} } },
    get: (name: string) => services[name],
  }
}

const fakeWatcherSpawn = () => ({ on() { return this }, stdout: { on() { return this } }, stderr: { on() { return this } }, kill() {}, exit() {}, pid: 1 })

function mrConfigFor(dir: string, onDelivery?: (d: Record<string, unknown>) => boolean | void | Promise<boolean>) {
  return {
    enabled: true,
    ledgerFilePath: path.join(dir, 'return-pending.jsonl'),
    ...(onDelivery ? { onDelivery } : {}),
    watcher: { binary: 'orca-fake', minReopenMs: 0, spawnFn: fakeWatcherSpawn },
  }
}

test('worker-start success with orca_session_id — event written, affinity persisted', async () => {
  const dir = mkd()
  try {
    const statePath = path.join(dir, 'state.json')
    const { spawn } = recordingSpawn([ws({ dispatchId: 'ctx_1', orca_session_id: '11111111-2222-4333-8444-555555555555', runId: 'run_a', state: 'ready', launch: { outcome: { kind: 'terminal', handle: 'term_x1' } } })])
    const hub = createOrcaHub({ from: 'term_x', spawn, statePath, externalEvents: { enabled: true } })
    hub.noteRunCreator('session-caller-a', 'run_a')
    const handler = createOrcaHubHandler({ hub })
    const r = await handler({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_a' })
    assert.equal(r.ok, true)
    const file = path.join(dir, 'external-events.jsonl')
    const events = readEvents(file)
    assert.equal(events.length, 1, 'exactly one event written on start')
    const started = events[0]!
    assert.equal(started.type, 'worker-started')
    assert.equal(started.source, 'orca-hub')
    assert.equal(started.workerSessionId, '11111111-2222-4333-8444-555555555555', 'orca_session_id parsed from response')
    assert.equal(started.runId, 'run_a')
    assert.equal(started.dispatchId, 'ctx_1')
    assert.equal(started.callerSessionId, 'session-caller-a', 'caller session linked from run affinity')
    assert.ok(typeof started.at === 'string' && !Number.isNaN(Date.parse(started.at)))
    assert.equal(hub.returnAffinity.workerSessionFor('run_a'), '11111111-2222-4333-8444-555555555555')
    assert.equal(hub.returnAffinity.flush(), true)
    const affRaw = JSON.parse(fs.readFileSync(path.join(dir, 'return-affinity.json'), 'utf8')) as { workers?: Record<string, string> }
    assert.equal(affRaw.workers?.run_a, '11111111-2222-4333-8444-555555555555', 'persisted to affinity file')
    const reloaded = new ReturnAffinity(affinityPathFor(statePath))
    assert.equal(reloaded.workerSessionFor('run_a'), '11111111-2222-4333-8444-555555555555', 'reloaded from disk')
    assert.equal(reloaded.forRun('run_a'), 'session-caller-a', 'caller affinity intact alongside workers')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('worker-start success WITHOUT orca_session_id — event written without it, no crash (handle not mistaken)', async () => {
  const dir = mkd()
  try {
    const statePath = path.join(dir, 'state.json')
    const { spawn } = recordingSpawn([ws({ dispatchId: 'ctx_2', launch: { outcome: { kind: 'terminal', handle: 'term_only_handle' } } })])
    const hub = createOrcaHub({ from: 'term_x', spawn, statePath, externalEvents: { enabled: true } })
    const handler = createOrcaHubHandler({ hub })
    const r = await handler({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_b' })
    assert.equal(r.ok, true)
    const events = readEvents(path.join(dir, 'external-events.jsonl'))
    assert.equal(events.length, 1)
    const started = events[0]!
    assert.equal(started.type, 'worker-started')
    assert.ok(!('workerSessionId' in started), 'workerSessionId key absent when missing')
    assert.equal(started.workerSessionId, undefined, 'missing field recorded as absent')
    assert.equal(hub.returnAffinity.workerSessionFor('run_b'), undefined, 'terminal handle never saved as worker session')
    hub.returnAffinity.flush()
    if (fs.existsSync(path.join(dir, 'return-affinity.json'))) {
      const affRaw = JSON.parse(fs.readFileSync(path.join(dir, 'return-affinity.json'), 'utf8')) as Record<string, unknown>
      assert.ok(!('workers' in affRaw), 'empty workers map omitted from persisted affinity')
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('worker-start failure — worker-failed event, no started event (also missing dispatchId & sanitized)', async () => {
  const dir = mkd()
  try {
    const statePath = path.join(dir, 'state.json')
    const secretSpec = 'CONFIDENTIAL_SPEC_MARKER_do_not_write'
    const { spawn } = recordingSpawn([
      wsFail('boom failure with https://user:password@example.com/redacted'),
      ws({ state: 'ready', note: 'no dispatch id here' }),
    ])
    const hub = createOrcaHub({ from: 'term_x', spawn, statePath, externalEvents: { enabled: true } })
    hub.noteRunCreator('session-caller-c', 'run_c')
    const handler = createOrcaHubHandler({ hub })
    const r = await handler({ action: 'worker-start', agent: 'codex', spec: secretSpec, runId: 'run_c' })
    assert.equal(r.ok, false)
    const r2 = await handler({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_c2' })
    assert.equal(r2.ok, false, 'missing dispatchId fails start')
    const file = path.join(dir, 'external-events.jsonl')
    const rawText = fs.readFileSync(file, 'utf8')
    const events = readEvents(file)
    assert.equal(events.find((e) => e.type === 'worker-started'), undefined, 'no positive event on failure or missing dispatchId')
    const failed = events.filter((e) => e.type === 'worker-failed')
    assert.equal(failed.length, 2, 'both real failures recorded')
    assert.equal(failed[0]!.runId, 'run_c')
    assert.equal(failed[0]!.callerSessionId, 'session-caller-c')
    assert.ok(!('dispatchId' in failed[0]!), 'failed start without dispatch never claims a dispatchId')
    assert.ok(!rawText.includes(secretSpec), 'worker spec/prompt never written to external JSONL')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('stopWorker writes worker-stopped after success; failure never writes false stop; release maps to stopped', async () => {
  const dir = mkd()
  try {
    const statePath = path.join(dir, 'state.json')
    const { spawn } = recordingSpawn([
      ws({ dispatchId: 'ctx_s1', orca_session_id: 'sess_stop_1' }),
      ws({ stopped: true }),
      ws({ released: true }),
      wsFail('cannot stop'),
    ])
    const hub = createOrcaHub({ from: 'term_x', spawn, statePath, externalEvents: { enabled: true } })
    hub.noteRunCreator('session-caller-stop', 'run_stop')
    const handler = createOrcaHubHandler({ hub })
    await handler({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_stop' })
    const rStop = await handler({ action: 'worker-stop', dispatchId: 'ctx_s1' })
    assert.equal(rStop.ok, true)
    const rRel = await handler({ action: 'worker-release', dispatchId: 'ctx_s1' })
    assert.equal(rRel.ok, true)
    const rStopFail = await handler({ action: 'worker-stop', dispatchId: 'ctx_missing' })
    assert.equal(rStopFail.ok, false, 'failed stop returns failure receipt')
    const events = readEvents(path.join(dir, 'external-events.jsonl'))
    const stopped = events.filter((e) => e.type === 'worker-stopped')
    assert.equal(stopped.length, 2, 'only successful stop and release produce worker-stopped')
    const s0 = stopped[0]!
    assert.equal(s0.dispatchId, 'ctx_s1')
    assert.equal(s0.runId, 'run_stop', 'stop correlated back to runId via tracked dispatch')
    assert.equal(s0.workerSessionId, 'sess_stop_1')
    assert.equal(s0.callerSessionId, 'session-caller-stop')
    assert.equal((s0.detail as Record<string, unknown>).action, 'stop')
    assert.equal((stopped[1]!.detail as Record<string, unknown>).action, 'release')
    assert.ok(!stopped.some((e) => e.dispatchId === 'ctx_missing'), 'failed stop never wrote worker-stopped')
    const fails = events.filter((e) => e.type === 'worker-failed')
    assert.ok(fails.some((e) => e.dispatchId === 'ctx_missing' && (e.detail as Record<string, unknown>).phase === 'worker-stop'), 'failed stop recorded as worker-failed')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('default OFF writes nothing (unset and explicit false, and no statePath never touches cwd)', async () => {
  const dir = mkd()
  try {
    const { spawn } = recordingSpawn([ws({ dispatchId: 'ctx_off_1', orca_session_id: 'sess_off' })])
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: path.join(dir, 'state.json') }) })
    await handler({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_off' })
    await handler({ action: 'worker-stop', dispatchId: 'ctx_off_1' })
    assert.equal(fs.existsSync(path.join(dir, 'external-events.jsonl')), false, 'default OFF: no file, no events')

    const hubExplicitOff = createOrcaHub({ from: 'term_x', spawn, statePath: path.join(dir, 'state.json'), externalEvents: { enabled: false } })
    assert.equal(hubExplicitOff.externalEvents.enabled, false)
    assert.equal(hubExplicitOff.externalEvents.append({ source: 'orca-hub', type: 'worker-started', at: new Date().toISOString() }), false)

    const hubNoPath = createOrcaHub({ from: 'term_x', spawn, statePath: null, externalEvents: { enabled: true } })
    assert.equal(hubNoPath.externalEvents.filePath, null, 'no cwd-relative default path when statePath null')
    assert.equal(fs.existsSync(path.join(process.cwd(), 'external-events.jsonl')), false, 'nothing written into cwd')
    assert.equal(fs.existsSync(path.join(dir, 'return-affinity.json')), false, 'no unrelated files created')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('writer failure never breaks the hub flow (and affinity in-memory still updated)', async () => {
  const dir = mkd()
  try {
    const statePath = path.join(dir, 'state.json')
    const blockerDir = path.join(dir, 'not-a-file-dir')
    fs.mkdirSync(blockerDir, { recursive: true })
    const { spawn } = recordingSpawn([ws({ dispatchId: 'ctx_9', orca_session_id: 'sess_9' })])
    const hub = createOrcaHub({ from: 'term_x', spawn, statePath, externalEvents: { enabled: true, filePath: blockerDir } })
    assert.equal(hub.externalEvents.enabled, true)
    const handler = createOrcaHubHandler({ hub })
    const r = await handler({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_z' })
    assert.equal(r.ok, true, 'hub result unaffected by event write failure')
    assert.equal(hub.returnAffinity.workerSessionFor('run_z'), 'sess_9', 'affinity still recorded even when event write fails')
    assert.equal(hub.externalEvents.append({ source: 'orca-hub', type: 'worker-started', at: new Date().toISOString() }, 'k'), false)
    assert.equal(hub.externalEvents.append({ source: 'orca-hub', type: 'worker-started', at: new Date().toISOString() }, 'k'), false)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('orca_session_id nested extraction & explicit custom filePath honored', async () => {
  assert.equal(extractWorkerSessionId({ orca_session_id: 'osid_top' }), 'osid_top')
  assert.equal(extractWorkerSessionId({ orcaSessionId: 'osid_camel' }), 'osid_camel')
  assert.equal(extractWorkerSessionId({ launch: { session_id: 'osid_launch' } }), 'osid_launch')
  assert.equal(extractWorkerSessionId({ launch: { outcome: { orca_session_id: 'osid_outcome' } } }), 'osid_outcome')
  assert.equal(extractWorkerSessionId({ worker: { orcaSessionId: 'osid_worker' } }), 'osid_worker')
  assert.equal(extractWorkerSessionId({ raw: { orca_session_id: 'osid_raw' } }), 'osid_raw')
  assert.equal(extractWorkerSessionId({ launch: { outcome: { handle: 'term_x' } } }), undefined, 'terminal handle never treated as session id')
  assert.equal(extractWorkerSessionId({ sessionId: 'term_abc' }), undefined, 'term_ value rejected as session id')
  assert.equal(extractWorkerSessionId({ sessionId: 'dispatch:abc' }), undefined)
  assert.equal(extractWorkerSessionId({ orca_session_id: '' }), undefined)
  assert.equal(extractWorkerSessionId(undefined), undefined)

  const dir = mkd()
  try {
    const customPath = path.join(dir, 'nested', 'custom-events.jsonl')
    const { spawn } = recordingSpawn([ws({ dispatchId: 'ctx_custom', launch: { session_id: 'osid_nested_1' } })])
    const hub = createOrcaHub({ from: 'term_x', spawn, statePath: path.join(dir, 'state.json'), externalEvents: { enabled: true, filePath: customPath } })
    const handler = createOrcaHubHandler({ hub })
    await handler({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_custom' })
    assert.equal(fs.existsSync(path.join(dir, 'external-events.jsonl')), false, 'default path not written when custom filePath set')
    const evs = readEvents(customPath)
    assert.equal(evs.length, 1)
    assert.equal(evs[0]!.workerSessionId, 'osid_nested_1', 'nested launch.session_id parsed')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('caller association via tool execute exec.agent captured on worker-start and result', async () => {
  const dir = mkd()
  try {
    const statePath = path.join(dir, 'state.json')
    const { spawn } = recordingSpawn([ws({ dispatchId: 'ctx_exec_1', orca_session_id: 'sess_exec_1', runId: 'run_exec' })])
    const hub = createOrcaHub({ from: 'term_x', spawn, statePath, externalEvents: { enabled: true } })
    hub.noteRunCreator('session-tool-caller', 'run_exec')
    const tool = createDshOrcaTool({ hub }) as { execute: (args: Record<string, unknown>, exec?: unknown) => Promise<Record<string, unknown>> }
    const r = await tool.execute({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_exec' }, { agent: { id: 'session-tool-caller' } })
    assert.equal(r.ok, true)
    const evs = readEvents(path.join(dir, 'external-events.jsonl'))
    assert.equal(evs[0]!.callerSessionId, 'session-tool-caller', 'exec.agent caller captured by noteCaller into event')
    assert.equal(evs[0]!.workerSessionId, 'sess_exec_1')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('worker-result recorded on worker_done observation, decoupled from wake failure, non-result types ignored', async () => {
  const dir = mkd()
  try {
    const statePath = path.join(dir, 'state.json')
    const { spawn } = recordingSpawn([ws({ dispatchId: 'ctx_res_1', orca_session_id: 'sess_res_1' })])
    const hub = createOrcaHub({ from: 'term_x', spawn, statePath, externalEvents: { enabled: true } })
    const registered: Array<Record<string, unknown>> = []
    const wakeFail = async () => { throw new Error('wake transport down') }
    const host = fakeHost({}, registered)
    const { dispose } = await attach(host as never, {
      hub,
      from: 'term_x',
      externalEvents: { enabled: true },
      messageReturn: mrConfigFor(dir, wakeFail),
    } as never)
    try {
      const handler = createOrcaHubHandler({ hub })
      await handler({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_res' })
      hub.noteRunCreator('session-caller-res', 'run_res')

      const deliver = (hub as unknown as { onReturnDelivery: (d: Record<string, unknown>) => Promise<boolean> }).onReturnDelivery
      assert.equal(typeof deliver, 'function')
      await deliver({ runtimeId: 'rt', runId: 'run_res', deliveryId: 'msg-keep', type: 'status', subject: 'heartbeat' })
      await deliver({ runtimeId: 'rt', runId: 'run_res', deliveryId: 'msg-q', type: 'question', subject: 'question' })

      const bodyMarker = 'CONFIDENTIAL_RESULT_BODY_MARKER_do_not_log'
      const ok = await deliver({
        runtimeId: 'rt', runId: 'run_res', deliveryId: 'dl-res-1', type: 'worker_done',
        subject: 'worker finished ok', body: bodyMarker, payload: { dispatchId: 'ctx_res_1' },
      })
      assert.equal(ok, false, 'wake failure propagates as delivery failure to ledger/caller')
      const file = path.join(dir, 'external-events.jsonl')
      const rawText = fs.readFileSync(file, 'utf8')
      assert.ok(!rawText.includes(bodyMarker), 'delivery body never written to external events')
      const events = readEvents(file)
      const results = events.filter((e) => e.type === 'worker-result')
      assert.equal(results.length, 1, 'exactly one worker-result despite wake failure')
      const r0 = results[0]!
      assert.equal(r0.runId, 'run_res')
      assert.equal(r0.dispatchId, 'ctx_res_1')
      assert.equal(r0.workerSessionId, 'sess_res_1', 'linked to started worker orca_session_id')
      assert.equal(r0.callerSessionId, 'session-caller-res')
      assert.equal(r0.subject, 'worker finished ok')
      assert.equal((r0.detail as Record<string, unknown>).deliveryType, 'worker_done')
      assert.ok(!('wakeOk' in (r0.detail as Record<string, unknown>)), 'never claims wake success')

      await deliver({ runtimeId: 'rt', runId: 'run_res', deliveryId: 'dl-res-1', type: 'worker_done', subject: 'worker finished ok' })
      assert.equal(readEvents(file).filter((e) => e.type === 'worker-result').length, 1, 'duplicate delivery deduped by requestId')

      await deliver({ runtimeId: 'rt', runId: 'run_res', deliveryId: 'dl-res-2', type: 'worker_done' })
      const afterSecond = readEvents(file).filter((e) => e.type === 'worker-result')
      assert.equal(afterSecond.length, 2)
      assert.equal(afterSecond[1]!.dispatchId, 'ctx_res_1', 'dispatchId falls back to hub startWorker tracking when payload lacks it')
    } finally { dispose() }
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('duplicate worker-start dispatchId deduped; writer dedupe keys and redaction work', async () => {
  const dir = mkd()
  try {
    const statePath = path.join(dir, 'state.json')
    const { spawn } = recordingSpawn([
      ws({ dispatchId: 'ctx_dup_1', orca_session_id: 'sess_dup_1' }),
      ws({ dispatchId: 'ctx_dup_1', orca_session_id: 'sess_dup_1' }),
    ])
    const hub = createOrcaHub({ from: 'term_x', spawn, statePath, externalEvents: { enabled: true, filePath: path.join(dir, 'custom.jsonl') } })
    const handler = createOrcaHubHandler({ hub })
    await handler({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_dup' })
    await handler({ action: 'worker-start', agent: 'codex', spec: 's', runId: 'run_dup' })
    assert.equal(readEvents(path.join(dir, 'custom.jsonl')).filter((e) => e.type === 'worker-started').length, 1, 'same dispatchId never double-emits started')

    const directPath = path.join(dir, 'direct.jsonl')
    const w = new ExternalEventWriter(directPath)
    const sample: ExternalEvent = {
      source: 'orca-hub', type: 'worker-failed', at: '2026-12-24T00:00:00.000Z',
      subject: 'ghp_123456789012345678901234567890123456', detail: { errorCode: 'x' },
    }
    assert.equal(w.append(sample, 'same-key'), true)
    assert.equal(w.append(sample, 'same-key'), false, 'duplicate key returns false and skips')
    assert.equal(readEvents(directPath).length, 1)
    const raw = fs.readFileSync(directPath, 'utf8')
    assert.ok(!raw.includes('ghp_123456789012345678901234567890123456'), 'token-shaped subject redacted')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('sanitized fixture (委派/返回/失败 各1条) matches schema, is sanitized and round-trips through writer', () => {
  const fixturePath = path.join(process.cwd(), 'test', 'fixtures', 'external-events.sample.jsonl')
  assert.equal(fs.existsSync(fixturePath), true, 'fixture file exists in repo')
  const raw = fs.readFileSync(fixturePath, 'utf8')
  assert.ok(!/[A-Za-z]:\\|\/Users\/|\/home\/|大肥鱼|Admin|ghp_|sk-ant-|Bearer /.test(raw), 'fixture has no local paths, user names or tokens')
  const rows = raw.split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l) as Record<string, unknown>)
  assert.equal(rows.length, 3, '1 delegate + 1 result + 1 failure')
  assert.deepEqual(rows.map((r) => r.type), ['worker-started', 'worker-result', 'worker-failed'])
  const allowedKeys = new Set(['source', 'type', 'at', 'runId', 'dispatchId', 'workerSessionId', 'callerSessionId', 'subject', 'detail'])
  for (const r of rows) {
    assert.equal(r.source, 'orca-hub')
    assert.ok(typeof r.at === 'string' && !Number.isNaN(Date.parse(r.at)))
    assert.ok(typeof r.callerSessionId === 'string' || typeof r.runId === 'string')
    for (const k of Object.keys(r)) assert.ok(allowedKeys.has(k), 'unexpected key in fixture: ' + k)
    assert.deepEqual(sanitizeExternalEvent(r as unknown as ExternalEvent), r, 'fixture survives sanitizer unchanged')
  }
  const dir = mkd()
  try {
    const outFile = path.join(dir, 'roundtrip.jsonl')
    const w = new ExternalEventWriter(outFile)
    for (let i = 0; i < rows.length; i++) {
      const ev = rows[i] as unknown as ExternalEvent
      assert.equal(w.append(ev, 'fixture-' + i), true)
    }
    assert.deepEqual(readEvents(outFile), rows, 'fixture round-trips verbatim through ExternalEventWriter')
    assert.equal(defaultExternalEventsPath(path.join(dir, 'state.json')), path.join(dir, 'external-events.jsonl'))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('同 run 双 worker 的 worker-result 按 payload JSON 字符串的 dispatchId 归属，不串到后启动 worker', async () => {
  const dir = mkd()
  try {
    const statePath = path.join(dir, 'state.json')
    const B_SID = 'b0000000-0000-4000-8000-000000000001'
    const C_SID = 'c0000000-0000-4000-8000-000000000002'
    const { spawn } = recordingSpawn([
      ws({ dispatchId: 'ctx_B', runId: 'run_dual', state: 'starting', agent: 'codex', orca_session_id: B_SID, terminal: 'term_b' }),
      ws({ dispatchId: 'ctx_C', runId: 'run_dual', state: 'starting', agent: 'codex', orca_session_id: C_SID, terminal: 'term_c' }),
    ])
    const hub = createOrcaHub({ from: 'term_x', spawn, statePath, externalEvents: { enabled: true } })
    const { dispose } = await attach(fakeHost({}, []) as never, {
      hub, from: 'term_x', externalEvents: { enabled: true }, messageReturn: mrConfigFor(dir, async () => true),
    } as never)
    try {
      const handler = createOrcaHubHandler({ hub })
      await handler({ action: 'worker-start', agent: 'codex', spec: 'b', runId: 'run_dual' })
      await handler({ action: 'worker-start', agent: 'codex', spec: 'c', runId: 'run_dual' })
      const deliver = (hub as unknown as { onReturnDelivery: (d: Record<string, unknown>) => Promise<boolean> }).onReturnDelivery
      await deliver({ runtimeId: 'rt', runId: 'run_dual', deliveryId: 'dl-b', type: 'worker_done', subject: 'worker-B 管理与查询接口完成', payload: JSON.stringify({ dispatchId: 'ctx_B', outcome: 'succeeded' }) })
      await deliver({ runtimeId: 'rt', runId: 'run_dual', deliveryId: 'dl-c', type: 'worker_done', subject: 'worker-C 已提交并验证', payload: JSON.stringify({ dispatchId: 'ctx_C', outcome: 'succeeded' }) })
      const rs = readEvents(path.join(dir, 'external-events.jsonl')).filter((e) => e.type === 'worker-result')
      assert.equal(rs.length, 2)
      assert.equal(rs[0]!.dispatchId, 'ctx_B', 'B 的 result 回到 B 的 dispatch（旧代码会串到后启动的 ctx_C）')
      assert.equal(rs[0]!.workerSessionId, B_SID)
      assert.equal(rs[1]!.dispatchId, 'ctx_C')
      assert.equal(rs[1]!.workerSessionId, C_SID)
      // payload 缺 dispatchId 时按 fromHandle(terminal) 精确映射，不靠 runId 单值猜
      await deliver({ runtimeId: 'rt', runId: 'run_dual', deliveryId: 'dl-b2', type: 'worker_done', subject: 'again', fromHandle: 'term_b' })
      const rs2 = readEvents(path.join(dir, 'external-events.jsonl')).filter((e) => e.type === 'worker-result')
      assert.equal(rs2[2]!.dispatchId, 'ctx_B', 'fromHandle terminal handle maps to exact dispatch')
      assert.equal(rs2[2]!.workerSessionId, B_SID)
      // 两者都没有时 runId 有多个 dispatch → 不猜（无 dispatchId/workerSessionId）
      await deliver({ runtimeId: 'rt', runId: 'run_dual', deliveryId: 'dl-x', type: 'worker_done', subject: 'no handle' })
      const rs3 = readEvents(path.join(dir, 'external-events.jsonl')).filter((e) => e.type === 'worker-result')
      assert.ok(!('dispatchId' in rs3[3]!), 'ambiguous runId must not fall back to the last dispatch')
    } finally { dispose() }
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('同 run 三 worker 的 worker-result 按 payload dispatchId 各自归属（N≥3，不串线）', async () => {
  const dir = mkd()
  try {
    const statePath = path.join(dir, 'state.json')
    const SIDS = [
      '30000000-0000-4000-8000-000000000001',
      '30000000-0000-4000-8000-000000000002',
      '30000000-0000-4000-8000-000000000003',
    ]
    const IDS = ['ctx_tri_1', 'ctx_tri_2', 'ctx_tri_3']
    const { spawn } = recordingSpawn(IDS.map((d, i) => ws({
      dispatchId: d, runId: 'run_tri', state: 'starting', agent: 'codex',
      orca_session_id: SIDS[i], terminal: 'term_tri_' + (i + 1),
    })))
    const hub = createOrcaHub({ from: 'term_x', spawn, statePath, externalEvents: { enabled: true } })
    const { dispose } = await attach(fakeHost({}, []) as never, {
      hub, from: 'term_x', externalEvents: { enabled: true }, messageReturn: mrConfigFor(dir, async () => true),
    } as never)
    try {
      const handler = createOrcaHubHandler({ hub })
      for (let i = 0; i < 3; i++) {
        const r = await handler({ action: 'worker-start', agent: 'codex', spec: 'tri-' + i, runId: 'run_tri' })
        assert.equal(r.ok, true)
      }
      const started = readEvents(path.join(dir, 'external-events.jsonl')).filter((e) => e.type === 'worker-started')
      assert.equal(started.length, 3)
      for (let i = 0; i < 3; i++) assert.equal(started.find((e) => e.dispatchId === IDS[i])?.workerSessionId, SIDS[i])

      const deliver = (hub as unknown as { onReturnDelivery: (d: Record<string, unknown>) => Promise<boolean> }).onReturnDelivery
      // 乱序送达，验证归属只看 dispatchId 而非启动顺序
      await deliver({ runtimeId: 'rt', runId: 'run_tri', deliveryId: 'tri-3', type: 'worker_done', payload: JSON.stringify({ dispatchId: IDS[2], outcome: 'succeeded' }) })
      await deliver({ runtimeId: 'rt', runId: 'run_tri', deliveryId: 'tri-1', type: 'worker_done', payload: JSON.stringify({ dispatchId: IDS[0], outcome: 'succeeded' }) })
      await deliver({ runtimeId: 'rt', runId: 'run_tri', deliveryId: 'tri-2', type: 'worker_done', payload: JSON.stringify({ dispatchId: IDS[1], outcome: 'succeeded' }) })
      const rs = readEvents(path.join(dir, 'external-events.jsonl')).filter((e) => e.type === 'worker-result')
      assert.equal(rs.length, 3)
      assert.deepEqual(rs.map((e) => e.dispatchId).sort(), [...IDS].sort())
      for (let i = 0; i < 3; i++) assert.equal(rs.find((e) => e.dispatchId === IDS[i])?.workerSessionId, SIDS[i])
      assert.equal(new Set(rs.map((e) => e.workerSessionId)).size, 3, '三 worker 的 workerSessionId 互不串号')

      // fromHandle 无 payload dispatchId：仍按 terminal 精确映射
      await deliver({ runtimeId: 'rt', runId: 'run_tri', deliveryId: 'tri-h2', type: 'worker_done', fromHandle: 'term_tri_2' })
      const rs2 = readEvents(path.join(dir, 'external-events.jsonl')).filter((e) => e.type === 'worker-result')
      assert.equal(rs2[3]!.dispatchId, IDS[1])
      assert.equal(rs2[3]!.workerSessionId, SIDS[1])
      // 没有 payload/fromHandle：runId 有 3 个 dispatch → 不猜
      await deliver({ runtimeId: 'rt', runId: 'run_tri', deliveryId: 'tri-x', type: 'worker_done' })
      const rs3 = readEvents(path.join(dir, 'external-events.jsonl')).filter((e) => e.type === 'worker-result')
      assert.ok(!('dispatchId' in rs3[4]!), 'ambiguous runId must not fall back with 3 workers')

      for (let i = 0; i < 3; i++) await handler({ action: 'worker-release', dispatchId: IDS[i] })
      const stopped = readEvents(path.join(dir, 'external-events.jsonl')).filter((e) => e.type === 'worker-stopped')
      assert.equal(stopped.length, 3)
      for (let i = 0; i < 3; i++) assert.equal(stopped.find((e) => e.dispatchId === IDS[i])?.workerSessionId, SIDS[i])
      assert.deepEqual(hub.returnAffinity.workerSessionsFor('run_tri'), SIDS)
      assert.equal(hub.returnAffinity.workerSessionFor('run_tri'), undefined)
    } finally { dispose() }
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
