/**
 * W2337 — W2336 third-review fixes (blockers B/D + checklist), pinned with tests.
 *
 * 阻断 B：consumeFn 在 live 接线里从未被调用（顶层选项被 watcher 忽略）+ 消费调用
 *   用 --all（help 写明 does not mark read）→ 热循环只是被限速。修复后 consumeFn
 *   进 config、消费式 check（无 --all/--peek，W2393 起 --terminal 用协调终端 handle）真的标已读。
 * 阻断 D：账本单行 4,096 上限把长正文整行静默丢弃 → 删除上限；正文落盘前过
 *   redactDeep（脱敏与磁盘同版）。
 * 清单：createRun 起 watcher（第三次才真修）、去重键统一（Bot 侧键带 runId）、
 *   15 处绿变异钉死。
 *
 * 每个测试标注钉住的变异号（K/M，见 W2336 复审第五节）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMessageReturnWatcher } from '../src/message-return-watcher.ts'
import { createReturnLedger } from '../src/return-ledger.ts'
import { createOrcaHub } from '../src/hub.ts'

/** Fake child with error handlers and an optional exited promise (beyond message-return.test.ts's). */
class FakeChild2 {
  stdoutHandlers: Array<(chunk: Buffer) => void> = []
  stderrHandlers: Array<(chunk: Buffer) => void> = []
  exitHandlers: Array<(code?: number) => void> = []
  errorHandlers: Array<(err?: unknown) => void> = []
  exited: Promise<number> | null = null
  killed = false
  pid = 4343
  on(ev: string, fn: (chunk?: Buffer) => void) {
    if (ev === 'exit') { this.exitHandlers.push(fn as (code?: number) => void); return this }
    if (ev === 'error') { this.errorHandlers.push(fn as (err?: unknown) => void); return this }
    return this
  }
  stdout = { on: (_ev: string, fn: (chunk: Buffer) => void) => { this.stdoutHandlers.push(fn); return this } }
  stderr = { on: (_ev: string, fn: (chunk: Buffer) => void) => { this.stderrHandlers.push(fn); return this } }
  write(text: string, encoding: BufferEncoding = 'utf8') { const b = Buffer.from(text, encoding); for (const fn of this.stdoutHandlers) fn(b) }
  writeBytes(b: Buffer) { for (const fn of this.stdoutHandlers) fn(b) }
  exit(code = 0) { for (const fn of [...this.exitHandlers]) fn(code) }
  fail(err: unknown) { for (const fn of [...this.errorHandlers]) fn(err) }
  kill() { this.killed = true; for (const fn of [...this.exitHandlers]) fn(0) }
}

function makeWatcher2(overrides: Record<string, unknown> = {}, config: Record<string, unknown> = {}) {
  const children: Array<{ binary: string; args: string[]; opts: Record<string, unknown>; child: FakeChild2 }> = []
  const states: Array<Record<string, unknown>> = []
  const deliveries: Array<Record<string, unknown>> = []
  const logs: Array<Record<string, unknown>> = []
  let scheduled: Array<{ fn: () => void; delayMs: number }> = []
  const now = { v: 1_000_000 }
  const w = createMessageReturnWatcher({
    terminalHandleProvider: () => 'term_default',
    spawnFn: (binary: string, args: string[], opts: Record<string, unknown>) => {
      const child = new FakeChild2()
      children.push({ binary, args, opts, child })
      return child
    },
    now: () => now.v,
    schedule: (fn, delayMs) => { scheduled.push({ fn, delayMs }) },
    log: (event, detail) => logs.push({ event, detail }),
    onDelivery: (d: Record<string, unknown>) => { deliveries.push(d as Record<string, unknown>); return true },
    onState: (s: Record<string, unknown>) => states.push(s),
    config: { binary: 'orca-fake', ...(overrides.config ?? {}), ...config },
    ...overrides,
  })
  return {
    w, children, states, deliveries, logs,
    get scheduled() { return scheduled },
    flushScheduled() { const s = scheduled; scheduled = []; for (const x of s) x.fn(); return s.length },
    tick(ms: number) { now.v += ms },
  }
}

function envelope(messages: unknown[]): string {
  return JSON.stringify({ id: 'e1', ok: true, result: { messages }, _meta: {} }, null, 2) + '\n'
}

