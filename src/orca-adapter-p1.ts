import { OrcaAdapterCore, type OrcaRemoteTarget, defaultSpawn, orcaFailure, resolveOrcaBinary } from './orca-adapter-core.ts'
import { OrcaHubError } from './errors.ts'; import { pluginCreateArgs, type PluginCreateInput } from './plugin-create-input.ts'
import { botCreateArgs, type BotCreateInput } from './bot-create-input.ts'
import { automationsWatchPrArgs, type AutomationsWatchPrInput } from './automations-watch-pr-input.ts'
import { botReplyArgs, type BotReplyInput } from './bot-reply-input.ts'
import { parseOrcaJson } from './parse.ts'
import type { OrcaAdapterOptions, OrcaCall, OrcaSpawnInput, OrcaSpawnOutput } from './orca-adapter-core.ts'
/** W2105 P1 typed surface (each flag verified against 1.4.312 --help); the class chain keeps every method on 'this'. */
export class OrcaAdapter extends OrcaAdapterCore {
  // ---- W2105 P1 typed surface (each flag verified against 1.4.312 --help) ----
  async runCurrent(full?: boolean, remote?: OrcaRemoteTarget): Promise<OrcaCall> {
    return this.call('run-current', [...(full === true ? ['--full'] : []), ...this.remoteTargetFlags(remote)])
  }

  async sendMail(input: { subject: string; to?: string; body?: string; run?: string; type?: string; priority?: string; threadId?: string; payload?: string; taskId?: string; dispatchId?: string; outcome?: string; filesModified?: string; reportPath?: string; chat?: string; item?: number; on?: string; onClient?: string; for?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!input.subject || input.subject.trim() === '') throw new OrcaHubError('invalid-argument', 'send requires --subject')
    // W2283 Batch 1（help send）：--chat <id|new> 与 --item 绑 --to bot:<name>（--item 也吃
    // --to dispatch:<id> 的 follow-up 形态）；--chat new 需要 --type handoff|question；
    // --on 与 --on-client 按 Usage 行互斥；--for 只配 --to dispatch:<id> 且拒 --on/--on-client。
    if (input.chat !== undefined && !input.to?.startsWith('bot:')) throw new OrcaHubError('invalid-argument', 'send --chat requires --to bot:<name> (help: With --to bot:<name>)')
    if (input.chat === 'new' && input.type !== 'handoff' && input.type !== 'question') throw new OrcaHubError('invalid-argument', 'send --chat new needs --type handoff or --type question (help)')
    if (input.item !== undefined && input.chat !== undefined) throw new OrcaHubError('invalid-argument', 'send --chat and --item are mutually exclusive (help Usage: [--chat <id|new> | --item <n>])')
    if (input.item !== undefined && (!Number.isInteger(input.item) || input.item < 1)) throw new OrcaHubError('invalid-argument', 'send --item must be an integer ≥ 1 (got ' + input.item + ')')
    if (input.item !== undefined && !input.to?.startsWith('bot:') && !input.to?.startsWith('dispatch:')) throw new OrcaHubError('invalid-argument', 'send --item requires --to bot:<name> or dispatch:<id> (help)')
    if (typeof input.on === 'boolean') throw new OrcaHubError('invalid-argument', 'send --on must be a string server selector, not a boolean (help: --on <server>)')
    if (input.on !== undefined && input.onClient !== undefined) throw new OrcaHubError('invalid-argument', 'send --on and --on-client are mutually exclusive (Usage: [--on <server> | --on-client <computer>])')
    if (input.for !== undefined && !input.to?.startsWith('dispatch:')) throw new OrcaHubError('invalid-argument', 'send --for requires --to dispatch:<id> (help)')
    if (input.for !== undefined && (input.on !== undefined || input.onClient !== undefined)) throw new OrcaHubError('invalid-argument', 'send --for refuses --on/--on-client (help)')
    const flags: string[] = ['--subject', input.subject]
    if (input.to) flags.push('--to', input.to)
    // W2108: long bodies go over stdin (--body-file -) to stay off the argv limit.
    const stdin = input.body !== undefined && input.body.length > 8_000 ? input.body : undefined
    if (input.body !== undefined) flags.push(...(stdin !== undefined ? ['--body-file', '-'] : ['--body', input.body]))
    if (input.run) flags.push('--run', input.run)
    if (input.type) flags.push('--type', input.type)
    if (input.priority) flags.push('--priority', input.priority)
    if (input.threadId) flags.push('--thread-id', input.threadId)
    if (input.payload) flags.push('--payload', input.payload)
    if (input.taskId) flags.push('--task-id', input.taskId)
    if (input.dispatchId) flags.push('--dispatch-id', input.dispatchId)
    if (input.outcome) flags.push('--outcome', input.outcome)
    if (input.filesModified) flags.push('--files-modified', input.filesModified)
    if (input.reportPath) flags.push('--report-path', input.reportPath)
    if (input.chat) flags.push('--chat', input.chat)
    if (input.item !== undefined) flags.push('--item', String(input.item))
    if (input.on) flags.push('--on', input.on)
    if (input.onClient) flags.push('--on-client', input.onClient)
    if (input.for) flags.push('--for', input.for)
    // W2283（help Notes）：--on <server> 邮件路径勿用 --environment——两者同传显式拒绝。
    if (input.on !== undefined && (input.environment !== undefined || input.pairingCode !== undefined)) throw new OrcaHubError('invalid-argument', 'send --on cannot be combined with --environment/--pairing-code (help Notes: do not use --environment)')
    flags.push(...this.remoteTargetFlags(input))
    return this.call('send', flags, stdin !== undefined ? { stdin } : {})
  }
  async checkMail(input: { terminal?: string; run?: string; ack?: string; unread?: boolean; peek?: boolean; all?: boolean; types?: string; wait?: boolean; timeoutMs?: number; retryRequest?: string; pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    // W2108 B5: check consumes mail by caller identity — the chief must pass its
    // coordinator handle (--terminal); without it the mailbox is whoever the CLI resolves.
    if (!input.terminal || input.terminal.trim() === '') throw new OrcaHubError('invalid-argument', "check requires --terminal (the coordinator handle whose mailbox is being consumed; the CLI would otherwise use the caller's own identity)")
    const flags: string[] = ['--terminal', input.terminal]
    if (input.run) flags.push('--run', input.run)
    if (input.ack) flags.push('--ack', input.ack)
    if (input.unread === true) flags.push('--unread')
    if (input.peek === true) flags.push('--peek')
    if (input.all === true) flags.push('--all')
    if (input.types) flags.push('--types', input.types)
    if (input.wait === true) flags.push('--wait')
    if (input.timeoutMs !== undefined) flags.push('--timeout-ms', String(input.timeoutMs))
    // W2327: lost-response replay — help orchestration_check.txt Usage lists --retry-request <id>.
    if (input.retryRequest) flags.push('--retry-request', input.retryRequest)
    flags.push(...this.remoteTargetFlags(input))
    // W2108 B4: check --wait is also a blocking wait — cap follows the window.
    const spawnTimeoutMs = input.wait === true ? (input.timeoutMs ?? 300_000) + 30_000 : undefined
    return this.call('check', flags, spawnTimeoutMs === undefined ? {} : { timeoutMs: spawnTimeoutMs })
  }

  async askCoordinator(input: { question?: string; resume?: string; to?: string; run?: string; options?: string; wait?: boolean; timeoutMs?: number; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!input.question && !input.resume) throw new OrcaHubError('invalid-argument', 'ask requires question or resume')
    const flags: string[] = []
    if (input.question) flags.push('--question', input.question)
    if (input.resume) flags.push('--resume', input.resume)
    if (input.to) flags.push('--to', input.to)
    if (input.run) flags.push('--run', input.run)
    if (input.options) flags.push('--options', input.options)
    if (input.wait === true) flags.push('--wait')
    if (input.timeoutMs !== undefined) flags.push('--timeout-ms', String(input.timeoutMs))
    flags.push(...this.remoteTargetFlags(input))
    // W2108 B4: a waiting ask must outlive the CLI wait (default 600s) — the spawn
    // cap follows the wait window (+30s grace) instead of the global 120s kill.
    const spawnTimeoutMs = input.wait === true ? (input.timeoutMs ?? 600_000) + 30_000 : undefined
    return this.call('ask', flags, spawnTimeoutMs === undefined ? {} : { timeoutMs: spawnTimeoutMs })
  }

  async replyMail(input: { id: string; body: string; run?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!input.id) throw new OrcaHubError('invalid-argument', 'reply requires --id')
    if (input.body === undefined || input.body === '') throw new OrcaHubError('invalid-argument', 'reply requires --body')
    // W2108: long bodies go over stdin (--body-file -) to stay off the argv limit.
    const stdin = input.body.length > 8_000 ? input.body : undefined
    const flags: string[] = ['--id', input.id, ...(stdin !== undefined ? ['--body-file', '-'] : ['--body', input.body])]
    if (input.run) flags.push('--run', input.run)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('reply', flags, stdin !== undefined ? { stdin } : {})
  }

  async dispatchTask(input: { taskId: string; to: string; run?: string; inject?: boolean; dryRun?: boolean; returnPreamble?: boolean; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!input.taskId) throw new OrcaHubError('invalid-argument', 'dispatch requires --task')
    if (!input.to) throw new OrcaHubError('invalid-argument', 'dispatch requires --to')
    const flags: string[] = ['--task', input.taskId, '--to', input.to]
    if (input.run) flags.push('--run', input.run)
    if (input.inject === true) flags.push('--inject')
    if (input.dryRun === true) flags.push('--dry-run')
    if (input.returnPreamble === true) flags.push('--return-preamble')
    flags.push(...this.remoteTargetFlags(input))
    return this.call('dispatch', flags)
  }

  async dispatchShow(input: { taskId: string; preamble?: boolean; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!input.taskId) throw new OrcaHubError('invalid-argument', 'dispatch-show requires --task')
    const flags: string[] = ['--task', input.taskId]
    if (input.preamble === true) flags.push('--preamble')
    flags.push(...this.remoteTargetFlags(input))
    return this.call('dispatch-show', flags)
  }

  async brief(dispatchId: string, remote?: OrcaRemoteTarget): Promise<OrcaCall> {
    if (!dispatchId) throw new OrcaHubError('invalid-argument', 'brief requires --dispatch')
    return this.call('brief', ['--dispatch', dispatchId, ...this.remoteTargetFlags(remote)])
  }

  async workerList(input: { run?: string; terminalState?: string; includeRemote?: boolean; cursor?: string; limit?: number; pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.run) flags.push('--run', input.run)
    if (input.terminalState) flags.push('--terminal-state', input.terminalState)
    if (input.includeRemote === true) flags.push('--include-remote')
    if (input.cursor) flags.push('--cursor', input.cursor)
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    flags.push(...this.remoteTargetFlags(input))
    return this.call('worker-list', flags)
  }

  async workerKeepOpen(dispatchId: string, remote?: OrcaRemoteTarget): Promise<OrcaCall> {
    if (!dispatchId) throw new OrcaHubError('invalid-argument', 'worker-keep-open requires --dispatch')
    return this.call('worker-keep-open', ['--dispatch', dispatchId, ...this.remoteTargetFlags(remote)])
  }

  async workerAbandon(dispatchId: string, remote?: OrcaRemoteTarget): Promise<OrcaCall> {
    if (!dispatchId) throw new OrcaHubError('invalid-argument', 'worker-abandon requires --dispatch')
    return this.call('worker-abandon', ['--dispatch', dispatchId, ...this.remoteTargetFlags(remote)])
  }

  async requestShow(requestId: string, remote?: OrcaRemoteTarget): Promise<OrcaCall> {
    if (!requestId) throw new OrcaHubError('invalid-argument', 'request-show requires --request')
    return this.call('request-show', ['--request', requestId, ...this.remoteTargetFlags(remote)])
  }

  async denyPrompt(input: { dispatchId: string; approvalId: string; reason: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!input.dispatchId) throw new OrcaHubError('invalid-argument', 'deny requires --dispatch')
    if (!input.approvalId) throw new OrcaHubError('invalid-argument', 'deny requires --prompt (the approval id from the escalation)')
    if (!input.reason) throw new OrcaHubError('invalid-argument', 'deny requires --reason')
    return this.call('deny', ['--dispatch', input.dispatchId, '--prompt', input.approvalId, '--reason', input.reason, ...this.remoteTargetFlags(input)])
  }

  async resetScope(scope: 'all' | 'tasks' | 'messages', remote?: OrcaRemoteTarget): Promise<OrcaCall> {
    const flags = scope === 'all' ? ['--all'] : scope === 'tasks' ? ['--tasks'] : scope === 'messages' ? ['--messages'] : []
    if (flags.length === 0) throw new OrcaHubError('invalid-argument', 'reset scope must be one of: all | tasks | messages')
    flags.push(...this.remoteTargetFlags(remote))
    return this.call('reset', flags)
  }

  async worktreeList(input: { repo?: string; limit?: number } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.repo) flags.push('--repo', input.repo)
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    return this.call('worktree-list', flags)
  }

