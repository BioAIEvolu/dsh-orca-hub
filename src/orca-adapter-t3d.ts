import { OrcaAdapterT3dPlugin } from './orca-adapter-t3d-plugin.ts'
import { OrcaHubError } from './errors.ts'
import type { OrcaCall } from './orca-adapter-core.ts'

export interface AutomationsCreateInput {
  name: string
  prompt: string
  trigger?: string
  schedule?: string
  time?: string
  day?: number
  timezone?: string
  events?: string | string[]
  once?: boolean
  by?: string
  provider?: string
  extraAgentArgs?: string
  bot?: string
  agent?: string
  model?: string
  effort?: string
  runsIn?: string
  resultsTo?: string
  item?: number
  precheck?: string
  precheckTimeout?: number
  repo?: string
  workspace?: string
  project?: string
  host?: string
  projectHostSetup?: string
  sourceContext?: string
  workspaceMode?: string
  baseBranch?: string
  setup?: string
  enable?: boolean
  disable?: boolean
  reuseSession?: boolean
  freshSession?: boolean
  missedRunGraceMinutes?: number
  pairingCode?: string
  environment?: string
}

export interface AutomationsEditInput extends Omit<AutomationsCreateInput, 'name' | 'prompt' | 'bot'> {
  automationId: string
  name?: string
  prompt?: string
  item?: number
}

export interface AutomationsRemoveInput {
  automationId: string
  pairingCode?: string
  environment?: string
}

export interface AutomationsRunInput {
  automationId: string
  pairingCode?: string
  environment?: string
}

export interface AutomationsCancelRunInput {
  automationId: string
  run: string
  pairingCode?: string
  environment?: string
}

export interface BotSetInput {
  bot: string
  agent?: string
  model?: string
  effort?: string
  pairingCode?: string
  environment?: string
}

export interface BotToolsAddInput {
  source: string
  name?: string
  bot?: string
  pairingCode?: string
  environment?: string
}

export interface BotToolsRmInput {
  name: string
  bot?: string
  pairingCode?: string
  environment?: string
}

export interface ClaudeTeamsInput {
  claudeArgs?: string | string[]
  pairingCode?: string
  environment?: string
}

export interface EvalPageInput {
  expression: string
  worktree?: string
  expectUrl?: string
  page?: string
  pairingCode?: string
  environment?: string
}

export interface ExecBrowserInput {
  command: string
  worktree?: string
  page?: string
  pairingCode?: string
  environment?: string
}

export interface SkillsInstallInput {
  skill?: string | string[]
  all?: boolean
  agent?: string
  local?: boolean
  force?: boolean
  dryRun?: boolean
  pairingCode?: string
  environment?: string
}

export interface SkillsUpdateInput {
  skill?: string | string[]
  all?: boolean
  agent?: string
  local?: boolean
  force?: boolean
  dryRun?: boolean
  pairingCode?: string
  environment?: string
}

/** W2549 T3D: non-plugin T3D adapter methods (18 actions). */
export class OrcaAdapterT3d extends OrcaAdapterT3dPlugin {
  async skillsUpdate(input: SkillsUpdateInput): Promise<OrcaCall> {
    const skills = input.skill === undefined ? [] : typeof input.skill === 'string' ? [input.skill] : input.skill
    if (!Array.isArray(skills) || ![...skills].every((skill) => typeof skill === 'string' && skill.trim() !== '')) {
      throw new OrcaHubError('invalid-argument', 'skills-update skill must be a non-empty string or an array of non-empty strings')
    }
    for (const [key, value] of Object.entries({ agent: input.agent, pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'skills-update ' + key + ' must be a non-empty string')
      }
    }
    for (const [key, value] of Object.entries({ all: input.all, local: input.local, force: input.force, dryRun: input.dryRun })) {
      if (value !== undefined && typeof value !== 'boolean') {
        throw new OrcaHubError('invalid-argument', 'skills-update ' + key + ' must be a boolean')
      }
    }

    const flags: string[] = []
    for (const skill of skills) flags.push('--skill', skill)
    if (input.all === true) flags.push('--all')
    if (input.agent !== undefined) flags.push('--agent', input.agent)
    if (input.local === true) flags.push('--local')
    if (input.force === true) flags.push('--force')
    if (input.dryRun === true) flags.push('--dry-run')
    flags.push(...this.remoteTargetFlags(input))
    return this.call('skills-update', flags)
  }

