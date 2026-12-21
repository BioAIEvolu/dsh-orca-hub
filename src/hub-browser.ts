import { OrcaHubReadonly } from './hub-readonly.ts'
import { OrcaHubError } from './errors.ts'
import type { HubExternalEvent } from './hub-core.ts'

/**
 * W2147 B4: browser surface (45 actions). Reads plain; the 34 writes drive the
 * Orca embedded browser — ledgered here, confirm-gated in tools-browser.ts.
 */
export class OrcaHubBrowser extends OrcaHubReadonly {
  async browserGet(input: { what: string; element?: string; selector?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.browserGet(input)).result
  }

  async browserIs(input: { what: string; element?: string; selector?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.browserIs(input)).result
  }

  async browserSnapshot(input: { interactive?: boolean; compact?: boolean; depth?: number; selector?: string; urls?: boolean; delta?: boolean; full?: boolean; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.browserSnapshot(input)).result
  }

  async browserScreenshot(input: { format?: string; ifChanged?: boolean; annotate?: boolean; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.browserScreenshot(input)).result
  }

  async browserFullScreenshot(input: { format?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.browserFullScreenshot(input)).result
  }

  async browserConsole(input: { limit?: number; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.browserConsole(input)).result
  }

  async browserWait(input: { selector?: string; timeoutMs?: number; text?: string; url?: string; load?: string; state?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.browserWait(input)).result
  }

  async browserTabList(input: { showProfile?: boolean; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.browserTabList(input)).result
  }

  async browserTabCurrent(input: { worktreeSel?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.browserTabCurrent(input)).result
  }

  async browserTabShow(input: { pageId: string; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.browserTabShow(input)).result
  }

  async browserTabAnnotations(input: { pageId?: string; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.browserTabAnnotations(input)).result
  }

