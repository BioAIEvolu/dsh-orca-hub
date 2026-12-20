import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createOrcaHub } from '../src/hub.ts'
import { createOrcaHubHandler } from '../src/tools.ts'
import { losslessValue, normalizeRun } from '../src/parse.ts'

/** W2095 回归样本：Orca 1.4.312 run-list --json 真实输出（2026-12-17 经已装 lib
 * handler 捕获，workspace/w2095-evidence/run-list-receipt-captured.json；同目录 12B
 * 的 orca-run-list-raw.json 是当时 CLI 直调挂起误存的 stderr 片段、非真实样本，
 * W2102 已删去对它的引用）。旧 normalizeRun 给非 legacy run 显式写 legacy: undefined
 * —— 宿主 lossless 闸对 undefined 值直接拒，即 "value is not lossless JSON" 的根因。 */
const RUN_LIST_SAMPLE = [
  { id: 'run_1f2420c79e4f', objective: 'W2070-baseline-test-retry single-file worker verification' },
  { id: 'run_e635f8a57dc2', objective: 'W2070-baseline-test: single-file worker verification' },
  { id: 'run_be7054fa51c7', objective: 'W2070-baseline-test: single-file worker verification' },
  { id: 'run_d2daa9fe7904', objective: 'W2070-baseline-test: single-file worker verification' },
  { id: 'run_legacy_local', objective: 'Legacy orchestration state (inspect only)', legacy: true },
]

/** 宿主 lossless 闸最小复刻（app.asar api-gateway isRemoteJsonValue）。 */
function isLossless(value: unknown, ancestors: Set<unknown> = new Set()): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0)
  if (typeof value !== 'object') return false
  if (ancestors.has(value)) return false
  ancestors.add(value)
  try {
    if (Array.isArray(value)) {
      for (const item of value) if (!isLossless(item, ancestors)) return false
      return true
    }
    for (const [k, v] of Object.entries(value)) if (!isLossless(v, ancestors)) return false
    return true
  } finally { ancestors.delete(value) }
}

function hasUndefinedMember(value: unknown): boolean {
  if (value === undefined) return true
  if (value === null || typeof value !== 'object') return false
  for (const v of Object.values(value)) if (hasUndefinedMember(v)) return true
  if (Array.isArray(value)) for (const v of value) if (hasUndefinedMember(v)) return true
  return false
}

/** 按调用顺序出响应（仓库测试约定：fakeSpawn 有序队列）。 */
function queueSpawn(responses: Array<{ exitCode: number; stdout: string; stderr: string }>) {
  const queue = [...responses]
  return async (): Promise<{ exitCode: number; stdout: string; stderr: string }> => queue.length > 0 ? queue.shift()! : { exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }
}
const ok = (result: unknown) => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result }), stderr: '' })

test('W2095 P0-1：run-list 头牌样本（1.4.312 真实捕获）过归一化后收据 lossless，无 undefined 成员', async () => {
  const hub = createOrcaHub({ spawn: queueSpawn([ok({ runs: RUN_LIST_SAMPLE })]) })
  const handler = createOrcaHubHandler({ hub })
  const receipt = await handler({ action: 'run-list' })
  assert.equal(hasUndefinedMember(receipt), false, 'receipt still carries undefined members: ' + JSON.stringify(receipt))
  assert.equal(isLossless(receipt), true)
  assert.deepEqual(JSON.parse(JSON.stringify(receipt)), receipt)
  const runs = receipt.data as Array<Record<string, unknown>>
  assert.equal(runs.length, RUN_LIST_SAMPLE.length)
  for (const [index, run] of runs.entries()) {
    if (RUN_LIST_SAMPLE[index].legacy === true) assert.equal(run.legacy, true)
    else assert.equal('legacy' in run, false, 'non-legacy run must omit the legacy key')
    assert.equal('objective' in run, true)
  }
})

