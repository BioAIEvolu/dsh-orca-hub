import { spawn as nodeSpawn } from 'node:child_process'
import { OrcaAdapterEmulator } from './orca-adapter-emulator.ts'
import { OrcaHubError, redactDeep } from './errors.ts'
import { resolveOrcaBinary, defaultSpawn } from './orca-adapter-core.ts'
import type { OrcaCall, OrcaServeInput } from './orca-adapter-core.ts'

/** W2145 B3: read-only surface (15 commands: account/auth/artifacts/automations/bot/skills).
 * Every flag verified against the archived 1.4.312 help in w2123-orca-full-cli.
 * automations watch-pr is NOT wired: its help says it creates a one-shot automation
 * ("runs once, on the first of them, and is then deleted") — a server-side effect,
 * not a pure read, so it stays with the write-batch design. W2511 T3C adds the
 * confirmed credential-writing account-add, account-rm, and account-select commands to this family module. */
const ACCOUNT_AGENTS: readonly string[] = ['claude', 'codex', 'opencode', 'devin', 'antigravity']
const ACCOUNT_ADD_AGENTS: readonly string[] = ['claude', 'codex', 'opencode', 'devin']
const TRIGGER_SOURCES: readonly string[] = ['slack', 'github', 'linear']

function redactAccountAddOutput(value: unknown, answers: readonly string[]): unknown {
  const sensitiveValues = answers.flatMap((answer) => {
    const equals = answer.indexOf('=')
    return equals > 0 && equals < answer.length - 1 ? [answer, answer.slice(equals + 1)] : [answer]
  }).sort((a, b) => b.length - a.length)
  if (typeof value === 'string') {
    return sensitiveValues.reduce((result, sensitive) => result.split(sensitive).join('[REDACTED]'), value)
  }
  if (Array.isArray(value)) return value.map((item) => redactAccountAddOutput(item, sensitiveValues))
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key, /^(answers?|credentials?)$/i.test(key) ? '[REDACTED]' : redactAccountAddOutput(item, sensitiveValues),
    ]))
  }
  return value
}

function redactPairingCodeOutput(value: unknown, pairingCode: string): unknown {
  if (typeof value === 'string') return value.split(pairingCode).join('[REDACTED:pairing-code]')
  if (Array.isArray(value)) return value.map((item) => redactPairingCodeOutput(item, pairingCode))
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key.split(pairingCode).join('[REDACTED:pairing-code]'),
      redactPairingCodeOutput(item, pairingCode),
    ]))
  }
  return value
}

