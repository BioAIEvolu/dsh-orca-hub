import { OrcaHubComputer } from './hub-computer.ts'
import type { AutomationsCancelRunInput, AutomationsCreateInput, AutomationsEditInput, AutomationsRemoveInput, AutomationsRunInput, BotSetInput, BotToolsAddInput, BotToolsRmInput, ClaudeTeamsInput, EvalPageInput, ExecBrowserInput, OrcaAdapterT3d, SkillsInstallInput, SkillsUpdateInput } from './orca-adapter-t3d.ts'
import type { PluginCatalogAddInput, PluginCatalogRmInput, PluginCheckInput, PluginDevEmitInput, PluginDevHookInput, PluginDevLoadInput, PluginDevReloadInput, PluginDevRequestInput, PluginDevUnloadInput, PluginDevWatchInput, PluginDisableInput, PluginEnableInput, PluginInstallInput, PluginSystemOnInput, PluginTestInput, PluginUninstallInput, PluginUpdateInput } from './orca-adapter-t3d-plugin.ts'
import type { PluginSystemOffInput } from './orca-adapter-t3d-plugin.ts'

/** W2549 T3D: hub methods for the 42 T3D actions. */
export class OrcaHubT3d extends OrcaHubComputer {
  async skillsInstall(input: SkillsInstallInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('skills-installed', ledgerInput, () => (this.adapter as OrcaAdapterT3d).skillsInstall(input))
  }

  async skillsUpdate(input: SkillsUpdateInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('skills-updated', ledgerInput, () => (this.adapter as OrcaAdapterT3d).skillsUpdate(input))
  }

  async automationsCreate(input: AutomationsCreateInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('automation-created', ledgerInput, () => (this.adapter as OrcaAdapterT3d).automationsCreate(input))
  }

  async automationsEdit(input: AutomationsEditInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('automation-edited', ledgerInput, () => (this.adapter as OrcaAdapterT3d).automationsEdit(input))
  }

  async automationsRemove(input: AutomationsRemoveInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('automation-removed', ledgerInput, () => (this.adapter as OrcaAdapterT3d).automationsRemove(input))
  }

  async automationsRun(input: AutomationsRunInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('automation-run-started', ledgerInput, () => (this.adapter as OrcaAdapterT3d).automationsRun(input))
  }

  async automationsCancelRun(input: AutomationsCancelRunInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('automation-run-cancelled', ledgerInput, () => (this.adapter as OrcaAdapterT3d).automationsCancelRun(input))
  }

  async botSet(input: BotSetInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('bot-set', ledgerInput, () => (this.adapter as OrcaAdapterT3d).botSet(input))
  }

  async botToolsAdd(input: BotToolsAddInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('bot-tool-added', ledgerInput, () => (this.adapter as OrcaAdapterT3d).botToolsAdd(input))
  }

  async botToolsRm(input: BotToolsRmInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('bot-tool-removed', ledgerInput, () => (this.adapter as OrcaAdapterT3d).botToolsRm(input))
  }

  async claudeTeams(input: ClaudeTeamsInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('claude-teams-started', ledgerInput, () => (this.adapter as OrcaAdapterT3d).claudeTeams(input))
  }

  async pageEval(input: EvalPageInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('page-evaluated', ledgerInput, () => (this.adapter as OrcaAdapterT3d).evalPage(input))
  }

  async pageExec(input: ExecBrowserInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('browser-command-executed', ledgerInput, () => (this.adapter as OrcaAdapterT3d).execBrowser(input))
  }

  async pluginDisable(input: PluginDisableInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-disabled', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginDisable(input))
  }

  async pluginEnable(input: PluginEnableInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-enabled', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginEnable(input))
  }

  async pluginInstall(input: PluginInstallInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-installed', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginInstall(input))
  }

  async pluginUninstall(input: PluginUninstallInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-uninstalled', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginUninstall(input))
  }

  async pluginUpdate(input: PluginUpdateInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-updated', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginUpdate(input))
  }

  async pluginSystemOn(input: PluginSystemOnInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-system-enabled', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginSystemOn(input))
  }

  async pluginSystemOff(input: PluginSystemOffInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-system-disabled', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginSystemOff(input))
  }

  async pluginCatalogAdd(input: PluginCatalogAddInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-catalog-added', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginCatalogAdd(input))
  }

  async pluginCatalogRm(input: PluginCatalogRmInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-catalog-removed', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginCatalogRm(input))
  }

  async pluginCheck(input: PluginCheckInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-checked', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginCheck(input))
  }

  async pluginTest(input: PluginTestInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-tested', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginTest(input))
  }

  async pluginDevEmit(input: PluginDevEmitInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-dev-event-emitted', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginDevEmit(input))
  }

  async pluginDevHook(input: PluginDevHookInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-dev-hook-run', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginDevHook(input))
  }

  async pluginDevLoad(input: PluginDevLoadInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-dev-loaded', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginDevLoad(input))
  }

  async pluginDevReload(input: PluginDevReloadInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-dev-reloaded', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginDevReload(input))
  }

  async pluginDevRequest(input: PluginDevRequestInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-dev-request-handled', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginDevRequest(input))
  }

  async pluginDevUnload(input: PluginDevUnloadInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-dev-unloaded', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginDevUnload(input))
  }

  async pluginDevWatch(input: PluginDevWatchInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('plugin-dev-watch-started', ledgerInput, () => (this.adapter as OrcaAdapterT3d).pluginDevWatch(input))
  }
}