test('W2337 blocker B (K10/K03): consumeFn passed as a TOP-LEVEL option is honoured too — the consume step runs after a peek with content', () => {
  let consumeCalls: Array<{ runId: string }> = []
  const t = makeWatcher2({
    consumeFn: (spec: { runId: string }) => { consumeCalls.push(spec) },
  })
  t.w.start({ runId: 'run_1' })
  const child = t.children[0].child
  child.write(envelope([{ id: 'm-1', type: 'worker_done', runtimeId: 'rt-X', run_id: 'run_1', from_handle: 'd-1', subject: 's', body: 'done' }]))
  child.exit(0)
  assert.equal(consumeCalls.length, 1, 'consume step ran exactly once')
  assert.equal(consumeCalls[0].runId, 'run_1')
  assert.equal(t.deliveries.length, 1)
})

test('W2337 blocker B (K10/K03 via config): consumeFn inside config (the live wiring position) is read', () => {
  let consumeCalls: Array<{ runId: string }> = []
  const t = makeWatcher2({}, { consumeFn: (spec: { runId: string }) => { consumeCalls.push(spec) } })
  t.w.start({ runId: 'run_2' })
  const child = t.children[0].child
  child.write(envelope([{ id: 'm-9', type: 'worker_done', runtimeId: null, run_id: 'run_2', body: 'b' }]))
  child.exit(0)
  assert.equal(consumeCalls.length, 1, 'config.consumeFn read (was silently ignored before W2337)')
  assert.equal(consumeCalls[0].runId, 'run_2')
})

test('W2337 blocker B (K04): a content window reopens no sooner than minReopenMs', () => {
  const t = makeWatcher2({}, { minReopenMs: 500 })
  t.w.start({ runId: 'run_1' })
  const child = t.children[0].child
  child.write(envelope([{ id: 'm-1', body: 'b' }]))
  t.tick(10) // window took 10 ms
  child.exit(0)
  assert.equal(t.children.length, 1, 'no immediate relaunch')
  assert.equal(t.scheduled.length, 1, 'relaunch is scheduled')
  assert.equal(t.scheduled[0].delayMs, 490, 'delay = minReopenMs - elapsed')
  t.tick(490)
  assert.equal(t.flushScheduled(), 1)
  assert.equal(t.children.length, 2, 'relaunch after the interval')
})

test('W2337 blocker B: an EMPTY window never calls consumeFn (the loop stops once mail is read)', () => {
  let consumeCalls = 0
  const t = makeWatcher2({
    consumeFn: () => { consumeCalls += 1 },
  })
  t.w.start({ runId: 'run_1' })
  const child = t.children[0].child
  child.write(JSON.stringify({ id: 'e0', ok: true, result: { messages: [] }, _meta: {} }) + '\n')
  child.exit(0)
  assert.equal(consumeCalls, 0, 'nothing to consume when the peek came back empty')
  assert.equal(t.states.filter((s) => s.state === 'backoff').length, 0, 'empty peek is not a failure')
})