test('W2095 P0-1：错误收据（runtime_unavailable，真实捕获形态）不再带 undefined 成员', async () => {
  const hub = createOrcaHub({ spawn: queueSpawn([
    { exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'runtime_unavailable', message: 'APPDATA is not set' } }), stderr: '' },
  ]) })
  const handler = createOrcaHubHandler({ hub })
  const receipt = await handler({ action: 'run-list' })
  assert.equal(hasUndefinedMember(receipt), false, JSON.stringify(receipt))
  assert.equal(isLossless(receipt), true)
  const err = (receipt as { error?: { detail?: Record<string, unknown> } }).error
  assert.equal(err?.detail?.orcaCode, 'runtime_unavailable')
})

test('W2095 P0-1：losslessValue 单元——undefined 键丢弃/数组洞补 null/bigint 字符串化', () => {
  const out = losslessValue({ a: undefined, b: { c: 1n, d: [undefined, 2], e: NaN, f: -0 }, g: 'keep' }) as Record<string, unknown>
  assert.equal('a' in out, false, 'undefined member must be dropped')
  const b = out.b as Record<string, unknown>
  assert.equal(b.c, '1')
  assert.deepEqual(b.d, [null, 2])
  assert.equal(b.e, null)
  assert.equal(Object.is(b.f, -0), false)
  assert.equal(out.g, 'keep')
})

test('W2095 P0-1：normalizeRun 在 legacy/objective 缺省时省略键（不再写显式 undefined）', () => {
  const run = normalizeRun({ id: 'run_x' }) as Record<string, unknown>
  assert.equal('legacy' in run, false)
  assert.equal('objective' in run, false)
  const bound = normalizeRun({ id: 'run_y', objective: 'o', legacy: true }) as Record<string, unknown>
  assert.equal(bound.objective, 'o')
  assert.equal(bound.legacy, true)
})

test('W2095 P0-2：activeRunId 指向已消失的 run → run-bindings 清指针并报告 stale，不静默复用', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'w2095-'))
  const statePath = join(home, 'state.json')
  const hub = createOrcaHub({ spawn: queueSpawn([ok({ runs: RUN_LIST_SAMPLE })]), statePath })
  hub.bindings.bind('run_live', { objective: 'g' })
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }))
  const handler = createOrcaHubHandler({ hub })
  const receipt = await handler({ action: 'run-bindings' }) as {
    ok: boolean
    data: { activeRunId?: string; activeRunIdCleared?: string; staleRunIds?: string[]; liveRunIds?: string[]; note?: string }
  }
  assert.equal(receipt.ok, true)
  assert.equal(receipt.data.activeRunId, undefined, 'stale activeRunId must be cleared')
  assert.equal(receipt.data.activeRunIdCleared, 'run_live')
  assert.deepEqual(receipt.data.staleRunIds, ['run_live'])
  assert.ok(Array.isArray(receipt.data.liveRunIds) && receipt.data.liveRunIds.includes('run_legacy_local'))
  const handler2 = createOrcaHubHandler({ hub: createOrcaHub({ spawn: queueSpawn([ok({ runs: RUN_LIST_SAMPLE })]), statePath }) })
  const receipt2 = await handler2({ action: 'run-bindings' }) as { data: { activeRunId?: string } }
  assert.equal(receipt2.data.activeRunId, undefined)
})

test('W2095 P0-2：gate-list 对已消失的 runId 报 stale 提示（不再裸 run_not_found）', async () => {
  const hub = createOrcaHub({
    spawn: queueSpawn([
      { exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'run_not_found', message: 'run not found: run_live' } }), stderr: '' },
    ]),
    statePath: null,
  })
  hub.bindings.bind('run_live', { objective: 'g' })
  const handler = createOrcaHubHandler({ hub })
  const receipt = await handler({ action: 'gate-list', runId: 'run_live' }) as {
    ok: boolean
    error: { code: string; message: string; detail?: Record<string, unknown> }
  }
  assert.equal(receipt.ok, false)
  assert.match(receipt.error.message, /stale/)
  assert.equal(receipt.error.detail?.staleRunId, 'run_live')
  assert.equal(receipt.error.detail?.orcaCode, 'run_not_found')
})

