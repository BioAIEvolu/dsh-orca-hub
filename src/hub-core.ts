import { OrcaHubError, isRecord, redactUrlUserInfo } from './errors.ts'
import type { OrcaRemoteTarget } from './orca-adapter-core.ts'
import { createOrcaAdapter, type OrcaAdapterComputer as OrcaAdapter, type OrcaAdapterOptions, type OrcaCall } from './orca-adapter.ts'
import { arrayField, normalizeRun, normalizeTask, normalizeWorker, stringField } from './parse.ts'
import { OrcaJournal, type OrcaJournalEntry, type OrcaJournalFilter } from './journal.ts'
import { OrcaRunBindings, type OrcaRunBinding } from './bindings.ts'
import { ReturnAffinity, affinityPathFor } from './return-affinity.ts'
import { ExternalEventWriter, defaultExternalEventsPath, type ExternalEvent, type ExternalEventsConfig } from './external-events.ts'
import { WorkerSessionRegistry } from './worker-session-lookup.ts'
import { normalizeMessage, parseCheckDocument } from './message-return-watcher.ts'

/** W2330: the ledger instance shape (loose to avoid a hard type dependency). */
type ReturnLedgerLike = {
  recordPending: (d: Record<string, unknown>) => { requestId: string; status: string; duplicate: boolean }
  markDelivered: (id: string) => unknown
  markFailed: (id: string, reason?: string) => unknown
  markSeen: (d: Record<string, unknown>) => { requestId: string; status: string }
  listPending: (runId?: string | null) => Array<Record<string, unknown>>
  snapshot: () => Record<string, unknown>
}
/** The watcher instance shape (loose). */
type ReturnWatcherLike = {
  start: (spec: { runId: string; mailbox?: string; runtimeId?: string }) => { watcherId: string }
  stop: (runId?: string) => void
  dispose: () => void
  snapshot: () => Record<string, unknown>
}

