import { OrcaAdapterReadonly } from './orca-adapter-readonly.ts'
import { OrcaHubError, redactDeep } from './errors.ts'
import type { OrcaCall, OrcaVerb } from './orca-adapter-core.ts'

/**
 * W2147 B4: top-level browser automation surface (44 commands; legacy flags
 * verified against archived 1.4.312 help, storage-local-clear against 1.4.315). Reads plain; writes (click/type/
 * navigate/download/tab ops/state toggles) confirm-gated at the tools layer and
 * ledgered. Security-sensitive paths are NOT wired and stay that way until a
 * dedicated gate design exists: eval/exec, cookie read, storage
 * read/write/clear, network controls beyond confirm-gated intercept-enable,
 * and wait --fn (page-context JS).
 */
const SCREENSHOT_FORMATS: readonly string[] = ['png', 'jpeg']
const WAIT_STATES: readonly string[] = ['hidden', 'visible']
const WAIT_LOADS: readonly string[] = ['load', 'domcontentloaded', 'networkidle']
const SCROLL_DIRECTIONS: readonly string[] = ['up', 'down', 'left', 'right']
const COLOR_SCHEMES: readonly string[] = ['dark', 'light']
const REDUCED_MOTION: readonly string[] = ['reduce', 'no-preference']
const TAB_SPLITS: readonly string[] = ['right', 'left', 'down', 'up']
const OFFLINE_STATES: readonly string[] = ['on', 'off']

function redactInterceptListResult(value: unknown): unknown {
  const redacted = redactDeep(value)
  if (Array.isArray(redacted)) return redacted.map(redactInterceptListResult)
  if (redacted !== null && typeof redacted === 'object') return Object.fromEntries(Object.entries(redacted).map(([key, child]) => [key, /header|authorization|cookie|token|api[-_]?key|pass(word)?|secret|body|payload|post[-_]?data|request[-_]?data|response[-_]?data/i.test(key) ? '[REDACTED]' : redactInterceptListResult(child)]))
  return redacted
}

interface BrowserContext {
  worktreeSel?: string
  pageId?: string
  expectUrl?: string
}

function enumReject(field: string, value: string, allowed: readonly string[]): void {
  if (!allowed.includes(value)) {
    throw new OrcaHubError('invalid-argument', field + ' must be one of ' + allowed.join('|'))
  }
}

/** W2150 建议1：导航 URL 协议白名单——只放行 http/https，javascript:/data:/file: 等
 * 一律拒绝（导航到脚本/内联文档是注入面；CLI 对这些 scheme 的真实行为待证，先 fail closed）。 */
function requireHttpUrl(field: string, url: string): void {
  if (!/^https?:\/\//i.test(url)) {
    throw new OrcaHubError('invalid-argument', field + ' only accepts http:// or https:// URLs (javascript:/data:/file: etc. are refused)')
  }
}

export class OrcaAdapterBrowser extends OrcaAdapterReadonly {
  private ctx(input: BrowserContext): string[] {
    const flags: string[] = []
    if (input.worktreeSel) flags.push('--worktree', input.worktreeSel)
    if (input.pageId) flags.push('--page', input.pageId)
    return flags
  }

  private expectUrl(input: BrowserContext): string[] {
    return input.expectUrl ? ['--expect-url', input.expectUrl] : []
  }

  /** (--element <ref|selector> | --selector <css|xpath>) — exclusive, per help. */
  private elem(input: { element?: string; selector?: string }, required: boolean): string[] {
    const el = input.element !== undefined && input.element !== ''
    const sel = input.selector !== undefined && input.selector !== ''
    if (required && !el && !sel) {
      throw new OrcaHubError('invalid-argument', 'browser action requires --element <ref|selector> or --selector <css|xpath>')
    }
    if (el && sel) {
      throw new OrcaHubError('invalid-argument', 'pass --element or --selector, not both (help: (--element <ref|selector> | --selector <css|xpath>))')
    }
    return el ? ['--element', input.element!] : sel ? ['--selector', input.selector!] : []
  }

  // ---- reads (11) ----

  async browserGet(input: { what: string; element?: string; selector?: string } & BrowserContext): Promise<OrcaCall> {
    if (!input.what) throw new OrcaHubError('invalid-argument', 'browser-get requires --what <property>')
    return this.call('browser-get', ['--what', input.what, ...this.elem(input, false), ...this.ctx(input)])
  }

  async browserIs(input: { what: string; element?: string; selector?: string } & BrowserContext): Promise<OrcaCall> {
    if (!input.what) throw new OrcaHubError('invalid-argument', 'browser-is requires --what <state>')
    return this.call('browser-is', ['--what', input.what, ...this.elem(input, true), ...this.ctx(input)])
  }

  async browserSnapshot(input: { interactive?: boolean; compact?: boolean; depth?: number; selector?: string; urls?: boolean; delta?: boolean; full?: boolean } & BrowserContext): Promise<OrcaCall> {
    if (input.delta === true && input.full === true) {
      throw new OrcaHubError('invalid-argument', 'browser-snapshot --delta and --full are exclusive (help: [--delta | --full])')
    }
    const flags: string[] = []
    if (input.interactive === true) flags.push('--interactive')
    if (input.compact === true) flags.push('--compact')
    if (input.depth !== undefined) flags.push('--depth', String(input.depth))
    if (input.selector) flags.push('--selector', input.selector)
    if (input.urls === true) flags.push('--urls')
    if (input.delta === true) flags.push('--delta')
    if (input.full === true) flags.push('--full')
    return this.call('browser-snapshot', [...flags, ...this.ctx(input)])
  }

