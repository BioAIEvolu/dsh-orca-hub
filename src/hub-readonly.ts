import { OrcaHubEmulator } from './hub-emulator.ts'
import { OrcaHubError } from './errors.ts'
import type { HubExternalEvent } from './hub-core.ts'
import type { OrcaServeInput } from './orca-adapter-core.ts'

/** W2145 B3: read-only surface (15 actions) — plain reads, no ledger entries. */
export class OrcaHubReadonly extends OrcaHubEmulator {
  /** W2511 T3C: confirmed-write exception in the account/read-only family. */
  async accountAdd(input: { agent?: string; label?: string; integration?: string; method?: string; answer?: string | string[] }): Promise<Record<string, unknown>> {
    const ledgerInput = { agent: input.agent, label: input.label, integration: input.integration, method: input.method }
    return this.mutating('account-added', ledgerInput, () => this.adapter.accountAdd(input))
  }

  async accountRm(input: { agent: string; account: string }): Promise<Record<string, unknown>> {
    const ledgerInput = { agent: input.agent, account: input.account }
    return this.mutating('account-removed', ledgerInput, () => this.adapter.accountRm(input))
  }

  async accountSelect(input: { agent: string; account: string }): Promise<Record<string, unknown>> {
    const ledgerInput = { agent: input.agent, account: input.account }
    return this.mutating('account-selected', ledgerInput, () => this.adapter.accountSelect(input))
  }

  async accountList(input: { agent?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.accountList(input)).result
  }

  async authLogin(input: { org?: string; switch?: boolean; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, environment: _environment, ...ledgerInput } = input
    return this.mutating('auth-logged-in', ledgerInput, () => this.adapter.authLogin(input))
  }

  async authLogout(input: { pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, environment: _environment, ...ledgerInput } = input
    return this.mutating('auth-logged-out', ledgerInput, () => this.adapter.authLogout(input))
  }

  async authStatus(): Promise<Record<string, unknown>> {
    return (await this.adapter.authStatus()).result
  }

  async artifactsList(input: { cursor?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.artifactsList(input)).result
  }

  async automationsList(): Promise<Record<string, unknown>> {
    return (await this.adapter.automationsList()).result
  }

  async automationsRuns(input: { automationId?: string; limit?: number; cursor?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.automationsRuns(input)).result
  }

  async automationsShow(input: { automationId: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.automationsShow(input)).result
  }

  async automationsTriggerOptions(input: { bot?: string; source?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.automationsTriggerOptions(input)).result
  }

  async botAsks(): Promise<Record<string, unknown>> {
    return (await this.adapter.botAsks()).result
  }