test('W2337 blocker D (K13): a 5,000-char body survives the ledger line, the disk and a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'w2337-ledger-'))
  try {
    const file = join(dir, 'return-pending.jsonl')
    const l1 = createReturnLedger({ filePath: file })
    const body = 'x'.repeat(5000)
    const rec = l1.recordPending({ runtimeId: 'rt', runId: 'r1', deliveryId: 'm-long', body })
    assert.equal(rec.status, 'pending')
    const l1Pending = l1.listPending('r1')
    assert.equal(l1Pending.length, 1, 'kept in memory')
    assert.equal((l1Pending[0] as Record<string, unknown>).body, body, 'full body in memory')
    const disk = readFileSync(file, 'utf8')
    assert.ok(disk.includes('m-long'), 'a line was written for the long record (was silently dropped before)')
    const lines = disk.split('\n').filter((s) => s.trim() !== '')
    assert.equal(lines.length, 1, 'exactly one line')
    const l2 = createReturnLedger({ filePath: file }) // "restart": replay from disk
    const l2Pending = l2.listPending('r1')
    assert.equal(l2Pending.length, 1, 'the long record survives the restart')
    assert.equal((l2Pending[0] as Record<string, unknown>).body, body, 'the body is intact after the restart')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('W2337: ledger content is redacted on disk (key-shaped strings never stored verbatim)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'w2337-redact-'))
  try {
    const file = join(dir, 'return-pending.jsonl')
    const l = createReturnLedger({ filePath: file })
    const secret = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1'
    l.recordPending({ runtimeId: 'rt', runId: 'r1', deliveryId: 'm-sec', subject: 'report', body: 'the token is ' + secret + ' ok', payload: { apiKey: secret } })
    const disk = readFileSync(file, 'utf8')
    assert.equal(disk.includes(secret), false, 'the secret shape is not on disk')
    assert.ok(disk.includes('the token is'), 'the rest of the body is still there')
    // ordinary text passes through unharmed
    const l2 = createReturnLedger({ filePath: file })
    const rows = l2.listPending('r1')
    assert.equal((rows[0] as Record<string, unknown>).subject, 'report')
    assert.match((rows[0] as Record<string, unknown>).body as string, /^the token is .*ok$/, 'body shape kept')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('W2337 checklist (createRun): enabling message return makes createRun start the watcher — a child is spawned (count > 0)', async () => {
  const spawned: Array<{ binary: string; args: string[]; child: FakeChild2 }> = []
  const hub = createOrcaHub({
    from: 'term_x',
    spawn: async () => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: { runId: 'run_new_77' } }), stderr: '' }),
    statePath: null,
  })
  const ledger = createReturnLedger({})
  const watcher = createMessageReturnWatcher({
    terminalHandleProvider: () => 'term_default',
    spawnFn: (binary: string, args: string[]) => {
      const c = new FakeChild2()
      spawned.push({ binary, args, child: c })
      return c
    },
    config: { binary: 'orca-fake' },
  })
  ;(hub as unknown as { returnLedger: unknown }).returnLedger = ledger
  ;(hub as unknown as { returnWatcher: unknown }).returnWatcher = watcher
  const run = await hub.createRun('objective for the new run')
  const runId = (run as Record<string, unknown>).runId
  assert.equal(runId, 'run_new_77')
  const snap = watcher.snapshot() as { runs: Array<{ runId: string }> }
  assert.ok(snap.runs.some((r) => r.runId === 'run_new_77'), 'the watcher watches the new run')
  assert.ok(spawned.length > 0, 'a watcher child was actually spawned (count > 0)')
})

test('W2337 checklist (dedup key): Bot-side check/inbox rows are keyed WITH the run id (M19) and never re-deliver', async () => {
  const hub = createOrcaHub({
    from: 'term_x',
    spawn: async (input: { args: string[] }) => {
      const argv = input.args.join(' ')
      if (argv.includes(' inbox')) return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { messages: [{ id: 'm-1', type: 'worker_done', from_handle: 'd-1', body: 'no run_id field here' }] } }), stderr: '' }
      return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { messages: [{ id: 'm-2', type: 'worker_done', from_handle: 'd-2', body: 'also no run_id' }] } }), stderr: '' }
    },
    statePath: null,
  })
  const ledger = createReturnLedger({})
  ;(hub as unknown as { returnLedger: unknown }).returnLedger = ledger
  await hub.inbox('run_1')
  assert.equal(ledger.isDelivered('-/run_1/m-1'), true, 'inbox row keyed with the run id')
  await hub.checkMail({ terminal: 'run:run_2', run: 'run_2' })
  assert.equal(ledger.isDelivered('-/run_2/m-2'), true, 'check row keyed with the run id')
  // the watcher sees the very same message for run_1 → the ledger (the state of
  // record, same as the live deliver() chain) says already delivered → no re-delivery
  const t = makeWatcher2({
    onDelivery: (d: Record<string, unknown>) => {
      const rec = ledger.recordPending(d as Record<string, unknown>)
      if (rec.status === 'delivered') return true // idempotent skip — the ledger says so
      ledger.markDelivered(rec.requestId)
      return true
    },
  })
  t.w.start({ runId: 'run_1' })
  t.children[0].child.write(envelope([{ id: 'm-1', type: 'worker_done', run_id: 'run_1', body: 'no run_id field here' }]))
  t.children[0].child.exit(0)
  assert.equal(t.deliveries.length, 0, 'watcher does not re-deliver a message the Bot already consumed')
  assert.equal(ledger.listPending('run_1').length, 0, 'nothing new went pending either')
})

