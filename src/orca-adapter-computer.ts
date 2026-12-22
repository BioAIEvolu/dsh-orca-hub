import { OrcaAdapterBrowser } from './orca-adapter-browser.ts'
import { OrcaHubError } from './errors.ts'
import type { OrcaCall } from './orca-adapter-core.ts'

/**
 * W2154 B4-3 / W2524 T3B: computer automation surface (16 commands; flags
 * verified against Orca CLI help). Reads plain; writes are confirm-gated at the
 * tools layer and ledgered.
 * --allow-system-shortcut (hotkey/press-key) is NOT wired: it sends quit,
 * log-out or lock shortcuts the CLI refuses by default — same security-sensitive
 * class as eval/exec; the tools-layer confirm gate does not cover a machine lock.
 */
const SCREENSHOT_FORMATS: readonly string[] = ['png', 'jpeg']
const SCROLL_DIRECTIONS: readonly string[] = ['up', 'down', 'left', 'right']

function enumReject(field: string, value: string, allowed: readonly string[]): void {
  if (!allowed.includes(value)) {
    throw new OrcaHubError('invalid-argument', field + ' must be one of ' + allowed.join('|'))
  }
}

interface ComputerContext {
  windowId?: string
  windowIndex?: number
  session?: string
  worktreeSel?: string
}

/** (--window-id <id> | --window-index <n>) — exclusive, per help. */
function winFlags(input: ComputerContext): string[] {
  const hasId = input.windowId !== undefined && input.windowId !== ''
  const hasIdx = input.windowIndex !== undefined
  if (hasId && hasIdx) throw new OrcaHubError('invalid-argument', 'pass --window-id or --window-index, not both (help: [--window-id <id> | --window-index <n>])')
  if (hasId) return ['--window-id', input.windowId!]
  if (hasIdx) return ['--window-index', String(input.windowIndex)]
  return []
}

/** [--worktree <selector> | --session <id>] — exclusive, per help. */
function scopeFlags(input: ComputerContext): string[] {
  const hasWt = input.worktreeSel !== undefined && input.worktreeSel !== ''
  const hasSession = input.session !== undefined && input.session !== ''
  if (hasWt && hasSession) throw new OrcaHubError('invalid-argument', 'pass --worktree or --session, not both (help: [--worktree <selector> | --session <id>])')
  if (hasWt) return ['--worktree', input.worktreeSel!]
  if (hasSession) return ['--session', input.session!]
  return []
}

function requireApp(app: string | undefined): string {
  if (!app) throw new OrcaHubError('invalid-argument', 'computer action requires --app <name|bundle|pid:N>')
  return app
}

/** Screenshot/output flags shared by get-app-state and every write. */
function shotFlags(input: { restoreWindow?: boolean; noScreenshot?: boolean; screenshotFormat?: string; screenshotScale?: number; screenshotMaxEdge?: number }): string[] {
  const flags: string[] = []
  if (input.restoreWindow === true) flags.push('--restore-window')
  if (input.noScreenshot === true) flags.push('--no-screenshot')
  if (input.screenshotFormat !== undefined) { enumReject('computer --screenshot-format', input.screenshotFormat, SCREENSHOT_FORMATS); flags.push('--screenshot-format', input.screenshotFormat) }
  if (input.screenshotScale !== undefined) flags.push('--screenshot-scale', String(input.screenshotScale))
  if (input.screenshotMaxEdge !== undefined) flags.push('--screenshot-max-edge', String(input.screenshotMaxEdge))
  return flags
}

interface ShotContext extends ComputerContext {
  restoreWindow?: boolean
  noScreenshot?: boolean
  screenshotFormat?: string
  screenshotScale?: number
  screenshotMaxEdge?: number
}

export class OrcaAdapterComputer extends OrcaAdapterBrowser {
  // ---- reads (5, no ledger) ----

  async computerCapabilities(): Promise<OrcaCall> {
    return this.call('computer-capabilities', [])
  }

  async computerListApps(): Promise<OrcaCall> {
    return this.call('computer-list-apps', [])
  }

  async computerListWindows(input: { app: string }): Promise<OrcaCall> {
    return this.call('computer-list-windows', ['--app', requireApp(input.app)])
  }

  async computerGetAppState(input: { app: string; elementIndex?: number; query?: string; maxElements?: number } & ShotContext): Promise<OrcaCall> {
    const flags: string[] = ['--app', requireApp(input.app), ...winFlags(input), ...scopeFlags(input)]
    if (input.elementIndex !== undefined) flags.push('--element-index', String(input.elementIndex))
    if (input.query) flags.push('--query', input.query)
    if (input.maxElements !== undefined) flags.push('--max-elements', String(input.maxElements))
    return this.call('computer-get-app-state', [...flags, ...shotFlags(input)])
  }

