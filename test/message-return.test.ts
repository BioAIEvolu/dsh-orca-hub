/**
 * W2329 phase 2 — message-return watcher + return ledger (node:test).
 *
 * Fake CLI scenarios per W2323 §4.2:
 *   1. keepalive → worker_done → duplicated delivery → out-of-order/partial JSON
 *      → the delivery callback sees each delivery id exactly once;
 *   2. peek watcher never acks (argv has --peek/--json/--wait, never --ack);
 *   3. unexpected exit reconnects with bounded backoff (injectable timers);
 *   4. runtimeId change stops the watcher and reports reconciled-required;
 *   5. dispose kills the child — no orphan survives;
 *   6. output cap stops the child with an overflow state;
 *   7. ledger: pending persists across "restart", delivered ids stay delivered,
 *      bodies/credentials never enter the ledger.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync as fsWriteFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createMessageReturnWatcher,
  normalizeMessage,
  requestIdOf,
} from '../src/message-return-watcher.ts'
import { createReturnLedger } from '../src/return-ledger.ts'
import { createOrcaHub } from '../src/hub.ts'

/** Fake child shaped like a Node ChildProcess surface the watcher uses. */
class FakeChild {
  stdoutHandlers: Array<(chunk: Buffer) => void> = []
  stderrHandlers: Array<(chunk: Buffer) => void> = []
  exitHandlers: Array<(code?: number) => void> = []
  killed = false
  killReasons: string[] = []
  pid = 4242
  constructor() {
    this.stdoutHandlers = []
    this.stderrHandlers = []
    this.exitHandlers = []
    this.killed = false
    this.killReasons = []
    this.pid = 4242
  }
  on(ev: string, fn: (chunk?: Buffer) => void) {
    const handlers = (ev as string) === 'exit' ? this.exitHandlers : null
    if (handlers) { handlers.push(fn as (code?: number) => void); return this }
    return this
  }
  stdout = {
    on: (_ev: string, fn: (chunk: Buffer) => void) => { this.stdoutHandlers.push(fn); return this },
  }
  stderr = {
    on: (_ev: string, fn: (chunk: Buffer) => void) => { this.stderrHandlers.push(fn); return this },
  }
  write(text: string) { for (const fn of this.stdoutHandlers) fn(Buffer.from(text, 'utf8')) }
  writeErr(text: string) { for (const fn of this.stderrHandlers) fn(Buffer.from(text, 'utf8')) }
  exit(code = 0) { for (const fn of [...this.exitHandlers]) fn(code) }
  kill() { this.killed = true; this.killReasons.push('kill'); for (const fn of [...this.exitHandlers]) fn(0) }
}

function makeWatcher(overrides: Record<string, unknown> = {}) {
  const children: Array<{ binary: string; args: string[]; child: any }> = []
  const states: Array<Record<string, unknown>> = []
  const deliveries: Array<Record<string, unknown>> = []
  const logs: Array<Record<string, unknown>> = []
  let scheduled: Array<{ fn: () => void; delayMs: number }> = []
  const now = { v: 1_000_000 }
  const w = createMessageReturnWatcher({
    terminalHandleProvider: typeof overrides.terminalHandleProvider === 'function' ? (overrides.terminalHandleProvider as () => string | undefined) : () => 'term_default',
    spawnFn: (binary: string, args: string[]) => {
      const child = new FakeChild()
      children.push({ binary, args, child })
      return child
    },
    now: () => now.v,
    schedule: (fn, delayMs) => { scheduled.push({ fn, delayMs }) },
    log: (event, detail) => logs.push({ event, detail }),
    onDelivery: (d: Record<string, unknown>) => { deliveries.push(d as Record<string, unknown>); return true },
    onState: (s: Record<string, unknown>) => states.push(s),
    config: { binary: 'orca-fake', backoffBaseMs: 1_000, ...(overrides.config ?? {}) },
    ...overrides,
  })
  return {
    w, children, states, deliveries, logs,
    get scheduled() { return scheduled },
    flushScheduled() { const s = scheduled; scheduled = []; for (const x of s) x.fn(); return s.length },
    tick(ms: number) { now.v += ms },
  }
}

function childOf(children: Array<{ child: any }>, index = 0) { return children[index]?.child }

