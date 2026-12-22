import { spawn as nodeSpawn } from 'node:child_process'
import { OrcaAdapterComputer } from './orca-adapter-computer.ts'
import { OrcaHubError } from './errors.ts'
import { resolveOrcaBinary } from './orca-adapter-core.ts'
import type { OrcaCall } from './orca-adapter-core.ts'

/** W2549 T3D: plugin-family adapter methods (24 actions); split for the 800-line budget. */
export interface PluginCatalogAddInput {
  source: string
  ref?: string
  approve?: string
  pairingCode?: string
  environment?: string
}

export interface PluginCatalogRmInput {
  catalog: string
  pairingCode?: string
  environment?: string
}

export interface PluginDisableInput {
  plugin: string
  pairingCode?: string
  environment?: string
}

export interface PluginEnableInput {
  plugin: string
  approve?: string
  pairingCode?: string
  environment?: string
}

export interface PluginInstallInput {
  source: string
  ref?: string
  catalog?: string
  approve?: string
  pairingCode?: string
  environment?: string
}

export interface PluginUninstallInput {
  plugin: string
  pairingCode?: string
  environment?: string
}

export interface PluginSystemOnInput {
  pairingCode?: string
  environment?: string
}

export interface PluginSystemOffInput {
  pairingCode?: string
  environment?: string
}

export interface PluginUpdateInput {
  plugin?: string
  all?: boolean
  approve?: string
  pairingCode?: string
  environment?: string
}

export interface PluginCheckInput {
  dir?: string
  pairingCode?: string
  environment?: string
}

export interface PluginTestInput {
  dir?: string
  pairingCode?: string
  environment?: string
}

export interface PluginDevEmitInput {
  target: string
  event: string
  data?: string
  pairingCode?: string
  environment?: string
}

export interface PluginDevHookInput {
  target: string
  hook: string
  data: string
  pairingCode?: string
  environment?: string
}

export interface PluginDevLoadInput {
  dir: string
  approve?: string
  pairingCode?: string
  environment?: string
}

export interface PluginDevReloadInput {
  dir?: string
  approve?: string
  pairingCode?: string
  environment?: string
}

export interface PluginDevRequestInput {
  target: string
  name: string
  data?: string
  panel?: string
  timeoutMs?: number
  pairingCode?: string
  environment?: string
}

export interface PluginDevUnloadInput {
  target: string
  pairingCode?: string
  environment?: string
}

export interface PluginDevWatchInput {
  dir: string
  approve?: string
  check?: boolean
  shot?: string
  shotPanel?: string
  pairingCode?: string
  environment?: string
}

