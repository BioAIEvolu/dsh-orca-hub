import type { OrcaRemoteTarget } from './orca-adapter-core.ts'
import { OrcaHubCore } from './hub-core.ts'
import { OrcaHubError } from './errors.ts'
import type { OrcaAdapter } from './orca-adapter.ts'

/**
 * W2105/W2125/W2127 P1 surface methods (collaboration ledgered, reads plain).
 * Split from hub.ts in W2129 to keep every file inside the 800-line budget.
 */
export class OrcaHubP1 extends OrcaHubCore {
  async runCurrent(full?: boolean, remote?: OrcaRemoteTarget): Promise<Record<string, unknown>> {
    return (await this.adapter.runCurrent(full, remote)).result
  }

  async sendMail(input: Parameters<OrcaAdapter['sendMail']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('mail-sent', { ...input }, () => this.adapter.sendMail(input))
  }

  async checkMail(input: Parameters<OrcaAdapter['checkMail']>[0]): Promise<Record<string, unknown>> {
    // W2108: check consumes mail — ledger it.
    const call = await this.adapter.checkMail(input)
    // W2333: messages the Bot consumed here never re-deliver from the ledger
    // (W2331 residue fix). Ledger absent → no-op.
    // (W2331 residue fix). Ledger absent → no-op. W2337: keyed with the run id
    // (the consume fence is per run) so watcher and Bot reads de-duplicate.
    try { this.recordConsumedMessages?.(call.result, typeof input?.run === 'string' ? input.run : undefined) } catch { /* best-effort */ }
    return await this.mutating('mail-checked', { ...input }, async () => call)
  }


  /**
   * W2339 (W2338 blocker): the message-return watcher's own consume step.
   * A default-mode check CONSUMES the batch in Orca (marks it read) — but it
   * must NOT go through checkMail's "the Bot consumed it" ledger path: that
   * flipped the pending records the watcher had just written into delivered
   * (same dedup key after W2337), and return-pending came back empty. No
   * ledger recording, no journal row — this is an internal mechanism, not an
   * external effect of a Bot turn.
   */
  async consumeMailForReturn(input: Parameters<OrcaAdapter['checkMail']>[0]): Promise<Record<string, unknown>> {
    const call = await this.adapter.checkMail(input)
    return call.result
  }

  async askCoordinator(input: Parameters<OrcaAdapter['askCoordinator']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('asked', { ...input }, () => this.adapter.askCoordinator(input))
  }

  async replyMail(input: Parameters<OrcaAdapter['replyMail']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('mail-replied', { ...input }, () => this.adapter.replyMail(input))
  }

  async dispatchTask(input: Parameters<OrcaAdapter['dispatchTask']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('dispatched', { ...input }, () => this.adapter.dispatchTask(input))
  }

  async dispatchShow(input: Parameters<OrcaAdapter['dispatchShow']>[0]): Promise<Record<string, unknown>> {
    return (await this.adapter.dispatchShow(input)).result
  }

  async brief(dispatchId: string, remote?: OrcaRemoteTarget): Promise<Record<string, unknown>> {
    return (await this.adapter.brief(dispatchId, remote)).result
  }