  async browserClick(input: { element?: string; selector?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-clicked', { ...input }, () => this.adapter.browserClick(input))
  }

  async browserDblclick(input: { element?: string; selector?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-dblclicked', { ...input }, () => this.adapter.browserDblclick(input))
  }

  async browserCheck(input: { element?: string; selector?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-checked', { ...input }, () => this.adapter.browserCheck(input))
  }

  async browserUncheck(input: { element?: string; selector?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-unchecked', { ...input }, () => this.adapter.browserUncheck(input))
  }

  async browserFill(input: { element?: string; selector?: string; value: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-filled', { ...input }, () => this.adapter.browserFill(input))
  }

  async browserClear(input: { element?: string; selector?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-cleared', { ...input }, () => this.adapter.browserClear(input))
  }

  async browserType(input: { input: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-text-typed', { ...input }, () => this.adapter.browserType(input))
  }

  async browserInsertText(input: { text: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-text-inserted', { ...input }, () => this.adapter.browserInsertText(input))
  }

  async browserKeypress(input: { key: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-key-pressed', { ...input }, () => this.adapter.browserKeypress(input))
  }

  async browserHover(input: { element?: string; selector?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-hovered', { ...input }, () => this.adapter.browserHover(input))
  }

  async browserFocus(input: { element?: string; selector?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-focused', { ...input }, () => this.adapter.browserFocus(input))
  }

  async browserHighlight(input: { selector: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-highlighted', { ...input }, () => this.adapter.browserHighlight(input))
  }

  async browserSelect(input: { element?: string; selector?: string; value: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-option-selected', { ...input }, () => this.adapter.browserSelect(input))
  }

  async browserSelectAll(input: { element?: string; selector?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-select-all', { ...input }, () => this.adapter.browserSelectAll(input))
  }

  async browserDrag(input: { from: string; to: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-dragged', { ...input }, () => this.adapter.browserDrag(input))
  }

  async browserScroll(input: { direction: string; amount?: number; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-scrolled', { ...input }, () => this.adapter.browserScroll(input))
  }

  async browserScrollIntoView(input: { element?: string; selector?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-scrolled-into-view', { ...input }, () => this.adapter.browserScrollIntoView(input))
  }

  async browserBack(input: { expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-navigated-back', { ...input }, () => this.adapter.browserBack(input))
  }

  async browserForward(input: { expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-navigated-forward', { ...input }, () => this.adapter.browserForward(input))
  }

  async browserGoto(input: { url: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-navigated', { ...input }, () => this.adapter.browserGoto(input))
  }

  async browserDownload(input: { selector: string; path: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-file-downloaded', { ...input }, () => this.adapter.browserDownload(input))
  }

  async browserUpload(input: { element?: string; selector?: string; files: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-files-uploaded', { ...input }, () => this.adapter.browserUpload(input))
  }

  async browserViewport(input: { width?: number; height?: number; scale?: number; mobile?: boolean; reset?: boolean; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-viewport-set', { ...input }, () => this.adapter.browserViewport(input))
  }

  async browserSetDevice(input: { name: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-device-set', { ...input }, () => this.adapter.browserSetDevice(input))
  }

  async browserSetMedia(input: { colorScheme?: string; reducedMotion?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-media-set', { ...input }, () => this.adapter.browserSetMedia(input))
  }

  async browserSetOffline(input: { state?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-offline-set', { ...input }, () => this.adapter.browserSetOffline(input))
  }

  async browserCaptureStart(input: { worktreeSel?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-capture-started', { ...input }, () => this.adapter.browserCaptureStart(input))
  }

  async browserCaptureStop(input: { worktreeSel?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-capture-stopped', { ...input }, () => this.adapter.browserCaptureStop(input))
  }

  async browserTabCreate(input: { url?: string; browserProfile?: string; split?: string; headless?: boolean; focus?: boolean; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-tab-created', { ...input }, () => this.adapter.browserTabCreate(input))
  }

  async browserTabClose(input: { index?: number; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-tab-closed', { ...input }, () => this.adapter.browserTabClose(input))
  }

  async browserTabSwitch(input: { index?: number; pageId?: string; focus?: boolean; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-tab-switched', { ...input }, () => this.adapter.browserTabSwitch(input))
  }

  async browserTabMove(input: { tabId: string; newWindow?: boolean; window?: string; back?: boolean; focus?: boolean }): Promise<Record<string, unknown>> {
    return this.mutating('browser-tab-moved', { ...input }, () => this.adapter.browserTabMove(input))
  }

  // ---- W2152 B4-2: second batch (4 reads plain + 16 writes ledgered) ----

  async browserTabProfileList(): Promise<Record<string, unknown>> {
    return (await this.adapter.browserTabProfileList()).result
  }

  async browserTabProfileShow(input: { pageId: string; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.browserTabProfileShow(input)).result
  }

  async browserTabProfileCreate(input: { profileLabel: string; profileScope?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-profile-created', { ...input }, () => this.adapter.browserTabProfileCreate(input))
  }

  async browserTabProfileClone(input: { browserProfile: string; pageId?: string; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-profile-cloned', { ...input }, () => this.adapter.browserTabProfileClone(input))
  }

  async browserTabProfileSet(input: { pageId?: string; worktreeSel?: string; browserProfile: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-profile-set', { ...input }, () => this.adapter.browserTabProfileSet(input))
  }

  async browserTabProfileUseDefault(input: { pageId: string; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-default-profile-restored', { ...input }, () => this.adapter.browserTabProfileUseDefault(input))
  }

  async browserTabProfileDelete(input: { browserProfile: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-profile-deleted', { ...input }, () => this.adapter.browserTabProfileDelete(input))
  }

  async browserMouseClick(input: { x?: number; y?: number; button?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-mouse-clicked', { ...input }, () => this.adapter.browserMouseClick(input))
  }

  async browserMouseDown(input: { x?: number; y?: number; button?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-mouse-pressed', { ...input }, () => this.adapter.browserMouseDown(input))
  }

  async browserMouseMove(input: { x?: number; y?: number; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-mouse-moved', { ...input }, () => this.adapter.browserMouseMove(input))
  }

  async browserMouseUp(input: { x?: number; y?: number; button?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-mouse-released', { ...input }, () => this.adapter.browserMouseUp(input))
  }

  async browserMouseWheel(input: { dy?: number; dx?: number; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-mouse-wheeled', { ...input }, () => this.adapter.browserMouseWheel(input))
  }

  async browserFind(input: { locator: string; value: string; findAction: string; text?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-found-and-acted', { ...input }, () => this.adapter.browserFind(input))
  }

  async browserDialogAccept(input: { text?: string; expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-dialog-accepted', { ...input }, () => this.adapter.browserDialogAccept(input))
  }

  async browserDialogDismiss(input: { expectUrl?: string; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-dialog-dismissed', { ...input }, () => this.adapter.browserDialogDismiss(input))
  }

  async browserGeolocation(input: { latitude?: number; longitude?: number; accuracy?: number; worktreeSel?: string; pageId?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-geolocation-set', { ...input }, () => this.adapter.browserGeolocation(input))
  }

  async browserExtensionList(input: { browserProfile?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.browserExtensionList(input)).result
  }

  async browserExtensionReload(input: { extensionId?: string; path?: string }): Promise<Record<string, unknown>> {
    return this.mutating('browser-extension-reloaded', { ...input }, () => this.adapter.browserExtensionReload(input))
  }

  async browserIdentityGet(): Promise<Record<string, unknown>> {
    return (await this.adapter.browserIdentityGet()).result
  }

  async clipboardRead(input: { worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const kind = 'clipboard-read'
    const ledgerInput = {
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    this.emitPlan(kind, ledgerInput)
    try {
      const call = await this.adapter.clipboardRead(input)
      const at = Date.now()
      const safeEvent: HubExternalEvent = { kind, op: call.verb, input: ledgerInput, result: { read: true }, at }
      this.options.onEvent?.(safeEvent)
      this.options.onLedger?.({ ...safeEvent, phase: 'done' })
      this.journal.append({ at, kind, phase: 'done', op: call.verb })
      return call.result
    } catch (error) {
      const safeError = error instanceof OrcaHubError && error.code === 'invalid-argument'
        ? error
        : new OrcaHubError('runtime-error', 'clipboard-read failed')
      this.journal.append({ at: Date.now(), kind, phase: 'failed', error: safeError.message })
      throw safeError
    }
  }

  async storageLocalGet(input: { key: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    // Storage key names can identify credentials, so they stay out of the ledger.
    const ledgerInput = {
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    return this.mutating('storage-local-read', ledgerInput, () => this.adapter.storageLocalGet(input))
  }

  async storageSessionGet(input: { key: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    return this.mutating('storage-session-read', ledgerInput, () => this.adapter.storageSessionGet(input))
  }

  async storageSessionSet(input: { key: string; value: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    return this.mutating('storage-session-write', ledgerInput, () => this.adapter.storageSessionSet(input))
  }

  async storageLocalSet(input: { key: string; value: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    return this.mutating('storage-local-write', ledgerInput, () => this.adapter.storageLocalSet(input))
  }

  async storageLocalClear(input: { worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    return this.mutating('storage-local-cleared', ledgerInput, () => this.adapter.storageLocalClear(input))
  }

  async storageSessionClear(input: { worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    return this.mutating('storage-session-cleared', ledgerInput, () => this.adapter.storageSessionClear(input))
  }

  async cookieGet(input: { url?: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const kind = 'cookies-read'
    const ledgerInput = {
      ...(input.url === undefined ? {} : { url: input.url }),
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
    }
    this.emitPlan(kind, ledgerInput)
    try {
      const call = await this.adapter.cookieGet(input)
      const at = Date.now()
      const safeEvent: HubExternalEvent = { kind, op: call.verb, input: ledgerInput, result: { read: true }, at }
      this.options.onEvent?.(safeEvent)
      this.options.onLedger?.({ ...safeEvent, phase: 'done' })
      this.journal.append({ at, kind, phase: 'done', op: call.verb })
      return call.result
    } catch (error) {
      const safeError = error instanceof OrcaHubError && error.code === 'invalid-argument'
        ? error
        : new OrcaHubError('runtime-error', 'cookie-get failed')
      this.journal.append({ at: Date.now(), kind, phase: 'failed', error: safeError.message })
      throw safeError
    }
  }

  async cookieSet(input: { name: string; value: string; domain?: string; path?: string; secure?: boolean; httpOnly?: boolean; sameSite?: string; expires?: number; worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      name: input.name,
      ...(input.domain === undefined ? {} : { domain: input.domain }),
      ...(input.path === undefined ? {} : { path: input.path }),
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
    }
    return this.mutating('cookies-set', ledgerInput, () => this.adapter.cookieSet(input))
  }

  async cookieDelete(input: { name: string; domain?: string; url?: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      name: input.name,
      ...(input.domain === undefined ? {} : { domain: input.domain }),
      ...(input.url === undefined ? {} : { url: input.url }),
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
    }
    return this.mutating('cookies-deleted', ledgerInput, () => this.adapter.cookieDelete(input))
  }

  async cookieImport(input: { from: string; domain: string | string[]; browserProfile?: string; page?: string; profile?: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      from: input.from,
      domain: input.domain,
      ...(input.browserProfile === undefined ? {} : { browserProfile: input.browserProfile }),
      ...(input.page === undefined ? {} : { page: input.page }),
      ...(input.profile === undefined ? {} : { profile: input.profile }),
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
    }
    return this.mutating('cookies-imported', ledgerInput, () => this.adapter.cookieImport(input))
  }

  async cookieRefresh(input: { page?: string; profile?: string; includeChanged?: boolean; worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      ...(input.page === undefined ? {} : { page: input.page }),
      ...(input.profile === undefined ? {} : { profile: input.profile }),
      ...(input.includeChanged === undefined ? {} : { includeChanged: input.includeChanged }),
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
    }
    return this.mutating('cookies-refreshed', ledgerInput, () => this.adapter.cookieRefresh(input))
  }

  async browserIdentitySet(input: { mode: string; reset?: boolean }): Promise<Record<string, unknown>> {
    return this.mutating('browser-identity-set', { ...input }, () => this.adapter.browserIdentitySet(input))
  }

  async interceptEnable(input: { patterns?: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      ...(input.patterns === undefined ? {} : { patterns: input.patterns }),
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    return this.mutating('intercept-enabled', ledgerInput, () => this.adapter.interceptEnable(input))
  }

  async interceptDisable(input: { worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    return this.mutating('intercept-disabled', ledgerInput, () => this.adapter.interceptDisable(input))
  }

  async interceptList(input: { worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    return this.mutating('intercept-listed', ledgerInput, () => this.adapter.interceptList(input))
  }

  async network(input: { limit?: number; worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      ...(input.limit === undefined ? {} : { limit: input.limit }),
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    return this.mutating('network-read', ledgerInput, () => this.adapter.network(input))
  }

  async setHeaders(input: { headers: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      hasHeaders: true,
      ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    return this.mutating('browser-headers-set', ledgerInput, () => this.adapter.setHeaders(input))
  }

  async setCredentials(input: { user: string; pass: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = { user: input.user, ...(input.worktree === undefined ? {} : { worktree: input.worktree }) }
    return this.mutating('credentials-set', ledgerInput, () => this.adapter.setCredentials(input))
  }
}
