/**
 * W2339 — W2338 fourth-review fixes (new blocker + residuals), pinned with tests.
 *
 * 新阻断：消费步骤（watcher 的 consumeFn）走 hub.checkMail，而 checkMail 会把
 * 返回消息当「Bot 已消费」记账本标已投递——去重键统一后，watcher 刚记的 pending
 * 被自己的消费调用翻成 delivered，return-pending 返回 0 条（复审探针 D1/D2）。
 * 修复：hub.consumeMailForReturn —— 只调 adapter.checkMail，不记账、不 journal。
 * 链路测试：peek → 消费 → return-pending 仍列出该消息（pending）。
 *
 * 残余：
 * - 同批未读重复出现时逐步退避（消费失败/fenced 时循环有界）；
 * - Bot 侧 check/inbox 消息无 run id 时不记账（键会成 '-//m-1' 永不匹配）；
 * - M13：无状态文件时只放内存（不往 cwd 写文件）；
 * - M23：退出码 null（信号终止）按异常退避，undefined 才是正常退出。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMessageReturnWatcher } from '../src/message-return-watcher.ts'
import { createReturnLedger } from '../src/return-ledger.ts'
import { createOrcaHub } from '../src/hub.ts'

class FakeChild3 {
  stdoutHandlers: Array<(chunk: Buffer) => void> = []
  stderrHandlers: Array<(chunk: Buffer) => void> = []
  exitHandlers: Array<(code?: number | null) => void> = []
  killed = false
  pid = 4444
  on(ev: string, fn: (code?: number | null) => void) {
    if (ev === 'exit') { this.exitHandlers.push(fn); return this }
    return this
  }
  stdout = { on: (_ev: string, fn: (chunk: Buffer) => void) => { this.stdoutHandlers.push(fn); return this } }
  stderr = { on: (_ev: string, fn: (chunk: Buffer) => void) => { this.stderrHandlers.push(fn); return this } }
  write(text: string) { const b = Buffer.from(text, 'utf8'); for (const fn of this.stdoutHandlers) fn(b) }
  exitCode(code?: number | null) { for (const fn of [...this.exitHandlers]) fn(code) }
  kill() { this.killed = true; for (const fn of [...this.exitHandlers]) fn(0) }
}

function envelope(messages: unknown[]): string {
  return JSON.stringify({ id: 'e1', ok: true, result: { messages }, _meta: {} }, null, 2) + '\n'
}

test('W2339 blocker (chain): peek → consume → return-pending STILL lists the message as pending', async () => {
  const { attach } = await import('../src/index.ts')
  const dir = mkdtempSync(join(tmpdir(), 'w2339-chain-'))
  try {
    const spawned: Array<{ child: FakeChild3 }> = []
    const cliCalls: Array<string[]> = []
    const registered: any[] = []
    const ctx = { tools: { register: (tool: any) => { registered.push(tool); return () => {} } } }
    const hub = createOrcaHub({
      from: 'term_x',
      // the consuming check RETURNS the batch it just read (runtime semantics):
      // a consume step that records "Bot-consumed" flips the ledger row exactly
      // like the W2338 blocker repro did (review probes D1/D2).
      spawn: async (input: { args: string[] }) => {
        cliCalls.push(input.args)
        return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { messages: [{ id: 'm-1', type: 'worker_done', runtimeId: null, run_id: 'run_chain', from_handle: 'd-1', subject: 's', body: 'the result body' }] } }), stderr: '' }
      },
      statePath: null,
    })
    const config = {
      env: { PATH: '', ORCA_CLI_PATH: 'D:/fake/orca.exe' }, from: 'term_x',
      spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }),
      statePath: null,
      messageReturn: {
        enabled: true,
        runs: [{ runId: 'run_chain' }],
        // NO onDelivery — the ledger-only sink (deliverer absent): the delivery
        // stays PENDING for the Bot to pick up via return-pending. This is the
        // exact shape of the W2338 blocker repro (review probe D1).
        ledgerFilePath: join(dir, 'pending.jsonl'),
        watcher: { binary: 'orca-fake', minReopenMs: 0, spawnFn: () => { const c = new FakeChild3(); spawned.push({ child: c }); return c } },
      },
    }
    const { dispose } = await attach(ctx as never, { ...config, hub } as never)
    const ledger = (hub as unknown as { returnLedger: ReturnType<typeof createReturnLedger> }).returnLedger
    // peek window returns ONE message and exits
    spawned[0].child.write(envelope([{ id: 'm-1', type: 'worker_done', runtimeId: null, run_id: 'run_chain', from_handle: 'd-1', subject: 's', body: 'the result body' }]))
    spawned[0].child.exitCode(0)
    await new Promise((r) => setTimeout(r, 150)) // deliver + consume settle
    // W2338 blocker fixed: the consume step did NOT flip the pending record the
    // watcher just wrote (before the fix, checkMail's Bot-consumed bookkeeping
    // marked it delivered and return-pending came back empty).
    assert.equal(ledger.isDelivered('-/run_chain/m-1'), false, 'not flipped to delivered by the watcher\'s own consume call')
    const out = hub.returnPendingList('run_chain') as { count: number; deliveries: Array<Record<string, unknown>> }
    assert.equal(out.count, 1, 'return-pending still lists the message (the Bot can pick it up)')
    assert.equal(out.deliveries[0].body, 'the result body', 'the Bot can actually read the body')
    assert.equal(ledger.isDelivered('-/run_chain/m-1'), true, 'picked up via return-pending → delivered (consume-on-read)')
    assert.ok(cliCalls.length >= 1, 'the consume CLI call went through the hub adapter')
    dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})


test('W2339 residual (same-batch backoff): the SAME unread batch reopening repeatedly backs off exponentially', () => {
  const children: Array<{ binary: string; args: string[]; child: FakeChild3 }> = []
  const states: Array<Record<string, unknown>> = []
  const scheduled: Array<{ fn: () => void; delayMs: number }> = []
  const w = createMessageReturnWatcher({
    terminalHandleProvider: () => 'term_default',
    spawnFn: (binary: string, args: string[]) => { const c = new FakeChild3(); children.push({ binary, args, child: c }); return c },
    now: () => 1_000_000,
    schedule: (fn, delayMs) => { scheduled.push({ fn, delayMs }) },
    onDelivery: () => true,
    onState: (s) => states.push(s),
    consumeFn: () => { /* consume FAILS — the mail stays unread and returns next window */ },
    config: { binary: 'orca-fake', minReopenMs: 500, backoffBaseMs: 1_000, backoffMaxMs: 60_000 },
  })
  w.start({ runId: 'run_1' })
  const deliverSameBatch = () => {
    const c = children[children.length - 1].child
    c.write(envelope([{ id: 'm-stuck', type: 'worker_done', runtimeId: null, run_id: 'run_1', body: 'still unread' }]))
    c.exitCode(0)
  }
  deliverSameBatch() // window 1: first sight → streak 0 → delay = minReopen (500)
  let last = scheduled[scheduled.length - 1]
  assert.equal(last.delayMs, 500, 'first reopen is the min interval, not a backoff')
  last.fn()
  deliverSameBatch() // window 2: SAME batch → streak 1 → backoff 1_000
  last = scheduled[scheduled.length - 1]
  assert.equal(last.delayMs, 1_000, 'same batch twice → 1 s backoff')
  assert.ok(states.some((s) => s.state === 'backoff' && (s as Record<string, unknown>).reason === 'same-batch-unread'), 'backoff state carries the same-batch reason')
  last.fn()
  deliverSameBatch() // window 3: SAME batch → streak 2 → backoff 2_000
  last = scheduled[scheduled.length - 1]
  assert.equal(last.delayMs, 2_000, 'same batch three times → 2 s backoff (exponential, capped)')
  last.fn()
  // a DIFFERENT batch resets the streak
  const c4 = children[children.length - 1].child
  c4.write(envelope([{ id: 'm-new', type: 'worker_done', runtimeId: null, run_id: 'run_1', body: 'new mail' }]))
  c4.exitCode(0)
  last = scheduled[scheduled.length - 1]
  assert.equal(last.delayMs, 500, 'a different batch resets the streak → min interval again')
  const snap = w.snapshot() as { runs: Array<{ reopenStreak: number }> }
  assert.equal(snap.runs[0].reopenStreak, 0, 'streak exposed in the snapshot and reset')
})