  async computerWait(input: { app: string; text?: string; enabled?: string; windowTitle?: string; timeoutMs?: number } & ComputerContext): Promise<OrcaCall> {
    const conditions = [input.text, input.enabled, input.windowTitle].filter((c) => c !== undefined && c !== '')
    if (conditions.length !== 1) {
      throw new OrcaHubError('invalid-argument', 'computer-wait requires exactly one of --text <text> | --enabled <text> | --window-title <text>')
    }
    const flags: string[] = ['--app', requireApp(input.app)]
    if (input.text) flags.push('--text', input.text)
    else if (input.enabled) flags.push('--enabled', input.enabled)
    else flags.push('--window-title', input.windowTitle!)
    if (input.timeoutMs !== undefined) flags.push('--timeout', String(input.timeoutMs))
    return this.call('computer-wait', [...flags, ...winFlags(input), ...scopeFlags(input)])
  }

  // ---- writes (10, confirm-gated at tools, ledgered in hub) ----

  async computerLaunchApp(input: { app: string; activate?: boolean }): Promise<OrcaCall> {
    const raw = requireApp(input.app)
    // W2165 建议1：黑名单换白名单——允许字母（\p{L}，含本地化应用名）、数字（\p{N}）、
    // 空格、点、横线、下划线、加号、和号；其余一律拒绝。白名单一次性覆盖此前全部黑名单子句：
    // 控制字符（U+0000–001F/U+007F/U+0080–009F，NUL 最优先）、零宽与格式字符
    // （U+034F/U+061C/U+180E/U+2066–2069/U+3164/U+FFA0/U+E0001 及 W2163 的零宽区间）、
    // 路径语法（斜杠、盘符冒号、ADS ::$DATA——冒号与斜杠都不在白名单内；pid:N 属
    // list-windows/get-app-state 的进程引用语法，对启动无意义）。
    // **白名单检查跑在 trim 之前的原始值上**——JS trim 会剥掉尾部 U+FEFF/U+2000–200A/
    // U+3000 等宽空白，「app\ufeff」trim 后变成 'app' 直通（W2165 实测存在的绕过）；
    // 原始值先过白名单，再发清理后的值。
    if (!/^[\p{L}\p{N} .\-_+&]+$/u.test(raw)) {
      throw new OrcaHubError('invalid-argument', 'computer-launch-app accepts app names made of letters, digits, spaces and .-_+& only — control/format/invisible characters and path syntax (slashes, drive prefixes, ADS like cmd.exe::$DATA) are refused; launch by name or bundle id instead')
    }
    // W2167 建议1：Hangul 字母部件整块排除（不按码点枚举）——Jungseong/Jongseong
    // U+1160–11FF、Jamo Extended-A/B U+D7B0–D7FF、CHOSEONG FILLER U+115F、
    // HANGUL FILLER U+3164、HALFWIDTH FILLER U+FFA0——这些类目是 Lo/Lm，
    // \p{L} 白名单挡不住，但渲染全为空白，是经典隐形绕过字符；显式排除。
    if (/[\u115F\u1160-\u11FF\uD7B0-\uD7FF\u3164\uFFA0]/.test(raw)) {
      throw new OrcaHubError('invalid-argument', 'computer-launch-app refuses values containing Hangul filler/jamo characters (U+115F/U+1160-11FF/U+D7B0-D7FF/U+3164/U+FFA0) — launch an app by name or bundle id instead')
    }
    // 全空白值在 tools 层被 requiredString(args,'app') 先拦（'action requires app'），
    // 这里不再重复检查（W2167：不可达分支删除）。
    const app = raw.trim()
    // W2161 建议1：尾部带点的写法（cmd.exe.）——白名单不区分名字语义，
    // Windows 会剥掉尾部点，仍指向同一可执行文件；单独保留此检查。
    if (app.endsWith('.')) {
      throw new OrcaHubError('invalid-argument', 'computer-launch-app refuses values ending with "." (cmd.exe. style evasion) — launch an app by name or bundle id instead')
    }
    // W2159 建议3（W2161 建议3 扩名单）：裸可执行文件名（不带路径分隔符的
    // cmd.exe/powershell.exe/evil.lnk/script.py/app.js 等）在 Windows 上会被 PATH
    // 或 ShellExecute 解析成程序/脚本——与 path 形态同类的任意程序执行入口。
    // 按扩展名拒绝比逐名维护黑名单稳定；bundle id 含点但不会以这些扩展名结尾，
    // name/bundle 放行不受影响（以 .com/.bat 结尾的非可执行名会被误拒，真实应用名极少如此）。
    if (/\.(exe|bat|cmd|com|ps1|psm1|scr|vbs|msi|hta|cpl|msc|wsf|jar|lnk|py|pyw|js|jse|sct|reg|msp)$/i.test(app)) {
      throw new OrcaHubError('invalid-argument', 'computer-launch-app refuses bare executable file names (cmd.exe, powershell.exe, evil.lnk, script.py, ...) — launch an app by name or bundle id instead')
    }
    const flags: string[] = [app]
    if (input.activate === true) flags.push('--activate')
    return this.call('computer-launch-app', flags)
  }