  async workerList(input: Parameters<OrcaAdapter['workerList']>[0] = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.workerList(input)).result
  }

  async workerKeepOpen(dispatchId: string, remote?: OrcaRemoteTarget): Promise<Record<string, unknown>> {
    return this.mutating('worker-kept-open', { dispatchId }, () => this.adapter.workerKeepOpen(dispatchId, remote))
  }

  async workerAbandon(dispatchId: string, remote?: OrcaRemoteTarget): Promise<Record<string, unknown>> {
    return this.mutating('worker-abandoned', { dispatchId }, () => this.adapter.workerAbandon(dispatchId, remote))
  }

  async requestShow(requestId: string, remote?: OrcaRemoteTarget): Promise<Record<string, unknown>> {
    return (await this.adapter.requestShow(requestId, remote)).result
  }

  async denyPrompt(input: Parameters<OrcaAdapter['denyPrompt']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('prompt-denied', { ...input }, () => this.adapter.denyPrompt(input))
  }

  async resetScope(scope: 'all' | 'tasks' | 'messages', remote?: OrcaRemoteTarget): Promise<Record<string, unknown>> {
    return this.mutating('orchestration-reset', { scope }, () => this.adapter.resetScope(scope, remote))
  }

  async worktreeList(input: Parameters<OrcaAdapter['worktreeList']>[0] = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.worktreeList(input)).result
  }

  async worktreeCreate(input: Parameters<OrcaAdapter['worktreeCreate']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('worktree-created', { ...input }, () => this.adapter.worktreeCreate(input))
  }

  async worktreeShow(worktree: string): Promise<Record<string, unknown>> {
    return (await this.adapter.worktreeShow(worktree)).result
  }

  async worktreeRm(input: Parameters<OrcaAdapter['worktreeRm']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('worktree-removed', { ...input }, () => this.adapter.worktreeRm(input))
  }

  async worktreePs(input: Parameters<OrcaAdapter['worktreePs']>[0] = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.worktreePs(input)).result
  }

  async terminalRead(input: Parameters<OrcaAdapter['terminalRead']>[0] = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.terminalRead(input)).result
  }

  async terminalSendText(input: Parameters<OrcaAdapter['terminalSendText']>[0]): Promise<Record<string, unknown>> {
    // W2107: typing into a terminal is an external effect — ledger it.
    return this.mutating('terminal-input', { ...input }, () => this.adapter.terminalSendText(input))
  }

  async terminalWaitFor(input: Parameters<OrcaAdapter['terminalWaitFor']>[0]): Promise<Record<string, unknown>> {
    return (await this.adapter.terminalWaitFor(input)).result
  }

  async terminalCloseTarget(input: Parameters<OrcaAdapter['terminalCloseTarget']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('terminal-closed', { ...input }, () => this.adapter.terminalCloseTarget(input))
  }

  async agentInstalled(input: Parameters<OrcaAdapter['agentInstalled']>[0] = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.agentInstalled(input)).result
  }

  async agentModels(input: Parameters<OrcaAdapter['agentModels']>[0]): Promise<Record<string, unknown>> {
    return (await this.adapter.agentModels(input)).result
  }

  async agentLaunch(input: Parameters<OrcaAdapter['agentLaunch']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('agent-launched', { ...input }, () => this.adapter.agentLaunch(input))
  }

  async agentList(input: Parameters<OrcaAdapter['agentList']>[0] = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.agentList(input)).result
  }

  async agentShow(sessionId: string): Promise<Record<string, unknown>> {
    return (await this.adapter.agentShow(sessionId)).result
  }

  async agentRead(sessionId: string, limit?: number): Promise<Record<string, unknown>> {
    return (await this.adapter.agentRead(sessionId, limit)).result
  }

  async agentSendText(input: Parameters<OrcaAdapter['agentSendText']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('agent-messaged', { ...input }, () => this.adapter.agentSendText(input))
  }

  async agentWaitTurn(input: Parameters<OrcaAdapter['agentWaitTurn']>[0]): Promise<Record<string, unknown>> {
    return (await this.adapter.agentWaitTurn(input)).result
  }

  async fileDiff(input: Parameters<OrcaAdapter['fileDiff']>[0]): Promise<Record<string, unknown>> {
    // W2108: file-diff opens a tab in Orca's UI — an external effect, ledger it.
    return this.mutating('file-diff-opened', { ...input }, () => this.adapter.fileDiff(input))
  }

  /**
   * W2107: shape the 462KB agent-context document into caller-sized views.
   * Default: command names only. query: matching entries with full fields.
   * detail: the whole document (large receipt — description warns).
   */
  /** W2125: allow a worker's prompt — Orca's own gate refusal surfaces fail-closed. */
  async approvePrompt(input: Parameters<OrcaAdapter['approvePrompt']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('prompt-approved', { ...input }, () => this.adapter.approvePrompt(input))
  }

  async projectList(): Promise<Record<string, unknown>> {
    return (await this.adapter.projectList()).result
  }

  async projectSetups(input: Parameters<OrcaAdapter['projectSetups']>[0] = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.projectSetups(input)).result
  }

  async projectSetupExistingFolder(input: Parameters<OrcaAdapter['projectSetupExistingFolder']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('project-imported', { ...input }, () => this.adapter.projectSetupExistingFolder(input))
  }

  async repoAdd(input: Parameters<OrcaAdapter['repoAdd']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('repo-added', { ...input }, () => this.adapter.repoAdd(input))
  }

  async repoList(): Promise<Record<string, unknown>> {
    return (await this.adapter.repoList()).result
  }

  async repoShow(repoSelector: string): Promise<Record<string, unknown>> {
    return (await this.adapter.repoShow(repoSelector)).result
  }

  async referenceAdd(input: Parameters<OrcaAdapter['referenceAdd']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('reference-added', { ...input }, () => this.adapter.referenceAdd(input))
  }

  async referenceRemove(input: Parameters<OrcaAdapter['referenceRemove']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('reference-removed', { ...input }, () => this.adapter.referenceRemove(input))
  }

  async artifactsShare(input: Parameters<OrcaAdapter['artifactsShare']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('artifact-shared', { ...input }, () => this.adapter.artifactsShare(input))
  }

  async artifactsUpdate(input: Parameters<OrcaAdapter['artifactsUpdate']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('artifact-updated', { ...input }, () => this.adapter.artifactsUpdate(input))
  }

  async artifactsDelete(input: Parameters<OrcaAdapter['artifactsDelete']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('artifact-deleted', { ...input }, () => this.adapter.artifactsDelete(input))
  }

  async artifactsUnshare(input: Parameters<OrcaAdapter['artifactsUnshare']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('artifact-unshared', { ...input }, () => this.adapter.artifactsUnshare(input))
  }

  async clipboardWrite(input: Parameters<OrcaAdapter['clipboardWrite']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('clipboard-written', { ...input }, () => this.adapter.clipboardWrite(input))
  }

  async open(input: Parameters<OrcaAdapter['open']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('opened', { ...input }, () => this.adapter.open(input))
  }

  async openUrl(input: Parameters<OrcaAdapter['openUrl']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('url-opened', { ...input }, () => this.adapter.openUrl(input))
  }

  async pdf(input: Parameters<OrcaAdapter['pdf']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('pdf-saved', { ...input }, () => this.adapter.pdf(input))
  }

  async reload(input: Parameters<OrcaAdapter['reload']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('page-reloaded', { ...input }, () => this.adapter.reload(input))
  }

  async windowFocus(input: Parameters<OrcaAdapter['windowFocus']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('window-focused', { ...input }, () => this.adapter.windowFocus(input))
  }

  async pluginTypes(input: Parameters<OrcaAdapter['pluginTypes']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('plugin-types-generated', { ...input }, () => this.adapter.pluginTypes(input))
  }

  async pluginDevInspect(input: Parameters<OrcaAdapter['pluginDevInspect']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('plugin-dev-inspected', { ...input }, () => this.adapter.pluginDevInspect(input))
  }

  async pluginOpen(input: Parameters<OrcaAdapter['pluginOpen']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('plugin-opened', { ...input }, () => this.adapter.pluginOpen(input))
  }

  async pluginCreate(input: Parameters<OrcaAdapter['pluginCreate']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('plugin-created', { ...input }, () => this.adapter.pluginCreate(input))
  }

  async pluginShot(input: Parameters<OrcaAdapter['pluginShot']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('plugin-shot-captured', { ...ledgerInput }, () => this.adapter.pluginShot(input))
  }

  async terminalShow(input: { terminal?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.terminalShow(input)).result
  }

  async terminalRename(input: { terminal: string; title?: string }): Promise<Record<string, unknown>> {
    return this.mutating('terminal-renamed', { ...input }, () => this.adapter.terminalRename(input))
  }

  async chatRename(input: { name: string; sessionId?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = { name: input.name, ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}) }
    return this.mutating('chat-renamed', ledgerInput, () => this.adapter.chatRename(input))
  }

  async hostName(input: { name?: string; pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    if (input.name === undefined) return (await this.adapter.hostName(input)).result
    return this.mutating('host-name-set', { name: input.name }, () => this.adapter.hostName(input))
  }

  async botChatsOpen(input: Parameters<OrcaAdapter['botChatsOpen']>[0]): Promise<Record<string, unknown>> {
    const ledgerInput = { chat: input.chat, ...(input.bot !== undefined ? { bot: input.bot } : {}), ...(input.focus !== undefined ? { focus: input.focus } : {}) }
    return this.mutating('bot-chat-opened', ledgerInput, () => this.adapter.botChatsOpen(input))
  }

  async botCreate(input: Parameters<OrcaAdapter['botCreate']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('bot-create-offer', { ...input }, () => this.adapter.botCreate(input))
  }

  async botComposioSetup(input: Parameters<OrcaAdapter['botComposioSetup']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('bot-composio-setup', ledgerInput, () => this.adapter.botComposioSetup(input))
  }

  async botComposioEvents(input: Parameters<OrcaAdapter['botComposioEvents']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('bot-composio-events', ledgerInput, () => this.adapter.botComposioEvents(input))
  }

  async botToolsConnect(input: Parameters<OrcaAdapter['botToolsConnect']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('bot-tools-connected', ledgerInput, () => this.adapter.botToolsConnect(input))
  }

  async botPost(input: Parameters<OrcaAdapter['botPost']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('bot-posted', ledgerInput, () => this.adapter.botPost(input))
  }

  async botReply(input: Parameters<OrcaAdapter['botReply']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('bot-replied', ledgerInput, () => this.adapter.botReply(input))
  }

  async botImportPlan(input: Parameters<OrcaAdapter['botImportPlan']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('bot-import-plan-card', { ...input }, () => this.adapter.botImportPlan(input))
  }

  async botImportDone(input: Parameters<OrcaAdapter['botImportDone']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('bot-import-done-card', { ...input }, () => this.adapter.botImportDone(input))
  }

  async botGoogleSetupStart(input: Parameters<OrcaAdapter['botGoogleSetupStart']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('bot-google-setup-started', ledgerInput, () => this.adapter.botGoogleSetupStart(input))
  }

  async botGoogleSetupStep(input: Parameters<OrcaAdapter['botGoogleSetupStep']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('bot-google-setup-step', ledgerInput, () => this.adapter.botGoogleSetupStep(input))
  }

  async botGoogleSetupSet(input: Parameters<OrcaAdapter['botGoogleSetupSet']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('bot-google-setup-set', ledgerInput, () => this.adapter.botGoogleSetupSet(input))
  }

  async botGoogleSetupAnswer(input: Parameters<OrcaAdapter['botGoogleSetupAnswer']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('bot-google-setup-answered', ledgerInput, () => this.adapter.botGoogleSetupAnswer(input))
  }

  async botGoogleSetupDone(input: Parameters<OrcaAdapter['botGoogleSetupDone']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('bot-google-setup-done', ledgerInput, () => this.adapter.botGoogleSetupDone(input))
  }

  async botGoogleSetupFail(input: Parameters<OrcaAdapter['botGoogleSetupFail']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('bot-google-setup-failed', ledgerInput, () => this.adapter.botGoogleSetupFail(input))
  }

  async automationsWatchPr(input: Parameters<OrcaAdapter['automationsWatchPr']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('automation-watch-pr-created', ledgerInput, () => this.adapter.automationsWatchPr(input))
  }

  async docsAppend(input: Parameters<OrcaAdapter['docsAppend']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('doc-appended', ledgerInput, () => this.adapter.docsAppend(input))
  }

  async sheetsCreate(input: Parameters<OrcaAdapter['sheetsCreate']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('sheet-created', ledgerInput, () => this.adapter.sheetsCreate(input))
  }

  async sheetsAppend(input: Parameters<OrcaAdapter['sheetsAppend']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('sheet-appended', ledgerInput, () => this.adapter.sheetsAppend(input))
  }

  async driveUpload(input: Parameters<OrcaAdapter['driveUpload']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('drive-uploaded', ledgerInput, () => this.adapter.driveUpload(input))
  }

  async skillsShare(input: Parameters<OrcaAdapter['skillsShare']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('skill-shared', ledgerInput, () => this.adapter.skillsShare(input))
  }

  async botGoogleSetupNeedUser(input: Parameters<OrcaAdapter['botGoogleSetupNeedUser']>[0]): Promise<Record<string, unknown>> {
    const ledgerInput = { step: input.step, note: input.note }
    return this.mutating('bot-google-setup-need-user', ledgerInput, () => this.adapter.botGoogleSetupNeedUser(input))
  }

  async tabProfileCreate(input: Parameters<OrcaAdapter['tabProfileCreate']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('tab-profile-created', { ...input }, () => this.adapter.tabProfileCreate(input))
  }

  async tabProfileSet(input: Parameters<OrcaAdapter['tabProfileSet']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('tab-profile-set', { ...input }, () => this.adapter.tabProfileSet(input))
  }

  async tabProfileSetDefault(input: Parameters<OrcaAdapter['tabProfileSetDefault']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('tab-profile-default-set', { ...input }, () => this.adapter.tabProfileSetDefault(input))
  }

  async tabProfileUseDefault(input: Parameters<OrcaAdapter['tabProfileUseDefault']>[0]): Promise<Record<string, unknown>> {
    return this.mutating('tab-profile-default', { ...input }, () => this.adapter.tabProfileUseDefault(input))
  }

  async terminalSetPaneTitle(input: { terminal: string; title: string }): Promise<Record<string, unknown>> {
    return this.mutating('pane-renamed', { ...input }, () => this.adapter.terminalSetPaneTitle(input))
  }

  async terminalSplit(input: { terminal: string; direction?: string; command?: string; keepOpen?: boolean }): Promise<Record<string, unknown>> {
    return this.mutating('terminal-split', { ...input }, () => this.adapter.terminalSplit(input))
  }

  async terminalSwitch(input: { terminal: string }): Promise<Record<string, unknown>> {
    return this.mutating('terminal-switched', { ...input }, () => this.adapter.terminalSwitch(input))
  }

  async worktreeActivate(worktree: string): Promise<Record<string, unknown>> {
    return this.mutating('worktree-activated', { worktree }, () => this.adapter.worktreeActivate(worktree))
  }

  async worktreeCurrent(): Promise<Record<string, unknown>> {
    return (await this.adapter.worktreeCurrent()).result
  }

  async worktreeSet(input: { worktree: string; displayName?: string; issue?: string; pr?: string; linearIssue?: string; comment?: string; workspaceStatus?: string; unread?: boolean; read?: boolean }): Promise<Record<string, unknown>> {
    return this.mutating('worktree-metadata-set', { ...input }, () => this.adapter.worktreeSet(input))
  }

  async agentHooksOn(): Promise<Record<string, unknown>> {
    return this.mutating('agent-hooks-enabled', {}, () => this.adapter.agentHooksOn())
  }

  async agentHooksOff(): Promise<Record<string, unknown>> {
    return this.mutating('agent-hooks-disabled', {}, () => this.adapter.agentHooksOff())
  }

  async agentHooksPrepareCodex(): Promise<Record<string, unknown>> {
    return (await this.adapter.agentHooksPrepareCodex()).result
  }

  async agentHooksStatus(): Promise<Record<string, unknown>> {
    return (await this.adapter.agentHooksStatus()).result
  }

  async fileOpen(input: { path: string; line?: number; column?: number; worktree?: string; focus?: boolean }): Promise<Record<string, unknown>> {
    return this.mutating('file-opened', { ...input }, () => this.adapter.fileOpen(input))
  }

  async fileOpenChanged(input: { mode?: string; worktree?: string; focus?: boolean } = {}): Promise<Record<string, unknown>> {
    return this.mutating('file-changed-opened', { ...input }, () => this.adapter.fileOpenChanged(input))
  }

  async projectSetupClone(input: { project: string; host: string; url: string; destination: string; folderName?: string; displayName?: string }): Promise<Record<string, unknown>> {
    return this.mutating('project-setup-cloned', { ...input }, () => this.adapter.projectSetupClone(input))
  }

  async projectSetupCreate(input: { project: string; host: string; setupId?: string; path?: string; kind?: string; displayName?: string; worktreeBasePath?: string; gitUsername?: string; state?: string; method?: string }): Promise<Record<string, unknown>> {
    return this.mutating('project-setup-created', { ...input }, () => this.adapter.projectSetupCreate(input))
  }

  async projectSetupDelete(input: { setupId: string; host?: string; force?: boolean }): Promise<Record<string, unknown>> {
    return this.mutating('project-setup-deleted', { ...input }, () => this.adapter.projectSetupDelete(input))
  }

  async projectSetupUpdate(input: { setupId: string; host?: string; displayName?: string; path?: string; worktreeBasePath?: string; gitUsername?: string; kind?: string; state?: string; method?: string }): Promise<Record<string, unknown>> {
    return this.mutating('project-setup-updated', { ...input }, () => this.adapter.projectSetupUpdate(input))
  }

  async repoHide(input: { repo: string; host?: string }): Promise<Record<string, unknown>> {
    return this.mutating('repo-hidden', { ...input }, () => this.adapter.repoHide(input))
  }

  async repoUnhide(input: { repo: string; host?: string }): Promise<Record<string, unknown>> {
    return this.mutating('repo-unhidden', { ...input }, () => this.adapter.repoUnhide(input))
  }

  async repoSearchRefs(input: { repo: string; query: string; limit?: number }): Promise<Record<string, unknown>> {
    return (await this.adapter.repoSearchRefs(input)).result
  }

  async repoSetBaseRef(input: { repo: string; ref: string }): Promise<Record<string, unknown>> {
    return this.mutating('repo-base-ref-set', { ...input }, () => this.adapter.repoSetBaseRef(input))
  }

  async repoSet(input: { repo: string; externalWorktreeVisibility?: string; browserProfile?: string }): Promise<Record<string, unknown>> {
    return this.mutating('repo-visibility-set', { ...input }, () => this.adapter.repoSet(input))
  }

  async agentContext(input: { query?: string; detail?: boolean } = {}): Promise<Record<string, unknown>> {
    // W2110: the full schema document is ~357K chars — detail without a query would
    // dump it into the model context. Red-team ruling: detail requires query.
    if (input.detail === true && (input.query === undefined || input.query.trim() === '')) {
      throw new OrcaHubError('invalid-argument', 'agent-context detail requires query — the full schema document is ~357K chars; use query to select entries, or omit detail for the command-name list')
    }
    const doc = (await this.adapter.agentContext()).result
    const schemaVersion = typeof doc.schemaVersion === 'number' ? doc.schemaVersion : undefined
    const commandCount = typeof doc.commandCount === 'number' ? doc.commandCount : undefined
    const all = Array.isArray(doc.commands) ? (doc.commands as Array<Record<string, unknown>>) : []
    if (input.query !== undefined && input.query.trim() !== '') {
      const q = input.query.trim().toLowerCase()
      const hits = all.filter((entry) => {
        const hay = [entry.command, entry.summary, entry.usage].filter((v) => typeof v === 'string').join(' ').toLowerCase()
        return hay.includes(q)
      })
      return { schemaVersion, commandCount, matchedCount: hits.length, query: input.query, commands: hits }
    }
    if (input.detail === true) return { schemaVersion, commandCount, commands: all }
    return { schemaVersion, commandCount, commands: all.map((entry) => entry.command).filter((v): v is string => typeof v === 'string') }
  }
}
