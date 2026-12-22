import { type HubToolDeps, fail, requiredString, remoteOf, typedArg } from './tools-shared.ts'

/**
 * W2147 B4: browser branch table (46 actions). Reads plain; the 35 writes drive
 * the Orca embedded browser — confirm strict gate (=== true) + ledger.
 */
function browserCtx(args: Record<string, unknown>): { worktreeSel?: string; pageId?: string; expectUrl?: string } {
  return {
    worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined,
    pageId: typeof args.page === 'string' ? args.page : undefined,
    expectUrl: typeof args.expectUrl === 'string' ? args.expectUrl : undefined,
  }
}

function browserElem(args: Record<string, unknown>): { element?: string; selector?: string } {
  return {
    element: typeof args.element === 'string' ? args.element : undefined,
    selector: typeof args.selector === 'string' ? args.selector : undefined,
  }
}

export async function browserSwitch(action: string, args: Record<string, unknown>, deps: HubToolDeps): Promise<Record<string, unknown> | undefined> {
  switch (action) {
    // ---- reads (11) ----
    case 'browser-get':
      return { ok: true, action, data: await deps.hub.browserGet({ what: requiredString(args, 'what'), ...browserElem(args), ...browserCtx(args) }) }
    case 'browser-is':
      return { ok: true, action, data: await deps.hub.browserIs({ what: requiredString(args, 'what'), ...browserElem(args), ...browserCtx(args) }) }
    case 'browser-snapshot':
      return { ok: true, action, data: await deps.hub.browserSnapshot({
        interactive: args.interactive === true,
        compact: args.compact === true,
        depth: typeof args.depth === 'number' ? args.depth : undefined,
        selector: typeof args.selector === 'string' ? args.selector : undefined,
        urls: args.urls === true,
        delta: args.delta === true,
        full: args.full === true,
        ...browserCtx(args),
      }) }
    case 'browser-screenshot':
      return { ok: true, action, data: await deps.hub.browserScreenshot({
        format: typeof args.format === 'string' ? args.format : undefined,
        ifChanged: args.ifChanged === true,
        annotate: args.annotate === true,
        ...browserCtx(args),
      }) }
    case 'browser-full-screenshot':
      return { ok: true, action, data: await deps.hub.browserFullScreenshot({ format: typeof args.format === 'string' ? args.format : undefined, ...browserCtx(args) }) }
    case 'browser-console':
      return { ok: true, action, data: await deps.hub.browserConsole({ limit: typeof args.limit === 'number' ? args.limit : undefined, ...browserCtx(args) }) }
    case 'browser-wait':
      return { ok: true, action, data: await deps.hub.browserWait({
        selector: typeof args.selector === 'string' ? args.selector : undefined,
        timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined,
        text: typeof args.text === 'string' ? args.text : undefined,
        url: typeof args.url === 'string' ? args.url : undefined,
        load: typeof args.load === 'string' ? args.load : undefined,
        state: typeof args.state === 'string' ? args.state : undefined,
        ...browserCtx(args),
      }) }
    case 'browser-tab-list':
      return { ok: true, action, data: await deps.hub.browserTabList({ showProfile: args.showProfile === true, worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined }) }
    case 'browser-tab-current':
      return { ok: true, action, data: await deps.hub.browserTabCurrent({ worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined }) }
    case 'browser-tab-show':
      return { ok: true, action, data: await deps.hub.browserTabShow({ pageId: typeof args.page === 'string' ? args.page : '', worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined }) }
    case 'browser-tab-annotations':
      return { ok: true, action, data: await deps.hub.browserTabAnnotations({ pageId: typeof args.page === 'string' ? args.page : undefined, worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined }) }
    // ---- writes (32): confirm strict gate, then the hub mutating path ----
    case 'browser-click': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser click acts on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserClick({ ...browserElem(args), ...browserCtx(args) }) }
    }
    case 'browser-dblclick': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser dblclick acts on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserDblclick({ ...browserElem(args), ...browserCtx(args) }) }
    }
    case 'browser-check': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser check acts on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserCheck({ ...browserElem(args), ...browserCtx(args) }) }
    }
    case 'browser-uncheck': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser uncheck acts on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserUncheck({ ...browserElem(args), ...browserCtx(args) }) }
    }
    case 'browser-clear': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser clear acts on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserClear({ ...browserElem(args), ...browserCtx(args) }) }
    }
    case 'browser-hover': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser hover acts on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserHover({ ...browserElem(args), ...browserCtx(args) }) }
    }
    case 'browser-focus': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser focus acts on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserFocus({ ...browserElem(args), ...browserCtx(args) }) }
    }
    case 'browser-select-all': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser select-all acts on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserSelectAll({ ...browserElem(args), ...browserCtx(args) }) }
    }
    case 'browser-scrollintoview': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser scrollintoview acts on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserScrollIntoView({ ...browserElem(args), ...browserCtx(args) }) }
    }
    case 'browser-fill': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser fill types into the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserFill({ ...browserElem(args), value: requiredString(args, 'value'), ...browserCtx(args) }) }
    }
    case 'browser-select': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser select acts on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserSelect({ ...browserElem(args), value: requiredString(args, 'value'), ...browserCtx(args) }) }
    }
    case 'browser-type': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser type types into the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserType({ input: requiredString(args, 'input'), ...browserCtx(args) }) }
    }
    case 'browser-inserttext': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser inserttext types into the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserInsertText({ text: requiredString(args, 'text'), ...browserCtx(args) }) }
    }
    case 'browser-keypress': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser keypress presses a key in the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserKeypress({ key: requiredString(args, 'key'), ...browserCtx(args) }) }
    }
    case 'browser-highlight': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser highlight overlays the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserHighlight({ selector: requiredString(args, 'selector'), ...browserCtx(args) }) }
    }
    case 'browser-drag': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser drag acts on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserDrag({ from: requiredString(args, 'from'), to: requiredString(args, 'to'), ...browserCtx(args) }) }
    }
    case 'browser-scroll': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser scroll moves the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserScroll({ direction: requiredString(args, 'direction'), amount: typeof args.amount === 'number' ? args.amount : undefined, ...browserCtx(args) }) }
    }
    case 'browser-back': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser back navigates the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserBack({ ...browserCtx(args) }) }
    }
    case 'browser-forward': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser forward navigates the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserForward({ ...browserCtx(args) }) }
    }
    case 'browser-goto': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser goto navigates the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserGoto({ url: requiredString(args, 'url'), ...browserCtx(args) }) }
    }
    case 'browser-download': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser download clicks and saves a file (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserDownload({ selector: requiredString(args, 'selector'), path: requiredString(args, 'path'), ...browserCtx(args) }) }
    }
    case 'browser-upload': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser upload feeds files into the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserUpload({ ...browserElem(args), files: requiredString(args, 'files'), ...browserCtx(args) }) }
    }
    case 'browser-viewport': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser viewport changes the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserViewport({
        width: typeof args.width === 'number' ? args.width : undefined,
        height: typeof args.height === 'number' ? args.height : undefined,
        scale: typeof args.scale === 'number' ? args.scale : undefined,
        mobile: args.mobile === true,
        reset: args.reset === true,
        ...browserCtx(args),
      }) }
    }
    case 'browser-set-device': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser set device changes the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserSetDevice({ name: requiredString(args, 'name'), ...browserCtx(args) }) }
    }
    case 'browser-set-media': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser set media changes the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserSetMedia({
        colorScheme: typeof args.colorScheme === 'string' ? args.colorScheme : undefined,
        reducedMotion: typeof args.reducedMotion === 'string' ? args.reducedMotion : undefined,
        ...browserCtx(args),
      }) }
    }
    case 'browser-set-offline': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser set offline changes the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserSetOffline({ state: typeof args.state === 'string' ? args.state : undefined, ...browserCtx(args) }) }
    }
    case 'browser-capture-start': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser capture start toggles event recording (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserCaptureStart({ worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined }) }
    }
    case 'browser-capture-stop': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser capture stop toggles event recording (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserCaptureStop({ worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined }) }
    }
    case 'browser-tab-create': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser tab create opens a page in the live Orca browser (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserTabCreate({
        url: typeof args.url === 'string' ? args.url : undefined,
        browserProfile: typeof args.browserProfile === 'string' ? args.browserProfile : undefined,
        split: typeof args.split === 'string' ? args.split : undefined,
        headless: args.headless === true,
        focus: args.focus === true,
        worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined,
      }) }
    }
    case 'browser-tab-close': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser tab close closes a live browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserTabClose({ index: typeof args.index === 'number' ? args.index : undefined, worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined }) }
    }
    case 'browser-tab-switch': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser tab switch changes the active live browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserTabSwitch({
        index: typeof args.index === 'number' ? args.index : undefined,
        pageId: typeof args.page === 'string' ? args.page : undefined,
        focus: args.focus === true,
        worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined,
      }) }
    }
    case 'browser-tab-move': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser tab move rearranges workspace tabs (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserTabMove({
        tabId: typeof args.tabId === 'string' ? args.tabId : '',
        newWindow: args.newWindow === true,
        window: typeof args.window === 'string' ? args.window : undefined,
        back: args.back === true,
        focus: args.focus === true,
      }) }
    }
    // ---- W2152 B4-2: second batch (4 reads plain + 16 writes confirm-gated) ----
    case 'browser-tab-profile-list':
      return { ok: true, action, data: await deps.hub.tabProfileList({}) }
    case 'browser-tab-profile-show':
      return { ok: true, action, data: await deps.hub.tabProfileShow({ page: typeof args.page === 'string' ? args.page : '', worktree: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined }) }
    case 'browser-tab-profile-create': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser tab profile create changes browser session profiles (write) — pass confirm:true to proceed')
      if (args.profileScope !== undefined && args.profileScope !== 'isolated' && args.profileScope !== 'imported') return fail('invalid-argument', 'browser-tab-profile-create --scope must be one of isolated|imported')
      return { ok: true, action, data: await deps.hub.tabProfileCreate({ label: requiredString(args, 'profileLabel'), scope: args.profileScope as 'isolated' | 'imported' | undefined }) }
    }
    case 'browser-tab-profile-clone': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser tab profile clone changes browser session profiles (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserTabProfileClone({ browserProfile: requiredString(args, 'browserProfile'), pageId: typeof args.page === 'string' ? args.page : undefined, worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined }) }
    }
    case 'browser-tab-profile-set': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser tab profile set switches the live browser session profile (write) — pass confirm:true to proceed')
      const page = typeof args.page === 'string' && args.page !== '' ? args.page : undefined
      const worktree = typeof args.worktreeSel === 'string' && args.worktreeSel !== '' ? args.worktreeSel : undefined
      if ((page === undefined) === (worktree === undefined)) return fail('invalid-argument', 'browser-tab-profile-set requires exactly one of --page <id> or --worktree <selector>')
      return { ok: true, action, data: await deps.hub.tabProfileSet({ page, worktree, profile: requiredString(args, 'browserProfile') }) }
    }
    case 'browser-tab-profile-use-default': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser tab profile use-default switches the live browser session profile (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.tabProfileUseDefault({ page: typeof args.page === 'string' ? args.page : '', worktree: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined }) }
    }
    case 'browser-tab-profile-delete': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser tab profile delete destroys a browser session profile (DESTRUCTIVE write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserTabProfileDelete({ browserProfile: requiredString(args, 'browserProfile') }) }
    }
    case 'browser-mouse-click': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser mouse click acts on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserMouseClick({
        x: typeof args.x === 'number' ? args.x : undefined,
        y: typeof args.y === 'number' ? args.y : undefined,
        button: typeof args.button === 'string' ? args.button : undefined,
        ...browserCtx(args),
      }) }
    }
    case 'browser-mouse-down': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser mouse down acts on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserMouseDown({
        x: typeof args.x === 'number' ? args.x : undefined,
        y: typeof args.y === 'number' ? args.y : undefined,
        button: typeof args.button === 'string' ? args.button : undefined,
        ...browserCtx(args),
      }) }
    }
    case 'browser-mouse-move': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser mouse move acts on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserMouseMove({
        x: typeof args.x === 'number' ? args.x : undefined,
        y: typeof args.y === 'number' ? args.y : undefined,
        ...browserCtx(args),
      }) }
    }
    case 'browser-mouse-up': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser mouse up acts on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserMouseUp({
        x: typeof args.x === 'number' ? args.x : undefined,
        y: typeof args.y === 'number' ? args.y : undefined,
        button: typeof args.button === 'string' ? args.button : undefined,
        ...browserCtx(args),
      }) }
    }
    case 'browser-mouse-wheel': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser mouse wheel acts on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserMouseWheel({
        dy: typeof args.dy === 'number' ? args.dy : undefined,
        dx: typeof args.dx === 'number' ? args.dx : undefined,
        ...browserCtx(args),
      }) }
    }
    case 'browser-find': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser find performs an action on the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserFind({
        locator: requiredString(args, 'locator'),
        value: requiredString(args, 'value'),
        findAction: requiredString(args, 'findAction'),
        text: typeof args.text === 'string' ? args.text : undefined,
        ...browserCtx(args),
      }) }
    }
    case 'browser-dialog-accept': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser dialog accept answers a live browser dialog (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserDialogAccept({ text: typeof args.text === 'string' ? args.text : undefined, ...browserCtx(args) }) }
    }
    case 'browser-dialog-dismiss': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser dialog dismiss answers a live browser dialog (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserDialogDismiss({ ...browserCtx(args) }) }
    }
    case 'browser-geolocation': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser geolocation overrides the live Orca browser page (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserGeolocation({
        latitude: typeof args.latitude === 'number' ? args.latitude : undefined,
        longitude: typeof args.longitude === 'number' ? args.longitude : undefined,
        accuracy: typeof args.accuracy === 'number' ? args.accuracy : undefined,
        ...browserCtx(args),
      }) }
    }
    case 'browser-extension-list':
      return { ok: true, action, data: await deps.hub.browserExtensionList({ browserProfile: typeof args.browserProfile === 'string' ? args.browserProfile : undefined }) }
    case 'browser-extension-reload': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser extension reload restarts a live browser extension (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserExtensionReload({
        extensionId: typeof args.extensionId === 'string' ? args.extensionId : undefined,
        path: typeof args.path === 'string' ? args.path : undefined,
      }) }
    }
    case 'browser-identity-get':
      return { ok: true, action, data: await deps.hub.browserIdentityGet() }
    case 'clipboard-read': {
      if (args.confirm !== true) return fail('invalid-argument', 'clipboard read reads the local clipboard (sensitive read) — pass confirm:true to proceed')
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.clipboardRead({ worktree, ...remoteOf(args) }) }
    }
    case 'storage-local-get': {
      if (args.confirm !== true) return fail('invalid-argument', 'storage local get reads a localStorage value (sensitive credential read) — pass confirm:true to proceed')
      const key = requiredString(args, 'key')
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.storageLocalGet({ key, worktree, ...remoteOf(args) }) }
    }
    case 'storage-session-get': {
      if (args.confirm !== true) return fail('invalid-argument', 'storage session get reads a sessionStorage value (sensitive credential read) — pass confirm:true to proceed')
      const key = requiredString(args, 'key')
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.storageSessionGet({ key, worktree, ...remoteOf(args) }) }
    }
    case 'storage-session-set': {
      if (args.confirm !== true) return fail('invalid-argument', 'storage session set writes a sessionStorage value (credential write) — pass confirm:true to proceed')
      const key = requiredString(args, 'key')
      const value = requiredString(args, 'value')
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.storageSessionSet({ key, value, worktree, ...remoteOf(args) }) }
    }
    case 'storage-local-set': {
      if (args.confirm !== true) return fail('invalid-argument', 'storage local set writes a localStorage value (credential write) — pass confirm:true to proceed')
      const key = requiredString(args, 'key')
      const value = requiredString(args, 'value')
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.storageLocalSet({ key, value, worktree, ...remoteOf(args) }) }
    }
    case 'storage-local-clear': {
      if (args.confirm !== true) return fail('invalid-argument', 'storage local clear wipes all localStorage for the page (destructive credential write) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'storage-local-clear is destructive: pass confirmDestructive:true as well (second confirmation)')
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.storageLocalClear({ worktree, ...remoteOf(args) }) }
    }
    case 'storage-session-clear': {
      if (args.confirm !== true) return fail('invalid-argument', 'storage session clear wipes all sessionStorage for the page (destructive credential write) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'storage-session-clear is destructive: pass confirmDestructive:true as well (second confirmation)')
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.storageSessionClear({ worktree, ...remoteOf(args) }) }
    }
    case 'cookie-get': {
      if (args.confirm !== true) return fail('invalid-argument', 'cookie get reads browser cookies (sensitive credential read) — pass confirm:true to proceed')
      const url = typedArg<string>(args, 'url', 'string', action)
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.cookieGet({ url, worktree, ...remoteOf(args) }) }
    }
    case 'cookie-set': {
      if (args.confirm !== true) return fail('invalid-argument', 'cookie set writes a browser cookie (credential write) — pass confirm:true to proceed')
      const name = requiredString(args, 'name')
      const value = requiredString(args, 'value')
      const domain = typedArg<string>(args, 'domain', 'string', action)
      const path = typedArg<string>(args, 'path', 'string', action)
      const secure = typedArg<boolean>(args, 'secure', 'boolean', action)
      const httpOnly = typedArg<boolean>(args, 'httpOnly', 'boolean', action)
      const sameSite = typedArg<string>(args, 'sameSite', 'string', action)
      if (args.expires !== undefined && typeof args.expires !== 'number') return fail('invalid-argument', 'cookie-set expires must be a number')
      const expires = typeof args.expires === 'number' ? args.expires : undefined
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.cookieSet({ name, value, domain, path, secure, httpOnly, sameSite, expires, worktree, ...remoteOf(args) }) }
    }
    case 'cookie-delete': {
      if (args.confirm !== true) return fail('invalid-argument', 'cookie delete removes a browser cookie (destructive credential write) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'cookie-delete is destructive: pass confirmDestructive:true as well (second confirmation)')
      const name = requiredString(args, 'name')
      const domain = typedArg<string>(args, 'domain', 'string', action)
      const url = typedArg<string>(args, 'url', 'string', action)
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.cookieDelete({ name, domain, url, worktree, ...remoteOf(args) }) }
    }
    case 'cookie-import': {
      if (args.confirm !== true) return fail('invalid-argument', 'cookie import imports site cookies from another browser into an Orca profile (credential write; the owner approves on the browser page) — pass confirm:true to proceed')
      const from = requiredString(args, 'from')
      const domainValue = args.domain
      if (domainValue === undefined) return fail('invalid-argument', 'cookie-import requires at least one --domain')
      if (typeof domainValue !== 'string' && !Array.isArray(domainValue)) return fail('invalid-argument', 'cookie-import domain must be a string or an array of strings')
      const browserProfile = typedArg<string>(args, 'browserProfile', 'string', action)
      const page = typedArg<string>(args, 'page', 'string', action)
      const profile = typedArg<string>(args, 'profile', 'string', action)
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.cookieImport({ from, domain: domainValue as string | string[], browserProfile, page, profile, worktree, ...remoteOf(args) }) }
    }
    case 'cookie-refresh': {
      if (args.confirm !== true) return fail('invalid-argument', 'cookie refresh refreshes imported login cookies (credential write) — pass confirm:true to proceed')
      const page = typedArg<string>(args, 'page', 'string', action)
      const profile = typedArg<string>(args, 'profile', 'string', action)
      const includeChanged = typedArg<boolean>(args, 'includeChanged', 'boolean', action)
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.cookieRefresh({ page, profile, includeChanged, worktree, ...remoteOf(args) }) }
    }
    case 'browser-identity-set': {
      if (args.confirm !== true) return fail('invalid-argument', 'browser identity set changes which browser the Orca host renders pages with (write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.browserIdentitySet({ mode: requiredString(args, 'mode'), reset: args.reset === true }) }
    }
    case 'intercept-enable': {
      if (args.confirm !== true) return fail('invalid-argument', 'intercept enable pauses matching browser requests (network interception write) — pass confirm:true to proceed')
      const patterns = typedArg<string>(args, 'patterns', 'string', action)
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.interceptEnable({ patterns, worktree, ...remoteOf(args) }) }
    }
    case 'intercept-disable': {
      if (args.confirm !== true) return fail('invalid-argument', 'intercept disable releases paused browser requests (may trigger held side effects) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'intercept-disable is destructive: pass confirmDestructive:true as well (second confirmation)')
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.interceptDisable({ worktree, ...remoteOf(args) }) }
    }
    case 'intercept-list': {
      if (args.confirm !== true) return fail('invalid-argument', 'intercept list lists held browser requests (sensitive read — may contain auth headers) — pass confirm:true to proceed')
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.interceptList({ worktree, ...remoteOf(args) }) }
    }
    case 'network': {
      if (args.confirm !== true) return fail('invalid-argument', 'network reads captured browser network requests (sensitive read — may contain auth headers) — pass confirm:true to proceed')
      const limit = args.limit
      if (limit !== undefined && (typeof limit !== 'number' || !Number.isInteger(limit) || limit <= 0)) return fail('invalid-argument', 'network limit must be a positive integer')
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.network({ limit: limit as number | undefined, worktree, ...remoteOf(args) }) }
    }
    case 'set-headers': {
      if (args.confirm !== true) return fail('invalid-argument', 'set headers sets extra HTTP headers for the browser (credential-adjacent write) — pass confirm:true to proceed')
      const headers = requiredString(args, 'headers')
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.setHeaders({ headers, worktree, ...remoteOf(args) }) }
    }
    case 'set-credentials': {
      if (args.confirm !== true) return fail('invalid-argument', 'set credentials affects browser page login (credential write) - pass confirm:true to proceed')
      const user = requiredString(args, 'user')
      const pass = requiredString(args, 'pass')
      const worktree = typedArg<string>(args, 'worktree', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.setCredentials({ user, pass, worktree, ...remoteOf(args) }) }
    }
    default:
      return undefined
  }
}