  /** (--element-index <n> | --x <x> --y <y>) — exclusive, per help. */
  private clickTarget(input: { elementIndex?: number; x?: number; y?: number }): string[] {
    const hasEl = input.elementIndex !== undefined
    const hasXY = input.x !== undefined && input.y !== undefined
    if (hasEl === hasXY) {
      throw new OrcaHubError('invalid-argument', 'computer click/scroll requires exactly one of --element-index <n> or --x <x> --y <y>')
    }
    if (input.x !== undefined && input.y === undefined) throw new OrcaHubError('invalid-argument', 'coordinates need --x and --y together')
    return hasEl ? ['--element-index', String(input.elementIndex)] : ['--x', String(input.x), '--y', String(input.y)]
  }

  async computerClick(input: { app: string; elementIndex?: number; x?: number; y?: number; clickCount?: number; button?: string; modifiers?: string; fullTree?: boolean } & ShotContext): Promise<OrcaCall> {
    const flags: string[] = ['--app', requireApp(input.app), ...this.clickTarget(input)]
    if (input.clickCount !== undefined) flags.push('--click-count', String(input.clickCount))
    if (input.button !== undefined) { enumReject('computer click --mouse-button', input.button, ['left', 'right', 'middle']); flags.push('--mouse-button', input.button) }
    if (input.modifiers) flags.push('--modifiers', input.modifiers)
    if (input.fullTree === true) flags.push('--full-tree')
    return this.call('computer-click', [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)])
  }

  /** (--text <text> | --text-stdin) — W2133 rule: only swap the flag when stdin is actually sent. */
  private computerTextFlags(text: string, field: string): { flags: string[]; stdin?: string } {
    if (!text) throw new OrcaHubError('invalid-argument', field + ' requires --text <text>')
    if (text.length > 8_000) return { flags: ['--text-stdin'], stdin: text }
    return { flags: ['--text', text] }
  }

  private valueFlags(value: string): { flags: string[]; stdin?: string } {
    if (!value) throw new OrcaHubError('invalid-argument', 'computer-set-value requires --value <text>')
    if (value.length > 8_000) return { flags: ['--value-stdin'], stdin: value }
    return { flags: ['--value', value] }
  }

  async computerTypeText(input: { app: string; text: string; elementIndex?: number; fullTree?: boolean } & ShotContext): Promise<OrcaCall> {
    const { flags: tf, stdin } = this.computerTextFlags(input.text, 'computer-type-text')
    const flags: string[] = ['--app', requireApp(input.app), ...tf]
    if (input.elementIndex !== undefined) flags.push('--element-index', String(input.elementIndex))
    if (input.fullTree === true) flags.push('--full-tree')
    return this.call('computer-type-text', [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)], stdin !== undefined ? { stdin } : {})
  }

  async computerPasteText(input: { app: string; text: string; fullTree?: boolean } & ShotContext): Promise<OrcaCall> {
    const { flags: tf, stdin } = this.computerTextFlags(input.text, 'computer-paste-text')
    const flags: string[] = ['--app', requireApp(input.app), ...tf]
    if (input.fullTree === true) flags.push('--full-tree')
    return this.call('computer-paste-text', [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)], stdin !== undefined ? { stdin } : {})
  }

  async computerHotkey(input: { app: string; key: string; fullTree?: boolean } & ShotContext): Promise<OrcaCall> {
    if (!input.key) throw new OrcaHubError('invalid-argument', 'computer-hotkey requires --key <key-combo>')
    const flags: string[] = ['--app', requireApp(input.app), '--key', input.key]
    if (input.fullTree === true) flags.push('--full-tree')
    // 裁剪记录：--allow-system-shortcut 未接——quit/注销/锁屏类系统快捷键默认被 CLI 拒，
    // 工具面不放行（confirm 闸不覆盖锁机类操作）；与安全敏感面同口径。
    return this.call('computer-hotkey', [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)])
  }

  async computerPressKey(input: { app: string; key: string; fullTree?: boolean } & ShotContext): Promise<OrcaCall> {
    if (!input.key) throw new OrcaHubError('invalid-argument', 'computer-press-key requires --key <key>')
    const flags: string[] = ['--app', requireApp(input.app), '--key', input.key]
    if (input.fullTree === true) flags.push('--full-tree')
    return this.call('computer-press-key', [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)])
  }

  async computerSetValue(input: { app: string; elementIndex?: number; value: string; fullTree?: boolean } & ShotContext): Promise<OrcaCall> {
    if (input.elementIndex === undefined) throw new OrcaHubError('invalid-argument', 'computer-set-value requires --element-index <n>')
    const { flags: vf, stdin } = this.valueFlags(input.value)
    const flags: string[] = ['--app', requireApp(input.app), '--element-index', String(input.elementIndex), ...vf]
    if (input.fullTree === true) flags.push('--full-tree')
    return this.call('computer-set-value', [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)], stdin !== undefined ? { stdin } : {})
  }

  async computerPerformSecondaryAction(input: { app: string; elementIndex?: number; action: string; fullTree?: boolean } & ShotContext): Promise<OrcaCall> {
    if (input.elementIndex === undefined) throw new OrcaHubError('invalid-argument', 'computer-perform-secondary-action requires --element-index <n>')
    if (!input.action) throw new OrcaHubError('invalid-argument', 'computer-perform-secondary-action requires --action <name>')
    const flags: string[] = ['--app', requireApp(input.app), '--element-index', String(input.elementIndex), '--action', input.action]
    if (input.fullTree === true) flags.push('--full-tree')
    return this.call('computer-perform-secondary-action', [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)])
  }

  /** (--from-element-index <n> --to-element-index <n> | --from-x --from-y --to-x --to-y) — exclusive forms. */
  private dragFlags(input: { fromElementIndex?: number; toElementIndex?: number; fromX?: number; fromY?: number; toX?: number; toY?: number }): string[] {
    const hasEl = input.fromElementIndex !== undefined || input.toElementIndex !== undefined
    const hasXY = input.fromX !== undefined || input.fromY !== undefined || input.toX !== undefined || input.toY !== undefined
    if (hasEl && hasXY) throw new OrcaHubError('invalid-argument', 'computer-drag takes element indices or coordinates, not both')
    if (hasEl) {
      if (input.fromElementIndex === undefined || input.toElementIndex === undefined) {
        throw new OrcaHubError('invalid-argument', 'computer-drag element form needs --from-element-index and --to-element-index together')
      }
      return ['--from-element-index', String(input.fromElementIndex), '--to-element-index', String(input.toElementIndex)]
    }
    if (input.fromX === undefined || input.fromY === undefined || input.toX === undefined || input.toY === undefined) {
      throw new OrcaHubError('invalid-argument', 'computer-drag coordinate form needs --from-x --from-y --to-x --to-y together')
    }
    return ['--from-x', String(input.fromX), '--from-y', String(input.fromY), '--to-x', String(input.toX), '--to-y', String(input.toY)]
  }

  async computerDrag(input: { app: string; fromElementIndex?: number; toElementIndex?: number; fromX?: number; fromY?: number; toX?: number; toY?: number; fullTree?: boolean } & ShotContext): Promise<OrcaCall> {
    const flags: string[] = ['--app', requireApp(input.app), ...this.dragFlags(input)]
    if (input.fullTree === true) flags.push('--full-tree')
    return this.call('computer-drag', [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)])
  }

  async computerScroll(input: { app: string; elementIndex?: number; x?: number; y?: number; direction: string; pages?: number; fullTree?: boolean } & ShotContext): Promise<OrcaCall> {
    if (!input.direction) throw new OrcaHubError('invalid-argument', 'computer-scroll requires --direction <up|down|left|right>')
    enumReject('computer-scroll --direction', input.direction, SCROLL_DIRECTIONS)
    const flags: string[] = ['--app', requireApp(input.app), ...this.clickTarget(input), '--direction', input.direction]
    if (input.pages !== undefined) flags.push('--pages', String(input.pages))
    if (input.fullTree === true) flags.push('--full-tree')
    return this.call('computer-scroll', [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)])
  }

  async computerPermissions(input: { id?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (input.id !== undefined && input.id !== 'accessibility' && input.id !== 'screenshots') {
      throw new OrcaHubError('invalid-argument', 'computer-permissions id must be accessibility or screenshots')
    }
    const flags: string[] = input.id === undefined ? [] : ['--id', input.id]
    flags.push(...this.remoteTargetFlags(input))
    return this.call('computer-permissions', flags)
  }
}