  async botChats(input: { bot?: string; all?: boolean } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.botChats(input)).result
  }

  async botConnectors(): Promise<Record<string, unknown>> {
    return (await this.adapter.botConnectors()).result
  }

  async botList(): Promise<Record<string, unknown>> {
    return (await this.adapter.botList()).result
  }

  async botTools(input: { bot?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.botTools(input)).result
  }

  async skillsGet(input: { topic: string; full?: boolean; reference?: string; references?: boolean }): Promise<Record<string, unknown>> {
    return (await this.adapter.skillsGet(input)).result
  }

  async skillsInstalled(): Promise<Record<string, unknown>> {
    return (await this.adapter.skillsInstalled()).result
  }

  async skillsList(): Promise<Record<string, unknown>> {
    return (await this.adapter.skillsList()).result
  }

  // ---- W2260 B1: local pure reads (12) — plain reads, no ledger entries.

  async windowList(): Promise<Record<string, unknown>> {
    return (await this.adapter.windowList()).result
  }

  async diagnosticsMemory(input: { pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.diagnosticsMemory(input)).result
  }

  async mcpList(input: { pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.mcpList(input)).result
  }

  async vmRecipeDoctor(input: { recipeId: string; repoPath?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.vmRecipeDoctor(input)).result
  }

  async terminalDaemonStatus(input: { pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.terminalDaemonStatus(input)).result
  }

  async terminalDaemonRestart(input: { pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    return this.mutating('terminal-daemon-restarted', {}, () => this.adapter.terminalDaemonRestart(input))
  }

  async cookieSources(input: { pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.cookieSources(input)).result
  }

  async ports(input: { worktree?: string; all?: boolean; pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.ports(input)).result
  }

  async hostList(input: { includeWsl?: boolean } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.hostList(input)).result
  }

  async hostRm(input: { host: string }): Promise<Record<string, unknown>> {
    return this.mutating('host-removed', { host: input.host }, () => this.adapter.hostRm(input))
  }

  async serveServiceStatus(): Promise<Record<string, unknown>> {
    return (await this.adapter.serveServiceStatus()).result
  }

  async serveResetIdentity(): Promise<Record<string, unknown>> {
    return this.mutating('serve-identity-reset', {}, () => this.adapter.serveResetIdentity())
  }

  async serveRestoreResume(): Promise<Record<string, unknown>> {
    return this.mutating('serve-restore-resumed', {}, () => this.adapter.serveRestoreResume())
  }

  async serveServiceInstall(input: { port?: number; bind?: string; pairingAddress?: string; allowPublic?: boolean; refusePublic?: boolean; command?: string; dryRun?: boolean } = {}): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined))
    return this.mutating('serve-service-installed', ledgerInput, () => this.adapter.serveServiceInstall(input))
  }

  async serveServiceUninstall(): Promise<Record<string, unknown>> {
    return this.mutating('serve-service-uninstalled', {}, () => this.adapter.serveServiceUninstall())
  }

  async serve(input: OrcaServeInput = {}): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined))
    return this.mutating('serve-started', ledgerInput, () => this.adapter.serve(input))
  }

  async environmentList(): Promise<Record<string, unknown>> {
    return (await this.adapter.environmentList()).result
  }

  async environmentShow(input: { environment: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.environmentShow(input)).result
  }

  async environmentAdd(input: { name: string; pairingCode: string }): Promise<Record<string, unknown>> {
    return this.mutating('environment-added', { name: input.name }, () => this.adapter.environmentAdd(input))
  }

  async environmentRm(input: { environment: string }): Promise<Record<string, unknown>> {
    return this.mutating('environment-removed', { environment: input.environment }, () => this.adapter.environmentRm(input))
  }

  async environmentForget(input: { environment: string }): Promise<Record<string, unknown>> {
    return this.mutating('environment-forgotten', { environment: input.environment }, () => this.adapter.environmentForget(input))
  }

  async environmentRollback(input: { environment: string }): Promise<Record<string, unknown>> {
    return this.mutating('environment-rolled-back', { environment: input.environment }, () => this.adapter.environmentRollback(input))
  }

  async environmentStop(input: { environment: string }): Promise<Record<string, unknown>> {
    return this.mutating('environment-stopped', { environment: input.environment }, () => this.adapter.environmentStop(input))
  }

  async environmentCancelStop(input: { environment: string }): Promise<Record<string, unknown>> {
    return this.mutating('environment-stop-cancelled', { environment: input.environment }, () => this.adapter.environmentCancelStop(input))
  }

  async environmentUpdate(input: { environment: string; force?: boolean; yes?: boolean }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      environment: input.environment,
      ...(input.force === undefined ? {} : { force: input.force }),
      ...(input.yes === undefined ? {} : { yes: input.yes }),
    }
    return this.mutating('environment-updated', ledgerInput, () => this.adapter.environmentUpdate(input))
  }

  async environmentRecover(input: { environment: string; acceptChangedState?: boolean; yes?: boolean }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      environment: input.environment,
      ...(input.acceptChangedState === undefined ? {} : { acceptChangedState: input.acceptChangedState }),
      ...(input.yes === undefined ? {} : { yes: input.yes }),
    }
    return this.mutating('environment-recovered', ledgerInput, () => this.adapter.environmentRecover(input))
  }

  async profileStateExports(input: { profileId?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.profileStateExports(input)).result
  }

  async profileStateRollback(input: { repair?: boolean; backup?: string; revision?: string; currentJson?: boolean; currentSqlite?: boolean; latestJson?: boolean; profileId?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      ...(input.repair === true ? { repair: true } : {}),
      ...(input.backup === undefined ? {} : { backup: input.backup }),
      ...(input.revision === undefined ? {} : { revision: input.revision }),
      ...(input.currentJson === true ? { currentJson: true } : {}),
      ...(input.currentSqlite === true ? { currentSqlite: true } : {}),
      ...(input.latestJson === true ? { latestJson: true } : {}),
      ...(input.profileId === undefined ? {} : { profileId: input.profileId }),
    }
    return this.mutating('profile-state-rolled-back', ledgerInput, () => this.adapter.profileStateRollback(input))
  }
  // W2335 B2 T1 余量（19 条外部/GUI 只读）

  async vmEnvDoctor(input: { path?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.vmEnvDoctor(input)).result
  }
  async tabProfileList(input: { pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.tabProfileList(input)).result
  }
  async tabProfileShow(input: { page: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.tabProfileShow(input)).result
  }
  async pairDevices(input: { pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.pairDevices(input)).result
  }
  async pairMobile(input: { targetHost?: string; pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    const ledgerInput = {
      ...(input.targetHost === undefined ? {} : { targetHost: input.targetHost }),
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    return this.mutating('pairing-offer-created', ledgerInput, () => this.adapter.pairMobile(input))
  }
  async pairRevoke(input: { id: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      id: input.id,
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    return this.mutating('pairing-access-revoked', ledgerInput, () => this.adapter.pairRevoke(input))
  }
  async pair(input: { mobile?: boolean; relay?: boolean; address?: string; grantDesktopControl?: boolean; rotate?: boolean; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('pairing-offer-created', ledgerInput, () => this.adapter.pair(input))
  }
  async search(input: { query: string; scope?: string; fresh?: boolean; limit?: number; cursor?: string; agent?: string; path?: string; since?: string; sort?: string; debug?: boolean; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.search(input)).result
  }
  async environmentStatus(input: { environment: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.environmentStatus(input)).result
  }
  async workspaceCleanupPreview(input: { pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.workspaceCleanupPreview(input)).result
  }
  async workspaceCleanupReport(input: { pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.workspaceCleanupReport(input)).result
  }
  async workspaceCleanupRun(input: { pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    return this.mutating('workspaces-cleaned', {}, () => this.adapter.workspaceCleanupRun(input))
  }
  async referenceFind(input: { query: string; worktree?: string; repo?: string; includeArchived?: boolean; limit?: number; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.referenceFind(input)).result
  }
  async referenceList(input: { worktree: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.referenceList(input)).result
  }
  async pluginList(input: { pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.pluginList(input)).result
  }
  async pluginRestart(input: { plugin: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = {
      plugin: input.plugin,
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    return this.mutating('plugin-restarted', ledgerInput, () => this.adapter.pluginRestart(input))
  }
  async pluginLogs(input: { plugin: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const kind = 'plugin-logs-read'
    const ledgerInput = {
      plugin: input.plugin,
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    }
    this.emitPlan(kind, ledgerInput)
    try {
      const call = await this.adapter.pluginLogs(input)
      const at = Date.now()
      const safeEvent: HubExternalEvent = { kind, op: call.verb, input: ledgerInput, result: { read: true }, at }
      this.options.onEvent?.(safeEvent)
      this.options.onLedger?.({ ...safeEvent, phase: 'done' })
      this.journal.append({ at, kind, phase: 'done', op: call.verb })
      return call.result
    } catch (error) {
      const safeError = error instanceof OrcaHubError && error.code === 'invalid-argument'
        ? error
        : new OrcaHubError('runtime-error', 'plugin-logs failed')
      this.journal.append({ at: Date.now(), kind, phase: 'failed', error: safeError.message })
      throw safeError
    }
  }
  async pluginInspect(input: { path: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.pluginInspect(input)).result
  }
  async pluginValidate(input: { path: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.pluginValidate(input)).result
  }
  async pluginCatalogList(input: { pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.pluginCatalogList(input)).result
  }
  async pluginReleaseEntry(input: { dir: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.pluginReleaseEntry(input)).result
  }
  async speechOpenaiKeyStatus(input: { pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.speechOpenaiKeyStatus(input)).result
  }
  async speechOpenaiKeySet(input: { key: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = input.environment === undefined ? {} : { environment: input.environment }
    return this.mutating('speech-openai-key-set', ledgerInput, () => this.adapter.speechOpenaiKeySet(input))
  }
  async speechOpenaiKeyClear(input: { pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    const ledgerInput = input.environment === undefined ? {} : { environment: input.environment }
    return this.mutating('speech-openai-key-cleared', ledgerInput, () => this.adapter.speechOpenaiKeyClear(input))
  }
  async botImportSources(input: { pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.botImportSources(input)).result
  }
  async botImportRead(input: { path: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.botImportRead(input)).result
  }
  async botGoogleSetupShow(input: { pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.botGoogleSetupShow(input)).result
  }

}