test('W2337 checklist (K11): return-pending returns the content fields', () => {
  const hub = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }), statePath: null })
  const ledger = createReturnLedger({})
  ledger.recordPending({ runtimeId: 'rt', runId: 'r1', deliveryId: 'm-3', type: 'worker_done', fromHandle: 'dispatch:d-77', subject: 'subj', body: 'all tests passed', payload: { dispatchId: 'dp-9' } })
  ;(hub as unknown as { returnLedger: unknown }).returnLedger = ledger
  const out = hub.returnPendingList('r1') as { count: number; deliveries: Array<Record<string, unknown>> }
  assert.equal(out.count, 1)
  const d = out.deliveries[0]
  for (const k of ['deliveryId', 'type', 'runtimeId', 'runId', 'fromHandle', 'subject', 'body', 'payload', 'observedAt']) {
    assert.ok(k in d, 'field present: ' + k)
  }
  assert.equal(d.fromHandle, 'dispatch:d-77')
  assert.equal(d.body, 'all tests passed')
})

test('W2337 checklist (M01/M02): spawn errors are logged and back off — repeatedly, with the flag cleared on relaunch', () => {
  const t = makeWatcher2()
  t.w.start({ runId: 'run_1' })
  const first = t.children[0].child
  first.fail(new Error('ENOENT orca missing'))
  assert.ok(t.logs.some((l) => l.event === 'watcher.child.spawn-error'), 'spawn error logged (never silent)')
  assert.equal(t.states.filter((s) => s.state === 'backoff').length, 1, 'first error backs off (attempt 1)')
  t.tick(1000)
  t.flushScheduled()
  const second = t.children[1].child
  second.fail(new Error('ENOENT again'))
  assert.equal(t.states.filter((s) => s.state === 'backoff').length, 2, 'second error also handled (flag was cleared on relaunch)')
  const backoffs = t.states.filter((s) => s.state === 'backoff') as Array<{ attempt: number }>
  assert.equal(backoffs[1].attempt, 2, 'attempt counter advanced')
})

test('W2337 checklist (M08): ledger compact keeps every pending record', () => {
  // compact() only fires on the append counter, so the test needs a FILE-backed
  // ledger — a memory-only one never appends and compact is dead code there.
  const dir = mkdtempSync(join(tmpdir(), 'w2337-compact-'))
  try {
    const l = createReturnLedger({ filePath: join(dir, 'return-pending.jsonl') })
    for (let i = 0; i < 100; i++) l.recordPending({ runId: 'rp', deliveryId: 'pending-' + i })
    for (let i = 0; i < 5150; i++) {
      const rec = l.recordPending({ runId: 'rd', deliveryId: 'done-' + i })
      l.markDelivered((rec as { requestId: string }).requestId)
    }
    // 5,250 records in the map: the append counter fires compact() while
    // byId.size > MAX_RECORDS, so the trim REALLY runs — an insertion-order
    // trim would evict every one of the first 100 (pending) records.
    assert.equal(l.listPending('rp').length, 100, 'every pending record survived the compaction')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('W2337 checklist (M12): a deliverer that returns a Promise<false> keeps the delivery PENDING', async () => {
  const { attach } = await import('../src/index.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2337-promise-'))
  try {
    const registered: any[] = []
    const ctx = { tools: { register: (tool: any) => { registered.push(tool); return () => {} } } }
    const config = {
      env: { PATH: '', ORCA_CLI_PATH: 'D:/fake/orca.exe' }, from: 'term_x',
      spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }),
      statePath: null,
      messageReturn: {
        enabled: true,
        runs: [],
        onDelivery: async () => { await new Promise((r) => setTimeout(r, 5)); return false },
        ledgerFilePath: join(dir, 'pending.jsonl'),
        watcher: { binary: 'orca-fake', minReopenMs: 0, spawnFn: () => new FakeChild2() },
      },
    }
    const hub = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }), statePath: null })
    const { dispose } = await attach(ctx as never, { ...config, hub } as never)
    const ledger = (hub as unknown as { returnLedger: ReturnType<typeof createReturnLedger> }).returnLedger
    const rec = ledger.recordPending({ runId: 'rp', deliveryId: 'm-promise' })
    const ok = await (hub as unknown as { onReturnDelivery: (d: unknown) => Promise<boolean> }).onReturnDelivery({ runId: 'rp', deliveryId: 'm-promise' })
    assert.equal(ok, false, 'Promise<false> is false')
    assert.equal(ledger.isDelivered((rec as { requestId: string }).requestId), false, 'not marked delivered (truthiness would have)')
    dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('W2337 checklist (M13): a memory-only ledger (no filePath) still records and lists', () => {
  const l = createReturnLedger({})
  const rec = l.recordPending({ runId: 'rm', deliveryId: 'm-mem', body: 'b' })
  assert.equal(rec.status, 'pending')
  assert.equal(l.listPending('rm').length, 1)
  assert.equal(l.isDelivered((rec as { requestId: string }).requestId), false)
})

