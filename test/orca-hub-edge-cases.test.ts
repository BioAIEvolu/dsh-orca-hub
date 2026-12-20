import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createOrcaHub } from '../src/hub.ts'
import { createOrcaHubHandler } from '../src/tools.ts'
import { OrcaHubError } from '../src/errors.ts'
import type { OrcaSpawnOutput } from '../src/orca-adapter.ts'

const ok = (result: unknown) => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result }), stderr: '' })

/** 按调用顺序出响应（仓库测试约定：fakeSpawn 有序队列）。 */
function queueSpawn(responses: Array<{ exitCode: number; stdout: string; stderr: string }>) {
  const queue = [...responses]
  return async (): Promise<OrcaSpawnOutput> => queue.length > 0 ? queue.shift()! : { exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }
}

test('W2102 边界①：Orca 离线（spawn ENOENT 形态）→ fail-closed 收据，error.code=spawn-failed', async () => {
  const hub = createOrcaHub({
    spawn: async (): Promise<OrcaSpawnOutput> => {
      throw new OrcaHubError('spawn-failed', 'Failed to spawn Orca CLI: spawn ENOENT')
    },
  })
  const handler = createOrcaHubHandler({ hub })
  const receipt = await handler({ action: 'run-list' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'spawn-failed')
  assert.match(receipt.error.message, /Failed to spawn Orca CLI/)
})

test('W2102 边界①b：进程被杀形态（exitCode null + 空 stdout）→ fail-closed 收据不崩', async () => {
  const hub = createOrcaHub({
    spawn: async (): Promise<OrcaSpawnOutput> => ({ exitCode: null, stdout: '', stderr: '' }),
  })
  const handler = createOrcaHubHandler({ hub })
  const receipt = await handler({ action: 'run-list' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'runtime-error')
  assert.match(receipt.error.message, /Orca run-list failed/)
})

test('W2102 边界②：CLI 超时 → fail-closed 收据，error.code=spawn-failed 且消息含 timed out', async () => {
  // 说明：defaultSpawn 的真实计时器需要一个会挂起的进程，而 adapter 的 argv 由
  // buildArgs 锁死、stub 契约内无法注入睡进程，故按 OrcaSpawn 契约注入与
  // defaultSpawn 超时 reject 同款错误（OrcaHubError('spawn-failed', '… timed out …')），
  // 验证工具层收据形态；真实计时器行为未覆盖，残余风险如实记录。
  const hub = createOrcaHub({
    spawn: async (): Promise<OrcaSpawnOutput> => {
      throw new OrcaHubError('spawn-failed', 'Orca CLI timed out after 120000ms')
    },
  })
  const handler = createOrcaHubHandler({ hub })
  const receipt = await handler({ action: 'run-list' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'spawn-failed')
  assert.match(receipt.error.message, /timed out/)
})

test('W2102 边界③：空列表（Orca 真的没有 run）→ 正常 stale/清理，不报 verificationError', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'w2102-empty-'))
  const statePath = join(home, 'state.json')
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }))
  const hub = createOrcaHub({ spawn: queueSpawn([ok({ runs: [] })]), statePath })
  hub.bindings.bind('run_live', { objective: 'gone' })
  const handler = createOrcaHubHandler({ hub })
  const receipt = await handler({ action: 'run-bindings' }) as {
    ok: boolean
    data: { activeRunId?: string; activeRunIdCleared?: string; staleRunIds?: string[]; verificationError?: string }
  }
  assert.equal(receipt.ok, true)
  assert.equal(receipt.data.verificationError, undefined, 'a genuine empty list is verifiable')
  assert.deepEqual(receipt.data.staleRunIds, ['run_live'])
  assert.equal(receipt.data.activeRunIdCleared, 'run_live')
})

test('W2102 边界④：认不出的形状（无 runs/items 键）→ verificationError，绑定与 activeRunId 不动', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'w2102-shape-'))
  const statePath = join(home, 'state.json')
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }))
  const hub = createOrcaHub({ spawn: queueSpawn([ok({ totally: 'different' })]), statePath })
  hub.bindings.bind('run_live', { objective: 'alive' })
  const handler = createOrcaHubHandler({ hub })
  const receipt = await handler({ action: 'run-bindings' }) as {
    ok: boolean
    data: { activeRunId?: string; staleRunIds?: string[]; liveRunIds?: string[]; verificationError?: string; activeRunIdCleared?: string }
  }
  assert.equal(receipt.ok, true)
  assert.match(receipt.data.verificationError ?? '', /no runs\/items array/)
  assert.equal(receipt.data.activeRunId, 'run_live', 'stale cleanup must NOT run on an unrecognized shape')
  assert.equal(receipt.data.staleRunIds, undefined)
  assert.equal(receipt.data.liveRunIds, undefined)
  assert.equal(receipt.data.activeRunIdCleared, undefined)
  // run-list 直接调用同样 fail-closed（队列耗尽后的默认 result:{} 亦无 runs 键）
  const direct = await handler({ action: 'run-list' }) as { ok: boolean; error: { code: string } }
  assert.equal(direct.ok, false)
  assert.equal(direct.error.code, 'unparseable')
})