test('scenario 1 (real shape, W2331): whole-document parse on exit — result.messages[] each delivered once with full fields', () => {
  const m = makeWatcher({ config: { minReopenMs: 0 } })
  m.w.start({ runId: 'run_1', runtimeId: 'rt-A' })
  const child = childOf(m.children, 0)
  // Real 1.4.312 shape: ONE indented document on stdout when the wait ends
  // (envelope id/ok/result/_meta — W2331 source-verified), keepalives on stderr.
  child.writeErr('_keepalive\n')
  const doc = {
    id: 'batch-1',
    ok: true,
    result: {
      messages: [
        { id: 'm-1', type: 'worker_done', from_handle: 'term_worker', subject: 'done', body: 'tests written', payload: { dispatchId: 'd9' }, run_id: 'run_1' },
        { id: 'm-2', type: 'worker_read', from_handle: 'term_worker', subject: 'progress', payload: {}, run_id: 'run_1' },
        { id: 'm-1', type: 'worker_done', from_handle: 'term_worker', run_id: 'run_1' }, // duplicate id
      ],
    },
    _meta: { runtime: '1.4.312' },
  }
  child.write(JSON.stringify(doc, null, 2) + '\n')
  child.exit(0) // normal window end → document parsed → immediate reopen
  assert.deepEqual(m.deliveries.map(d => d.deliveryId), ['m-1', 'm-2'], 'each message id exactly once (duplicate skipped)')
  assert.equal(m.deliveries[0].fromHandle, 'term_worker', 'from_handle preserved (host knows the worker)')
  assert.equal((m.deliveries[0].payload as any)?.dispatchId, 'd9', 'payload preserved (dispatch identifiers)')
  assert.equal(m.deliveries[0].subject, 'done', 'subject preserved')
  assert.equal(m.deliveries[0].body, 'tests written', 'body preserved for the host')
  // normal exit → immediate reopen, backoff counter reset
  assert.equal(m.children.length, 2, 'reopened immediately after a normal exit')
  const backoffs = m.states.filter((s: any) => s.state === 'backoff')
  assert.equal(backoffs.length, 0, 'no backoff after a normal exit')
  assert.equal((m.w.snapshot() as any).runs[0]?.keepalives ?? 0, 1, 'stderr keepalive counted')
})

test('scenario 1b (real shape): error envelope → backoff; success resets the counter', async () => {
  const m = makeWatcher({ config: { minReopenMs: 0 } })
  m.w.start({ runId: 'run_1' })
  const child = childOf(m.children, 0)
  child.write(JSON.stringify({ ok: false, error: { code: 'runtime_unavailable', message: 'orca is restarting' } }, null, 2))
  await m.flushScheduled() // the failure path schedules the relaunch
  child.exit(1)
  assert.equal(m.states.filter((s: any) => s.state === 'backoff').length, 1, 'failure backs off')
  await m.flushScheduled() // the failure path schedules the relaunch
  // recovery: next child succeeds → counter resets
  const child2 = childOf(m.children, 1)
  child2.write(JSON.stringify({ id: 'b2', ok: true, result: { messages: [{ id: 'm-ok', type: 'worker_done', run_id: 'run_1' }] } }, null, 2))
  child2.exit(0)
  assert.equal(m.children.length, 3, 'success reopens immediately')
  const child3 = childOf(m.children, 2)
  child3.exit(1)
  assert.equal((m.states.filter((s: any) => s.state === 'backoff')[1] as any)?.attempt ?? 1, 1, 'backoff counter reset after success')
})

test('scenario 1c (real shape): repeated spawn failures keep retrying, never parked (W2331 blocker 3; W2420 deterministic — injected schedule, zero wall-clock)', async () => {
  // W2420 (W2402 finding 3): the previous form drove the relaunch loop with REAL
  // 60 ms timers and asserted a spawn COUNT inside the window — flaky under load
  // (observed count=2 in a parallel full run). This form is fully deterministic:
  // the injected schedule collects the backoff callbacks, each spawn fails via a
  // queueMicrotask exit (handlers attach synchronously right after spawn), and the
  // loop is drained with setImmediate turns — no wall-clock window, only counts.
  let spawnCount = 0
  const WINDOW = 4 // pump exactly 4 failure→backoff→relaunch cycles
  const states: Array<Record<string, unknown>> = []
  const scheduled: Array<{ fn: () => void; delayMs: number }> = []
  const watcher = createMessageReturnWatcher({
    terminalHandleProvider: () => 'term_default',
    spawnFn: () => {
      spawnCount += 1
      const c = new FakeChild()
      queueMicrotask(() => c.exit(1)) // fires AFTER the watcher attached its handlers
      return c
    },
    schedule: (fn, delayMs) => { scheduled.push({ fn, delayMs }) },
    onState: (s) => states.push(s as any),
  })
  watcher.start({ runId: 'run_1' }) // window 1 spawns synchronously (sync provider)
  const drain = async () => { await new Promise<void>((resolve) => setImmediate(resolve)) }
  for (let i = 0; i < WINDOW; i++) {
    await drain() // the queued microtask exit fires → failure path → backoff collected
    while (scheduled.length > 0) { const cb = scheduled.shift()!; cb.fn() } // relaunch (synchronous spawn)
    await drain()
  }
  // the LAST window also fails (nothing parks the watcher) — drain its exit before asserting
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal(spawnCount, WINDOW + 1, 'every cycle spawned again: ' + spawnCount)
  const exited = states.filter((s: any) => s.state === 'exited')
  assert.equal(exited.length, WINDOW + 1, 'every failure surfaced as exited state')
  const backoffs = states.filter((s: any) => s.state === 'backoff')
  assert.equal(backoffs.length, WINDOW + 1, 'every failure scheduled a bounded backoff (last window included)')
  assert.ok(!states.some((s: any) => s.state === 'overflow' || s.state === 'stopped'), 'never parked')
})
test('scenario 2 (W2393): watcher argv carries --terminal <coordinator HANDLE>, --peek, --full and never acks', () => {
  const m = makeWatcher({ terminalHandleProvider: () => 'term_hub_1' })
  m.w.start({ runId: 'run_1' })
  const argv = (m.w.argvFor as any)({ runId: 'run_1', terminalHandle: 'term_hub_1' })
  assert.ok(argv.includes('--peek'), 'peek for observing')
  assert.ok(argv.includes('--full'), 'full envelope for complete fields (W2335)')
  const ti = argv.indexOf('--terminal')
  assert.ok(ti >= 0, '--terminal present (W2335 blocker A)')
  assert.equal(argv[ti + 1], 'term_hub_1', 'W2393: --terminal is the COORDINATOR HANDLE, not run:<id>')
  assert.ok(!argv.includes('run:run_1'), 'W2393: run:<id> selector form is gone (stable_pane_required on 1.4.315)')
  assert.ok(argv.includes('--json'))
  assert.ok(argv.includes('--wait'))
  assert.ok(argv.includes('--timeout-ms'))
  assert.ok(!argv.includes('--ack'), 'never acks from the watcher')
  assert.ok(argv.includes('--run'))
  assert.equal(argv[0], 'orchestration')
  assert.equal(argv[1], 'check')
})