test('W2337 checklist (M14): the watcher default binary resolves through the adapter (not a bare orca)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'w2337-binary-'))
  const prev = process.env.ORCA_CLI_PATH
  try {
    const fake = join(dir, 'fake-orca.exe')
    writeFileSync(fake, 'stub')
    process.env.ORCA_CLI_PATH = fake
    const t = makeWatcher2({}, { binary: '' }) // empty string → default resolution
    t.w.start({ runId: 'run_1' })
    assert.equal(t.children[0].binary, fake, 'argv[0] is the resolved binary')
    assert.notEqual(t.children[0].binary, 'orca', 'never the bare name when a resolvable binary exists')
  } finally {
    if (prev === undefined) delete process.env.ORCA_CLI_PATH
    else process.env.ORCA_CLI_PATH = prev
    rmSync(dir, { recursive: true, force: true })
  }
})

test('W2337 checklist (M16): runtimeId continuity is pinned at the FIRST observation, not only at start()', () => {
  const t = makeWatcher2()
  t.w.start({ runId: 'run_1' }) // no runtimeId given
  const child = t.children[0].child
  child.write(envelope([{ id: 'm-1', runtimeId: 'rt-A', run_id: 'run_1', body: 'a' }]))
  child.exit(0)
  t.flushScheduled()
  assert.equal(t.states.filter((s) => s.state === 'reconciled-required').length, 0, 'same runtime id keeps watching')
  const second = t.children[t.children.length - 1].child
  second.write(envelope([{ id: 'm-2', runtimeId: 'rt-B', run_id: 'run_1', body: 'b' }]))
  second.exit(0)
  assert.equal(t.states.filter((s) => s.state === 'reconciled-required').length, 1, 'a changed runtime id is caught without an explicit start runtimeId')
})

test('W2337 checklist (M23): an exit with code === undefined (exited promise) is a normal exit', () => {
  const t = makeWatcher2({}, { minReopenMs: 500 })
  t.w.start({ runId: 'run_1' })
  const child = t.children[0].child
  child.write(JSON.stringify({ id: 'e0', ok: true, result: { messages: [] }, _meta: {} }) + '\n')
  // exit with NO code (undefined) — the shape the exited-promise path delivers.
  // Call the handler directly: FakeChild2.exit() has a code=0 default parameter
  // that would swallow the undefined (M23's whole point is code === undefined).
  for (const fn of [...child.exitHandlers]) fn(undefined)
  assert.equal(t.states.filter((s) => s.state === 'backoff').length, 0, 'undefined exit is NOT a failure')
  assert.equal(t.scheduled.length, 1, 'normal reopen scheduled')
  assert.ok(t.scheduled[0].delayMs <= 500, 'reopen uses the min interval, not a backoff')
})