test('W2339 residual (same-batch): an empty window resets the streak', () => {
  const children: Array<{ child: FakeChild3 }> = []
  const scheduled: Array<{ fn: () => void; delayMs: number }> = []
  const w = createMessageReturnWatcher({
    terminalHandleProvider: () => 'term_default',
    spawnFn: () => { const c = new FakeChild3(); children.push({ child: c }); return c },
    now: () => 1_000_000,
    schedule: (fn, delayMs) => { scheduled.push({ fn, delayMs }) },
    onDelivery: () => true,
    consumeFn: () => {},
    config: { binary: 'orca-fake', minReopenMs: 500, backoffBaseMs: 1_000, backoffMaxMs: 60_000 },
  })
  w.start({ runId: 'run_1' })
  const window = (msgs: unknown[]) => {
    const c = children[children.length - 1].child
    c.write(envelope(msgs))
    c.exitCode(0)
    scheduled[scheduled.length - 1].fn()
  }
  window([{ id: 'm-1', run_id: 'run_1' }])
  window([{ id: 'm-1', run_id: 'run_1' }]) // same batch → streak 1
  assert.ok(scheduled[scheduled.length - 1].delayMs >= 1_000, 'backoff engaged')
  window([]) // empty window resets
  assert.equal((w.snapshot() as { runs: Array<{ reopenStreak: number }> }).runs[0].reopenStreak, 0, 'empty window resets the streak')
})