export class OrcaAdapterReadonly extends OrcaAdapterEmulator {
  async accountAdd(input: { agent?: string; label?: string; integration?: string; method?: string; answer?: string | string[] }): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.agent !== undefined) {
      if (typeof input.agent !== 'string' || !ACCOUNT_ADD_AGENTS.includes(input.agent)) {
        throw new OrcaHubError('invalid-argument', 'account-add --agent must be one of claude|codex|opencode|devin')
      }
      flags.push('--agent', input.agent)
    }
    for (const [flag, value] of [['--label', input.label], ['--integration', input.integration], ['--method', input.method]] as const) {
      if (value !== undefined) {
        if (typeof value !== 'string' || value.trim() === '') {
          throw new OrcaHubError('invalid-argument', `account-add ${flag} must be a non-empty string`)
        }
        flags.push(flag, value)
      }
    }
    const answers = input.answer === undefined ? [] : typeof input.answer === 'string' ? [input.answer] : Array.isArray(input.answer) ? input.answer : null
    if (answers === null || answers.some((answer) => typeof answer !== 'string' || answer.trim() === '')) {
      throw new OrcaHubError('invalid-argument', 'account-add --answer entries must be non-empty strings')
    }
    for (const answer of answers) flags.push('--answer', answer)
    try {
      const call = await this.call('account-add', flags)
      return { verb: call.verb, args: call.args, result: redactAccountAddOutput(redactDeep(call.result), answers) as Record<string, unknown> }
    } catch (error) {
      const code = error instanceof OrcaHubError ? error.code : 'runtime-error'
      throw new OrcaHubError(code, 'Orca account add failed; command details were omitted because answers may contain credentials')
    }
  }

  async accountRm(input: { agent: string; account: string }): Promise<OrcaCall> {
    if (typeof input.agent !== 'string' || !ACCOUNT_AGENTS.includes(input.agent)) {
      throw new OrcaHubError('invalid-argument', 'account-rm --agent must be one of claude|codex|opencode|devin|antigravity')
    }
    if (typeof input.account !== 'string' || input.account.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'account-rm requires a non-empty --account selector')
    }
    return this.call('account-rm', ['--agent', input.agent, '--account', input.account])
  }

  async accountSelect(input: { agent: string; account: string }): Promise<OrcaCall> {
    if (typeof input.agent !== 'string' || !ACCOUNT_AGENTS.includes(input.agent)) {
      throw new OrcaHubError('invalid-argument', 'account-select --agent must be one of claude|codex|opencode|devin|antigravity')
    }
    if (typeof input.account !== 'string' || input.account.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'account-select requires a non-empty --account selector')
    }
    return this.call('account-select', ['--agent', input.agent, '--account', input.account])
  }

  async accountList(input: { agent?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.agent !== undefined) {
      if (!ACCOUNT_AGENTS.includes(input.agent)) {
        throw new OrcaHubError('invalid-argument', 'account-list --agent must be one of claude|codex|opencode|devin|antigravity')
      }
      flags.push('--agent', input.agent)
    }
    return this.call('account-list', flags)
  }

  async authLogin(input: { org?: string; switch?: boolean; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (input.org !== undefined && (typeof input.org !== 'string' || input.org.trim() === '')) {
      throw new OrcaHubError('invalid-argument', 'auth-login org must be a non-empty string')
    }
    if (input.switch !== undefined && typeof input.switch !== 'boolean') {
      throw new OrcaHubError('invalid-argument', 'auth-login switch must be a boolean')
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'auth-login ' + key + ' must be a non-empty string')
      }
    }
    const flags: string[] = []
    if (input.org !== undefined) flags.push('--org', input.org)
    if (input.switch === true) flags.push('--switch')
    flags.push(...this.remoteTargetFlags(input))
    return this.call('auth-login', flags)
  }

  async authLogout(input: { pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    return this.call('auth-logout', this.remoteTargetFlags(input))
  }

  async authStatus(): Promise<OrcaCall> {
    return this.call('auth-status')
  }

  async artifactsList(input: { cursor?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.cursor) flags.push('--cursor', input.cursor)
    // 裁剪记录（W2147 A3 更正）：--api-url 未接——Usage 行确有 <url> 取值形态（原「未标注
    // 取值形态」说法有误），但 help 仅此一行、无语义说明（指向哪个 API、默认值、
    // 对账号的作用域），按「只接有把握的形态」暂不接。
    return this.call('artifacts-list', flags)
  }

  async automationsList(): Promise<OrcaCall> {
    return this.call('automations-list')
  }

  async automationsRuns(input: { automationId?: string; limit?: number; cursor?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.automationId) flags.push('--id', input.automationId)
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    if (input.cursor) flags.push('--cursor', input.cursor)
    return this.call('automations-runs', flags)
  }

  async automationsShow(input: { automationId: string }): Promise<OrcaCall> {
    if (!input.automationId) throw new OrcaHubError('invalid-argument', 'automations-show requires an automation id')
    return this.call('automations-show', [input.automationId])
  }

  async automationsTriggerOptions(input: { bot?: string; source?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.bot) flags.push('--bot', input.bot)
    if (input.source !== undefined) {
      if (!TRIGGER_SOURCES.includes(input.source)) {
        throw new OrcaHubError('invalid-argument', 'automations-trigger-options --source must be one of slack|github|linear')
      }
      flags.push('--source', input.source)
    }
    return this.call('automations-trigger-options', flags)
  }

  async botAsks(): Promise<OrcaCall> {
    return this.call('bot-asks')
  }

  async botChats(input: { bot?: string; all?: boolean } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.bot) flags.push('--bot', input.bot)
    if (input.all === true) flags.push('--all')
    return this.call('bot-chats', flags)
  }

  async botConnectors(): Promise<OrcaCall> {
    // 裁剪记录：--offer/--workspace 未接——--offer 会在聊天里放 Connect 卡片（对话副作用），
    // --workspace 只与 --offer 连用；纯读形态只暴露无参调用。
    return this.call('bot-connectors')
  }

  async botList(): Promise<OrcaCall> {
    return this.call('bot-list')
  }

  async botTools(input: { bot?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.bot) flags.push('--bot', input.bot)
    return this.call('bot-tools', flags)
  }

  async skillsGet(input: { topic: string; full?: boolean; reference?: string; references?: boolean }): Promise<OrcaCall> {
    if (!input.topic) throw new OrcaHubError('invalid-argument', 'skills-get requires a topic')
    // help 形态：[--full | --reference <name>] 互斥；--references 独立列出参考名。
    if (input.full === true && input.reference !== undefined) {
      throw new OrcaHubError('invalid-argument', 'skills-get --full and --reference are exclusive (help: [--full | --reference <name>])')
    }
    const flags: string[] = [input.topic]
    if (input.full === true) flags.push('--full')
    else if (input.reference !== undefined) flags.push('--reference', input.reference)
    if (input.references === true) flags.push('--references')
    return this.call('skills-get', flags)
  }

  async skillsInstalled(): Promise<OrcaCall> {
    return this.call('skills-installed')
  }

  async skillsList(): Promise<OrcaCall> {
    return this.call('skills-list')
  }

  // ---- W2260 B1: local pure reads (12; verified against the archived 1.4.312
  // help in w2124-orca-full-cli). No confirm, no secrets, no ledger. Remote
  // targeting flags (--pairing-code/--environment) ride the diagnostics/mcp/
  // terminal-daemon/cookie commands; vm-recipe-doctor NEVER offers
  // --provision/--connect (trimmed, plan §B1); environment-list's own CLI
  // rejects --environment/--pairing-code ("there is no other host that could
  // answer") so we simply never forward them.


  async windowList(): Promise<OrcaCall> {
    return this.call('window-list')
  }

  async diagnosticsMemory(input: { pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    return this.call('diagnostics-memory', this.remoteTargetFlags(input))
  }

  async mcpList(input: { pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    return this.call('mcp-list', this.remoteTargetFlags(input))
  }

  async vmRecipeDoctor(input: { recipeId: string; repoPath?: string }): Promise<OrcaCall> {
    if (!input.recipeId) throw new OrcaHubError('invalid-argument', 'vm-recipe-doctor requires <recipe-id>')
    // 裁剪记录（W2260 B1 派单）：--provision/--connect 不接——B1 是纯读批次，两个 flag
    // 都会触发环境配置/连接副作用，键表不声明、守卫显式拒绝。
    const flags: string[] = ['doctor', input.recipeId]
    if (input.repoPath) flags.push('--repo-path', input.repoPath)
    return this.call('vm-recipe-doctor', flags)
  }

  async terminalDaemonStatus(input: { pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    return this.call('terminal-daemon-status', this.remoteTargetFlags(input))
  }

  async terminalDaemonRestart(input: { pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    return this.call('terminal-daemon-restart', ['--yes', ...this.remoteTargetFlags(input)])
  }

  async cookieSources(input: { pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    // 只列浏览器/profile 来源，不读 cookie 值（help: "List installed browsers and
    // profiles available for cookie import"）——cookie 值读取属未接的安全敏感面。
    return this.call('cookie-sources', this.remoteTargetFlags(input))
  }

  async ports(input: { worktree?: string; all?: boolean; pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    // W2263 建议2：help Options 里 ports 也列了 --pairing-code/--environment（Usage 行
    // 只写 [--worktree] [--all]）——照其余四条补上远端目标 flags。
    const flags: string[] = this.remoteTargetFlags(input)
    if (input.worktree) flags.push('--worktree', input.worktree)
    if (input.all === true) flags.push('--all')
    return this.call('ports', flags)
  }

  async hostList(input: { includeWsl?: boolean } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.includeWsl === true) flags.push('--include-wsl')
    return this.call('host-list', flags)
  }

  async hostRm(input: { host: string }): Promise<OrcaCall> {
    if (typeof input.host !== 'string' || input.host.trim() === '' || !input.host.startsWith('ssh:') || input.host.slice(4).trim() === '') {
      throw new OrcaHubError('invalid-argument', 'host-rm requires --host ssh:<target-id>')
    }
    return this.call('host-rm', ['--host', input.host])
  }

  async serveServiceStatus(): Promise<OrcaCall> {
    return this.call('serve-service-status', ['status'])
  }

  async serveResetIdentity(): Promise<OrcaCall> {
    return this.call('serve-reset-identity', ['--yes'])
  }

  async serveRestoreResume(): Promise<OrcaCall> {
    return this.call('serve-restore-resume', ['resume'])
  }

  async serveServiceInstall(input: { port?: number; bind?: string; pairingAddress?: string; allowPublic?: boolean; refusePublic?: boolean; command?: string; dryRun?: boolean } = {}): Promise<OrcaCall> {
    const prefix = 'serve service install'
    if (input.port !== undefined && (typeof input.port !== 'number' || !Number.isInteger(input.port) || input.port < 1 || input.port > 65535)) {
      throw new OrcaHubError('invalid-argument', `${prefix} --port must be an integer from 1 to 65535`)
    }
    for (const [key, value] of Object.entries({ bind: input.bind, pairingAddress: input.pairingAddress, command: input.command })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `${prefix} ${key} must be a non-empty string`)
      }
    }
    for (const [key, value] of Object.entries({
      allowPublic: input.allowPublic, refusePublic: input.refusePublic, dryRun: input.dryRun,
    })) {
      if (value !== undefined && typeof value !== 'boolean') {
        throw new OrcaHubError('invalid-argument', `${prefix} ${key} must be a boolean`)
      }
    }
    if (input.allowPublic === true && input.refusePublic === true) {
      throw new OrcaHubError('invalid-argument', `${prefix} allowPublic and refusePublic are mutually exclusive`)
    }

    const flags = ['install']
    if (input.port !== undefined) flags.push('--port', String(input.port))
    if (input.bind !== undefined) flags.push('--bind', input.bind)
    if (input.pairingAddress !== undefined) flags.push('--pairing-address', input.pairingAddress)
    if (input.allowPublic === true) flags.push('--allow-public')
    if (input.refusePublic === true) flags.push('--refuse-public')
    if (input.command !== undefined) flags.push('--command', input.command)
    if (input.dryRun === true) flags.push('--dry-run')
    return this.call('serve-service-install', flags)
  }

  async serveServiceUninstall(): Promise<OrcaCall> {
    return this.call('serve-service-uninstall', ['uninstall'])
  }

  async serve(input: OrcaServeInput = {}): Promise<OrcaCall> {
    if (input.port !== undefined && (typeof input.port !== 'number' || !Number.isInteger(input.port) || input.port < 1 || input.port > 65535)) {
      throw new OrcaHubError('invalid-argument', 'serve --port must be an integer from 1 to 65535')
    }
    for (const [key, value] of Object.entries({
      bind: input.bind, pairingAddress: input.pairingAddress, projectRoot: input.projectRoot, dataRoot: input.dataRoot,
    })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `serve ${key} must be a non-empty string`)
      }
    }
    for (const [key, value] of Object.entries({
      allowPublic: input.allowPublic, refusePublic: input.refusePublic, mobilePairing: input.mobilePairing,
      noPairing: input.noPairing, grantDesktopControl: input.grantDesktopControl, recipeJson: input.recipeJson,
      supervise: input.supervise, force: input.force, reclaimStaleLock: input.reclaimStaleLock, yes: input.yes,
    })) {
      if (value !== undefined && typeof value !== 'boolean') {
        throw new OrcaHubError('invalid-argument', `serve ${key} must be a boolean`)
      }
    }
    if (input.allowPublic === true && input.refusePublic === true) {
      throw new OrcaHubError('invalid-argument', 'serve allowPublic and refusePublic are mutually exclusive')
    }

    const flags: string[] = []
    if (input.port !== undefined) flags.push('--port', String(input.port))
    if (input.bind !== undefined) flags.push('--bind', input.bind)
    if (input.pairingAddress !== undefined) flags.push('--pairing-address', input.pairingAddress)
    if (input.allowPublic === true) flags.push('--allow-public')
    if (input.refusePublic === true) flags.push('--refuse-public')
    if (input.mobilePairing === true) flags.push('--mobile-pairing')
    if (input.noPairing === true) flags.push('--no-pairing')
    if (input.grantDesktopControl === true) flags.push('--grant-desktop-control')
    if (input.projectRoot !== undefined) flags.push('--project-root', input.projectRoot)
    if (input.recipeJson === true) flags.push('--recipe-json')
    if (input.supervise === true) flags.push('--supervise')
    if (input.force === true) flags.push('--force')
    if (input.reclaimStaleLock === true) flags.push('--reclaim-stale-lock')
    if (input.dataRoot !== undefined) flags.push('--data-root', input.dataRoot)
    if (input.yes === true) flags.push('--yes')
    const args = ['serve', ...flags, '--json']
    if (this.options.dryRun === true) return { verb: 'serve', args, result: { dryRun: true } }

    const binary = resolveOrcaBinary(this.options)
    const env = { ...process.env, ...this.options.env }
    const cwd = this.options.cwd ?? (this.options.env?.ORCA_CWD?.trim() || process.cwd())
    const runner = this.options.detachedSpawn ?? nodeSpawn
    return new Promise<OrcaCall>((resolve, reject) => {
      let child: ReturnType<typeof nodeSpawn>
      try {
        child = runner(binary, args.slice(1), { detached: true, stdio: 'ignore', windowsHide: true, cwd, env })
      } catch (error) {
        reject(new OrcaHubError('spawn-failed', `Orca serve failed to start: ${error instanceof Error ? error.message : String(error)}`))
        return
      }
      child.once('error', (error) => {
        reject(new OrcaHubError('spawn-failed', `Orca serve failed to start: ${error.message}`))
      })
      child.once('spawn', () => {
        try {
          child.unref()
          resolve({ verb: 'serve', args, result: { started: true, pid: child.pid ?? null } })
        } catch (error) {
          reject(new OrcaHubError('spawn-failed', `Orca serve failed to detach: ${error instanceof Error ? error.message : String(error)}`))
        }
      })
    })
  }

  async environmentList(): Promise<OrcaCall> {
    return this.call('environment-list')
  }

  async environmentShow(input: { environment: string }): Promise<OrcaCall> {
    if (!input.environment) throw new OrcaHubError('invalid-argument', 'environment-show requires --environment <selector>')
    return this.call('environment-show', ['--environment', input.environment])
  }

  async environmentAdd(input: { name: string; pairingCode: string }): Promise<OrcaCall> {
    if (typeof input.name !== 'string' || input.name.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'environment-add --name must be a non-empty string')
    }
    if (typeof input.pairingCode !== 'string' || input.pairingCode.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'environment-add --pairing-code must be a non-empty string')
    }
    try {
      const call = await this.call('environment-add', ['--name', input.name, '--pairing-code', input.pairingCode])
      return {
        verb: call.verb,
        args: call.args,
        result: redactPairingCodeOutput(redactDeep(call.result), input.pairingCode) as Record<string, unknown>,
      }
    } catch (error) {
      const code = error instanceof OrcaHubError ? error.code : 'runtime-error'
      throw new OrcaHubError(code, 'Orca environment add failed; pairing code omitted from command details')
    }
  }

  async environmentRm(input: { environment: string }): Promise<OrcaCall> {
    if (typeof input.environment !== 'string' || input.environment.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'environment-rm --environment must be a non-empty string')
    }
    return this.call('environment-rm', ['--environment', input.environment])
  }

  async environmentForget(input: { environment: string }): Promise<OrcaCall> {
    if (typeof input.environment !== 'string' || input.environment.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'environment-forget --environment must be a non-empty string')
    }
    return this.call('environment-forget', ['--environment', input.environment, '--yes'])
  }

  async environmentRollback(input: { environment: string }): Promise<OrcaCall> {
    if (typeof input.environment !== 'string' || input.environment.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'environment-rollback --environment must be a non-empty string')
    }
    return this.call('environment-rollback', ['--environment', input.environment])
  }

  async environmentStop(input: { environment: string }): Promise<OrcaCall> {
    if (typeof input.environment !== 'string' || input.environment.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'environment-stop --environment must be a non-empty string')
    }
    return this.call('environment-stop', ['--environment', input.environment, '--yes'])
  }

  async environmentCancelStop(input: { environment: string }): Promise<OrcaCall> {
    if (typeof input.environment !== 'string' || input.environment.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'environment-cancel-stop --environment must be a non-empty string')
    }
    return this.call('environment-cancel-stop', ['--environment', input.environment])
  }

  async environmentUpdate(input: { environment: string; force?: boolean; yes?: boolean }): Promise<OrcaCall> {
    if (typeof input.environment !== 'string' || input.environment.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'environment-update --environment must be a non-empty string')
    }
    if (input.force !== undefined && typeof input.force !== 'boolean') {
      throw new OrcaHubError('invalid-argument', 'environment-update --force must be a boolean')
    }
    if (input.yes !== undefined && typeof input.yes !== 'boolean') {
      throw new OrcaHubError('invalid-argument', 'environment-update --yes must be a boolean')
    }
    if (input.yes === true && input.force !== true) {
      throw new OrcaHubError('invalid-argument', 'environment-update --yes requires --force')
    }
    const flags = [
      '--environment', input.environment,
      ...(input.force === true ? ['--force'] : []),
      ...(input.yes === true ? ['--yes'] : []),
    ]
    return this.call('environment-update', flags)
  }

  async environmentRecover(input: { environment: string; acceptChangedState?: boolean; yes?: boolean }): Promise<OrcaCall> {
    if (typeof input.environment !== 'string' || input.environment.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'environment-recover --environment must be a non-empty string')
    }
    if (input.acceptChangedState !== undefined && typeof input.acceptChangedState !== 'boolean') {
      throw new OrcaHubError('invalid-argument', 'environment-recover --accept-changed-state must be a boolean')
    }
    if (input.yes !== undefined && typeof input.yes !== 'boolean') {
      throw new OrcaHubError('invalid-argument', 'environment-recover --yes must be a boolean')
    }
    if (input.yes === true && input.acceptChangedState !== true) {
      throw new OrcaHubError('invalid-argument', 'environment-recover --yes requires --accept-changed-state')
    }
    const flags = [
      '--environment', input.environment,
      ...(input.acceptChangedState === true ? ['--accept-changed-state'] : []),
      ...(input.yes === true ? ['--yes'] : []),
    ]
    return this.call('environment-recover', flags)
  }

  async profileStateExports(input: { profileId?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = ['exports']
    if (input.profileId) flags.push('--profile-id', input.profileId)
    return this.call('profile-state-exports', flags)
  }
  async profileStateRollback(input: { repair?: boolean; backup?: string; revision?: string; currentJson?: boolean; currentSqlite?: boolean; latestJson?: boolean; profileId?: string }): Promise<OrcaCall> {
    const booleans = [['repair', input.repair], ['currentJson', input.currentJson], ['currentSqlite', input.currentSqlite], ['latestJson', input.latestJson]] as const
    for (const [name, value] of booleans) if (value !== undefined && typeof value !== 'boolean') throw new OrcaHubError('invalid-argument', `profile-state-rollback ${name} must be a boolean`)
    const strings = [['backup', input.backup], ['revision', input.revision], ['profileId', input.profileId]] as const
    for (const [name, value] of strings) if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) throw new OrcaHubError('invalid-argument', `profile-state-rollback ${name} must be a non-empty string`)
    const selectedModes = Number(input.repair === true) + Number(input.backup !== undefined) + Number(input.revision !== undefined) + Number(input.currentJson === true) + Number(input.currentSqlite === true) + Number(input.latestJson === true)
    if (selectedModes !== 1) throw new OrcaHubError('invalid-argument', 'profile-state-rollback requires exactly one mode: repair, backup, revision, currentJson, currentSqlite, or latestJson')
    const flags: string[] = ['rollback']
    for (const [selected, flag] of [[input.repair === true, '--repair'], [input.currentJson === true, '--current-json'], [input.currentSqlite === true, '--current-sqlite'], [input.latestJson === true, '--latest-json']] as const) if (selected) flags.push(flag)
    if (input.backup !== undefined) flags.push('--backup', input.backup)
    if (input.revision !== undefined) flags.push('--revision', input.revision)
    if (input.profileId !== undefined) flags.push('--profile-id', input.profileId)
    return this.call('profile-state-rollback', flags)
  }
  // W2335 B2 T1 余量（19 条外部/GUI 只读）。W2372：两段命令的 flags 不带子命令词、
  // 三段命令的 flags 只带第三段（B1 口径）；plugin-release-entry 补必填 <dir> 位置参数、
  // reference-find 的 --worktree/--repo 二选一（help 明示 either-or）。。W2372：两段命令的 flags 不带子命令词、
  // 三段命令的 flags 只带第三段（B1 口径）；plugin-release-entry 补必填 <dir> 位置参数、
  // reference-find 的 --worktree/--repo 二选一（help 明示 either-or）。

  async vmEnvDoctor(input: { path?: string } = {}): Promise<OrcaCall> {
    // W2420 (W2402 defect 4): `vm env doctor --json` prints a FLAT report
    // { worktreePath, ok, checks[] } — no {ok,result} envelope — and exits 0/1 by
    // its own verdict (1 when checks report findings). The report IS the result,
    // so this verb uses the agent-context no-envelope pattern (W2107): parse the
    // object directly, both exit codes carry it; non-JSON fails closed.
    const args = this.buildArgs('vm-env-doctor', ['doctor', ...(input.path ? ['--path', input.path] : [])])
    if (this.options.dryRun === true) return { verb: 'vm-env-doctor', args, result: { dryRun: true } }
    const binary = resolveOrcaBinary(this.options)
    const env = { ...process.env, ...this.options.env }
    const runner = this.options.spawn ?? defaultSpawn
    const cwd = this.options.cwd ?? (this.options.env?.ORCA_CWD?.trim() || process.cwd())
    const output = await runner({ args: [binary, ...args], cwd, env, timeoutMs: this.timeoutMs() })
    let parsed: unknown
    try { parsed = JSON.parse(output.stdout) } catch (error) {
      throw new OrcaHubError('unparseable', `vm-env-doctor did not return JSON: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new OrcaHubError('unparseable', 'vm-env-doctor JSON must be an object with worktreePath/ok/checks')
    }
    const doc = parsed as Record<string, unknown>
    // W2428 (W2426 P2-3): an ERROR ENVELOPE ({ok:false, error:{...}} — e.g. runtime
    // unavailable) is NOT a doctor report; returning it would mask the failure as a
    // successful check. Fail closed with the CLI's own code/message.
    if (Array.isArray(doc.checks) === false) {
      const err = (doc.error && typeof doc.error === 'object' && !Array.isArray(doc.error)) ? (doc.error as Record<string, unknown>) : undefined
      if (err) {
        const code = typeof err.code === 'string' ? err.code : 'runtime-error'
        const message = typeof err.message === 'string' ? err.message : 'vm-env-doctor failed'
        throw new OrcaHubError('runtime-error', `${code}: ${message}`, { verb: 'vm-env-doctor', exitCode: output.exitCode })
      }
      throw new OrcaHubError('unparseable', 'vm-env-doctor JSON must be an object with worktreePath/ok/checks')
    }
    return { verb: 'vm-env-doctor', args, result: doc }
  }

  async tabProfileList(input: { pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = ['list']
    flags.push(...this.remoteTargetFlags(input))
    return this.call('tab-profile-list', flags)
  }

  async tabProfileShow(input: { page: string; worktree?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (typeof input.page !== 'string' || input.page.trim() === '') throw new OrcaHubError('invalid-argument', 'tab-profile-show --page must be a non-empty string')
    const flags: string[] = ['show', '--page', input.page]
    if (input.worktree) flags.push('--worktree', input.worktree)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('tab-profile-show', flags)
  }

  async pairDevices(input: { pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    // W2372: 'pair devices' is a two-segment command — call() already emits
    // [pair, devices] from the verb table, so the flags carry nothing extra.
    return this.call('pair-devices', this.remoteTargetFlags(input))
  }

  async pairMobile(input: { targetHost?: string; pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    if (input.targetHost !== undefined && (typeof input.targetHost !== 'string' || input.targetHost.trim() === '')) {
      throw new OrcaHubError('invalid-argument', 'pair-mobile targetHost must be a non-empty string')
    }
    const flags: string[] = input.targetHost === undefined ? [] : [input.targetHost]
    flags.push(...this.remoteTargetFlags(input))
    return this.call('pair-mobile', flags)
  }

  async pairRevoke(input: { id: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (typeof input.id !== 'string' || input.id.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'pair-revoke requires a non-empty id')
    }
    for (const [name, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'pair-revoke ' + name + ' must be a non-empty string')
      }
    }
    return this.call('pair-revoke', [input.id, ...this.remoteTargetFlags(input)])
  }

  async pair(input: { mobile?: boolean; relay?: boolean; address?: string; grantDesktopControl?: boolean; rotate?: boolean; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [name, value] of Object.entries({
      mobile: input.mobile, relay: input.relay, grantDesktopControl: input.grantDesktopControl, rotate: input.rotate,
    })) {
      if (value !== undefined && typeof value !== 'boolean') {
        throw new OrcaHubError('invalid-argument', `pair ${name} must be a boolean`)
      }
    }
    if (input.relay === true && input.mobile !== true) {
      throw new OrcaHubError('invalid-argument', '--relay is part of --mobile')
    }
    if (input.address !== undefined && (typeof input.address !== 'string' || input.address.trim() === '')) {
      throw new OrcaHubError('invalid-argument', 'pair address must be a non-empty string')
    }
    for (const [name, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `pair ${name} must be a non-empty string`)
      }
    }
    const flags: string[] = []
    if (input.mobile === true) flags.push('--mobile')
    if (input.relay === true) flags.push('--relay')
    if (input.address !== undefined) flags.push('--address', input.address)
    if (input.grantDesktopControl === true) flags.push('--grant-desktop-control')
    if (input.rotate === true) flags.push('--rotate')
    flags.push(...this.remoteTargetFlags(input))
    return this.call('pair', flags)
  }

  async search(input: { query: string; scope?: string; fresh?: boolean; limit?: number; cursor?: string; agent?: string; path?: string; since?: string; sort?: string; debug?: boolean; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    const flags: string[] = [input.query]
    if (input.scope) flags.push('--scope', input.scope)
    if (input.fresh === true) flags.push('--fresh')
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    if (input.cursor) flags.push('--cursor', input.cursor)
    if (input.agent) flags.push('--agent', input.agent)
    if (input.path) flags.push('--path', input.path)
    if (input.since) flags.push('--since', input.since)
    if (input.sort) flags.push('--sort', input.sort)
    if (input.debug === true) flags.push('--debug')
    flags.push(...this.remoteTargetFlags(input))
    return this.call('search', flags)
  }

  async environmentStatus(input: { environment: string }): Promise<OrcaCall> {
    if (!input.environment) throw new OrcaHubError('invalid-argument', 'environment-status requires --environment')
    // W2372: 'environment status' is two segments — no duplicated verb word.
    return this.call('environment-status', ['--environment', input.environment])
  }

  async workspaceCleanupPreview(input: { pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    return this.call('workspace-cleanup-preview', ['preview', ...this.remoteTargetFlags(input)])
  }

  async workspaceCleanupReport(input: { pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    return this.call('workspace-cleanup-report', ['report', ...this.remoteTargetFlags(input)])
  }

  async workspaceCleanupRun(input: { pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    return this.call('workspace-cleanup-run', ['run', ...this.remoteTargetFlags(input)])
  }

  async referenceFind(input: { query: string; worktree?: string; repo?: string; includeArchived?: boolean; limit?: number; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    // W2372: 'reference find <query>' is two segments — no duplicated verb word;
    // help declares [--worktree <selector>|--repo <selector>] as either-or, so
    // passing both is refused here before it can reach the CLI.
    if (input.worktree && input.repo) {
      throw new OrcaHubError('invalid-argument', 'reference-find takes --worktree or --repo (either-or per help); pass one')
    }
    const flags: string[] = [input.query]
    if (input.worktree) flags.push('--worktree', input.worktree)
    if (input.repo) flags.push('--repo', input.repo)
    if (input.includeArchived === true) flags.push('--include-archived')
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    flags.push(...this.remoteTargetFlags(input))
    return this.call('reference-find', flags)
  }

  async referenceList(input: { worktree: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!input.worktree) throw new OrcaHubError('invalid-argument', 'reference-list requires --worktree')
    // W2372: 'reference list --worktree <sel>' is two segments — no duplicated verb word.
    const flags: string[] = ['--worktree', input.worktree]
    flags.push(...this.remoteTargetFlags(input))
    return this.call('reference-list', flags)
  }

  private pluginArgs(action: 'plugin-logs' | 'plugin-restart', input: { plugin: string; pairingCode?: string; environment?: string }): string[] {
    if (typeof input.plugin !== 'string' || input.plugin.trim() === '') throw new OrcaHubError('invalid-argument', action + ' requires <plugin-key>')
    for (const [name, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value === undefined || (typeof value === 'string' && value.trim() !== '')) continue
      throw new OrcaHubError('invalid-argument', action + ' ' + name + ' must be a non-empty string')
    }
    return [input.plugin, ...this.remoteTargetFlags(input)]
  }

  async pluginList(input: { pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    // W2372: 'plugin list' is two segments — no duplicated verb word.
    return this.call('plugin-list', this.remoteTargetFlags(input))
  }

  async pluginLogs(input: { plugin: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    const flags = this.pluginArgs('plugin-logs', input)
    try { return await this.call('plugin-logs', flags) } catch { throw new OrcaHubError('runtime-error', 'plugin-logs failed') }
  }

  async pluginRestart(input: { plugin: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    return this.call('plugin-restart', this.pluginArgs('plugin-restart', input))
  }

  async pluginInspect(input: { path: string }): Promise<OrcaCall> {
    return this.call('plugin-inspect', [input.path])
  }

  async pluginValidate(input: { path: string }): Promise<OrcaCall> {
    return this.call('plugin-validate', [input.path])
  }

  async pluginCatalogList(input: { pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    // W2372: 'plugin catalog list' is three segments — verb table carries
    // [plugin, catalog] and the flags carry the third word only (B1 convention).
    const flags: string[] = ['list']
    flags.push(...this.remoteTargetFlags(input))
    return this.call('plugin-catalog-list', flags)
  }

  async pluginReleaseEntry(input: { dir: string }): Promise<OrcaCall> {
    // W2372: help Usage is 'orca plugin release-entry <dir>' — the directory is a
    // REQUIRED positional argument (real CLI refuses without it, invalid_argument).
    // W2381: no remote-target flags — the CLI refuses them outright ("does not
    // retarget orca plugin release-entry; it works on local files"), so the key
    // table no longer declares environment/pairingCode for this action either.
    if (!input.dir || !input.dir.trim()) throw new OrcaHubError('invalid-argument', 'plugin-release-entry requires <dir>')
    return this.call('plugin-release-entry', [input.dir])
  }

  async speechOpenaiKeyStatus(input: { pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = ['status']
    flags.push(...this.remoteTargetFlags(input))
    return this.call('speech-openai-key-status', flags)
  }

  async speechOpenaiKeySet(input: { key: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (typeof input.key !== 'string' || input.key.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'speech-openai-key-set requires a non-empty key')
    }
    for (const [name, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `speech-openai-key-set ${name} must be a non-empty string`)
      }
    }
    const flags: string[] = ['set', ...this.remoteTargetFlags(input)]
    try {
      const call = await this.call('speech-openai-key-set', flags, { stdin: input.key })
      return { verb: call.verb, args: call.args, result: { stored: true } }
    } catch {
      throw new OrcaHubError('runtime-error', 'speech-openai-key-set failed')
    }
  }

  async speechOpenaiKeyClear(input: { pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = ['clear', ...this.remoteTargetFlags(input)]
    return this.call('speech-openai-key-clear', flags)
  }

  async botImportSources(input: { pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    // W2372: 'bot import sources' is three segments — verb table carries
    // [bot, import] and the flags carry the third word only (B1 convention).
    const flags: string[] = ['sources']
    flags.push(...this.remoteTargetFlags(input))
    return this.call('bot-import-sources', flags)
  }

  async botImportRead(input: { path: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    // W2372: 'bot import read <file|folder|->' is three segments — verb table
    // carries [bot, import] and the flags carry the third word plus the path.
    const flags: string[] = ['read', input.path]
    flags.push(...this.remoteTargetFlags(input))
    return this.call('bot-import-read', flags)
  }

  async botGoogleSetupShow(input: { pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    // W2372: 'bot google-setup show' is three segments — verb table carries
    // [bot, google-setup] and the flags carry the third word only (B1 convention).
    const flags: string[] = ['show']
    flags.push(...this.remoteTargetFlags(input))
    return this.call('bot-google-setup-show', flags)
  }

}