  async skillsInstall(input: SkillsInstallInput): Promise<OrcaCall> {
    const skills = input.skill === undefined ? [] : typeof input.skill === 'string' ? [input.skill] : input.skill
    if (!Array.isArray(skills) || ![...skills].every((skill) => typeof skill === 'string' && skill.trim() !== '')) {
      throw new OrcaHubError('invalid-argument', 'skills-install skill must be a non-empty string or an array of non-empty strings')
    }
    for (const [key, value] of Object.entries({ agent: input.agent, pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `skills-install ${key} must be a non-empty string`)
      }
    }
    for (const [key, value] of Object.entries({ all: input.all, local: input.local, force: input.force, dryRun: input.dryRun })) {
      if (value !== undefined && typeof value !== 'boolean') {
        throw new OrcaHubError('invalid-argument', `skills-install ${key} must be a boolean`)
      }
    }

    const flags: string[] = []
    for (const skill of skills) flags.push('--skill', skill)
    if (input.all === true) flags.push('--all')
    if (input.agent !== undefined) flags.push('--agent', input.agent)
    if (input.local === true) flags.push('--local')
    if (input.force === true) flags.push('--force')
    if (input.dryRun === true) flags.push('--dry-run')
    flags.push(...this.remoteTargetFlags(input))
    return this.call('skills-install', flags)
  }

