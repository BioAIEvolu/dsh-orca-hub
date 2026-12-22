import { type HubToolDeps, fail, requiredString, remoteOf, typedArg } from './tools-shared.ts'

/**
 * W2154 B4-3: computer branch table (16 actions). Reads plain; the 10 GUI writes
 * and permission setup write use the strict confirm gate (=== true) + ledger.
 */
function computerCtx(args: Record<string, unknown>): { windowId?: string; windowIndex?: number; session?: string; worktreeSel?: string } {
  return {
    windowId: typeof args.windowId === 'string' ? args.windowId : undefined,
    windowIndex: typeof args.windowIndex === 'number' ? args.windowIndex : undefined,
    session: typeof args.sessionId === 'string' ? args.sessionId : undefined,
    worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined,
  }
}

function computerShot(args: Record<string, unknown>): { restoreWindow?: boolean; noScreenshot?: boolean; screenshotFormat?: string; screenshotScale?: number; screenshotMaxEdge?: number } {
  return {
    restoreWindow: args.restoreWindow === true,
    noScreenshot: args.noScreenshot === true,
    screenshotFormat: typeof args.screenshotFormat === 'string' ? args.screenshotFormat : undefined,
    screenshotScale: typeof args.screenshotScale === 'number' ? args.screenshotScale : undefined,
    screenshotMaxEdge: typeof args.screenshotMaxEdge === 'number' ? args.screenshotMaxEdge : undefined,
  }
}