export class OrcaAdapterT3dPlugin extends OrcaAdapterComputer {
  async pluginInstall(input: PluginInstallInput): Promise<OrcaCall> {
    if (typeof input.source !== 'string' || input.source.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'plugin-install source must be a non-empty string')
    }
    for (const [key, value] of Object.entries({
      ref: input.ref, catalog: input.catalog, approve: input.approve,
      pairingCode: input.pairingCode, environment: input.environment,
    })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `plugin-install ${key} must be a non-empty string`)
      }
    }

    const flags: string[] = [input.source]
    if (input.ref !== undefined) flags.push('--ref', input.ref)
    if (input.catalog !== undefined) flags.push('--catalog', input.catalog)
    if (input.approve !== undefined) flags.push('--approve', input.approve)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('plugin-install', flags)
  }

  async pluginEnable(input: PluginEnableInput): Promise<OrcaCall> {
    if (typeof input.plugin !== 'string' || input.plugin.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'plugin-enable plugin must be a non-empty string')
    }
    for (const [key, value] of Object.entries({
      approve: input.approve, pairingCode: input.pairingCode, environment: input.environment,
    })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `plugin-enable ${key} must be a non-empty string`)
      }
    }
    const flags: string[] = [input.plugin]
    if (input.approve !== undefined) flags.push('--approve', input.approve)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('plugin-enable', flags)
  }

  async pluginDisable(input: PluginDisableInput): Promise<OrcaCall> {
    if (typeof input.plugin !== 'string' || input.plugin.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'plugin-disable plugin must be a non-empty string')
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `plugin-disable ${key} must be a non-empty string`)
      }
    }
    const flags = [input.plugin, ...this.remoteTargetFlags(input)]
    return this.call('plugin-disable', flags)
  }

  async pluginUninstall(input: PluginUninstallInput): Promise<OrcaCall> {
    if (typeof input.plugin !== 'string' || input.plugin.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'plugin-uninstall plugin must be a non-empty string')
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `plugin-uninstall ${key} must be a non-empty string`)
      }
    }
    const flags = [input.plugin, ...this.remoteTargetFlags(input)]
    return this.call('plugin-uninstall', flags)
  }

  async pluginUpdate(input: PluginUpdateInput): Promise<OrcaCall> {
    if (input.all !== undefined && typeof input.all !== 'boolean') {
      throw new OrcaHubError('invalid-argument', 'plugin-update all must be a boolean')
    }
    if (input.plugin !== undefined && (typeof input.plugin !== 'string' || input.plugin.trim() === '')) {
      throw new OrcaHubError('invalid-argument', 'plugin-update plugin must be a non-empty string')
    }
    if (input.plugin !== undefined && input.all !== undefined) {
      throw new OrcaHubError('invalid-argument', 'plugin-update accepts exactly one of plugin or all:true')
    }
    if (input.plugin === undefined && input.all !== true) {
      throw new OrcaHubError('invalid-argument', 'plugin-update requires exactly one of plugin or all:true')
    }
    for (const [key, value] of Object.entries({
      approve: input.approve, pairingCode: input.pairingCode, environment: input.environment,
    })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `plugin-update ${key} must be a non-empty string`)
      }
    }

    const flags: string[] = [input.plugin !== undefined ? input.plugin : '--all']
    if (input.approve !== undefined) flags.push('--approve', input.approve)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('plugin-update', flags)
  }

  async pluginSystemOn(input: PluginSystemOnInput): Promise<OrcaCall> {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      throw new OrcaHubError('invalid-argument', 'plugin-system-on requires an object of remote selectors')
    }
    for (const key of Object.keys(input)) {
      if (key !== 'pairingCode' && key !== 'environment') {
        throw new OrcaHubError('invalid-argument', `plugin-system-on does not accept ${key}`)
      }
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `plugin-system-on ${key} must be a non-empty string`)
      }
    }
    return this.call('plugin-system-on', ['on', ...this.remoteTargetFlags(input)])
  }

  async pluginSystemOff(input: PluginSystemOffInput): Promise<OrcaCall> {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      throw new OrcaHubError('invalid-argument', 'plugin-system-off requires an object of remote selectors')
    }
    for (const key of Object.keys(input)) {
      if (key !== 'pairingCode' && key !== 'environment') {
        throw new OrcaHubError('invalid-argument', 'plugin-system-off does not accept ' + key)
      }
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'plugin-system-off ' + key + ' must be a non-empty string')
      }
    }
    return this.call('plugin-system-off', ['off', ...this.remoteTargetFlags(input)])
  }

  async pluginCatalogAdd(input: PluginCatalogAddInput): Promise<OrcaCall> {
    if (typeof input.source !== 'string' || input.source.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'plugin-catalog-add source must be a non-empty string')
    }
    const strings = {
      ref: input.ref, approve: input.approve,
      pairingCode: input.pairingCode, environment: input.environment,
    }
    for (const [key, value] of Object.entries(strings)) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `plugin-catalog-add ${key} must be a non-empty string`)
      }
    }

    const flags: string[] = ['add', input.source]
    if (input.ref !== undefined) flags.push('--ref', input.ref)
    if (input.approve !== undefined) flags.push('--approve', input.approve)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('plugin-catalog-add', flags)
  }

  async pluginCatalogRm(input: PluginCatalogRmInput): Promise<OrcaCall> {
    if (typeof input.catalog !== 'string' || input.catalog.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'plugin-catalog-rm catalog must be a non-empty string')
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `plugin-catalog-rm ${key} must be a non-empty string`)
      }
    }

    const flags = ['rm', input.catalog, ...this.remoteTargetFlags(input)]
    return this.call('plugin-catalog-rm', flags)
  }

  async pluginCheck(input: PluginCheckInput): Promise<OrcaCall> {
    if (input.dir !== undefined && (typeof input.dir !== 'string' || input.dir.trim() === '')) {
      throw new OrcaHubError('invalid-argument', 'plugin-check dir must be a non-empty string when provided')
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `plugin-check ${key} must be a non-empty string`)
      }
    }

    const flags = [...(input.dir !== undefined ? [input.dir] : []), ...this.remoteTargetFlags(input)]
    return this.call('plugin-check', flags)
  }

  async pluginTest(input: PluginTestInput): Promise<OrcaCall> {
    if (input.dir !== undefined && (typeof input.dir !== 'string' || input.dir.trim() === '')) {
      throw new OrcaHubError('invalid-argument', 'plugin-test dir must be a non-empty string when provided')
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `plugin-test ${key} must be a non-empty string`)
      }
    }

    const flags = [...(input.dir !== undefined ? [input.dir] : []), ...this.remoteTargetFlags(input)]
    return this.call('plugin-test', flags)
  }

  async pluginDevEmit(input: PluginDevEmitInput): Promise<OrcaCall> {
    for (const [key, value] of Object.entries({ target: input.target, event: input.event })) {
      if (typeof value !== 'string' || value.trim() === '') {
        throw new OrcaHubError('invalid-argument', `plugin-dev-emit ${key} must be a non-empty string`)
      }
    }
    if (input.data !== undefined) {
      if (typeof input.data !== 'string') {
        throw new OrcaHubError('invalid-argument', 'plugin-dev-emit data must be a valid JSON string')
      }
      try { JSON.parse(input.data) } catch {
        throw new OrcaHubError('invalid-argument', 'plugin-dev-emit data must be a valid JSON string')
      }
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `plugin-dev-emit ${key} must be a non-empty string`)
      }
    }

    const flags = ['emit', input.target, input.event]
    if (input.data !== undefined) flags.push('--data', input.data)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('plugin-dev-emit', flags)
  }

  async pluginDevHook(input: PluginDevHookInput): Promise<OrcaCall> {
    for (const [key, value] of Object.entries({ target: input.target, hook: input.hook })) {
      if (typeof value !== 'string' || value.trim() === '') {
        throw new OrcaHubError('invalid-argument', 'plugin-dev-hook target and hook must be non-empty strings')
      }
    }
    if (typeof input.data !== 'string') {
      throw new OrcaHubError('invalid-argument', 'plugin-dev-hook data must be a valid JSON string')
    }
    try { JSON.parse(input.data) } catch {
      throw new OrcaHubError('invalid-argument', 'plugin-dev-hook data must be a valid JSON string')
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'plugin-dev-hook remote selectors must be non-empty strings')
      }
    }

    const flags = ['hook', input.target, input.hook, '--data', input.data, ...this.remoteTargetFlags(input)]
    return this.call('plugin-dev-hook', flags)
  }

  async pluginDevLoad(input: PluginDevLoadInput): Promise<OrcaCall> {
    if (typeof input.dir !== 'string' || input.dir.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'plugin-dev-load dir must be a non-empty string')
    }
    for (const [key, value] of Object.entries({ approve: input.approve })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `plugin-dev-load ${key} must be a non-empty string`)
      }
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `plugin-dev-load ${key} must be a non-empty string`)
      }
    }

    const flags = ['load', input.dir]
    if (input.approve !== undefined) flags.push('--approve', input.approve)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('plugin-dev-load', flags)
  }

  async pluginDevReload(input: PluginDevReloadInput): Promise<OrcaCall> {
    for (const [key, value] of Object.entries({
      dir: input.dir, approve: input.approve,
      pairingCode: input.pairingCode, environment: input.environment,
    })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `plugin-dev-reload ${key} must be a non-empty string when provided`)
      }
    }

    const flags = ['reload', ...(input.dir !== undefined ? [input.dir] : [])]
    if (input.approve !== undefined) flags.push('--approve', input.approve)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('plugin-dev-reload', flags)
  }

  async pluginDevRequest(input: PluginDevRequestInput): Promise<OrcaCall> {
    for (const [key, value] of Object.entries({ target: input.target, name: input.name })) {
      if (typeof value !== 'string' || value.trim() === '') {
        throw new OrcaHubError('invalid-argument', `plugin-dev-request ${key} must be a non-empty string`)
      }
    }
    for (const [key, value] of Object.entries({
      panel: input.panel, pairingCode: input.pairingCode, environment: input.environment,
    })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `plugin-dev-request ${key} must be a non-empty string`)
      }
    }
    if (input.data !== undefined) {
      if (typeof input.data !== 'string') {
        throw new OrcaHubError('invalid-argument', 'plugin-dev-request data must be a valid JSON string')
      }
      try { JSON.parse(input.data) } catch {
        throw new OrcaHubError('invalid-argument', 'plugin-dev-request data must be a valid JSON string')
      }
    }
    if (input.timeoutMs !== undefined && (!Number.isInteger(input.timeoutMs) || input.timeoutMs < 1 || input.timeoutMs > 120000)) {
      throw new OrcaHubError('invalid-argument', 'plugin-dev-request timeoutMs must be an integer from 1 to 120000')
    }

    const flags = ['request', input.target, input.name]
    if (input.data !== undefined) flags.push('--data', input.data)
    if (input.panel !== undefined) flags.push('--panel', input.panel)
    if (input.timeoutMs !== undefined) flags.push('--timeout-ms', String(input.timeoutMs))
    flags.push(...this.remoteTargetFlags(input))
    return this.call('plugin-dev-request', flags)
  }

  async pluginDevUnload(input: PluginDevUnloadInput): Promise<OrcaCall> {
    if (typeof input.target !== 'string' || input.target.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'plugin-dev-unload target must be a non-empty string')
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `plugin-dev-unload ${key} must be a non-empty string`)
      }
    }

    const flags = ['unload', input.target, ...this.remoteTargetFlags(input)]
    return this.call('plugin-dev-unload', flags)
  }

  async pluginDevWatch(input: PluginDevWatchInput): Promise<OrcaCall> {
    if (typeof input.dir !== 'string' || input.dir.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'plugin-dev-watch dir must be a non-empty string')
    }
    for (const [key, value] of Object.entries({
      approve: input.approve, shot: input.shot, shotPanel: input.shotPanel,
      pairingCode: input.pairingCode, environment: input.environment,
    })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'plugin-dev-watch ' + key + ' must be a non-empty string')
      }
    }
    if (input.check !== undefined && typeof input.check !== 'boolean') {
      throw new OrcaHubError('invalid-argument', 'plugin-dev-watch check must be a boolean')
    }

    const flags: string[] = ['watch', input.dir]
    if (input.approve !== undefined) flags.push('--approve', input.approve)
    if (input.check === true) flags.push('--check')
    if (input.shot !== undefined) flags.push('--shot', input.shot)
    if (input.shotPanel !== undefined) flags.push('--shot-panel', input.shotPanel)
    flags.push(...this.remoteTargetFlags(input))
    const args = this.buildArgs('plugin-dev-watch', flags)
    if (this.options.dryRun === true) return { verb: 'plugin-dev-watch', args, result: { dryRun: true } }

    const binary = resolveOrcaBinary(this.options)
    const env = { ...process.env, ...this.options.env }
    const cwd = this.options.cwd ?? (this.options.env?.ORCA_CWD?.trim() || process.cwd())
    const runner = this.options.detachedSpawn ?? nodeSpawn
    return new Promise<OrcaCall>((resolve, reject) => {
      let child: ReturnType<typeof nodeSpawn>
      try {
        child = runner(binary, args.slice(1), { detached: true, stdio: 'ignore', windowsHide: true, cwd, env })
      } catch (error) {
        reject(new OrcaHubError('spawn-failed', 'Orca plugin dev watch failed to start: ' + (error instanceof Error ? error.message : String(error))))
        return
      }
      child.once('error', (error) => {
        reject(new OrcaHubError('spawn-failed', 'Orca plugin dev watch failed to start: ' + error.message))
      })
      child.once('spawn', () => {
        try {
          child.unref()
          resolve({ verb: 'plugin-dev-watch', args, result: { started: true, pid: child.pid ?? null } })
        } catch (error) {
          reject(new OrcaHubError('spawn-failed', 'Orca plugin dev watch failed to detach: ' + (error instanceof Error ? error.message : String(error))))
        }
      })
    })
  }
}