test('W2339 residual (no-runId rows): a Bot check/inbox row without any run id is NOT recorded (would never de-duplicate)', async () => {
  const hub = createOrcaHub({
    from: 'term_x',
    spawn: async (input: { args: string[] }) => {
      const argv = input.args.join(' ')
      if (argv.includes(' inbox')) return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { messages: [{ id: 'm-noRun', type: 'worker_done', from_handle: 'd-1', body: 'no run id anywhere' }] } }), stderr: '' }
      return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { messages: [{ id: 'm-checkNoRun', type: 'worker_done', body: 'check without run' }] } }), stderr: '' }
    },
    statePath: null,
  })
  const ledger = createReturnLedger({})
  ;(hub as unknown as { returnLedger: unknown }).returnLedger = ledger
  await hub.inbox('run_1') // inbox passes runId — keyed '-/run_1/m-noRun'
  assert.equal(ledger.isDelivered('-/run_1/m-noRun'), true, 'a keyed row is recorded normally')
  await hub.checkMail({ terminal: 'term_x' }) // NO run, message without run_id — cannot be keyed
  assert.equal(ledger.isDelivered('-/m-checkNoRun'), false, 'unkeyable row NOT recorded (fail-safe)')
  assert.equal(ledger.isDelivered('-//m-checkNoRun'), false, 'the broken -//m-1 key never appears')
})

test('W2339 residual (M13): without a state file and no explicit ledger path the ledger stays memory-only — nothing is written to the cwd', async () => {
  const { attach } = await import('../src/index.ts')
  const registered: any[] = []
  const ctx = { tools: { register: (tool: any) => { registered.push(tool); return () => {} } } }
  const hub = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }), statePath: null })
  const config = {
    env: { PATH: '', ORCA_CLI_PATH: 'D:/fake/orca.exe' }, from: 'term_x',
    spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }),
    statePath: null, // NO state file
    messageReturn: { enabled: true, runs: [], onDelivery: () => true }, // NO ledgerFilePath
  }
  const { dispose } = await attach(ctx as never, { ...config, hub } as never)
  const ledger = (hub as unknown as { returnLedger: { snapshot: () => Record<string, unknown> } | null }).returnLedger
  assert.ok(ledger, 'messageReturn wiring created the ledger')
  const snap = ledger.snapshot() as { file: string | undefined }
  assert.equal(snap.file, undefined, 'ledger is memory-only (filePath undefined)')
  assert.equal(existsSync(join(process.cwd(), 'return-pending.jsonl')), false, 'no return-pending.jsonl in the cwd')
  dispose()
})

test('W2339 residual (M23): exit code null (signal termination) is a FAILURE — backoff, not normal reopen', () => {
  const children: Array<{ child: FakeChild3 }> = []
  const states: Array<Record<string, unknown>> = []
  const scheduled: Array<{ fn: () => void; delayMs: number }> = []
  const w = createMessageReturnWatcher({
    terminalHandleProvider: () => 'term_default',
    spawnFn: () => { const c = new FakeChild3(); children.push({ child: c }); return c },
    now: () => 1_000_000,
    schedule: (fn, delayMs) => { scheduled.push({ fn, delayMs }) },
    onDelivery: () => true,
    onState: (s: Record<string, unknown>) => states.push(s),
    config: { binary: 'orca-fake', minReopenMs: 500, backoffBaseMs: 1_000, backoffMaxMs: 60_000 },
  })
  w.start({ runId: 'run_1' })
  const child = children[0].child
  child.write(JSON.stringify({ id: 'e0', ok: true, result: { messages: [] }, _meta: {} }) + '\n')
  child.exitCode(null) // signal termination → Node exit event gives code === null
  assert.equal(children.length, 1, 'no immediate relaunch')
  assert.equal(states.filter((s) => s.state === 'backoff').length, 1, 'signal termination backs off (was treated as a normal exit in the mutation)')
})
