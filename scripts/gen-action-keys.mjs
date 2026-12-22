#!/usr/bin/env node
/**
 * W2177 建议3 / W2185 建议3：PER_ACTION_KEYS 生成脚本（进仓库，可随时重放）。
 *
 * 口径（handler 源码为准的静态分析）：
 *   1. 扫描 src/tools*.ts 十个分发文件的全部 case '动作': 块；
 *   2. 收集块内的 args.X / args['X'] 读取、requiredString(args, 'X')；
 *   3. 展开取 args 的 helper（browserCtx / browserElem / computerCtx / computerShot /
 *      requireExplicitSelector——凡定义于这些文件、参数带 args 且体内读 args 的函数）；
 *   4. 键按默认字典序排序，动作按 tools-actions.ts 的 HUB_ACTIONS 顺序排列；
 *   5. 应用 EXCLUDED_READS 显式排除表（见下）。
 *
 * EXCLUDED_READS（W2185 建议2）：源码层会被读到（经共享 helper）、但适配器从不转发、
 * CLI help 也不收的键。留在表里等于守卫放行静默丢弃；从表里排除后，守卫对这些动作
 * 显式点名拒绝（invalid-argument 'does not read'），符合「显式拒绝，不许静默丢弃」
 * 口径（W2177 建议3）。
 *
 * 用法：
 *   node scripts/gen-action-keys.mjs            # 重放并写回 src/tools-action-keys.ts
 *   node scripts/gen-action-keys.mjs --check    # 只比对不写（退出码 1 = 表与源码漂移）
 * 测试入口：import { buildActionKeys } —— 全表两向测试用它重放比对（W2185 建议3）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 扫描顺序＝tools.ts handle 里的分发链（p1→linear→jira→google→slack→emulator→readonly→browser→computer）。 */
const DISPATCH_FILES = [
  'tools.ts', 'tools-p1.ts', 'tools-linear.ts', 'tools-jira.ts', 'tools-google.ts',
  'tools-slack.ts', 'tools-emulator.ts', 'tools-readonly.ts', 'tools-browser.ts', 'tools-computer.ts',
  'tools-t3d.ts', 'tools-t3d-input.ts',
  // W2283: remoteOf/typedArg live here — helpers must be visible across files.
  'tools-shared.ts',
]

/**
 * 源码读到、但适配器从不转发且 CLI help 不收的 (动作, 键)——逐对给理由。
 * W2184 GD4/Z3 实测：--expect-url 只出现在写/导航/对话框/鼠标类命令的 help 里
 * （back/check/clear/click/dblclick/dialog-accept/dialog-dismiss/download/drag/fill/find/
 *  focus/forward/goto/hover/inserttext/keypress/mouse 系列/reload/scroll/scrollintoview/
 *  select/select-all/type/uncheck/upload），只读/状态类命令的 help 无此选项。
 */
const EXCLUDED_READS = {
  'browser-get': { expectUrl: 'readonly get: the adapter never forwards it and orca get help has no --expect-url' },
  'browser-is': { expectUrl: 'readonly is: the adapter never forwards it and orca is help has no --expect-url' },
  'browser-snapshot': { expectUrl: 'readonly snapshot: the adapter never forwards it and orca snapshot help has no --expect-url' },
  'browser-screenshot': { expectUrl: 'readonly screenshot: the adapter never forwards it and orca screenshot help has no --expect-url' },
  'browser-full-screenshot': { expectUrl: 'readonly full-screenshot: the adapter never forwards it and orca full-screenshot help has no --expect-url' },
  'browser-console': { expectUrl: 'readonly console: the adapter never forwards it and orca console help has no --expect-url' },
  'browser-wait': { expectUrl: 'readonly wait: the adapter never forwards it and orca wait help has no --expect-url' },
  'browser-highlight': { expectUrl: 'highlight: the adapter never forwards it and orca highlight help has no --expect-url' },
  'browser-viewport': { expectUrl: 'viewport: the adapter never forwards it and orca viewport help has no --expect-url' },
  'browser-set-device': { expectUrl: 'set-device: the adapter never forwards it and orca set_device help has no --expect-url' },
  'browser-set-media': { expectUrl: 'set-media: the adapter never forwards it and orca set_media help has no --expect-url' },
  'browser-set-offline': { expectUrl: 'set-offline: the adapter never forwards it and orca set_offline help has no --expect-url' },
  'browser-geolocation': { expectUrl: 'geolocation: the adapter never forwards it and orca geolocation help has no --expect-url' },
}