export type HubExternalEvent = {
  // W2105 P1: collaboration/disruptive actions join the ledger; pure reads do not.
  kind: 'run-created' | 'task-created' | 'worker-started' | 'worker-show' | 'worker-read' | 'task-updated' | 'gate-created' | 'gate-resolved'
    | 'mail-sent' | 'mail-replied' | 'mail-checked' | 'asked' | 'prompt-denied' | 'dispatched' | 'orchestration-reset'
    | 'agent-launched' | 'agent-messaged' | 'worktree-created' | 'worktree-removed' | 'worker-kept-open' | 'worker-abandoned' | 'terminal-closed' | 'terminal-input'
    | 'file-diff-opened' | 'worker-stopped' | 'worker-released' | 'run-bound' | 'terminal-created'
    | 'prompt-approved' | 'project-imported' | 'repo-added'
    | 'account-added' | 'account-removed' | 'account-selected' | 'auth-logged-in' | 'auth-logged-out' | 'environment-added' | 'environment-removed' | 'environment-forgotten' | 'environment-rolled-back' | 'environment-stopped' | 'environment-stop-cancelled' | 'environment-updated' | 'environment-recovered' | 'profile-state-rolled-back' | 'host-removed' | 'pairing-offer-created' | 'pairing-access-revoked'
    | 'terminal-renamed' | 'chat-renamed' | 'host-name-set' | 'bot-google-setup-need-user' | 'bot-google-setup-started' | 'bot-google-setup-step' | 'bot-google-setup-set' | 'bot-google-setup-answered' | 'bot-google-setup-done' | 'bot-google-setup-failed' | 'bot-composio-setup' | 'bot-composio-events' | 'bot-chat-opened' | 'bot-create-offer' | 'bot-posted' | 'bot-replied' | 'doc-created' | 'doc-appended' | 'sheet-created' | 'sheet-appended' | 'drive-uploaded' | 'skill-shared' | 'artifact-shared' | 'artifact-updated' | 'bot-import-plan-card' | 'bot-import-done-card' | 'automation-watch-pr-created' | 'pane-renamed' | 'terminal-split' | 'terminal-switched' | 'reference-added' | 'reference-removed' | 'clipboard-written' | 'clipboard-read' | 'opened' | 'url-opened' | 'pdf-saved' | 'page-reloaded' | 'window-focused' | 'tab-profile-created' | 'tab-profile-set' | 'tab-profile-default' | 'tab-profile-default-set' | 'plugin-types-generated' | 'plugin-dev-inspected' | 'plugin-opened' | 'plugin-shot-captured' | 'plugin-created'
    | 'bot-tools-connected'
    | 'credentials-set' | 'cookies-read' | 'cookies-set' | 'cookies-deleted' | 'cookies-imported' | 'cookies-refreshed' | 'storage-local-read' | 'storage-session-read' | 'storage-session-write' | 'storage-local-write' | 'storage-local-cleared' | 'storage-session-cleared' | 'plugin-logs-read'
    | 'intercept-enabled' | 'intercept-disabled' | 'intercept-listed' | 'network-read' | 'browser-headers-set'
    | 'artifact-deleted' | 'artifact-unshared'
    | 'serve-started'
    | 'serve-identity-reset'
    | 'serve-restore-resumed'
    | 'serve-service-installed'
    | 'serve-service-uninstalled'
    | 'terminal-daemon-restarted'
    | 'worktree-activated' | 'worktree-metadata-set' | 'agent-hooks-enabled' | 'agent-hooks-disabled'
    | 'file-opened' | 'file-changed-opened'
    | 'project-setup-cloned' | 'project-setup-created' | 'project-setup-deleted' | 'project-setup-updated'
    | 'repo-hidden' | 'repo-unhidden' | 'repo-base-ref-set' | 'repo-visibility-set'
    | 'linear-issue-created' | 'linear-issue-saved' | 'linear-status-set' | 'linear-priority-set' | 'linear-priority-cleared'
    | 'linear-assignee-set' | 'linear-assignee-cleared' | 'linear-label-set' | 'linear-label-added' | 'linear-label-removed'
    | 'linear-due-date-set' | 'linear-due-date-cleared' | 'linear-estimate-set' | 'linear-estimate-cleared'
    | 'linear-attached' | 'linear-comment-added' | 'linear-comment-edited' | 'linear-comment-deleted'
    | 'linear-relation-added' | 'linear-relation-removed' | 'linear-connected'
    | 'jira-assignee-set' | 'jira-assignee-cleared' | 'jira-comment-added' | 'jira-issue-created'
    | 'jira-label-added' | 'jira-label-removed' | 'jira-label-set' | 'jira-priority-cleared'
    | 'jira-priority-set' | 'jira-status-set'
    | 'mail-archived' | 'mail-drafted' | 'mail-labeled' | 'mail-marked-read' | 'mail-sent' | 'gmail-sent'
    | 'google-bot-set' | 'google-default-set' | 'google-connected' | 'google-disconnected' | 'google-client-exported' | 'google-client-imported' | 'speech-openai-key-set' | 'speech-openai-key-cleared'
    | 'calendar-event-created' | 'calendar-event-updated' | 'calendar-event-deleted' | 'calendar-invite-responded'
    | 'drive-folder-created' | 'drive-file-moved' | 'drive-file-shared'
    | 'doc-replaced' | 'doc-commented' | 'sheet-written' | 'sheet-upserted'
    | 'slack-attached' | 'slack-canvas-created' | 'slack-message-deleted' | 'slack-message-edited' | 'slack-channel-joined'
    | 'slack-list-created' | 'slack-pin-toggled' | 'slack-posted' | 'slack-react-toggled' | 'slack-schedule-cancelled'
    | 'emulator-attached' | 'emulator-button-pressed' | 'emulator-command-executed' | 'emulator-gesture-performed'
    | 'emulator-apk-installed' | 'emulator-killed' | 'emulator-app-launched' | 'emulator-permission-set'
    | 'emulator-rotated' | 'emulator-shutdown' | 'emulator-tapped' | 'emulator-text-typed'
    | 'browser-clicked' | 'browser-dblclicked' | 'browser-checked' | 'browser-unchecked' | 'browser-filled' | 'browser-cleared' | 'browser-text-typed' | 'browser-text-inserted' | 'browser-key-pressed' | 'browser-hovered' | 'browser-focused' | 'browser-highlighted'
    | 'browser-option-selected' | 'browser-select-all' | 'browser-dragged' | 'browser-scrolled' | 'browser-scrolled-into-view' | 'browser-navigated-back' | 'browser-navigated-forward' | 'browser-navigated' | 'browser-file-downloaded' | 'browser-files-uploaded' | 'browser-viewport-set' | 'browser-device-set'
    | 'browser-media-set' | 'browser-offline-set' | 'browser-capture-started' | 'browser-capture-stopped' | 'browser-tab-created' | 'browser-tab-closed' | 'browser-tab-switched' | 'browser-tab-moved'
    | 'browser-profile-cloned' | 'browser-profile-deleted' | 'browser-mouse-clicked' | 'browser-mouse-pressed' | 'browser-mouse-moved'
    | 'browser-mouse-released' | 'browser-mouse-wheeled' | 'browser-found-and-acted' | 'browser-dialog-accepted' | 'browser-dialog-dismissed' | 'browser-geolocation-set' | 'browser-extension-reloaded' | 'browser-identity-set'
    | 'computer-app-launched' | 'computer-clicked' | 'computer-text-typed' | 'computer-hotkey-sent' | 'computer-dragged'
    | 'computer-scrolled' | 'computer-text-pasted' | 'computer-key-pressed' | 'computer-value-set' | 'computer-secondary-action-performed'
    | 'computer-permission-set' | 'workspaces-cleaned' | 'plugin-restarted'
    | 'automation-created' | 'automation-edited' | 'automation-removed' | 'automation-run-started' | 'automation-run-cancelled'
    | 'bot-set' | 'bot-tool-added' | 'bot-tool-removed' | 'claude-teams-started' | 'page-evaluated' | 'browser-command-executed'
    | 'plugin-catalog-added' | 'plugin-catalog-removed' | 'plugin-checked' | 'plugin-tested'
    | 'plugin-dev-event-emitted' | 'plugin-dev-hook-run' | 'plugin-dev-loaded' | 'plugin-dev-reloaded' | 'plugin-dev-request-handled' | 'plugin-dev-unloaded' | 'plugin-dev-watch-started'
    | 'plugin-disabled' | 'plugin-enabled' | 'plugin-installed' | 'plugin-uninstalled' | 'plugin-updated' | 'plugin-system-enabled' | 'plugin-system-disabled'
    | 'skills-installed' | 'skills-updated'
  op: string
  input: Record<string, unknown>
  result: Record<string, unknown>
  at: number
}

export interface OrcaHubOptions extends OrcaAdapterOptions {
  /** Optional callback fired only after an Orca call succeeds. */
  onEvent?: (event: HubExternalEvent) => void
  /** Optional DS Bot/ledger bridge; adapter methods stay Orca-native and fail closed. */
  onLedger?: (entry: Record<string, unknown>) => void
  /** Durable run-binding store path. Undefined keeps bindings in memory; null forces memory-only. */
  statePath?: string | null
  /** Journal ring size (default 200). */
  journalMax?: number
  /** External collaborator event stream (JSONL). Default off — nothing written unless enabled. */
  externalEvents?: ExternalEventsConfig
  /** W2443: worker-start defaults applied when the caller omits agent/model/effort —
   * e.g. a routing model the hub's operator wants as the team default (the config
   * lives in the profile patch). Explicit call values always win; unset fields
   * fall through to the previous behavior (agent required, model/effort omitted). */
  workerDefaults?: { agent?: string; model?: string; effort?: string }
  /** Optional backfill timing for resolving worker orcaSessionId from agent list. */
  workerSessionLookup?: { intervalMs?: number; maxAttempts?: number; setTimer?: (fn: () => void, ms: number) => unknown; clearTimer?: (handle: unknown) => void }
}

export interface TaskRef {
  runId?: string
  taskId: string
}