test('W2095 P0-2：gate-list 对有效 runId 正常返回（回归）', async () => {
  const hub = createOrcaHub({
    spawn: queueSpawn([ok({ gates: [{ id: 'gate_1', taskId: 't1', question: 'q' }] })]),
    statePath: null,
  })
  const handler = createOrcaHubHandler({ hub })
  const receipt = await handler({ action: 'gate-list', runId: 'run_legacy_local' }) as { ok: boolean; data: unknown[] }
  assert.equal(receipt.ok, true)
  assert.equal((receipt.data as Array<unknown>).length, 1)
})


// ---------- W2102（架构红队复审跟进：出口兜底钉住与边界） ----------

/** 递归收集收据里所有显式 undefined 成员的路径（失败时直接给出逃逸点）。 */
function undefinedPaths(value: unknown, path = '$', out: string[] = []): string[] {
  if (value === undefined) { out.push(path); return out }
  if (value === null || typeof value !== 'object') return out
  if (Array.isArray(value)) {
    value.forEach((item, i) => undefinedPaths(item, `${path}[${i}]`, out))
    return out
  }
  for (const [k, v] of Object.entries(value)) undefinedPaths(v, `${path}.${k}`, out)
  return out
}

test('W2102 必补：出口兜底钉住——run-create → ledger-list 收据无 undefined 成员', async () => {
  const hub = createOrcaHub({
    spawn: queueSpawn([ok({ runId: 'run_w2102', objective: 'lossless pin' })]),
    from: 'term_x',
    statePath: null,
  })
  const handler = createOrcaHubHandler({ hub })
  const created = await handler({ action: 'run-create', objective: 'lossless pin' })
  assert.equal(hasUndefinedMember(created), false, 'escape paths: ' + undefinedPaths(created).join(', '))
  assert.equal(isLossless(created), true)
  const ledger = await handler({ action: 'ledger-list' })
  assert.equal(hasUndefinedMember(ledger), false, 'escape paths: ' + undefinedPaths(ledger).join(', '))
  assert.equal(isLossless(ledger), true)
  const rows = ledger.data as Array<Record<string, unknown>>
  assert.ok(rows.length >= 2, 'planned + done journal entries expected')
})

test('W2102 必补：出口兜底钉住——worker-wait 错误收据的 orcaCode undefined 被兜底剥除（变异目标）', async () => {
  // 源头保留的 undefined 写入点（hub.waitWorker 错误分支 orcaCode: error.detail?.orcaCode，
  // 不在源头省略式改造范围内）：CLI 错误不带 code 时该值是 undefined。
  // 有出口兜底 → 收据干净；删兜底 → 本用例失败（变异确认的目标断言）。
  const hub = createOrcaHub({
    spawn: queueSpawn([
      { exitCode: 1, stdout: JSON.stringify({ ok: false, error: { message: 'dispatch dead, no code' } }), stderr: '' },
    ]),
    from: 'term_x',
    statePath: null,
  })
  const handler = createOrcaHubHandler({ hub })
  const receipt = await handler({ action: 'worker-wait', dispatchId: 'ctx_dead' }) as { ok: boolean; data: Record<string, unknown> }
  assert.equal(receipt.ok, true)
  assert.equal(receipt.data.state, 'error')
  assert.equal(hasUndefinedMember(receipt), false, 'escape paths: ' + undefinedPaths(receipt).join(', '))
  assert.equal(isLossless(receipt), true)
})

test('W2102：losslessValue 数组洞补 null 成真（稀疏数组变稠密）', () => {
  const sparse: unknown[] = [1, 2, 3]
  delete sparse[1]
  assert.equal(1 in sparse, false, 'precondition: idx 1 is a hole')
  const out = losslessValue(sparse) as unknown[]
  assert.deepEqual(out, [1, null, 3])
  for (let i = 0; i < 3; i++) assert.ok(i in out, `idx ${i} must be dense`)
})