  async worktreeCreate(input: { name: string; repo?: string; project?: string; agent?: string; prompt?: string; model?: string; effort?: string; surface?: string; setup?: string; baseBranch?: string; activate?: boolean; noParent?: boolean; parentWorktree?: string }): Promise<OrcaCall> {
    if (!input.name || input.name.trim() === '') throw new OrcaHubError('invalid-argument', 'worktree-create requires --name')
    if (!input.repo && !input.project) throw new OrcaHubError('invalid-argument', 'worktree-create requires --repo or --project')
    if (input.noParent === true && input.parentWorktree !== undefined) throw new OrcaHubError('invalid-argument', 'worktree-create: --no-parent and --parent-worktree are mutually exclusive — pick one lineage explicitly')
    if (input.parentWorktree !== undefined && (typeof input.parentWorktree !== 'string' || input.parentWorktree.trim() === '')) throw new OrcaHubError('invalid-argument', 'worktree-create parent-worktree must be a non-empty string')
    const flags: string[] = ['--name', input.name, ...(input.repo ? ['--repo', input.repo] : []), ...(input.project ? ['--project', input.project] : []), ...(input.agent ? ['--agent', input.agent] : []), ...(input.prompt ? ['--prompt', input.prompt] : []), ...(input.model ? ['--model', input.model] : []), ...(input.effort ? ['--effort', input.effort] : []), ...(input.surface ? ['--surface', input.surface] : []), ...(input.setup ? ['--setup', input.setup] : []), ...(input.baseBranch ? ['--base-branch', input.baseBranch] : []), ...(input.activate === true ? ['--activate'] : []), ...(input.noParent === true ? ['--no-parent'] : []), ...(input.parentWorktree ? ['--parent-worktree', input.parentWorktree] : [])]
    return this.call('worktree-create', flags)
  }

  async worktreeShow(worktree: string): Promise<OrcaCall> {
    if (!worktree) throw new OrcaHubError('invalid-argument', 'worktree-show requires --worktree')
    return this.call('worktree-show', ['--worktree', worktree])
  }

  async worktreeRm(input: { worktree: string; force?: boolean; deleteBranch?: boolean; runHooks?: boolean }): Promise<OrcaCall> {
    if (!input.worktree) throw new OrcaHubError('invalid-argument', 'worktree-rm requires --worktree')
    const flags: string[] = ['--worktree', input.worktree]
    if (input.force === true) flags.push('--force')
    if (input.deleteBranch === true) flags.push('--delete-branch')
    if (input.runHooks === true) flags.push('--run-hooks')
    return this.call('worktree-rm', flags)
  }