/** 去掉行注释与块注释（防止注释里的示例文本被当成读取）。 */
function stripComments(text) {
  return text.replace(/\/\*[^]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1')
}

/** 提取一个函数的完整文本（花括号配平；跳过返回类型的花括号组，取真正的函数体）。 */
function extractFunction(source, defIndex) {
  let i = source.indexOf('{', defIndex)
  while (i >= 0) {
    let depth = 0
    let end = -1
    for (let j = i; j < source.length; j++) {
      if (source[j] === '{') depth++
      else if (source[j] === '}') {
        depth--
        if (depth === 0) { end = j; break }
      }
    }
    if (end < 0) return ''
    // 若这组花括号后面紧跟又一个 '{'，说明它只是返回类型标注（TS），函数体在其后
    let k = end + 1
    while (k < source.length && /\s/.test(source[k])) k++
    if (source[k] === '{') { i = k; continue }
    return source.slice(defIndex, end + 1)
  }
  return ''
}

/** 从一段（已去注释的）文本里收集 args 读取键。 */
function collectReads(text, helpers, into, depth = 0) {
  if (depth > 8) return
  for (const m of text.matchAll(/\bargs\.([A-Za-z_$][\w$]*)/g)) {
    if (m[1] !== 'action') into.add(m[1])
  }
  for (const m of text.matchAll(/\bargs\[\s*'([^']+)'\s*\]/g)) {
    if (m[1] !== 'action') into.add(m[1])
  }
  for (const m of text.matchAll(/requiredString\(\s*args\s*,\s*'([^']+)'\s*\)/g)) into.add(m[1])
  // W2187 建议3：typedArg(args, 'X', …) 也是参数读取（oneOf 键按动作分支校验）
  for (const m of text.matchAll(/typedArg(?:<[^>]*>)?\(\s*args\s*,\s*'([^']+)'\s*,/g)) into.add(m[1])
  // helper 调用展开：name(...) 的实参表里出现 args，且 name 是本仓的 args 读取型 helper
  for (const m of text.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(([^()]*)\)/g)) {
    const name = m[1]
    if (name === 'requiredString') continue // 已由专用模式处理
    if (!helpers.has(name)) continue
    if (!/\bargs\b/.test(m[2])) continue
    collectReads(helpers.get(name), helpers, into, depth + 1)
  }
}

/** 解析一个文件的 helper 表 + case 块。helpers 可由外部合并（跨文件 helper 可见）。 */
function parseDispatchFile(src, externalHelpers) {
  const helpers = new Map()
  const fnRe = /(?:export\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/g
  for (const m of src.matchAll(fnRe)) {
    if (!/\bargs\b/.test(m[2])) continue
    helpers.set(m[1], stripComments(extractFunction(src, m.index)))
  }
  if (externalHelpers) for (const [n, b] of externalHelpers) if (!helpers.has(n)) helpers.set(n, b)
  const cases = new Map() // action -> Set(keys)
  const lines = src.split('\n')
  let keys = null
  for (const line of lines) {
    const cm = line.match(/^\s*case '([^']+)':/)
    const isDefault = /^\s*default:/.test(line)
    if (cm || isDefault) {
      keys = cm ? new Set() : null
      if (cm) cases.set(cm[1], keys)
      continue
    }
    if (!keys) continue
    collectReads(stripComments(line), helpers, keys, 0)
  }
  return { helpers, cases }
}

/** W2283：case 块扫描使用合并后的全局 helper 表。 */
function parseDispatchFileWithHelpers(src, globalHelpers) {
  const own = parseDispatchFile(src)
  return parseDispatchFile(src, globalHelpers)
}

/** 主入口：从 src/ 重放整张表。返回 { table, excluded, order }。 */
export function buildActionKeys(srcDir = path.join(ROOT, 'src')) {
  // HUB_ACTIONS 顺序（tools-actions.ts）
  const actionsSrc = fs.readFileSync(path.join(srcDir, 'tools-actions.ts'), 'utf8')
  const hubMatch = actionsSrc.match(/export const HUB_ACTIONS\s*=\s*\[([^]*?)\] as const/)
  if (!hubMatch) throw new Error('HUB_ACTIONS not found in tools-actions.ts')
  const order = [...hubMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1])

  // W2283: helpers are global across the scanned files (remoteOf lives in
  // tools-shared.ts but is called from every dispatch file's case blocks).
  const mergedHelpers = new Map()
  const sources = new Map()
  for (const file of DISPATCH_FILES) {
    const src = fs.readFileSync(path.join(srcDir, file), 'utf8')
    sources.set(file, src)
    const { helpers } = parseDispatchFile(src)
    for (const [name, body] of helpers) if (!mergedHelpers.has(name)) mergedHelpers.set(name, body)
  }
  const table = new Map()
  const excluded = []
  for (const file of DISPATCH_FILES) {
    const src = sources.get(file)
    const { cases } = parseDispatchFileWithHelpers(src, mergedHelpers)
    for (const [action, keys] of cases) {
      const list = [...keys].sort()
      const drops = EXCLUDED_READS[action]
      if (drops) {
        for (const [key, reason] of Object.entries(drops)) {
          const i = list.indexOf(key)
          if (i >= 0) { list.splice(i, 1); excluded.push({ action, key, reason }) }
        }
      }
      table.set(action, list)
    }
  }
  const missing = order.filter((a) => !table.has(a))
  if (missing.length > 0) throw new Error('actions without a case block: ' + missing.join(', '))
  const extra = [...table.keys()].filter((a) => !order.includes(a))
  if (extra.length > 0) throw new Error('case blocks that are not HUB_ACTIONS: ' + extra.join(', '))
  const ordered = new Map(order.map((a) => [a, table.get(a)]))
  return { table: ordered, excluded, order }
}

/** 渲染成 tools-action-keys.ts 的文件内容。 */
export function renderActionKeys({ table, excluded }) {
  const out = []
  out.push('/**')
  out.push(' * W2177 建议3 / W2185 建议3：每个动作实际读取的参数键——由 scripts/gen-action-keys.mjs')
  out.push(' * 从 src/tools*.ts 的 case 块静态分析生成（args.X / requiredString / helper 展开）。')
  out.push(' * createOrcaHubHandler 的守卫据此显式拒绝动作不读取的键（不许静默丢弃）。')
  out.push(' * EXCLUDED_READS（源码读到但适配器不转发且 CLI help 不收的键，逐条理由在生成脚本）：')
  for (const e of excluded) out.push(' *   ' + e.action + '/' + e.key + ' — ' + e.reason)
  out.push(' * 生成口径：handler 源码为准；新增动作时重放 node scripts/gen-action-keys.mjs')
  out.push(' * 同步更新本表（全表两向测试 + 行为对照测试会盯，W2185 建议2/3）。')
  out.push(' */')
  out.push('export const PER_ACTION_KEYS: Record<string, readonly string[]> = {')
  for (const [action, keys] of table) {
    out.push('  ' + "'" + action + "'" + ': [' + keys.map((k) => "'" + k + "'").join(', ') + '],')
  }
  out.push('}')
  out.push('')
  return out.join('\n')
}

const isMain = process.argv[1] && process.argv[1].endsWith('gen-action-keys.mjs')
if (isMain) {
  const target = path.join(ROOT, 'src', 'tools-action-keys.ts')
  const rendered = renderActionKeys(buildActionKeys())
  if (process.argv.includes('--check')) {
    const current = fs.readFileSync(target, 'utf8')
    if (current !== rendered) {
      console.error('gen-action-keys --check: src/tools-action-keys.ts is STALE (rerun: node scripts/gen-action-keys.mjs)')
      const a = current.split('\n'); const b = rendered.split('\n')
      let diff = 0
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        if (a[i] !== b[i]) { console.error('  line ' + (i + 1) + ': current=' + JSON.stringify(a[i] ?? null) + ' expected=' + JSON.stringify(b[i] ?? null)); if (++diff >= 12) break }
      }
      process.exit(1)
    }
    console.log('gen-action-keys --check: src/tools-action-keys.ts matches the source analysis')
  } else {
    fs.writeFileSync(target, rendered)
    console.log('gen-action-keys: wrote ' + target + ' (' + rendered.length + ' bytes)')
  }
}