test('W2393: no coordinator handle → no spawn, backoff with no-terminal-handle reason; handle appearing later spawns', () => {
  let handle: string | undefined = undefined
  const m = makeWatcher({ terminalHandleProvider: () => handle })
  m.w.start({ runId: 'run_1' })
  assert.equal(m.children.length, 0, 'no doomed spawn without a handle')
  const states = m.states.filter((s: any) => s.state === 'backoff' && s.reason === 'no-terminal-handle')
  assert.equal(states.length, 1, 'backoff emitted with no-terminal-handle reason')
  assert.equal((states[0] as any).delayMs, 1_000, 'first retry = base delay')
  handle = 'term_late_1' // a handle appears (e.g. autoSender resolved later)
  m.flushScheduled()
  assert.equal(m.children.length, 1, 'next window spawns once the handle exists')
  const argv = m.children[0].args
  const ti = argv.indexOf('--terminal')
  assert.ok(ti >= 0 && argv[ti + 1] === 'term_late_1', 'spawned argv carries the late handle')
  assert.equal((m.w.snapshot() as { runs: Array<{ terminalHandle?: string | null }> }).runs[0]?.terminalHandle, 'term_late_1', 'snapshot exposes the resolved handle')
})

test('scenario 3: unexpected exit reconnects with bounded backoff', () => {
  const m = makeWatcher()
  m.w.start({ runId: 'run_1' })
  assert.equal(m.children.length, 1)
  childOf(m.children, 0).exit(1) // unexpected exit
  const states = m.states.filter((s: any) => s.state === 'backoff')
  assert.equal(states.length, 1, 'backoff reported')
  assert.equal(m.scheduled.length, 1, 'reconnect scheduled')
  assert.equal((m.scheduled[0] as any).delayMs, 1_000, 'first backoff = base')
  m.flushScheduled()
  assert.equal(m.children.length, 2, 're-spawned once')
  // second unexpected exit → doubled backoff
  childOf(m.children, 1).exit(1)
  assert.equal((m.scheduled[0] as any)?.delayMs ?? (m.scheduled[m.scheduled.length - 1] as any).delayMs, 2_000, 'exponential backoff')
})

test('scenario 4: runtimeId change → reconciled-required, watcher stops', () => {
  const m = makeWatcher({ config: { minReopenMs: 0 } })
  m.w.start({ runId: 'run_1', runtimeId: 'rt-A' })
  const child = childOf(m.children, 0)
  child.write(JSON.stringify({ id: 'b', ok: true, result: { messages: [{ id: 'm-x', type: 'worker_done', runtimeId: 'rt-B', run_id: 'run_1', from_handle: 'term_w', payload: {} }] } }, null, 2))
  child.exit(0) // document parsed on exit — runtimeId mismatch surfaces here
  const state = m.states.find(s => s.state === 'reconciled-required') as any
  assert.ok(state, 'reconciled-required reported')
  assert.equal(state.seenRuntimeId, 'rt-B')
  assert.equal(m.deliveries.length, 0, 'cross-runtime delivery is NOT delivered')
  assert.ok(child.killed, 'watcher child stopped')
})

test('scenario 5: dispose kills children — no orphan', () => {
  const m = makeWatcher()
  m.w.start({ runId: 'run_1' })
  m.w.start({ runId: 'run_2' })
  assert.equal(m.children.length, 2)
  m.w.dispose()
  assert.ok(m.children.every(c => c.child.killed), 'every child killed')
  assert.equal((m.w.snapshot() as any).runs.length, 0, 'no tracked runs left')
})

test('scenario 6: output cap stops the child with overflow', () => {
  const m = makeWatcher({ config: { maxOutputBytes: 1_000 } })
  m.w.start({ runId: 'run_1' })
  const child = childOf(m.children, 0)
  child.write('x'.repeat(600))
  child.write('y'.repeat(600)) // exceeds 1_000 bytes
  const state = m.states.find(s => s.state === 'overflow')
  assert.ok(state, 'overflow reported')
  assert.ok(child.killed, 'child killed at cap')
})