  private screenshotFormat(format?: string): string[] {
    if (format === undefined) return []
    enumReject('browser screenshot --format', format, SCREENSHOT_FORMATS)
    return ['--format', format]
  }

  async browserScreenshot(input: { format?: string; ifChanged?: boolean; annotate?: boolean } & BrowserContext): Promise<OrcaCall> {
    const flags: string[] = [...this.screenshotFormat(input.format)]
    if (input.ifChanged === true) flags.push('--if-changed')
    if (input.annotate === true) flags.push('--annotate')
    return this.call('browser-screenshot', [...flags, ...this.ctx(input)])
  }

  async browserFullScreenshot(input: { format?: string } & BrowserContext): Promise<OrcaCall> {
    return this.call('browser-full-screenshot', [...this.screenshotFormat(input.format), ...this.ctx(input)])
  }

  async browserConsole(input: { limit?: number } & BrowserContext): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    return this.call('browser-console', [...flags, ...this.ctx(input)])
  }

  async browserWait(input: { selector?: string; timeoutMs?: number; text?: string; url?: string; load?: string; state?: string } & BrowserContext): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.selector) flags.push('--selector', input.selector)
    if (input.timeoutMs !== undefined) flags.push('--timeout', String(input.timeoutMs))
    if (input.text) flags.push('--text', input.text)
    if (input.url) flags.push('--url', input.url)
    if (input.load !== undefined) { enumReject('browser-wait --load', input.load, WAIT_LOADS); flags.push('--load', input.load) }
    if (input.state !== undefined) { enumReject('browser-wait --state', input.state, WAIT_STATES); flags.push('--state', input.state) }
    // 裁剪记录：--fn <js> 未接——页面内执行 JS 与 eval 同类，留安全开关设计。
    return this.call('browser-wait', [...flags, ...this.ctx(input)])
  }

  async browserTabList(input: { showProfile?: boolean } & Pick<BrowserContext, 'worktreeSel'> = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.showProfile === true) flags.push('--show-profile')
    if (input.worktreeSel) flags.push('--worktree', input.worktreeSel)
    return this.call('browser-tab-list', flags)
  }

  async browserTabCurrent(input: Pick<BrowserContext, 'worktreeSel'> = {}): Promise<OrcaCall> {
    return this.call('browser-tab-current', input.worktreeSel ? ['--worktree', input.worktreeSel] : [])
  }

  async browserTabShow(input: { pageId: string; worktreeSel?: string }): Promise<OrcaCall> {
    if (!input.pageId) throw new OrcaHubError('invalid-argument', 'browser-tab-show requires --page <id>')
    return this.call('browser-tab-show', ['--page', input.pageId, ...(input.worktreeSel ? ['--worktree', input.worktreeSel] : [])])
  }

  async browserTabAnnotations(input: { pageId?: string; worktreeSel?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.pageId) flags.push('--page', input.pageId)
    if (input.worktreeSel) flags.push('--worktree', input.worktreeSel)
    return this.call('browser-tab-annotations', flags)
  }

  // ---- writes (32) — confirm-gated at the tools layer, ledgered in the hub ----

  private navTarget(target: OrcaVerb, flags: string[]): Promise<OrcaCall> {
    return this.call(target, flags)
  }

  async browserClick(input: { element?: string; selector?: string } & BrowserContext): Promise<OrcaCall> {
    return this.navTarget('browser-click', [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserDblclick(input: { element?: string; selector?: string } & BrowserContext): Promise<OrcaCall> {
    return this.navTarget('browser-dblclick', [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserCheck(input: { element?: string; selector?: string } & BrowserContext): Promise<OrcaCall> {
    return this.navTarget('browser-check', [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserUncheck(input: { element?: string; selector?: string } & BrowserContext): Promise<OrcaCall> {
    return this.navTarget('browser-uncheck', [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserFill(input: { element?: string; selector?: string; value: string } & BrowserContext): Promise<OrcaCall> {
    if (input.value === undefined || input.value === '') throw new OrcaHubError('invalid-argument', 'browser-fill requires --value <text>')
    if (input.value.length > 8_000) {
      // W2133 规则：仅实际发送 stdin 时才换 flag；--value-stdin 丢弃一个尾换行（help）。
      return this.call('browser-fill', [...this.elem(input, true), '--value-stdin', ...this.expectUrl(input), ...this.ctx(input)], { stdin: input.value })
    }
    return this.navTarget('browser-fill', [...this.elem(input, true), '--value', input.value, ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserClear(input: { element?: string; selector?: string } & BrowserContext): Promise<OrcaCall> {
    return this.navTarget('browser-clear', [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserType(input: { input: string } & BrowserContext): Promise<OrcaCall> {
    if (!input.input) throw new OrcaHubError('invalid-argument', 'browser-type requires --input <text>')
    // help 无 stdin 形态：长文本留在 argv，由 adapter 的 30K argv 预检兜底。
    return this.navTarget('browser-type', ['--input', input.input, ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserInsertText(input: { text: string } & BrowserContext): Promise<OrcaCall> {
    if (!input.text) throw new OrcaHubError('invalid-argument', 'browser-inserttext requires --text <text>')
    return this.navTarget('browser-inserttext', ['--text', input.text, ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserKeypress(input: { key: string } & BrowserContext): Promise<OrcaCall> {
    if (!input.key) throw new OrcaHubError('invalid-argument', 'browser-keypress requires --key <name>')
    return this.navTarget('browser-keypress', ['--key', input.key, ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserHover(input: { element?: string; selector?: string } & BrowserContext): Promise<OrcaCall> {
    return this.navTarget('browser-hover', [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserFocus(input: { element?: string; selector?: string } & BrowserContext): Promise<OrcaCall> {
    return this.navTarget('browser-focus', [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserHighlight(input: { selector: string } & BrowserContext): Promise<OrcaCall> {
    if (!input.selector) throw new OrcaHubError('invalid-argument', 'browser-highlight requires --selector <ref|css>')
    return this.navTarget('browser-highlight', ['--selector', input.selector, ...this.ctx(input)])
  }

  async browserSelect(input: { element?: string; selector?: string; value: string } & BrowserContext): Promise<OrcaCall> {
    if (input.value === undefined || input.value === '') throw new OrcaHubError('invalid-argument', 'browser-select requires --value <value>')
    return this.navTarget('browser-select', [...this.elem(input, true), '--value', input.value, ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserSelectAll(input: { element?: string; selector?: string } & BrowserContext): Promise<OrcaCall> {
    return this.navTarget('browser-select-all', [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserDrag(input: { from: string; to: string } & BrowserContext): Promise<OrcaCall> {
    if (!input.from || !input.to) throw new OrcaHubError('invalid-argument', 'browser-drag requires --from and --to')
    return this.navTarget('browser-drag', ['--from', input.from, '--to', input.to, ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserScroll(input: { direction: string; amount?: number } & BrowserContext): Promise<OrcaCall> {
    if (!input.direction) throw new OrcaHubError('invalid-argument', 'browser-scroll requires --direction <up|down>')
    enumReject('browser-scroll --direction', input.direction, SCROLL_DIRECTIONS)
    const flags: string[] = ['--direction', input.direction]
    if (input.amount !== undefined) flags.push('--amount', String(input.amount))
    return this.navTarget('browser-scroll', [...flags, ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserScrollIntoView(input: { element?: string; selector?: string } & BrowserContext): Promise<OrcaCall> {
    return this.navTarget('browser-scrollintoview', [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserBack(input: BrowserContext = {}): Promise<OrcaCall> {
    return this.navTarget('browser-back', [...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserForward(input: BrowserContext = {}): Promise<OrcaCall> {
    return this.navTarget('browser-forward', [...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserGoto(input: { url: string } & BrowserContext): Promise<OrcaCall> {
    if (!input.url) throw new OrcaHubError('invalid-argument', 'browser-goto requires --url <url>')
    requireHttpUrl('browser-goto --url', input.url)
    return this.navTarget('browser-goto', ['--url', input.url, ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserDownload(input: { selector: string; path: string } & BrowserContext): Promise<OrcaCall> {
    if (!input.selector) throw new OrcaHubError('invalid-argument', 'browser-download requires --selector <ref>')
    if (!input.path) throw new OrcaHubError('invalid-argument', 'browser-download requires --path <path>')
    return this.navTarget('browser-download', ['--selector', input.selector, '--path', input.path, ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserUpload(input: { element?: string; selector?: string; files: string } & BrowserContext): Promise<OrcaCall> {
    if (!input.files) throw new OrcaHubError('invalid-argument', 'browser-upload requires --files <path,...>')
    return this.navTarget('browser-upload', [...this.elem(input, true), '--files', input.files, ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserViewport(input: { width?: number; height?: number; scale?: number; mobile?: boolean; reset?: boolean } & BrowserContext): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.reset === true) {
      if (input.width !== undefined || input.height !== undefined) {
        throw new OrcaHubError('invalid-argument', 'browser-viewport --reset excludes --width/--height (help: (--width <w> --height <h> ... | --reset))')
      }
      flags.push('--reset')
    } else {
      if (input.width === undefined || input.height === undefined) {
        throw new OrcaHubError('invalid-argument', 'browser-viewport requires --width and --height, or reset:true (help: (--width <w> --height <h> | --reset))')
      }
      flags.push('--width', String(input.width), '--height', String(input.height))
      if (input.scale !== undefined) flags.push('--scale', String(input.scale))
      if (input.mobile === true) flags.push('--mobile')
    }
    return this.navTarget('browser-viewport', [...flags, ...this.ctx(input)])
  }

  async browserSetDevice(input: { name: string } & BrowserContext): Promise<OrcaCall> {
    if (!input.name) throw new OrcaHubError('invalid-argument', 'browser-set-device requires --name <device>')
    return this.call('browser-set-device', ['--name', input.name, ...this.ctx(input)])
  }

  async browserSetMedia(input: { colorScheme?: string; reducedMotion?: string } & BrowserContext): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.colorScheme !== undefined) { enumReject('browser-set-media --color-scheme', input.colorScheme, COLOR_SCHEMES); flags.push('--color-scheme', input.colorScheme) }
    if (input.reducedMotion !== undefined) { enumReject('browser-set-media --reduced-motion', input.reducedMotion, REDUCED_MOTION); flags.push('--reduced-motion', input.reducedMotion) }
    return this.call('browser-set-media', [...flags, ...this.ctx(input)])
  }

  async browserSetOffline(input: { state?: string } & BrowserContext): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.state !== undefined) { enumReject('browser-set-offline --state', input.state, OFFLINE_STATES); flags.push('--state', input.state) }
    return this.call('browser-set-offline', [...flags, ...this.ctx(input)])
  }

  async browserCaptureStart(input: Pick<BrowserContext, 'worktreeSel'> = {}): Promise<OrcaCall> {
    return this.call('browser-capture-start', input.worktreeSel ? ['--worktree', input.worktreeSel] : [])
  }

  async browserCaptureStop(input: Pick<BrowserContext, 'worktreeSel'> = {}): Promise<OrcaCall> {
    return this.call('browser-capture-stop', input.worktreeSel ? ['--worktree', input.worktreeSel] : [])
  }

  async browserTabCreate(input: { url?: string; browserProfile?: string; split?: string; headless?: boolean; focus?: boolean; worktreeSel?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.url !== undefined) {
      requireHttpUrl('browser-tab-create --url', input.url)
      flags.push('--url', input.url)
    }
    if (input.browserProfile) flags.push('--profile', input.browserProfile)
    if (input.split !== undefined) { enumReject('browser-tab-create --split', input.split, TAB_SPLITS); flags.push('--split', input.split) }
    if (input.headless === true) flags.push('--headless')
    if (input.focus === true) flags.push('--focus')
    if (input.worktreeSel) flags.push('--worktree', input.worktreeSel)
    return this.call('browser-tab-create', flags)
  }

  async browserTabClose(input: { index?: number; worktreeSel?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.index !== undefined) flags.push('--index', String(input.index))
    if (input.worktreeSel) flags.push('--worktree', input.worktreeSel)
    return this.call('browser-tab-close', flags)
  }

  async browserTabSwitch(input: { index?: number; pageId?: string; focus?: boolean; worktreeSel?: string } = {}): Promise<OrcaCall> {
    const hasIndex = input.index !== undefined
    const hasPage = input.pageId !== undefined && input.pageId !== ''
    if (hasIndex === hasPage) {
      throw new OrcaHubError('invalid-argument', 'browser-tab-switch requires exactly one of --index <n> or --page <id> (help: (--index <n> | --page <id>))')
    }
    const flags: string[] = hasIndex ? ['--index', String(input.index)] : ['--page', input.pageId!]
    if (input.focus === true) flags.push('--focus')
    if (input.worktreeSel) flags.push('--worktree', input.worktreeSel)
    return this.call('browser-tab-switch', flags)
  }

  async browserTabMove(input: { tabId: string; newWindow?: boolean; window?: string; back?: boolean; focus?: boolean }): Promise<OrcaCall> {
    if (!input.tabId) throw new OrcaHubError('invalid-argument', 'browser-tab-move requires --tab <id>')
    const targetCount = (input.newWindow === true ? 1 : 0) + (input.window !== undefined ? 1 : 0) + (input.back === true ? 1 : 0)
    if (targetCount !== 1) {
      throw new OrcaHubError('invalid-argument', 'browser-tab-move requires exactly one of --new-window | --window <window> | --back')
    }
    const targets: string[] = input.newWindow === true ? ['--new-window'] : input.window ? ['--window', input.window] : ['--back']
    const flags: string[] = ['--tab', input.tabId, ...targets]
    if (input.focus === true) flags.push('--focus')
    return this.call('browser-tab-move', flags)
  }

  // ---- W2152 B4-2: second batch (20 commands) ----

  private mouseButton(button: string | undefined, allowed: readonly string[]): string[] {
    if (button === undefined) return []
    enumReject('browser mouse --button', button, allowed)
    return ['--button', button]
  }

  async browserTabProfileList(): Promise<OrcaCall> {
    return this.call('browser-tab-profile-list', ['list'])
  }

  async browserTabProfileShow(input: { pageId: string; worktreeSel?: string }): Promise<OrcaCall> {
    if (!input.pageId) throw new OrcaHubError('invalid-argument', 'browser-tab-profile-show requires --page <id>')
    return this.call('browser-tab-profile-show', ['show', '--page', input.pageId, ...(input.worktreeSel ? ['--worktree', input.worktreeSel] : [])])
  }

  async browserTabProfileCreate(input: { profileLabel: string; profileScope?: string }): Promise<OrcaCall> {
    if (!input.profileLabel) throw new OrcaHubError('invalid-argument', 'browser-tab-profile-create requires --label <name>')
    const flags: string[] = ['create', '--label', input.profileLabel]
    if (input.profileScope !== undefined) { enumReject('browser-tab-profile-create --scope', input.profileScope, ['isolated', 'imported']); flags.push('--scope', input.profileScope) }
    return this.call('browser-tab-profile-create', flags)
  }

  async browserTabProfileClone(input: { browserProfile: string; pageId?: string; worktreeSel?: string }): Promise<OrcaCall> {
    if (!input.browserProfile) throw new OrcaHubError('invalid-argument', 'browser-tab-profile-clone requires --profile <id>')
    return this.call('browser-tab-profile-clone', ['clone', '--profile', input.browserProfile, ...(input.pageId ? ['--page', input.pageId] : []), ...(input.worktreeSel ? ['--worktree', input.worktreeSel] : [])])
  }

  async browserTabProfileSet(input: { pageId?: string; worktreeSel?: string; browserProfile: string }): Promise<OrcaCall> {
    const hasPage = input.pageId !== undefined && input.pageId !== ''
    const hasWt = input.worktreeSel !== undefined && input.worktreeSel !== ''
    if (hasPage === hasWt) throw new OrcaHubError('invalid-argument', 'browser-tab-profile-set requires exactly one of --page <id> or --worktree <selector>')
    if (!input.browserProfile) throw new OrcaHubError('invalid-argument', 'browser-tab-profile-set requires --profile <id>')
    const target = hasPage ? ['--page', input.pageId!] : ['--worktree', input.worktreeSel!]
    return this.call('browser-tab-profile-set', ['set', ...target, '--profile', input.browserProfile])
  }

  async browserTabProfileUseDefault(input: { pageId: string; worktreeSel?: string }): Promise<OrcaCall> {
    if (!input.pageId) throw new OrcaHubError('invalid-argument', 'browser-tab-profile-use-default requires --page <id>')
    return this.call('browser-tab-profile-use-default', ['use-default', '--page', input.pageId, ...(input.worktreeSel ? ['--worktree', input.worktreeSel] : [])])
  }

  async browserTabProfileDelete(input: { browserProfile: string }): Promise<OrcaCall> {
    if (!input.browserProfile) throw new OrcaHubError('invalid-argument', 'browser-tab-profile-delete requires --profile <id>')
    return this.call('browser-tab-profile-delete', ['delete', '--profile', input.browserProfile])
  }

  async browserMouseClick(input: { x?: number; y?: number; button?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<OrcaCall> {
    if (input.x === undefined || input.y === undefined) throw new OrcaHubError('invalid-argument', 'browser-mouse-click requires --x and --y (viewport CSS pixels)')
    return this.call('browser-mouse-click', ['--x', String(input.x), '--y', String(input.y), ...this.mouseButton(input.button, ['left', 'right', 'middle']), ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserMouseDown(input: { x?: number; y?: number; button?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.x !== undefined && input.y !== undefined) flags.push('--x', String(input.x), '--y', String(input.y))
    else if (input.x !== undefined || input.y !== undefined) throw new OrcaHubError('invalid-argument', 'browser-mouse-down takes --x and --y together (or neither)')
    return this.call('browser-mouse-down', [...flags, ...this.mouseButton(input.button, ['left', 'right', 'middle', 'back', 'forward']), ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserMouseMove(input: { x?: number; y?: number; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<OrcaCall> {
    if (input.x === undefined || input.y === undefined) throw new OrcaHubError('invalid-argument', 'browser-mouse-move requires --x and --y')
    return this.call('browser-mouse-move', ['--x', String(input.x), '--y', String(input.y), ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserMouseUp(input: { x?: number; y?: number; button?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.x !== undefined && input.y !== undefined) flags.push('--x', String(input.x), '--y', String(input.y))
    else if (input.x !== undefined || input.y !== undefined) throw new OrcaHubError('invalid-argument', 'browser-mouse-up takes --x and --y together (or neither)')
    return this.call('browser-mouse-up', [...flags, ...this.mouseButton(input.button, ['left', 'right', 'middle', 'back', 'forward']), ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserMouseWheel(input: { dy?: number; dx?: number; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<OrcaCall> {
    if (input.dy === undefined) throw new OrcaHubError('invalid-argument', 'browser-mouse-wheel requires --dy <n>')
    const flags: string[] = ['--dy', String(input.dy)]
    if (input.dx !== undefined) flags.push('--dx', String(input.dx))
    return this.call('browser-mouse-wheel', [...flags, ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserFind(input: { locator: string; value: string; findAction: string; text?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<OrcaCall> {
    if (!input.locator) throw new OrcaHubError('invalid-argument', 'browser-find requires --locator <type>')
    if (!input.value) throw new OrcaHubError('invalid-argument', 'browser-find requires --value <text>')
    if (!input.findAction) throw new OrcaHubError('invalid-argument', 'browser-find requires --action <action>')
    // help 未给 locator/action 枚举：原样透传，CLI 端校验。
    return this.call('browser-find', ['--locator', input.locator, '--value', input.value, '--action', input.findAction, ...(input.text ? ['--text', input.text] : []), ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserDialogAccept(input: { text?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.text) flags.push('--text', input.text)
    return this.call('browser-dialog-accept', [...flags, ...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserDialogDismiss(input: { expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<OrcaCall> {
    return this.call('browser-dialog-dismiss', [...this.expectUrl(input), ...this.ctx(input)])
  }

  async browserGeolocation(input: { latitude?: number; longitude?: number; accuracy?: number; worktreeSel?: string; pageId?: string }): Promise<OrcaCall> {
    if (input.latitude === undefined || input.longitude === undefined) throw new OrcaHubError('invalid-argument', 'browser-geolocation requires --latitude and --longitude')
    const flags: string[] = ['--latitude', String(input.latitude), '--longitude', String(input.longitude)]
    if (input.accuracy !== undefined) flags.push('--accuracy', String(input.accuracy))
    return this.call('browser-geolocation', [...flags, ...this.ctx(input)])
  }

  async browserExtensionList(input: { browserProfile?: string } = {}): Promise<OrcaCall> {
    return this.call('browser-extension-list', input.browserProfile ? ['--profile', input.browserProfile] : [])
  }

  async browserExtensionReload(input: { extensionId?: string; path?: string }): Promise<OrcaCall> {
    const hasId = input.extensionId !== undefined && input.extensionId !== ''
    const hasPath = input.path !== undefined && input.path !== ''
    if (hasId === hasPath) throw new OrcaHubError('invalid-argument', 'browser-extension-reload requires exactly one of <extension-id> (positional) or --path <folder>')
    return this.call('browser-extension-reload', hasId ? [input.extensionId!] : ['--path', input.path!])
  }

  async browserIdentityGet(): Promise<OrcaCall> { return this.call('browser-identity-get', ['get']) }

  async clipboardRead(input: { worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { for (const [name, value] of Object.entries({ worktree: input.worktree, pairingCode: input.pairingCode, environment: input.environment })) if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) throw new OrcaHubError('invalid-argument', 'clipboard-read ' + name + ' must be a non-empty string'); const flags = [...(input.worktree === undefined ? [] : ['--worktree', input.worktree]), ...this.remoteTargetFlags(input)]; try { return await this.call('clipboard-read', flags) } catch { throw new OrcaHubError('runtime-error', 'clipboard-read failed') } }

  async storageLocalGet(input: { key: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [name, value] of Object.entries({
      key: input.key, worktree: input.worktree, pairingCode: input.pairingCode, environment: input.environment,
    })) {
      if ((name === 'key' && value === undefined) || (value !== undefined && (typeof value !== 'string' || value.trim() === ''))) {
        throw new OrcaHubError('invalid-argument', 'storage-local-get ' + name + ' must be a non-empty string')
      }
    }
    const flags = ['get', '--key', input.key, ...(input.worktree === undefined ? [] : ['--worktree', input.worktree]), ...this.remoteTargetFlags(input)]
    try {
      const call = await this.call('storage-local-get', flags)
      return { verb: call.verb, args: call.args, result: { read: true } }
    } catch {
      throw new OrcaHubError('runtime-error', 'storage-local-get failed')
    }
  }

  async storageSessionGet(input: { key: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [name, value] of Object.entries({
      key: input.key, worktree: input.worktree, pairingCode: input.pairingCode, environment: input.environment,
    })) {
      if ((name === 'key' && value === undefined) || (value !== undefined && (typeof value !== 'string' || value.trim() === ''))) {
        throw new OrcaHubError('invalid-argument', 'storage-session-get ' + name + ' must be a non-empty string')
      }
    }
    const flags = ['get', '--key', input.key, ...(input.worktree === undefined ? [] : ['--worktree', input.worktree]), ...this.remoteTargetFlags(input)]
    try {
      const call = await this.call('storage-session-get', flags)
      return { verb: call.verb, args: call.args, result: { read: true } }
    } catch {
      throw new OrcaHubError('runtime-error', 'storage-session-get failed')
    }
  }

  async storageSessionSet(input: { key: string; value: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [name, value] of Object.entries({
      key: input.key, value: input.value, worktree: input.worktree, pairingCode: input.pairingCode, environment: input.environment,
    })) {
      if ((name === 'key' || name === 'value') && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'storage-session-set ' + name + ' must be a non-empty string')
      }
      if (name !== 'key' && name !== 'value' && value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'storage-session-set ' + name + ' must be a non-empty string')
      }
    }
    const flags = [
      'set', '--key', input.key, '--value', input.value,
      ...(input.worktree === undefined ? [] : ['--worktree', input.worktree]),
      ...this.remoteTargetFlags(input),
    ]
    try {
      const call = await this.call('storage-session-set', flags)
      return { verb: call.verb, args: call.args, result: { written: true } }
    } catch {
      throw new OrcaHubError('runtime-error', 'storage-session-set failed')
    }
  }

  async storageLocalSet(input: { key: string; value: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [name, value] of Object.entries({
      key: input.key, value: input.value, worktree: input.worktree, pairingCode: input.pairingCode, environment: input.environment,
    })) {
      if ((name === 'key' || name === 'value') && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'storage-local-set ' + name + ' must be a non-empty string')
      }
      if (name !== 'key' && name !== 'value' && value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'storage-local-set ' + name + ' must be a non-empty string')
      }
    }
    const flags = [
      'set', '--key', input.key, '--value', input.value,
      ...(input.worktree === undefined ? [] : ['--worktree', input.worktree]),
      ...this.remoteTargetFlags(input),
    ]
    try {
      const call = await this.call('storage-local-set', flags)
      return { verb: call.verb, args: call.args, result: { written: true } }
    } catch {
      throw new OrcaHubError('runtime-error', 'storage-local-set failed')
    }
  }

  async storageLocalClear(input: { worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [name, value] of Object.entries(input)) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'storage-local-clear ' + name + ' must be a non-empty string')
      }
    }
    const flags = ['clear', ...(input.worktree === undefined ? [] : ['--worktree', input.worktree]), ...this.remoteTargetFlags(input)]
    try {
      const call = await this.call('storage-local-clear', flags)
      return { verb: call.verb, args: call.args, result: { cleared: true } }
    } catch {
      throw new OrcaHubError('runtime-error', 'storage-local-clear failed')
    }
  }

  async storageSessionClear(input: { worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [name, value] of Object.entries(input)) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'storage-session-clear ' + name + ' must be a non-empty string')
      }
    }
    const flags = ['clear', ...(input.worktree === undefined ? [] : ['--worktree', input.worktree]), ...this.remoteTargetFlags(input)]
    try {
      const call = await this.call('storage-session-clear', flags)
      return { verb: call.verb, args: call.args, result: { cleared: true } }
    } catch {
      throw new OrcaHubError('runtime-error', 'storage-session-clear failed')
    }
  }

  async cookieGet(input: { url?: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [name, value] of Object.entries(input)) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'cookie-get ' + name + ' must be a non-empty string')
      }
    }
    const flags: string[] = []
    if (input.url !== undefined) flags.push('--url', input.url)
    if (input.worktree !== undefined) flags.push('--worktree', input.worktree)
    flags.push(...this.remoteTargetFlags(input))
    try {
      return await this.call('cookie-get', flags)
    } catch {
      throw new OrcaHubError('runtime-error', 'cookie-get failed')
    }
  }

  async cookieSet(input: { name: string; value: string; domain?: string; path?: string; secure?: boolean; httpOnly?: boolean; sameSite?: string; expires?: number; worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [name, value] of Object.entries({
      name: input.name, value: input.value, domain: input.domain, path: input.path,
      sameSite: input.sameSite, worktree: input.worktree, pairingCode: input.pairingCode, environment: input.environment,
    })) {
      if ((name === 'name' || name === 'value') && value === undefined || value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'cookie-set ' + name + ' must be a non-empty string')
      }
    }
    for (const name of ['secure', 'httpOnly'] as const) {
      if (input[name] !== undefined && typeof input[name] !== 'boolean') {
        throw new OrcaHubError('invalid-argument', 'cookie-set ' + name + ' must be a boolean')
      }
    }
    if (input.expires !== undefined && (typeof input.expires !== 'number' || !Number.isFinite(input.expires))) {
      throw new OrcaHubError('invalid-argument', 'cookie-set expires must be a finite number')
    }
    const flags = ['--name', input.name, '--value', input.value]
    if (input.domain !== undefined) flags.push('--domain', input.domain)
    if (input.path !== undefined) flags.push('--path', input.path)
    if (input.secure === true) flags.push('--secure')
    if (input.httpOnly === true) flags.push('--httpOnly')
    if (input.sameSite !== undefined) flags.push('--sameSite', input.sameSite)
    if (input.expires !== undefined) flags.push('--expires', String(input.expires))
    if (input.worktree !== undefined) flags.push('--worktree', input.worktree)
    flags.push(...this.remoteTargetFlags(input))
    try {
      const call = await this.call('cookie-set', flags)
      return { verb: call.verb, args: call.args, result: { stored: true } }
    } catch {
      throw new OrcaHubError('runtime-error', 'cookie-set failed')
    }
  }

  async cookieDelete(input: { name: string; domain?: string; url?: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [name, value] of Object.entries({
      name: input.name, domain: input.domain, url: input.url, worktree: input.worktree,
      pairingCode: input.pairingCode, environment: input.environment,
    })) {
      if (name === 'name' && value === undefined || value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'cookie-delete ' + name + ' must be a non-empty string')
      }
    }
    const flags = ['--name', input.name]
    if (input.domain !== undefined) flags.push('--domain', input.domain)
    if (input.url !== undefined) flags.push('--url', input.url)
    if (input.worktree !== undefined) flags.push('--worktree', input.worktree)
    flags.push(...this.remoteTargetFlags(input))
    try {
      const call = await this.call('cookie-delete', flags)
      return { verb: call.verb, args: call.args, result: { deleted: true } }
    } catch {
      throw new OrcaHubError('runtime-error', 'cookie-delete failed')
    }
  }

  async cookieImport(input: { from: string; domain: string | string[]; browserProfile?: string; page?: string; profile?: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (typeof input.from !== 'string' || input.from.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'cookie-import from must be a non-empty string')
    }
    const domains = typeof input.domain === 'string' ? [input.domain] : input.domain
    if (!Array.isArray(domains) || domains.length === 0 || domains.some((domain) => typeof domain !== 'string' || domain.trim() === '')) {
      throw new OrcaHubError('invalid-argument', 'cookie-import requires one or more non-empty domain strings')
    }
    for (const [name, value] of Object.entries({
      browserProfile: input.browserProfile, page: input.page, profile: input.profile,
      worktree: input.worktree, pairingCode: input.pairingCode, environment: input.environment,
    })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'cookie-import ' + name + ' must be a non-empty string')
      }
    }
    if (input.page !== undefined && input.profile !== undefined) {
      throw new OrcaHubError('invalid-argument', 'cookie-import --page and --profile are mutually exclusive')
    }
    const flags = ['--from', input.from]
    if (input.browserProfile !== undefined) flags.push('--browser-profile', input.browserProfile)
    for (const domain of domains) flags.push('--domain', domain)
    if (input.page !== undefined) flags.push('--page', input.page)
    if (input.profile !== undefined) flags.push('--profile', input.profile)
    if (input.worktree !== undefined) flags.push('--worktree', input.worktree)
    flags.push(...this.remoteTargetFlags(input))
    try {
      const call = await this.call('cookie-import', flags)
      return { verb: call.verb, args: call.args, result: { imported: true } }
    } catch {
      throw new OrcaHubError('runtime-error', 'cookie-import failed')
    }
  }

  async cookieRefresh(input: { page?: string; profile?: string; includeChanged?: boolean; worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [name, value] of Object.entries({
      page: input.page, profile: input.profile, worktree: input.worktree,
      pairingCode: input.pairingCode, environment: input.environment,
    })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'cookie-refresh ' + name + ' must be a non-empty string')
      }
    }
    if (input.page !== undefined && input.profile !== undefined) {
      throw new OrcaHubError('invalid-argument', 'cookie-refresh --page and --profile are mutually exclusive')
    }
    if (input.includeChanged !== undefined && typeof input.includeChanged !== 'boolean') {
      throw new OrcaHubError('invalid-argument', 'cookie-refresh includeChanged must be a boolean')
    }
    const flags: string[] = []
    if (input.page !== undefined) flags.push('--page', input.page)
    if (input.profile !== undefined) flags.push('--profile', input.profile)
    if (input.includeChanged === true) flags.push('--include-changed')
    if (input.worktree !== undefined) flags.push('--worktree', input.worktree)
    flags.push(...this.remoteTargetFlags(input))
    try {
      const call = await this.call('cookie-refresh', flags)
      return { verb: call.verb, args: call.args, result: { refreshed: true } }
    } catch {
      throw new OrcaHubError('runtime-error', 'cookie-refresh failed')
    }
  }

  async browserIdentitySet(input: { mode: string; reset?: boolean }): Promise<OrcaCall> {
    if (!input.mode) throw new OrcaHubError('invalid-argument', 'browser-identity-set requires --mode <clean|native>')
    enumReject('browser-identity-set --mode', input.mode, ['clean', 'native'])
    return this.call('browser-identity-set', ['set', '--mode', input.mode, ...(input.reset === true ? ['--reset'] : [])])
  }

  async interceptEnable(input: { patterns?: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [name, value] of Object.entries(input)) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'intercept-enable ' + name + ' must be a non-empty string')
      }
    }
    const flags: string[] = []
    if (input.patterns !== undefined) flags.push('--patterns', input.patterns)
    if (input.worktree !== undefined) flags.push('--worktree', input.worktree)
    flags.push(...this.remoteTargetFlags(input))
    try {
      return await this.call('intercept-enable', flags)
    } catch {
      throw new OrcaHubError('runtime-error', 'intercept-enable failed')
    }
  }

  async interceptDisable(input: { worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [name, value] of Object.entries(input)) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'intercept-disable ' + name + ' must be a non-empty string')
      }
    }
    const flags: string[] = []
    if (input.worktree !== undefined) flags.push('--worktree', input.worktree)
    flags.push(...this.remoteTargetFlags(input))
    try {
      return await this.call('intercept-disable', flags)
    } catch {
      throw new OrcaHubError('runtime-error', 'intercept-disable failed')
    }
  }

  async interceptList(input: { worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [name, value] of Object.entries(input)) if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) throw new OrcaHubError('invalid-argument', 'intercept-list ' + name + ' must be a non-empty string')
    const flags: string[] = input.worktree === undefined ? [] : ['--worktree', input.worktree]
    flags.push(...this.remoteTargetFlags(input))
    try {
      const call = await this.call('intercept-list', flags)
      return { ...call, result: redactInterceptListResult(call.result) as Record<string, unknown> }
    } catch { throw new OrcaHubError('runtime-error', 'intercept-list failed') }
  }

  async network(input: { limit?: number; worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { if (input.limit !== undefined && (typeof input.limit !== 'number' || !Number.isInteger(input.limit) || input.limit <= 0)) throw new OrcaHubError('invalid-argument', 'network limit must be a positive integer'); for (const [name, value] of Object.entries({ worktree: input.worktree, pairingCode: input.pairingCode, environment: input.environment })) if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) throw new OrcaHubError('invalid-argument', 'network ' + name + ' must be a non-empty string'); const flags: string[] = []; if (input.limit !== undefined) flags.push('--limit', String(input.limit)); if (input.worktree !== undefined) flags.push('--worktree', input.worktree); flags.push(...this.remoteTargetFlags(input)); try { const call = await this.call('network', flags); return { ...call, result: redactInterceptListResult(call.result) as Record<string, unknown> } } catch { throw new OrcaHubError('runtime-error', 'network failed') } }

  async setHeaders(input: { headers: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { if (typeof input.headers !== 'string' || input.headers.trim() === '') throw new OrcaHubError('invalid-argument', 'set-headers headers must be a non-empty string'); try { JSON.parse(input.headers) } catch { throw new OrcaHubError('invalid-argument', 'set-headers headers must be valid JSON') } for (const [name, value] of Object.entries({ worktree: input.worktree, pairingCode: input.pairingCode, environment: input.environment })) if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) throw new OrcaHubError('invalid-argument', 'set-headers ' + name + ' must be a non-empty string'); const flags = ['--headers', input.headers]; if (input.worktree !== undefined) flags.push('--worktree', input.worktree); flags.push(...this.remoteTargetFlags(input)); try { const call = await this.call('set-headers', flags); return { verb: call.verb, args: call.args, result: { set: true } } } catch { throw new OrcaHubError('runtime-error', 'set-headers failed') } }
  async setCredentials(input: { user: string; pass: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [name, value] of Object.entries({ user: input.user, pass: input.pass, worktree: input.worktree, pairingCode: input.pairingCode, environment: input.environment })) {
      if ((name === 'user' || name === 'pass') && value === undefined || value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'set-credentials ' + name + ' must be a non-empty string')
      }
    }
    const flags = ['--user', input.user, '--pass', input.pass]
    if (input.worktree !== undefined) flags.push('--worktree', input.worktree)
    flags.push(...this.remoteTargetFlags(input))
    try {
      const call = await this.call('set-credentials', flags)
      return { verb: call.verb, args: call.args, result: { stored: true } }
    } catch {
      throw new OrcaHubError('runtime-error', 'set-credentials failed')
    }
  }
}
