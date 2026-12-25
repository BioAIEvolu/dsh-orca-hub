/**
 * W2698/W2701/W2703: in-plugin delivery wake (W2693 option A) — builtin onDelivery.
 *
 * W2703 boundaries: run-affinity only (no last-caller guess), first-writer-wins run
 * mapping, per-delivery woken idempotency, flush-false accounting, change-only
 * throttled affinity persistence.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createOrcaHub } from '../src/hub.ts'
import { ReturnAffinity, affinityPathFor } from '../src/return-affinity.ts'

function fakeAgent(id: string) {
  const state: { calls: unknown[]; flushed: number } = { calls: [], flushed: 0 }
  const agent: any = {
    id,
    session: { id },
    followup(message: unknown) { state.calls.push(message) },
  }
  return { agent, state }
}

function hostFor(services: Record<string, unknown>, registered: any[]) {
  return {
    tools: { register: (tool: any) => { registered.push(tool); return () => {} } },
    get: (name: string) => services[name],
  }
}

function baseConfig(dir: string) {
  return {
    env: { PATH: '', ORCA_CLI_PATH: 'D:/fake/orca.exe' }, from: 'term_x',
    spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{"runId":"run-new-1"}}', stderr: '' }),
    statePath: null as string | null,
    messageReturn: {
      enabled: true,
      ledgerFilePath: join(dir, 'pending.jsonl'),
      watcher: { binary: 'orca-fake', minReopenMs: 0, spawnFn: () => ({ on() { return this }, stdout: { on() { return this } }, stderr: { on() { return this } }, kill() {}, exit() {}, pid: 1 }) },
    },
  }
}

test('W2698/W2701 wake: exec.agent affinity → followup schedule message → flush → ledger delivered', async () => {
  const { attach } = await import('../src/index.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2698-wake-'))
  try {
    const registered: any[] = []
    const a = fakeAgent('session-A')
    let flushes = 0
    const services = { sessionController: { resolveAgent: async (id: string) => ({ agent: id === 'session-A' ? a.agent : undefined }) }, sessions: { flush: async () => { flushes++; return true } } }
    const host = hostFor(services, registered)
    const hub = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{"runId":"run-new-1"}}', stderr: '' }), statePath: null })
    const { dispose } = await attach(host as never, { ...baseConfig(dir), hub } as never)
    hub.noteRunCreator('session-A', 'run-X')
    assert.equal((hub as any).wakeTargetSessionFor('run-X'), 'session-A')
    const ok = await (hub as any).onReturnDelivery({ runtimeId: 'rt', runId: 'run-X', deliveryId: 'dl-1', subject: 'worker done', body: 'all good', type: 'worker_done' })
    assert.equal(ok, true, 'delivery accepted')
    assert.equal(a.state.calls.length, 1, 'followup called once')
    const msg: any = a.state.calls[0]
    assert.equal(msg.role, 'user')
    assert.equal(msg.source.kind, 'schedule')
    assert.ok(typeof msg.id === 'string' && msg.id.length > 0)
    assert.ok(msg.content[0].text.includes('【Orca 回流交付】'))
    assert.ok(msg.content[0].text.includes('worker done'))
    assert.ok(msg.content[0].text.includes('run-X'))
    assert.ok(msg.content[0].text.includes('dl-1'))
    assert.equal(flushes, 1, 'session flush called')
    assert.equal((hub as any).returnLedger.isDelivered('rt/run-X/dl-1'), true, 'ledger marks delivered')
    dispose()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('W2703 wake: unknown runId stays ledger-only even after another session called the tool (no lastCaller guess)', async () => {
  const { attach } = await import('../src/index.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2698-noaff-'))
  try {
    const registered: any[] = []
    const b = fakeAgent('session-B')
    const services = { sessionController: { resolveAgent: async (id: string) => (id === 'session-B' ? { agent: b.agent } : { error: { code: 'session/not-found' } }) } }
    const host = hostFor(services, registered)
    const hub = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }), statePath: null })
    const { dispose } = await attach(host as never, { ...baseConfig(dir), hub } as never)
    await registered[0].execute({ action: 'status' }, { agent: { id: 'session-B' } })
    assert.equal(hub.wakeTargetSessionFor('run-unknown'), undefined, 'no lastCaller fallback')
    const ok = await (hub as any).onReturnDelivery({ runtimeId: 'rt', runId: 'run-unknown', deliveryId: 'dl-2', subject: 's', body: 'b' })
    assert.equal(ok, false)
    assert.equal(b.state.calls.length, 0, 'no wake without run affinity')
    const pending = (hub as any).returnLedger.listPending('run-unknown')
    assert.equal(pending.length, 1)
    assert.ok(String(pending[0].lastError).includes('no session affinity'))
    dispose()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('W2703 wake: run mapping is first-writer-wins — a later different session cannot overwrite it', async () => {
  const { attach } = await import('../src/index.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2703-firstwins-'))
  try {
    const registered: any[] = []
    const a = fakeAgent('session-A'); const b = fakeAgent('session-B')
    const services = { sessionController: { resolveAgent: async (id: string) => ({ agent: id === 'session-A' ? a.agent : b.agent }) } }
    const host = hostFor(services, registered)
    const hub = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }), statePath: null })
    const { dispose } = await attach(host as never, { ...baseConfig(dir), hub } as never)
    hub.noteRunCreator('session-A', 'run-Z')
    await registered[0].execute({ action: 'run-show', runId: 'run-Z' }, { agent: { id: 'session-B' } })
    assert.equal(hub.wakeTargetSessionFor('run-Z'), 'session-A', 'first mapping kept')
    const ok = await (hub as any).onReturnDelivery({ runtimeId: 'rt', runId: 'run-Z', deliveryId: 'dl-3' })
    assert.equal(ok, true)
    assert.equal(a.state.calls.length, 1, 'original session woken')
    assert.equal(b.state.calls.length, 0, 'later session not woken')
    dispose()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('W2698/W2701 wake: followup throws → markFailed → pending retained for return-pending reconciliation', async () => {
  const { attach } = await import('../src/index.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2698-throw-'))
  try {
    const registered: any[] = []
    const a = fakeAgent('session-C')
    a.agent.followup = () => { throw new Error('followup boom') }
    const services = { sessionController: { resolveAgent: async () => ({ agent: a.agent }) } }
    const host = hostFor(services, registered)
    const hub = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }), statePath: null })
    const { dispose } = await attach(host as never, { ...baseConfig(dir), hub } as never)
    hub.noteRunCreator('session-C', 'run-C')
    const ok = await (hub as any).onReturnDelivery({ runtimeId: 'rt', runId: 'run-C', deliveryId: 'dl-4', subject: 's', body: 'b' })
    assert.equal(ok, false)
    const ledger = (hub as any).returnLedger
    assert.equal(ledger.isDelivered('rt/run-C/dl-4'), false, 'not delivered')
    const pending = ledger.listPending('run-C')
    assert.equal(pending.length, 1, 'still pending')
    assert.ok(String(pending[0].lastError).includes('followup boom'))
    dispose()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('W2698/W2701 wake: duplicate delivery is deduped (no second followup)', async () => {
  const { attach } = await import('../src/index.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2698-dedupe-'))
  try {
    const registered: any[] = []
    const a = fakeAgent('session-D')
    const services = { sessionController: { resolveAgent: async () => ({ agent: a.agent }) } }
    const host = hostFor(services, registered)
    const hub = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }), statePath: null })
    const { dispose } = await attach(host as never, { ...baseConfig(dir), hub } as never)
    hub.noteRunCreator('session-D', 'run-D')
    const d = { runtimeId: 'rt', runId: 'run-D', deliveryId: 'dl-5', subject: 's', body: 'b' }
    assert.equal(await (hub as any).onReturnDelivery(d), true)
    assert.equal(await (hub as any).onReturnDelivery(d), true)
    assert.equal(a.state.calls.length, 1, 'second identical delivery does not wake again')
    dispose()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('W2698/W2701 wake: explicit onDelivery still wins over the built-in wake; wake:false → ledger-only', async () => {
  const { attach } = await import('../src/index.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2698-prio-'))
  try {
    const registered: any[] = []
    const a = fakeAgent('session-E')
    let explicit = 0
    const services = { sessionController: { resolveAgent: async () => ({ agent: a.agent }) } }
    const host = hostFor(services, registered)
    const hub = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }), statePath: null })
    const cfg = baseConfig(dir) as any
    cfg.messageReturn.onDelivery = () => { explicit++; return true }
    const { dispose } = await attach(host as never, { ...cfg, hub } as never)
    hub.noteRunCreator('session-E', 'run-E')
    await (hub as any).onReturnDelivery({ runtimeId: 'rt', runId: 'run-E', deliveryId: 'dl-6' })
    assert.equal(explicit, 1, 'explicit callback used')
    assert.equal(a.state.calls.length, 0, 'builtin wake not used when onDelivery exists')
    dispose()
    // wake:false without onDelivery → old ledger-only semantics
    const dir2 = mkdtempSync(join(tmpdir(), 'w2698-wakefalse-'))
    try {
      const reg2: any[] = []
      const hub2 = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }), statePath: null })
      const cfg2 = baseConfig(dir2) as any
      cfg2.messageReturn.wake = false
      const host2 = hostFor(services, reg2)
      const { dispose: d2 } = await attach(host2 as never, { ...cfg2, hub: hub2 } as never)
      hub2.noteRunCreator('session-E', 'run-E')
      const ok = await (hub2 as any).onReturnDelivery({ runtimeId: 'rt', runId: 'run-E', deliveryId: 'dl-7' })
      assert.equal(ok, false)
      assert.equal((hub2 as any).returnLedger.listPending('run-E').length, 1)
      assert.equal(a.state.calls.length, 0)
      d2()
    } finally { rmSync(dir2, { recursive: true, force: true }) }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('W2698/W2701 wake: sessionController error falls back to agents.get', async () => {
  const { attach } = await import('../src/index.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2698-resolve-'))
  try {
    const registered: any[] = []
    const a = fakeAgent('session-F')
    const services = {
      sessionController: { resolveAgent: async () => ({ error: { code: 'session/not-found' } }) },
      agents: { get: (id: string) => (id === 'session-F' ? a.agent : undefined) },
    }
    const host = hostFor(services, registered)
    const hub = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }), statePath: null })
    const { dispose } = await attach(host as never, { ...baseConfig(dir), hub } as never)
    hub.noteRunCreator('session-F', 'run-F')
    const ok = await (hub as any).onReturnDelivery({ runtimeId: 'rt', runId: 'run-F', deliveryId: 'dl-8' })
    assert.equal(ok, true, 'agents.get fallback resolves the agent')
    assert.equal(a.state.calls.length, 1)
    dispose()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('W2698/W2703 wake: flush false after enqueue still counts as delivered (no retry wake); re-delivery does not followup again', async () => {
  const { attach } = await import('../src/index.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2703-flushfalse-'))
  try {
    const registered: any[] = []
    const a = fakeAgent('session-H')
    const services = { sessionController: { resolveAgent: async () => ({ agent: a.agent }) }, sessions: { flush: async () => false } }
    const host = hostFor(services, registered)
    const hub = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }), statePath: null })
    const { dispose } = await attach(host as never, { ...baseConfig(dir), hub } as never)
    hub.noteRunCreator('session-H', 'run-H')
    const d = { runtimeId: 'rt', runId: 'run-H', deliveryId: 'dl-9', subject: 's', body: 'b' }
    assert.equal(await (hub as any).onReturnDelivery(d), true, 'enqueue counts as delivered even when flush says false')
    assert.equal(a.state.calls.length, 1, 'followup once')
    assert.equal((hub as any).returnLedger.isDelivered('rt/run-H/dl-9'), true, 'ledger delivered')
    assert.equal((hub as any).returnLedger.listPending('run-H').length, 0, 'no pending retry record')
    assert.equal((hub as any).returnAffinity.hasWoken('rt/run-H/dl-9'), true, 'woken key recorded')
    // re-delivery of the same delivery → no second followup (both ledger and woken guard agree)
    assert.equal(await (hub as any).onReturnDelivery(d), true)
    assert.equal(a.state.calls.length, 1, 'no duplicate wake')
    dispose()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('W2703 wake: flush throwing is treated like flush false (enqueue still delivered)', async () => {
  const { attach } = await import('../src/index.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2703-flushthrow-'))
  try {
    const registered: any[] = []
    const a = fakeAgent('session-I')
    const services = { sessionController: { resolveAgent: async () => ({ agent: a.agent }) }, sessions: { flush: async () => { throw new Error('flush exploded') } } }
    const host = hostFor(services, registered)
    const hub = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }), statePath: null })
    const { dispose } = await attach(host as never, { ...baseConfig(dir), hub } as never)
    hub.noteRunCreator('session-I', 'run-I')
    assert.equal(await (hub as any).onReturnDelivery({ runtimeId: 'rt', runId: 'run-I', deliveryId: 'dl-10' }), true)
    assert.equal(a.state.calls.length, 1)
    assert.equal((hub as any).returnLedger.isDelivered('rt/run-I/dl-10'), true)
    dispose()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('W2703 ReturnAffinity: first-wins runs, woken set, change-only debounced persist, no lastCaller field', () => {
  const dir = mkdtempSync(join(tmpdir(), 'w2703-aff-'))
  try {
    const statePath = join(dir, 'state.json')
    assert.equal(affinityPathFor(statePath), join(dir, 'return-affinity.json'))
    const a = new ReturnAffinity(affinityPathFor(statePath))
    assert.equal(a.persistCount, 0, 'constructed with no writes')
    assert.equal(a.note('session-A', 'run-1'), true, 'new mapping')
    assert.equal(a.note('session-A', 'run-1'), false, 'same mapping is not a change')
    assert.equal(a.note('session-B', 'run-1'), false, 'different session cannot overwrite (first-writer-wins)')
    assert.equal(a.forRun('run-1'), 'session-A')
    assert.equal(a.note('session-B'), false, 'no runId → no affinity recorded')
    assert.equal(a.persistCount, 0, 'writes are debounced, not synchronous per call')
    assert.equal(a.markWoken('rt/run-1/d-1'), true)
    assert.equal(a.markWoken('rt/run-1/d-1'), false, 'duplicate woken key is not a change')
    assert.equal(a.flush(), true)
    assert.equal(a.persistCount, 1, 'debounced batch persisted once')
    const raw = JSON.parse(readFileSync(join(dir, 'return-affinity.json'), 'utf8'))
    assert.deepEqual(raw, { runs: { 'run-1': 'session-A' }, woken: { 'rt/run-1/d-1': true } })
    assert.equal(Object.prototype.hasOwnProperty.call(raw, 'lastCaller'), false, 'no lastCaller persisted')
    const b = new ReturnAffinity(affinityPathFor(statePath))
    assert.equal(b.forRun('run-1'), 'session-A')
    assert.equal(b.hasWoken('rt/run-1/d-1'), true)
    assert.equal(b.forRun('run-2'), undefined)
    assert.equal(affinityPathFor(null), null, 'memory-only when no state path')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('W2703 ReturnAffinity: notes coalesce into one debounced write and never lose mappings', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'w2703-aff-throttle-'))
  try {
    const statePath = join(dir, 'state.json')
    const a = new ReturnAffinity(affinityPathFor(statePath))
    for (let i = 0; i < 5; i++) assert.equal(a.note('session-' + i, 'run-' + i), true)
    assert.equal(a.persistCount, 0, 'no synchronous write per note')
    assert.equal(existsSync(join(dir, 'return-affinity.json')), false, 'file not written before the debounce fires')
    await new Promise((r) => setTimeout(r, 450))
    assert.equal(a.persistCount, 1, 'one coalesced write for five changes')
    const raw = JSON.parse(readFileSync(join(dir, 'return-affinity.json'), 'utf8'))
    assert.deepEqual(Object.keys(raw.runs).sort(), ['run-0', 'run-1', 'run-2', 'run-3', 'run-4'])
    assert.equal(a.note('session-9', 'run-5'), true)
    a.flush()
    assert.equal(a.persistCount, 2)
    const raw2 = JSON.parse(readFileSync(join(dir, 'return-affinity.json'), 'utf8'))
    assert.equal(raw2.runs['run-5'], 'session-9', 'memory state never clobbered by an earlier snapshot')
    assert.equal(raw2.runs['run-0'], 'session-0')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('W2698/W2701 wake: tool execute captures runId from run-create result for affinity', async () => {
  const { attach } = await import('../src/index.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2698-runres-'))
  try {
    const registered: any[] = []
    const host = hostFor({}, registered)
    const hub = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{"runId":"run-new-9"}}', stderr: '' }), statePath: null })
    const { dispose } = await attach(host as never, { ...baseConfig(dir), hub } as never)
    const r: any = await registered[0].execute({ action: 'run-create', objective: 'demo' }, { agent: { id: 'session-G' } })
    assert.equal(r.ok, true)
    assert.equal(hub.wakeTargetSessionFor('run-new-9'), 'session-G', 'result runId captured')
    dispose()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('return-affinity: only a successful run-create binds — another session run-show cannot steal it, original owner still receives', async () => {
  const { attach } = await import('../src/index.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2813-owner-'))
  try {
    const registered: any[] = []
    const a = fakeAgent('session-A'); const b = fakeAgent('session-B')
    const services = { sessionController: { resolveAgent: async (id: string) => ({ agent: id === 'session-A' ? a.agent : b.agent }) } }
    const host = hostFor(services, registered)
    const hub = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{"runId":"run-owner-1"}}', stderr: '' }), statePath: null })
    const { dispose } = await attach(host as never, { ...baseConfig(dir), hub } as never)
    const created: any = await registered[0].execute({ action: 'run-create', objective: 'demo' }, { agent: { id: 'session-A' } })
    assert.equal(created.ok, true)
    assert.equal(hub.wakeTargetSessionFor('run-owner-1'), 'session-A', 'creator owns the run affinity')
    const peek: any = await registered[0].execute({ action: 'run-show', runId: 'run-owner-1' }, { agent: { id: 'session-B' } })
    assert.equal(peek.ok, true)
    assert.equal(hub.wakeTargetSessionFor('run-owner-1'), 'session-A', 'another session run-show cannot steal the binding')
    const ok = await (hub as any).onReturnDelivery({ runtimeId: 'rt', runId: 'run-owner-1', deliveryId: 'w2813-dl-1', type: 'worker_done' })
    assert.equal(ok, true)
    assert.equal(a.state.calls.length, 1, 'original owner still receives')
    assert.equal(b.state.calls.length, 0, 'run-show reader not woken')
    dispose()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('return-rebind: owner-only explicit transfer, confirm required, audited in return-affinity.json, new owner receives', async () => {
  const { attach } = await import('../src/index.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2813-rebind-'))
  try {
    const registered: any[] = []
    const a = fakeAgent('session-A'); const b = fakeAgent('session-B')
    const services = { sessionController: { resolveAgent: async (id: string) => ({ agent: id === 'session-A' ? a.agent : b.agent }) } }
    const host = hostFor(services, registered)
    const statePath = join(dir, 'state.json')
    const hub = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{"runId":"run-rebind-1"}}', stderr: '' }), statePath })
    const { dispose } = await attach(host as never, { ...baseConfig(dir), hub } as never)
    await registered[0].execute({ action: 'run-create', objective: 'demo' }, { agent: { id: 'session-A' } })
    assert.equal(hub.wakeTargetSessionFor('run-rebind-1'), 'session-A')

    const noConfirm: any = await registered[0].execute({ action: 'return-rebind', runId: 'run-rebind-1', toSessionId: 'session-B' }, { agent: { id: 'session-A' } })
    assert.equal(noConfirm.ok, false, 'confirm:true required')
    assert.equal(hub.wakeTargetSessionFor('run-rebind-1'), 'session-A', 'no change without confirm')

    const notOwner: any = await registered[0].execute({ action: 'return-rebind', runId: 'run-rebind-1', toSessionId: 'session-B', confirm: true }, { agent: { id: 'session-B' } })
    assert.equal(notOwner.ok, false, 'non-owner is refused')
    assert.equal(notOwner.error?.code, 'policy')
    assert.equal(hub.wakeTargetSessionFor('run-rebind-1'), 'session-A', 'non-owner cannot rebind')

    const reb: any = await registered[0].execute({ action: 'return-rebind', runId: 'run-rebind-1', toSessionId: 'session-B', confirm: true, reason: 'handoff to B' }, { agent: { id: 'session-A' } })
    assert.equal(reb.ok, true)
    assert.equal(reb.data?.changed, true)
    assert.equal(hub.wakeTargetSessionFor('run-rebind-1'), 'session-B', 'new owner is bound')
    const log = hub.returnAffinity.rebindsFor('run-rebind-1')
    assert.equal(log.length, 1)
    assert.deepEqual({ runId: log[0]!.runId, from: log[0]!.from, to: log[0]!.to, actor: log[0]!.actor, reason: log[0]!.reason }, { runId: 'run-rebind-1', from: 'session-A', to: 'session-B', actor: 'session-A', reason: 'handoff to B' })
    assert.ok(!Number.isNaN(Date.parse(log[0]!.at)), 'rebind audit has an ISO timestamp')
    assert.equal(hub.returnAffinity.flush(), true)
    const raw = JSON.parse(readFileSync(join(dir, 'return-affinity.json'), 'utf8')) as { runs: Record<string, string>; rebinds: Array<Record<string, unknown>> }
    assert.equal(raw.runs['run-rebind-1'], 'session-B')
    assert.equal(raw.rebinds.length, 1)
    assert.equal(raw.rebinds[0]!.from, 'session-A'); assert.equal(raw.rebinds[0]!.to, 'session-B'); assert.equal(raw.rebinds[0]!.actor, 'session-A')
    const reloaded = new ReturnAffinity(affinityPathFor(statePath))
    assert.equal(reloaded.forRun('run-rebind-1'), 'session-B')
    assert.equal(reloaded.rebindsFor('run-rebind-1').length, 1)
    const ok = await (hub as any).onReturnDelivery({ runtimeId: 'rt', runId: 'run-rebind-1', deliveryId: 'w2813-dl-2', type: 'worker_done' })
    assert.equal(ok, true)
    assert.equal(b.state.calls.length, 1, 'new owner receives after rebind')
    assert.equal(a.state.calls.length, 0, 'old owner no longer receives')
    dispose()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