/** W2233 建议5②：worker-wait 的钳制抽成纯函数——四个边界（默认/超上限/负数/轮询下限）
 *  可直接断言，不必等真实 300 秒。waitWorker 是唯一调用方。 */
export function clampWorkerWait(maxWaitMs: number | undefined, pollMs: number | undefined): { maxWaitMs: number; pollMs: number } {
  return {
    maxWaitMs: Math.min(Math.max(maxWaitMs ?? 60_000, 0), 300_000),
    pollMs: Math.max(pollMs ?? 2_000, 250),
  }
}

export class OrcaHubCore {
  readonly adapter: OrcaAdapter
  /** Durable run bindings (memory-only when statePath is undefined or null). */
  readonly bindings: OrcaRunBindings
  /** W2696: session affinity for return-wake (last caller + per-run mapping). */
  readonly returnAffinity: ReturnAffinity
  /** External event writer (inert unless enabled + path resolvable). */
  readonly externalEvents: ExternalEventWriter
  /** Small in-memory correlation maps (bounded) linking dispatchId ↔ runId for events. */
  private readonly externalDispatchToRun = new Map<string, string>()
  private readonly externalRunToDispatch = new Map<string, string[]>()
  private readonly externalTerminalToDispatch = new Map<string, string>()
  private readonly workerSessions: WorkerSessionRegistry
  protected readonly journal: OrcaJournal
  protected readonly options: OrcaHubOptions

  constructor(options: OrcaHubOptions = {}) {
    this.options = options
    this.adapter = createOrcaAdapter(options)
    this.bindings = new OrcaRunBindings(options.statePath)
    this.returnAffinity = new ReturnAffinity(affinityPathFor(options.statePath))
    const extCfg = options.externalEvents ?? {}
    const explicitExtPath = typeof extCfg.filePath === 'string' && extCfg.filePath.trim() !== '' ? extCfg.filePath : undefined
    this.externalEvents = new ExternalEventWriter(extCfg.enabled === true ? (explicitExtPath ?? defaultExternalEventsPath(options.statePath)) : null)
    this.workerSessions = new WorkerSessionRegistry(this.returnAffinity, { listTerminals: async () => (await this.adapter.terminalList()).result, listAgents: async () => (await this.adapter.agentList()).result, ...(options.workerSessionLookup ?? {}) })
    this.journal = new OrcaJournal(options.journalMax)
  }

  /** Record the creator of a run (only the successful run-create path in tools.ts calls this). */
  noteRunCreator(sessionId: string, runId?: string): boolean {
    return this.returnAffinity.note(sessionId, runId)
  }

  /** W2698/W2701/W2703: wake target for a delivery — run affinity only. Unknown or missing
   *  runId returns undefined (ledger-only); there is intentionally NO last-caller guess. */
  wakeTargetSessionFor(runId?: string): string | undefined {
    return this.returnAffinity.forRun(runId)
  }

  protected emit(kind: HubExternalEvent['kind'], input: Record<string, unknown>, call: OrcaCall): void {
    const event: HubExternalEvent = { kind, op: call.verb, input, result: call.result, at: Date.now() }
    this.options.onEvent?.(event)
    this.options.onLedger?.({ ...event, phase: 'done' })
    // W2102: journal entries must never carry explicit undefined members — the
    // receipt-level lossless pass is a safety net, not a license for the source
    // to write undefined keys (stringify would silently hide them).
    const runId = typeof input.runId === 'string' ? input.runId
      : (isRecord(call.result) && typeof call.result.runId === 'string' ? call.result.runId : undefined)
    const taskId = typeof input.taskId === 'string' ? input.taskId
      : (isRecord(call.result) && typeof call.result.taskId === 'string' ? call.result.taskId : undefined)
    const dispatchId = typeof input.dispatchId === 'string' ? input.dispatchId
      : (isRecord(call.result) && typeof call.result.dispatchId === 'string' ? call.result.dispatchId : undefined)
    const gateId = typeof input.gateId === 'string' ? input.gateId
      : (isRecord(call.result) && typeof call.result.gateId === 'string' ? call.result.gateId : undefined)
    this.journal.append({
      at: event.at,
      kind,
      phase: 'done',
      op: call.verb,
      ...(runId !== undefined ? { runId } : {}),
      ...(taskId !== undefined ? { taskId } : {}),
      ...(dispatchId !== undefined ? { dispatchId } : {}),
      ...(gateId !== undefined ? { gateId } : {}),
    })
  }

  protected emitPlan(kind: HubExternalEvent['kind'], input: Record<string, unknown>): void {
    this.options.onLedger?.({ kind, phase: 'planned', input, at: Date.now() })
    const plannedRunId = typeof input.runId === 'string' ? input.runId : undefined
    const plannedTaskId = typeof input.taskId === 'string' ? input.taskId : undefined
    this.journal.append({
      at: Date.now(),
      kind,
      phase: 'planned',
      ...(plannedRunId !== undefined ? { runId: plannedRunId } : {}),
      ...(plannedTaskId !== undefined ? { taskId: plannedTaskId } : {}),
    })
  }

  async status(remote?: OrcaRemoteTarget): Promise<OrcaCall> {
    return this.adapter.status(remote)
  }