export async function computerSwitch(action: string, args: Record<string, unknown>, deps: HubToolDeps): Promise<Record<string, unknown> | undefined> {
  switch (action) {
    case 'computer-capabilities':
      return { ok: true, action, data: await deps.hub.computerCapabilities() }
    case 'computer-list-apps':
      return { ok: true, action, data: await deps.hub.computerListApps() }
    case 'computer-list-windows':
      return { ok: true, action, data: await deps.hub.computerListWindows({ app: requiredString(args, 'app') }) }
    case 'computer-get-app-state':
      // W2156 建议1：--restore-window 会把目标窗口带到前台并用前台输入（接管用户屏幕，
      // help 原文 "ask the user first"）——读动作带此副作用时必须 confirm:true；
      // 不记 ledger（前台聚焦是瞬态副作用，不产生持久变更，与 W2141 join 先例的持久外部状态不同）。
      if (args.restoreWindow === true && args.confirm !== true) {
        return fail('invalid-argument', 'computer get-app-state --restore-window takes over the user\'s screen (help: "ask the user first") — pass confirm:true to proceed, or drop restoreWindow for a background read')
      }
      return { ok: true, action, data: await deps.hub.computerGetAppState({
        app: requiredString(args, 'app'),
        elementIndex: typeof args.elementIndex === 'number' ? args.elementIndex : undefined,
        query: typeof args.query === 'string' ? args.query : undefined,
        maxElements: typeof args.maxElements === 'number' ? args.maxElements : undefined,
        ...computerCtx(args),
        ...computerShot(args),
      }) }
    case 'computer-wait':
      return { ok: true, action, data: await deps.hub.computerWait({
        app: requiredString(args, 'app'),
        text: typeof args.text === 'string' ? args.text : undefined,
        enabled: typeof args.enabled === 'string' ? args.enabled : undefined,
        windowTitle: typeof args.windowTitle === 'string' ? args.windowTitle : undefined,
        timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined,
        ...computerCtx(args),
      }) }
    case 'computer-launch-app': {
      if (args.confirm !== true) return fail('invalid-argument', 'computer launch-app starts a real application (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.computerLaunchApp({ app: requiredString(args, 'app'), activate: args.activate === true }) }
    }
    case 'computer-click': {
      if (args.confirm !== true) return fail('invalid-argument', 'computer click acts on a real application window (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.computerClick({
        app: requiredString(args, 'app'),
        elementIndex: typeof args.elementIndex === 'number' ? args.elementIndex : undefined,
        x: typeof args.x === 'number' ? args.x : undefined,
        y: typeof args.y === 'number' ? args.y : undefined,
        clickCount: typeof args.clickCount === 'number' ? args.clickCount : undefined,
        button: typeof args.button === 'string' ? args.button : undefined,
        modifiers: typeof args.modifiers === 'string' ? args.modifiers : undefined,
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args),
      }) }
    }
    case 'computer-type-text': {
      if (args.confirm !== true) return fail('invalid-argument', 'computer type-text types into a real application (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.computerTypeText({
        app: requiredString(args, 'app'),
        text: requiredString(args, 'text'),
        elementIndex: typeof args.elementIndex === 'number' ? args.elementIndex : undefined,
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args),
      }) }
    }
    case 'computer-paste-text': {
      if (args.confirm !== true) return fail('invalid-argument', 'computer paste-text pastes into a real application (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.computerPasteText({
        app: requiredString(args, 'app'),
        text: requiredString(args, 'text'),
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args),
      }) }
    }
    case 'computer-hotkey': {
      if (args.confirm !== true) return fail('invalid-argument', 'computer hotkey sends keys to a real application (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.computerHotkey({
        app: requiredString(args, 'app'),
        key: requiredString(args, 'key'),
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args),
      }) }
    }
    case 'computer-press-key': {
      if (args.confirm !== true) return fail('invalid-argument', 'computer press-key sends a key to a real application (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.computerPressKey({
        app: requiredString(args, 'app'),
        key: requiredString(args, 'key'),
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args),
      }) }
    }
    case 'computer-set-value': {
      if (args.confirm !== true) return fail('invalid-argument', 'computer set-value writes into a real application element (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.computerSetValue({
        app: requiredString(args, 'app'),
        elementIndex: typeof args.elementIndex === 'number' ? args.elementIndex : undefined,
        value: requiredString(args, 'value'),
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args),
      }) }
    }
    case 'computer-perform-secondary-action': {
      if (args.confirm !== true) return fail('invalid-argument', 'computer perform-secondary-action acts on a real application element (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.computerPerformSecondaryAction({
        app: requiredString(args, 'app'),
        elementIndex: typeof args.elementIndex === 'number' ? args.elementIndex : undefined,
        action: requiredString(args, 'findAction'),
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args),
      }) }
    }
    case 'computer-drag': {
      if (args.confirm !== true) return fail('invalid-argument', 'computer drag acts on a real application window (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.computerDrag({
        app: requiredString(args, 'app'),
        fromElementIndex: typeof args.fromElementIndex === 'number' ? args.fromElementIndex : undefined,
        toElementIndex: typeof args.toElementIndex === 'number' ? args.toElementIndex : undefined,
        fromX: typeof args.fromX === 'number' ? args.fromX : undefined,
        fromY: typeof args.fromY === 'number' ? args.fromY : undefined,
        toX: typeof args.toX === 'number' ? args.toX : undefined,
        toY: typeof args.toY === 'number' ? args.toY : undefined,
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args),
      }) }
    }
    case 'computer-scroll': {
      if (args.confirm !== true) return fail('invalid-argument', 'computer scroll acts on a real application window (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.computerScroll({
        app: requiredString(args, 'app'),
        elementIndex: typeof args.elementIndex === 'number' ? args.elementIndex : undefined,
        x: typeof args.x === 'number' ? args.x : undefined,
        y: typeof args.y === 'number' ? args.y : undefined,
        direction: requiredString(args, 'direction'),
        pages: typeof args.pages === 'number' ? args.pages : undefined,
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args),
      }) }
    }
    case 'computer-permissions': {
      if (args.confirm !== true) return fail('invalid-argument', 'computer permissions opens computer-use permission setup (system permission state change) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.computerPermissions({
        id: typedArg<string>(args, 'id', 'string', action),
        ...remoteOf(args),
      }) }
    }
    default:
      return undefined
  }
}
