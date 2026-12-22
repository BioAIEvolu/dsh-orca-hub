import { OrcaHubBrowser } from './hub-browser.ts'

/**
 * W2154 B4-3: computer surface (16 actions). Reads plain; writes are ledgered
 * here and confirm-gated in tools-computer.ts.
 */
export class OrcaHubComputer extends OrcaHubBrowser {
  async computerCapabilities(): Promise<Record<string, unknown>> {
    return (await this.adapter.computerCapabilities()).result
  }

  async computerListApps(): Promise<Record<string, unknown>> {
    return (await this.adapter.computerListApps()).result
  }

  async computerListWindows(input: { app: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.computerListWindows(input)).result
  }

  async computerGetAppState(input: { app: string; elementIndex?: number; query?: string; maxElements?: number; windowId?: string; windowIndex?: number; session?: string; worktreeSel?: string; restoreWindow?: boolean; noScreenshot?: boolean; screenshotFormat?: string; screenshotScale?: number; screenshotMaxEdge?: number }): Promise<Record<string, unknown>> {
    return (await this.adapter.computerGetAppState(input)).result
  }

  async computerWait(input: { app: string; text?: string; enabled?: string; windowTitle?: string; timeoutMs?: number; windowId?: string; windowIndex?: number; session?: string; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.computerWait(input)).result
  }

  async computerLaunchApp(input: { app: string; activate?: boolean }): Promise<Record<string, unknown>> {
    return this.mutating('computer-app-launched', { ...input }, () => this.adapter.computerLaunchApp(input))
  }

  async computerClick(input: { app: string; elementIndex?: number; x?: number; y?: number; clickCount?: number; button?: string; modifiers?: string; fullTree?: boolean; windowId?: string; windowIndex?: number; session?: string; worktreeSel?: string; restoreWindow?: boolean; noScreenshot?: boolean; screenshotFormat?: string; screenshotScale?: number; screenshotMaxEdge?: number }): Promise<Record<string, unknown>> {
    return this.mutating('computer-clicked', { ...input }, () => this.adapter.computerClick(input))
  }

  async computerTypeText(input: { app: string; text: string; elementIndex?: number; fullTree?: boolean; windowId?: string; windowIndex?: number; session?: string; worktreeSel?: string; restoreWindow?: boolean; noScreenshot?: boolean; screenshotFormat?: string; screenshotScale?: number; screenshotMaxEdge?: number }): Promise<Record<string, unknown>> {
    return this.mutating('computer-text-typed', { ...input }, () => this.adapter.computerTypeText(input))
  }

  async computerPasteText(input: { app: string; text: string; fullTree?: boolean; windowId?: string; windowIndex?: number; session?: string; worktreeSel?: string; restoreWindow?: boolean; noScreenshot?: boolean; screenshotFormat?: string; screenshotScale?: number; screenshotMaxEdge?: number }): Promise<Record<string, unknown>> {
    return this.mutating('computer-text-pasted', { ...input }, () => this.adapter.computerPasteText(input))
  }

  async computerHotkey(input: { app: string; key: string; fullTree?: boolean; windowId?: string; windowIndex?: number; session?: string; worktreeSel?: string; restoreWindow?: boolean; noScreenshot?: boolean; screenshotFormat?: string; screenshotScale?: number; screenshotMaxEdge?: number }): Promise<Record<string, unknown>> {
    return this.mutating('computer-hotkey-sent', { ...input }, () => this.adapter.computerHotkey(input))
  }

  async computerPressKey(input: { app: string; key: string; fullTree?: boolean; windowId?: string; windowIndex?: number; session?: string; worktreeSel?: string; restoreWindow?: boolean; noScreenshot?: boolean; screenshotFormat?: string; screenshotScale?: number; screenshotMaxEdge?: number }): Promise<Record<string, unknown>> {
    return this.mutating('computer-key-pressed', { ...input }, () => this.adapter.computerPressKey(input))
  }

  async computerSetValue(input: { app: string; elementIndex?: number; value: string; fullTree?: boolean; windowId?: string; windowIndex?: number; session?: string; worktreeSel?: string; restoreWindow?: boolean; noScreenshot?: boolean; screenshotFormat?: string; screenshotScale?: number; screenshotMaxEdge?: number }): Promise<Record<string, unknown>> {
    return this.mutating('computer-value-set', { ...input }, () => this.adapter.computerSetValue(input))
  }

  async computerPerformSecondaryAction(input: { app: string; elementIndex?: number; action: string; fullTree?: boolean; windowId?: string; windowIndex?: number; session?: string; worktreeSel?: string; restoreWindow?: boolean; noScreenshot?: boolean; screenshotFormat?: string; screenshotScale?: number; screenshotMaxEdge?: number }): Promise<Record<string, unknown>> {
    return this.mutating('computer-secondary-action-performed', { ...input }, () => this.adapter.computerPerformSecondaryAction(input))
  }

  async computerDrag(input: { app: string; fromElementIndex?: number; toElementIndex?: number; fromX?: number; fromY?: number; toX?: number; toY?: number; fullTree?: boolean; windowId?: string; windowIndex?: number; session?: string; worktreeSel?: string; restoreWindow?: boolean; noScreenshot?: boolean; screenshotFormat?: string; screenshotScale?: number; screenshotMaxEdge?: number }): Promise<Record<string, unknown>> {
    return this.mutating('computer-dragged', { ...input }, () => this.adapter.computerDrag(input))
  }

  async computerScroll(input: { app: string; elementIndex?: number; x?: number; y?: number; direction: string; pages?: number; fullTree?: boolean; windowId?: string; windowIndex?: number; session?: string; worktreeSel?: string; restoreWindow?: boolean; noScreenshot?: boolean; screenshotFormat?: string; screenshotScale?: number; screenshotMaxEdge?: number }): Promise<Record<string, unknown>> {
    return this.mutating('computer-scrolled', { ...input }, () => this.adapter.computerScroll(input))
  }

  async computerPermissions(input: { id?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      ...(input.id === undefined ? {} : { id: input.id }),
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    return this.mutating('computer-permission-set', ledgerInput, () => this.adapter.computerPermissions(input))
  }
}