  /**
   * Resolve a sender terminal handle when the host was not given ORCA_TERMINAL_HANDLE.
   * Lists live terminals and picks the first usable handle; never invents one.
   */
  async resolveSenderHandle(worktree?: string): Promise<string | undefined> {
    const call = await this.adapter.terminalList(worktree)
    const rows = arrayField(call.result, 'terminals', 'items') ?? []
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue
      const record = row as Record<string, unknown>
      const handle = stringField(record, 'handle')
      if (handle) return handle
    }
    return undefined
  }

  /** Create a dedicated Orca coordinator terminal (ledgered) and return its handle. */
  async createSenderTerminal(input: { worktree?: string; title?: string; command?: string; keepOpen?: boolean } = {}): Promise<string> {
    const result = await this.mutating('terminal-created', { ...input }, () => this.adapter.terminalCreate(input))
    const record = result as Record<string, unknown>
    const terminal = record.terminal && typeof record.terminal === 'object' ? (record.terminal as Record<string, unknown>) : undefined
    const handle = stringField(record, 'handle') ?? stringField(terminal, 'handle')
    if (!handle) throw new OrcaHubError('unparseable', 'Orca terminal-create returned no terminal handle', { verb: 'terminal-create', result })
    return handle
  }

  async createRun(objective: string, remote?: OrcaRemoteTarget): Promise<Record<string, unknown>> {
    if (!objective || objective.trim() === '') throw new OrcaHubError('invalid-argument', 'createRun requires a non-empty objective')
    this.emitPlan('run-created', { objective })
    let call: OrcaCall
    let run: Record<string, unknown> | undefined
    let runId: string | undefined
    try {
      call = await this.adapter.runCreate(objective, remote)
      run = normalizeRun(call.result)
      runId = stringField(call.result, 'runId', 'run_id') ?? (run ? stringField(run, 'id') : undefined)
      if (!runId) throw new OrcaHubError('unparseable', 'Orca run-create returned no run id', { verb: 'run-create', result: call.result })
    } catch (error) { this.failJournal('run-created', error); throw error }
    const result = { ...call.result, ...run, runId }
    this.bindings.bind(runId, { objective })
    // W2337 (W2336 review §4/N6): a new Run gets its return watcher started at
    // once when message-return is enabled — W2333/W2335 claimed this was fixed
    // three times, but the snapshot never had the call. Without it the watcher's
    // run list stays empty and no child is spawned for the new run.
    if (this.returnWatcher) {
      try { this.returnWatcher.start({ runId }) } catch (error) { /* watcher start must not fail the run */ }
    }

    this.emit('run-created', { objective }, { ...call, result })
    return result
  }

  async runShow(runId: string, remote?: OrcaRemoteTarget): Promise<Record<string, unknown>> {
    const call = await this.adapter.runShow(runId, remote)
    return call.result
  }

  async listRuns(remote?: OrcaRemoteTarget): Promise<Record<string, unknown>[]> {
    const call = await this.adapter.runList(remote)
    const raw = arrayField(call.result, 'runs', 'items')
    // W2102: an ok:true response without a runs/items array is an unrecognized
    // shape. Degrading it to an empty list would mark every binding stale and
    // clear the active run pointer, so fail the verification instead —
    // run-bindings reports this as verificationError and keeps bindings intact.
    if (raw === undefined) {
      throw new OrcaHubError('unparseable', 'Orca run-list returned no runs/items array — cannot verify bindings', { verb: 'run-list', result: call.result })
    }
    return raw.map((item) => normalizeRun(item)).filter((v): v is Record<string, unknown> => v !== undefined)
  }

  async bindRun(runId: string, remote?: OrcaRemoteTarget): Promise<Record<string, unknown>> {
    // W2108: run-use changes the active binding — it is an external effect, ledger it.
    const result = await this.mutating('run-bound', { runId }, () => this.adapter.runUse(runId, remote))
    this.bindings.bind(runId)
    return result
  }

  /** W2428 (W2426 P1-2): the worker shell inherits the coordinator's env —
   * ORCA_TERMINAL_HANDLE in the worker made unrelated sender tests fail (W2402
   * T2-2/T2-4). The hygiene line is appended to BOTH task content (task-based
   * starts read it from the task) and direct specs (W2420 defect 3). Idempotent:
   * skipped when the text already mentions the variable. */
  static WORKER_ENV_HYGIENE_SUFFIX = '\n\n[环境卫生（固定追加）] 运行任何测试或脚本前先执行：unset ORCA_TERMINAL_HANDLE（PowerShell：Remove-Item Env:ORCA_TERMINAL_HANDLE -ErrorAction SilentlyContinue）。worker 壳会继承协调者的该变量，不清空会让与您无关的 sender 测试失败。'
  static withWorkerEnvHygiene(text: string | undefined): string | undefined {
    if (typeof text !== 'string' || text.trim() === '') return text
    if (text.includes('ORCA_TERMINAL_HANDLE')) return text
    return text + OrcaHubCore.WORKER_ENV_HYGIENE_SUFFIX
  }

  async createTask(input: { runId?: string; spec: string; title?: string; displayName?: string; deps?: string | string[]; parent?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    if (!input.spec || input.spec.trim() === '') throw new OrcaHubError('invalid-argument', 'createTask requires spec')
    const specWithHygiene = OrcaHubCore.withWorkerEnvHygiene(input.spec) as string
    const deps = Array.isArray(input.deps) ? JSON.stringify(input.deps) : input.deps
    this.emitPlan('task-created', { runId: input.runId, title: input.title, deps })
    let call: OrcaCall
    let task: Record<string, unknown> | undefined
    let taskId: string | undefined
    try {
      call = await this.adapter.taskCreate({ spec: specWithHygiene, taskTitle: input.title, displayName: input.displayName, deps, parent: input.parent, run: input.runId, pairingCode: input.pairingCode, environment: input.environment })
      task = normalizeTask(call.result)
      taskId = stringField(call.result, 'taskId', 'id', 'task_id') ?? (task ? stringField(task, 'id') : undefined)
      if (!taskId) throw new OrcaHubError('unparseable', 'Orca task-create returned no task id', { verb: 'task-create', result: call.result })
    } catch (error) { this.failJournal('task-created', error); throw error }
    const result = { ...call.result, ...task, taskId }
    this.emit('task-created', { runId: input.runId, title: input.title }, { ...call, result })
    return result
  }

  async listTasks(input: { runId?: string; status?: string; ready?: boolean; brief?: boolean; pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>[]> {
    const call = await this.adapter.taskList({ run: input.runId, status: input.status, ready: input.ready, brief: input.brief, pairingCode: input.pairingCode, environment: input.environment })
    const raw = arrayField(call.result, 'tasks', 'items') ?? []
    return raw.map((item) => normalizeTask(item)).filter((v): v is Record<string, unknown> => v !== undefined)
  }

  async updateTask(input: { taskId?: string; status?: string; result?: string; note?: string; runId?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    // W2283 Batch 1: --note 模式（active workers only、omit --id）与 --status 模式互斥。
    if (input.note === undefined && (!input.taskId || !input.status)) throw new OrcaHubError('invalid-argument', 'updateTask requires taskId and status (or note for the passive-progress form)')
    this.emitPlan('task-updated', { taskId: input.taskId, status: input.status, note: input.note, runId: input.runId })
    let call: OrcaCall
    try {
      call = await this.adapter.taskUpdate({ id: input.taskId, status: input.status, result: input.result, note: input.note, run: input.runId, pairingCode: input.pairingCode, environment: input.environment })
    } catch (error) { this.failJournal('task-updated', error); throw error }
    this.emit('task-updated', { taskId: input.taskId, status: input.status, note: input.note }, call)
    return call.result
  }

  async startWorker(input: {
    runId?: string
    taskId?: string
    spec?: string
    /** W2443: optional — resolved from workerDefaults.agent when omitted. */
    agent?: string
    model?: string
    effort?: string
    worktree?: string
    name?: string
    repo?: string
    baseBranch?: string
    setup?: string
    title?: string
    displayName?: string
    deps?: string | string[]
    parent?: string
    keepOpen?: boolean
    timeoutMs?: number
    item?: number
    on?: string
    retryOf?: string
    for?: string
    comment?: string
    pairingCode?: string
    environment?: string
  }): Promise<Record<string, unknown>> {
    // W2443: config defaults fill omitted fields — explicit call values always win.
    const defaults = this.options.workerDefaults ?? {}
    const agent = (input.agent ?? defaults.agent ?? '').trim()
    if (!agent) throw new OrcaHubError('no-agent', 'startWorker requires agent (no config default set)')
    if (!input.taskId && !input.spec) throw new OrcaHubError('invalid-argument', 'startWorker requires taskId or spec')
    // W2420 defect 3 + W2428 P1-2: the hygiene line (shared with createTask via
    // withWorkerEnvHygiene) covers BOTH direct-spec starts and task-based starts
    // (the task content carries the same line, so task-based workers see it too).
    const spec = OrcaHubCore.withWorkerEnvHygiene(input.spec)
    const deps = Array.isArray(input.deps) ? JSON.stringify(input.deps) : input.deps
    this.emitPlan('worker-started', { runId: input.runId, taskId: input.taskId, agent, name: input.name })
    let call: OrcaCall
    let dispatchId: string | undefined
    let worker: Record<string, unknown> | undefined
    try {
      call = await this.adapter.workerStart({
      run: input.runId, task: input.taskId, spec, agent, model: input.model ?? defaults.model, effort: input.effort ?? defaults.effort,
      worktree: input.worktree, name: input.name, repo: input.repo, baseBranch: input.baseBranch, setup: input.setup,
      taskTitle: input.title, displayName: input.displayName, deps, parent: input.parent, keepOpen: input.keepOpen, timeoutMs: input.timeoutMs,
      item: input.item, on: input.on, retryOf: input.retryOf, for: input.for, comment: input.comment, pairingCode: input.pairingCode, environment: input.environment,
    })
      const worker = normalizeWorker(call.result)
      dispatchId = stringField(call.result, 'dispatchId', 'id', 'dispatch_id') ?? (worker ? stringField(worker, 'dispatchId') : undefined)
      if (!dispatchId) throw new OrcaHubError('unparseable', 'Orca worker-start returned no dispatch id', { verb: 'worker-start', result: call.result })
    } catch (error) {
      const runId = typeof input.runId === 'string' && input.runId !== '' ? input.runId : undefined
      this.emitExternal({
        source: 'orca-hub', type: 'worker-failed', at: new Date().toISOString(),
        ...(runId !== undefined ? { runId } : {}),
        ...(runId !== undefined && this.returnAffinity.forRun(runId) !== undefined ? { callerSessionId: this.returnAffinity.forRun(runId) } : {}),
        detail: { phase: 'worker-start', agent, errorCode: error instanceof OrcaHubError ? error.code : 'runtime-error' },
      })
      this.failJournal('worker-started', error); throw error
    }
    const result = {
      ...call.result,
      ...worker,
      dispatchId,
      agent: stringField(call.result, 'agent') ?? agent,
    }
    this.emit('worker-started', { runId: input.runId, taskId: input.taskId, agent }, { ...call, result })
    // External collaborator event — worker-started (real dispatchId only).
    // Hard acceptance: parse orca_session_id into affinity; absent = omitted, never crash.
    try {
      const runId = typeof input.runId === 'string' && input.runId !== '' ? input.runId : stringField(result, 'runId', 'run_id')
      const workerSessionId = await this.workerSessions.onStart({ dispatchId, runId, result, agent, externalEnabled: this.externalEvents.enabled })
      if (runId !== undefined) this.trackExternalDispatch(runId, dispatchId, stringField(result, 'terminal'))
      const stateValue = stringField(result, 'state')
      this.emitExternal({
        source: 'orca-hub', type: 'worker-started', at: new Date().toISOString(),
        ...(runId !== undefined ? { runId } : {}),
        dispatchId,
        ...(workerSessionId !== undefined ? { workerSessionId } : {}),
        ...(runId !== undefined && this.returnAffinity.forRun(runId) !== undefined ? { callerSessionId: this.returnAffinity.forRun(runId) } : {}),
        ...(typeof input.name === 'string' && input.name !== '' ? { subject: input.name } : {}),
        detail: { agent, ...(stateValue !== undefined ? { state: stateValue } : {}) },
      }, 'worker-started:' + dispatchId)
    } catch { /* external events are best-effort; never break the hub call */ }
    return result
  }

  async showWorker(dispatchId: string, remote?: OrcaRemoteTarget): Promise<Record<string, unknown>> {
    const call = await this.adapter.workerShow(dispatchId, remote)
    const worker = normalizeWorker(call.result)
    return worker ? { ...call.result, ...worker, dispatchId: stringField(worker, 'dispatchId') ?? dispatchId } : call.result
  }

  async readWorker(dispatchId: string, input: { source?: string; cursor?: string; limit?: number; pairingCode?: string; environment?: string } = {}): Promise<Record<string, unknown>> {
    const call = await this.adapter.workerRead(dispatchId, input.source, input.cursor, input.limit, { pairingCode: input.pairingCode, environment: input.environment })
    return call.result
  }

  async stopWorker(dispatchId: string, remote?: OrcaRemoteTarget): Promise<Record<string, unknown>> {
    // W2108: fencing/stopping a worker is an external effect — ledger it.
    // Emit worker-stopped ONLY after the stop actually succeeds (never fake positive on failure).
    try {
      const result = await this.mutating('worker-stopped', { dispatchId }, () => this.adapter.workerStop(dispatchId, remote))
      this.emitExternalWorkerEnd('stop', dispatchId, 'stop')
      return result
    } catch (error) {
      this.emitExternalWorkerFailure('worker-stop', dispatchId, error)
      throw error
    }
  }

  async releaseWorker(dispatchId: string, remote?: OrcaRemoteTarget): Promise<Record<string, unknown>> {
    // W2108: archiving + releasing the terminal is an external effect — ledger it.
    try {
      const result = await this.mutating('worker-released', { dispatchId }, () => this.adapter.workerRelease(dispatchId, remote))
      this.emitExternalWorkerEnd('release', dispatchId, 'release')
      return result
    } catch (error) {
      this.emitExternalWorkerFailure('worker-release', dispatchId, error)
      throw error
    }
  }

  private emitExternal(event: ExternalEvent, dedupeKey?: string): void {
    try { this.externalEvents.append(event, dedupeKey) } catch { /* external events never break the hub */ }
  }
  private trackExternalDispatch(runId: string, dispatchId: string, terminal?: string): void {
    this.externalDispatchToRun.set(dispatchId, runId)
    const prev = this.externalRunToDispatch.get(runId); if (prev === undefined) this.externalRunToDispatch.set(runId, [dispatchId]); else if (!prev.includes(dispatchId)) prev.push(dispatchId); if (terminal !== undefined) this.externalTerminalToDispatch.set(terminal, dispatchId)
    while (this.externalDispatchToRun.size > 500) {
      const oldest = this.externalDispatchToRun.keys().next().value
      if (typeof oldest !== 'string') break
      this.externalDispatchToRun.delete(oldest)
    }
    while (this.externalRunToDispatch.size > 500) {
      const oldest = this.externalRunToDispatch.keys().next().value
      if (typeof oldest !== 'string') break
      this.externalRunToDispatch.delete(oldest)
    }
  }
  /** Worker session id by dispatch first (exact worker), falling back to run affinity. */
  workerSessionForExternal(dispatchId?: string, runId?: string): string | undefined {
    return this.workerSessions.forDispatch(dispatchId, runId)
  }
  workerSessionMissReason(dispatchId: string): string | undefined { return this.workerSessions.missReason(dispatchId) }
  /** dispatchId associated with a run's hub-started external worker when unique (undefined when ambiguous for multi-worker runs). */
  externalDispatchIdForRun(runId?: string): string | undefined {
    const list = typeof runId === 'string' && runId !== '' ? this.externalRunToDispatch.get(runId) : undefined
    return list !== undefined && list.length === 1 ? list[0] : undefined
  }
  /** dispatchId for a worker terminal handle (delivery.fromHandle) — exact, no run-level guess. */
  externalDispatchIdForHandle(handle?: string): string | undefined { return typeof handle === 'string' && handle !== '' ? this.externalTerminalToDispatch.get(handle) : undefined }
  private emitExternalWorkerEnd(phase: string, dispatchId: string, action: string): void {
    this.workerSessions.cancel(dispatchId)
    const runId = this.externalDispatchToRun.get(dispatchId)
    const workerSessionId = this.workerSessions.forDispatch(dispatchId, runId)
    const callerSessionId = runId !== undefined ? this.returnAffinity.forRun(runId) : undefined
    this.emitExternal({
      source: 'orca-hub', type: 'worker-stopped', at: new Date().toISOString(), dispatchId,
      ...(runId !== undefined ? { runId } : {}),
      ...(workerSessionId !== undefined ? { workerSessionId } : {}),
      ...(callerSessionId !== undefined ? { callerSessionId } : {}),
      detail: { phase, action },
    }, 'worker-stopped:' + dispatchId + ':' + action)
  }

  private emitExternalWorkerFailure(phase: string, dispatchId: string, error: unknown): void {
    const runId = this.externalDispatchToRun.get(dispatchId)
    const callerSessionId = runId !== undefined ? this.returnAffinity.forRun(runId) : undefined
    this.emitExternal({
      source: 'orca-hub', type: 'worker-failed', at: new Date().toISOString(), dispatchId,
      ...(runId !== undefined ? { runId } : {}),
      ...(callerSessionId !== undefined ? { callerSessionId } : {}),
      detail: { phase, errorCode: error instanceof OrcaHubError ? error.code : 'runtime-error' },
    })
  }

  async createGate(input: { taskId: string; question: string; options?: string | string[]; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const options = Array.isArray(input.options) ? JSON.stringify(input.options) : input.options
    this.emitPlan('gate-created', { taskId: input.taskId, question: input.question })
    let call: OrcaCall
    let gateId: string | undefined
    try {
      call = await this.adapter.gateCreate({ task: input.taskId, question: input.question, options, pairingCode: input.pairingCode, environment: input.environment })
      gateId = stringField(call.result, 'gateId', 'id', 'gate_id')
      if (!gateId) throw new OrcaHubError('unparseable', 'Orca gate-create returned no gate id', { verb: 'gate-create', result: call.result })
    } catch (error) { this.failJournal('gate-created', error); throw error }
    const result = { ...call.result, gateId }
    this.emit('gate-created', { taskId: input.taskId }, { ...call, result })
    return result
  }

  async resolveGate(gateId: string, resolution: string, remote?: OrcaRemoteTarget): Promise<Record<string, unknown>> {
    this.emitPlan('gate-resolved', { gateId })
    let call: OrcaCall
    try {
      call = await this.adapter.gateResolve(gateId, resolution, remote)
    } catch (error) { this.failJournal('gate-resolved', error); throw error }
    this.emit('gate-resolved', { gateId }, call)
    return call.result
  }

  /** Selector verbs resolve the Orca workspace from cwd when --run is absent (R1). */
  protected async withRunHint<T>(runId: string | undefined, call: () => Promise<T>): Promise<T> {
    try {
      return await call()
    } catch (error) {
      // W2095: a run id that Orca no longer knows is a stale binding — say so
      // instead of surfacing a bare run_not_found (the binding store still names it).
      if (error instanceof OrcaHubError && error.detail?.orcaCode === 'run_not_found') {
        const stale = runId ?? this.bindings.active()
        const known = stale === undefined ? [] : this.bindings.list().map((b) => b.runId)
        throw new OrcaHubError(error.code, `Orca has no run ${JSON.stringify(runId ?? '')} (run_not_found) — the binding is stale; run-bindings reports stale bindings and clears the stale active pointer on its next call`, {
          ...error.detail, staleRunId: stale, knownRunIds: known, activeRunIdCleared: stale ?? false,
        })
      }
      if (error instanceof OrcaHubError && error.detail?.orcaCode === 'selector_ambiguous') {
        const active = this.bindings.active()
        const hint = active
          ? ` — pass runId (active binding: ${active}) or configure cwd`
          : ' — pass runId or configure cwd (adapter cwd option / ORCA_CWD)'
        throw new OrcaHubError(error.code, error.message + hint, { ...error.detail, activeRunId: active })
      }
      throw error
    }
  }

  async listGates(runId?: string, remote?: OrcaRemoteTarget): Promise<Record<string, unknown>[]> {
    return this.withRunHint(runId, async () => {
      const call = await this.adapter.gateList(runId, remote)
      return arrayField(call.result, 'gates', 'items') ?? []
    })
  }

  /** Poll worker-show until the state leaves the active set, an error surfaces, attention appears (e.g. ["input"]), or the deadline passes. */
  async waitWorker(dispatchId: string, input: { maxWaitMs?: number; pollMs?: number; untilStates?: readonly string[] } = {}): Promise<Record<string, unknown>> {
    const { maxWaitMs: cap, pollMs } = clampWorkerWait(input.maxWaitMs, input.pollMs)
    const activeStates = input.untilStates ?? ['starting', 'starting_agent', 'ready', 'dispatched', 'running', 'queued', 'live']
    const started = Date.now()
    const deadline = started + cap
    let polls = 0
    for (;;) {
      let shown: Record<string, unknown>
      try {
        shown = await this.showWorker(dispatchId)
      } catch (error) {
        if (error instanceof OrcaHubError) {
          return { dispatchId, state: 'error', orcaCode: error.detail?.orcaCode, message: error.message, wait: { polls, elapsedMs: Date.now() - started, timedOut: false } }
        }
        throw error
      }
      polls += 1
      const state = stringField(shown, 'state') ?? stringField(shown.worker as Record<string, unknown> | undefined, 'state')
      if (state === undefined || !activeStates.includes(state)) {
        return { ...shown, wait: { polls, elapsedMs: Date.now() - started, timedOut: false } }
      }
      const attention = arrayField(shown, 'attention') ?? arrayField(shown.raw as Record<string, unknown> | undefined, 'attention'); if (attention !== undefined && attention.length > 0) return { ...shown, wait: { polls, elapsedMs: Date.now() - started, timedOut: false, reason: 'attention' } } // attention:["input"]
      if (Date.now() >= deadline) {
        return { ...shown, wait: { polls, elapsedMs: Date.now() - started, timedOut: true } }
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(pollMs, deadline - Date.now())))
    }
  }

  /** W2401: validated coordinator handle for async consumers (the watcher's
   * terminalHandleProvider) — verifies the cached autoFrom (throttled) and
   * re-resolves per the W2383 rules when dead; undefined when nothing resolves
   * (fail-closed). */
  async ensureSenderHandle(): Promise<string | undefined> {
    try { await this.adapter.ensureSender() } catch { /* fail-closed or no-sender */ }
    return this.senderHandle
  }

  /** W2401: drop the cached coordinator handle (stale terminal) — the next sender
   * verb re-resolves per the W2383 rules. Explicit config/env identities untouched. */
  invalidateSender(): void {
    this.adapter.invalidateSender()
  }

  /** Selector verbs need an explicit run when the cwd is not deliberately configured. */
  cwdConfigured(): boolean {
    return this.adapter.cwdConfigured
  }

  /** W2110: the hub's own coordinator handle (check identifies its mailbox by it). */
  get senderHandle(): string | undefined {
    return this.adapter.senderHandle
  }

  /** W2443: the configured worker-start agent default (for the tool layer's
   * optionality check); undefined when unset. */
  get workerAgentDefault(): string | undefined {
    return this.options.workerDefaults?.agent
  }

  listBindings(): OrcaRunBinding[] {
    return this.bindings.list()
  }

  activeRunId(): string | undefined {
    return this.bindings.active()
  }

  setActiveRun(runId: string): boolean {
    return this.bindings.setActive(runId)
  }

  /** W2095: clear the active binding when it no longer exists in Orca. Returns the cleared id. */
  clearActiveRun(): string | undefined {
    return this.bindings.clearActive()
  }

  ledger(filter: OrcaJournalFilter = {}): OrcaJournalEntry[] {
    return this.journal.list(filter)
  }

  /** W2330: message-return wiring (phase 3) — null unless attach enabled it. */
  returnLedger: ReturnLedgerLike | null = null
  returnWatcher: {
    start: (spec: { runId: string; mailbox?: string; runtimeId?: string }) => { watcherId: string }
    stop: (runId?: string) => void
    dispose: () => void
    snapshot: () => Record<string, unknown>
  } | null = null
  onReturnDelivery: ((delivery: Record<string, unknown>) => boolean | void | Promise<boolean>) | null = null

  /**
   * Reconcile one Run mailbox after a restart (W2323 §4.1.5): consuming
   * `inbox --run <id> --full` sweep, de-duplicated through the ledger, each
   * message delivered through the same onDelivery chain as the watcher.
   * @param {string} runId - the Run whose mailbox is being swept.
   */
  async reconcileRunMailbox(runId: string): Promise<{ scanned: number; delivered: number; pending: number }> {
    if (!this.returnLedger) throw new OrcaHubError('policy', 'message return is not enabled (config.messageReturn.enabled)')
    const call = await this.adapter.inbox(runId, undefined, true)
    const result = call.result
    // Loose extraction: the runtime payload shape is not yet measured live
    // (W2323 §5); array-ish containers are swept, unknown shapes counted.
    const containers: Array<unknown> = []
    if (Array.isArray(result)) containers.push(...result)
    else if (isRecord(result)) {
      for (const key of ['messages', 'items', 'deliveries', 'results']) {
        const v = result[key]
        if (Array.isArray(v)) containers.push(...v)
      }
    }
    let delivered = 0
    let scanned = 0
    for (const item of containers) {
      const { delivery } = normalizeMessage(item, runId)
      if (delivery === null) continue
      scanned += 1
      const rec = this.returnLedger.recordPending(delivery)
      if (rec.status === 'delivered') continue // ledger already knows it — do not re-deliver
      const ok = this.onReturnDelivery ? await this.onReturnDelivery(delivery) : false
      if (ok) { this.returnLedger.markDelivered(rec.requestId); delivered += 1 }
      else this.returnLedger.markFailed(rec.requestId, 'deliverer absent or failed')
    }
    return { scanned, delivered, pending: this.returnLedger.listPending(runId).length }
  }

  /** Runtime status of the message-return wiring (ids/timings only — never bodies). */
  runtimeReturnStatus(): Record<string, unknown> {
    return {
      watcher: this.returnWatcher?.snapshot() ?? null,
      ledger: this.returnLedger?.snapshot() ?? null,
      pending: this.returnLedger?.listPending() ?? [],
    }
  }

  /**
   * W2333: record the message ids a Bot consumed through its own check/inbox
   * read into the ledger (as delivered), so the return pipeline never
   * re-delivers them. Best-effort: ledger absent or shape unknown → no-op.
   */
  protected recordConsumedMessages(result: Record<string, unknown>, runId?: string): number {
    if (!this.returnLedger) return 0
    let count = 0
    const containers: Array<unknown> = []
    if (Array.isArray(result)) containers.push(...result)
    else if (isRecord(result)) {
      for (const key of ['messages', 'items', 'deliveries', 'results']) {
        const v = result[key]
        if (Array.isArray(v)) containers.push(...v)
      }
    }
    for (const item of containers) {
      // W2337 (W2336 review §4): the consumed rows are keyed WITH the run id —
      // Bot-side check/inbox messages carry no run_id field, so the empty-runId
      // key never matched the watcher's and the same message was both consumed
      // and re-delivered. The invocation's run id anchors the key here too.
      const { delivery } = normalizeMessage(item, runId ?? '')
      // W2339 (W2338 review D7): a consumed message we cannot key (no run id in
      // the payload and none on the invocation) stays OUT of the ledger —
      // recording it under the broken '-//m-1' key would never de-duplicate
      // anything and only pollutes the dedup set.
      if (delivery === null) continue
      if (!delivery.runId) continue
      this.returnLedger.markSeen(delivery)
      count += 1
    }
    return count
  }

  /**
   * W2333 方案 A：结果回流账本的只读出口——列出未投递交付（可按 runId 过滤），
   * 返回即视为已消费（幂等：同 id 二次调用不再出现）。纯账本动作，不 spawn CLI。
   */
  returnPendingList(runId?: string): { runId?: string; count: number; deliveries: Array<Record<string, unknown>> } {
    if (!this.returnLedger) throw new OrcaHubError('policy', 'message return is not enabled (config.messageReturn.enabled)')
    const pending = this.returnLedger.listPending(runId) // W2332 阻断 C: undefined = no filter; null was filtering to runId===null records as Array<{ requestId: string; deliveryId: string | null; type: string; runtimeId: string | null; runId: string | null; observedAt: string }>
    const deliveries: Array<Record<string, unknown>> = []
    for (const rec of pending as Array<Record<string, unknown>>) {
      // W2335: include content fields — the caller needs subject/body/from to read the worker
      deliveries.push({
        deliveryId: rec.deliveryId,
        type: rec.type,
        runtimeId: rec.runtimeId,
        runId: rec.runId,
        fromHandle: rec.fromHandle ?? null,
        subject: rec.subject ?? null,
        body: rec.body ?? null,
        payload: rec.payload ?? null,
        observedAt: rec.observedAt,
      })
      this.returnLedger.markDelivered(String(rec.requestId))
    }
    return { ...(runId ? { runId } : {}), count: deliveries.length, deliveries }
  }

  async inbox(runId?: string, remote?: OrcaRemoteTarget, full?: boolean): Promise<Record<string, unknown>> {
    const call = await this.adapter.inbox(runId, remote, full)
    // W2333: consumed messages enter the ledger (W2331 residue fix); W2337:
    try { this.recordConsumedMessages(call.result, runId) } catch { /* best-effort */ }
    return call.result
  }

  protected async mutating(kind: HubExternalEvent['kind'], input: Record<string, unknown>, call: () => Promise<OrcaCall>): Promise<Record<string, unknown>> {
    this.emitPlan(kind, input)
    try {
      const result = await call()
      this.emit(kind, input, result)
      return result.result
    } catch (error) {
      // W2108: a rejected write must not be left looking "in progress" — the planned
      // row gets a terminal failed sibling with the reason.
      this.journal.append({
        at: Date.now(),
        kind,
        phase: 'failed',
        error: error instanceof Error ? error.message : String(error),
      })
      throw error
    }
  }

  /** W2108: legacy emit sites (createRun etc.) record the same terminal failure. */
  protected failJournal(kind: HubExternalEvent['kind'], error: unknown): void {
    this.journal.append({
      at: Date.now(),
      kind,
      phase: 'failed',
      error: error instanceof Error ? error.message : String(error),
    })
  }
}