  async automationsCreate(input: AutomationsCreateInput): Promise<OrcaCall> {
    const required = { name: input.name, prompt: input.prompt }
    for (const [key, value] of Object.entries(required)) {
      if (typeof value !== 'string' || value.trim() === '') {
        throw new OrcaHubError('invalid-argument', `automations-create ${key} must be a non-empty string`)
      }
    }
    const strings = {
      trigger: input.trigger, schedule: input.schedule, time: input.time, timezone: input.timezone, by: input.by,
      provider: input.provider, bot: input.bot, agent: input.agent, model: input.model, effort: input.effort,
      runsIn: input.runsIn, resultsTo: input.resultsTo, precheck: input.precheck, repo: input.repo,
      workspace: input.workspace, project: input.project, host: input.host, projectHostSetup: input.projectHostSetup,
      sourceContext: input.sourceContext, workspaceMode: input.workspaceMode, baseBranch: input.baseBranch,
      setup: input.setup, pairingCode: input.pairingCode, environment: input.environment,
    }
    for (const [key, value] of Object.entries(strings)) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `automations-create ${key} must be a non-empty string`)
      }
    }
    if (input.extraAgentArgs !== undefined && typeof input.extraAgentArgs !== 'string') {
      throw new OrcaHubError('invalid-argument', 'automations-create extraAgentArgs must be a string')
    }
    if (input.provider === undefined && input.bot === undefined) {
      throw new OrcaHubError('invalid-argument', 'automations-create requires provider or bot')
    }
    const eventValues = input.events === undefined ? [] : (typeof input.events === 'string' ? [input.events] : input.events)
    if (input.events !== undefined && (!Array.isArray(eventValues) || eventValues.length === 0 || eventValues.some((event) => typeof event !== 'string' || event.trim() === ''))) {
      throw new OrcaHubError('invalid-argument', 'automations-create events must be a string or a non-empty array of non-empty strings')
    }
    const numbers = { day: input.day, item: input.item, precheckTimeout: input.precheckTimeout, missedRunGraceMinutes: input.missedRunGraceMinutes }
    for (const [key, value] of Object.entries(numbers)) {
      if (value !== undefined && (typeof value !== 'number' || !Number.isInteger(value))) {
        throw new OrcaHubError('invalid-argument', `automations-create ${key} must be an integer`)
      }
    }
    if (input.day !== undefined && (input.day < 0 || input.day > 6)) throw new OrcaHubError('invalid-argument', 'automations-create day must be an integer from 0 to 6')
    if (input.item !== undefined && input.item < 1) throw new OrcaHubError('invalid-argument', 'automations-create item must be an integer >= 1')
    if (input.precheckTimeout !== undefined && input.precheckTimeout < 1) throw new OrcaHubError('invalid-argument', 'automations-create precheckTimeout must be an integer >= 1')
    if (input.missedRunGraceMinutes !== undefined && input.missedRunGraceMinutes < 0) throw new OrcaHubError('invalid-argument', 'automations-create missedRunGraceMinutes must be an integer >= 0')
    for (const [key, value] of Object.entries({ once: input.once, enable: input.enable, disable: input.disable, reuseSession: input.reuseSession, freshSession: input.freshSession })) {
      if (value !== undefined && typeof value !== 'boolean') throw new OrcaHubError('invalid-argument', `automations-create ${key} must be a boolean`)
    }
    if (input.workspaceMode !== undefined && input.workspaceMode !== 'existing' && input.workspaceMode !== 'new-per-run') {
      throw new OrcaHubError('invalid-argument', 'automations-create workspaceMode must be existing or new-per-run')
    }
    if (input.setup !== undefined && input.setup !== 'run' && input.setup !== 'skip' && input.setup !== 'inherit') {
      throw new OrcaHubError('invalid-argument', 'automations-create setup must be run, skip, or inherit')
    }
    if (input.trigger === undefined && input.schedule === undefined && eventValues.length === 0 && input.once !== true) {
      throw new OrcaHubError('invalid-argument', 'automations-create requires trigger, schedule, events, or once')
    }

    const flags: string[] = ['--name', input.name, '--prompt', input.prompt]
    if (input.trigger !== undefined) flags.push('--trigger', input.trigger)
    if (input.schedule !== undefined) flags.push('--schedule', input.schedule)
    if (input.time !== undefined) flags.push('--time', input.time)
    if (input.day !== undefined) flags.push('--day', String(input.day))
    if (input.timezone !== undefined) flags.push('--timezone', input.timezone)
    for (const event of eventValues) flags.push('--on', event)
    if (input.once === true) flags.push('--once')
    if (input.by !== undefined) flags.push('--by', input.by)
    if (input.provider !== undefined) flags.push('--provider', input.provider)
    if (input.extraAgentArgs !== undefined) flags.push('--extra-agent-args=' + input.extraAgentArgs)
    if (input.bot !== undefined) flags.push('--bot', input.bot)
    if (input.agent !== undefined) flags.push('--agent', input.agent)
    if (input.model !== undefined) flags.push('--model', input.model)
    if (input.effort !== undefined) flags.push('--effort', input.effort)
    if (input.runsIn !== undefined) flags.push('--runs-in', input.runsIn)
    if (input.resultsTo !== undefined) flags.push('--results-to', input.resultsTo)
    if (input.item !== undefined) flags.push('--item', String(input.item))
    if (input.precheck !== undefined) flags.push('--precheck', input.precheck)
    if (input.precheckTimeout !== undefined) flags.push('--precheck-timeout', String(input.precheckTimeout))
    if (input.repo !== undefined) flags.push('--repo', input.repo)
    if (input.workspace !== undefined) flags.push('--workspace', input.workspace)
    if (input.project !== undefined) flags.push('--project', input.project)
    if (input.host !== undefined) flags.push('--host', input.host)
    if (input.projectHostSetup !== undefined) flags.push('--project-host-setup', input.projectHostSetup)
    if (input.sourceContext !== undefined) flags.push('--source-context', input.sourceContext)
    if (input.workspaceMode !== undefined) flags.push('--workspace-mode', input.workspaceMode)
    if (input.baseBranch !== undefined) flags.push('--base-branch', input.baseBranch)
    if (input.setup !== undefined) flags.push('--setup', input.setup)
    if (input.enable === true) flags.push('--enabled')
    if (input.disable === true) flags.push('--disabled')
    if (input.reuseSession === true) flags.push('--reuse-session')
    if (input.freshSession === true) flags.push('--fresh-session')
    if (input.missedRunGraceMinutes !== undefined) flags.push('--missed-run-grace-minutes', String(input.missedRunGraceMinutes))
    flags.push(...this.remoteTargetFlags(input))
    return this.call('automations-create', flags)
  }

  async automationsEdit(input: AutomationsEditInput): Promise<OrcaCall> {
    if (typeof input.automationId !== 'string' || input.automationId.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'automations-edit automationId must be a non-empty string')
    }
    const strings = {
      name: input.name, prompt: input.prompt, trigger: input.trigger, schedule: input.schedule, time: input.time,
      timezone: input.timezone, by: input.by, provider: input.provider, agent: input.agent, model: input.model,
      effort: input.effort, runsIn: input.runsIn, resultsTo: input.resultsTo, precheck: input.precheck,
      repo: input.repo, workspace: input.workspace, project: input.project, host: input.host,
      projectHostSetup: input.projectHostSetup, sourceContext: input.sourceContext, workspaceMode: input.workspaceMode,
      baseBranch: input.baseBranch, setup: input.setup, pairingCode: input.pairingCode, environment: input.environment,
    }
    for (const [key, value] of Object.entries(strings)) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `automations-edit ${key} must be a non-empty string`)
      }
    }
    if (input.extraAgentArgs !== undefined && typeof input.extraAgentArgs !== 'string') {
      throw new OrcaHubError('invalid-argument', 'automations-edit extraAgentArgs must be a string')
    }
    if (input.trigger !== undefined && input.trigger !== 'none' && input.trigger.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'automations-edit trigger must be a non-empty string or none')
    }
    const eventValues = input.events === undefined ? [] : (typeof input.events === 'string' ? [input.events] : input.events)
    if (input.events !== undefined && (!Array.isArray(eventValues) || eventValues.some((event) => typeof event !== 'string' || event.trim() === ''))) {
      throw new OrcaHubError('invalid-argument', 'automations-edit events must be a string or an array of non-empty strings')
    }
    const numbers = { day: input.day, item: input.item, precheckTimeout: input.precheckTimeout, missedRunGraceMinutes: input.missedRunGraceMinutes }
    for (const [key, value] of Object.entries(numbers)) {
      if (value !== undefined && (typeof value !== 'number' || !Number.isInteger(value))) {
        throw new OrcaHubError('invalid-argument', `automations-edit ${key} must be an integer`)
      }
    }
    if (input.day !== undefined && (input.day < 0 || input.day > 6)) throw new OrcaHubError('invalid-argument', 'automations-edit day must be an integer from 0 to 6')
    if (input.item !== undefined && input.item < 1) throw new OrcaHubError('invalid-argument', 'automations-edit item must be an integer >= 1')
    if (input.precheckTimeout !== undefined && input.precheckTimeout < 1) throw new OrcaHubError('invalid-argument', 'automations-edit precheckTimeout must be an integer >= 1')
    if (input.missedRunGraceMinutes !== undefined && input.missedRunGraceMinutes < 0) throw new OrcaHubError('invalid-argument', 'automations-edit missedRunGraceMinutes must be an integer >= 0')
    for (const [key, value] of Object.entries({ once: input.once, enable: input.enable, disable: input.disable, reuseSession: input.reuseSession, freshSession: input.freshSession })) {
      if (value !== undefined && typeof value !== 'boolean') throw new OrcaHubError('invalid-argument', `automations-edit ${key} must be a boolean`)
    }
    if (input.workspaceMode !== undefined && input.workspaceMode !== 'existing' && input.workspaceMode !== 'new-per-run') {
      throw new OrcaHubError('invalid-argument', 'automations-edit workspaceMode must be existing or new-per-run')
    }
    if (input.setup !== undefined && input.setup !== 'run' && input.setup !== 'skip' && input.setup !== 'inherit') {
      throw new OrcaHubError('invalid-argument', 'automations-edit setup must be run, skip, or inherit')
    }

    const flags: string[] = [input.automationId]
    if (input.name !== undefined) flags.push('--name', input.name)
    if (input.prompt !== undefined) flags.push('--prompt', input.prompt)
    if (input.provider !== undefined) flags.push('--provider', input.provider)
    if (input.extraAgentArgs !== undefined) flags.push('--extra-agent-args=' + input.extraAgentArgs)
    for (const event of eventValues) flags.push('--on', event)
    if (input.agent !== undefined) flags.push('--agent', input.agent)
    if (input.model !== undefined) flags.push('--model', input.model)
    if (input.effort !== undefined) flags.push('--effort', input.effort)
    if (input.runsIn !== undefined) flags.push('--runs-in', input.runsIn)
    if (input.resultsTo !== undefined) flags.push('--results-to', input.resultsTo)
    if (input.once === true) flags.push('--once')
    if (input.by !== undefined) flags.push('--by', input.by)
    if (input.precheck !== undefined) flags.push('--precheck', input.precheck)
    if (input.precheckTimeout !== undefined) flags.push('--precheck-timeout', String(input.precheckTimeout))
    if (input.repo !== undefined) flags.push('--repo', input.repo)
    if (input.workspace !== undefined) flags.push('--workspace', input.workspace)
    if (input.project !== undefined) flags.push('--project', input.project)
    if (input.host !== undefined) flags.push('--host', input.host)
    if (input.projectHostSetup !== undefined) flags.push('--project-host-setup', input.projectHostSetup)
    if (input.sourceContext !== undefined) flags.push('--source-context', input.sourceContext)
    if (input.workspaceMode !== undefined) flags.push('--workspace-mode', input.workspaceMode)
    if (input.baseBranch !== undefined) flags.push('--base-branch', input.baseBranch)
    if (input.setup !== undefined) flags.push('--setup', input.setup)
    if (input.trigger !== undefined) flags.push('--trigger', input.trigger)
    if (input.schedule !== undefined) flags.push('--schedule', input.schedule)
    if (input.time !== undefined) flags.push('--time', input.time)
    if (input.day !== undefined) flags.push('--day', String(input.day))
    if (input.timezone !== undefined) flags.push('--timezone', input.timezone)
    if (input.enable === true) flags.push('--enabled')
    if (input.disable === true) flags.push('--disabled')
    if (input.reuseSession === true) flags.push('--reuse-session')
    if (input.freshSession === true) flags.push('--fresh-session')
    if (input.missedRunGraceMinutes !== undefined) flags.push('--missed-run-grace-minutes', String(input.missedRunGraceMinutes))
    flags.push(...this.remoteTargetFlags(input))
    return this.call('automations-edit', flags)
  }

  async automationsRemove(input: AutomationsRemoveInput): Promise<OrcaCall> {
    if (typeof input.automationId !== 'string' || input.automationId.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'automations-remove automationId must be a non-empty string')
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `automations-remove ${key} must be a non-empty string`)
      }
    }
    const flags = [input.automationId, ...this.remoteTargetFlags(input)]
    return this.call('automations-remove', flags)
  }

  async automationsRun(input: AutomationsRunInput): Promise<OrcaCall> {
    if (typeof input.automationId !== 'string' || input.automationId.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'automations-run automationId must be a non-empty string')
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `automations-run ${key} must be a non-empty string`)
      }
    }
    const flags = [input.automationId, ...this.remoteTargetFlags(input)]
    return this.call('automations-run', flags)
  }

  async automationsCancelRun(input: AutomationsCancelRunInput): Promise<OrcaCall> {
    for (const [key, value] of Object.entries({ automationId: input.automationId, run: input.run })) {
      if (typeof value !== 'string' || value.trim() === '') {
        throw new OrcaHubError('invalid-argument', 'automations-cancel-run ' + key + ' must be a non-empty string')
      }
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'automations-cancel-run ' + key + ' must be a non-empty string')
      }
    }
    const flags = [input.automationId, '--run', input.run, ...this.remoteTargetFlags(input)]
    return this.call('automations-cancel-run', flags)
  }

  async botSet(input: BotSetInput): Promise<OrcaCall> {
    const strings = {
      bot: input.bot, agent: input.agent, model: input.model, effort: input.effort,
      pairingCode: input.pairingCode, environment: input.environment,
    }
    for (const [key, value] of Object.entries(strings)) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `bot-set ${key} must be a non-empty string`)
      }
    }
    if (input.agent === undefined && input.model === undefined && input.effort === undefined) {
      throw new OrcaHubError('invalid-argument', 'bot-set requires at least one of agent, model, or effort')
    }

    const flags: string[] = ['--bot', input.bot]
    if (input.agent !== undefined) flags.push('--agent', input.agent)
    if (input.model !== undefined) flags.push('--model', input.model)
    if (input.effort !== undefined) flags.push('--effort', input.effort)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('bot-set', flags)
  }

  async botToolsAdd(input: BotToolsAddInput): Promise<OrcaCall> {
    if (typeof input.source !== 'string' || input.source.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'bot-tools-add source must be a non-empty string')
    }
    for (const [key, value] of Object.entries({
      name: input.name, bot: input.bot, pairingCode: input.pairingCode, environment: input.environment,
    })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `bot-tools-add ${key} must be a non-empty string`)
      }
    }

    const flags: string[] = ['add', input.source]
    if (input.name !== undefined) flags.push('--name', input.name)
    if (input.bot !== undefined) flags.push('--bot', input.bot)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('bot-tools-add', flags)
  }

  async botToolsRm(input: BotToolsRmInput): Promise<OrcaCall> {
    if (typeof input.name !== 'string' || input.name.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'bot-tools-rm name must be a non-empty string')
    }
    for (const [key, value] of Object.entries({
      bot: input.bot, pairingCode: input.pairingCode, environment: input.environment,
    })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `bot-tools-rm ${key} must be a non-empty string`)
      }
    }

    const flags: string[] = ['rm', input.name]
    if (input.bot !== undefined) flags.push('--bot', input.bot)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('bot-tools-rm', flags)
  }

  async claudeTeams(input: ClaudeTeamsInput): Promise<OrcaCall> {
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `claude-teams ${key} must be a non-empty string`)
      }
    }
    let flags: string[]
    if (input.claudeArgs === undefined) {
      flags = []
    } else if (typeof input.claudeArgs === 'string') {
      if (input.claudeArgs.trim() === '') throw new OrcaHubError('invalid-argument', 'claude-teams claudeArgs must be a non-empty string')
      flags = [input.claudeArgs]
    } else if (Array.isArray(input.claudeArgs) && [...input.claudeArgs].every((value) => typeof value === 'string' && value.trim() !== '')) {
      flags = [...input.claudeArgs]
    } else {
      throw new OrcaHubError('invalid-argument', 'claude-teams claudeArgs must be a string or an array of non-empty strings')
    }
    return this.call('claude-teams', flags)
  }

  async evalPage(input: EvalPageInput): Promise<OrcaCall> {
    for (const [key, value] of Object.entries({
      expression: input.expression,
      worktree: input.worktree,
      expectUrl: input.expectUrl,
      page: input.page,
      pairingCode: input.pairingCode,
      environment: input.environment,
    })) {
      if ((key === 'expression' || value !== undefined) && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'eval ' + key + ' must be a non-empty string')
      }
    }

    const flags: string[] = ['--expression', input.expression]
    if (input.worktree !== undefined) flags.push('--worktree', input.worktree)
    if (input.expectUrl !== undefined) flags.push('--expect-url', input.expectUrl)
    if (input.page !== undefined) flags.push('--page', input.page)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('eval', flags)
  }

  async execBrowser(input: ExecBrowserInput): Promise<OrcaCall> {
    for (const [key, value] of Object.entries({
      command: input.command,
      worktree: input.worktree,
      page: input.page,
      pairingCode: input.pairingCode,
      environment: input.environment,
    })) {
      if ((key === 'command' || value !== undefined) && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'exec ' + key + ' must be a non-empty string')
      }
    }

    const flags: string[] = ['--command', input.command]
    if (input.worktree !== undefined) flags.push('--worktree', input.worktree)
    if (input.page !== undefined) flags.push('--page', input.page)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('exec', flags)
  }
}