  async worktreePs(input: { since?: string; limit?: number; agentWait?: boolean } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.since) flags.push('--since', input.since)
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    if (input.agentWait === true) flags.push('--agent-wait')
    return this.call('worktree-ps', flags)
  }

  async terminalRead(input: { terminal?: string; cursor?: number; limit?: number; screen?: boolean } = {}): Promise<OrcaCall> {
    // W2108 B5: without --terminal the CLI reads "the active terminal in the current
    // worktree" — the chief must name its target.
    if (!input.terminal || input.terminal.trim() === '') throw new OrcaHubError('invalid-argument', "terminal-read requires --terminal (the CLI would otherwise read the current worktree's active terminal)")
    const flags: string[] = ['--terminal', input.terminal]
    if (input.cursor !== undefined) flags.push('--cursor', String(input.cursor))
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    if (input.screen === true) flags.push('--screen')
    return this.call('terminal-read', flags)
  }

  async terminalSendText(input: { terminal?: string; text?: string; enter?: boolean; interrupt?: boolean; waitSubmit?: number }): Promise<OrcaCall> {
    // W2107: without --terminal the CLI targets "the active terminal in the current
    // worktree" — an implicit default we refuse (a headless chief must name its target).
    if (!input.terminal || input.terminal.trim() === '') throw new OrcaHubError('invalid-argument', "terminal-send requires --terminal (the CLI would otherwise type into the current worktree's active terminal)")
    const flags: string[] = ['--terminal', input.terminal]
    if (input.text !== undefined) flags.push('--text', input.text)
    if (input.enter === true) flags.push('--enter')
    if (input.interrupt === true) flags.push('--interrupt')
    if (input.waitSubmit !== undefined) flags.push('--wait-submit', String(input.waitSubmit))
    return this.call('terminal-send', flags)
  }

  async terminalWaitFor(input: { terminal?: string; waitFor: 'exit' | 'tui-idle'; timeoutMs?: number }): Promise<OrcaCall> {
    if (input.waitFor !== 'exit' && input.waitFor !== 'tui-idle') throw new OrcaHubError('invalid-argument', 'terminal-wait --for must be exit or tui-idle')
    // W2108 B5: explicit target required (CLI default is the active terminal).
    if (!input.terminal || input.terminal.trim() === '') throw new OrcaHubError('invalid-argument', "terminal-wait requires --terminal (the CLI would otherwise watch the current worktree's active terminal)")
    // W2110: the clamp applies to BOTH the CLI flag and the spawn cap — passing the
    // raw value to the CLI left the CLI waiting 900s while the spawn died at 630s.
    const cliTimeoutMs = Math.min(input.timeoutMs ?? 60_000, 600_000)
    const flags: string[] = ['--for', input.waitFor]
    if (input.terminal) flags.push('--terminal', input.terminal)
    if (input.timeoutMs !== undefined) flags.push('--timeout-ms', String(cliTimeoutMs))
    const spawnTimeoutMs = cliTimeoutMs + 30_000
    return this.call('terminal-wait', flags, { timeoutMs: spawnTimeoutMs })
  }

  async terminalCloseTarget(input: { terminal?: string; tab?: boolean; worktree?: string; all?: boolean }): Promise<OrcaCall> {
    if (!input.terminal && !input.worktree) throw new OrcaHubError('invalid-argument', 'terminal-close requires --terminal or --worktree (with --all)')
    if (input.worktree && input.all !== true) throw new OrcaHubError('invalid-argument', 'terminal-close with --worktree requires --all')
    const flags: string[] = []
    if (input.terminal) flags.push('--terminal', input.terminal)
    if (input.tab === true) flags.push('--tab')
    if (input.worktree) flags.push('--worktree', input.worktree)
    if (input.all === true) flags.push('--all')
    return this.call('terminal-close', flags)
  }

  async agentInstalled(input: { worktree?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.worktree) flags.push('--worktree', input.worktree)
    return this.call('agent-installed', flags)
  }

  async agentModels(input: { agent: string; worktree?: string }): Promise<OrcaCall> {
    if (!input.agent) throw new OrcaHubError('invalid-argument', 'agent-models requires --agent')
    const flags: string[] = ['--agent', input.agent]
    if (input.worktree) flags.push('--worktree', input.worktree)
    return this.call('agent-models', flags)
  }

  async agentLaunch(input: { agent: string; worktree?: string; prompt?: string; model?: string; effort?: string; surface?: string }): Promise<OrcaCall> {
    if (!input.agent) throw new OrcaHubError('invalid-argument', 'agent-launch requires --agent')
    // W2108 B5: red-team ruling — the CLI default ("workspace containing the current
    // directory") lands somewhere the chief did not choose; require an explicit worktree.
    if (!input.worktree || input.worktree.trim() === '') throw new OrcaHubError('invalid-argument', 'agent-launch requires --worktree (the CLI default lands in the workspace containing the current directory, which is not a choice the chief made)')
    const flags: string[] = ['--agent', input.agent]
    if (input.worktree) flags.push('--worktree', input.worktree)
    if (input.prompt) flags.push('--prompt', input.prompt)
    if (input.model) flags.push('--model', input.model)
    if (input.effort) flags.push('--effort', input.effort)
    if (input.surface) flags.push('--surface', input.surface)
    return this.call('agent-launch', flags)
  }

  async agentList(input: { worktree?: string; state?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.worktree) flags.push('--worktree', input.worktree)
    if (input.state) flags.push('--state', input.state)
    return this.call('agent-list', flags)
  }

  async agentShow(sessionId: string): Promise<OrcaCall> {
    if (!sessionId) throw new OrcaHubError('invalid-argument', 'agent-show requires the orca_session_id')
    return this.call('agent-show', ['--id', sessionId])
  }

  async agentRead(sessionId: string, limit?: number): Promise<OrcaCall> {
    if (!sessionId) throw new OrcaHubError('invalid-argument', 'agent-read requires the orca_session_id')
    const flags: string[] = ['--id', sessionId]
    if (limit !== undefined) flags.push('--limit', String(limit))
    return this.call('agent-read', flags)
  }

  async agentSendText(input: { sessionId: string; text: string; now?: boolean }): Promise<OrcaCall> {
    if (!input.sessionId) throw new OrcaHubError('invalid-argument', 'agent-send requires the orca_session_id')
    if (input.text === undefined || input.text === '') throw new OrcaHubError('invalid-argument', 'agent-send requires --text')
    const flags: string[] = ['--id', input.sessionId, '--text', input.text]
    if (input.now === true) flags.push('--now')
    return this.call('agent-send', flags)
  }

  async agentWaitTurn(input: { requestId: string; timeoutSeconds?: number }): Promise<OrcaCall> {
    if (!input.requestId) throw new OrcaHubError('invalid-argument', 'agent-wait requires --request-id (from agent-send)')
    const flags: string[] = ['--request-id', input.requestId]
    if (input.timeoutSeconds !== undefined) flags.push('--timeout', String(input.timeoutSeconds))
    // W2108 B4: same rule as ask --wait — the spawn cap follows the wait window.
    const spawnTimeoutMs = (input.timeoutSeconds ?? 60) * 1000 + 30_000
    return this.call('agent-wait', flags, { timeoutMs: spawnTimeoutMs })
  }

  async fileDiff(input: { path: string; staged?: boolean; worktree?: string }): Promise<OrcaCall> {
    if (!input.path) throw new OrcaHubError('invalid-argument', 'file-diff requires --path')
    const flags: string[] = ['--path', input.path]
    if (input.staged === true) flags.push('--staged')
    if (input.worktree) flags.push('--worktree', input.worktree)
    return this.call('file-diff', flags)
  }

  async approvePrompt(input: { dispatchId: string; approvalId: string; reason: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!input.dispatchId) throw new OrcaHubError('invalid-argument', 'approve requires --dispatch')
    if (!input.approvalId) throw new OrcaHubError('invalid-argument', 'approve requires --prompt (the approval id from the escalation)')
    if (!input.reason) throw new OrcaHubError('invalid-argument', 'approve requires --reason')
    return this.call('approve', ['--dispatch', input.dispatchId, '--prompt', input.approvalId, '--reason', input.reason, ...this.remoteTargetFlags(input)])
  }

  async projectList(): Promise<OrcaCall> {
    return this.call('project-list')
  }

  async projectSetups(input: { project?: string; host?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.project) flags.push('--project', input.project)
    if (input.host) flags.push('--host', input.host)
    return this.call('project-setups', flags)
  }

  async projectSetupExistingFolder(input: { project: string; host: string; path: string; kind?: string; displayName?: string }): Promise<OrcaCall> {
    if (!input.project) throw new OrcaHubError('invalid-argument', 'project-setup-existing-folder requires --project')
    if (!input.host) throw new OrcaHubError('invalid-argument', 'project-setup-existing-folder requires --host')
    if (!input.path) throw new OrcaHubError('invalid-argument', 'project-setup-existing-folder requires --path')
    const flags: string[] = ['--project', input.project, '--host', input.host, '--path', input.path]
    if (input.kind) flags.push('--kind', input.kind)
    if (input.displayName) flags.push('--display-name', input.displayName)
    return this.call('project-setup-existing-folder', flags)
  }

  async repoAdd(input: { path: string; kind?: string }): Promise<OrcaCall> {
    if (!input.path) throw new OrcaHubError('invalid-argument', 'repo-add requires --path')
    const flags: string[] = ['--path', input.path]
    if (input.kind) flags.push('--kind', input.kind)
    return this.call('repo-add', flags)
  }

  async repoList(): Promise<OrcaCall> {
    return this.call('repo-list')
  }

  async repoShow(repoSelector: string): Promise<OrcaCall> {
    if (!repoSelector) throw new OrcaHubError('invalid-argument', 'repo-show requires --repo')
    return this.call('repo-show', ['--repo', repoSelector])
  }

  async referenceAdd(input: { urls: string[] | string; worktree: string; referenceSite?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    const urls = Array.isArray(input.urls) ? input.urls : [input.urls]
    if (urls.length === 0 || urls.some((url) => typeof url !== 'string' || url.trim() === '')) {
      throw new OrcaHubError('invalid-argument', 'reference-add requires at least one non-empty URL or Jira key')
    }
    if (!input.worktree || input.worktree.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'reference-add requires --worktree')
    }
    const flags: string[] = [...urls, '--worktree', input.worktree]
    if (input.referenceSite) flags.push('--reference-site', input.referenceSite)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('reference-add', flags)
  }

  async referenceRemove(input: { urls?: string[] | string; keys?: string[] | string; worktree: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    const urls = input.urls === undefined ? [] : Array.isArray(input.urls) ? input.urls : [input.urls]
    const keys = input.keys === undefined ? [] : Array.isArray(input.keys) ? input.keys : [input.keys]
    if (urls.some((url) => typeof url !== 'string' || url.trim() === '')) {
      throw new OrcaHubError('invalid-argument', 'reference-remove urls must contain non-empty strings')
    }
    if (keys.some((key) => typeof key !== 'string' || key.trim() === '')) {
      throw new OrcaHubError('invalid-argument', 'reference-remove keys must contain non-empty strings')
    }
    if (urls.length === 0 && keys.length === 0) {
      throw new OrcaHubError('invalid-argument', 'reference-remove requires at least one URL or Jira key')
    }
    if (!input.worktree || input.worktree.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'reference-remove requires --worktree')
    }
    const flags: string[] = [...urls, ...keys.flatMap((key) => ['--key', key]), '--worktree', input.worktree]
    flags.push(...this.remoteTargetFlags(input))
    return this.call('reference-remove', flags)
  }
  async artifactsShare(input: { file: string; apiUrl?: string }): Promise<OrcaCall> { if (typeof input.file !== 'string' || input.file.trim() === '') throw new OrcaHubError('invalid-argument', 'artifacts-share requires a non-empty file string'); if (input.apiUrl !== undefined && (typeof input.apiUrl !== 'string' || input.apiUrl.trim() === '')) throw new OrcaHubError('invalid-argument', 'artifacts-share apiUrl must be a non-empty string'); return this.call('artifacts-share', [input.file, ...(input.apiUrl ? ['--api-url', input.apiUrl] : [])]) }
  async artifactsUpdate(input: { file: string; apiUrl?: string }): Promise<OrcaCall> { if (typeof input.file !== 'string' || input.file.trim() === '') throw new OrcaHubError('invalid-argument', 'artifacts-update requires a non-empty file string'); if (input.apiUrl !== undefined && (typeof input.apiUrl !== 'string' || input.apiUrl.trim() === '')) throw new OrcaHubError('invalid-argument', 'artifacts-update apiUrl must be a non-empty string'); return this.call('artifacts-update', [input.file, ...(input.apiUrl ? ['--api-url', input.apiUrl] : [])]) }
  async artifactsDelete(input: { id: string; apiUrl?: string }): Promise<OrcaCall> { if (typeof input.id !== 'string' || input.id.trim() === '') throw new OrcaHubError('invalid-argument', 'artifacts-delete requires a non-empty id string'); if (input.apiUrl !== undefined && (typeof input.apiUrl !== 'string' || input.apiUrl.trim() === '')) throw new OrcaHubError('invalid-argument', 'artifacts-delete apiUrl must be a non-empty string'); return this.call('artifacts-delete', [input.id, ...(input.apiUrl ? ['--api-url', input.apiUrl] : [])]) }
  async artifactsUnshare(input: { file: string; apiUrl?: string }): Promise<OrcaCall> { if (typeof input.file !== 'string' || input.file.trim() === '') throw new OrcaHubError('invalid-argument', 'artifacts-unshare requires a non-empty file string'); if (input.apiUrl !== undefined && (typeof input.apiUrl !== 'string' || input.apiUrl.trim() === '')) throw new OrcaHubError('invalid-argument', 'artifacts-unshare apiUrl must be a non-empty string'); return this.call('artifacts-unshare', [input.file, ...(input.apiUrl ? ['--api-url', input.apiUrl] : [])]) }

  async clipboardWrite(input: { text: string; worktree?: string; page?: string }): Promise<OrcaCall> {
    if (typeof input.text !== 'string' || input.text.trim() === '') throw new OrcaHubError('invalid-argument', 'clipboard-write requires a non-empty text string')
    for (const [key, value] of Object.entries({ worktree: input.worktree, page: input.page })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `clipboard-write ${key} must be a non-empty string`)
      }
    }
    const flags: string[] = ['--text', input.text]
    if (input.worktree !== undefined) flags.push('--worktree', input.worktree)
    if (input.page !== undefined) flags.push('--page', input.page)
    return this.call('clipboard-write', flags)
  }

  async open(input: { newWindow?: boolean; target?: string; project?: string; worktree?: string; bot?: string; host?: string }): Promise<OrcaCall> {
    if (input.newWindow !== undefined && typeof input.newWindow !== 'boolean') {
      throw new OrcaHubError('invalid-argument', 'open newWindow must be a boolean')
    }
    for (const [key, value] of Object.entries({ target: input.target, project: input.project, worktree: input.worktree, bot: input.bot, host: input.host })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `open ${key} must be a non-empty string`)
      }
    }
    if (input.newWindow !== true && [input.target, input.project, input.worktree, input.bot].some((value) => value !== undefined)) {
      throw new OrcaHubError('invalid-argument', 'open target, project, worktree, and bot require newWindow:true')
    }
    const flags: string[] = []
    if (input.newWindow === true) {
      flags.push('--new-window')
      if (input.target !== undefined) flags.push(input.target)
    }
    if (input.project !== undefined) flags.push('--project', input.project)
    if (input.worktree !== undefined) flags.push('--worktree', input.worktree)
    if (input.bot !== undefined) flags.push('--bot', input.bot)
    if (input.host !== undefined) flags.push('--host', input.host)
    return this.call('open', flags)
  }

  async openUrl(input: { url: string; worktree?: string }): Promise<OrcaCall> {
    if (typeof input.url !== 'string' || (!/^https?:\/\//i.test(input.url))) {
      throw new OrcaHubError('invalid-argument', 'open-url url must start with http:// or https://')
    }
    if (input.worktree !== undefined && (typeof input.worktree !== 'string' || input.worktree.trim() === '')) {
      throw new OrcaHubError('invalid-argument', 'open-url worktree must be a non-empty string')
    }
    const flags: string[] = ['--url', input.url]
    if (input.worktree !== undefined) flags.push('--worktree', input.worktree)
    return this.call('open-url', flags)
  }

  async pdf(input: { worktree?: string; page?: string }): Promise<OrcaCall> {
    for (const [key, value] of Object.entries({ worktree: input.worktree, page: input.page })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `pdf ${key} must be a non-empty string`)
      }
    }
    const flags: string[] = []
    if (input.worktree !== undefined) flags.push('--worktree', input.worktree)
    if (input.page !== undefined) flags.push('--page', input.page)
    return this.call('pdf', flags)
  }

  async reload(input: { worktree?: string; expectUrl?: string; page?: string }): Promise<OrcaCall> {
    for (const [key, value] of Object.entries({ worktree: input.worktree, expectUrl: input.expectUrl, page: input.page })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', 'reload ' + key + ' must be a non-empty string')
      }
    }
    if (input.expectUrl !== undefined) {
      let validUrl = false
      try {
        const url = new URL(input.expectUrl)
        validUrl = /^https?:\/\/[^/?#]+(?:[/?#]|$)/i.test(input.expectUrl) && (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== ''
      } catch {}
      if (!validUrl) throw new OrcaHubError('invalid-argument', 'reload expectUrl must be an absolute http(s) URL')
    }
    const flags: string[] = []
    if (input.worktree !== undefined) flags.push('--worktree', input.worktree)
    if (input.expectUrl !== undefined) flags.push('--expect-url', input.expectUrl)
    if (input.page !== undefined) flags.push('--page', input.page)
    return this.call('reload', flags)
  }

  async windowFocus(input: { window?: string }): Promise<OrcaCall> {
    if (typeof input.window !== 'string' || input.window.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'window-focus requires a non-empty window string')
    }
    return this.call('window-focus', [input.window])
  }
  async pluginTypes(input: { dir: string }): Promise<OrcaCall> {
    if (typeof input.dir !== 'string' || input.dir.trim() === '') throw new OrcaHubError('invalid-argument', 'plugin-types requires <dir>')
    return this.call('plugin-types', [input.dir])
  }
  async pluginDevInspect(input: { plugin: string }): Promise<OrcaCall> { if (typeof input.plugin !== 'string' || input.plugin.trim() === '') throw new OrcaHubError('invalid-argument', 'plugin-dev-inspect requires <plugin-key>'); return this.call('plugin-dev-inspect', ['inspect', input.plugin]) }
  async pluginOpen(input: { plugin: string; panel?: string; editor?: string }): Promise<OrcaCall> { if (typeof input.plugin !== 'string' || input.plugin.trim() === '' || (input.panel !== undefined && (typeof input.panel !== 'string' || input.panel.trim() === '')) || (input.editor !== undefined && (typeof input.editor !== 'string' || input.editor.trim() === ''))) throw new OrcaHubError('invalid-argument', 'plugin-open requires a non-empty plugin and optional non-empty selector'); if (input.panel !== undefined && input.editor !== undefined) throw new OrcaHubError('invalid-argument', 'plugin-open accepts only one of panel or editor'); return this.call('plugin-open', [input.plugin, ...(input.panel !== undefined ? ['--panel', input.panel] : []), ...(input.editor !== undefined ? ['--editor', input.editor] : [])]) }
  async pluginCreate(input: PluginCreateInput): Promise<OrcaCall> { return this.call('plugin-create', pluginCreateArgs(input)) }
  async pluginShot(input: { plugin: string; panel?: string; editor?: string; statusBar?: boolean; window?: boolean; theme?: 'light' | 'dark'; width?: number; height?: number; act?: string; inPlace?: boolean; scenario?: string; out?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (typeof input.plugin !== 'string' || input.plugin.trim() === '') throw new OrcaHubError('invalid-argument', 'plugin-shot requires <plugin-key|dir>')
    for (const [key, value] of Object.entries({ panel: input.panel, editor: input.editor, scenario: input.scenario, out: input.out })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) throw new OrcaHubError('invalid-argument', `plugin-shot ${key} must be a non-empty string`)
    }
    const selectorCount = [input.panel !== undefined, input.editor !== undefined, input.statusBar === true, input.window === true].filter(Boolean).length
    if (selectorCount > 1) throw new OrcaHubError('invalid-argument', 'plugin-shot accepts only one of panel, editor, statusBar, or window')
    if (input.theme !== undefined && input.theme !== 'light' && input.theme !== 'dark') throw new OrcaHubError('invalid-argument', 'plugin-shot theme must be light or dark')
    for (const [key, value] of Object.entries({ width: input.width, height: input.height })) {
      if (value !== undefined && (!Number.isInteger(value) || value <= 0)) throw new OrcaHubError('invalid-argument', `plugin-shot ${key} must be a positive integer`)
    }
    if (input.act !== undefined) {
      if (typeof input.act !== 'string' || input.act.trim() === '') throw new OrcaHubError('invalid-argument', 'plugin-shot act must be a non-empty JSON string')
      try { JSON.parse(input.act) } catch { throw new OrcaHubError('invalid-argument', 'plugin-shot act must be valid JSON') }
    }
    if (input.act !== undefined && input.scenario !== undefined) throw new OrcaHubError('invalid-argument', 'plugin-shot act and scenario are mutually exclusive')
    if (input.inPlace === true && input.act === undefined) throw new OrcaHubError('invalid-argument', 'plugin-shot inPlace requires act')
    const flags: string[] = [input.plugin]
    if (input.panel !== undefined) flags.push('--panel', input.panel)
    if (input.editor !== undefined) flags.push('--editor', input.editor)
    if (input.statusBar === true) flags.push('--status-bar')
    if (input.window === true) flags.push('--window')
    if (input.theme !== undefined) flags.push('--theme', input.theme)
    if (input.width !== undefined) flags.push('--width', String(input.width))
    if (input.height !== undefined) flags.push('--height', String(input.height))
    if (input.act !== undefined) flags.push('--act', input.act)
    if (input.inPlace === true) flags.push('--in-place')
    if (input.scenario !== undefined) flags.push('--scenario', input.scenario)
    if (input.out !== undefined) flags.push('--out', input.out)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('plugin-shot', flags)
  }
  // ---- W2127 B2 typed surface (flags verified against the archived 1.4.312 help) ----

  async terminalShow(input: { terminal?: string } = {}): Promise<OrcaCall> {
    // W2108 B5 口径：不带 --terminal 时 CLI 指向「当前 worktree 活动终端」——必填。
    if (!input.terminal || input.terminal.trim() === '') throw new OrcaHubError('invalid-argument', "terminal-show requires --terminal (the CLI would otherwise show the current worktree's active terminal)")
    return this.call('terminal-show', ['--terminal', input.terminal])
  }

  async terminalRename(input: { terminal?: string; title?: string }): Promise<OrcaCall> {
    if (!input.terminal || input.terminal.trim() === '') throw new OrcaHubError('invalid-argument', "terminal-rename requires --terminal")
    const flags: string[] = ['--terminal', input.terminal]
    if (input.title !== undefined) flags.push('--title', input.title)
    return this.call('terminal-rename', flags)
  }

  async chatRename(input: { name?: string; sessionId?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!input.name || input.name.trim() === '') throw new OrcaHubError('invalid-argument', 'chat-rename requires --name')
    if (input.sessionId !== undefined && input.sessionId.trim() === '') throw new OrcaHubError('invalid-argument', 'chat-rename --session must be a non-empty session id')
    if (input.environment !== undefined && input.sessionId === undefined) throw new OrcaHubError('invalid-argument', 'chat-rename requires --session with --environment')
    const flags: string[] = ['--name', input.name]
    if (input.sessionId !== undefined) flags.push('--session', input.sessionId)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('chat-rename', flags)
  }
  async hostName(input: { name?: string; pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    if (input.name !== undefined && typeof input.name !== 'string') throw new OrcaHubError('invalid-argument', 'host-name name must be a string')
    const flags: string[] = []
    if (input.name !== undefined) flags.push('--name', input.name)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('host-name', flags)
  }
  async botChatsOpen(input: { chat: string; bot?: string; focus?: boolean }): Promise<OrcaCall> { if (typeof input.chat !== 'string' || input.chat.trim() === '') throw new OrcaHubError('invalid-argument', 'bot-chats-open requires a non-empty chat id string'); if (input.bot !== undefined && (typeof input.bot !== 'string' || input.bot.trim() === '')) throw new OrcaHubError('invalid-argument', 'bot-chats-open bot must be a non-empty string'); if (input.focus !== undefined && typeof input.focus !== 'boolean') throw new OrcaHubError('invalid-argument', 'bot-chats-open focus must be a boolean'); const flags: string[] = ['open', input.chat]; if (input.bot !== undefined) flags.push('--bot', input.bot); if (input.focus === true) flags.push('--focus'); return this.call('bot-chats-open', flags) }
  async botCreate(input: BotCreateInput): Promise<OrcaCall> { return this.call('bot-create', [...botCreateArgs(input), ...this.remoteTargetFlags(input)]) }
  async botImportPlan(input: { file: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (typeof input.file !== 'string' || input.file.trim() === '') throw new OrcaHubError('invalid-argument', 'bot-import-plan requires a non-empty file string')
    return this.call('bot-import-plan', ['plan', '--file', input.file, ...this.remoteTargetFlags(input)])
  }
  async botImportDone(input: { file: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { if (typeof input.file !== 'string' || input.file.trim() === '') throw new OrcaHubError('invalid-argument', 'bot-import-done requires a non-empty file string'); return this.call('bot-import-done', ['done', '--file', input.file, ...this.remoteTargetFlags(input)]) }
  async botGoogleSetupNeedUser(input: { step: string; note: string }): Promise<OrcaCall> { if (typeof input.step !== 'string' || input.step.trim() === '') throw new OrcaHubError('invalid-argument', 'bot-google-setup-need-user requires a non-empty step string'); if (typeof input.note !== 'string' || input.note.trim() === '') throw new OrcaHubError('invalid-argument', 'bot-google-setup-need-user requires a non-empty note string'); return this.call('bot-google-setup-need-user', ['need-user', input.step, '--note', input.note]) }
  async botGoogleSetupStart(input: { mode?: 'do-it-for-me' | 'guide-here' | 'guide-browser'; page?: string; newApp?: boolean; pairingCode?: string; environment?: string }): Promise<OrcaCall> { if (input.mode !== undefined && input.mode !== 'do-it-for-me' && input.mode !== 'guide-here' && input.mode !== 'guide-browser') throw new OrcaHubError('invalid-argument', 'bot-google-setup-start mode must be do-it-for-me, guide-here, or guide-browser'); if (input.page !== undefined && (typeof input.page !== 'string' || input.page.trim() === '')) throw new OrcaHubError('invalid-argument', 'bot-google-setup-start page must be a non-empty string'); if (input.newApp !== undefined && typeof input.newApp !== 'boolean') throw new OrcaHubError('invalid-argument', 'bot-google-setup-start newApp must be a boolean'); return this.call('bot-google-setup-start', ['start', ...(input.mode ? ['--mode', input.mode] : []), ...(input.page ? ['--page', input.page] : []), ...(input.newApp === true ? ['--new-app'] : []), ...this.remoteTargetFlags(input)]) }    async botGoogleSetupStep(input: { step: string; status: string; note?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { const steps = ['account', 'project', 'apis', 'branding', 'links', 'publish', 'client', 'connect'], statuses = ['active', 'done', 'skipped', 'failed', 'pending']; if (typeof input.step !== 'string' || !steps.includes(input.step)) throw new OrcaHubError('invalid-argument', 'bot-google-setup-step step must be account, project, apis, branding, links, publish, client, or connect'); if (typeof input.status !== 'string' || !statuses.includes(input.status)) throw new OrcaHubError('invalid-argument', 'bot-google-setup-step status must be active, done, skipped, failed, or pending'); if (input.note !== undefined && (typeof input.note !== 'string' || input.note.trim() === '')) throw new OrcaHubError('invalid-argument', 'bot-google-setup-step note must be a non-empty string'); const flags = ['step', input.step, '--status', input.status, ...(input.note !== undefined ? ['--note', input.note] : []), ...this.remoteTargetFlags(input)]; return this.call('bot-google-setup-step', flags) }   async botGoogleSetupDone(input: { pairingCode?: string; environment?: string }): Promise<OrcaCall> { for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) if (value !== undefined && typeof value !== 'string') throw new OrcaHubError('invalid-argument', `bot-google-setup-done ${key} must be a string`); return this.call('bot-google-setup-done', ['done', ...this.remoteTargetFlags(input)]) }
  async tabProfileCreate(input: { label: string; scope?: 'isolated' | 'imported' }): Promise<OrcaCall> {
    if (typeof input.label !== 'string' || input.label.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'tab-profile-create requires a non-empty label string')
    }
    if (input.scope !== undefined && input.scope !== 'isolated' && input.scope !== 'imported') {
      throw new OrcaHubError('invalid-argument', 'tab-profile-create scope must be isolated or imported')
    }
    const flags: string[] = ['create', '--label', input.label]
    if (input.scope !== undefined) flags.push('--scope', input.scope)
    return this.call('tab-profile-create', flags)
  }
  async botComposioSetup(input: { app?: string; name?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { for (const [key, value] of Object.entries({ app: input.app, name: input.name })) { if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) throw new OrcaHubError('invalid-argument', `bot-composio-setup ${key} must be a non-empty string`) } return this.call('bot-composio-setup', ['setup', ...(input.app ? ['--app', input.app] : []), ...(input.name ? ['--name', input.name] : []), ...this.remoteTargetFlags(input)]) }
  async botComposioEvents(input: { hook: string; trigger: string; config?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { for (const [key, value] of Object.entries({ hook: input.hook, trigger: input.trigger })) { if (typeof value !== 'string' || value.trim() === '') throw new OrcaHubError('invalid-argument', `bot-composio-events requires a non-empty ${key} string`) } if (input.config !== undefined) { if (typeof input.config !== 'string') throw new OrcaHubError('invalid-argument', 'bot-composio-events config must be valid JSON'); try { JSON.parse(input.config) } catch { throw new OrcaHubError('invalid-argument', 'bot-composio-events config must be valid JSON') } } return this.call('bot-composio-events', ['events', '--hook', input.hook, '--trigger', input.trigger, ...(input.config ? ['--config', input.config] : []), ...this.remoteTargetFlags(input)]) }   async botToolsConnect(input: { name: string; finish?: string; bot?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { if (typeof input.name !== 'string' || input.name.trim() === '') throw new OrcaHubError('invalid-argument', 'bot-tools-connect requires a non-empty name string'); for (const [key, value] of Object.entries({ finish: input.finish, bot: input.bot })) { if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) throw new OrcaHubError('invalid-argument', `bot-tools-connect ${key} must be a non-empty string`) } return this.call('bot-tools-connect', ['connect', input.name, ...(input.finish !== undefined ? ['--finish', input.finish] : []), ...(input.bot !== undefined ? ['--bot', input.bot] : []), ...this.remoteTargetFlags(input)]) } async botPost(input: { text?: string; textFile?: string; bot?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { const hasText = input.text !== undefined; const hasTextFile = input.textFile !== undefined; if (hasText === hasTextFile) throw new OrcaHubError('invalid-argument', 'bot-post requires exactly one of text or textFile'); if (hasText && (typeof input.text !== 'string' || input.text.trim() === '')) throw new OrcaHubError('invalid-argument', 'bot-post text must be a non-empty string'); if (hasTextFile && (typeof input.textFile !== 'string' || input.textFile.trim() === '')) throw new OrcaHubError('invalid-argument', 'bot-post textFile must be a non-empty string'); if (input.bot !== undefined && (typeof input.bot !== 'string' || input.bot.trim() === '')) throw new OrcaHubError('invalid-argument', 'bot-post bot must be a non-empty string'); const flags = ['--to', 'owner', ...(hasText ? ['--text', input.text!] : ['--text-file', input.textFile!]), ...(input.bot !== undefined ? ['--bot', input.bot] : []), ...this.remoteTargetFlags(input)]; return this.call('bot-post', flags) }
  async botReply(input: BotReplyInput): Promise<OrcaCall> { return this.call('bot-reply', [...botReplyArgs(input), ...this.remoteTargetFlags(input)]) }
  async botGoogleSetupAnswer(input: { path: string; values: string; card?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { for (const [key, value] of Object.entries({ path: input.path, values: input.values })) { if (typeof value !== 'string' || value.trim() === '') throw new OrcaHubError('invalid-argument', 'bot-google-setup-answer ' + key + ' must be a non-empty string') } if (input.card !== undefined && (typeof input.card !== 'string' || input.card.trim() === '')) throw new OrcaHubError('invalid-argument', 'bot-google-setup-answer card must be a non-empty string'); return this.call('bot-google-setup-answer', ['answer', input.path, '--values', input.values, ...(input.card ? ['--card', input.card] : []), ...this.remoteTargetFlags(input)]) }   async automationsWatchPr(input: AutomationsWatchPrInput): Promise<OrcaCall> { return this.call('automations-watch-pr', [...automationsWatchPrArgs(input), ...this.remoteTargetFlags(input)]) }
  async docsAppend(input: { doc: string; body?: string; bodyFile?: string; account?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { if (typeof input.doc !== 'string' || input.doc.trim() === '') throw new OrcaHubError('invalid-argument', 'docs-append requires a non-empty doc string'); const hasBody = input.body !== undefined, hasBodyFile = input.bodyFile !== undefined; if (hasBody === hasBodyFile) throw new OrcaHubError('invalid-argument', 'docs-append requires exactly one of body or bodyFile'); for (const [key, value] of Object.entries({ body: input.body, bodyFile: input.bodyFile, account: input.account })) { if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) throw new OrcaHubError('invalid-argument', `docs-append ${key} must be a non-empty string`) } return this.call('docs-append', [input.doc, ...(hasBody ? ['--body', input.body!] : ['--body-file', input.bodyFile!]), ...(input.account ? ['--account', input.account] : []), ...this.remoteTargetFlags(input)]) }   async sheetsCreate(input: { title: string; account?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { if (typeof input.title !== 'string' || input.title.trim() === '') throw new OrcaHubError('invalid-argument', 'sheets-create requires a non-empty title string'); if (input.account !== undefined && (typeof input.account !== 'string' || input.account.trim() === '')) throw new OrcaHubError('invalid-argument', 'sheets-create account must be a non-empty string'); return this.call('sheets-create', [input.title, ...(input.account ? ['--account', input.account] : []), ...this.remoteTargetFlags(input)]) }
  async sheetsAppend(input: { sheet: string; tab?: string; values?: string; valuesFile?: string; formulas?: boolean; account?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { if (typeof input.sheet !== 'string' || input.sheet.trim() === '') throw new OrcaHubError('invalid-argument', 'sheets-append requires a non-empty sheet string'); const hasValues = input.values !== undefined, hasValuesFile = input.valuesFile !== undefined; if (hasValues === hasValuesFile) throw new OrcaHubError('invalid-argument', 'sheets-append requires exactly one of values or valuesFile'); for (const [key, value] of Object.entries({ tab: input.tab, valuesFile: input.valuesFile, account: input.account })) { if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) throw new OrcaHubError('invalid-argument', `sheets-append ${key} must be a non-empty string`) } if (hasValues) { if (typeof input.values !== 'string') throw new OrcaHubError('invalid-argument', 'sheets-append values must be a JSON string'); try { JSON.parse(input.values) } catch { throw new OrcaHubError('invalid-argument', 'sheets-append values must be valid JSON') } } return this.call('sheets-append', [input.sheet, ...(input.tab ? ['--tab', input.tab] : []), ...(hasValues ? ['--values', input.values!] : ['--values-file', input.valuesFile!]), ...(input.formulas === true ? ['--formulas'] : []), ...(input.account ? ['--account', input.account] : []), ...this.remoteTargetFlags(input)]) }   async driveUpload(input: { path: string; folder?: string; convert?: boolean; account?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { if (typeof input.path !== 'string' || input.path.trim() === '') throw new OrcaHubError('invalid-argument', 'drive-upload requires a non-empty path string'); for (const [key, value] of Object.entries({ folder: input.folder, account: input.account })) { if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) throw new OrcaHubError('invalid-argument', `drive-upload ${key} must be a non-empty string`) } if (input.convert !== undefined && typeof input.convert !== 'boolean') throw new OrcaHubError('invalid-argument', 'drive-upload convert must be a boolean'); return this.call('drive-upload', [input.path, ...(input.folder ? ['--folder', input.folder] : []), ...(input.convert === true ? ['--convert'] : []), ...(input.account ? ['--account', input.account] : []), ...this.remoteTargetFlags(input)]) }
  async skillsShare(input: { skill: string | string[]; bundleName: string; releaseNotes?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { const rawSkills = input.skill as unknown; const skills = Array.isArray(rawSkills) ? rawSkills : rawSkills === undefined ? [] : [rawSkills]; if (skills.length === 0 || skills.some((skill) => typeof skill !== 'string' || skill.trim() === '')) throw new OrcaHubError('invalid-argument', 'skills-share requires one or more non-empty skill selectors'); if (typeof input.bundleName !== 'string' || input.bundleName.trim() === '') throw new OrcaHubError('invalid-argument', 'skills-share requires a non-empty bundleName string'); if (input.releaseNotes !== undefined && (typeof input.releaseNotes !== 'string' || input.releaseNotes.trim() === '')) throw new OrcaHubError('invalid-argument', 'skills-share releaseNotes must be a non-empty string'); const flags: string[] = []; for (const skill of skills) flags.push('--skill', skill); flags.push('--bundle-name', input.bundleName); if (input.releaseNotes !== undefined) flags.push('--release-notes', input.releaseNotes); flags.push(...this.remoteTargetFlags(input)); return this.call('skills-share', flags) }   async botGoogleSetupFail(input: { error: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { if (typeof input.error !== 'string' || input.error.trim() === '') throw new OrcaHubError('invalid-argument', 'bot-google-setup-fail requires a non-empty error string'); for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) if (value !== undefined && typeof value !== 'string') throw new OrcaHubError('invalid-argument', `bot-google-setup-fail ${key} must be a string`); return this.call('bot-google-setup-fail', ['fail', '--error', input.error, ...this.remoteTargetFlags(input)]) }

  async tabProfileSet(input: { page?: string; worktree?: string; profile: string }): Promise<OrcaCall> {
    const hasPage = input.page !== undefined
    const hasWorktree = input.worktree !== undefined
    if (hasPage === hasWorktree) throw new OrcaHubError('invalid-argument', 'tab-profile-set requires exactly one of --page or --worktree')
    if (hasPage && (typeof input.page !== 'string' || input.page.trim() === '')) throw new OrcaHubError('invalid-argument', 'tab-profile-set --page must be a non-empty string')
    if (hasWorktree && (typeof input.worktree !== 'string' || input.worktree.trim() === '')) throw new OrcaHubError('invalid-argument', 'tab-profile-set --worktree must be a non-empty string')
    if (typeof input.profile !== 'string' || input.profile.trim() === '') throw new OrcaHubError('invalid-argument', 'tab-profile-set requires a non-empty profile string')
    const flags: string[] = ['set', ...(hasPage ? ['--page', input.page!] : []), ...(hasWorktree ? ['--worktree', input.worktree!] : []), '--profile', input.profile]
    return this.call('tab-profile-set', flags)
  }
  async tabProfileSetDefault(input: { profile: string }): Promise<OrcaCall> { if (typeof input.profile !== 'string' || input.profile.trim() === '') throw new OrcaHubError('invalid-argument', 'tab-profile-set-default requires a non-empty profile string'); return this.call('tab-profile-set-default', ['set-default', '--profile', input.profile]) }

  async tabProfileUseDefault(input: { page: string; worktree?: string }): Promise<OrcaCall> {
    if (typeof input.page !== 'string' || input.page.trim() === '') throw new OrcaHubError('invalid-argument', 'tab-profile-use-default --page must be a non-empty string')
    if (input.worktree !== undefined && (typeof input.worktree !== 'string' || input.worktree.trim() === '')) throw new OrcaHubError('invalid-argument', 'tab-profile-use-default --worktree must be a non-empty string')
    return this.call('tab-profile-use-default', ['use-default', '--page', input.page, ...(input.worktree !== undefined ? ['--worktree', input.worktree] : [])])
  }

  async terminalSetPaneTitle(input: { terminal?: string; title?: string }): Promise<OrcaCall> {
    if (!input.terminal || input.terminal.trim() === '') throw new OrcaHubError('invalid-argument', "terminal-set-pane-title requires --terminal")
    if (input.title === undefined || input.title === '') throw new OrcaHubError('invalid-argument', 'terminal-set-pane-title requires --title')
    return this.call('terminal-set-pane-title', ['--terminal', input.terminal, '--title', input.title])
  }

  async terminalSplit(input: { terminal?: string; direction?: string; command?: string; keepOpen?: boolean } = {}): Promise<OrcaCall> {
    if (!input.terminal || input.terminal.trim() === '') throw new OrcaHubError('invalid-argument', "terminal-split requires --terminal")
    if (input.direction !== undefined && input.direction !== 'horizontal' && input.direction !== 'vertical') throw new OrcaHubError('invalid-argument', 'terminal-split --direction must be horizontal or vertical')
    const flags: string[] = ['--terminal', input.terminal]
    if (input.direction) flags.push('--direction', input.direction)
    if (input.command) flags.push('--command', input.command)
    if (input.keepOpen === true) flags.push('--keep-open')
    return this.call('terminal-split', flags)
  }

  async terminalSwitch(input: { terminal?: string } = {}): Promise<OrcaCall> {
    if (!input.terminal || input.terminal.trim() === '') throw new OrcaHubError('invalid-argument', "terminal-switch requires --terminal")
    return this.call('terminal-switch', ['--terminal', input.terminal])
  }

  async worktreeActivate(worktree: string): Promise<OrcaCall> {
    if (!worktree) throw new OrcaHubError('invalid-argument', 'worktree-activate requires --worktree')
    return this.call('worktree-activate', ['--worktree', worktree])
  }

  async worktreeCurrent(): Promise<OrcaCall> {
    return this.call('worktree-current')
  }

  async worktreeSet(input: { worktree?: string; displayName?: string; issue?: string; pr?: string; linearIssue?: string; comment?: string; workspaceStatus?: string; unread?: boolean; read?: boolean }): Promise<OrcaCall> {
    if (!input.worktree) throw new OrcaHubError('invalid-argument', 'worktree-set requires --worktree')
    const flags: string[] = ['--worktree', input.worktree]
    if (input.displayName) flags.push('--display-name', input.displayName)
    if (input.issue) flags.push('--issue', input.issue)
    if (input.pr) flags.push('--pr', input.pr)
    if (input.linearIssue) flags.push('--linear-issue', input.linearIssue)
    if (input.comment) flags.push('--comment', input.comment)
    if (input.workspaceStatus) flags.push('--workspace-status', input.workspaceStatus)
    if (input.unread === true) flags.push('--unread')
    if (input.read === true) flags.push('--read')
    return this.call('worktree-set', flags)
  }

  async agentHooksOn(): Promise<OrcaCall> { return this.call('agent-hooks-on', ['on']) }

  async agentHooksOff(): Promise<OrcaCall> { return this.call('agent-hooks-off', ['off']) }

  async agentHooksPrepareCodex(): Promise<OrcaCall> {
    return this.call('agent-hooks-prepare-codex', ['prepare-codex'])
  }

  async agentHooksStatus(): Promise<OrcaCall> {
    return this.call('agent-hooks-status', ['status'])
  }

  async fileOpen(input: { path?: string; line?: number; column?: number; worktree?: string; focus?: boolean }): Promise<OrcaCall> {
    if (!input.path) throw new OrcaHubError('invalid-argument', 'file-open requires a path')
    // W2129: --column requires --line (CLI 1-based; column alone would be silently dropped).
    if (input.column !== undefined && input.line === undefined) throw new OrcaHubError('invalid-argument', 'file-open --column requires --line (pass line together with column, or omit column)')
    const flags: string[] = [input.path]
    if (input.line !== undefined) {
      flags.push('--line', String(input.line))
      if (input.column !== undefined) flags.push('--column', String(input.column))
    }
    if (input.worktree) flags.push('--worktree', input.worktree)
    if (input.focus === true) flags.push('--focus')
    return this.call('file-open', flags)
  }

  async fileOpenChanged(input: { mode?: string; worktree?: string; focus?: boolean } = {}): Promise<OrcaCall> {
    if (input.mode !== undefined && input.mode !== 'edit' && input.mode !== 'diff' && input.mode !== 'both') throw new OrcaHubError('invalid-argument', 'file-open-changed --mode must be edit, diff or both')
    const flags: string[] = []
    if (input.mode) flags.push('--mode', input.mode)
    if (input.worktree) flags.push('--worktree', input.worktree)
    if (input.focus === true) flags.push('--focus')
    return this.call('file-open-changed', flags)
  }

  async projectSetupClone(input: { project?: string; host?: string; url?: string; destination?: string; folderName?: string; displayName?: string }): Promise<OrcaCall> {
    if (!input.project) throw new OrcaHubError('invalid-argument', 'project-setup-clone requires --project')
    if (!input.host) throw new OrcaHubError('invalid-argument', 'project-setup-clone requires --host')
    if (!input.url) throw new OrcaHubError('invalid-argument', 'project-setup-clone requires --url')
    if (!input.destination) throw new OrcaHubError('invalid-argument', 'project-setup-clone requires --destination')
    const flags: string[] = ['--project', input.project, '--host', input.host, '--url', input.url, '--destination', input.destination]
    if (input.folderName) flags.push('--folder-name', input.folderName)
    if (input.displayName) flags.push('--display-name', input.displayName)
    return this.call('project-setup-clone', flags)
  }

  async projectSetupCreate(input: { project?: string; host?: string; setupId?: string; path?: string; kind?: string; displayName?: string; worktreeBasePath?: string; gitUsername?: string; state?: string; method?: string }): Promise<OrcaCall> {
    if (!input.project) throw new OrcaHubError('invalid-argument', 'project-setup-create requires --project')
    if (!input.host) throw new OrcaHubError('invalid-argument', 'project-setup-create requires --host')
    const flags: string[] = ['--project', input.project, '--host', input.host]
    if (input.setupId) flags.push('--setup-id', input.setupId)
    if (input.path) flags.push('--path', input.path)
    if (input.kind) flags.push('--kind', input.kind)
    if (input.displayName) flags.push('--display-name', input.displayName)
    if (input.worktreeBasePath) flags.push('--worktree-base-path', input.worktreeBasePath)
    if (input.gitUsername) flags.push('--git-username', input.gitUsername)
    if (input.state) flags.push('--state', input.state)
    if (input.method) flags.push('--method', input.method)
    return this.call('project-setup-create', flags)
  }

  async projectSetupDelete(input: { setupId?: string; host?: string; force?: boolean }): Promise<OrcaCall> {
    if (!input.setupId) throw new OrcaHubError('invalid-argument', 'project-setup-delete requires --setup')
    const flags: string[] = ['--setup', input.setupId]
    if (input.host) flags.push('--host', input.host)
    if (input.force === true) flags.push('--force')
    return this.call('project-setup-delete', flags)
  }

  async projectSetupUpdate(input: { setupId?: string; host?: string; displayName?: string; path?: string; worktreeBasePath?: string; gitUsername?: string; kind?: string; state?: string; method?: string }): Promise<OrcaCall> {
    if (!input.setupId) throw new OrcaHubError('invalid-argument', 'project-setup-update requires --setup')
    const flags: string[] = ['--setup', input.setupId]
    if (input.host) flags.push('--host', input.host)
    if (input.displayName) flags.push('--display-name', input.displayName)
    if (input.path) flags.push('--path', input.path)
    if (input.worktreeBasePath) flags.push('--worktree-base-path', input.worktreeBasePath)
    if (input.gitUsername) flags.push('--git-username', input.gitUsername)
    if (input.kind) flags.push('--kind', input.kind)
    if (input.state) flags.push('--state', input.state)
    if (input.method) flags.push('--method', input.method)
    return this.call('project-setup-update', flags)
  }

  async repoHide(input: { repo?: string; host?: string }): Promise<OrcaCall> {
    if (!input.repo) throw new OrcaHubError('invalid-argument', 'repo-hide requires --repo')
    const flags: string[] = ['--repo', input.repo]
    if (input.host) flags.push('--host', input.host)
    return this.call('repo-hide', flags)
  }

  async repoUnhide(input: { repo?: string; host?: string }): Promise<OrcaCall> {
    if (!input.repo) throw new OrcaHubError('invalid-argument', 'repo-unhide requires --repo')
    const flags: string[] = ['--repo', input.repo]
    if (input.host) flags.push('--host', input.host)
    return this.call('repo-unhide', flags)
  }

  async repoSearchRefs(input: { repo?: string; query?: string; limit?: number }): Promise<OrcaCall> {
    if (!input.repo) throw new OrcaHubError('invalid-argument', 'repo-search-refs requires --repo')
    if (!input.query) throw new OrcaHubError('invalid-argument', 'repo-search-refs requires --query')
    const flags: string[] = ['--repo', input.repo, '--query', input.query]
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    return this.call('repo-search-refs', flags)
  }

  async repoSetBaseRef(input: { repo?: string; ref?: string }): Promise<OrcaCall> {
    if (!input.repo) throw new OrcaHubError('invalid-argument', 'repo-set-base-ref requires --repo')
    if (!input.ref) throw new OrcaHubError('invalid-argument', 'repo-set-base-ref requires --ref')
    return this.call('repo-set-base-ref', ['--repo', input.repo, '--ref', input.ref])
  }

  async repoSet(input: { repo?: string; externalWorktreeVisibility?: string; browserProfile?: string }): Promise<OrcaCall> {
    if (!input.repo) throw new OrcaHubError('invalid-argument', 'repo-set requires --repo')
    if (input.externalWorktreeVisibility !== undefined && input.externalWorktreeVisibility !== 'show' && input.externalWorktreeVisibility !== 'hide' && input.externalWorktreeVisibility !== 'inherit') throw new OrcaHubError('invalid-argument', 'repo-set --external-worktree-visibility must be show, hide or inherit')
    const flags: string[] = ['--repo', input.repo]
    if (input.externalWorktreeVisibility) flags.push('--external-worktree-visibility', input.externalWorktreeVisibility)
    if (input.browserProfile) flags.push('--browser-profile', input.browserProfile)
    return this.call('repo-set', flags)
  }

  /**
   * W2107: agent-context output is NOT the ok/result envelope — it is a bare
   * { schemaVersion, commandCount, commands[] } JSON document (~462KB, 440 commands
   * in 1.4.312). Parsing it through the envelope gate would always fail with
   * "unparseable", so this verb uses a dedicated no-envelope path.
   */
  async agentContext(): Promise<OrcaCall> {
    const args = this.buildArgs('agent-context', [])
    if (this.options.dryRun === true) return { verb: 'agent-context', args, result: { dryRun: true } }
    const binary = resolveOrcaBinary(this.options)
    const env = { ...process.env, ...this.options.env }
    const runner = this.options.spawn ?? defaultSpawn
    const cwd = this.options.cwd ?? (this.options.env?.ORCA_CWD?.trim() || process.cwd())
    const output = await runner({ args: [binary, ...args], cwd, env, timeoutMs: this.timeoutMs() })
    if (output.exitCode !== 0) throw orcaFailure('agent-context', undefined, { exitCode: output.exitCode, stderr: output.stderr })
    let parsed: unknown
    try { parsed = JSON.parse(output.stdout) } catch (error) {
      throw new OrcaHubError('unparseable', `agent-context did not return JSON: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new OrcaHubError('unparseable', 'agent-context JSON must be an object with schemaVersion/commandCount/commands')
    }
    return { verb: 'agent-context', args, result: parsed as Record<string, unknown> }
  } async botGoogleSetupSet(input: { account?: string; accounts?: string; kind?: 'work' | 'personal'; project?: string; services?: string; page?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> { for (const [key, value] of Object.entries({ account: input.account, accounts: input.accounts, project: input.project, services: input.services, page: input.page })) if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) throw new OrcaHubError('invalid-argument', `bot-google-setup-set ${key} must be a non-empty string`); if (input.kind !== undefined && input.kind !== 'work' && input.kind !== 'personal') throw new OrcaHubError('invalid-argument', 'bot-google-setup-set kind must be work or personal'); return this.call('bot-google-setup-set', ['set', ...(input.account ? ['--account', input.account] : []), ...(input.accounts ? ['--accounts', input.accounts] : []), ...(input.kind ? ['--kind', input.kind] : []), ...(input.project ? ['--project', input.project] : []), ...(input.services ? ['--services', input.services] : []), ...(input.page ? ['--page', input.page] : []), ...this.remoteTargetFlags(input)]) }
}