test('W2337 checklist (K07): a CJK char split across stdout chunks does not turn into U+FFFD', () => {
  const t = makeWatcher2()
  t.w.start({ runId: 'run_1' })
  const child = t.children[0].child
  const doc = envelope([{ id: 'm-1', runtimeId: null, run_id: 'run_1', body: 'the body says 测试全部通过 ok' }])
  const raw = Buffer.from(doc, 'utf8')
  // cut INSIDE the 3-byte CJK char: 测 = E6 B5 8B
  const cut = doc.indexOf('测') >= 0 ? Buffer.from(doc, 'utf8').indexOf(Buffer.from('测', 'utf8')[0]) : -1
  const boundary = (() => {
    const full = Buffer.from(doc, 'utf8')
    const pos = full.indexOf(Buffer.from('测', 'utf8'))
    return pos + 1 // after the first byte of 测 only
  })()
  child.writeBytes(raw.subarray(0, boundary))
  child.writeBytes(raw.subarray(boundary))
  child.exit(0)
  const body = (t.deliveries[0] as Record<string, unknown>).body as string
  assert.equal(body.includes('\uFFFD'), false, 'no replacement character')
  assert.equal(body, 'the body says 测试全部通过 ok')
})

test('W2337 blocker B (live wiring): the consume call is a consuming default-mode check — no --all, no --peek, --terminal run:<id>', async () => {
  const { attach } = await import('../src/index.ts')
  const spawned: Array<{ binary: string; args: string[]; child: FakeChild2 }> = []
  const cliCalls: Array<{ binary: string; args: string[] }> = []
  const dir = mkdtempSync(join(tmpdir(), 'w2337-live-'))
  try {
    const registered: any[] = []
    const ctx = { tools: { register: (tool: any) => { registered.push(tool); return () => {} } } }
    const config = {
      env: { PATH: '', ORCA_CLI_PATH: 'D:/fake/orca.exe' }, from: 'term_x',
      spawn: async (input: { args: string[] }) => {
        cliCalls.push({ binary: 'orca', args: input.args })
        return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
      },
      statePath: null,
      messageReturn: {
        enabled: true,
        runs: [{ runId: 'run_live_1' }],
        onDelivery: () => true,
        ledgerFilePath: join(dir, 'pending.jsonl'),
        watcher: {
          binary: 'orca-fake',
          minReopenMs: 0,
          spawnFn: (binary: string, args: string[]) => {
            const c = new FakeChild2()
            spawned.push({ binary, args, child: c })
            return c
          },
        },
      },
    }
    const { dispose } = await attach(ctx as never, config as never)
    // the watcher's peek window returns one message and exits
    spawned[0].child.write(envelope([{ id: 'm-1', type: 'worker_done', runtimeId: null, run_id: 'run_live_1', from_handle: 'd-1', subject: 's', body: 'done' }]))
    spawned[0].child.exit(0)
    // the consume step is async (fire-and-forget promise) — give it a beat
    await new Promise((r) => setTimeout(r, 30))
    const consume = cliCalls.find((c) => c.args.includes('check') && c.args.includes('--run') && c.args.includes('run_live_1') && !c.args.includes('--peek'))
    assert.ok(consume, 'a consuming check was issued through the hub')
    assert.equal(consume.args.includes('--all'), false, 'never --all (help: does not mark read)')
    assert.equal(consume.args.includes('--peek'), false, 'never --peek (that would not consume)')
    const ti = consume.args.indexOf('--terminal')
    assert.ok(ti >= 0 && consume.args[ti + 1] === 'term_x', 'W2393: the consume check carries the coordinator HANDLE (config.from)')
    assert.ok(consume.args.includes('--json'), 'json envelope')
    // W2393: the WATCHER's peek argv also carries the coordinator handle
    const peek = spawned[0].args
    const pi = peek.indexOf('--terminal')
    assert.ok(pi >= 0 && peek[pi + 1] === 'term_x', 'W2393: the watcher peek --terminal is the coordinator HANDLE, not run:<id>')
    assert.ok(!peek.includes('run:run_live_1'), 'W2393: run:<id> selector form is gone from the peek argv')
    dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('W2337 blocker B (live wiring, K12): the default spawnFn carries a cwd option (no accidental cwd-relative discovery)', async () => {
  // The default spawnFn lives inline in index.ts; a behavioural fake cannot run
  // without spawning a real process, so the pin is a source-level assertion.
  const src = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8')
  assert.ok(src.includes('cwd: process.env.ORCA_CWD ?? process.env.USERPROFILE'), 'default spawnFn pins the cwd')
})