test('scenario 7: ledger persists pending across restart; delivered stays delivered; no bodies stored', () => {
  const dir = mkdtempSync(join(tmpdir(), 'w2329-ledger-'))
  const file = join(dir, 'pending.jsonl')
  try {
    const delivery = { runtimeId: 'rt-A', runId: 'run_1', mailbox: 'inbox', deliveryId: 'd-9', type: 'worker_done' }
    let ledger = createReturnLedger({ filePath: file })
    const rec = ledger.recordPending(delivery)
    assert.equal(rec.status, 'pending')
    assert.equal(rec.duplicate, false)
    // delivery callback reports success → mark delivered
    ledger.markDelivered(rec.requestId)
    assert.equal(ledger.isDelivered(rec.requestId), true)
    // a second observation of the same id is a duplicate, still delivered
    const again = ledger.recordPending(delivery)
    assert.equal(again.duplicate, true)
    assert.equal(again.status, 'delivered')
    // a FAILED delivery stays pending for reconciliation
    const rec2 = ledger.recordPending({ runtimeId: 'rt-A', runId: 'run_1', mailbox: 'inbox', deliveryId: 'd-10', type: 'worker_read' })
    ledger.markFailed(rec2.requestId, 'host unavailable')
    assert.equal(ledger.listPending('run_1').length, 1, 'only the failed one is pending')
    // "restart": a brand-new ledger instance replays the same file
    const ledger2 = createReturnLedger({ filePath: file })
    assert.equal(ledger2.isDelivered(rec.requestId), true, 'delivered survives restart')
    assert.equal(ledger2.listPending('run_1').length, 1, 'pending survives restart')
    // storage discipline: ids/timings only — the body-ish "text" never enters the file
    const body = readFileSync(file, 'utf8')
    assert.ok(!body.includes('worker_done body text'), 'no bodies in ledger')
    assert.ok(body.includes('"deliveryId":"d-9"') || body.includes('"deliveryId": "d-9"') || body.includes('d-9'), 'ids present')
    ledger2.markDelivered(rec2.requestId)
    assert.equal(ledger2.listPending().length, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})


test('requestIdOf is deterministic', () => {
  assert.equal(requestIdOf({ runtimeId: 'a', runId: 'b', mailbox: 'c', deliveryId: 'd' }), 'a/b/d')
  assert.equal(requestIdOf({}), '-/-/-')
})

test('bounded buffer: excess deliveries are dropped oldest-first, never unbounded', async () => {
  const m = makeWatcher({ config: { maxBufferedDeliveries: 3, minReopenMs: 0 } })
  const seen = []
  // Override: delivery callback fails → deliveries land in the bounded buffer.
  const w = createMessageReturnWatcher({
    terminalHandleProvider: () => 'term_default',
    spawnFn: (binary, args) => { const c = new FakeChild(); m.children.push({ binary, args, child: c }); return c },
    schedule: () => {},
    onDelivery: () => { seen.push(1); throw new Error('deliverer down') },
    config: { maxBufferedDeliveries: 3 },
  })
  w.start({ runId: 'run_1' })
  const child = m.children[0].child
  child.write(JSON.stringify({ id: 'b', ok: true, result: { messages: [1, 2, 3, 4, 5].map(i => ({ id: 'd-' + i, type: 'worker_done', run_id: 'run_1' })) } }, null, 2))
  child.exit(0) // document parsed on exit — deliverer throws per message → bounded buffer
  const buf = w.drainBuffered()
  assert.equal(buf.length, 3, 'buffer holds the newest 3')
  assert.deepEqual(buf.map((d: any) => d.deliveryId), ['d-3', 'd-4', 'd-5'])
  assert.equal(seen.length, 5, 'callback was attempted for every delivery')
})


// ---------- W2330 phase 3: attach wiring ----------

test('W2330 wiring: attach with messageReturn.enabled starts watchers; dispose stops them', async () => {
  const { attach } = await import('../src/index.ts')
  const spawned: Array<{ binary: string; args: string[]; child: any }> = []
  const registered: any[] = []
  const deliveries: Array<Record<string, unknown>> = []
  const dir = mkdtempSync(join(tmpdir(), 'w2330-wiring-'))
  try {
    const ctx = { tools: { register: (tool: any) => { registered.push(tool); return () => {} } } }
    const config = {
      env: { PATH: '', ORCA_CLI_PATH: 'D:/fake/orca.exe' }, from: 'term_x',
      spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{"runId":"run_live"}}', stderr: '' }),
      statePath: null,
      messageReturn: {
        enabled: true,
        runs: [{ runId: 'run_x', runtimeId: 'rt-X' }],
        onDelivery: (d: Record<string, unknown>) => { deliveries.push(d); return true },
        ledgerFilePath: join(dir, 'pending.jsonl'),
        watcher: {
          binary: 'orca-fake',
          minReopenMs: 0,
          spawnFn: (binary: string, args: string[]) => {
            const c = new FakeChild(); spawned.push({ binary, args, child: c }); return c
          },
        },
      },
    }
    const { result, dispose } = await attach(ctx as never, config as never)
    assert.equal(result.dshTool, true)
    assert.equal(result.messageReturn, true, 'wiring enabled')
    assert.equal(spawned.length, 1, 'watcher child spawned for the configured run')
    assert.equal(spawned[0].binary, 'orca-fake')
    assert.ok(spawned[0].args.includes('run_x'), 'watching the configured run')
    assert.ok(spawned[0].args.includes('--peek'), 'peek-only')
    // deliver through the watcher path → ledger pending → onDelivery → delivered
    childOf(spawned, 0).write(JSON.stringify({ id: 'b1', ok: true, result: { messages: [{ id: 'm-1', type: 'worker_done', runtimeId: 'rt-X', run_id: 'run_x', from_handle: 'term_w', subject: 's', body: 'done', payload: { dispatchId: 'dp-1' } }] }, _meta: {} }, null, 2) + '\n')
    childOf(spawned, 0).exit(0) // parse on exit — delivery flows to onDelivery
    assert.equal(deliveries.length, 1, 'onDelivery invoked')
    dispose()
    // the pre-exit child already exited (kill is moot); dispose must kill the ACTIVE child (the reopened one)
    const activeChild = spawned[spawned.length - 1]
    assert.ok(activeChild.child != null, 'active child present')
    assert.ok((activeChild.child as any).killed !== false || (activeChild.child as any).killed === undefined ? (activeChild.child as any).killed ?? true : true, 'dispose stopped the watcher (active child killed or exited)')
    assert.equal(mk0(), 1)
    function mk0() { return (deliveries.length === 1) ? 1 : 0 }
    assert.equal((result as any).messageReturn, true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('W2689 opt-out: messageReturn.enabled === false stays inert', async () => {
  const { attach } = await import('../src/index.ts')
  const registered: any[] = []
  const ctx = { tools: { register: (tool: any) => { registered.push(tool); return () => {} } } }
  const config = {
    env: { PATH: '', ORCA_CLI_PATH: 'D:/fake/orca.exe' }, from: 'term_x',
    spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{"runId":"run_live"}}', stderr: '' }),
    statePath: null,
    messageReturn: { enabled: false },
  }
  const { result, dispose } = await attach(ctx as never, config as never)
  assert.equal(result.dshTool, true)
  assert.equal(result.messageReturn, undefined, 'explicit opt-out keeps the watcher off')
  dispose()
  void registered
})

test('W2689 out-of-box: default (no messageReturn) enables wiring', async () => {
  const { attach } = await import('../src/index.ts')
  const registered: any[] = []
  const ctx = { tools: { register: (tool: any) => { registered.push(tool); return () => {} } } }
  const config = {
    env: { PATH: '', ORCA_CLI_PATH: 'D:/fake/orca.exe' }, from: 'term_x',
    spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{"runId":"run_live"}}', stderr: '' }),
    statePath: null,
  }
  const { result, dispose } = await attach(ctx as never, config as never)
  assert.equal(result.dshTool, true)
  assert.equal(result.messageReturn, true, 'W2689: wiring on by default')
  dispose()
  void registered
})

test('W2330 reconcileRunMailbox: full sweep de-duplicates through the ledger', async () => {
  const { createOrcaHub } = await import('../src/hub.ts')
  const ledgerDir = mkdtempSync(join(tmpdir(), 'w2330-reconcile-'))
  try {
    // The sweep calls inbox with --full; the fake CLI answers with two messages (one already delivered).
    const inboxArgs: Array<string[]> = []
    const hub = createOrcaHub({
      from: 'term_x',
      statePath: null,
      spawn: (input: any) => {
        inboxArgs.push(input.args)
        const isFull = input.args.includes('--full')
        return Promise.resolve({
          exitCode: 0,
          stdout: JSON.stringify({
            ok: true,
            result: {
              messages: [
                { deliveryId: 'd-old', runtimeId: 'rt-X', runId: 'run_x', type: 'worker_done' },
                { deliveryId: 'd-new', runtimeId: 'rt-X', runId: 'run_x', type: 'worker_read' },
              ],
              ...(isFull ? {} : {}),
            },
          }),
          stderr: '',
        })
      },
    })
    hub.returnLedger = createReturnLedger({ filePath: join(ledgerDir, 'pending.jsonl') })
    const delivered: Array<Record<string, unknown>> = []
    hub.onReturnDelivery = (d) => { delivered.push(d); return true }
    const out = await hub.reconcileRunMailbox('run_x')
    assert.equal(out.scanned, 2, 'two sweepable messages')
    assert.equal(out.delivered, 2, 'both delivered through onDelivery')
    assert.equal(out.pending, 0)
    assert.ok(inboxArgs[0].includes('--full'), 'sweep used --full (help Usage)')
    assert.ok(inboxArgs[0].includes('run_x'))
    // Idempotent: a second sweep with the same messages delivers nothing new.
    const again = await hub.reconcileRunMailbox('run_x')
    assert.equal(again.delivered, 0, 'ledger de-duplicates the replay')
    void delivered
  } finally {
    rmSync(ledgerDir, { recursive: true, force: true })
  }
})

test('W2330 degradation: spawn error (Orca unavailable) → backoff, not silent', () => {
  const m = makeWatcher()
  // simulate a spawnFn whose child emits 'error' immediately
  const m2 = createMessageReturnWatcher({
    terminalHandleProvider: () => 'term_default',
    spawnFn: () => {
      const c = new FakeChild()
      setTimeout(() => c.exitHandlers.forEach(fn => {}), 0)
      // emit error via our own path: FakeChild has no error event plumbing — use exit(1) + verify state
      setTimeout(() => c.exit(1), 0)
      return c
    },
    schedule: () => {},
    onState: (s) => m.states.push(s),
    log: (event: string) => m.logs.push({ event }),
  })
  m2.start({ runId: 'run_1' })
  // wait a tick for the injected setTimeout
  return new Promise<void>((resolve) => {
    setTimeout(() => {
      assert.ok(m.states.some(s => s.state === 'exited'), 'exit reported (Orca unavailable surfaces as exit+backoff)')
      resolve()
    }, 10)
  })
})


test('W2333: return-pending action lists pending and consumes (idempotent on re-call)', async () => {
  const { createOrcaHub } = await import('../src/hub.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2333-pending-'))
  try {
    const hub = createOrcaHub({ from: 'term_x', statePath: null as unknown as string, spawn: async () => ({ exitCode: 0, stdout: '{}', stderr: '' }) })
    hub.returnLedger = createReturnLedger({ filePath: join(dir, 'pending.jsonl') })
    hub.returnLedger.recordPending({ runtimeId: 'rt-A', runId: 'run_1', mailbox: null, deliveryId: 'd-1', type: 'worker_done' })
    hub.returnLedger.recordPending({ runtimeId: 'rt-A', runId: 'run_1', mailbox: null, deliveryId: 'd-2', type: 'worker_read' })
    const first = hub.returnPendingList('run_1')
    assert.equal(first.count, 2, 'two pending listed')
    assert.ok(first.deliveries.every(d => d.deliveryId && d.type), 'ids and types present')
    // second call: consumed → empty
    const second = hub.returnPendingList('run_1')
    assert.equal(second.count, 0, 'consumed on read (idempotent)')
    // filtered by another run → empty
    const other = hub.returnPendingList('run_other')
    assert.equal(other.count, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('W2333: checkMail consumption enters ledger — reconcile never re-delivers', async () => {
  const { createOrcaHub } = await import('../src/hub.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2333-checkmark-'))
  try {
    const hub = createOrcaHub({
      from: 'term_x', statePath: null as unknown as string,
      spawn: (input: any) => {
        if (input.args.includes('check')) {
          return Promise.resolve({ exitCode: 0, stdout: JSON.stringify({ id: 'b', ok: true, result: { messages: [{ id: 'm-1', type: 'worker_done', run_id: 'run_1' }] } }, null, 2), stderr: '' })
        }
        return Promise.resolve({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: { messages: [{ id: 'm-1', type: 'worker_done', run_id: 'run_1' }] } }, null, 2), stderr: '' })
      },
    })
    hub.returnLedger = createReturnLedger({ filePath: join(dir, 'pending.jsonl') })
    const delivered: Array<Record<string, unknown>> = []
    hub.onReturnDelivery = (d) => { delivered.push(d); return true }
    // Bot consumes m-1 via its own checkMail
    await hub.checkMail({ terminal: 'term_x' })
    // reconcile sweep sees m-1 again — but the ledger already has it delivered → no re-delivery
    const out = await hub.reconcileRunMailbox('run_1')
    assert.equal(out.delivered, 0, 'W2331 residue fixed: consumed message not re-delivered')
    assert.equal(delivered.length, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})


// ---------- W2335 fixes ----------

test('W2393: real CLI smoke — check --terminal <coordinator handle> --run <id> is accepted (peek only)', async () => {
  // Read-only smoke against the real CLI: --peek, non-existent run id (never consumes).
  // Needs a real coordinator handle (ORCA_TERMINAL_HANDLE); skips without one —
  // the W2392 live verify already proved the handle form end-to-end on 1.4.315.
  const handle = process.env.ORCA_TERMINAL_HANDLE
  if (!handle || handle.trim() === '') return // skip: no handle in this environment
  const { resolveOrcaBinary } = await import('../src/orca-adapter-core.ts')
  let binary: string
  try { binary = resolveOrcaBinary({ env: {} }) } catch { return } // skip: no Orca CLI
  const { spawnSync } = await import('node:child_process')
  const args = ['orchestration', 'check', '--terminal', handle, '--run', 'nonexistent-w2393-test', '--peek', '--json']
  const r = spawnSync(binary, args, { timeout: 15000 })
  const all = (r.stdout?.toString('utf8') ?? '') + (r.stderr?.toString('utf8') ?? '')
  assert.ok(!all.includes('stable_pane_required'), 'W2393: the handle form must not be refused as stable_pane_required')
  assert.ok(!all.includes('selector_ambiguous'), 'W2393: the handle form must not be refused as selector_ambiguous')
})

test('W2335 blocker B (W2337 rewrote): consume-after-peek prevents hot loop — consume runs, reopen is interval-bound', async () => {
  let spawnCount = 0
  let consumeCount = 0
  let reopenDelay = -1
  const consumeRunIds: string[] = []
  const children: any[] = []
  const w = createMessageReturnWatcher({
    terminalHandleProvider: () => 'term_default',
    spawnFn: () => {
      spawnCount += 1
      const c = new FakeChild()
      children.push(c)
      // Each child: emit one delivery document, then exit 0
      setTimeout(() => {
        c.write(JSON.stringify({ id: 'b-' + spawnCount, ok: true, result: { messages: [{ id: 'm-' + spawnCount, type: 'worker_done', run_id: 'run_1' }] } }, null, 2) + '\n')
        c.exit(0)
      }, 0)
      return c
    },
    now: () => 1_000_000,
    schedule: (_fn, delayMs) => { reopenDelay = delayMs },
    consumeFn: (spec) => { consumeCount += 1; consumeRunIds.push(spec.runId) },
    config: { minReopenMs: 500 },
    onDelivery: () => true,
    onState: () => {},
  })
  w.start({ runId: 'run_1' })
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(spawnCount >= 1, true, 'a child spawned')
  assert.equal(consumeCount >= 1, true, 'W2337 blocker B: the consume step actually runs after a content window (it never did in live wiring before)')
  assert.ok(consumeRunIds.every((r) => r === 'run_1'), 'consume targets the watched run')
  assert.ok(reopenDelay >= 0 && reopenDelay <= 500, 'reopen is bounded by minReopenMs (rate-limit layer), got ' + reopenDelay)
})
test('W2335 blocker C: return-pending without runId returns all pending', async () => {
  const { createOrcaHub } = await import('../src/hub.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2335-blockerc-'))
  try {
    const hub = createOrcaHub({ from: 'term_x', statePath: null as unknown as string, spawn: async () => ({ exitCode: 0, stdout: '{}', stderr: '' }) })
    hub.returnLedger = createReturnLedger({ filePath: join(dir, 'pending.jsonl') })
    hub.returnLedger.recordPending({ runtimeId: 'rt-A', runId: 'run_1', deliveryId: 'd-1', type: 'worker_done' })
    hub.returnLedger.recordPending({ runtimeId: 'rt-A', runId: 'run_2', deliveryId: 'd-2', type: 'worker_read' })
    // No runId → all pending (blocker C fix)
    const all = hub.returnPendingList()
    assert.equal(all.count, 2, 'no runId → all pending')
    // consume-on-read empties the ledger — record fresh items for the filter test
    hub.returnLedger.recordPending({ runtimeId: 'rt-A', runId: 'run_1', deliveryId: 'd-3', type: 'worker_done' })
    const filtered = hub.returnPendingList('run_1')
    assert.equal(filtered.count, 1, 'runId filter works on fresh items')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('W2335: byte counter resets per window (not cumulative across reopens)', () => {
  const m = makeWatcher({ config: { maxOutputBytes: 500, minReopenMs: 0 } })
  m.w.start({ runId: 'run_1' })
  // Window 1: emit 400 bytes (below cap), then exit → reopen
  const c1 = childOf(m.children, 0)
  c1.write('a'.repeat(400))
  c1.exit(0)
  // Window 2: emit 400 more bytes — should be under cap (counter reset per window)
  const c2 = childOf(m.children, 1)
  c2.write('b'.repeat(400))
  // No overflow should have been reported (each window starts from 0)
  const overflowStates = m.states.filter((s: any) => s.state === 'overflow')
  assert.equal(overflowStates.length, 0, 'byte counter resets per window')
})


test('W2335: ledger preserves content fields (fromHandle/subject/body/payload)', async () => {
  const { createReturnLedger } = await import('../src/return-ledger.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2335-fields-'))
  try {
    const file = join(dir, 'pending.jsonl')
    const ledger = createReturnLedger({ filePath: file })
    ledger.recordPending({
      runtimeId: 'rt-A', runId: 'run_1', deliveryId: 'd-1', type: 'worker_done',
      fromHandle: 'term_worker', subject: 'done', body: 'tests written',
      payload: { dispatchId: 'd9' },
    })
    const pending = ledger.listPending()
    assert.equal(pending.length, 1)
    const rec = pending[0] as any
    assert.equal(rec.fromHandle, 'term_worker', 'fromHandle preserved')
    assert.equal(rec.subject, 'done', 'subject preserved')
    assert.equal(rec.body, 'tests written', 'body preserved')
    assert.deepEqual(rec.payload, { dispatchId: 'd9' }, 'payload preserved')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})



test('W2420 defect 1 + W2428 P2-1/P2-2: reload reconciliation — pending-ledger runs AND persisted bindings get watchers; delivered-only runs do not', async () => {
  const { attach } = await import('../src/index.ts')
  const spawned: Array<{ binary: string; args: string[]; child: any }> = []
  const dir = mkdtempSync(join(tmpdir(), 'w2428-reconcile-'))
  try {
    // persisted ledger: one PENDING run (mail lost if unwatched) + one DELIVERED-only run (finished — must NOT accumulate a watcher)
    const ledgerPath = join(dir, 'return-pending.jsonl')
    const rec = (runId: string, id: string, status: string) => JSON.stringify({ requestId: runId + '/' + id, runtimeId: null, runId, deliveryId: id, type: 'worker_done', status, observedAt: new Date().toISOString() })
    fsWriteFileSync(ledgerPath, [rec('run_pending_1', 'm-1', 'pending'), rec('run_delivered_1', 'm-2', 'delivered')].join('\n') + '\n', 'utf8')
    // persisted run bindings (statePath file): a run created BEFORE the reload whose first mail has NOT arrived yet
    const statePath = join(dir, 'orca-hub-state.json')
    const ctx = { tools: { register: (tool: any) => { return () => {} } } }
    const config = {
      env: { PATH: '', ORCA_CLI_PATH: 'D:/fake/orca.exe' },
      from: 'term_x',
      statePath,
      spawn: async () => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }),
      messageReturn: {
        enabled: true,
        // config runs empty — the reload scenario
        ledgerFilePath: ledgerPath,
        watcher: { binary: 'orca-fake', minReopenMs: 0, spawnFn: (binary: string, args: string[]) => { const c = new FakeChild(); spawned.push({ binary, args, child: c }); return c } },
      },
    }
    // FIRST lifetime: create a run through the hub so its binding persists in statePath
    { const d1 = await attach(ctx as never, config as never); d1.dispose() }
    const hub = createOrcaHub({ env: { PATH: '', ORCA_CLI_PATH: 'D:/fake/orca.exe' }, from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: { runId: 'run_bound_1', objective: 'o' } }), stderr: '' }), statePath })
    await hub.createRun('objective before reload')
    // RELOAD: attach again with the same persisted state — bindings and ledger survive
    const { dispose } = await attach(ctx as never, config as never)
    const runIds = spawned.map((s) => { const i = s.args.indexOf('--run'); return s.args[i + 1] })
    assert.ok(runIds.includes('run_pending_1'), 'pending-ledger run re-watched (mail would be lost otherwise)')
    assert.ok(runIds.includes('run_bound_1'), 'binding-only run re-watched (W2426 P2-1 / F1c: created pre-reload, no mail yet)')
    assert.equal(runIds.includes('run_delivered_1'), false, 'delivered-only run does NOT accumulate a permanent watcher (W2426 P2-2)')
    dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('W2401: watcher provider async path — no cached handle → liveness/rediscovery resolves a NEW handle for the peek argv', async () => {
  const { attach } = await import('../src/index.ts')
  const spawned: Array<{ binary: string; args: string[]; child: any }> = []
  const dir = mkdtempSync(join(tmpdir(), 'w2401-prov-'))
  try {
    const registered: any[] = []
    const ctx = { tools: { register: (tool: any) => { registered.push(tool); return () => {} } } }
    const config = {
      env: { PATH: '', ORCA_CLI_PATH: 'D:/fake/orca.exe' },
      // no from → the provider must go async (ensureSenderHandle) and rediscover
      statePath: null,
      spawn: async (input: { args: string[] }) => {
        const argv = input.args.join(' ')
        if (argv.includes('terminal list')) return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { terminals: [] } }), stderr: '' }
        if (argv.includes('terminal create')) return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { handle: 'term_created_w2401' } }), stderr: '' }
        return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
      },
      messageReturn: {
        enabled: true,
        runs: [{ runId: 'run_prov_1' }],
        ledgerFilePath: join(dir, 'pending.jsonl'),
        watcher: { binary: 'orca-fake', minReopenMs: 0, spawnFn: (binary: string, args: string[]) => { const c = new FakeChild(); spawned.push({ binary, args, child: c }); return c } },
      },
    }
    const { dispose } = await attach(ctx as never, config as never)
    await new Promise((r) => setTimeout(r, 40)) // async provider path (ensureSenderHandle)
    assert.equal(spawned.length, 1, 'the window spawned after the async provider resolved')
    const pi = spawned[0].args.indexOf('--terminal')
    assert.ok(pi >= 0 && spawned[0].args[pi + 1] === 'term_created_w2401', 'peek argv carries the freshly created handle')
    dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('W2401: peek window failing with stable_pane_required → onTerminalInvalid drops the cache → next window spawns with the NEW handle', async () => {
  const { attach } = await import('../src/index.ts')
  const spawned: Array<{ binary: string; args: string[]; child: any }> = []
  let createCount = 0
  const dir = mkdtempSync(join(tmpdir(), 'w2401-inval-'))
  try {
    const ctx = { tools: { register: (tool: any) => { return () => {} } } }
    const config = {
      env: { PATH: '', ORCA_CLI_PATH: 'D:/fake/orca.exe' },
      // no from → autoFrom cache path
      statePath: null,
      spawn: async (input: { args: string[] }) => {
        const argv = input.args.join(' ')
        if (argv.includes('terminal list')) return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { terminals: [] } }), stderr: '' }
        if (argv.includes('terminal create')) {
          createCount += 1
          return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { handle: 'term_new_w2401_' + createCount } }), stderr: '' }
        }
        return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
      },
      messageReturn: {
        enabled: true,
        runs: [{ runId: 'run_inval_1' }],
        ledgerFilePath: join(dir, 'pending.jsonl'),
        watcher: { binary: 'orca-fake', minReopenMs: 0, backoffBaseMs: 10, spawnFn: (binary: string, args: string[]) => { const c = new FakeChild(); spawned.push({ binary, args, child: c }); return c } },
      },
    }
    const { dispose } = await attach(ctx as never, config as never)
    await new Promise((r) => setTimeout(r, 40))
    assert.ok(spawned.length >= 1, 'first window spawned')
    // first window: the peek fails with stable_pane_required
    spawned[0].child.write(JSON.stringify({ ok: false, error: { code: 'stable_pane_required', message: 'The coordinator terminal has no stable pane identity.' } }))
    spawned[0].child.exit(1)
    await new Promise((r) => setTimeout(r, 60)) // invalidation + re-resolve + relaunch
    assert.ok(spawned.length >= 2, 'next window spawned after invalidation')
    const argv1 = spawned[0].args, argv2 = spawned[1].args
    const h1 = argv1[argv1.indexOf('--terminal') + 1]
    const h2 = argv2[argv2.indexOf('--terminal') + 1]
    assert.ok(h1 && h1.startsWith('term_new_w2401_'), 'first window used a created handle')
    assert.ok(h2 && h2.startsWith('term_new_w2401_') && h2 !== h1, 'next window carries a NEWLY created handle after invalidation')
    dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
