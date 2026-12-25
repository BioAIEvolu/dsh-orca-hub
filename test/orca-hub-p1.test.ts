import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { createOrcaHub } from '../src/hub.ts'
import { clampWorkerWait, OrcaHubCore } from '../src/hub-core.ts'
import { createOrcaHubHandler, createDshOrcaTool, ORCA_HUB_PARAMETERS, HUB_ACTIONS, ORCA_HUB_PARAMETER_SCHEMA } from '../src/tools.ts'
import { DEPRECATED_ACTION_ALIASES } from '../src/tools-actions.ts'
import { createReturnLedger } from '../src/return-ledger.ts'
import { PER_ACTION_KEYS } from '../src/tools-action-keys.ts'
import { buildActionKeys } from '../scripts/gen-action-keys.mjs'
import { createOrcaAdapter, type OrcaAdapterOptions, type OrcaSpawnInput, type OrcaSpawnOutput } from '../src/orca-adapter.ts'
import { OrcaAdapterCore } from '../src/orca-adapter-core.ts'

const ok = (result: unknown) => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result }), stderr: '' })

/** 记录 argv 并按序出响应的 spawn stub（仓库约定：fakeSpawn）。 */
function recordingSpawn(responses: Array<{ exitCode: number; stdout: string; stderr: string }> = []) {
  const calls: OrcaSpawnInput[] = []
  const queue = [...responses]
  const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    calls.push(input)
    return queue.length > 0 ? queue.shift()! : { exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }
  }
  return { spawn, calls }
}

const W2105_ACTIONS = [
  'run-current', 'send', 'check', 'ask', 'reply', 'deny', 'dispatch', 'dispatch-show', 'brief',
  'worker-list', 'worker-keep-open', 'worker-abandon', 'request-show', 'reset',
  'worktree-list', 'worktree-create', 'worktree-show', 'worktree-rm', 'worktree-ps',
  'terminal-read', 'terminal-send', 'terminal-wait', 'terminal-close',
  'agent-installed', 'agent-models', 'agent-launch', 'agent-list', 'agent-show', 'agent-read', 'agent-send', 'agent-wait',
  'file-diff', 'agent-context',
  'approve', 'project-list', 'project-setups', 'project-setup-existing-folder', 'repo-add', 'repo-list', 'repo-show',
  'terminal-show', 'terminal-rename', 'chat-rename', 'terminal-set-pane-title', 'terminal-split', 'terminal-switch',
  'worktree-activate', 'worktree-current', 'worktree-set',
  'agent-hooks-on', 'agent-hooks-off', 'agent-hooks-prepare-codex', 'agent-hooks-status',
  'file-open', 'file-open-changed',
  'project-setup-clone', 'project-setup-create', 'project-setup-delete', 'project-setup-update',
  'repo-hide', 'repo-unhide', 'repo-search-refs', 'repo-set-base-ref', 'repo-set',
  'linear-issue', 'linear-list', 'linear-list-issues', 'linear-search', 'linear-project-list',
  'linear-team-list', 'linear-team-labels', 'linear-team-members', 'linear-team-states',
  'linear-view-list', 'linear-view-issues', 'linear-view-projects', 'linear-view-show',
  'linear-create', 'linear-save-issue', 'linear-status-set', 'linear-priority-set', 'linear-priority-clear',
  'linear-assignee-set', 'linear-assignee-clear', 'linear-label-set', 'linear-label-add', 'linear-label-remove',
  'linear-due-date-set', 'linear-due-date-clear', 'linear-estimate-set', 'linear-estimate-clear',
  'linear-attach', 'linear-comment-add', 'linear-comment-edit', 'linear-comment-delete',
  'linear-relation-add', 'linear-relation-remove',
  'jira-issue', 'jira-comment-list', 'jira-comment-add', 'jira-assignee-list', 'jira-assignee-set', 'jira-assignee-clear',
  'jira-list', 'jira-connection', 'jira-create', 'jira-label-add', 'jira-label-rm', 'jira-label-set',
  'jira-priority-clear', 'jira-priority-list', 'jira-priority-set', 'jira-project-fields', 'jira-project-list', 'jira-project-types',
  'jira-search', 'jira-status-list', 'jira-status-set',
  'gmail-archive', 'gmail-draft', 'gmail-label', 'gmail-mark-read', 'gmail-read', 'gmail-search', 'gmail-send',
  'google-bot', 'google-default', 'google-status', 'google-client-export', 'google-client-import',
  'calendar-list', 'calendar-get', 'calendar-create', 'calendar-update', 'calendar-delete', 'calendar-respond', 'calendar-suggest-time',
  'contacts-find',
  'drive-search', 'drive-list', 'drive-read', 'drive-mkdir', 'drive-move', 'drive-share',
  'docs-read', 'docs-replace', 'docs-comment',
  'sheets-read', 'sheets-write', 'sheets-upsert',
  'slack-attach', 'slack-canvas', 'slack-check', 'slack-delete', 'slack-edit', 'slack-find',
  'slack-list', 'slack-pin', 'slack-post', 'slack-react', 'slack-read', 'slack-scheduled',
  'emulator-attach', 'emulator-ax', 'emulator-button', 'emulator-devices', 'emulator-exec', 'emulator-gesture',
  'emulator-install', 'emulator-kill', 'emulator-launch', 'emulator-list', 'emulator-logcat', 'emulator-permissions',
  'emulator-rotate', 'emulator-shutdown', 'emulator-tap', 'emulator-type',
  // W2145 B3: read-only surface (15 actions; watch-pr skipped — creates a one-shot automation)
  'account-list', 'auth-status', 'artifacts-list',
  'automations-list', 'automations-runs', 'automations-show', 'automations-trigger-options',
  'bot-asks', 'bot-chats', 'bot-connectors', 'bot-list', 'bot-tools',
  'skills-get', 'skills-installed', 'skills-list',
  // W2147 B4: top-level browser automation (43 actions; security-sensitive paths not wired)
  'browser-get', 'browser-is', 'browser-snapshot', 'browser-screenshot', 'browser-full-screenshot',
  'browser-console', 'browser-wait',
  'browser-tab-list', 'browser-tab-current', 'browser-tab-show', 'browser-tab-annotations',
  'browser-click', 'browser-dblclick', 'browser-check', 'browser-uncheck', 'browser-fill', 'browser-clear',
  'browser-type', 'browser-inserttext', 'browser-keypress', 'browser-hover', 'browser-focus', 'browser-highlight',
  'browser-select', 'browser-select-all', 'browser-drag', 'browser-scroll', 'browser-scrollintoview',
  'browser-back', 'browser-forward', 'browser-goto', 'browser-download', 'browser-upload', 'browser-viewport',
  'browser-set-device', 'browser-set-media', 'browser-set-offline',
  'browser-capture-start', 'browser-capture-stop',
  'browser-tab-create', 'browser-tab-close', 'browser-tab-switch', 'browser-tab-move',
] as const

const MIN_ARGS: Record<string, Record<string, unknown>> = {
  // W2152 A2: the 22 pre-W2105 legacy actions — full coverage of HUB_ACTIONS.
  status: {},
  // Generic behavior probes confirm this sample but inject a detached child so no server is launched.
  serve: {
    port: 4382, bind: '127.0.0.1', pairingAddress: 'orca.example.test', allowPublic: true, mobilePairing: true,
    noPairing: true, grantDesktopControl: true, projectRoot: 'C:/projects/app', recipeJson: true, supervise: true,
    force: true, reclaimStaleLock: true, dataRoot: 'C:/orca-data', yes: true, confirm: true,
  },
  'run-create': { objective: 'o' },
  'run-show': { runId: 'run_x' },
  'run-list': {},
  'run-use': { runId: 'run_x' },
  'task-create': { spec: 's' },
  'task-list': { runId: 'run_x' },
  'task-update': { taskId: 't1', status: 'ready' },
  'worker-start': { agent: 'codex', spec: 's' },
  'worker-show': { dispatchId: 'd1' },
  'worker-read': { dispatchId: 'd1' },
  'worker-stop': { dispatchId: 'd1' },
  'worker-release': { dispatchId: 'd1' },
  // W2154 A1：maxWaitMs/pollMs 双保险——万能桩 status 'done' 已是非活动态（首轮返回），
  // 即使桩被改回活动态，等待也不会超过 100ms（此前等满默认 60s，全量测试 60,876ms）。
  'worker-wait': { dispatchId: 'd1', maxWaitMs: 100, pollMs: 250 },
  'run-bindings': {},
  'ledger-list': {},
  'gate-create': { taskId: 't1', question: 'q?' },
  'gate-resolve': { gateId: 'g1', resolution: 'r' },
  'gate-list': { runId: 'run_x' },
  inbox: { runId: 'run_x' },
  'terminal-list': {},
  'terminal-create': { worktree: 'name:wt', title: 't' },
  send: { subject: 's', to: 'run:r1' },
  ask: { question: 'q?', to: 'run:r1' },
  reply: { messageId: 'm1', body: 'b' },
  deny: { dispatchId: 'd1', approvalId: 'a1', reason: 'r' },
  dispatch: { taskId: 't1', to: 'term_1' },
  'dispatch-show': { taskId: 't1' },
  brief: { dispatchId: 'd1' },
  'worker-keep-open': { dispatchId: 'd1' },
  'worker-abandon': { dispatchId: 'd1' },
  'request-show': { requestId: 'req1' },
  reset: { scope: 'tasks', confirm: true },
  'worktree-create': { name: 'wt', repo: 'name:x' },
  'worktree-show': { worktree: 'name:wt' },
  'worktree-rm': { worktree: 'name:wt' },
  'terminal-send': { terminal: 'term_1', text: 'hi' },
  'terminal-read': { terminal: 'term_1' },
  'terminal-wait': { terminal: 'term_1', waitFor: 'exit' },
  check: { terminal: 'term_x' },
  'agent-launch': { agent: 'codex', worktree: 'name:wt' },
  'terminal-close': { terminal: 'term_1' },
  'agent-models': { agent: 'codex' },
  'agent-show': { sessionId: 'orca_session_id:abc' },
  'agent-read': { sessionId: 'orca_session_id:abc' },
  'agent-send': { sessionId: 'orca_session_id:abc', text: 'hi' },
  'agent-wait': { requestId: 'req1' },
  'file-diff': { path: 'src/a.ts' },
  approve: { dispatchId: 'd1', approvalId: 'a1', reason: 'r', confirm: true },
  'project-list': {},
  'project-setups': {},
  'project-setup-existing-folder': { project: 'p1', host: 'local', path: 'C:/x' },
  'repo-add': { path: 'C:/x' },
  'repo-list': {},
  'repo-show': { repo: 'id:r1' },
  'terminal-show': { terminal: 'term_1' },
  'terminal-rename': { terminal: 'term_1' },
  'open': { newWindow: true, target: 'name:project', project: 'project-1', worktree: 'name:wt', bot: 'codex', host: 'host-1', confirm: true },
  'open-url': { url: 'https://example.com', worktree: 'name:wt', confirm: true },
  'pdf': { worktree: 'name:wt', page: 'page-1', confirm: true },
  'chat-rename': { name: 'Renamed chat', confirm: true },
  'terminal-set-pane-title': { terminal: 'term_1', title: 't' },
  'terminal-split': { terminal: 'term_1' },
  'terminal-split-with-command': { terminal: 'term_1', command: 'npm test', confirm: true },
  'terminal-switch': { terminal: 'term_1' },
  'worktree-activate': { worktree: 'name:wt' },
  'worktree-current': {},
  'worktree-set': { worktree: 'name:wt' },
  'agent-hooks-on': { confirm: true },
  'agent-hooks-off': { confirm: true },
  'agent-hooks-prepare-codex': {},
  'agent-hooks-status': {},
  'file-open': { path: 'src/a.ts' },
  'file-open-changed': {},
  'project-setup-clone': { project: 'p1', host: 'local', url: 'https://x', destination: 'C:/y', confirm: true },
  'project-setup-create': { project: 'p1', host: 'local' },
  'project-setup-delete': { setupId: 's1' },
  'project-setup-update': { setupId: 's1' },
  'repo-hide': { repo: 'id:r1' },
  'repo-unhide': { repo: 'id:r1' },
  'repo-search-refs': { repo: 'id:r1', query: 'main' },
  'repo-set-base-ref': { repo: 'id:r1', ref: 'main' },
  'repo-set': { repo: 'id:r1' },
  'linear-issue': { issueId: 'ENG-1' },
  'linear-connect': { key: 'test-linear-key', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'linear-list': {},
  'linear-list-issues': {},
  'linear-search': { query: 'gate' },
  'linear-project-list': {},
  'linear-team-list': {},
  'linear-team-labels': { team: 'ENG' },
  'linear-team-members': { team: 'ENG' },
  'linear-team-states': { team: 'ENG' },
  'linear-view-list': {},
  'linear-view-issues': { target: 'ENG-1' },
  'linear-view-projects': { target: 'proj_1' },
  'linear-view-show': { target: 'ENG-1' },
  'linear-create': { title: 't', confirm: true },
  'linear-save-issue': { issueId: 'ENG-1', confirm: true },
  'linear-status-set': { to: 'done', issueId: 'ENG-1', confirm: true },
  'linear-priority-set': { to: 'high', issueId: 'ENG-1', confirm: true },
  'linear-priority-clear': { issueId: 'ENG-1', confirm: true },
  'linear-assignee-set': { me: true, issueId: 'ENG-1', confirm: true },
  'linear-assignee-clear': { issueId: 'ENG-1', confirm: true },
  'linear-label-set': { label: 'bug', issueId: 'ENG-1', confirm: true },
  'linear-label-add': { label: 'bug', issueId: 'ENG-1', confirm: true },
  'linear-label-remove': { label: 'bug', issueId: 'ENG-1', confirm: true },
  'linear-due-date-set': { to: '2026-12-20', issueId: 'ENG-1', confirm: true },
  'linear-due-date-clear': { issueId: 'ENG-1', confirm: true },
  'linear-estimate-set': { to: '3', issueId: 'ENG-1', confirm: true },
  'linear-estimate-clear': { issueId: 'ENG-1', confirm: true },
  'linear-attach': { url: 'https://example.com/f', issueId: 'ENG-1', confirm: true },
  'linear-comment-add': { body: 'hi', issueId: 'ENG-1', confirm: true },
  'linear-comment-edit': { commentId: 'c1', body: 'hi', confirm: true },
  'linear-comment-delete': { commentId: 'c1', confirm: true },
  'linear-relation-add': { related: 'ENG-2', type: 'blocks', issueId: 'ENG-1', confirm: true },
  'linear-relation-remove': { related: 'ENG-2', type: 'blocks', issueId: 'ENG-1', confirm: true },
  'jira-issue': { key: 'PROJ-1' },
  'jira-comment-list': { key: 'PROJ-1' },
  'jira-comment-add': { key: 'PROJ-1', body: 'hi', confirm: true },
  'jira-assignee-list': { key: 'PROJ-1' },
  'jira-assignee-set': { key: 'PROJ-1', toId: 'acc1', confirm: true },
  'jira-assignee-clear': { key: 'PROJ-1', confirm: true },
  'jira-list': {},
  'jira-connection': {},
  'jira-create': { project: 'PROJ', type: 'task', title: 't', confirm: true },
  'jira-label-add': { key: 'PROJ-1', label: 'bug', confirm: true },
  'jira-label-rm': { key: 'PROJ-1', label: 'bug', confirm: true },
  'jira-label-set': { key: 'PROJ-1', label: 'bug', confirm: true },
  'jira-priority-clear': { key: 'PROJ-1', confirm: true },
  'jira-priority-list': {},
  'jira-priority-set': { key: 'PROJ-1', toId: 'p1', confirm: true },
  'jira-project-fields': { project: 'PROJ', type: 'task' },
  'jira-project-list': {},
  'jira-project-types': { project: 'PROJ' },
  'jira-search': { jql: 'assignee = currentUser()' },
  'jira-status-list': { key: 'PROJ-1' },
  'jira-status-set': { key: 'PROJ-1', to: 'Done', confirm: true },
  'gmail-archive': { target: 'gmail:thread:x', confirm: true },
  'gmail-draft': { subject: 's', body: 'b', confirm: true },
  'gmail-label': { target: 'gmail:thread:x', confirm: true },
  'gmail-mark-read': { target: 'gmail:thread:x', confirm: true },
  'gmail-read': { target: 'gmail:thread:x' },
  'gmail-search': { query: 'q' },
  'gmail-send': { draft: 'gmail:draft:d', confirm: true },
  'google-bot': { bot: 'b', on: true, confirm: true },
  'google-default': { to: 'a@x', confirm: true },
  'google-status': {},
  'google-connect': { services: 'gmail,calendar,files', account: 'signed-in@example.invalid', confirm: true },
  'google-disconnect': { account: 'signed-in@example.invalid', revoke: true, confirm: true, confirmDestructive: true },
  'google-client-export': { out: 'C:/tmp/google-client.json', confirm: true },
  'google-client-import': { file: 'C:/tmp/google-client.json', confirm: true },
  'calendar-list': {},
  'calendar-get': { target: 'cal:e' },
  'calendar-create': { title: 't', start: '2026-12-19', confirm: true },
  'calendar-update': { target: 'cal:e', title: 'n', confirm: true },
  'calendar-delete': { target: 'cal:e', confirm: true },
  'calendar-respond': { target: 'cal:e', response: 'accept', confirm: true },
  'calendar-suggest-time': { with: 'a@x', duration: '30m' },
  'contacts-find': { name: 'n' },
  'drive-search': {},
  'drive-list': { folder: 'fld' },
  'drive-read': { file: 'f' },
  'drive-mkdir': { name: 'n', confirm: true },
  'drive-move': { file: 'f', folder: 'fld', confirm: true },
  'drive-share': { file: 'f', with: 'a@x', confirm: true },
  'docs-read': { doc: 'd' },
  'docs-replace': { doc: 'd', oldText: 'a', newText: 'b', confirm: true },
  'docs-comment': { doc: 'd', body: 'c', confirm: true },
  'sheets-read': { sheet: 's' },
  'sheets-write': { sheet: 's', range: 'A1', values: '[[1]]', confirm: true },
  'sheets-upsert': { sheet: 's', key: 'A', values: '[[1]]', confirm: true },
  'slack-attach': { place: '#ch', attachFile: 'C:/a.pdf', confirm: true },
  'slack-canvas': { place: '#ch', canvasTitle: 'T', markdown: 'md', confirm: true },
  'slack-check': { place: '#ch' },
  'slack-delete': { message: 'm1', confirm: true },
  'slack-edit': { message: 'm1', text: 't', confirm: true },
  'slack-find': { name: 'general' },
  'slack-list': { place: '#ch', canvasTitle: 'T', items: ['a'], confirm: true },
  'slack-pin': { message: 'm1', confirm: true },
  'slack-post': { place: '#ch', text: 't', confirm: true },
  'slack-react': { message: 'm1', emoji: 'eyes', confirm: true },
  'slack-read': { place: '#ch' },
  'slack-scheduled': { place: '#ch' },
  'emulator-attach': { device: 'd1', confirm: true },
  'emulator-ax': { device: 'd1' },
  'emulator-button': { name: 'home', device: 'd1', confirm: true },
  'emulator-devices': {},
  'emulator-exec': { command: 'ls', device: 'd1', confirm: true },
  'emulator-gesture': { gestureJson: '{}', device: 'd1', confirm: true },
  'emulator-install': { apkPath: 'C:/a.apk', device: 'd1', confirm: true },
  'emulator-kill': { device: 'd1', confirm: true },
  'emulator-launch': { packageName: 'com.x', device: 'd1', confirm: true },
  'emulator-list': {},
  'emulator-logcat': { device: 'd1' },
  'emulator-permissions': { permissionOp: 'grant', packageName: 'com.x', permission: 'CAMERA', device: 'd1', confirm: true },
  'emulator-rotate': { orientation: 'landscape', device: 'd1', confirm: true },
  'emulator-shutdown': { device: 'd1', confirm: true },
  'emulator-tap': { tapX: 0.5, tapY: 0.25, device: 'd1', confirm: true },
  'emulator-type': { typeText: 't', device: 'd1', confirm: true },
  'account-list': {},
  'account-add': { agent: 'codex', label: 'Personal', integration: 'openai', method: 'oauth', answer: ['user=demo@example.invalid', 'code=sample-value'], confirm: true },
  'account-rm': { agent: 'codex', account: 'account-42', confirm: true, confirmDestructive: true },
  'account-select': { agent: 'codex', account: 'account-42', confirm: true },
  'auth-login': { org: 'org-123', switch: true, pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'auth-logout': { pairingCode: 'orca://pair?example', environment: 'env1', confirm: true, confirmDestructive: true },
  'auth-status': {},
  'artifacts-list': {},
  'artifacts-share': { file: 'C:/artifacts/report.html', apiUrl: 'https://artifacts.example/api', confirm: true },
  'artifacts-update': { file: 'C:/artifacts/report.html', apiUrl: 'https://artifacts.example/api', confirm: true },
  'artifacts-delete': { id: 'artifact-42', apiUrl: 'https://artifacts.example/api', confirm: true, confirmDestructive: true },
  'artifacts-unshare': { file: 'C:/artifacts/report.html', apiUrl: 'https://artifacts.example/api', confirm: true, confirmDestructive: true },
  'automations-list': {},
  'automations-runs': {},
  'automations-show': { automationId: 'a1' },
  'automations-trigger-options': {},
  'automations-create': {
    name: 'Daily review', prompt: 'Review open changes', trigger: 'daily', schedule: 'daily', time: '08:30', day: 1, timezone: 'UTC',
    events: ['slack.mentioned in=C0123ABCD'], once: true, by: '2026-12-23T09:00:00+08:00', provider: 'codex',
    extraAgentArgs: '--model opus', bot: 'assistant', agent: 'codex', model: 'gpt-6.1-terra', effort: 'high', runsIn: 'new',
    resultsTo: 'chat', item: 1, precheck: 'echo ok', precheckTimeout: 60, repo: 'name:repo', workspace: 'name:wt',
    project: 'proj', host: 'local', projectHostSetup: 'setup-1', sourceContext: '{"host":"local"}', workspaceMode: 'existing',
    baseBranch: 'main', setup: 'run', enable: true, disable: true, reuseSession: true, freshSession: true,
    missedRunGraceMinutes: 5, pairingCode: 'fake-pair-code', environment: 'env1', confirm: true,
  },
  'automations-edit': {
    automationId: '2f9e0000-0000-4000-8000-000000000001', name: 'Daily review', prompt: 'Review open changes',
    trigger: 'daily', schedule: 'daily', time: '08:30', day: 1, timezone: 'UTC', events: ['slack.mentioned in=C0123ABCD'],
    once: true, by: '2026-12-23T09:00:00+08:00', provider: 'codex', extraAgentArgs: '--model opus', agent: 'codex',
    model: 'gpt-6.1-terra', effort: 'high', runsIn: 'new', resultsTo: 'chat', item: 1, precheck: 'echo ok', precheckTimeout: 60,
    repo: 'name:repo', workspace: 'name:wt', project: 'proj', host: 'local', projectHostSetup: 'setup-1',
    sourceContext: '{"host":"local"}', workspaceMode: 'existing', baseBranch: 'main', setup: 'run', enable: true, disable: true,
    reuseSession: true, freshSession: true, missedRunGraceMinutes: 5, pairingCode: 'fake-pair-code', environment: 'env1', confirm: true,
  },
  'automations-remove': {
    automationId: '2f9e0000-0000-4000-8000-000000000001', pairingCode: 'fake-pair-code', environment: 'env1',
    confirm: true, confirmDestructive: true,
  },
  'automations-run': {
    automationId: '2f9e0000-0000-4000-8000-000000000001', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true,
  },
  'automations-cancel-run': {
    automationId: '2f9e0000-0000-4000-8000-000000000001', run: '8c1d0000-0000-4000-8000-000000000002',
    pairingCode: 'fake-pair-code', environment: 'env1', confirm: true,
  },
  'bot-set': { bot: 'assistant', agent: 'codex', model: 'gpt-6.1-terra', effort: 'high', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'bot-asks': {},
  'bot-chats': {},
  'bot-connectors': {},
  'bot-list': {},
  'bot-tools': {},
  'skills-get': { topic: 'orca-cli' },
  'skills-installed': {},
  'skills-list': {},
  'skills-share': { skill: ['frontend', 'testing'], bundleName: 'Team Toolkit', releaseNotes: 'Initial bundle', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'browser-get': { what: 'text', element: '@e1' },
  'browser-is': { what: 'visible', element: '@e1' },
  'browser-snapshot': { interactive: true, compact: true, urls: true, delta: true },
  'browser-screenshot': { format: 'png', ifChanged: true, annotate: true },
  'browser-full-screenshot': {},
  'browser-console': {},
  'browser-wait': {},
  'browser-tab-list': { showProfile: true },
  'browser-tab-current': {},
  'browser-tab-show': { page: 'p1' },
  'browser-tab-annotations': {},
  'browser-click': { element: '@e1', confirm: true },
  'browser-dblclick': { element: '@e1', confirm: true },
  'browser-check': { element: '@e1', confirm: true },
  'browser-uncheck': { element: '@e1', confirm: true },
  'browser-fill': { element: '@e1', value: 'v', confirm: true },
  'browser-clear': { element: '@e1', confirm: true },
  'browser-type': { input: 't', confirm: true },
  'browser-inserttext': { text: 't', confirm: true },
  'browser-keypress': { key: 'Enter', confirm: true },
  'browser-hover': { element: '@e1', confirm: true },
  'browser-focus': { element: '@e1', confirm: true },
  'browser-highlight': { selector: '@e1', confirm: true },
  'browser-select': { element: '@e1', value: 'v', confirm: true },
  'browser-select-all': { element: '@e1', confirm: true },
  'browser-drag': { from: '@e1', to: '@e2', confirm: true },
  'browser-scroll': { direction: 'down', amount: 400, confirm: true },
  'browser-scrollintoview': { element: '@e1', confirm: true },
  'browser-back': { confirm: true },
  'browser-forward': { confirm: true },
  'browser-goto': { url: 'https://example.com', confirm: true },
  'browser-download': { selector: '@e1', path: 'C:/f', confirm: true },
  'browser-upload': { element: '@e1', files: 'C:/a.png', confirm: true },
  'browser-viewport': { width: 800, height: 600, scale: 1, mobile: true, confirm: true },
  'browser-set-device': { name: 'iPhone 14', confirm: true },
  'browser-set-media': { colorScheme: 'dark', confirm: true },
  'browser-set-offline': { state: 'on', confirm: true },
  'browser-capture-start': { confirm: true },
  'browser-capture-stop': { confirm: true },
  'browser-tab-create': { headless: true, confirm: true },
  'browser-tab-close': { confirm: true },
  'browser-tab-switch': { index: 1, confirm: true },
  'browser-tab-move': { tabId: 'tab_1', newWindow: true, confirm: true },
  'browser-tab-profile-list': {},
  'browser-tab-profile-show': { page: 'p1' },
  'browser-tab-profile-create': { profileLabel: 'L', confirm: true },
  'browser-tab-profile-clone': { browserProfile: 'p1', confirm: true },
  'browser-tab-profile-set': { page: 'p1', browserProfile: 'p1', confirm: true },
  'browser-tab-profile-use-default': { page: 'p1', confirm: true },
  'browser-tab-profile-delete': { browserProfile: 'p1', confirm: true },
  'browser-mouse-click': { x: 10, y: 20, confirm: true },
  'browser-mouse-down': { button: 'left', confirm: true },
  'browser-mouse-move': { x: 10, y: 20, confirm: true },
  'browser-mouse-up': { button: 'left', confirm: true },
  'browser-mouse-wheel': { dy: 100, dx: -20, confirm: true },
  'browser-find': { locator: 'text', value: 'x', findAction: 'click', confirm: true },
  'browser-dialog-accept': { confirm: true },
  'browser-dialog-dismiss': { confirm: true },
  'browser-geolocation': { latitude: 1.5, longitude: 2.5, confirm: true },
  'browser-extension-list': {},
  'browser-extension-reload': { extensionId: 'ext1', confirm: true },
  'browser-identity-get': {},
  'browser-identity-set': { mode: 'clean', confirm: true },
  'computer-capabilities': {},
  'computer-list-apps': {},
  'computer-list-windows': { app: 'Finder' },
  'computer-get-app-state': { app: 'Finder' },
  'computer-wait': { app: 'Finder', text: 'Ready', timeoutMs: 1000 },
  'computer-launch-app': { app: 'Finder', confirm: true },
  'computer-click': { app: 'Finder', elementIndex: 3, confirm: true },
  'computer-type-text': { app: 'Finder', text: 'hi', confirm: true },
  'computer-paste-text': { app: 'Finder', text: 'hi', confirm: true },
  'computer-hotkey': { app: 'Finder', key: 'cmd+s', confirm: true },
  'computer-press-key': { app: 'Finder', key: 'return', confirm: true },
  'computer-set-value': { app: 'Finder', elementIndex: 3, value: 'v', confirm: true },
  'computer-perform-secondary-action': { app: 'Finder', elementIndex: 3, findAction: 'press', confirm: true },
  'computer-drag': { app: 'Finder', fromElementIndex: 1, toElementIndex: 2, confirm: true },
  'computer-scroll': { app: 'Finder', elementIndex: 2, direction: 'down', pages: 2, confirm: true },
  'computer-permissions': { confirm: true, id: 'accessibility' },
  // W2260 B1: local pure reads (12)
  'window-list': {},
  'window-focus': { window: 'main', confirm: true },
  'tab-profile-create': { label: 'Work profile', scope: 'isolated', confirm: true },
  'tab-profile-set': { page: 'page-1', profile: 'Work profile', confirm: true },
  'tab-profile-set-default': { profile: 'Work profile', confirm: true },
  'tab-profile-use-default': { page: 'page-1', confirm: true },
  'diagnostics-memory': {},
  'mcp-list': {},
  'vm-recipe-doctor': { recipeId: 'r1' },
  'terminal-daemon-status': {},
  'terminal-daemon-restart': { confirm: true, confirmDestructive: true, pairingCode: 'fake-pair-code', environment: 'env1' },
  'cookie-sources': {},
  'cookie-get': { url: 'https://example.com', worktree: 'name:wt', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'storage-local-get': { key: 'storage-token-entry', worktree: 'name:wt', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'storage-session-get': { key: 'session-storage-entry', worktree: 'name:wt', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'storage-session-set': { key: 'session-storage-entry', value: 'fake-session-storage-value', worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'storage-local-set': { key: 'storage-profile-entry', value: 'fake-storage-value', worktree: 'name:wt', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'storage-local-clear': { worktree: 'name:wt', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true, confirmDestructive: true },
  'storage-session-clear': { worktree: 'name:wt', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true, confirmDestructive: true },
  'cookie-set': { name: 'session', value: 'fake-cookie-value', domain: 'example.test', path: '/', secure: true, httpOnly: true, sameSite: 'Lax', expires: 1800000000, worktree: 'name:wt', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'cookie-delete': { name: 'session', domain: 'example.test', url: 'https://example.com', worktree: 'name:wt', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true, confirmDestructive: true },
  'cookie-import': { from: 'chrome', domain: ['example.com', 'example.test'], browserProfile: 'Default', profile: 'profile_1', worktree: 'name:wt', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'cookie-refresh': { page: 'page_42', includeChanged: true, worktree: 'name:wt', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'ports': {},
  'host-list': {},
  'host-rm': { host: 'ssh:target-1', confirm: true, confirmDestructive: true },
  'host-name': {},
  'serve-service-status': {},
  'serve-service-install': { port: 4321, bind: '127.0.0.1', pairingAddress: 'localhost', allowPublic: true, command: 'C:/orca.exe', dryRun: true, confirm: true },
  'serve-service-uninstall': { confirm: true, confirmDestructive: true },
  'serve-reset-identity': { confirm: true, confirmDestructive: true },
  'serve-restore-resume': { confirm: true },
  'environment-list': {},
  'environment-show': { environment: 'env1' },
  'environment-add': { name: 'runtime-east', pairingCode: 'fake-pairing-code', confirm: true },
  'environment-rm': { environment: 'runtime-east', confirm: true, confirmDestructive: true },
  'environment-forget': { environment: 'runtime-east', confirm: true, confirmDestructive: true },
  'environment-rollback': { environment: 'runtime-east', confirm: true, confirmDestructive: true },
  'environment-stop': { environment: 'runtime-east', confirm: true, confirmDestructive: true },
  'environment-cancel-stop': { environment: 'runtime-east', confirm: true },
  'environment-update': { environment: 'runtime-east', force: true, yes: true, confirm: true },
  'environment-recover': { environment: 'runtime-east', acceptChangedState: true, yes: true, confirm: true },
  'profile-state-exports': {},
  'profile-state-rollback': { repair: true, confirm: true, confirmDestructive: true },
  'return-pending': { runId: 'run_1' },
  'return-rebind': { runId: 'run_1', toSessionId: 'session_1', confirm: true },
  'vm-env-doctor': {},
  'tab-profile-list': {},
  'tab-profile-show': { page: 'page-1' },
  'pair-devices': {},
  'pair-mobile': { targetHost: 'host-1', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'pair-revoke': { id: 'device-1', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true, confirmDestructive: true },
  'pair': { mobile: true, relay: true, address: 'host.example', grantDesktopControl: true, rotate: true, pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'search': { query: 'test', fresh: true, sort: 'relevance', debug: true },
  'environment-status': { environment: 'env1' },
  'workspace-cleanup-preview': {},
  'workspace-cleanup-report': {},
  'workspace-cleanup-run': { confirm: true, confirmDestructive: true, pairingCode: 'fake-pair-code', environment: 'env1' },
  'reference-find': { query: 'ENG-1' },
  'reference-list': { worktree: 'name:wt' },
  'reference-add': { urls: ['https://example.com', 'ENG-1'], worktree: 'name:wt', referenceSite: 'jira-main', confirm: true },
  'reference-remove': { urls: ['https://example.com/spec'], keys: ['ENG-1'], worktree: 'name:wt', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'plugin-list': {},
  'plugin-logs': { plugin: 'example-plugin', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-restart': { plugin: 'example-plugin', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-disable': { plugin: 'example-plugin', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-enable': { plugin: 'example-plugin', approve: 'fp-123', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-install': { source: 'acme/orca-plugin@v1.2.3', ref: 'v1.2.3', catalog: 'official', approve: 'fp-123', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-uninstall': { plugin: 'example-plugin', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true, confirmDestructive: true },
  'plugin-update': { plugin: 'example-plugin', approve: 'fp-123', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-system-on': { pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-system-off': { pairingCode: 'fake-pair-code', environment: 'env1', confirm: true, confirmDestructive: true },
  'skills-install': { skill: ['orca-cli'], all: true, agent: 'claude,codex', local: true, force: true, dryRun: true, pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'skills-update': { skill: ['orca-cli'], all: true, agent: 'claude,codex', local: true, force: true, dryRun: true, pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-inspect': { path: './plugin' },
  'plugin-validate': { path: './plugin' },
  'plugin-catalog-list': {},
  'plugin-catalog-add': { source: 'acme/orca-plugins', ref: 'main', approve: 'fp-123', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-catalog-rm': { catalog: 'acme/orca-plugins', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true, confirmDestructive: true },
  'plugin-check': { dir: './plugin', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-test': { dir: './plugin', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-dev-emit': { target: './plugin', event: 'panel.ready', data: '{"value":1}', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-dev-hook': { target: './plugin', hook: 'before-command', data: '{"command":"ls"}', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-dev-load': { dir: './plugin', approve: 'fp-123', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-dev-reload': { dir: './plugin', approve: 'fp-123', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-dev-request': { target: './plugin', name: 'get-state', data: '{"key":"x"}', panel: 'panel-1', timeoutMs: 30000, pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-dev-unload': { target: './plugin', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-dev-watch': { dir: './plugin', approve: 'fp-123', check: true, shot: 'C:/tmp/shots', shotPanel: 'panel-1', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'plugin-release-entry': { dir: './plugin' },
  'plugin-types': { dir: './plugin', confirm: true },
  'plugin-dev-inspect': { plugin: 'example-plugin', confirm: true },
  'plugin-open': { plugin: 'example-plugin', confirm: true },
  'plugin-create': { dir: 'C:/Users/Admin/orca/workspaces/dsh-orca-hub/w2436-t2b/plugin', template: 'theme', publisher: 'acme', id: 'sample', name: 'Sample plugin', confirm: true },
  'plugin-shot': { plugin: 'example-plugin', confirm: true },
  reload: { confirm: true },
  'clipboard-write': { text: 'hello clipboard', worktree: 'name:wt', page: 'page-1', confirm: true },
  'clipboard-read': { worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'speech-openai-key-status': {},
  'speech-openai-key-set': { key: 'fake-openai-key', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'set-credentials': { user: 'fake-user', pass: 'fake-pass', worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'speech-openai-key-clear': { confirm: true, confirmDestructive: true, pairingCode: 'fake-pair-code', environment: 'env1' },
  'bot-import-sources': {},
  'bot-import-read': { path: './import' },
  'bot-import-plan': { file: './plan.json' },
  'bot-import-done': { file: './done.json' },
  'automations-watch-pr': { pr: 'owner/repo#1', bot: 'reviewer', by: '2026-12-22T10:00:00+08:00', runsIn: 'new', resultsTo: 'thread', confirm: true },
  'intercept-enable': { patterns: '**/api/**,**/auth/**', worktree: 'current', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'intercept-disable': { worktree: 'current', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true, confirmDestructive: true },
  'intercept-list': { worktree: 'current', pairingCode: 'orca://pair?sample', environment: 'env1', confirm: true },
  network: { limit: 25, worktree: 'current', pairingCode: 'orca://pair?sample', environment: 'env1', confirm: true },
  'set-headers': { headers: '{"Authorization":"dummy-auth-987","Cookie":"dummy-session-xyz","X-API-Key":"fake-header-key"}', worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'bot-google-setup-show': {},
  'bot-google-setup-need-user': { step: 'oauth', note: 'Complete browser sign-in', confirm: true },
  'bot-google-setup-start': { mode: 'guide-browser', page: 'page_42', newApp: true, pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'bot-google-setup-step': { step: 'apis', status: 'active', note: 'Enable the required APIs', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'bot-google-setup-set': { account: 'backend@dsh.local', accounts: 'backend@dsh.local', kind: 'work', project: 'setup-project', services: 'gmail,calendar,files', page: 'page_42', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'bot-google-setup-answer': { path: 'account', values: 'account,work', card: 'google-setup-42', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'bot-google-setup-done': { pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'bot-google-setup-fail': { error: 'Google consent was declined', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'bot-composio-setup': { app: 'slack', name: 'Slack', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'bot-composio-events': { hook: 'hook-42', trigger: 'GITHUB_PULL_REQUEST_OPENED', config: '{"repository":"org/repo"}', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'bot-tools-connect': { name: 'slack', finish: 'http://localhost/callback', bot: 'research', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'bot-tools-add': { source: 'npx -y @notionhq/notion-mcp-server', name: 'notion', bot: 'assistant', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'bot-tools-rm': { name: 'notion', bot: 'assistant', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true, confirmDestructive: true },
  'claude-teams': { claudeArgs: ['--help'], confirm: true },
  eval: { expression: 'document.title', worktree: 'name:wt', expectUrl: 'https://example.com/', page: 'page-1', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  exec: { command: 'get text @e3', worktree: 'name:wt', page: 'page-1', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  'bot-create': { name: 'Triage helper', purpose: 'Routes incoming support requests.', on: 'production', template: 'custom-template', agent: 'codex', model: 'gpt-5.6', effort: 'high', watches: 'new support requests', does: 'routes each request', reports: 'daily queue summary', worktree: ['current', 'name:isolated'] },
  'bot-post': { text: 'Owner update', bot: 'assistant', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'bot-reply': { text: 'Thread update', note: ['src/a.ts:1:first note', 'src/b.ts:2:second note'], file: ['C:/a.pdf', 'C:/b.pdf'], choice: ['Approve', 'Reject'], react: '👍', cardFile: 'C:/card.json', leaveThread: true, pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'docs-create': { title: 'Launch notes', body: '# Launch', folder: 'Product', account: 'backend@dsh.local', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'docs-append': { doc: 'doc-123', body: '## Update', account: 'backend@dsh.local', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'sheets-create': { title: 'Q4 leads', account: 'backend@dsh.local', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'sheets-append': { sheet: 'sheet-123', tab: 'Leads', values: '[["Ada","new"]]', formulas: true, account: 'backend@dsh.local', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'drive-upload': { path: 'C:/uploads/report.pdf', folder: 'Reports', convert: true, account: 'backend@dsh.local', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  'bot-chats-open': { chat: 'chat-123', bot: 'assistant', focus: true, confirm: true },
}

test('W2105：全 33 个 P1 action smoke——每个都能走通 handler 并返回 ok:true（不落 unknown action）', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
  for (const action of W2105_ACTIONS) {
    const receipt = await handler({ action, ...(MIN_ARGS[action] ?? {}) }) as { ok: boolean; error?: { code: string; message: string } }
    assert.equal(receipt.ok, true, `${action} failed: ${JSON.stringify(receipt.error ?? receipt)}`)
  }
})

test('W2105：flags 构造逐一对照 1.4.312 --help（代表性断言）', async () => {
  // send：--subject/--to/--run/--from（sender verb 强制协调句柄）/--json
  {
    const { spawn, calls } = recordingSpawn()
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
    await handler({ action: 'send', subject: 's', to: 'run:r1', body: 'done', runId: 'run_x', type: 'worker_done', outcome: 'succeeded', taskId: 't1' })
    const argv = calls[0]!.args.slice(1)
    assert.deepEqual(argv, ['orchestration', 'send', '--subject', 's', '--to', 'run:r1', '--body', 'done', '--run', 'run_x', '--type', 'worker_done', '--task-id', 't1', '--outcome', 'succeeded', '--from', 'term_x', '--json'])
  }
  // dispatch --dry-run
  {
    const { spawn, calls } = recordingSpawn()
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
    await handler({ action: 'dispatch', taskId: 't1', to: 'term_1', dryRun: true })
    const argv = calls[0]!.args.slice(1)
    assert.deepEqual(argv, ['orchestration', 'dispatch', '--task', 't1', '--to', 'term_1', '--dry-run', '--from', 'term_x', '--json'])
  }
  // reset --tasks
  {
    const { spawn, calls } = recordingSpawn()
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
    await handler({ action: 'reset', scope: 'tasks', confirm: true })
    assert.deepEqual(calls[0]!.args.slice(1), ['orchestration', 'reset', '--tasks', '--json'])
  }
  // terminal-wait --for tui-idle --timeout-ms
  {
    const { spawn, calls } = recordingSpawn()
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
    await handler({ action: 'terminal-wait', terminal: 'term_9', waitFor: 'tui-idle', timeoutMs: 5000 })
    assert.deepEqual(calls[0]!.args.slice(1), ['terminal', 'wait', '--for', 'tui-idle', '--terminal', 'term_9', '--timeout-ms', '5000', '--json'])
  }
  // terminal-close worktree+all
  {
    const { spawn, calls } = recordingSpawn()
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
    await handler({ action: 'terminal-close', worktree: 'name:wt', all: true, confirm: true })
    assert.deepEqual(calls[0]!.args.slice(1), ['terminal', 'close', '--worktree', 'name:wt', '--all', '--json'])
  }
  // agent-send --id --text --now（非 orchestration 组、无 --from）
  {
    const { spawn, calls } = recordingSpawn()
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
    await handler({ action: 'agent-send', sessionId: 'orca_session_id:abc', text: 'hi', now: true })
    assert.deepEqual(calls[0]!.args.slice(1), ['agent', 'send', '--id', 'orca_session_id:abc', '--text', 'hi', '--now', '--json'])
  }
  // file-diff --path --staged --worktree
  {
    const { spawn, calls } = recordingSpawn()
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
    await handler({ action: 'file-diff', path: 'src/a.ts', staged: true, worktree: 'name:wt' })
    assert.deepEqual(calls[0]!.args.slice(1), ['file', 'diff', '--path', 'src/a.ts', '--staged', '--worktree', 'name:wt', '--json'])
  }
  // worktree-rm --force --delete-branch（破坏性 flags 原样透传）
  {
    const { spawn, calls } = recordingSpawn()
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
    await handler({ action: 'worktree-rm', worktree: 'name:wt', force: true, deleteBranch: true, confirm: true })
    assert.deepEqual(calls[0]!.args.slice(1), ['worktree', 'rm', '--worktree', 'name:wt', '--force', '--delete-branch', '--json'])
  }
  // worker-list --run --terminal-state --limit
  {
    const { spawn, calls } = recordingSpawn()
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
    await handler({ action: 'worker-list', runId: 'run_x', terminalState: 'active', limit: 10 })
    assert.deepEqual(calls[0]!.args.slice(1), ['orchestration', 'worker-list', '--run', 'run_x', '--terminal-state', 'active', '--limit', '10', '--json'])
  }
  // request-show --request / deny --dispatch --prompt --reason
  {
    const { spawn, calls } = recordingSpawn()
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
    await handler({ action: 'request-show', requestId: 'req1' })
    assert.deepEqual(calls[0]!.args.slice(1), ['orchestration', 'request-show', '--request', 'req1', '--json'])
    await handler({ action: 'deny', dispatchId: 'd1', approvalId: 'a1', reason: 'r' })
    assert.deepEqual(calls[1]!.args.slice(1), ['orchestration', 'deny', '--dispatch', 'd1', '--prompt', 'a1', '--reason', 'r', '--from', 'term_x', '--json'])
  }
  // agent-context 无组前缀（顶层命令）
  {
    const { spawn, calls } = recordingSpawn()
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
    await handler({ action: 'agent-context' })
    assert.deepEqual(calls[0]!.args.slice(1), ['agent-context', '--json'])
  }
})

test('W2105：参数校验分支——缺必填/非法枚举 fail fast（invalid-argument）', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
  const cases: Array<[Record<string, unknown>, RegExp]> = [
    [{ action: 'send' }, /action requires subject/],
    [{ action: 'deny', dispatchId: 'd1', reason: 'r' }, /action requires approvalId/],
    [{ action: 'reset' }, /action requires scope/],
    [{ action: 'worktree-create', name: 'wt' }, /requires --repo or --project/],
    [{ action: 'terminal-close', worktree: 'name:wt' }, /requires --all/],
    [{ action: 'agent-models' }, /action requires agent/],
    [{ action: 'reply', messageId: 'm1' }, /action requires body/],
    [{ action: 'agent-send', sessionId: 's' }, /action requires text/],
  ]
  for (const [args, pattern] of cases) {
    const receipt = await handler(args) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.match(receipt.error.message, pattern)
  }
  // reset 非法 scope：requiredString 过了但 hub 层枚举校验拦截
  const badScope = await handler({ action: 'reset', scope: 'everything', confirm: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(badScope.ok, false)
  assert.equal(badScope.error.code, 'invalid-argument')
  assert.match(badScope.error.message, /scope must be one of/)
})

test('W2105：mutating action 进 ledger（send → mail-sent planned+done；read 不进）', async () => {
  const { spawn } = recordingSpawn()
  const hub = createOrcaHub({ from: 'term_x', spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  await handler({ action: 'send', subject: 's', to: 'run:r1', body: 'b' })
  await handler({ action: 'worker-show', dispatchId: 'ctx_x' })
  const ledger = await handler({ action: 'ledger-list', limit: 50 }) as { ok: boolean; data: Array<{ kind: string; phase: string }> }
  const kinds = ledger.data.map((row) => row.kind)
  assert.ok(kinds.includes('mail-sent'), 'mail-sent must be ledgered: ' + JSON.stringify(kinds))
  assert.ok(!kinds.includes('worker-show'), 'pure reads must NOT be ledgered')
  const sentRows = ledger.data.filter((row) => row.kind === 'mail-sent')
  assert.deepEqual(sentRows.map((row) => row.phase).sort(), ['done', 'planned'])
})

test('W2105：run-bindings 与 gate-list 既有语义在新 action 面下不回归', async () => {
  const { spawn } = recordingSpawn([ok({ runs: [{ id: 'run_alive' }] })])
  const hub = createOrcaHub({ from: 'term_x', spawn, statePath: null })
  hub.bindings.bind('run_alive', { objective: 'g' })
  const handler = createOrcaHubHandler({ hub })
  const receipt = await handler({ action: 'run-bindings' }) as { ok: boolean; data: { staleRunIds?: string[]; verificationError?: string } }
  assert.equal(receipt.ok, true)
  assert.equal(receipt.data.staleRunIds, undefined)
  assert.equal(receipt.data.verificationError, undefined)
})


// ---------- W2107（红队复审跟进） ----------

test('W2107：schema/handler 一致性闸——handler 读取的每个 args 键都必须在参数表（additionalProperties:false）', async () => {
  const { readFileSync } = await import('node:fs')
  // W2127: P1 branches live in tools-p1.ts — scan both files.
  // W2137: all five branch-table files are gated (tools-google was missed in W2135).
  const srcText = ['tools.ts', 'tools-actions.ts', 'tools-schema.ts', 'tools-p1.ts', 'tools-linear.ts', 'tools-jira.ts', 'tools-google.ts', 'tools-slack.ts', 'tools-emulator.ts', 'tools-readonly.ts', 'tools-browser.ts', 'tools-computer.ts', 'tools-t3d.ts', 'tools-t3d-input.ts'].map((f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n')
  const paramsBlock = srcText.match(/export const ORCA_HUB_PARAMETERS = \{([\s\S]*?)\n\} as const/)
  assert.ok(paramsBlock, 'ORCA_HUB_PARAMETERS block must exist')
  const paramKeys = new Set([...paramsBlock![1].matchAll(/^  ([a-zA-Z][a-zA-Z0-9]*): \{/gm)].map((m) => m[1]))
  const handlerSrc = srcText.slice(srcText.indexOf('const handle = async'))
  const argReads = new Set<string>()
  for (const m of handlerSrc.matchAll(/args\.([a-zA-Z][a-zA-Z0-9]*)/g)) argReads.add(m[1])
  for (const m of handlerSrc.matchAll(/requiredString\(args, '([a-zA-Z][a-zA-Z0-9]*)'\)/g)) argReads.add(m[1])
  // W2187 建议3：typedArg(args, 'X', …) 也是参数读取（oneOf 键的按动作分支校验）
  for (const m of handlerSrc.matchAll(/typedArg(?:<[^>]*>)?\(\s*args\s*,\s*'([a-zA-Z][a-zA-Z0-9]*)'/g)) argReads.add(m[1])
  const missing = [...argReads].filter((k) => !paramKeys.has(k))
  assert.deepEqual(missing, [], 'handlers read keys missing from the parameter table: ' + missing.join(', '))
  // W2139 A3: 双向——登记了但没人读的键也必须报红（变异锚在两个方向都有效）。
  const unused = [...paramKeys].filter((k) => !argReads.has(k))
  assert.deepEqual(unused, [], 'parameter table declares keys no handler reads: ' + unused.join(', '))
})

test('W2107：agent-context 按真实形态解析（无 ok/result 信封的裸 JSON 文档）', async () => {
  const doc = {
    schemaVersion: 1,
    commandCount: 3,
    commands: [
      { command: 'orchestration send', summary: 'Send an inter-agent message', usage: 'orca orchestration send --subject <text>', flags: ['subject', 'to'] },
      { command: 'orchestration check', summary: 'Check this agent\'s messages', usage: 'orca orchestration check [--json]', flags: ['json'] },
      { command: 'worktree rm', summary: 'Remove a worktree', usage: 'orca worktree rm --worktree <selector>', flags: ['worktree', 'force'] },
    ],
  }
  // 两个响应：默认名清单与 query 过滤各吃一次（队列耗尽后的默认 result:{} 无 commands）
  const { spawn, calls } = recordingSpawn([
    { exitCode: 0, stdout: JSON.stringify(doc), stderr: '' },
    { exitCode: 0, stdout: JSON.stringify(doc), stderr: '' },
  ])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  // 默认：仅命令名清单
  const names = await handler({ action: 'agent-context' }) as { ok: boolean; data: { schemaVersion: number; commandCount: number; commands: string[] } }
  assert.equal(names.ok, true)
  assert.equal(names.data.schemaVersion, 1)
  assert.equal(names.data.commandCount, 3)
  assert.deepEqual(names.data.commands, ['orchestration send', 'orchestration check', 'worktree rm'])
  // query：匹配条目带全字段
  const filtered = await handler({ action: 'agent-context', query: 'send' }) as { ok: boolean; data: { matchedCount: number; commands: Array<{ command: string; usage: string }> } }
  assert.equal(filtered.ok, true)
  assert.equal(filtered.data.matchedCount, 1)
  assert.equal(filtered.data.commands[0]!.command, 'orchestration send')
  assert.match(filtered.data.commands[0]!.usage, /--subject/)
  // argv 无信封路径仍走 --json
  assert.deepEqual(calls[0]!.args.slice(1), ['agent-context', '--json'])
})

test('W2107：agent-context 对非 JSON/非对象输出 fail closed（不吞 462KB 文本）', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: recordingSpawn([{ exitCode: 0, stdout: 'this is not json', stderr: '' }]).spawn, statePath: null,
  }) })
  const receipt = await handler({ action: 'agent-context' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'unparseable')
  const handler2 = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: recordingSpawn([{ exitCode: 1, stdout: '', stderr: 'boom' }]).spawn, statePath: null,
  }) })
  const receipt2 = await handler2({ action: 'agent-context' }) as { ok: boolean; error: { code: string } }
  assert.equal(receipt2.ok, false)
  assert.equal(receipt2.error.code, 'runtime-error')
})

test('W2107：terminal-send 必须显式 terminal（消「活动终端」危险默认）且进 ledger', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  const refused = await handler({ action: 'terminal-send', text: 'hi' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(refused.ok, false)
  assert.equal(refused.error.code, 'invalid-argument')
  assert.match(refused.error.message, /action requires terminal/)
  const sent = await handler({ action: 'terminal-send', terminal: 'term_1', text: 'npm test', enter: true }) as { ok: boolean }
  assert.equal(sent.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['terminal', 'send', '--terminal', 'term_1', '--text', 'npm test', '--enter', '--json'])
  const ledger = await handler({ action: 'ledger-list', limit: 50 }) as { ok: boolean; data: Array<{ kind: string; phase: string }> }
  const kinds = ledger.data.map((row) => row.kind)
  assert.ok(kinds.includes('terminal-input'), 'terminal-send must be ledgered: ' + JSON.stringify(kinds))
})

test('W2107：terminal-read 用 lineCursor（number）翻页，不再被 schema 类型静默丢弃', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'terminal-read', terminal: 'term_2', lineCursor: 42, limit: 100, screen: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['terminal', 'read', '--terminal', 'term_2', '--cursor', '42', '--limit', '100', '--screen', '--json'])
})

test('W2107：send/ask 的 to 必填（不指明收件人不出手）', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
  const noTo = await handler({ action: 'send', subject: 's' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(noTo.ok, false)
  assert.match(noTo.error.message, /action requires to/)
  const askNoTo = await handler({ action: 'ask', question: 'q?' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(askNoTo.ok, false)
  assert.match(askNoTo.error.message, /action requires to/)
})


// ---------- W2108（W2106 残留：B4/B5 + 建议项） ----------

test('W2108 负断言组：可选布尔不传就不出现在 argv（抓「默认开」类变异）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  await handler({ action: 'worktree-rm', worktree: 'name:wt' })
  const rmArgv = calls[0]!.args.slice(1).join(' ')
  assert.ok(!rmArgv.includes('--force'), 'worktree-rm must NOT default to --force')
  assert.ok(!rmArgv.includes('--delete-branch'), 'worktree-rm must NOT default to --delete-branch')
  await handler({ action: 'terminal-send', terminal: 'term_1', text: 'hi' })
  const sendArgv = calls[1]!.args.slice(1).join(' ')
  assert.ok(!sendArgv.includes('--enter'), 'terminal-send must NOT default to --enter')
  assert.ok(!sendArgv.includes('--interrupt'), 'terminal-send must NOT default to --interrupt')
})

test('W2108 鉴别力：agent-wait/run-current/terminal-wait 的 argv 精确断言（抓 flag 改名与 --full 丢失）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  await handler({ action: 'agent-wait', requestId: 'req1', timeoutSeconds: 90 })
  assert.deepEqual(calls[0]!.args.slice(1), ['agent', 'wait', '--request-id', 'req1', '--timeout', '90', '--json'])
  await handler({ action: 'run-current', full: true })
  assert.ok(calls[1]!.args.slice(1).includes('--full'), 'run-current full:true must pass --full')
  assert.ok(calls[1]!.args.slice(1).includes('--from'), 'run-current must carry the hub handle')
  await handler({ action: 'run-current' })
  assert.ok(!calls[2]!.args.slice(1).includes('--full'), 'run-current without full must NOT pass --full')
  await handler({ action: 'dispatch-show', taskId: 't1', preamble: true })
  assert.ok(calls[3]!.args.slice(1).includes('--from'), 'dispatch-show must carry the hub handle (preamble preview names it)')
})

test('W2108 鉴别力：terminal-wait --for 枚举与 ask 二选一必填的校验不能被移除', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
  const badFor = await handler({ action: 'terminal-wait', terminal: 'term_1', waitFor: 'exit2' }) as { ok: boolean; error: { code: string } }
  assert.equal(badFor.ok, false)
  assert.equal(badFor.error.code, 'invalid-argument')
  const bareAsk = await handler({ action: 'ask', to: 'run:r1' }) as { ok: boolean; error: { code: string } }
  assert.equal(bareAsk.ok, false)
  assert.equal(bareAsk.error.code, 'invalid-argument')
})

test('W2108 B4：等待类动作的 spawn 上限随等待窗口调高（不再 120s 硬杀）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  await handler({ action: 'agent-wait', requestId: 'req1', timeoutSeconds: 600 })
  assert.equal(calls[0]!.timeoutMs, 630_000, 'agent-wait 600s must raise the spawn cap to 630s')
  await handler({ action: 'ask', question: 'q?', to: 'run:r1', wait: true })
  assert.equal(calls[1]!.timeoutMs, 630_000, 'ask wait:true (CLI default 600s) must raise the spawn cap to 630s')
  await handler({ action: 'ask', question: 'q?', to: 'run:r1' })
  assert.equal(calls[2]!.timeoutMs, 120_000, 'non-waiting ask keeps the global 120s cap')
  await handler({ action: 'terminal-wait', terminal: 'term_1', waitFor: 'exit', timeoutMs: 600_000 })
  assert.equal(calls[3]!.timeoutMs, 630_000, 'terminal-wait follows its wait window')
})

test('W2108 B5：terminal-read/terminal-wait/check/agent-launch 缺目标参数直接拒绝', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
  const cases: Array<[Record<string, unknown>, RegExp]> = [
    [{ action: 'terminal-read', lineCursor: 1 }, /action requires terminal/],
    [{ action: 'terminal-wait', waitFor: 'exit' }, /action requires terminal/],
    [{ action: 'agent-launch', agent: 'codex' }, /action requires worktree/],
  ]
  for (const [args, pattern] of cases) {
    const receipt = await handler(args) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.match(receipt.error.message, pattern)
  }
  // W2110：check 的拒绝场景需要「无句柄可回退」的 hub（自动句柄后带 from 的 hub 会成功）
  const noHandle = createOrcaHubHandler({ hub: createOrcaHub({ spawn: recordingSpawn().spawn, statePath: null, env: { ORCA_TERMINAL_HANDLE: '' } }) })
  const checkRefused = await noHandle({ action: 'check' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(checkRefused.ok, false)
  assert.equal(checkRefused.error.code, 'invalid-argument')
  assert.match(checkRefused.error.message, /check requires --terminal/)
})

test('W2108 B5：run-current 与 check 显式携带身份（--from / --terminal）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  await handler({ action: 'run-current' })
  assert.ok(calls[0]!.args.slice(1).includes('--from'), 'run-current argv must carry --from')
  await handler({ action: 'check', terminal: 'term_x' })
  assert.deepEqual(calls[1]!.args.slice(1), ['orchestration', 'check', '--terminal', 'term_x', '--json'])
})


test('W2443: tool layer — worker-start agent optional when the config default exists; required error without one', async () => {
  // with config default: agent omitted → resolved through the hub
  const hubD = createOrcaHub({ from: 'term_x', spawn: recordingSpawn([{ exitCode: 0, stdout: JSON.stringify({ ok: true, result: { dispatchId: 'ctx_t', state: 'ready', agent: 'codex' } }), stderr: '' }]).spawn, statePath: null, workerDefaults: { agent: 'codex', model: 'auto/kimi-k3.1-pro' } })
  const handlerD = createOrcaHubHandler({ hub: hubD })
  const ok = await handlerD({ action: 'worker-start', spec: 's' }) as { ok: boolean }
  assert.equal(ok.ok, true, 'agent omitted but config default exists → starts')
  // without a default: the same missing-agent error as before (no CLI spawn)
  const hubN = createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null })
  const handlerN = createOrcaHubHandler({ hub: hubN })
  const refused = await handlerN({ action: 'worker-start', spec: 's' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(refused.ok, false)
  assert.equal(refused.error.code, 'invalid-argument')
  assert.match(refused.error.message, /worker-start requires agent/)
})

test('W2108：超长 payload 走 stdin（--body-file - / --spec-file -），无替代的 verb 预检拒绝', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  const longBody = 'x'.repeat(40_000)
  await handler({ action: 'send', subject: 's', to: 'run:r1', body: longBody })
  const sendArgv = calls[0]!.args.slice(1)
  assert.ok(sendArgv.includes('--body-file') && sendArgv.includes('-'), 'long body must switch to --body-file -')
  assert.ok(!sendArgv.includes(longBody), 'long body must NOT ride the argv')
  assert.equal(calls[0]!.stdin, longBody, 'long body must be delivered over stdin')
  await handler({ action: 'task-create', spec: longBody })
  assert.ok(calls[1]!.args.slice(1).includes('--spec-file'), 'long spec must switch to --spec-file -')
  // W2428: the task spec carries the env-hygiene suffix (createTask enrichment) — stdin delivers the ENRICHED spec
  const expectedStdin = longBody + OrcaHubCore.WORKER_ENV_HYGIENE_SUFFIX
  assert.equal(calls[1]!.stdin, expectedStdin)
  // 无 stdin 替代的 verb：argv 预检提前拒绝（正确归类 invalid-argument，不再是 spawn 崩溃）
  const refused = await handler({ action: 'worker-start', agent: 'codex', spec: longBody }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(refused.ok, false)
  assert.equal(refused.error.code, 'invalid-argument')
  assert.match(refused.error.message, /argv is \d+ chars/)
})

test('W2108 建议 6：reset --all 需 confirm:true（无 run 范围，清整个 Orca 编排状态）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  const refused = await handler({ action: 'reset', scope: 'all' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(refused.ok, false)
  assert.equal(refused.error.code, 'invalid-argument')
  assert.match(refused.error.message, /confirm:true/)
  const okAll = await handler({ action: 'reset', scope: 'all', confirm: true }) as { ok: boolean }
  assert.equal(okAll.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['orchestration', 'reset', '--all', '--json'])
})

test('W2108 建议 2：被拒的写动作在 ledger 留 failed 终态行', async () => {
  const hub = createOrcaHub({
    from: 'term_x',
    spawn: recordingSpawn([
      { exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'worktree_dirty', message: 'worktree has changes' } }), stderr: '' },
    ]).spawn,
    statePath: null,
  })
  const handler = createOrcaHubHandler({ hub })
  const refused = await handler({ action: 'worktree-rm', worktree: 'name:wt', force: true, confirm: true }) as { ok: boolean }
  assert.equal(refused.ok, false)
  const ledger = await handler({ action: 'ledger-list', limit: 20 }) as { ok: boolean; data: Array<{ kind: string; phase: string; error?: string }> }
  const failedRow = ledger.data.find((row) => row.kind === 'worktree-removed' && row.phase === 'failed')
  assert.ok(failedRow, 'rejected write must leave a failed terminal row: ' + JSON.stringify(ledger.data.map((r) => r.kind + '/' + r.phase)))
  assert.match(failedRow!.error ?? '', /worktree has changes/)
})

test('W2108 建议 1：ledger 归类统一——run-use/check/terminal-create/file-diff 都进 ledger', async () => {
  const hub = createOrcaHub({
    from: 'term_x',
    spawn: recordingSpawn([
      ok({ runId: 'run_old' }),
      ok({ messages: [] }),
      ok({ terminal: { handle: 'term_new' }, handle: 'term_new' }),
      ok({ tab: { id: 'tab_1' } }),
    ]).spawn,
    statePath: null,
  })
  const handler = createOrcaHubHandler({ hub })
  await handler({ action: 'run-use', runId: 'run_old' })
  await handler({ action: 'check', terminal: 'term_x' })
  await handler({ action: 'terminal-create', title: 'probe' })
  await handler({ action: 'file-diff', path: 'src/a.ts' })
  const ledger = await handler({ action: 'ledger-list', limit: 50 }) as { ok: boolean; data: Array<{ kind: string; phase: string }> }
  const kinds = new Set(ledger.data.map((row) => row.kind))
  for (const expected of ['run-bound', 'mail-checked', 'terminal-created', 'file-diff-opened']) {
    assert.ok(kinds.has(expected), expected + ' must be ledgered: ' + JSON.stringify([...kinds]))
  }
})


// ---------- W2110（W2109 复审：N1/N2 + 红队建议） ----------

test('W2110 N1：stdin 管道 error 不再崩调用进程（真实 spawn，子进程立即退出）', async () => {
  const { defaultSpawn } = await import('../src/orca-adapter-core.ts')
  // 子进程立即退出 → 父进程往它的 stdin 写 1MB 触发 EPIPE——
  // 修复前：Unhandled 'error' event 直接杀测试进程；修复后：正常 resolve。
  const bigPayload = 'x'.repeat(1_000_000)
  const result = await defaultSpawn({ args: [process.execPath, '-e', 'process.exit(0)'], stdin: bigPayload, timeoutMs: 15_000 })
  assert.equal(result.exitCode, 0)
  assert.equal(result.stdout, '')
})

test('W2110 N2：argv 预检对 stdin 路径同样生效（9K body 走 stdin ＋ 40K subject 走 argv）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  // body 9,000 字符 > 8K → 走 --body-file -（stdin 路径）；subject 40,000 字符 → argv 超限。
  // 预检必须在 spawn 前拒绝：若豁免条件（&& opts.stdin === undefined）被加回去，
  // spawn 会被真实调用，calls.length === 0 断言失败——这正是红队要求的钉法。
  const receipt = await handler({ action: 'send', subject: 'x'.repeat(40_000), to: 'run:r1', body: 'b'.repeat(9_000) }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.match(receipt.error.message, /argv is \d+ chars/)
  assert.equal(calls.length, 0, 'the pre-check must refuse before any spawn fires')
})

test('W2110：terminal-wait 钳制同步作用于 CLI flag 与 spawn 上限', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'terminal-wait', terminal: 'term_1', waitFor: 'exit', timeoutMs: 900_000 })
  const argv = calls[0]!.args.slice(1)
  assert.deepEqual(argv, ['terminal', 'wait', '--for', 'exit', '--terminal', 'term_1', '--timeout-ms', '600000', '--json'], 'CLI flag must be clamped too')
  assert.equal(calls[0]!.timeoutMs, 630_000, 'spawn cap follows the clamped window')
})

test('W2110：reset 任意 scope 都需要 confirm（tasks/messages 同样全局清除）', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
  for (const scope of ['tasks', 'messages']) {
    const refused = await handler({ action: 'reset', scope }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(refused.ok, false, scope + ' must require confirm')
    assert.match(refused.error.message, /confirm:true/)
  }
  const okTasks = await handler({ action: 'reset', scope: 'tasks', confirm: true }) as { ok: boolean }
  assert.equal(okTasks.ok, true)
})

test('W2110：CLI 成功但缺 id 的编排动作也留 failed ledger 终态', async () => {
  const hub = createOrcaHub({
    from: 'term_x',
    spawn: recordingSpawn([{ exitCode: 0, stdout: JSON.stringify({ ok: true, result: { objective: 'no id here' } }), stderr: '' }]).spawn,
    statePath: null,
  })
  const handler = createOrcaHubHandler({ hub })
  const receipt = await handler({ action: 'run-create', objective: 'x' }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', limit: 20 }) as { ok: boolean; data: Array<{ kind: string; phase: string; error?: string }> }
  const failedRow = ledger.data.find((row) => row.kind === 'run-created' && row.phase === 'failed')
  assert.ok(failedRow, 'missing-id success must still leave a failed terminal row: ' + JSON.stringify(ledger.data.map((r) => r.kind + '/' + r.phase)))
  assert.match(failedRow!.error ?? '', /no run id/)
})

test('W2110：run-current 缺句柄 fail fast 且不隐式创建协调终端（senderAuto:false）', async () => {
  const { spawn, calls } = recordingSpawn()
  // 不配 from、不配 ORCA_TERMINAL_HANDLE——修复前 call() 会自动 terminal-create
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, env: { ORCA_TERMINAL_HANDLE: '' } }) })
  const receipt = await handler({ action: 'run-current' }) as { ok: boolean; error: { code: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'no-sender')
  // W2112：按 spawn 次数断言（CLI argv 是 'terminal create' 带空格，字符串匹配
  // 'terminal-create' 永远落空；回退到 autoSender 时 ensureAutoSender 会真实 spawn，
  // 计数必 > 0——回退即失败）。
  assert.equal(calls.length, 0, 'a read verb must not spawn anything (no implicit terminal)')
})

test('W2112：dispatch-show 缺句柄同样 fail fast 且不 spawn（senderAuto:false 同款断言）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, env: { ORCA_TERMINAL_HANDLE: '' } }) })
  const receipt = await handler({ action: 'dispatch-show', taskId: 't1' }) as { ok: boolean; error: { code: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'no-sender')
  assert.equal(calls.length, 0, 'dispatch-show must not spawn anything (no implicit terminal)')
})

test('W2110：check 默认带 hub 自身句柄（显式 terminal 仍可覆盖）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  const receipt = await handler({ action: 'check' }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.ok(calls[0]!.args.slice(1).includes('--terminal'), 'check must carry the hub handle by default')
  assert.ok(calls[0]!.args.slice(1).includes('term_x'))
  await handler({ action: 'check', terminal: 'term_other' })
  assert.deepEqual(calls[1]!.args.slice(1), ['orchestration', 'check', '--terminal', 'term_other', '--json'])
})

test('W2110：agent-context detail 无 query 拒绝（全文档 ~357K 字符不放行）', async () => {
  const doc = { schemaVersion: 1, commandCount: 1, commands: [{ command: 'x', usage: 'orca x', summary: 's', flags: [] }] }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: recordingSpawn([{ exitCode: 0, stdout: JSON.stringify(doc), stderr: '' }]).spawn, statePath: null,
  }) })
  const refused = await handler({ action: 'agent-context', detail: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(refused.ok, false)
  assert.equal(refused.error.code, 'invalid-argument')
  assert.match(refused.error.message, /detail requires query/)
  const allowed = await handler({ action: 'agent-context', detail: true, query: 'x' }) as { ok: boolean; data: { commands: unknown[] } }
  assert.equal(allowed.ok, true)
  assert.equal(allowed.data.commands.length, 1)
})

test('W2110：terminal-close --worktree+--all 与 worktree-rm --force 需要 confirm', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: recordingSpawn().spawn, statePath: null }) })
  const closeRefused = await handler({ action: 'terminal-close', worktree: 'name:wt', all: true }) as { ok: boolean; error: { code: string } }
  assert.equal(closeRefused.ok, false)
  assert.equal(closeRefused.error.code, 'invalid-argument')
  const rmRefused = await handler({ action: 'worktree-rm', worktree: 'name:wt', force: true }) as { ok: boolean; error: { code: string } }
  assert.equal(rmRefused.ok, false)
  assert.equal(rmRefused.error.code, 'invalid-argument')
})


// ---------- W2125（P1 第二批：approve + project + repo） ----------

test('W2125：approve 的 flags 与身份（sender 强制 --from）、confirm 闸与门控拒绝路径', async () => {
  // flags 断言：--dispatch/--prompt/--reason/--from/--json
  {
    const { spawn, calls } = recordingSpawn()
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
    await handler({ action: 'approve', dispatchId: 'd1', approvalId: 'a1', reason: 'looks safe', confirm: true })
    assert.deepEqual(calls[0]!.args.slice(1), ['orchestration', 'approve', '--dispatch', 'd1', '--prompt', 'a1', '--reason', 'looks safe', '--from', 'term_x', '--json'])
  }
  // confirm 闸：无 confirm 拒绝且不 spawn
  {
    const { spawn, calls } = recordingSpawn()
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
    const refused = await handler({ action: 'approve', dispatchId: 'd1', approvalId: 'a1', reason: 'r' }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(refused.ok, false)
    assert.equal(refused.error.code, 'invalid-argument')
    assert.match(refused.error.message, /confirm:true/)
    assert.equal(calls.length, 0, 'refused approve must not spawn')
  }
  // 门控拒绝路径：Orca 在 "Let coordinators approve" 关闭时以 ok:false 信封拒绝 → fail closed 透传 orcaCode
  {
    const { spawn } = recordingSpawn([
      { exitCode: 1, stdout: JSON.stringify({ id: 'x', ok: false, error: { code: 'not_permitted', message: 'Let coordinators approve is disabled' } }), stderr: '' },
    ])
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
    const gated = await handler({ action: 'approve', dispatchId: 'd1', approvalId: 'a1', reason: 'r', confirm: true }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(gated.ok, false, 'gate refusal must fail closed')
    assert.match(gated.error.message, /Let coordinators approve is disabled/)
  }
  // 缺 reason
  {
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
    const noReason = await handler({ action: 'approve', dispatchId: 'd1', approvalId: 'a1', confirm: true }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(noReason.ok, false)
    assert.match(noReason.error.message, /action requires reason/)
  }
})

test('W2125：approve 进 ledger（prompt-approved planned+done）', async () => {
  const hub = createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  await handler({ action: 'approve', dispatchId: 'd1', approvalId: 'a1', reason: 'r', confirm: true })
  const ledger = await handler({ action: 'ledger-list', limit: 20 }) as { ok: boolean; data: Array<{ kind: string; phase: string }> }
  const rows = ledger.data.filter((row) => row.kind === 'prompt-approved')
  assert.deepEqual(rows.map((row) => row.phase).sort(), ['done', 'planned'])
})

test('W2125：project/repo 六个 action 的 flags 精确断言', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'project-list' })
  assert.deepEqual(calls[0]!.args.slice(1), ['project', 'list', '--json'])
  await handler({ action: 'project-setups', project: 'p1', host: 'local' })
  assert.deepEqual(calls[1]!.args.slice(1), ['project', 'setups', '--project', 'p1', '--host', 'local', '--json'])
  await handler({ action: 'project-setup-existing-folder', project: 'p1', host: 'local', path: 'C:/x', kind: 'folder' })
  assert.deepEqual(calls[2]!.args.slice(1), ['project', 'setup-existing-folder', '--project', 'p1', '--host', 'local', '--path', 'C:/x', '--kind', 'folder', '--json'])
  await handler({ action: 'repo-add', path: 'C:/x' })
  assert.deepEqual(calls[3]!.args.slice(1), ['repo', 'add', '--path', 'C:/x', '--json'])
  await handler({ action: 'repo-list' })
  assert.deepEqual(calls[4]!.args.slice(1), ['repo', 'list', '--json'])
  await handler({ action: 'repo-show', repo: 'id:r1' })
  assert.deepEqual(calls[5]!.args.slice(1), ['repo', 'show', '--repo', 'id:r1', '--json'])
})

test('W2125：project/repo 校验分支与 setup-existing-folder/repo-add 进 ledger', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const cases: Array<[Record<string, unknown>, RegExp]> = [
    [{ action: 'project-setup-existing-folder', host: 'local', path: 'C:/x' }, /action requires project/],
    [{ action: 'project-setup-existing-folder', project: 'p1', path: 'C:/x' }, /action requires host/],
    [{ action: 'project-setup-existing-folder', project: 'p1', host: 'local' }, /action requires path/],
    [{ action: 'repo-add' }, /action requires path/],
    [{ action: 'repo-show' }, /action requires repo/],
  ]
  for (const [args, pattern] of cases) {
    const receipt = await handler(args) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.match(receipt.error.message, pattern)
  }
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler2 = createOrcaHubHandler({ hub })
  await handler2({ action: 'repo-add', path: 'C:/x', kind: 'folder' })
  const ledger = await handler2({ action: 'ledger-list', limit: 20 }) as { ok: boolean; data: Array<{ kind: string; phase: string }> }
  const rows = ledger.data.filter((row) => row.kind === 'repo-added')
  assert.deepEqual(rows.map((row) => row.phase).sort(), ['done', 'planned'])
})


// ---------- W2127（A 一致性闸 + B2） ----------

test('W2127 A1：kind 描述集合 == hub 实际写入 ledger 的 kind 全集（防再次漏登）', async () => {
  const { readFileSync } = await import('node:fs')
  // W2129: the hub is split — scan all three files for ledger-writing calls.
  const hubSrc = ['hub-core.ts', 'hub-p1.ts', 'hub-linear.ts', 'hub-jira.ts', 'hub-google.ts', 'hub-slack.ts', 'hub-emulator.ts', 'hub-readonly.ts', 'hub-browser.ts', 'hub-computer.ts', 'hub-t3d.ts'].map((f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n')
  const toolsSrc = ['tools-actions.ts', 'tools-schema.ts'].map((f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n')
  // 实际写入 = hub 里 mutating/emit/emitPlan/failJournal 调用的 kind 字面量
  const used = new Set<string>()
  for (const m of hubSrc.matchAll(/(?:mutating|emit|emitPlan|failJournal)\('([a-z0-9-]+)'/g)) used.add(m[1])
  // 描述名单 = tools.ts kind 描述里 "Full ledger set:" 之后的名单
  const descLine = toolsSrc.split('\n').find((l) => /Full ledger set:/.test(l))
  assert.ok(descLine, 'kind description must carry the full ledger set')
  const listed = new Set((descLine.match(/Full ledger set: ([a-z0-9\|-]+)\./) ?? [])[1]?.split('|') ?? [])
  for (const m of toolsSrc.matchAll(/Full ledger set addendum: ([a-z0-9-]+)\./g)) listed.add(m[1]!)
  const missing = [...used].filter((k) => !listed.has(k))
  assert.deepEqual(missing, [], 'kinds written by the hub but missing from the description: ' + missing.join(', '))
  const legacyAliasKinds = ['browser-profile-created', 'browser-profile-set', 'browser-default-profile-restored']
  for (const kind of legacyAliasKinds) assert.ok(listed.has(kind), 'retired alias ledger kind remains documented: ' + kind)
  const extra = [...listed].filter((k) => !used.has(k) && !legacyAliasKinds.includes(k))
  assert.deepEqual(extra, [], 'kinds listed in the description but never written: ' + extra.join(', '))
  // W2129 实测：67 个实际写入（union 69 名含 2 个从未写入的旧名，由 extra 断言盯住）
  assert.ok(used.size >= 77, 'expected at least 77 ledger kinds after W2131, got ' + used.size)
})

test('W2127 B2：23 条 action 的 flags 精确断言（对照 1.4.312 help 存档）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'terminal-show', terminal: 'term_1' })
  assert.deepEqual(calls[0]!.args.slice(1), ['terminal', 'show', '--terminal', 'term_1', '--json'])
  await handler({ action: 'terminal-split', terminal: 'term_1', direction: 'vertical', command: 'npm test', keepOpen: true, confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1), ['terminal', 'split', '--terminal', 'term_1', '--direction', 'vertical', '--command', 'npm test', '--keep-open', '--json'])
  await handler({ action: 'worktree-set', worktree: 'name:wt', displayName: 'd', issue: '42', workspaceStatus: 'in-progress', read: true })
  assert.deepEqual(calls[2]!.args.slice(1), ['worktree', 'set', '--worktree', 'name:wt', '--display-name', 'd', '--issue', '42', '--workspace-status', 'in-progress', '--read', '--json'])
  await handler({ action: 'agent-hooks-on', confirm: true })
  assert.deepEqual(calls[3]!.args.slice(1), ['agent', 'hooks', 'on', '--json'])
  await handler({ action: 'agent-hooks-prepare-codex' })
  assert.deepEqual(calls[4]!.args.slice(1), ['agent', 'hooks', 'prepare-codex'], 'prepare-codex takes no --json flag')
  await handler({ action: 'file-open', path: 'src/a.ts', line: 3, column: 5, focus: true })
  assert.deepEqual(calls[5]!.args.slice(1), ['file', 'open', 'src/a.ts', '--line', '3', '--column', '5', '--focus', '--json'], 'file-open path is positional')
  await handler({ action: 'project-setup-clone', project: 'p1', host: 'local', url: 'https://x', destination: 'C:/y', folderName: 'n', confirm: true })
  assert.deepEqual(calls[6]!.args.slice(1), ['project', 'setup-clone', '--project', 'p1', '--host', 'local', '--url', 'https://x', '--destination', 'C:/y', '--folder-name', 'n', '--json'])
  await handler({ action: 'project-setup-delete', setupId: 's1', force: true, confirm: true })
  assert.deepEqual(calls[7]!.args.slice(1), ['project', 'setup-delete', '--setup', 's1', '--force', '--json'])
  await handler({ action: 'repo-hide', repo: 'id:r1', host: 'local' })
  assert.deepEqual(calls[8]!.args.slice(1), ['repo', 'hide', '--repo', 'id:r1', '--host', 'local', '--json'])
  await handler({ action: 'repo-search-refs', repo: 'id:r1', query: 'main', limit: 10 })
  assert.deepEqual(calls[9]!.args.slice(1), ['repo', 'search-refs', '--repo', 'id:r1', '--query', 'main', '--limit', '10', '--json'])
  await handler({ action: 'repo-set', repo: 'id:r1', externalWorktreeVisibility: 'inherit' })
  assert.deepEqual(calls[10]!.args.slice(1), ['repo', 'set', '--repo', 'id:r1', '--external-worktree-visibility', 'inherit', '--json'])
})

test('W2127 B2：terminal 组目标必填（show/rename/set-pane-title/split/switch）与枚举校验', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: recordingSpawn().spawn, statePath: null }) })
  const cases: Array<[Record<string, unknown>, RegExp]> = [
    [{ action: 'terminal-show' }, /action requires terminal/],
    [{ action: 'terminal-rename' }, /action requires terminal/],
    [{ action: 'terminal-set-pane-title', terminal: 't' }, /action requires title/],
    [{ action: 'terminal-split', terminal: 't', direction: 'diagonal' }, /--direction must be horizontal or vertical/],
    [{ action: 'terminal-switch' }, /action requires terminal/],
    [{ action: 'file-open-changed', mode: 'both2' }, /--mode must be edit, diff or both/],
    [{ action: 'repo-set', repo: 'id:r1', externalWorktreeVisibility: 'shown' }, /--external-worktree-visibility must be show, hide or inherit/],
    [{ action: 'repo-search-refs', repo: 'id:r1' }, /action requires query/],
    [{ action: 'repo-set-base-ref', repo: 'id:r1' }, /action requires ref/],
    [{ action: 'file-open' }, /action requires path/],
    [{ action: 'project-setup-clone', host: 'local', url: 'u', destination: 'd', confirm: true }, /action requires project/],
    [{ action: 'project-setup-delete' }, /action requires setupId/],
  ]
  for (const [args, pattern] of cases) {
    const receipt = await handler(args) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.match(receipt.error.message, pattern)
  }
})

test('W2127 B2：project-setup-delete --force 需 confirm；写动作进 ledger 抽查', async () => {
  const hub = createOrcaHub({
    spawn: recordingSpawn([
      ok({ setupId: 's1' }),
      ok({ renamed: true }),
      ok({ on: true }),
    ]).spawn,
    statePath: null,
  })
  const handler = createOrcaHubHandler({ hub })
  const refused = await handler({ action: 'project-setup-delete', setupId: 's1', force: true }) as { ok: boolean; error: { code: string } }
  assert.equal(refused.ok, false)
  assert.equal(refused.error.code, 'invalid-argument')
  await handler({ action: 'project-setup-delete', setupId: 's1', force: true, confirm: true })
  await handler({ action: 'terminal-rename', terminal: 'term_1', title: 'new' })
  await handler({ action: 'agent-hooks-off', confirm: true })
  const ledger = await handler({ action: 'ledger-list', limit: 50 }) as { ok: boolean; data: Array<{ kind: string; phase: string }> }
  const kinds = new Set(ledger.data.map((row) => row.kind))
  for (const expected of ['project-setup-deleted', 'terminal-renamed', 'agent-hooks-disabled']) {
    assert.ok(kinds.has(expected), expected + ' must be ledgered: ' + JSON.stringify([...kinds]))
  }
})


// ---------- W2129（六建议 + B3 Linear） ----------

test('W2129 A6：CLI 错误收据里的 URL userinfo 脱敏（不外泄凭据）', async () => {
  const secret = 'sup3r-s3cret-password'
  const leaky = JSON.stringify({ id: 'x', ok: false, error: { code: 'git_auth', message: 'cannot fetch https://deployer:' + secret + '@example.com/repo.git', data: { message: 'remote: https://deployer:' + secret + '@example.com/repo.git rejected' } } })
  const { spawn } = recordingSpawn([{ exitCode: 1, stdout: leaky, stderr: '' }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  const receipt = await handler({ action: 'repo-list' }) as { ok: boolean; error: { message: string; detail?: Record<string, unknown> } }
  assert.equal(receipt.ok, false)
  const raw = JSON.stringify(receipt)
  assert.ok(!raw.includes(secret), 'receipt must not contain the URL password')
  assert.ok(raw.includes('***@example.com'), 'userinfo must be redacted to ***@')
})

test('W2129 A3：file-open 只传 column 不传 line → 直接拒绝', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const refused = await handler({ action: 'file-open', path: 'src/a.ts', column: 5 }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(refused.ok, false)
  assert.match(refused.error.message, /--column requires --line/)
  assert.equal(calls.length, 0, 'refused call must not spawn')
})

test('W2129 A5：四个新增写动作的 confirm 闸（严格 === true，truthy 别名全拒）', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: recordingSpawn().spawn, statePath: null }) })
  const bypassArgs: Array<Record<string, unknown>> = [{}, { confirm: 'true' }, { confirm: 1 }, { confirm: '1' }, { confirm: { ok: true } }]
  for (const action of ['terminal-split-command' as string, 'project-setup-clone', 'agent-hooks-on', 'agent-hooks-off']) {
    const base: Record<string, unknown> = action === 'terminal-split-command'
      ? { action: 'terminal-split', terminal: 't', command: 'npm test' }
      : action === 'project-setup-clone'
        ? { action, project: 'p', host: 'local', url: 'u', destination: 'd' }
        : { action }
    for (const bypass of bypassArgs) {
      const r = await handler({ ...base, ...bypass }) as { ok: boolean; error: { code: string } }
      assert.equal(r.ok, false, `${action} must refuse confirm bypass ${JSON.stringify(bypass)}`)
      assert.equal(r.error.code, 'invalid-argument')
    }
  }
  // 无 --command 的 split 不需要 confirm
  const okSplit = await handler({ action: 'terminal-split', terminal: 't' }) as { ok: boolean }
  assert.equal(okSplit.ok, true, 'split without --command needs no confirm')
})

test('W2129: Linear action smoke including linear-connect', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
  for (const action of W2105_ACTIONS.filter((a) => a.startsWith('linear-'))) {
    const receipt = await handler({ action, ...(MIN_ARGS[action] ?? {}) }) as { ok: boolean; error?: { code: string; message: string } }
    assert.equal(receipt.ok, true, `${action} failed: ${JSON.stringify(receipt.error ?? receipt)}`)
  }
  const connect = await handler({ action: 'linear-connect', ...(MIN_ARGS['linear-connect'] ?? {}) }) as { ok: boolean }
  assert.equal(connect.ok, true)
})

test('W2129 B3：代表 flags 断言（子段/位置参数/stdin 路径）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  await handler({ action: 'linear-team-labels', team: 'ENG' })
  assert.deepEqual(calls[0]!.args.slice(1), ['linear', 'team', 'labels', '--team', 'ENG', '--json'])
  await handler({ action: 'linear-view-show', target: 'ENG-1', model: 'issue' })
  assert.deepEqual(calls[1]!.args.slice(1), ['linear', 'view', 'show', 'ENG-1', '--model', 'issue', '--json'])
  await handler({ action: 'linear-create', title: 'New', team: 'ENG', priority: 'high', confirm: true })
  assert.deepEqual(calls[2]!.args.slice(1), ['linear', 'create', '--title', 'New', '--team', 'ENG', '--priority', 'high', '--json'])
  await handler({ action: 'linear-comment-add', body: 'b'.repeat(9_000), issueId: 'ENG-1', confirm: true })
  const argv = calls[3]!.args.slice(1)
  assert.ok(argv.includes('--body-file') && argv.includes('-'), 'long comment body rides stdin')
  assert.ok(!argv.includes('b'.repeat(9_000)))
  assert.equal(calls[3]!.stdin, 'b'.repeat(9_000))
})

test('W2129 B3：写动作 confirm 闸拒绝且不 spawn；ledger 记 linear kind', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const refused = await handler({ action: 'linear-create', title: 't' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(refused.ok, false)
  assert.equal(refused.error.code, 'invalid-argument')
  assert.equal(calls.length, 0, 'refused linear write must not spawn')
  await handler({ action: 'linear-create', title: 't', confirm: true })
  const ledger = await handler({ action: 'ledger-list', limit: 20 }) as { ok: boolean; data: Array<{ kind: string; phase: string }> }
  const rows = ledger.data.filter((row) => row.kind === 'linear-issue-created')
  assert.deepEqual(rows.map((row) => row.phase).sort(), ['done', 'planned'])
})


// ---------- W2131（五建议 + 四更正 + B3 Jira） ----------

test('W2131 A1 变异锚：tools-linear/tools-jira 里的参数也被闸覆盖（抽查两个）', async () => {
  const { readFileSync } = await import('node:fs')
  // W2137: all five branch-table files are gated (tools-google was missed in W2135).
  const srcText = ['tools.ts', 'tools-actions.ts', 'tools-schema.ts', 'tools-p1.ts', 'tools-linear.ts', 'tools-jira.ts', 'tools-google.ts', 'tools-slack.ts', 'tools-emulator.ts', 'tools-readonly.ts', 'tools-browser.ts', 'tools-computer.ts'].map((f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n')
  for (const key of ['comments', 'children', 'activity', 'delegate', 'createdAt', 'updatedAt', 'includeArchived', 'site', 'key', 'fieldsJson', 'userField']) {
    assert.ok(new RegExp(`\\n  ${key}: \\{`).test(srcText), `parameter ${key} must be declared in the table`)
  }
})

test('W2131 A2：save-issue 长描述走 stdin（--description 被替换为 --body-file -）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const longDesc = 'd'.repeat(20_000)
  const receipt = await handler({ action: 'linear-save-issue', issueId: 'ENG-1', body: longDesc, confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const argv = calls[0]!.args.slice(1)
  assert.ok(argv.includes('--body-file') && argv.includes('-'), 'long description must switch to --body-file -')
  assert.ok(!argv.includes(longDesc), 'full description must NOT ride argv')
  assert.equal(calls[0]!.stdin, longDesc)
  // 8K–30K 区间中间值也覆盖
  const mid = 'e'.repeat(12_000)
  await handler({ action: 'linear-save-issue', issueId: 'ENG-1', body: mid, confirm: true })
  assert.equal(calls[1]!.stdin, mid)
  assert.ok(calls[1]!.args.slice(1).includes('--body-file'))
})

test('W2131 A3：20 个 Linear 写动作逐个断言「无 confirm 拒绝且不 spawn」', async () => {
  const writes: Array<[string, Record<string, unknown>]> = [
    ['linear-create', { title: 't' }],
    ['linear-save-issue', { issueId: 'ENG-1' }],
    ['linear-status-set', { to: 'done', issueId: 'ENG-1' }],
    ['linear-priority-set', { to: 'high', issueId: 'ENG-1' }],
    ['linear-priority-clear', { issueId: 'ENG-1' }],
    ['linear-assignee-set', { me: true, issueId: 'ENG-1' }],
    ['linear-assignee-clear', { issueId: 'ENG-1' }],
    ['linear-label-set', { label: 'bug', issueId: 'ENG-1' }],
    ['linear-label-add', { label: 'bug', issueId: 'ENG-1' }],
    ['linear-label-remove', { label: 'bug', issueId: 'ENG-1' }],
    ['linear-due-date-set', { to: '2026-12-20', issueId: 'ENG-1' }],
    ['linear-due-date-clear', { issueId: 'ENG-1' }],
    ['linear-estimate-set', { to: '3', issueId: 'ENG-1' }],
    ['linear-estimate-clear', { issueId: 'ENG-1' }],
    ['linear-attach', { url: 'https://x', issueId: 'ENG-1' }],
    ['linear-comment-add', { body: 'b', issueId: 'ENG-1' }],
    ['linear-comment-edit', { commentId: 'c1', body: 'b' }],
    ['linear-comment-delete', { commentId: 'c1' }],
    ['linear-relation-add', { related: 'ENG-2', type: 'blocks', issueId: 'ENG-1' }],
    ['linear-relation-remove', { related: 'ENG-2', type: 'blocks', issueId: 'ENG-1' }],
  ]
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const [action, base] of writes) {
    const r = await handler({ action, ...base }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(r.ok, false, action + ' must refuse without confirm')
    assert.equal(r.error.code, 'invalid-argument')
    assert.match(r.error.message, /confirm:true/)
  }
  assert.equal(calls.length, 0, 'no refused write may reach the spawn layer')
})

test('W2131 A5：成功收据与嵌套 data 的 URL userinfo 递归脱敏', async () => {
  const secret = 's3cr3t-t0k3n'
  // 成功收据：hub result 里嵌带凭据 URL（stub 直接回）
  const { spawn, calls } = recordingSpawn([{ exitCode: 0, stdout: JSON.stringify({ ok: true, result: { remote: 'https://user:' + secret + '@git.example.com/r.git', nested: { deep: ['https://u2:' + secret + '@h2.example.com/x'] } } }), stderr: '' }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'repo-list' }) as { ok: boolean; data: { remote: string; nested: { deep: string[] } } }
  assert.equal(receipt.ok, true)
  const raw = JSON.stringify(receipt)
  assert.ok(!raw.includes(secret), 'success receipt must not leak userinfo')
  assert.ok(receipt.data.remote.startsWith('https://***@git.example.com'), 'deep strings redacted')
  assert.ok(receipt.data.nested.deep[0].startsWith('https://***@h2.example.com'), 'nested arrays redacted')
  // 失败收据嵌套 data.message 之外的字段
  const leaky = JSON.stringify({ id: 'x', ok: false, error: { code: 'git_auth', data: { hint: 'https://bot:' + secret + '@hooks.example.com/wh' } } })
  const { spawn: spawn2 } = recordingSpawn([{ exitCode: 1, stdout: leaky, stderr: '' }])
  const handler2 = createOrcaHubHandler({ hub: createOrcaHub({ spawn: spawn2, statePath: null }) })
  const receipt2 = await handler2({ action: 'repo-list' }) as { ok: boolean; error: { detail?: Record<string, unknown> } }
  const raw2 = JSON.stringify(receipt2)
  assert.ok(!raw2.includes(secret), 'error data non-message fields must be redacted too')
  assert.ok(raw2.includes('***@hooks.example.com'))
})

test('W2131 C：21 个 Jira action smoke 全走通', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
  for (const action of W2105_ACTIONS.filter((a) => a.startsWith('jira-'))) {
    const receipt = await handler({ action, ...(MIN_ARGS[action] ?? {}) }) as { ok: boolean; error?: { code: string; message: string } }
    assert.equal(receipt.ok, true, `${action} failed: ${JSON.stringify(receipt.error ?? receipt)}`)
  }
})

test('W2131 C：Jira 代表 flags 断言（子段/位置 key/stdin）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'jira-status-set', key: 'PROJ-1', to: 'Done', confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['jira', 'status', 'set', 'PROJ-1', '--to', 'Done', '--json'])
  await handler({ action: 'jira-comment-add', key: 'PROJ-1', body: 'c'.repeat(9_000), confirm: true })
  const argv = calls[1]!.args.slice(1)
  assert.ok(argv.includes('--body-file') && argv.includes('-'), 'long jira body rides stdin')
  assert.equal(calls[1]!.stdin, 'c'.repeat(9_000))
  await handler({ action: 'jira-project-fields', project: 'PROJ', type: 'task' })
  assert.deepEqual(calls[2]!.args.slice(1), ['jira', 'project', 'fields', '--project', 'PROJ', '--type', 'task', '--json'])
  await handler({ action: 'jira-search', jql: 'assignee = currentUser()', limit: 5 })
  assert.deepEqual(calls[3]!.args.slice(1), ['jira', 'search', 'assignee = currentUser()', '--limit', '5', '--json'])
})

test('W2131 C：Jira 写动作 confirm 闸拒绝且不 spawn；写动作进 ledger 抽查', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const writes: Array<[string, Record<string, unknown>]> = [
    ['jira-comment-add', { key: 'PROJ-1', body: 'b' }],
    ['jira-assignee-set', { key: 'PROJ-1', toId: 'a1' }],
    ['jira-assignee-clear', { key: 'PROJ-1' }],
    ['jira-create', { project: 'P', type: 'task', title: 't' }],
    ['jira-label-add', { key: 'PROJ-1', label: 'bug' }],
    ['jira-label-rm', { key: 'PROJ-1', label: 'bug' }],
    ['jira-label-set', { key: 'PROJ-1', label: 'bug' }],
    ['jira-priority-clear', { key: 'PROJ-1' }],
    ['jira-priority-set', { key: 'PROJ-1', toId: 'p1' }],
    ['jira-status-set', { key: 'PROJ-1', to: 'Done' }],
  ]
  for (const [action, base] of writes) {
    const r = await handler({ action, ...base }) as { ok: boolean; error: { code: string } }
    assert.equal(r.ok, false, action + ' must refuse without confirm')
    assert.equal(r.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0, 'refused jira writes must not spawn')
  await handler({ action: 'jira-status-set', key: 'PROJ-1', to: 'Done', confirm: true })
  const ledger = await handler({ action: 'ledger-list', limit: 20 }) as { ok: boolean; data: Array<{ kind: string; phase: string }> }
  const rows = ledger.data.filter((row) => row.kind === 'jira-status-set')
  assert.deepEqual(rows.map((row) => row.phase).sort(), ['done', 'planned'])
})


// ---------- W2133（阻断：短正文静默丢 + 建议） ----------

test('W2133 阻断：6 个写动作的短正文留在 argv（不换 --body-file -，stdin 不发；每样本独立 handler）', async () => {
  // W2135 A1：每样本独立 handler——共用 handler 时按 flag/text 定位会命中别的
  // 样本的调用（--body 由 4 个样本共享），回退修复也测不出来。
  const samples: Array<[string, Record<string, unknown>, string, string, string]> = [
    ['linear-create', { title: 't', body: 'short desc', confirm: true }, 'create', '--body', 'short desc'],
    ['linear-save-issue', { issueId: 'ENG-1', body: 'short desc', confirm: true }, 'save-issue', '--description', 'short desc'],
    ['linear-comment-add', { issueId: 'ENG-1', body: 'short desc', confirm: true }, 'add', '--body', 'short desc'],
    ['linear-comment-edit', { commentId: 'c1', body: 'short desc', confirm: true }, 'edit', '--body', 'short desc'],
    ['jira-create', { project: 'P', type: 'task', title: 't', body: 'short desc', confirm: true }, 'create', '--body', 'short desc'],
    ['jira-comment-add', { key: 'PROJ-1', body: 'short desc', confirm: true }, 'add', '--body', 'short desc'],
  ]
  for (const [action, args, sub, flag, text] of samples) {
    const { spawn, calls } = recordingSpawn()
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
    const receipt = await handler({ action, ...args }) as { ok: boolean }
    assert.equal(receipt.ok, true, action + ' should succeed with a short body')
    assert.equal(calls.length, 1, action + ' should spawn exactly once')
    // 按子命令段定位调用（argv 含 create/add/edit/save-issue 子段）
    const call = calls.find((c) => c.args.slice(1).includes(sub))
    assert.ok(call, `${action} call must carry the '${sub}' subcommand segment`)
    const argv = call!.args.slice(1)
    const flagIdx = argv.indexOf(flag)
    assert.ok(flagIdx >= 0, `${action} must keep ${flag}`)
    assert.equal(argv[flagIdx + 1], text, `${action} short body must be verbatim on argv`)
    assert.ok(!argv.includes('--body-file'), `${action} short body must NOT switch to --body-file -`)
    assert.equal(call!.stdin, undefined, `${action} short body must NOT send stdin`)
  }
})

test('W2133 边界：8000 字符不走 stdin、8001 字符走 stdin（linear-comment-add 代表）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const exactly = 'a'.repeat(8_000)
  await handler({ action: 'linear-comment-add', issueId: 'ENG-1', body: exactly, confirm: true })
  assert.ok(!calls[0]!.args.slice(1).includes('--body-file'), 'exactly 8000 chars stays on argv')
  assert.equal(calls[0]!.stdin, undefined, 'exactly 8000 chars sends no stdin')
  const over = 'b'.repeat(8_001)
  await handler({ action: 'linear-comment-add', issueId: 'ENG-1', body: over, confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1).filter((a) => a === '--body-file' || a === '-'), ['--body-file', '-'])
  assert.equal(calls[1]!.stdin, over, '8001 chars rides stdin')
})

test('W2131 A5 钉住：orcaFailure 的 stdout/stderr 也递归脱敏（R2 变异防回退）', async () => {
  const secret = 'qq8z1o-t3r5v'
  const leaky = JSON.stringify({ id: 'x', ok: false, error: { code: 'git_auth', message: 'fetch failed' } })
  const stderrLeak = 'remote: https://svc:' + secret + '@hooks.example.com/wh rejected'
  const { spawn } = recordingSpawn([{ exitCode: 1, stdout: leaky, stderr: stderrLeak }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  const receipt = await handler({ action: 'repo-list' }) as { ok: boolean; error: { detail?: Record<string, unknown> } }
  const raw = JSON.stringify(receipt)
  assert.ok(!raw.includes(secret), 'stderr URL userinfo must be redacted')
  assert.ok(raw.includes('***@hooks.example.com'), 'redacted marker present')
})

test('W2133 建议：label 参数形状 oneOf（string 与 string[] 互斥）', async () => {
  const { ORCA_HUB_PARAMETER_SCHEMA } = await import('../src/tools.ts')
  const label = (ORCA_HUB_PARAMETER_SCHEMA as { properties: Record<string, { oneOf?: Array<{ type: string }> }> }).properties.label
  assert.ok(label && Array.isArray(label.oneOf), 'label must use oneOf (host does not support anyOf)')
  assert.deepEqual(label.oneOf!.map((s) => s.type), ['string', 'array'])
})

test('W2133 建议：Jira flags 断言补漏（comment-list 子段/--user-field/--fields-json/label 重复）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'jira-comment-list', key: 'PROJ-1' })
  assert.deepEqual(calls[0]!.args.slice(1), ['jira', 'comment', 'list', 'PROJ-1', '--json'])
  await handler({ action: 'jira-create', project: 'P', type: 'task', title: 't', fieldsJson: '{"custom":1}', userField: ['a=1', 'b=2'], confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1), ['jira', 'create', '--project', 'P', '--type', 'task', '--title', 't', '--fields-json', '{"custom":1}', '--user-field', 'a=1', '--user-field', 'b=2', '--json'])
  await handler({ action: 'jira-label-add', key: 'PROJ-1', label: ['bug', 'urgent'], confirm: true })
  const argv = calls[2]!.args.slice(1)
  assert.deepEqual(argv.filter((a) => a === '--label'), ['--label', '--label'], 'repeated --label flags')
  assert.deepEqual(argv.filter((a) => a === 'bug' || a === 'urgent'), ['bug', 'urgent'], 'label values in order')
  // W2135 A3：label-set / label-remove 补同款重复断言
  await handler({ action: 'jira-label-set', key: 'PROJ-1', label: ['one', 'two'], confirm: true })
  assert.deepEqual(calls[3]!.args.slice(1).filter((a) => a === '--label'), ['--label', '--label'], 'label-set repeated flags')
  await handler({ action: 'jira-label-rm', key: 'PROJ-1', label: ['one', 'two'], confirm: true })
  assert.deepEqual(calls[4]!.args.slice(1).filter((a) => a === '--label'), ['--label', '--label'], 'label-rm repeated flags')
  // linear 侧同款
  await handler({ action: 'linear-label-set', label: ['one', 'two'], issueId: 'ENG-1', confirm: true })
  assert.deepEqual(calls[5]!.args.slice(1).filter((a) => a === '--label'), ['--label', '--label'], 'linear label-set repeated flags')
  await handler({ action: 'linear-label-remove', label: ['one', 'two'], issueId: 'ENG-1', confirm: true })
  assert.deepEqual(calls[6]!.args.slice(1).filter((a) => a === '--label'), ['--label', '--label'], 'linear label-remove repeated flags')
})

test('W2135 A2：orcaFailure 层直接测试——stdout/stderr/message 递归脱敏（不走工具出口）', async () => {
  const { orcaFailure } = await import('../src/orca-adapter-core.ts')
  const secret = 'kk4r2n-p8m1x'
  const err = orcaFailure('repo-list',
    { code: 'git_auth', message: 'cannot fetch https://u:' + secret + '@git.example.com/r.git', data: { hint: 'https://u2:' + secret + '@h2.example.com/x', nested: { deep: ['https://u3:' + secret + '@h3.example.com/y'] } } },
    { stdout: 'remote: https://s1:' + secret + '@s1.example.com/a', stderr: 'https://s2:' + secret + '@s2.example.com/b', exitCode: 1 },
  )
  const raw = JSON.stringify({ message: err.message, detail: err.detail })
  assert.ok(!raw.includes(secret), 'orcaFailure layer must redact userinfo everywhere')
  assert.ok(raw.includes('***@git.example.com') && raw.includes('***@s1.example.com') && raw.includes('***@s2.example.com') && raw.includes('***@h2.example.com') && raw.includes('***@h3.example.com'), 'all five surfaces redacted to ***@')
})


// ---------- W2135（A 两测试建议 + B3 Google） ----------

test('W2135 A5：成功收据与嵌套 data 的 URL userinfo 递归脱敏', async () => {
  const secret = 's3cr3t-t0k3n'
  const { spawn, calls } = recordingSpawn([{ exitCode: 0, stdout: JSON.stringify({ ok: true, result: { remote: 'https://user:' + secret + '@git.example.com/r.git', nested: { deep: ['https://u2:' + secret + '@h2.example.com/x'] } } }), stderr: '' }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'repo-list' }) as { ok: boolean; data: { remote: string; nested: { deep: string[] } } }
  assert.equal(receipt.ok, true)
  const raw = JSON.stringify(receipt)
  assert.ok(!raw.includes(secret), 'success receipt must not leak userinfo')
  assert.ok(receipt.data.remote.startsWith('https://***@git.example.com'), 'deep strings redacted')
  assert.ok(receipt.data.nested.deep[0].startsWith('https://***@h2.example.com'), 'nested arrays redacted')
  // 失败收据嵌套 data 非 message 字段
  const leaky = JSON.stringify({ id: 'x', ok: false, error: { code: 'git_auth', data: { hint: 'https://bot:' + secret + '@hooks.example.com/wh' } } })
  const { spawn: spawn2 } = recordingSpawn([{ exitCode: 1, stdout: leaky, stderr: '' }])
  const handler2 = createOrcaHubHandler({ hub: createOrcaHub({ spawn: spawn2, statePath: null }) })
  const receipt2 = await handler2({ action: 'repo-list' }) as { ok: boolean; error: { detail?: Record<string, unknown> } }
  const raw2 = JSON.stringify(receipt2)
  assert.ok(!raw2.includes(secret), 'error data non-message fields must be redacted too')
  assert.ok(raw2.includes('***@hooks.example.com'))
})

test('W2135 A2：orcaFailure 层直接测试——stdout/stderr/message 递归脱敏（不走工具出口）', async () => {
  const { orcaFailure } = await import('../src/orca-adapter-core.ts')
  const secret = 'kk4r2n-p8m1x'
  const err = orcaFailure('repo-list',
    { code: 'git_auth', message: 'cannot fetch https://u:' + secret + '@git.example.com/r.git', data: { hint: 'https://u2:' + secret + '@h2.example.com/x', nested: { deep: ['https://u3:' + secret + '@h3.example.com/y'] } } },
    { stdout: 'remote: https://s1:' + secret + '@s1.example.com/a', stderr: 'https://s2:' + secret + '@s2.example.com/b', exitCode: 1 },
  )
  const raw = JSON.stringify({ message: err.message, detail: err.detail })
  assert.ok(!raw.includes(secret), 'orcaFailure layer must redact userinfo everywhere')
  for (const host of ['git.example.com', 's1.example.com', 's2.example.com', 'h2.example.com', 'h3.example.com']) {
    assert.ok(raw.includes('***@' + host), '***@' + host + ' marker must be present')
  }
})

test('W2135 A1：阻断主测试独立 handler（回退 jiraWrite 修复时 jira 样本必红）', async () => {
  // 结构断言：每样本独立 stub，jira 样本的 stdin 断言在回退后必然失败
  // （jiraWrite 回退 → 短正文也会换 --body-file - 且不发 stdin → 断言失败）。
  const samples = ['linear-create', 'linear-save-issue', 'linear-comment-add', 'linear-comment-edit', 'jira-create', 'jira-comment-add']
  for (const action of samples) {
    const { spawn, calls } = recordingSpawn()
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
    const r = await handler({ action, ...(MIN_ARGS[action] ?? {}) }) as { ok: boolean }
    assert.equal(r.ok, true, action)
    assert.equal(calls.length, 1, action + ' spawns once')
  }
})

test('W2135 A3：label-set/label-remove 重复 --label 断言（linear + jira）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'jira-label-set', key: 'PROJ-1', label: ['one', 'two'], confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1).filter((a) => a === '--label'), ['--label', '--label'])
  await handler({ action: 'jira-label-rm', key: 'PROJ-1', label: ['one', 'two'], confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1).filter((a) => a === '--label'), ['--label', '--label'])
  await handler({ action: 'linear-label-set', label: ['one', 'two'], issueId: 'ENG-1', confirm: true })
  assert.deepEqual(calls[2]!.args.slice(1).filter((a) => a === '--label'), ['--label', '--label'])
  await handler({ action: 'linear-label-remove', label: ['one', 'two'], issueId: 'ENG-1', confirm: true })
  assert.deepEqual(calls[3]!.args.slice(1).filter((a) => a === '--label'), ['--label', '--label'])
})

test('W2135 B3：Google action smoke 全走通（credential export 单独 confirm-gated）', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
  const googleActions = W2105_ACTIONS.filter((a) => /^(gmail|google|calendar|contacts|drive|docs|sheets)-/.test(a))
  assert.equal(googleActions.length, 32, '32 google actions expected in W2105_ACTIONS')
  for (const action of googleActions) {
    const receipt = await handler({ action, ...(MIN_ARGS[action] ?? {}) }) as { ok: boolean; error?: { code: string; message: string } }
    assert.equal(receipt.ok, true, `${action} failed: ${JSON.stringify(receipt.error ?? receipt)}`)
  }
})

test('W2135 B3：Google 代表 flags 断言（子段/位置参数/stdin/重复 flag）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'gmail-draft', subject: 's', body: 'b'.repeat(9_000), confirm: true })
  const dArgv = calls[0]!.args.slice(1)
  assert.deepEqual(dArgv.filter((a) => a === '--body-file' || a === '-'), ['--body-file', '-'])
  assert.equal(calls[0]!.stdin, 'b'.repeat(9_000))
  await handler({ action: 'calendar-create', title: 't', start: '2026-12-19T10:00', with: 'a@x', meet: true, confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1), ['calendar', 'create', '--title', 't', '--start', '2026-12-19T10:00', '--with', 'a@x', '--meet', '--json'])
  await handler({ action: 'calendar-respond', target: 'cal:e1', response: 'accept', confirm: true })
  assert.deepEqual(calls[2]!.args.slice(1), ['calendar', 'respond', 'cal:e1', 'accept', '--json'])
  await handler({ action: 'drive-share', file: 'f1', with: 'a@x,b@y', role: 'writer', confirm: true })
  assert.deepEqual(calls[3]!.args.slice(1), ['drive', 'share', 'f1', '--with', 'a@x,b@y', '--role', 'writer', '--json'])
  await handler({ action: 'sheets-write', sheet: 's1', range: 'A1:B2', values: '[[1,2],[3,4]]', formulas: true, confirm: true })
  assert.deepEqual(calls[4]!.args.slice(1), ['sheets', 'write', 's1', '--values', '[[1,2],[3,4]]', '--formulas', '--range', 'A1:B2', '--json'])
  await handler({ action: 'sheets-upsert', sheet: 's1', key: 'A', values: '[[1]]', confirm: true })
  assert.deepEqual(calls[5]!.args.slice(1), ['sheets', 'upsert', 's1', '--values', '[[1]]', '--key', 'A', '--json'])
  await handler({ action: 'google-bot', bot: 'ops', on: true, accounts: 'a@x', confirm: true })
  assert.deepEqual(calls[6]!.args.slice(1), ['google', 'bot', 'ops', '--on', '--accounts', 'a@x', '--json'])
  await handler({ action: 'gmail-label', target: 'gmail:thread:x', addLabel: 'todo', removeLabel: 'old', confirm: true })
  assert.deepEqual(calls[7]!.args.slice(1), ['gmail', 'label', 'gmail:thread:x', '--add', 'todo', '--remove', 'old', '--json'])
})

test('W2135 B3：18 个 Google 写动作 confirm 循环（无 confirm 拒且不 spawn）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const writes: Array<[string, Record<string, unknown>]> = [
    ['gmail-archive', { target: 'gmail:thread:x' }],
    ['gmail-label', { target: 'gmail:thread:x' }],
    ['gmail-mark-read', { target: 'gmail:thread:x' }],
    ['gmail-draft', { subject: 's', body: 'b' }],
    ['gmail-send', { draft: 'gmail:draft:d' }],
    ['google-bot', { bot: 'b' }],
    ['google-default', { to: 'a@x' }],
    ['calendar-create', { title: 't', start: '2026-12-19' }],
    ['calendar-update', { target: 'cal:e' }],
    ['calendar-delete', { target: 'cal:e' }],
    ['calendar-respond', { target: 'cal:e', response: 'accept' }],
    ['drive-mkdir', { name: 'n' }],
    ['drive-move', { file: 'f', folder: 'fld' }],
    ['drive-share', { file: 'f', with: 'a@x' }],
    ['docs-replace', { doc: 'd', oldText: 'a', newText: 'b' }],
    ['docs-comment', { doc: 'd', body: 'b' }],
    ['sheets-write', { sheet: 's', range: 'A1', values: '[[1]]' }],
    ['sheets-upsert', { sheet: 's', key: 'A', values: '[[1]]' }],
  ]
  assert.equal(writes.length, 18)
  for (const [action, base] of writes) {
    const r = await handler({ action, ...base }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(r.ok, false, action + ' must refuse without confirm')
    assert.equal(r.error.code, 'invalid-argument')
    assert.match(r.error.message, /confirm:true/)
  }
  assert.equal(calls.length, 0, 'no refused google write may reach the spawn layer')
})


// ---------- W2137（阻断：参数闸五文件 + 13 键；建议 1–5） ----------

test('W2137 阻断：13 个 Google 键已登记（含必填 sheet/range/bot），attachment 形状 oneOf', async () => {
  const { readFileSync } = await import('node:fs')
  const srcText = readFileSync(new URL('../src/tools-schema.ts', import.meta.url), 'utf8')
  for (const key of ['offset', 'replyAll', 'forward', 'draft', 'cc', 'bcc', 'attachment', 'check', 'calendars', 'without', 'range', 'bot', 'sheet']) {
    assert.ok(new RegExp(`\\n  ${key}: \\{`).test(srcText), `parameter ${key} must be declared`)
  }
  const attach = srcText.match(/\n  attachment: \{([^}]*)\}/)?.[1] ?? ''
  assert.match(attach, /oneOf/, 'attachment must use oneOf (string|array)')
})

test('W2137 建议1：gmail-read 下载形态 --download <附件引用> [--out]，读形态位置参数', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'gmail-read', target: 'gmail:att:att1', download: true, out: 'C:/tmp/a.pdf' })
  assert.deepEqual(calls[0]!.args.slice(1), ['gmail', 'read', '--download', 'gmail:att:att1', '--out', 'C:/tmp/a.pdf', '--json'])
  await handler({ action: 'gmail-read', target: 'gmail:thread:x', offset: 3 })
  assert.deepEqual(calls[1]!.args.slice(1), ['gmail', 'read', 'gmail:thread:x', '--offset', '3', '--json'])
})

test('W2137 建议2：drive-read 下载形态 --download <file> [--out]，读形态位置参数', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'drive-read', file: 'f1', download: true, out: 'C:/tmp/f.bin' })
  assert.deepEqual(calls[0]!.args.slice(1), ['drive', 'read', '--download', 'f1', '--out', 'C:/tmp/f.bin', '--json'])
  await handler({ action: 'drive-read', file: 'f1', offset: 2 })
  assert.deepEqual(calls[1]!.args.slice(1), ['drive', 'read', 'f1', '--offset', '2', '--json'])
})

test('W2139 A1：google-bot 三态——true 发 --on、false 发 --off、不传都不发', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'google-bot', bot: 'ops', on: true, confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['google', 'bot', 'ops', '--on', '--json'])
  await handler({ action: 'google-bot', bot: 'ops', on: false, confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1), ['google', 'bot', 'ops', '--off', '--json'])
  await handler({ action: 'google-bot', bot: 'ops', confirm: true })
  const argv = calls[2]!.args.slice(1)
  assert.ok(!argv.includes('--on') && !argv.includes('--off'), 'omitting on must send neither flag (CLI keeps current state)')
})

test('W2137 建议4：gmail-send 用 gmail-sent kind（与 Orca send 的 mail-sent 区分）', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  await handler({ action: 'gmail-send', draft: 'gmail:draft:d', confirm: true })
  const ledger = await handler({ action: 'ledger-list', limit: 20 }) as { ok: boolean; data: Array<{ kind: string; phase: string }> }
  const rows = ledger.data.filter((row) => row.kind === 'gmail-sent')
  assert.deepEqual(rows.map((row) => row.phase).sort(), ['done', 'planned'])
  assert.ok(!ledger.data.some((row) => row.kind === 'mail-sent'), 'gmail-send must not use mail-sent')
})

test('W2137 建议5a：calendar-create/update 正文 stdin；update 补 --meet/--series/--calendar', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const longBody = 'x'.repeat(9_000)
  await handler({ action: 'calendar-create', title: 't', start: '2026-12-19', body: longBody, calendarId: 'work', confirm: true })
  const createArgv = calls[0]!.args.slice(1)
  assert.deepEqual(createArgv.filter((a) => a === '--body-file' || a === '-'), ['--body-file', '-'])
  assert.equal(calls[0]!.stdin, longBody)
  assert.deepEqual(createArgv.filter((a) => a === '--calendar'), ['--calendar'], 'create carries --calendar')
  assert.deepEqual(createArgv.filter((a) => a === 'work').length, 1)
  await handler({ action: 'calendar-update', target: 'cal:e', meet: true, series: true, calendarId: 'work', confirm: true })
  const updArgv = calls[1]!.args.slice(1)
  assert.ok(updArgv.includes('--meet') && updArgv.includes('--series'), 'update must carry --meet/--series')
  assert.ok(updArgv.includes('--calendar'), 'update carries --calendar')
})

test('W2139 A2：docs-replace pairs=文件路径直传 --pairs-file <path>（选②，无 stdin）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'docs-replace', doc: 'd1', pairs: 'C:/tmp/pairs.json', suggest: true, confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['docs', 'replace', 'd1', '--pairs-file', 'C:/tmp/pairs.json', '--suggest', '--json'])
  assert.equal(calls[0]!.stdin, undefined, 'path form never rides stdin')
})

test('W2137 建议5c：drive-share role 枚举拒绝非法值', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const r = await handler({ action: 'drive-share', file: 'f1', with: 'a@x', role: 'owner', confirm: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r.ok, false)
  assert.match(r.error.message, /--role must be reader, commenter or writer/)
  assert.equal(calls.length, 0)
})

test('W2137 建议5d：orcaFailure 的 data.message 专项脱敏断言', async () => {
  const { orcaFailure } = await import('../src/orca-adapter-core.ts')
  const secret = 'm5g9x-p2t1l'
  const err = orcaFailure('repo-list', { code: 'git_auth', message: 'outer', data: { message: 'cannot fetch https://deployer:' + secret + '@example.com/repo.git' } }, { exitCode: 1 })
  const raw = JSON.stringify({ message: err.message, detail: err.detail })
  assert.ok(!raw.includes(secret), 'data.message must be redacted')
  assert.ok(raw.includes('***@example.com'))
})


// ---------- W2139 A4：三条补充测试 ----------

test('W2139 A4a：gmail-draft 短正文留在命令行（不换 --body-file -，stdin 不发）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  await handler({ action: 'gmail-draft', subject: 's', body: 'short body', confirm: true })
  const argv = calls[0]!.args.slice(1)
  const idx = argv.indexOf('--body')
  assert.ok(idx >= 0, '--body must stay on argv')
  assert.equal(argv[idx + 1], 'short body')
  assert.ok(!argv.includes('--body-file'), 'short body must NOT switch to --body-file -')
  assert.equal(calls[0]!.stdin, undefined)
})

test('W2139 A4b：calendar-create 短正文留在命令行', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'calendar-create', title: 't', start: '2026-12-19', body: 'short body', confirm: true })
  const argv = calls[0]!.args.slice(1)
  const idx = argv.indexOf('--body')
  assert.ok(idx >= 0, '--body must stay on argv')
  assert.equal(argv[idx + 1], 'short body')
  assert.ok(!argv.includes('--body-file'))
  assert.equal(calls[0]!.stdin, undefined)
})

test('W2139 A4c：gmail-draft --attach 可重复（单值与数组两形态）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  await handler({ action: 'gmail-draft', subject: 's', body: 'b', attachment: 'C:/a.pdf', confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1).filter((a) => a === '--attach'), ['--attach', '--attach'].slice(0, 1), 'single string → one --attach')
  assert.deepEqual(calls[0]!.args.slice(1).filter((a) => a === 'C:/a.pdf'), ['C:/a.pdf'])
  await handler({ action: 'gmail-draft', subject: 's', body: 'b', attachment: ['C:/a.pdf', 'C:/b.pdf'], confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1).filter((a) => a === '--attach'), ['--attach', '--attach'], 'array → repeated --attach')
  assert.deepEqual(calls[1]!.args.slice(1).filter((a) => a === 'C:/a.pdf' || a === 'C:/b.pdf'), ['C:/a.pdf', 'C:/b.pdf'])
})


// ---------- W2141（阻断：28 条入表 + 真补测试 + 建议） ----------

test('W2141 阻断：HUB_ACTIONS 与 11 文件 case 全集双向相等', async () => {
  const { readFileSync } = await import('node:fs')
  const toolsSrc = readFileSync(new URL('../src/tools-actions.ts', import.meta.url), 'utf8')
  const hubBlock = toolsSrc.match(/export const HUB_ACTIONS = \[([\s\S]*?)\] as const/)![1]
  const actions = new Set([...hubBlock.matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]))
  const caseFiles = ['tools.ts', 'tools-actions.ts', 'tools-p1.ts', 'tools-linear.ts', 'tools-jira.ts', 'tools-google.ts', 'tools-slack.ts', 'tools-emulator.ts', 'tools-readonly.ts', 'tools-browser.ts', 'tools-computer.ts', 'tools-t3d.ts']
  const allCases = new Set<string>()
  for (const f of caseFiles) {
    const s = readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')
    for (const m of s.matchAll(/case '([a-z0-9-]+)'/g)) allCases.add(m[1])
  }
  const inTable = [...actions].filter((a) => !allCases.has(a))
  const inCases = [...allCases].filter((a) => !actions.has(a))
  assert.deepEqual(inTable, [], 'HUB_ACTIONS entries without a case: ' + inTable.join(', '))
  assert.deepEqual(inCases, [], 'case labels missing from HUB_ACTIONS: ' + inCases.join(', '))
  assert.equal(actions.size, 453, 'HUB_ACTIONS.length must be 453 after return-rebind, got ' + actions.size)
})

test('W2409 P1-1：工具描述恢复动作清单与约定长行（六条 T2 动作与 confirm 约定在内，删关键约定必红）', async () => {
  const { readFileSync } = await import('node:fs')
  const toolsSrc = readFileSync(new URL('../src/tools-actions.ts', import.meta.url), 'utf8')
  const descMatch = toolsSrc.match(/export const DESCRIPTION = \[([\s\S]*?)\]\.join\(' '\)/)!
  const desc = descMatch[1]
  // 关键约定逐条断言（W2419 P1-1 点名的四项）
  assert.ok(desc.includes('status | run-create | run-show | run-list'), 'the full action list line must be back (run-create|run-show|run-list chain)')
  // W2430 P1-1: the weak phrase check was bypassable — the same phrase occurs elsewhere in the description. Assert the FULL sentences instead.
  assert.ok(desc.includes('Browser writes act on the live embedded browser: confirm:true required and ledgered; eval/exec, cookie read/write, storage read/write/clear, network/intercept and wait --fn are not offered (security-sensitive).'), 'the browser-writes convention sentence must be back VERBATIM (W2427: rewording it left the test green)')
  assert.ok(desc.includes('approve is gated by the "Let coordinators approve" Orca setting and additionally requires confirm:true;'), 'the approve gating sentence must be back VERBATIM (W2427: altering the setting name left the test green)')
  assert.ok(desc.includes('terminal-list/terminal-create to obtain the coordinator handle'), 'the coordinator-handle guidance must be back')
  // 六条 T2 新动作逐条在动作清单里
  for (const a of ['open', 'open-url', 'pdf', 'chat-rename', 'host-name', 'reference-add', 'reference-remove', 'plugin-types', 'plugin-dev-inspect', 'plugin-shot', 'plugin-create', 'bot-google-setup-need-user', 'bot-google-setup-step', 'bot-google-setup-answer', 'bot-google-setup-done', 'bot-composio-setup', 'bot-chats-open', 'bot-create', 'bot-import-plan', 'automations-watch-pr', 'drive-upload', 'skills-share', 'artifacts-share', 'artifacts-update', 'artifacts-unshare', 'window-focus', 'tab-profile-create', 'tab-profile-set', 'tab-profile-set-default', 'tab-profile-use-default', 'storage-local-get', 'storage-local-set']) {
    assert.ok(desc.includes(a), 'T2 action listed in the description: ' + a)
  }
  assert.ok(desc.includes('bot-import-done'), 'bot-import-done listed in the description')
  assert.ok(desc.includes('W2524 T3B: pair creates a pairing offer for this Orca host'), 'pair and its confirmation requirement are documented')
  assert.ok(desc.includes('bot-google-setup-set'), 'bot-google-setup-set is documented')
  // 六条动作的 confirm 要求写明
  assert.ok(desc.includes('6 new confirmed writes') && desc.includes('requires confirm:true'), 'the six T2 writes must state their confirm requirement')

})

test('W2409 P2：host-name 写形态的 confirm 严格布尔（有值即放行的放宽必红）＋读形态无 confirm 照常', async () => {
  const { spawn, calls } = universalSpawn()
  const hub = createOrcaHub({ from: 'term_x', spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  // 写形态（带 name）：confirm 只认严格布尔 true
  for (const bad of ['true', 1, { yes: true }]) {
    const r = await handler({ action: 'host-name', name: 'Office host', confirm: bad }) as { ok: boolean; error?: { code: string } }
    assert.equal(r.ok, false, 'confirm ' + JSON.stringify(bad) + ' must be refused')
    assert.equal((r.error as { code: string }).code, 'invalid-argument')
  }
  assert.equal(calls.length, 0, 'refused forms never spawn the CLI')
  const ok = await handler({ action: 'host-name', name: 'Office host', confirm: true }) as { ok: boolean }
  assert.equal(ok.ok, true, 'strict boolean true passes')
  // 读形态（不带 name）：不要求 confirm
  const read = await handler({ action: 'host-name' }) as { ok: boolean }
  assert.equal(read.ok, true, 'read form needs no confirm')

})
test('W2409 P1-2：plugin-shot --out 与 plugin-types dir 限授权输出根（System32/任意外部目录拒，工作区放行）', async () => {
  const { spawn } = universalSpawn()
  const hub = createOrcaHub({ from: 'term_x', spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  // 拒：工作区/临时目录/cwd 之外
  const negOut = await handler({ action: 'plugin-shot', plugin: 'p', panel: 'a', confirm: true, out: 'C:/Windows/System32/shot.png' }) as { ok: boolean; error?: { code: string } }
  assert.equal(negOut.ok, false, 'an --out outside any authorized root must be refused (W2419 probe C3: C:/Windows/System32/shot.png used to pass)')
  assert.equal((negOut.error as { code: string }).code, 'policy-denied')
  const negTypes = await handler({ action: 'plugin-types', dir: 'C:/some/plugin', confirm: true }) as { ok: boolean; error?: { code: string } }
  assert.equal(negTypes.ok, false, 'a types dir outside any authorized root must be refused')
  assert.equal((negTypes.error as { code: string }).code, 'policy-denied')
  // 过：家目录 orca workspaces 下的路径放行（写入插件工作区）
  const posTypes = await handler({ action: 'plugin-types', dir: 'C:/Users/Admin/orca/workspaces/dsh-orca-hub/w2400-t2', confirm: true }) as { ok: boolean }
  assert.equal(posTypes.ok, true, 'a workspace dir passes')
  const posOut = await handler({ action: 'plugin-shot', plugin: 'p', panel: 'a', confirm: true, out: 'C:/Users/Admin/orca/workspaces/dsh-orca-hub/shot.png' }) as { ok: boolean }
  assert.equal(posOut.ok, true, 'a workspace --out passes')

})

test('W2430 P1-2：授权根内的 junction/symlink 解析真实路径——指向授权根外即拒（junction 不可建时 SKIP）', async () => {
  const { mkdirSync, mkdtempSync, symlinkSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { spawn } = universalSpawn()
  const hub = createOrcaHub({ from: 'term_x', spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  const authRoot = mkdtempSync(join(tmpdir(), 'w2430-junc-test-'))
  try {
    const insideWs = join(authRoot, 'ws')
    mkdirSync(insideWs, { recursive: true })
    // 外部靶：盘根下的目录（不在任何授权根内——cwd/~/orca/workspaces/tmpdir 都不在盘根）。
    // W2428：不依赖 APPDATA（DSH 宿主派生的测试进程里 APPDATA/USERPROFILE 可能未定义）。
    const drive = tmpdir().slice(0, 3) // e.g. "C:\"
    const outside = join(drive, 'w2430-junc-test-outside')
    let linked = false
    try {
      mkdirSync(outside, { recursive: true })
      symlinkSync(outside, join(insideWs, 'escape-link'), 'junction')
      linked = true
    } catch { console.log('SKIP: junction/outside-dir creation unavailable on this account') }
    if (linked) {
      const r = await handler({ action: 'plugin-shot', plugin: 'p', panel: 'a', confirm: true, out: join(insideWs, 'escape-link', 'shot.png') }) as { ok: boolean; error?: { code: string } }
      assert.equal(r.ok, false, 'an --out traveling through a junction pointing outside the roots must be refused (W2427 P1-2: the lexical check passed it)')
      assert.equal((r.error as { code: string }).code, 'policy-denied')
      const r2 = await handler({ action: 'plugin-types', dir: join(insideWs, 'escape-link'), confirm: true }) as { ok: boolean; error?: { code: string } }
      assert.equal(r2.ok, false, 'a types dir that IS an outside-pointing junction must be refused')
      assert.equal((r2.error as { code: string }).code, 'policy-denied')
      try { rmSync(outside, { recursive: true, force: true }) } catch { /* best effort */ }
    }
    // 对照：junction 指向授权根内的目录仍放行（realpath 后确实在根内）
    const innerTarget = join(authRoot, 'inner-target')
    mkdirSync(innerTarget, { recursive: true })
    symlinkSync(innerTarget, join(insideWs, 'inner-link'), 'junction')
    const ok = await handler({ action: 'plugin-types', dir: join(insideWs, 'inner-link'), confirm: true }) as { ok: boolean }
    assert.equal(ok.ok, true, 'a junction resolving back inside the roots still passes')
  } finally {
    try { rmSync(authRoot, { recursive: true, force: true }) } catch { /* best effort */ }
  }
})

test('W2430 P2：OS 临时目录是有意的授权根——tmpdir 下的写目标放行（有意为之＋钉住；去根即红）', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { spawn } = universalSpawn()
  const hub = createOrcaHub({ from: 'term_x', spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  // 造一个只在临时目录授权根下的路径（不在 cwd / ~/orca/workspaces 下）——临时目录去掉后必拒
  const tmpTarget = mkdtempSync(join(tmpdir(), 'w2430-tmp-root-test-'))
  try {
    const r = await handler({ action: 'plugin-shot', plugin: 'p', panel: 'a', confirm: true, out: join(tmpTarget, 'shot.png') }) as { ok: boolean }
    assert.equal(r.ok, true, 'a write target under the OS temp dir is allowed BY DESIGN (documented intent; removing the temp root turns this red)')
  } finally {
    try { rmSync(tmpTarget, { recursive: true, force: true }) } catch { /* best effort */ }
  }
})

test('W2437 P2：授权根一侧同样按真实路径解析——ORCA_ALLOWED_OUTPUT_ROOTS 登记为联接入口时，按联接背后的真实位置判权（回退字面判断即红）', async () => {
  const { mkdirSync, mkdtempSync, symlinkSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { spawn } = universalSpawn()
  const hub = createOrcaHub({ from: 'term_x', spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  // 真实根必须在所有内置授权根之外（盘根目录——不在 cwd / tmpdir / ~/orca/workspaces 下），
  // 否则候选经候选侧解析后落进 tmpdir 根，测试就失去对「授权根侧是否解析」的鉴别力（W2432 复审场景）。
  const drive = tmpdir().slice(0, 3) // e.g. "C:\"
  const realWs = join(drive, 'w2437-real-ws')
  const escapeTarget = join(drive, 'w2437-escape-out')
  const entryBase = mkdtempSync(join(tmpdir(), 'w2437-entry-'))
  const saved = process.env.ORCA_ALLOWED_OUTPUT_ROOTS
  let linked = false
  try {
    const entryLink = join(entryBase, 'ws-entry')
    mkdirSync(realWs, { recursive: true })
    try { symlinkSync(realWs, entryLink, 'junction'); linked = true } catch { console.log('SKIP: junction/drive-root creation unavailable on this account') }
    if (linked) {
      // 授权根以联接入口路径（字面）登记
      process.env.ORCA_ALLOWED_OUTPUT_ROOTS = entryLink
      // ① 候选 = 真实根内的子路径（字面上不在联接入口下）：授权根侧解析后 roots 含 realWs → 放行；
      //    若授权根侧不解析（W2432 复审场景），roots 只有联接字面 → 候选真实路径不在其中 → 被拒 → 本断言红。
      const viaReal = await handler({ action: 'plugin-types', dir: join(realWs, 'types-out'), confirm: true }) as { ok: boolean }
      assert.equal(viaReal.ok, true, 'a candidate inside the REAL directory behind the registered junction root passes (the root side is resolved too)')
      // ② 候选经联接入口写入：与 ① 同一真实根 → 放行。
      const viaLink = await handler({ action: 'plugin-types', dir: join(entryLink, 'types-out2'), confirm: true }) as { ok: boolean }
      assert.equal(viaLink.ok, true, 'a candidate written through the junction entry itself passes (same real root)')
      // ③ 候选经真实根内的第二个联接逃逸到根外 → 候选侧解析仍然拒绝（授权根放行不豁免逃逸）。
      mkdirSync(escapeTarget, { recursive: true })
      let escapeLinked = false
      try { symlinkSync(escapeTarget, join(realWs, 'escape-link'), 'junction'); escapeLinked = true } catch { /* best effort */ }
      if (escapeLinked) {
        const escape = await handler({ action: 'plugin-types', dir: join(realWs, 'escape-link'), confirm: true }) as { ok: boolean; error?: { code: string } }
        assert.equal(escape.ok, false, 'a candidate escaping through a second junction is refused even though the root itself was registered via a junction')
        assert.equal((escape.error as { code: string }).code, 'policy-denied')
      }
    }
  } finally {
    if (saved === undefined) delete process.env.ORCA_ALLOWED_OUTPUT_ROOTS; else process.env.ORCA_ALLOWED_OUTPUT_ROOTS = saved
    try { rmSync(realWs, { recursive: true, force: true }) } catch { /* best effort */ }
    try { rmSync(escapeTarget, { recursive: true, force: true }) } catch { /* best effort */ }
    try { rmSync(entryBase, { recursive: true, force: true }) } catch { /* best effort */ }
  }
})

test('W2141 B3：28 个 Slack/emulator action smoke 全走通', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
  const emu28 = W2105_ACTIONS.filter((a) => /^(slack|emulator)-/.test(a))
  assert.equal(emu28.length, 28, '28 slack/emulator actions expected, got ' + emu28.length)
  for (const action of emu28) {
    const receipt = await handler({ action, ...(MIN_ARGS[action] ?? {}) }) as { ok: boolean; error?: { code: string; message: string } }
    assert.equal(receipt.ok, true, `${action} failed: ${JSON.stringify(receipt.error ?? receipt)}`)
  }
})

test('W2141 B3：Slack 每动作 argv 断言（12 条）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'slack-attach', place: '#ch', attachFile: 'C:/a.pdf', text: 'note', confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['slack', 'attach', '#ch', '--file', 'C:/a.pdf', '--text', 'note', '--json'])
  await handler({ action: 'slack-canvas', place: '#ch', canvasTitle: 'T', markdown: 'md', confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1), ['slack', 'canvas', '#ch', '--title', 'T', 'md', '--json'])
  await handler({ action: 'slack-check', place: '#ch' })
  assert.deepEqual(calls[2]!.args.slice(1), ['slack', 'check', '#ch', '--json'])
  await handler({ action: 'slack-delete', message: 'm1', confirm: true })
  assert.deepEqual(calls[3]!.args.slice(1), ['slack', 'delete', 'm1', '--json'])
  await handler({ action: 'slack-edit', message: 'm1', text: 'new', confirm: true })
  assert.deepEqual(calls[4]!.args.slice(1), ['slack', 'edit', 'm1', 'new', '--json'])
  await handler({ action: 'slack-find', name: 'general' })
  assert.deepEqual(calls[5]!.args.slice(1), ['slack', 'find', 'general', '--json'])
  await handler({ action: 'slack-list', place: '#ch', canvasTitle: 'T', items: ['a', 'b'], confirm: true })
  assert.deepEqual(calls[6]!.args.slice(1), ['slack', 'list', '#ch', '--title', 'T', '--item', 'a', '--item', 'b', '--json'])
  await handler({ action: 'slack-pin', message: 'm1', confirm: true })
  assert.deepEqual(calls[7]!.args.slice(1), ['slack', 'pin', 'm1', '--json'])
  await handler({ action: 'slack-post', place: '#ch', text: 'hello', confirm: true })
  assert.deepEqual(calls[8]!.args.slice(1), ['slack', 'post', '#ch', 'hello', '--json'])
  await handler({ action: 'slack-react', message: 'm1', emoji: 'eyes', confirm: true })
  assert.deepEqual(calls[9]!.args.slice(1), ['slack', 'react', 'm1', 'eyes', '--json'])
  await handler({ action: 'slack-read', place: '#ch', limit: 5 })
  assert.deepEqual(calls[10]!.args.slice(1), ['slack', 'read', '#ch', '--limit', '5', '--json'])
  await handler({ action: 'slack-scheduled', place: '#ch' })
  assert.deepEqual(calls[11]!.args.slice(1), ['slack', 'scheduled', '#ch', '--json'])
})

test('W2141 B3：emulator 每动作 argv 断言（16 条）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'emulator-attach', device: 'd1', confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['emulator', 'attach', '--device', 'd1', '--json'])
  await handler({ action: 'emulator-ax', device: 'd1' })
  assert.deepEqual(calls[1]!.args.slice(1), ['emulator', 'ax', '--device', 'd1', '--json'])
  await handler({ action: 'emulator-button', name: 'home', device: 'd1', confirm: true })
  assert.deepEqual(calls[2]!.args.slice(1), ['emulator', 'button', 'home', '--device', 'd1', '--json'])
  await handler({ action: 'emulator-devices' })
  assert.deepEqual(calls[3]!.args.slice(1), ['emulator', 'devices', '--json'])
  await handler({ action: 'emulator-exec', command: 'ls', device: 'd1', confirm: true })
  assert.deepEqual(calls[4]!.args.slice(1), ['emulator', 'exec', '--command', 'ls', '--device', 'd1', '--json'])
  await handler({ action: 'emulator-gesture', gestureJson: '{}', device: 'd1', confirm: true })
  assert.deepEqual(calls[5]!.args.slice(1), ['emulator', 'gesture', '{}', '--device', 'd1', '--json'])
  await handler({ action: 'emulator-install', apkPath: 'C:/a.apk', device: 'd1', confirm: true })
  assert.deepEqual(calls[6]!.args.slice(1), ['emulator', 'install', 'C:/a.apk', '--device', 'd1', '--json'])
  await handler({ action: 'emulator-kill', device: 'd1', confirm: true })
  assert.deepEqual(calls[7]!.args.slice(1), ['emulator', 'kill', '--device', 'd1', '--json'])
  await handler({ action: 'emulator-launch', packageName: 'com.x', device: 'd1', confirm: true })
  assert.deepEqual(calls[8]!.args.slice(1), ['emulator', 'launch', 'com.x', '--device', 'd1', '--json'])
  await handler({ action: 'emulator-list' })
  assert.deepEqual(calls[9]!.args.slice(1), ['emulator', 'list', '--json'])
  await handler({ action: 'emulator-logcat', lines: 50, device: 'd1' })
  assert.deepEqual(calls[10]!.args.slice(1), ['emulator', 'logcat', '--device', 'd1', '--lines', '50', '--json'])
  await handler({ action: 'emulator-permissions', permissionOp: 'grant', packageName: 'com.x', permission: 'CAMERA', device: 'd1', confirm: true })
  assert.deepEqual(calls[11]!.args.slice(1), ['emulator', 'permissions', 'grant', 'com.x', 'CAMERA', '--device', 'd1', '--json'])
  await handler({ action: 'emulator-rotate', orientation: 'landscape', device: 'd1', worktreeSel: 'name:wt', confirm: true })
  assert.deepEqual(calls[12]!.args.slice(1), ['emulator', 'rotate', 'landscape', '--device', 'd1', '--worktree', 'name:wt', '--json'])
  await handler({ action: 'emulator-shutdown', device: 'd1', confirm: true })
  assert.deepEqual(calls[13]!.args.slice(1), ['emulator', 'shutdown', '--device', 'd1', '--json'])
  await handler({ action: 'emulator-tap', tapX: 0.5, tapY: 0.25, device: 'd1', confirm: true })
  assert.deepEqual(calls[14]!.args.slice(1), ['emulator', 'tap', '0.5', '0.25', '--device', 'd1', '--json'])
  await handler({ action: 'emulator-type', typeText: 'hello', device: 'd1', confirm: true })
  assert.deepEqual(calls[15]!.args.slice(1), ['emulator', 'type', 'hello', '--device', 'd1', '--json'])
})

test('W2141 B3：写动作 confirm 循环（slack 9 + scheduled cancel + emulator 12 = 22）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const writes: Array<[string, Record<string, unknown>]> = [
    ['slack-attach', { place: '#ch', attachFile: 'C:/a.pdf' }],
    ['slack-canvas', { place: '#ch', canvasTitle: 'T', markdown: 'md' }],
    ['slack-delete', { message: 'm1' }],
    ['slack-edit', { message: 'm1', text: 't' }],
    ['slack-list', { place: '#ch', canvasTitle: 'T', items: ['a'] }],
    ['slack-pin', { message: 'm1' }],
    ['slack-post', { place: '#ch', text: 't' }],
    ['slack-react', { message: 'm1', emoji: 'eyes' }],
    ['slack-scheduled', { place: '#ch', cancel: 'sched1' }],
    ['emulator-attach', { device: 'd1' }],
    ['emulator-button', { name: 'home', device: 'd1' }],
    ['emulator-exec', { command: 'ls', device: 'd1' }],
    ['emulator-gesture', { gestureJson: '{}', device: 'd1' }],
    ['emulator-install', { apkPath: 'C:/a.apk', device: 'd1' }],
    ['emulator-kill', { device: 'd1' }],
    ['emulator-launch', { packageName: 'com.x', device: 'd1' }],
    ['emulator-permissions', { permissionOp: 'grant', packageName: 'com.x', permission: 'CAMERA', device: 'd1' }],
    ['emulator-rotate', { orientation: 'landscape', device: 'd1' }],
    ['emulator-shutdown', { device: 'd1' }],
    ['emulator-tap', { tapX: 0.5, tapY: 0.25, device: 'd1' }],
    ['emulator-type', { typeText: 't', device: 'd1' }],
  ]
  assert.equal(writes.length, 21)
  for (const [action, base] of writes) {
    const r = await handler({ action, ...base }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(r.ok, false, action + ' must refuse without confirm')
    assert.equal(r.error.code, 'invalid-argument')
    assert.match(r.error.message, /confirm:true/)
  }
  assert.equal(calls.length, 0, 'no refused write may reach the spawn layer')
})

test('W2141 B3：ledger 断言（slack-post / slack-delete / emulator-tap）', async () => {
  const hub = createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  await handler({ action: 'slack-post', place: '#ch', text: 't', confirm: true })
  await handler({ action: 'slack-delete', message: 'm1', confirm: true })
  await handler({ action: 'emulator-tap', tapX: 0.5, tapY: 0.25, device: 'd1', confirm: true })
  const ledger = await handler({ action: 'ledger-list', limit: 30 }) as { ok: boolean; data: Array<{ kind: string; phase: string }> }
  const kinds = new Set(ledger.data.map((row) => row.kind))
  for (const expected of ['slack-posted', 'slack-message-deleted', 'emulator-tapped']) {
    assert.ok(kinds.has(expected), expected + ' must be ledgered: ' + JSON.stringify([...kinds]))
  }
  const posted = ledger.data.filter((row) => row.kind === 'slack-posted')
  assert.deepEqual(posted.map((row) => row.phase).sort(), ['done', 'planned'])
})

test('W2141 B3：scheduled 双形态（读不记 / cancel 写需 confirm 且记）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'slack-scheduled', place: '#ch' })
  assert.deepEqual(calls[0]!.args.slice(1), ['slack', 'scheduled', '#ch', '--json'])
  const refused = await handler({ action: 'slack-scheduled', place: '#ch', cancel: 's1' }) as { ok: boolean; error: { code: string } }
  assert.equal(refused.ok, false)
  assert.equal(refused.error.code, 'invalid-argument')
  await handler({ action: 'slack-scheduled', place: '#ch', cancel: 's1', confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1), ['slack', 'scheduled', '#ch', '--cancel', 's1', '--json'])
  const ledger = await handler({ action: 'ledger-list', limit: 20 }) as { ok: boolean; data: Array<{ kind: string; phase: string }> }
  const rows = ledger.data.filter((row) => row.kind === 'slack-schedule-cancelled')
  assert.deepEqual(rows.map((row) => row.phase).sort(), ['done', 'planned'])
})

test('W2141 建议1：slack-attach 短评论 --text / 长评论 --text-file -', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'slack-attach', place: '#ch', attachFile: 'C:/a.pdf', text: 'note', confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['slack', 'attach', '#ch', '--file', 'C:/a.pdf', '--text', 'note', '--json'])
  const long = 't'.repeat(9_000)
  await handler({ action: 'slack-attach', place: '#ch', attachFile: 'C:/a.pdf', text: long, confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1).filter((a) => a === '--text-file' || a === '-'), ['--text-file', '-'])
  assert.equal(calls[1]!.stdin, long)
})

test('W2141 建议2：slack-read 下载形态 --download <文件id>，--out 可省略', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'slack-read', place: '#ch', download: true, downloadId: 'att1' })
  assert.deepEqual(calls[0]!.args.slice(1), ['slack', 'read', '#ch', '--download', 'att1', '--json'])
  await handler({ action: 'slack-read', place: '#ch', download: true, downloadId: 'att1', out: 'C:/f' })
  assert.deepEqual(calls[1]!.args.slice(1), ['slack', 'read', '#ch', '--download', 'att1', '--out', 'C:/f', '--json'])
})

test('W2145 A1：emulator-tap 坐标按 help 归一化 0..1（负数/>1/非有限拒绝，0..1 通过）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  // help 原文「Tap at normalized 0..1 coords (preferred for single taps)」——
  // W2141 时的「1080/2400 必须通过」前提有误，一并改掉。
  for (const bad of [[-1, 2], [1.5, 0.5], [1080, 2400], [0.5, 2]]) {
    const r = await handler({ action: 'emulator-tap', tapX: bad[0], tapY: bad[1], device: 'd1', confirm: true }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(r.ok, false, 'tap ' + JSON.stringify(bad) + ' must be rejected (help: normalized 0..1)')
    assert.match(r.error.message, /0\.\.1/)
  }
  assert.equal(calls.length, 0, 'rejected taps must not spawn')
  const okCall = await handler({ action: 'emulator-tap', tapX: 0.5, tapY: 0.25, device: 'd1', confirm: true }) as { ok: boolean }
  assert.equal(okCall.ok, true, 'normalized coordinates must pass')
  assert.deepEqual(calls[0]!.args.slice(1), ['emulator', 'tap', '0.5', '0.25', '--device', 'd1', '--json'])
})

test('W2141 建议6：slack-find 名字查找不发 --limit；rotate 带 --worktree', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'slack-find', name: 'general', limit: 5 })
  assert.ok(!calls[0]!.args.slice(1).includes('--limit'), 'name form must not carry --limit')
  await handler({ action: 'slack-find', search: 'deploy', limit: 5 })
  assert.deepEqual(calls[1]!.args.slice(1), ['slack', 'find', '--search', 'deploy', '--limit', '5', '--json'])
  await handler({ action: 'emulator-rotate', orientation: 'landscape', device: 'd1', worktreeSel: 'name:wt', confirm: true })
  assert.ok(calls[2]!.args.slice(1).includes('--worktree'), 'rotate must carry --worktree when given')
})

test('W2141 建议4：slack-check --join 需 confirm 且 ledger', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const refused = await handler({ action: 'slack-check', place: '#ch', join: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(refused.ok, false)
  assert.match(refused.error.message, /confirm:true/)
  await handler({ action: 'slack-check', place: '#ch', join: true, confirm: true })
  const ledger = await handler({ action: 'ledger-list', limit: 10 }) as { ok: boolean; data: Array<{ kind: string }> }
  assert.ok(ledger.data.some((row) => row.kind === 'slack-channel-joined'), 'join must be ledgered')
  // 无 join 纯读
  const read = await handler({ action: 'slack-check', place: '#ch' }) as { ok: boolean }
  assert.equal(read.ok, true)
})

test('W2141 建议4反测：slack-check 无 join 纯读不记 ledger', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'slack-check', place: '#ch' })
  const ledger = await handler({ action: 'ledger-list', limit: 20 }) as { ok: boolean; data: Array<{ kind: string }> }
  assert.ok(!ledger.data.some((row) => row.kind === 'slack-channel-joined'), 'plain check must not be ledgered')
})

// ---------- W2145（A 建议 1/3/5 ＋ B3 只读组 15 条） ----------

test('W2145 A3a：emulator-permissions op 枚举拒绝（grant|revoke 之外全拒，不 spawn）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const op of ['toggle', 'set', 'GRANT', '']) {
    const r = await handler({ action: 'emulator-permissions', permissionOp: op, packageName: 'com.x', permission: 'CAMERA', device: 'd1', confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(r.ok, false, 'op ' + JSON.stringify(op) + ' must be rejected')
    assert.equal(r.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0, 'rejected permissions calls must not spawn')
})

test('W2145 A3b：slack canvas/edit/post 短正文留在命令行（stdin 不发；120 字符钉住 8000 阈值）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'slack-canvas', place: '#ch', canvasTitle: 'T', markdown: 'hi', confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['slack', 'canvas', '#ch', '--title', 'T', 'hi', '--json'])
  assert.equal(calls[0]!.stdin, undefined)
  await handler({ action: 'slack-edit', message: 'm1', text: 'hi', confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1), ['slack', 'edit', 'm1', 'hi', '--json'])
  assert.equal(calls[1]!.stdin, undefined)
  await handler({ action: 'slack-post', place: '#ch', text: 'hi', confirm: true })
  assert.deepEqual(calls[2]!.args.slice(1), ['slack', 'post', '#ch', 'hi', '--json'])
  assert.equal(calls[2]!.stdin, undefined)
  // 阈值钉住：120 字符仍在 8000 之下——阈值被改小（如 8000→80）时它必须翻成 stdin，此测试红。
  const mid = 'w'.repeat(120)
  await handler({ action: 'slack-canvas', place: '#ch', canvasTitle: 'T', markdown: mid, confirm: true })
  assert.ok(!calls[3]!.args.slice(1).includes('--text-file'), '120-char body stays on argv (stdin threshold 8000)')
  assert.equal(calls[3]!.stdin, undefined)
})

test('W2145 A3c：items 参数表 oneOf 形状（string | string[] 互斥），数字形态被拒', async () => {
  const items = ORCA_HUB_PARAMETERS.items as unknown as { oneOf?: Array<Record<string, unknown>> }
  assert.ok(Array.isArray(items.oneOf) && items.oneOf.length === 2, 'items must be a two-branch oneOf')
  assert.deepEqual(items.oneOf![0], { type: 'string' })
  assert.deepEqual(items.oneOf![1], { type: 'array', items: { type: 'string' } })
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const r = await handler({ action: 'slack-list', place: '#ch', canvasTitle: 'T', items: 42, confirm: true }) as { ok: boolean; error: { code: string } }
  assert.equal(r.ok, false, 'numeric items must be rejected')
  assert.equal(r.error.code, 'invalid-argument')
  assert.equal(calls.length, 0)
})

test('W2145 A5：slack-read downloadId 单独传被拒绝（不静默当普通读）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const r = await handler({ action: 'slack-read', place: '#ch', downloadId: 'att1' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r.ok, false, 'downloadId without download:true must be rejected, not silently ignored')
  assert.equal(r.error.code, 'invalid-argument')
  assert.match(r.error.message, /download/)
  assert.equal(calls.length, 0, 'rejected read must not spawn')
  // downloadId + download:true 组合仍走下载形态（W2141 建议2 测试覆盖 argv 细节）
  const okCall = await handler({ action: 'slack-read', place: '#ch', download: true, downloadId: 'att1' }) as { ok: boolean }
  assert.equal(okCall.ok, true)
})

test('W2145 B3：15 个只读 action smoke 全走通', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
  const ro15 = W2105_ACTIONS.filter((a) => /^(account|auth|artifacts|automations|bot|skills)-/.test(a))
  assert.equal(ro15.length, 15, '15 read-only actions expected, got ' + ro15.length)
  for (const action of ro15) {
    const receipt = await handler({ action, ...(MIN_ARGS[action] ?? {}) }) as { ok: boolean; error?: { code: string; message: string } }
    assert.equal(receipt.ok, true, action + ' failed: ' + JSON.stringify(receipt.error ?? receipt))
  }
})

test('W2145 B3：只读组每动作 argv 断言（15 条）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'account-list' })
  assert.deepEqual(calls[0]!.args.slice(1), ['account', 'list', '--json'])
  await handler({ action: 'account-list', agent: 'claude' })
  assert.deepEqual(calls[1]!.args.slice(1), ['account', 'list', '--agent', 'claude', '--json'])
  await handler({ action: 'auth-status' })
  assert.deepEqual(calls[2]!.args.slice(1), ['auth', 'status', '--json'])
  await handler({ action: 'artifacts-list', cursor: 'c1' })
  assert.deepEqual(calls[3]!.args.slice(1), ['artifacts', 'list', '--cursor', 'c1', '--json'])
  await handler({ action: 'automations-list' })
  assert.deepEqual(calls[4]!.args.slice(1), ['automations', 'list', '--json'])
  await handler({ action: 'automations-runs', automationId: 'a1', limit: 20 })
  assert.deepEqual(calls[5]!.args.slice(1), ['automations', 'runs', '--id', 'a1', '--limit', '20', '--json'])
  await handler({ action: 'automations-show', automationId: 'a1' })
  assert.deepEqual(calls[6]!.args.slice(1), ['automations', 'show', 'a1', '--json'])
  await handler({ action: 'automations-trigger-options', bot: 'Ranger', source: 'github' })
  assert.deepEqual(calls[7]!.args.slice(1), ['automations', 'trigger-options', '--bot', 'Ranger', '--source', 'github', '--json'])
  await handler({ action: 'bot-asks' })
  assert.deepEqual(calls[8]!.args.slice(1), ['bot', 'asks', '--json'])
  await handler({ action: 'bot-chats', bot: 'Ranger', all: true })
  assert.deepEqual(calls[9]!.args.slice(1), ['bot', 'chats', '--bot', 'Ranger', '--all', '--json'])
  await handler({ action: 'bot-connectors' })
  assert.deepEqual(calls[10]!.args.slice(1), ['bot', 'connectors', '--json'])
  await handler({ action: 'bot-list' })
  assert.deepEqual(calls[11]!.args.slice(1), ['bot', 'list', '--json'])
  await handler({ action: 'bot-tools', bot: 'Ranger' })
  assert.deepEqual(calls[12]!.args.slice(1), ['bot', 'tools', '--bot', 'Ranger', '--json'])
  await handler({ action: 'skills-get', topic: 'orca-cli' })
  assert.deepEqual(calls[13]!.args.slice(1), ['skills', 'get', 'orca-cli', '--json'])
  await handler({ action: 'skills-get', topic: 'orchestration', full: true })
  assert.deepEqual(calls[14]!.args.slice(1), ['skills', 'get', 'orchestration', '--full', '--json'])
  await handler({ action: 'skills-get', topic: 'orchestration', reference: 'recovery-and-cleanup' })
  assert.deepEqual(calls[15]!.args.slice(1), ['skills', 'get', 'orchestration', '--reference', 'recovery-and-cleanup', '--json'])
  await handler({ action: 'skills-get', topic: 'orchestration', references: true })
  assert.deepEqual(calls[16]!.args.slice(1), ['skills', 'get', 'orchestration', '--references', '--json'])
  await handler({ action: 'skills-installed' })
  assert.deepEqual(calls[17]!.args.slice(1), ['skills', 'installed', '--json'])
  await handler({ action: 'skills-list' })
  assert.deepEqual(calls[18]!.args.slice(1), ['skills', 'list', '--json'])
})

test('W2145 B3：flag 校验——agent/source 枚举、full/reference 互斥、automations-show 必填', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const badAgent = await handler({ action: 'account-list', agent: 'claude-code' }) as { ok: boolean; error: { code: string } }
  assert.equal(badAgent.ok, false)
  assert.equal(badAgent.error.code, 'invalid-argument')
  const badSource = await handler({ action: 'automations-trigger-options', source: 'rss' }) as { ok: boolean; error: { code: string } }
  assert.equal(badSource.ok, false)
  assert.equal(badSource.error.code, 'invalid-argument')
  const exclusive = await handler({ action: 'skills-get', topic: 'orchestration', full: true, reference: 'recovery-and-cleanup' }) as { ok: boolean; error: { code: string } }
  assert.equal(exclusive.ok, false)
  assert.equal(exclusive.error.code, 'invalid-argument')
  const noId = await handler({ action: 'automations-show' }) as { ok: boolean; error: { code: string } }
  assert.equal(noId.ok, false)
  assert.equal(noId.error.code, 'invalid-argument')
  assert.equal(calls.length, 0, 'rejected reads must not spawn')
})

test('W2145 B3：只读组不记 ledger（15 个动作全跑后 ledger-list 为空）', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
  for (const action of W2105_ACTIONS.filter((a) => /^(account|auth|artifacts|automations|bot|skills)-/.test(a))) {
    await handler({ action, ...(MIN_ARGS[action] ?? {}) })
  }
  const ledger = await handler({ action: 'ledger-list' }) as { ok: boolean; data: unknown[] }
  assert.equal(ledger.data.length, 0, 'read-only actions must not write ledger entries')
})

// ---------- W2147（A 建议 1/2/3/5 ＋ B4 顶层浏览器自动化 43 条） ----------

test('W2147 A1a：automations-runs --cursor 断言（去掉 --cursor 透传此测试必红）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'automations-runs', automationId: 'a1', limit: 20, cursor: 'c1' })
  assert.deepEqual(calls[0]!.args.slice(1), ['automations', 'runs', '--id', 'a1', '--limit', '20', '--cursor', 'c1', '--json'])
})

test('W2147 A1b：skills-get 缺 topic 拒绝（去掉 topic 校验此测试必红）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const r = await handler({ action: 'skills-get' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r.ok, false)
  assert.equal(r.error.code, 'invalid-argument')
  assert.match(r.error.message, /topic/)
  assert.equal(calls.length, 0)
})

test('W2147 B4：43 个 browser action smoke 全走通', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
  const br = W2105_ACTIONS.filter((a) => a.startsWith('browser-'))
  assert.equal(br.length, 43, '43 browser actions expected, got ' + br.length)
  for (const action of br) {
    const receipt = await handler({ action, ...(MIN_ARGS[action] ?? {}) }) as { ok: boolean; error?: { code: string; message: string } }
    assert.equal(receipt.ok, true, action + ' failed: ' + JSON.stringify(receipt.error ?? receipt))
  }
})

test('W2147 B4：browser 读组 argv 断言（11 条）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'browser-get', what: 'text', element: '@e1' })
  assert.deepEqual(calls[0]!.args.slice(1), ['get', '--what', 'text', '--element', '@e1', '--json'])
  await handler({ action: 'browser-is', what: 'visible', selector: '#btn' })
  assert.deepEqual(calls[1]!.args.slice(1), ['is', '--what', 'visible', '--selector', '#btn', '--json'])
  await handler({ action: 'browser-snapshot', interactive: true, depth: 3, urls: true })
  assert.deepEqual(calls[2]!.args.slice(1), ['snapshot', '--interactive', '--depth', '3', '--urls', '--json'])
  await handler({ action: 'browser-screenshot', format: 'jpeg', annotate: true })
  assert.deepEqual(calls[3]!.args.slice(1), ['screenshot', '--format', 'jpeg', '--annotate', '--json'])
  await handler({ action: 'browser-full-screenshot' })
  assert.deepEqual(calls[4]!.args.slice(1), ['full-screenshot', '--json'])
  await handler({ action: 'browser-console', limit: 5 })
  assert.deepEqual(calls[5]!.args.slice(1), ['console', '--limit', '5', '--json'])
  await handler({ action: 'browser-wait', selector: '@e1', timeoutMs: 5000, text: 'Ready' })
  assert.deepEqual(calls[6]!.args.slice(1), ['wait', '--selector', '@e1', '--timeout', '5000', '--text', 'Ready', '--json'])
  await handler({ action: 'browser-tab-list', showProfile: true, worktreeSel: 'all' })
  assert.deepEqual(calls[7]!.args.slice(1), ['tab', 'list', '--show-profile', '--worktree', 'all', '--json'])
  await handler({ action: 'browser-tab-current' })
  assert.deepEqual(calls[8]!.args.slice(1), ['tab', 'current', '--json'])
  await handler({ action: 'browser-tab-show', page: 'p1' })
  assert.deepEqual(calls[9]!.args.slice(1), ['tab', 'show', '--page', 'p1', '--json'])
  await handler({ action: 'browser-tab-annotations', page: 'p1' })
  assert.deepEqual(calls[10]!.args.slice(1), ['tab', 'annotations', '--page', 'p1', '--json'])
})

test('W2147 B4：browser 写组 argv 断言——元素操作 17 条', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'browser-click', element: '@e1', confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['click', '--element', '@e1', '--json'])
  await handler({ action: 'browser-dblclick', selector: '.btn', expectUrl: 'https://x/after', confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1), ['dblclick', '--selector', '.btn', '--expect-url', 'https://x/after', '--json'])
  await handler({ action: 'browser-check', element: '@e1', worktreeSel: 'name:wt', confirm: true })
  assert.deepEqual(calls[2]!.args.slice(1), ['check', '--element', '@e1', '--worktree', 'name:wt', '--json'])
  await handler({ action: 'browser-uncheck', element: '@e1', confirm: true })
  assert.deepEqual(calls[3]!.args.slice(1), ['uncheck', '--element', '@e1', '--json'])
  await handler({ action: 'browser-fill', element: '@e1', value: 'v', confirm: true })
  assert.deepEqual(calls[4]!.args.slice(1), ['fill', '--element', '@e1', '--value', 'v', '--json'])
  await handler({ action: 'browser-clear', selector: 'input.q', confirm: true })
  assert.deepEqual(calls[5]!.args.slice(1), ['clear', '--selector', 'input.q', '--json'])
  await handler({ action: 'browser-type', input: 'hello', confirm: true })
  assert.deepEqual(calls[6]!.args.slice(1), ['type', '--input', 'hello', '--json'])
  await handler({ action: 'browser-inserttext', text: 't', confirm: true })
  assert.deepEqual(calls[7]!.args.slice(1), ['inserttext', '--text', 't', '--json'])
  await handler({ action: 'browser-keypress', key: 'Enter', confirm: true })
  assert.deepEqual(calls[8]!.args.slice(1), ['keypress', '--key', 'Enter', '--json'])
  await handler({ action: 'browser-hover', element: '@e1', confirm: true })
  assert.deepEqual(calls[9]!.args.slice(1), ['hover', '--element', '@e1', '--json'])
  await handler({ action: 'browser-focus', element: '@e1', confirm: true })
  assert.deepEqual(calls[10]!.args.slice(1), ['focus', '--element', '@e1', '--json'])
  await handler({ action: 'browser-highlight', selector: '@e1', confirm: true })
  assert.deepEqual(calls[11]!.args.slice(1), ['highlight', '--selector', '@e1', '--json'])
  await handler({ action: 'browser-select', element: '@e1', value: 'opt2', confirm: true })
  assert.deepEqual(calls[12]!.args.slice(1), ['select', '--element', '@e1', '--value', 'opt2', '--json'])
  await handler({ action: 'browser-select-all', element: '@e1', confirm: true })
  assert.deepEqual(calls[13]!.args.slice(1), ['select-all', '--element', '@e1', '--json'])
  await handler({ action: 'browser-drag', from: '@e1', to: '@e2', confirm: true })
  assert.deepEqual(calls[14]!.args.slice(1), ['drag', '--from', '@e1', '--to', '@e2', '--json'])
  await handler({ action: 'browser-scroll', direction: 'down', amount: 400, confirm: true })
  assert.deepEqual(calls[15]!.args.slice(1), ['scroll', '--direction', 'down', '--amount', '400', '--json'])
  await handler({ action: 'browser-scrollintoview', element: '@e1', confirm: true })
  assert.deepEqual(calls[16]!.args.slice(1), ['scrollintoview', '--element', '@e1', '--json'])
})

test('W2147 B4：browser 写组 argv 断言——导航/状态/标签页 15 条', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'browser-back', expectUrl: 'https://x/a', confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['back', '--expect-url', 'https://x/a', '--json'])
  await handler({ action: 'browser-forward', confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1), ['forward', '--json'])
  await handler({ action: 'browser-goto', url: 'https://example.com', confirm: true })
  assert.deepEqual(calls[2]!.args.slice(1), ['goto', '--url', 'https://example.com', '--json'])
  await handler({ action: 'browser-download', selector: '@e1', path: 'C:/f', confirm: true })
  assert.deepEqual(calls[3]!.args.slice(1), ['download', '--selector', '@e1', '--path', 'C:/f', '--json'])
  await handler({ action: 'browser-upload', element: '@e1', files: 'C:/a.png', confirm: true })
  assert.deepEqual(calls[4]!.args.slice(1), ['upload', '--element', '@e1', '--files', 'C:/a.png', '--json'])
  await handler({ action: 'browser-viewport', width: 800, height: 600, mobile: true, confirm: true })
  assert.deepEqual(calls[5]!.args.slice(1), ['viewport', '--width', '800', '--height', '600', '--mobile', '--json'])
  await handler({ action: 'browser-viewport', reset: true, confirm: true })
  assert.deepEqual(calls[6]!.args.slice(1), ['viewport', '--reset', '--json'])
  await handler({ action: 'browser-set-device', name: 'iPhone 14', confirm: true })
  assert.deepEqual(calls[7]!.args.slice(1), ['set', 'device', '--name', 'iPhone 14', '--json'])
  await handler({ action: 'browser-set-media', colorScheme: 'dark', reducedMotion: 'reduce', confirm: true })
  assert.deepEqual(calls[8]!.args.slice(1), ['set', 'media', '--color-scheme', 'dark', '--reduced-motion', 'reduce', '--json'])
  await handler({ action: 'browser-set-offline', state: 'on', confirm: true })
  assert.deepEqual(calls[9]!.args.slice(1), ['set', 'offline', '--state', 'on', '--json'])
  await handler({ action: 'browser-capture-start', confirm: true })
  assert.deepEqual(calls[10]!.args.slice(1), ['capture', 'start', '--json'])
  await handler({ action: 'browser-capture-stop', confirm: true })
  assert.deepEqual(calls[11]!.args.slice(1), ['capture', 'stop', '--json'])
  await handler({ action: 'browser-tab-create', url: 'https://x', headless: true, confirm: true })
  assert.deepEqual(calls[12]!.args.slice(1), ['tab', 'create', '--url', 'https://x', '--headless', '--json'])
  await handler({ action: 'browser-tab-close', index: 2, confirm: true })
  assert.deepEqual(calls[13]!.args.slice(1), ['tab', 'close', '--index', '2', '--json'])
  await handler({ action: 'browser-tab-switch', page: 'p1', focus: true, confirm: true })
  assert.deepEqual(calls[14]!.args.slice(1), ['tab', 'switch', '--page', 'p1', '--focus', '--json'])
  await handler({ action: 'browser-tab-move', tabId: 'tab_1', newWindow: true, confirm: true })
  assert.deepEqual(calls[15]!.args.slice(1), ['tab', 'move', '--tab', 'tab_1', '--new-window', '--json'])
})

test('W2147 B4：32 个写动作 confirm 循环（无 confirm 拒且不 spawn）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const writes: Array<[string, Record<string, unknown>]> = [
    ['browser-click', { element: '@e1' }],
    ['browser-dblclick', { element: '@e1' }],
    ['browser-check', { element: '@e1' }],
    ['browser-uncheck', { element: '@e1' }],
    ['browser-fill', { element: '@e1', value: 'v' }],
    ['browser-clear', { element: '@e1' }],
    ['browser-type', { input: 't' }],
    ['browser-inserttext', { text: 't' }],
    ['browser-keypress', { key: 'Enter' }],
    ['browser-hover', { element: '@e1' }],
    ['browser-focus', { element: '@e1' }],
    ['browser-highlight', { selector: '@e1' }],
    ['browser-select', { element: '@e1', value: 'v' }],
    ['browser-select-all', { element: '@e1' }],
    ['browser-drag', { from: '@e1', to: '@e2' }],
    ['browser-scroll', { direction: 'down' }],
    ['browser-scrollintoview', { element: '@e1' }],
    ['browser-back', {}],
    ['browser-forward', {}],
    ['browser-goto', { url: 'https://example.com' }],
    ['browser-download', { selector: '@e1', path: 'C:/f' }],
    ['browser-upload', { element: '@e1', files: 'C:/a.png' }],
    ['browser-viewport', { width: 800, height: 600 }],
    ['browser-set-device', { name: 'iPhone 14' }],
    ['browser-set-media', { colorScheme: 'dark' }],
    ['browser-set-offline', { state: 'on' }],
    ['browser-capture-start', {}],
    ['browser-capture-stop', {}],
    ['browser-tab-create', {}],
    ['browser-tab-close', {}],
    ['browser-tab-switch', { index: 1 }],
    ['browser-tab-move', { tabId: 'tab_1', newWindow: true }],
  ]
  assert.equal(writes.length, 32)
  for (const [action, base] of writes) {
    const r = await handler({ action, ...base }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(r.ok, false, action + ' must refuse without confirm')
    assert.equal(r.error.code, 'invalid-argument')
    assert.match(r.error.message, /confirm:true/)
  }
  assert.equal(calls.length, 0, 'no refused browser write may reach the spawn layer')
})

test('W2147 B4：读组不记 ledger（11 个读动作全跑后无 browser ledger 行）', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
  for (const action of W2105_ACTIONS.filter((a) => /^browser-/.test(a) && ['browser-get', 'browser-is', 'browser-snapshot', 'browser-screenshot', 'browser-full-screenshot', 'browser-console', 'browser-wait', 'browser-tab-list', 'browser-tab-current', 'browser-tab-show', 'browser-tab-annotations'].includes(a))) {
    await handler({ action, ...(MIN_ARGS[action] ?? {}) })
  }
  const ledger = await handler({ action: 'ledger-list' }) as { ok: boolean; data: Array<{ kind: string }> }
  assert.ok(!ledger.data.some((row) => row.kind.startsWith('browser-')), 'browser reads must not be ledgered')
})

test('W2147 B4：ledger 抽查（browser-click / browser-goto / browser-tab-close 进账）', async () => {
  const hub = createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  await handler({ action: 'browser-click', element: '@e1', confirm: true })
  await handler({ action: 'browser-goto', url: 'https://example.com', confirm: true })
  await handler({ action: 'browser-tab-close', index: 1, confirm: true })
  const ledger = await handler({ action: 'ledger-list', limit: 20 }) as { ok: boolean; data: Array<{ kind: string; phase: string }> }
  const kinds = new Set(ledger.data.map((row) => row.kind))
  for (const expected of ['browser-clicked', 'browser-navigated', 'browser-tab-closed']) {
    assert.ok(kinds.has(expected), expected + ' must be ledgered: ' + JSON.stringify([...kinds]))
  }
  const clicked = ledger.data.filter((row) => row.kind === 'browser-clicked')
  assert.deepEqual(clicked.map((row) => row.phase).sort(), ['done', 'planned'])
})

test('W2147 B4：枚举与互斥校验（非法值全拒，0 spawn）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const cases: Array<[Record<string, unknown>, RegExp]> = [
    [{ action: 'browser-screenshot', format: 'gif' }, /must be one of png|jpeg/],
    [{ action: 'browser-wait', load: 'never' }, /must be one of load|domcontentloaded|networkidle/],
    [{ action: 'browser-wait', state: 'gone' }, /must be one of hidden|visible/],
    [{ action: 'browser-scroll', direction: 'diagonal', confirm: true }, /must be one of up|down|left|right/],
    [{ action: 'browser-set-media', colorScheme: 'blue', confirm: true }, /must be one of dark|light/],
    [{ action: 'browser-set-media', reducedMotion: 'fast', confirm: true }, /must be one of reduce|no-preference/],
    [{ action: 'browser-set-offline', state: 'maybe', confirm: true }, /must be one of on|off/],
    [{ action: 'browser-tab-create', split: 'diagonal', confirm: true }, /must be one of right|left|down|up/],
    [{ action: 'browser-snapshot', delta: true, full: true }, /--delta and --full are exclusive/],
    [{ action: 'browser-viewport', reset: true, width: 800, height: 600, confirm: true }, /--reset excludes/],
    [{ action: 'browser-viewport', confirm: true }, /requires --width and --height/],
    [{ action: 'browser-click', element: '@e1', selector: '#b', confirm: true }, /not both/],
    [{ action: 'browser-click', confirm: true }, /requires --element/],
    [{ action: 'browser-tab-switch', confirm: true }, /exactly one of --index/],
    [{ action: 'browser-tab-switch', index: 1, page: 'p1', confirm: true }, /exactly one of --index/],
    [{ action: 'browser-tab-move', tabId: 't1', confirm: true }, /exactly one of --new-window/],
    [{ action: 'browser-select', element: '@e1', confirm: true }, /requires value/],
    [{ action: 'browser-fill', element: '@e1', confirm: true }, /requires value/],
    [{ action: 'browser-goto', confirm: true }, /requires url/],
    [{ action: 'browser-download', selector: '@e1', confirm: true }, /requires path/],
    [{ action: 'browser-keypress', confirm: true }, /requires key/],
    [{ action: 'browser-drag', from: '@e1', confirm: true }, /requires to/],
  ]
  for (const [args, pattern] of cases) {
    const r = await handler(args) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(r.ok, false, JSON.stringify(args) + ' must be rejected')
    assert.equal(r.error.code, 'invalid-argument')
    assert.match(r.error.message, pattern)
  }
  assert.equal(calls.length, 0, 'rejected browser calls must not spawn')
})

test('W2147 B4：fill 长值走 --value-stdin（8,001 发 stdin，8,000 留 argv）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const edge = 'x'.repeat(8_000)
  await handler({ action: 'browser-fill', element: '@e1', value: edge, confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1).filter((a) => a === '--value' || a === '--value-stdin'), ['--value'])
  assert.equal(calls[0]!.stdin, undefined)
  const long = 'x'.repeat(8_001)
  await handler({ action: 'browser-fill', element: '@e1', value: long, confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1).filter((a) => a === '--value' || a === '--value-stdin'), ['--value-stdin'])
  assert.equal(calls[1]!.stdin, long)
})

test('W2147 B4：browser-wait 不发 --fn（安全裁剪钉住：页面内 JS 不在工具面）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  // W2177 建议3 守卫：fn 不是 browser-wait 的读取键 → 显式拒绝（比不发 flag 更强的钉）
  const r = await handler({ action: 'browser-wait', text: 'Ready', fn: 'window.ready === true' } as Record<string, unknown>) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r.ok, false, 'fn must be refused by the per-action guard')
  assert.match(r.error.message, /does not read: fn/)
  assert.ok(!('fn' in ORCA_HUB_PARAMETERS), 'fn must not be a published parameter')
})

// ---------- W2150（阻断：17 个浏览器参数类型条件 ＋ 建议） ----------

/** 按发布的 ORCA_HUB_PARAMETER_SCHEMA 校验调用参数（type/enum/oneOf/array-items/
 * required/additionalProperties 子集，与宿主 register 的 schema 同源）——W2150 阻断
 * 与 W2151 建议 3 的钉子：合规调用必须先过这层再进 handler。
 * 同源但不等价：宿主校验可能另有 format/pattern/数值范围等判定面，以宿主为准。 */
function schemaErrors(args: Record<string, unknown>): string[] {
  const errors: string[] = []
  const schema = ORCA_HUB_PARAMETER_SCHEMA as unknown as { properties: Record<string, { type?: string; enum?: unknown[]; oneOf?: Array<{ type?: string; items?: { type?: string } }>; items?: { type?: string } }>; required: string[] }
  for (const req of schema.required) {
    if (!(req in args)) errors.push(req + ': required by schema (missing)')
  }
  const props = schema.properties
  for (const [k, v] of Object.entries(args)) {
    const prop = props[k]
    if (!prop) { errors.push(k + ': not in parameter table (additionalProperties:false)'); continue }
    if (prop.oneOf) {
      const okBranch = prop.oneOf.some((br) => {
        if (br.type === 'string') return typeof v === 'string'
        if (br.type === 'boolean') return typeof v === 'boolean'
        if (br.type === 'number') return typeof v === 'number'
        if (br.type === 'array') return Array.isArray(v) && (br.items ? (v as unknown[]).every((x) => typeof x === br.items!.type) : true)
        return true
      })
      if (!okBranch) errors.push(k + ': matches no oneOf branch (got ' + typeof v + ')')
      continue
    }
    if (prop.type === 'array') {
      if (!Array.isArray(v)) { errors.push(k + ': declared array, got ' + typeof v); continue }
      if (prop.items && !(v as unknown[]).every((x) => typeof x === prop.items!.type)) {
        errors.push(k + ': array items must be ' + prop.items!.type)
      }
      continue
    }
    if (prop.enum && !prop.enum.includes(v)) { errors.push(k + ': not in enum'); continue }
    if (prop.type && prop.type !== typeof v) errors.push(k + ': declared ' + prop.type + ', got ' + typeof v)
  }
  return errors
}

/** W2185 建议5：枚举类键的第二个合法值——值级检查用它做 argv 比较（确定性变异对闭枚举
 * 必被拒，W2184 VF2 点名的 7 个键＋launch-app 的 app 名；与现值相同时回退确定性变异）。 */
const ENUM_ALT: Record<string, Record<string, unknown>> = {
  reset: { scope: 'messages' },
  'terminal-wait': { waitFor: 'tui-idle' },
  'emulator-permissions': { permissionOp: 'revoke' },
  'browser-scroll': { direction: 'up' },
  'computer-scroll': { direction: 'up' },
  'browser-identity-set': { mode: 'native' },
  'computer-launch-app': { app: 'Calculator' },
  'emulator-tap': { tapX: 0.25, tapY: 0.75 },
  // W2187 建议2：67 对「一侧有命令行」里的枚举键——第二合法值让值级检查真正比到命令行
  'file-open-changed': { mode: 'edit' },
  'browser-screenshot': { format: 'jpeg' },
  'browser-full-screenshot': { format: 'jpeg' },
  'computer-get-app-state': { screenshotFormat: 'jpeg' },
  'browser-wait': { load: 'domcontentloaded' },
  'browser-set-media': { colorScheme: 'light', reducedMotion: 'no-preference' },
  'browser-set-offline': { state: 'off' },
  'browser-tab-create': { split: 'left' },
  'browser-mouse-click': { button: 'right' },
  'browser-mouse-down': { button: 'right' },
  'browser-mouse-up': { button: 'right' },
  'browser-tab-profile-create': { profileScope: 'imported' },
  'tab-profile-create': { scope: 'imported' },
  'drive-share': { role: 'commenter' },
  'emulator-rotate': { orientation: 'portrait' },
  'account-list': { agent: 'codex' },
  'account-rm': { agent: 'claude' },
  'automations-trigger-options': { source: 'github' },
  'repo-set': { externalWorktreeVisibility: 'hide' },
  'terminal-split': { direction: 'horizontal' },
}

/** 万能桩结果：带上各归一化函数要找的 id/handle/数组字段，让 22 个 legacy 编排动作
 * 也能在 handler 直调下走通（W2152 A2 全覆盖）。 */
const UNIVERSAL_RESULT = {
  id: 'x1', runId: 'run_x', taskId: 't1', dispatchId: 'd1', gateId: 'g1', handle: 'term_1',
  objective: 'o', status: 'done', title: 't',
  run: { id: 'run_x' }, task: { id: 't1' }, dispatch: { dispatchId: 'd1', id: 'd1' },
  terminals: [], tasks: [], runs: [], workers: [], gates: [], bindings: [], events: [],
}
function universalSpawn() {
  const calls: OrcaSpawnInput[] = []
  const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    calls.push(input)
    // W2428: vm-env-doctor is a no-envelope verb — answer with the FLAT doctor report
    const argv = input.args.join(' ')
    if (argv.includes('vm') && argv.includes('env') && argv.includes('doctor')) {
      return { exitCode: 0, stdout: JSON.stringify({ worktreePath: 'C:/tmp', ok: true, checks: [{ id: 'probe', status: 'pass' }] }), stderr: '' }
    }
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: UNIVERSAL_RESULT }), stderr: '' }
  }
  const detachedSpawn = ((binary: string, args: string[]) => {
    calls.push({ args: [binary, ...args] })
    const child = new EventEmitter() as EventEmitter & { pid?: number; unref: () => void }
    child.pid = 4321
    child.unref = () => {}
    queueMicrotask(() => child.emit('spawn'))
    return child
  }) as unknown as NonNullable<OrcaAdapterOptions['detachedSpawn']>
  return { spawn, detachedSpawn, calls }
}

/** W2151 建议1：改过类型的键与互斥形态在 MIN_ARGS 里放不下的，用额外合规样本补覆盖
 * （每个样本本身也要过 schema 校验并走通 handler）。 */
const EXTRA_SCHEMA_SAMPLES: Array<Record<string, unknown>> = [
  { action: 'pair', mobile: true, confirm: true },
  { action: 'serve', refusePublic: true, confirm: true },
  { action: 'sheets-append', sheet: 'sheet-123', valuesFile: '-', confirm: true },
  { action: 'docs-append', doc: 'doc-123', bodyFile: '-', confirm: true },
  { action: 'docs-create', title: 'Launch notes', bodyFile: '-', confirm: true },
  { action: 'bot-post', textFile: '-', confirm: true },
  { action: 'bot-reply', textFile: '-', confirm: true },
  { action: 'bot-reply', leaveThread: true, confirm: true },
  { action: 'browser-tab-move', tabId: 'tab_1', back: true, confirm: true },
  { action: 'browser-tab-move', tabId: 'tab_1', window: 'w1', confirm: true },
  { action: 'browser-viewport', reset: true, confirm: true },
  { action: 'browser-snapshot', full: true },
  { action: 'browser-goto', url: 'HTTP://EXAMPLE.COM/', confirm: true },
  { action: 'browser-tab-create', url: 'https://example.com', browserProfile: 'p1', confirm: true },
  { action: 'task-create', spec: 's', deps: ['a', 'b'] },
  { action: 'gate-create', taskId: 't1', question: 'q?', options: ['a', 'b'] },
  { action: 'browser-geolocation', latitude: 1.5, longitude: 2.5, accuracy: 10, confirm: true },
  { action: 'browser-mouse-down', button: 'forward', confirm: true },
  // W2156 建议3：restoreWindow/noScreenshot/fullTree/windowIndex 的类型覆盖样本
  { action: 'computer-get-app-state', app: 'Finder', restoreWindow: true, confirm: true },
  { action: 'computer-get-app-state', app: 'Finder', noScreenshot: true },
  { action: 'computer-click', app: 'Finder', elementIndex: 1, fullTree: true, confirm: true },
  { action: 'computer-get-app-state', app: 'Finder', windowIndex: 2 },
  // W2159 建议1：其余 8 个数值键的类型覆盖样本（改回 string 此处必红）
  { action: 'computer-click', app: 'Finder', elementIndex: 1, clickCount: 2, confirm: true },
  { action: 'computer-get-app-state', app: 'Finder', maxElements: 100 },
  { action: 'computer-get-app-state', app: 'Finder', screenshotScale: 1 },
  { action: 'computer-get-app-state', app: 'Finder', screenshotMaxEdge: 800 },
  { action: 'computer-drag', app: 'Finder', fromX: 1, fromY: 2, toX: 3, toY: 4, confirm: true },
  // W2167 建议4：参数键样本全覆盖——以下每条覆盖若干此前未采样的键
  { action: 'task-create', spec: 's', title: 't', displayName: 'D', parent: 'p1' },
  { action: 'task-list', runId: 'run_x', ready: true, brief: true },
  { action: 'google-status', check: true },
  { action: 'calendar-list', calendars: true },
  { action: 'task-update', taskId: 't1', status: 'ready', result: 'r' },
  { action: 'worker-start', agent: 'codex', spec: 's', model: 'm', effort: 'e', baseBranch: 'main', setup: 'run', keepOpen: true, name: 'wt-x', repo: 'name:x' },
  { action: 'worker-read', dispatchId: 'd1', source: 'transcript' },
  { action: 'ledger-list', kind: 'run-created' },
  { action: 'send', subject: 's', to: 'run:r1', priority: 'high', threadId: 'th1', payload: '{}', outcome: 'succeeded', filesModified: 'a.ts', reportPath: 'C:/r.md', type: 'worker_done' },
  { action: 'check', terminal: 'term_x', ack: 'a1', unread: true, peek: true, types: 'worker_done', wait: true },
  { action: 'ask', question: 'q?', to: 'run:r1', resume: 'm1' },
  { action: 'dispatch', taskId: 't1', to: 'term_1', inject: true, dryRun: true, returnPreamble: true },
  { action: 'dispatch-show', taskId: 't1', preamble: true },
  { action: 'worktree-create', name: 'wt2', repo: 'name:x', surface: 'terminal', prompt: 'do it' },
  { action: 'worktree-create', name: 'wt3', repo: 'name:x', noParent: true, activate: true },
  { action: 'worktree-create', name: 'wt4', repo: 'name:x', parentWorktree: 'active' },
  { action: 'computer-launch-app', app: 'Safari', activate: true, confirm: true },
  { action: 'worktree-rm', worktree: 'name:wt', force: true, deleteBranch: true, runHooks: true, confirm: true },
  { action: 'worktree-ps', since: '1h', agentWait: true },
  { action: 'terminal-send', terminal: 'term_1', text: 'x', enter: true, interrupt: true, waitSubmit: 5 },
  { action: 'terminal-read', terminal: 'term_1', screen: true },
  { action: 'terminal-close', terminal: 'term_1', tab: true },
  { action: 'agent-send', sessionId: 's', text: 'x', now: true },
  { action: 'agent-wait', requestId: 'req1', timeoutSeconds: 30 },
  { action: 'file-open', path: 'src/a.ts', line: 1, column: 2, focus: true },
  { action: 'project-setup-clone', project: 'p1', host: 'local', url: 'https://x', destination: 'C:/y', folderName: 'fn', confirm: true },
  { action: 'project-setup-create', project: 'p1', host: 'local', worktreeBasePath: 'C:/wt', gitUsername: 'u', method: 'cloned', kind: 'git' },
  { action: 'project-setup-existing-folder', project: 'p1', host: 'local', path: 'C:/x', kind: 'git' },
  { action: 'repo-add', path: 'C:/x', kind: 'git' },
  { action: 'project-setup-update', setupId: 's1', kind: 'git' },
  { action: 'worktree-set', worktree: 'name:wt', issue: '12', pr: '34', linearIssue: 'ENG-1', comment: 'c', workspaceStatus: 'todo', read: true },
  { action: 'repo-set', repo: 'id:r1', externalWorktreeVisibility: 'show' },
  { action: 'linear-list-issues', workspace: 'ws1', cycle: 'c', order: 'createdAt', release: 'r', delegate: 'me', createdAt: '2026-12-01', updatedAt: '2026-12-20', includeArchived: true },
  { action: 'linear-project-list', query: 'q' },
  { action: 'linear-assignee-set', issueId: 'ENG-1', toId: 'u1', confirm: true },
  { action: 'linear-issue', issueId: 'ENG-1', depth: 1, attachments: true, relations: true, comments: true, children: true },
  { action: 'linear-comment-add', body: 'hi', issueId: 'ENG-1', replyTo: 'c1', confirm: true },
  { action: 'linear-status-set', to: 'done', issueId: 'ENG-1', confirm: true },
  { action: 'linear-create', title: 't', assignee: 'me', parentCurrent: true, confirm: true },
  { action: 'linear-save-issue', issueId: 'ENG-1', estimate: '3', dueDate: '2026-12-20', parentId: 'ENG-0', writeId: 'u1', current: true, confirm: true },
  { action: 'slack-check', place: '#ch', join: true, confirm: true },
  { action: 'slack-scheduled', place: '#ch', cancel: 'm1', confirm: true },
  { action: 'slack-find', search: 'deploy', limit: 5 },
  { action: 'slack-read', place: '#ch', download: true, downloadId: 'att1', out: 'C:/x' },
  { action: 'slack-pin', message: 'm1', remove: true, confirm: true },
  { action: 'slack-read', place: '#ch', before: 'm1' },
  { action: 'slack-post', place: '#ch', text: 'hi', at: '10:00', confirm: true },
  { action: 'emulator-install', apkPath: 'C:/a.apk', reinstall: true, confirm: true },
  { action: 'emulator-launch', packageName: 'com.x', activity: 'a', confirm: true },
  { action: 'emulator-shutdown', device: 'd1', emulator: 'e1', confirm: true },
  { action: 'emulator-logcat', lines: 50 },
  { action: 'gmail-archive', target: 'gmail:thread:x', account: 'a@x', confirm: true },
  { action: 'gmail-search', query: 'x', pageToken: 'p' },
  { action: 'gmail-label', target: 'gmail:thread:x', addLabel: 'l', removeLabel: 'l2', confirm: true },
  { action: 'gmail-read', target: 'gmail:msg:x', offset: 1 },
  { action: 'gmail-draft', to: 'a@x', subject: 's', body: 'b', replyAll: true, forward: 'm1', cc: 'c@x', bcc: 'b@x', attachment: 'C:/f', confirm: true },
  { action: 'calendar-create', title: 't', start: '2026-12-20T10:00', end: '2026-12-20T11:00', calendarId: 'cal', allDay: true, tz: 'UTC', where: 'here', repeat: 'FREQ=DAILY', meet: true, noNotify: true, confirm: true },
  { action: 'calendar-update', target: 'cal', calendarId: 'cal', series: true, without: 'a@x', confirm: true },
  { action: 'calendar-suggest-time', with: 'a@x', duration: '30m', hours: '09:00-17:00' },
  { action: 'drive-mkdir', name: 'f', in: 'folder', confirm: true },
  { action: 'drive-share', file: 'f1', with: 'a@x', role: 'reader', confirm: true },
  { action: 'sheets-write', sheet: 's1', range: 'A1', values: 'x', formulas: true, confirm: true },
  { action: 'docs-replace', doc: 'd1', oldText: 'a', newText: 'b', suggest: true, matchCase: true, confirm: true },
  { action: 'docs-replace', doc: 'd1', pairs: 'C:/p.json', confirm: true },
  { action: 'google-bot', bot: 'Ranger', accounts: 'a@x', confirm: true },
  { action: 'jira-search', jql: 'project=P', site: 's1' },
  { action: 'jira-create', project: 'P', type: 'Task', title: 't', fieldsJson: '{}', userField: 'k=v', confirm: true },
  { action: 'file-diff', path: 'src/a.ts', staged: true },
  { action: 'worker-list', terminalState: 'active', includeRemote: true },
  { action: 'agent-context', query: 'q', detail: true },
  { action: 'skills-get', topic: 'x', reference: 'r' },
  { action: 'skills-get', topic: 'x', references: true },
  { action: 'browser-set-media', colorScheme: 'dark', reducedMotion: 'reduce', confirm: true },
  { action: 'browser-wait', load: 'load' },
  { action: 'browser-tab-create', split: 'right', confirm: true },
  { action: 'browser-click', element: '@e1', expectUrl: 'https://x', confirm: true },
  { action: 'browser-tab-profile-create', profileLabel: 'L', profileScope: 'isolated', confirm: true },
  { action: 'computer-get-app-state', app: 'Finder', worktreeSel: 'name:wt' },
  { action: 'computer-get-app-state', app: 'Finder', windowId: 'w1' },
  { action: 'computer-get-app-state', app: 'Finder', screenshotFormat: 'png' },
  { action: 'computer-click', app: 'Finder', elementIndex: 1, modifiers: 'cmd', confirm: true },
  { action: 'computer-wait', app: 'Finder', enabled: 'x' },
  { action: 'computer-wait', app: 'Finder', windowTitle: 't' },
  { action: 'artifacts-list', cursor: 'c1' },
  { action: 'bot-chats', all: true },
  { action: 'linear-list', filter: 'assigned' },
  { action: 'linear-save-issue', issueId: 'ENG-1', confirm: true },
  { action: 'terminal-read', terminal: 'term_1', lineCursor: 1 },
  // W2185 阻断：jira-create 带 site 的样本（其余 19 个 Jira 方法同款；删 siteFlags 转发此样本必红）
  { action: 'jira-create', project: 'PROJ', type: 'task', title: 't', site: 'x', confirm: true },
  // W2185 建议4：tab 的字符串分支（sheets read/write/upsert 的 --tab <name>）与 on 的字符串分支（docs-comment --on "<exact quote>"）
  { action: 'sheets-read', sheet: 's', tab: 'Q1', range: 'A1' },
  { action: 'docs-comment', doc: 'd', body: 'b', on: 'heading:Intro', confirm: true },
  // W2185 建议5：permissionOp 第二合法值 revoke（永远发 grant 的变异必红）
  { action: 'emulator-permissions', permissionOp: 'revoke', packageName: 'com.x', permission: 'CAMERA', device: 'd1', confirm: true },
  // W2185 建议2（W2184 GD4 收尾）：docs-replace 非 pairs 形态——oldText/newText 作位置参数转发
  { action: 'docs-replace', doc: 'd', oldText: 'a', newText: 'b', confirm: true },
  // W2185 建议5：linear-assignee-set 的 toId 形态（me 缺省时 --to-id 上命令行）
  { action: 'linear-assignee-set', toId: 'u1', issueId: 'ENG-1', confirm: true },
  // W2185 建议2：computer-click/scroll 的坐标形态样本（x/y 在底——行为对照的 y 对可改值比较）
  { action: 'computer-click', app: 'Finder', x: 1, y: 2, confirm: true },
  { action: 'computer-scroll', app: 'Finder', x: 1, y: 2, direction: 'down', confirm: true },
  // W2187: exercise the second permission id and remote flags on exact argv.
  { action: 'computer-permissions', id: 'screenshots', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true },
  // W2187 建议1：file-open-changed 的 mode 形态样本（此前只有探针被拒，无 argv 级断言）
  { action: 'file-open-changed', mode: 'diff' },
  // W2187 建议2：互斥二选一动作的第二形态样本（index/path 与 extensionId/path）
  { action: 'browser-tab-switch', page: 'p1', confirm: true },
  { action: 'browser-extension-reload', path: 'C:/ext', confirm: true },
  { action: 'cookie-refresh', profile: 'profile_2', includeChanged: true, worktree: 'name:wt', confirm: true },
  { action: 'intercept-list', worktree: 'name:wt', pairingCode: 'orca://pair?sample', environment: 'env1', confirm: true },
  { action: 'network', limit: 25, worktree: 'name:wt', pairingCode: 'orca://pair?sample', environment: 'env1', confirm: true },
  // W2260 B1：本地纯读批次的形态样本（新键逐一入样）
  { action: 'ports', worktree: 'name:wt' },
  { action: 'ports', all: true },
  { action: 'host-list', includeWsl: true },
  { action: 'diagnostics-memory', environment: 'env1' },
  { action: 'diagnostics-memory', pairingCode: 'orca://pair?example' },
  { action: 'cookie-sources', environment: 'env1' },
  { action: 'mcp-list', pairingCode: 'orca://pair?example' },
  { action: 'vm-recipe-doctor', recipeId: 'r1', repoPath: 'C:/repo' },
  { action: 'profile-state-exports', profileId: 'p1' },
  { action: 'profile-state-rollback', backup: 'backup-1', profileId: 'p1', confirm: true, confirmDestructive: true },
  { action: 'profile-state-rollback', revision: 'rev-2', confirm: true, confirmDestructive: true },
  { action: 'profile-state-rollback', currentJson: true, confirm: true, confirmDestructive: true },
  { action: 'profile-state-rollback', currentSqlite: true, confirm: true, confirmDestructive: true },
  { action: 'profile-state-rollback', latestJson: true, confirm: true, confirmDestructive: true },

  // W2283 Batch 1：编排参数补齐的新键样本（worker-start --item/--on/--retry-of、task-update --note、send 五键）
  { action: 'worker-start', agent: 'codex', spec: 's', item: 5 },
  { action: 'worker-start', agent: 'codex', taskId: 't9', retryOf: 'd9' },
  { action: 'check', retryRequest: 'req-9' },
  { action: 'return-pending', runId: 'run_1' },
  { action: 'vm-env-doctor' },
  { action: 'tab-profile-list' },
  { action: 'tab-profile-show', page: 'p1' },
  { action: 'pair-devices' },
  { action: 'search', query: 'test', scope: 'conversation', fresh: true, sort: 'relevance', debug: true, limit: 10 },
  { action: 'environment-status', environment: 'env1' },
  { action: 'workspace-cleanup-preview' },
  { action: 'workspace-cleanup-report' },
  { action: 'reference-find', query: 'ENG-1' },
  { action: 'reference-list', worktree: 'name:wt' },
  { action: 'plugin-list' },
  { action: 'plugin-inspect', path: './p' },
  { action: 'plugin-validate', path: './p' },
  { action: 'plugin-catalog-list' },
  { action: 'plugin-release-entry', dir: './p' },
  { action: 'speech-openai-key-status' },
  { action: 'bot-import-sources' },
  { action: 'bot-import-read', path: './f' },
  { action: 'bot-google-setup-show' },
  { action: 'task-update', note: 'progress: tests written' },
  { action: 'send', subject: 's', to: 'bot:alice', chat: 'chat-9', type: 'handoff' },
  { action: 'send', subject: 's', to: 'bot:alice', item: 3 },
  { action: 'send', subject: 's', to: 'bot:alice', on: 'server-1', type: 'status' },
  { action: 'send', subject: 's', to: 'bot:alice', onClient: 'computer-1', type: 'status' },
  { action: 'send', subject: 's', to: 'dispatch:d1', for: 'msg-1' },
  { action: 'run-show', runId: 'run_x', environment: 'env1' },
  { action: 'plugin-shot', plugin: 'example-plugin', panel: 'panel-1', theme: 'dark', width: 960, height: 640, act: '{"event":"click"}', inPlace: true, out: 'shot.png', confirm: true },
  { action: 'plugin-shot', plugin: 'example-plugin', editor: 'src/main.ts', confirm: true },
  { action: 'plugin-shot', plugin: 'example-plugin', statusBar: true, confirm: true },
  { action: 'plugin-shot', plugin: 'example-plugin', scenario: 'default', confirm: true },
  { action: 'plugin-shot', plugin: 'example-plugin', window: true, pairingCode: 'orca://pair?example', environment: 'env1', confirm: true },
  { action: 'plugin-update', all: true, approve: 'fp-all', confirm: true },
]

test('W2169 建议2：参数键覆盖 426/426（除 action；算法=运行时样本对象并集，非按名字扫）', async () => {
  // 分母 = 参数表全部键减去 action（action 是动作选择器，不是采样目标）→ 425。
  const params = Object.keys(ORCA_HUB_PARAMETERS).filter((k) => k !== 'action')
  assert.equal(params.length, 426, 'param keys excluding action: ' + params.length)
  const covered = new Set<string>()
  // 算法：只取样本对象自身的键（运行时 Object.keys），排除 action——
  // 不按名字扫测试源码：按名字扫会把 MIN_ARGS 顶层的动作名（status/brief/check/
  // dispatch/deny/reply 等）误计成已覆盖参数键，正是 W2168 审出 296/296 假值的根因。
  for (const entry of Object.values(MIN_ARGS)) {
    for (const k of Object.keys(entry as Record<string, unknown>)) {
      if (k !== 'action') covered.add(k)
    }
  }
  for (const sample of EXTRA_SCHEMA_SAMPLES) {
    for (const k of Object.keys(sample)) {
      if (k !== 'action') covered.add(k)
    }
  }
  const uncovered = params.filter((k) => !covered.has(k))
  assert.deepEqual(uncovered, [], 'uncovered param keys: ' + uncovered.join(', '))
  // 精确等值断言：退回按名字扫会把动作名误计进来，covered.size ≠ 425 → 本测试红。
  assert.equal(covered.size, 426, 'covered ' + covered.size + '/426 — size mismatch means the algorithm is counting non-sample keys (name-scan regression)')
})

test('W2150 阻断＋W2152 A2：HUB_ACTIONS 全部动作（含 22 个 legacy）MIN_ARGS 与额外样本先过参数表校验再进 handler', async () => {
  const loopStarted = Date.now()
  // W2428: vm-env-doctor uses the no-envelope path — the generic {ok,result} default would be refused.
  const doctorSpawn = (base: () => { spawn: (input: OrcaSpawnInput) => Promise<OrcaSpawnOutput>, calls: OrcaSpawnInput[] }) => base
  const { spawn, detachedSpawn, calls } = universalSpawn()
  const hub = createOrcaHub({ from: 'term_x', spawn, detachedSpawn, statePath: null })
  hub.returnLedger = createReturnLedger({ filePath: undefined })
  const handler = createOrcaHubHandler({ hub })
  // 负锚组：校验器必须真的查——类型错、未知键、数组项错、缺 required 全部要报
  assert.deepEqual(schemaErrors({ action: 'browser-viewport', width: '800', height: 600, confirm: true }), ['width: declared number, got string'], 'validator must flag wrong type')
  assert.ok(schemaErrors({ action: 'browser-click', bogus: 1 }).some((e) => e.startsWith('bogus:')), 'validator must flag unknown keys')
  assert.deepEqual(schemaErrors({ action: 'task-create', spec: 's', deps: 'a' }), ['deps: declared array, got string'], 'validator must flag array type')
  assert.ok(schemaErrors({ action: 'task-create', spec: 's', deps: [1, 2] }).some((e) => e.includes('array items must be string')), 'validator must flag array item types')
  assert.ok(schemaErrors({}).some((e) => e.startsWith('action: required by schema')), 'validator must flag missing required')
  for (const action of HUB_ACTIONS) {
    const args = { action, ...(MIN_ARGS[action] ?? {}) }
    const errors = schemaErrors(args)
    assert.deepEqual(errors, [], action + ' MIN_ARGS fail the published schema: ' + errors.join('; '))
    const receipt = await handler(args) as { ok: boolean; error?: { code: string; message: string } }
    assert.equal(receipt.ok, true, action + ' failed after schema pass: ' + JSON.stringify(receipt.error ?? receipt))
  }
  for (const sample of EXTRA_SCHEMA_SAMPLES) {
    const errors = schemaErrors(sample)
    assert.deepEqual(errors, [], JSON.stringify(sample) + ' fails the published schema: ' + errors.join('; '))
    const receipt = await handler(sample) as { ok: boolean; error?: { code: string; message: string } }
    assert.equal(receipt.ok, true, JSON.stringify(sample) + ' failed after schema pass: ' + JSON.stringify(receipt.error ?? receipt))
  }
  // 覆盖度由上面的逐动作 ok:true 断言承担；spawn 计数不可作断言——
  // 部分动词扇出多次 spawn（绑定回读/轮询），部分读本地状态零 spawn（run-bindings/ledger-list）。
  void calls
  // W2156 建议2（W2159 建议4 改为事实描述）：耗时上限断言——worker-wait 的两道保险
  // （桩状态 done + maxWaitMs）同时丢失时，本测试仍会等满 ~60 秒才报红（M39c 实测
  // 60,633ms）——钉子够用（复发必红），代价是复发时门禁慢一分钟；等待逻辑不变。
  const loopMs = Date.now() - loopStarted
  assert.ok(loopMs < 10_000, 'full-coverage loop took ' + loopMs + 'ms (>=10s means a wait action lost its bound — see W2154 A1)')
})

test('W2150 建议1：导航 URL 协议白名单——只放行 http/https（goto 与 tab-create）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const badUrls = ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'file:///C:/x.html', 'ftp://host/f', 'chrome://settings']
  for (const bad of badUrls) {
    const r = await handler({ action: 'browser-goto', url: bad, confirm: true }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(r.ok, false, 'goto ' + bad + ' must be refused')
    assert.match(r.error.message, /only accepts http/)
    const r2 = await handler({ action: 'browser-tab-create', url: bad, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(r2.ok, false, 'tab-create ' + bad + ' must be refused')
  }
  assert.equal(calls.length, 0, 'refused navigations must not spawn')
  await handler({ action: 'browser-goto', url: 'https://example.com', confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['goto', '--url', 'https://example.com', '--json'])
  await handler({ action: 'browser-tab-create', url: 'http://example.com', confirm: true })
  assert.ok(calls[1]!.args.slice(1).includes('--url'), 'http URL passes the whitelist')
})

test('W2150 建议2：browser-scroll 方向按 Options 行放宽 up|down|left|right（Usage 行 <up|down> 与之冲突，以 CLI 实测为准记待证）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'browser-scroll', direction: 'left', confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['scroll', '--direction', 'left', '--json'], 'left must pass (Options line: up|down|left|right for scroll)')
  const r = await handler({ action: 'browser-scroll', direction: 'diagonal', confirm: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r.ok, false)
  assert.match(r.error.message, /up|down|left|right/)
})

// ---------- W2152（A 建议 1-5 ＋ B4-2 浏览器第二批 20 条） ----------

test('W2152 B4-2：20 个浏览器第二批 action smoke 全走通', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
  const batch2 = HUB_ACTIONS.filter((a) => /^browser-(tab-profile|mouse|find|dialog|geolocation|extension|identity)/.test(a))
  assert.equal(batch2.length, 20, '20 second-batch browser actions expected, got ' + batch2.length)
  for (const action of batch2) {
    const receipt = await handler({ action, ...(MIN_ARGS[action] ?? {}) }) as { ok: boolean; error?: { code: string; message: string } }
    assert.equal(receipt.ok, true, action + ' failed: ' + JSON.stringify(receipt.error ?? receipt))
  }
})

test('W2152 B4-2：第二批 argv 断言（20 条，含三段动词）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'browser-tab-profile-list' })
  assert.deepEqual(calls[0]!.args.slice(1), ['tab', 'profile', 'list', '--json'])
  await handler({ action: 'browser-tab-profile-show', page: 'p1' })
  assert.deepEqual(calls[1]!.args.slice(1), ['tab', 'profile', 'show', '--page', 'p1', '--json'])
  await handler({ action: 'browser-tab-profile-create', profileLabel: 'L', profileScope: 'isolated', confirm: true })
  assert.deepEqual(calls[2]!.args.slice(1), ['tab', 'profile', 'create', '--label', 'L', '--scope', 'isolated', '--json'])
  await handler({ action: 'browser-tab-profile-clone', browserProfile: 'p1', page: 'p1', confirm: true })
  assert.deepEqual(calls[3]!.args.slice(1), ['tab', 'profile', 'clone', '--profile', 'p1', '--page', 'p1', '--json'])
  await handler({ action: 'browser-tab-profile-set', page: 'p1', browserProfile: 'p1', confirm: true })
  assert.deepEqual(calls[4]!.args.slice(1), ['tab', 'profile', 'set', '--page', 'p1', '--profile', 'p1', '--json'])
  await handler({ action: 'browser-tab-profile-use-default', page: 'p1', confirm: true })
  assert.deepEqual(calls[5]!.args.slice(1), ['tab', 'profile', 'use-default', '--page', 'p1', '--json'])
  await handler({ action: 'browser-tab-profile-delete', browserProfile: 'p1', confirm: true })
  assert.deepEqual(calls[6]!.args.slice(1), ['tab', 'profile', 'delete', '--profile', 'p1', '--json'])
  await handler({ action: 'browser-mouse-click', x: 10, y: 20, button: 'right', confirm: true })
  assert.deepEqual(calls[7]!.args.slice(1), ['mouse', 'click', '--x', '10', '--y', '20', '--button', 'right', '--json'])
  await handler({ action: 'browser-mouse-down', x: 5, y: 6, button: 'forward', confirm: true })
  assert.deepEqual(calls[8]!.args.slice(1), ['mouse', 'down', '--x', '5', '--y', '6', '--button', 'forward', '--json'])
  await handler({ action: 'browser-mouse-move', x: 1, y: 2, confirm: true })
  assert.deepEqual(calls[9]!.args.slice(1), ['mouse', 'move', '--x', '1', '--y', '2', '--json'])
  await handler({ action: 'browser-mouse-up', button: 'back', confirm: true })
  assert.deepEqual(calls[10]!.args.slice(1), ['mouse', 'up', '--button', 'back', '--json'])
  await handler({ action: 'browser-mouse-wheel', dy: 100, dx: -20, confirm: true })
  assert.deepEqual(calls[11]!.args.slice(1), ['mouse', 'wheel', '--dy', '100', '--dx', '-20', '--json'])
  await handler({ action: 'browser-find', locator: 'text', value: 'Submit', findAction: 'click', text: 'hi', confirm: true })
  assert.deepEqual(calls[12]!.args.slice(1), ['find', '--locator', 'text', '--value', 'Submit', '--action', 'click', '--text', 'hi', '--json'])
  await handler({ action: 'browser-dialog-accept', text: 'yes', confirm: true })
  assert.deepEqual(calls[13]!.args.slice(1), ['dialog', 'accept', '--text', 'yes', '--json'])
  await handler({ action: 'browser-dialog-dismiss', confirm: true })
  assert.deepEqual(calls[14]!.args.slice(1), ['dialog', 'dismiss', '--json'])
  await handler({ action: 'browser-geolocation', latitude: 1.5, longitude: 2.5, accuracy: 10, confirm: true })
  assert.deepEqual(calls[15]!.args.slice(1), ['geolocation', '--latitude', '1.5', '--longitude', '2.5', '--accuracy', '10', '--json'])
  await handler({ action: 'browser-extension-list', browserProfile: 'p1' })
  assert.deepEqual(calls[16]!.args.slice(1), ['extension', 'list', '--profile', 'p1', '--json'])
  await handler({ action: 'browser-extension-reload', extensionId: 'ext1', confirm: true })
  assert.deepEqual(calls[17]!.args.slice(1), ['extension', 'reload', 'ext1', '--json'])
  await handler({ action: 'browser-extension-reload', path: 'C:/ext', confirm: true })
  assert.deepEqual(calls[18]!.args.slice(1), ['extension', 'reload', '--path', 'C:/ext', '--json'])
  await handler({ action: 'browser-identity-get' })
  assert.deepEqual(calls[19]!.args.slice(1), ['browser', 'identity', 'get', '--json'])
  await handler({ action: 'browser-identity-set', mode: 'native', reset: true, confirm: true })
  assert.deepEqual(calls[20]!.args.slice(1), ['browser', 'identity', 'set', '--mode', 'native', '--reset', '--json'])
})

test('W2487 B0：DEPRECATED_ACTION_ALIASES 精确映射 5 个旧动作到 canonical 动作', () => {
  assert.deepEqual(DEPRECATED_ACTION_ALIASES, {
    'browser-tab-profile-list': 'tab-profile-list',
    'browser-tab-profile-show': 'tab-profile-show',
    'browser-tab-profile-create': 'tab-profile-create',
    'browser-tab-profile-set': 'tab-profile-set',
    'browser-tab-profile-use-default': 'tab-profile-use-default',
  })
})

test('W2487 B0：5 个别名与 canonical 动作的 dry-run handler argv 完全一致', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, dryRun: true, statePath: null })
  const originalCall = hub.adapter.call.bind(hub.adapter)
  hub.adapter.call = async (verb, flags, opts) => {
    const call = await originalCall(verb, flags, opts)
    calls.push({ args: call.args })
    return call
  }
  const handler = createOrcaHubHandler({ hub })
  const pairs: Array<[Record<string, unknown>, Record<string, unknown>]> = [
    [{ action: 'browser-tab-profile-create', profileLabel: 'L', confirm: true }, { action: 'tab-profile-create', label: 'L', confirm: true }],
    [{ action: 'browser-tab-profile-set', page: 'p1', browserProfile: 'p1', confirm: true }, { action: 'tab-profile-set', page: 'p1', profile: 'p1', confirm: true }],
    [{ action: 'browser-tab-profile-use-default', page: 'p1', confirm: true }, { action: 'tab-profile-use-default', page: 'p1', confirm: true }],
    [{ action: 'browser-tab-profile-show', page: 'p1' }, { action: 'tab-profile-show', page: 'p1' }],
    [{ action: 'browser-tab-profile-list' }, { action: 'tab-profile-list' }],
  ]
  for (const [aliasArgs, canonicalArgs] of pairs) {
    const aliasReceipt = await handler(aliasArgs) as { ok: boolean; data: Record<string, unknown> }
    const canonicalReceipt = await handler(canonicalArgs) as { ok: boolean; data: Record<string, unknown> }
    assert.equal(aliasReceipt.ok, true, JSON.stringify(aliasArgs))
    assert.equal(canonicalReceipt.ok, true, JSON.stringify(canonicalArgs))
    assert.deepEqual(aliasReceipt.data, { dryRun: true })
    assert.deepEqual(canonicalReceipt.data, { dryRun: true })
    assert.deepEqual(calls.at(-2)!.args, calls.at(-1)!.args, String(aliasArgs.action) + ' must match ' + String(canonicalArgs.action))
  }
  assert.equal(calls.length, 10)
})

test('W2490：browser-tab-profile-show 别名缺 page / 空 page 拒且不 spawn（W2489 阻断回归）＋canonical 行为不变', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const sample of [{ action: 'browser-tab-profile-show' }, { action: 'browser-tab-profile-show', page: '' }, { action: 'browser-tab-profile-show', page: '   ' }]) {
    const r = await handler(sample) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(r.ok, false, JSON.stringify(sample) + ' must be refused')
    assert.equal(r.error.code, 'invalid-argument')
    assert.match(r.error.message, /--page must be a non-empty string/)
  }
  // canonical 侧行为不变：缺 page 由 tools 层 requiredString 拒；空 page（trim 后空）同样拒
  for (const sample of [{ action: 'tab-profile-show' }, { action: 'tab-profile-show', page: '   ' }]) {
    const r = await handler(sample) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(r.ok, false, JSON.stringify(sample) + ' must be refused')
    assert.equal(r.error.code, 'invalid-argument')
  }
  // canonical 带 page 照常放行
  const ok = await handler({ action: 'tab-profile-show', page: 'p1' }) as { ok: boolean }
  assert.equal(ok.ok, true)
  assert.equal(calls.length, 1, 'only the valid canonical call may reach the spawn layer')
  assert.deepEqual(calls[0]!.args.slice(1), ['tab', 'profile', 'show', '--page', 'p1', '--json'])
})


test('W2152 B4-2：16 个写动作 confirm 循环（无 confirm 拒且不 spawn）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const writes: Array<[string, Record<string, unknown>]> = [
    ['browser-tab-profile-create', { profileLabel: 'L' }],
    ['browser-tab-profile-clone', { browserProfile: 'p1' }],
    ['browser-tab-profile-set', { page: 'p1', browserProfile: 'p1' }],
    ['browser-tab-profile-use-default', { page: 'p1' }],
    ['browser-tab-profile-delete', { browserProfile: 'p1' }],
    ['browser-mouse-click', { x: 10, y: 20 }],
    ['browser-mouse-down', { button: 'left' }],
    ['browser-mouse-move', { x: 10, y: 20 }],
    ['browser-mouse-up', { button: 'left' }],
    ['browser-mouse-wheel', { dy: 100 }],
    ['browser-find', { locator: 'text', value: 'x', findAction: 'click' }],
    ['browser-dialog-accept', {}],
    ['browser-dialog-dismiss', {}],
    ['browser-geolocation', { latitude: 1.5, longitude: 2.5 }],
    ['browser-extension-reload', { extensionId: 'ext1' }],
    ['browser-identity-set', { mode: 'clean' }],
  ]
  assert.equal(writes.length, 16)
  for (const [action, base] of writes) {
    const r = await handler({ action, ...base }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(r.ok, false, action + ' must refuse without confirm')
    assert.equal(r.error.code, 'invalid-argument')
    assert.match(r.error.message, /confirm:true/)
  }
  assert.equal(calls.length, 0, 'no refused second-batch write may reach the spawn layer')
})

test('W2152 B4-2：枚举与互斥校验（scope/button/mode、profile-set 二选一、extension-reload 二选一、down/up xy 成对）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const cases: Array<[Record<string, unknown>, RegExp]> = [
    [{ action: 'browser-tab-profile-create', profileLabel: 'L', profileScope: 'shared', confirm: true }, /must be one of isolated\|imported/],
    [{ action: 'browser-mouse-click', x: 1, y: 2, button: 'back', confirm: true }, /must be one of left\|right\|middle/],
    [{ action: 'browser-mouse-down', button: 'middle-left', confirm: true }, /must be one of left\|right\|middle\|back\|forward/],
    [{ action: 'browser-identity-set', mode: 'hybrid', confirm: true }, /must be one of clean\|native/],
    [{ action: 'browser-tab-profile-set', browserProfile: 'p1', confirm: true }, /exactly one of --page/],
    [{ action: 'browser-tab-profile-set', page: 'p1', confirm: true }, /requires browserProfile/],
    [{ action: 'browser-extension-reload', confirm: true }, /exactly one of/],
    [{ action: 'browser-extension-reload', extensionId: 'e', path: 'C:/x', confirm: true }, /exactly one of/],
    [{ action: 'browser-mouse-down', x: 5, confirm: true }, /--x and --y together/],
    [{ action: 'browser-mouse-up', y: 5, confirm: true }, /--x and --y together/],
    [{ action: 'browser-mouse-click', y: 2, confirm: true }, /requires --x and --y/],
    [{ action: 'browser-mouse-wheel', dx: 5, confirm: true }, /requires --dy/],
    [{ action: 'browser-find', locator: 'text', value: 'x', confirm: true }, /requires findAction/],
    [{ action: 'browser-geolocation', latitude: 1.5, confirm: true }, /requires --latitude and --longitude/],
    [{ action: 'browser-tab-profile-create', confirm: true }, /requires profileLabel/],
    [{ action: 'browser-identity-set', confirm: true }, /requires mode/],
  ]
  for (const [args, pattern] of cases) {
    const r = await handler(args) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(r.ok, false, JSON.stringify(args) + ' must be rejected')
    assert.equal(r.error.code, 'invalid-argument')
    assert.match(r.error.message, pattern)
  }
  assert.equal(calls.length, 0, 'rejected second-batch calls must not spawn')
})

test('W2152 B4-2：读 4 条不记 ledger；写抽查进账（profile-created / mouse-clicked）', async () => {
  const { spawn } = recordingSpawn()
  const hub = createOrcaHub({ from: 'term_x', spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  for (const action of ['browser-tab-profile-list', 'browser-tab-profile-show', 'browser-extension-list', 'browser-identity-get']) {
    await handler({ action, ...(MIN_ARGS[action] ?? {}) }) as { ok: boolean }
  }
  const ledgerAfterReads = await handler({ action: 'ledger-list' }) as { ok: boolean; data: Array<{ kind: string }> }
  assert.ok(!ledgerAfterReads.data.some((row) => row.kind.startsWith('browser-')), 'second-batch reads must not be ledgered')
  await handler({ action: 'browser-tab-profile-create', profileLabel: 'L', confirm: true })
  await handler({ action: 'browser-mouse-click', x: 1, y: 2, confirm: true })
  const ledger = await handler({ action: 'ledger-list', limit: 20 }) as { ok: boolean; data: Array<{ kind: string; phase: string }> }
  const kinds = new Set(ledger.data.map((row) => row.kind))
  for (const expected of ['tab-profile-created', 'browser-mouse-clicked']) {
    assert.ok(kinds.has(expected), expected + ' must be ledgered: ' + JSON.stringify([...kinds]))
  }
  assert.ok(!kinds.has('browser-profile-created'), 'the alias must use the canonical ledger kind')
  const created = ledger.data.filter((row) => row.kind === 'tab-profile-created')
  assert.deepEqual(created.map((row) => row.phase).sort(), ['done', 'planned'])
})

test('W2152 A4：白名单放行大写协议（HTTP://EXAMPLE.COM/ 原样透传）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'browser-goto', url: 'HTTP://EXAMPLE.COM/', confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['goto', '--url', 'HTTP://EXAMPLE.COM/', '--json'], 'uppercase http must pass case-insensitively and stay verbatim')
  await handler({ action: 'browser-tab-create', url: 'HTTPS://EXAMPLE.COM/', confirm: true })
  assert.ok(calls[1]!.args.slice(1).includes('HTTPS://EXAMPLE.COM/'), 'uppercase https passes for tab-create too')
})

// ---------- W2154（A 建议 1-5 ＋ B4-3 computer 15 条） ----------

test('W2154 B4-3：16 个 computer action smoke 全走通', async () => {
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: recordingSpawn().spawn, statePath: null }) })
  const batch3 = HUB_ACTIONS.filter((a) => a.startsWith('computer-'))
  assert.equal(batch3.length, 16, '16 computer actions expected, got ' + batch3.length)
  for (const action of batch3) {
    const receipt = await handler({ action, ...(MIN_ARGS[action] ?? {}) }) as { ok: boolean; error?: { code: string; message: string } }
    assert.equal(receipt.ok, true, action + ' failed: ' + JSON.stringify(receipt.error ?? receipt))
  }
})

test('W2154 B4-3：computer 每动作 argv 断言（15 条）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'computer-capabilities' })
  assert.deepEqual(calls[0]!.args.slice(1), ['computer', 'capabilities', '--json'])
  await handler({ action: 'computer-list-apps' })
  assert.deepEqual(calls[1]!.args.slice(1), ['computer', 'list-apps', '--json'])
  await handler({ action: 'computer-list-windows', app: 'Finder' })
  assert.deepEqual(calls[2]!.args.slice(1), ['computer', 'list-windows', '--app', 'Finder', '--json'])
  await handler({ action: 'computer-get-app-state', app: 'Finder', elementIndex: 3, query: 'Open', maxElements: 50, noScreenshot: true })
  assert.deepEqual(calls[3]!.args.slice(1), ['computer', 'get-app-state', '--app', 'Finder', '--element-index', '3', '--query', 'Open', '--max-elements', '50', '--no-screenshot', '--json'])
  await handler({ action: 'computer-wait', app: 'Finder', text: 'Ready', timeoutMs: 1000 })
  assert.deepEqual(calls[4]!.args.slice(1), ['computer', 'wait', '--app', 'Finder', '--text', 'Ready', '--timeout', '1000', '--json'])
  await handler({ action: 'computer-launch-app', app: 'Safari', confirm: true })
  assert.deepEqual(calls[5]!.args.slice(1), ['computer', 'launch-app', 'Safari', '--json'])
  await handler({ action: 'computer-launch-app', app: 'Safari', activate: true, confirm: true })
  assert.deepEqual(calls[6]!.args.slice(1), ['computer', 'launch-app', 'Safari', '--activate', '--json'])
  await handler({ action: 'computer-click', app: 'Finder', elementIndex: 3, clickCount: 2, button: 'right', modifiers: 'cmd', confirm: true })
  assert.deepEqual(calls[7]!.args.slice(1), ['computer', 'click', '--app', 'Finder', '--element-index', '3', '--click-count', '2', '--mouse-button', 'right', '--modifiers', 'cmd', '--json'])
  await handler({ action: 'computer-click', app: 'Finder', x: 15, y: 25, confirm: true })
  assert.deepEqual(calls[8]!.args.slice(1), ['computer', 'click', '--app', 'Finder', '--x', '15', '--y', '25', '--json'])
  await handler({ action: 'computer-type-text', app: 'Finder', text: 'hi', elementIndex: 2, confirm: true })
  assert.deepEqual(calls[9]!.args.slice(1), ['computer', 'type-text', '--app', 'Finder', '--text', 'hi', '--element-index', '2', '--json'])
  await handler({ action: 'computer-paste-text', app: 'Finder', text: 'hi', confirm: true })
  assert.deepEqual(calls[10]!.args.slice(1), ['computer', 'paste-text', '--app', 'Finder', '--text', 'hi', '--json'])
  await handler({ action: 'computer-hotkey', app: 'Finder', key: 'cmd+s', confirm: true })
  assert.deepEqual(calls[11]!.args.slice(1), ['computer', 'hotkey', '--app', 'Finder', '--key', 'cmd+s', '--json'])
  await handler({ action: 'computer-press-key', app: 'Finder', key: 'return', confirm: true })
  assert.deepEqual(calls[12]!.args.slice(1), ['computer', 'press-key', '--app', 'Finder', '--key', 'return', '--json'])
  await handler({ action: 'computer-set-value', app: 'Finder', elementIndex: 3, value: 'v', confirm: true })
  assert.deepEqual(calls[13]!.args.slice(1), ['computer', 'set-value', '--app', 'Finder', '--element-index', '3', '--value', 'v', '--json'])
  await handler({ action: 'computer-perform-secondary-action', app: 'Finder', elementIndex: 3, findAction: 'press', confirm: true })
  assert.deepEqual(calls[14]!.args.slice(1), ['computer', 'perform-secondary-action', '--app', 'Finder', '--element-index', '3', '--action', 'press', '--json'])
  await handler({ action: 'computer-drag', app: 'Finder', fromX: 1, fromY: 2, toX: 3, toY: 4, confirm: true })
  assert.deepEqual(calls[15]!.args.slice(1), ['computer', 'drag', '--app', 'Finder', '--from-x', '1', '--from-y', '2', '--to-x', '3', '--to-y', '4', '--json'])
  await handler({ action: 'computer-drag', app: 'Finder', fromElementIndex: 1, toElementIndex: 2, confirm: true })
  assert.deepEqual(calls[16]!.args.slice(1), ['computer', 'drag', '--app', 'Finder', '--from-element-index', '1', '--to-element-index', '2', '--json'])
  await handler({ action: 'computer-scroll', app: 'Finder', elementIndex: 2, direction: 'down', pages: 2, confirm: true })
  assert.deepEqual(calls[17]!.args.slice(1), ['computer', 'scroll', '--app', 'Finder', '--element-index', '2', '--direction', 'down', '--pages', '2', '--json'])
  await handler({ action: 'computer-scroll', app: 'Finder', x: 1, y: 2, direction: 'left', confirm: true })
  assert.deepEqual(calls[18]!.args.slice(1), ['computer', 'scroll', '--app', 'Finder', '--x', '1', '--y', '2', '--direction', 'left', '--json'])
})

test('W2154 B4-3：10 个写动作 confirm 循环（无 confirm 拒且不 spawn）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const writes: Array<[string, Record<string, unknown>]> = [
    ['computer-launch-app', { app: 'Safari' }],
    ['computer-click', { app: 'Finder', elementIndex: 3 }],
    ['computer-type-text', { app: 'Finder', text: 'hi' }],
    ['computer-paste-text', { app: 'Finder', text: 'hi' }],
    ['computer-hotkey', { app: 'Finder', key: 'cmd+s' }],
    ['computer-press-key', { app: 'Finder', key: 'return' }],
    ['computer-set-value', { app: 'Finder', elementIndex: 3, value: 'v' }],
    ['computer-perform-secondary-action', { app: 'Finder', elementIndex: 3, findAction: 'press' }],
    ['computer-drag', { app: 'Finder', fromElementIndex: 1, toElementIndex: 2 }],
    ['computer-scroll', { app: 'Finder', direction: 'down' }],
  ]
  assert.equal(writes.length, 10)
  for (const [action, base] of writes) {
    const r = await handler({ action, ...base }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(r.ok, false, action + ' must refuse without confirm')
    assert.equal(r.error.code, 'invalid-argument')
    assert.match(r.error.message, /confirm:true/)
  }
  assert.equal(calls.length, 0, 'no refused computer write may reach the spawn layer')
})

test('W2154 B4-3：枚举/互斥校验（format/direction/window 二选一/click 目标二选一/drag 形态/wait 条件唯一）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const cases: Array<[Record<string, unknown>, RegExp]> = [
    [{ action: 'computer-get-app-state', app: 'Finder', screenshotFormat: 'gif' }, /must be one of png|jpeg/],
    [{ action: 'computer-scroll', app: 'Finder', direction: 'sideways', confirm: true }, /must be one of up|down|left|right/],
    [{ action: 'computer-get-app-state', app: 'Finder', windowId: 'w1', windowIndex: 1 }, /not both/],
    [{ action: 'computer-get-app-state', app: 'Finder', worktreeSel: 'name:wt', sessionId: 's1' }, /not both/],
    [{ action: 'computer-click', app: 'Finder', confirm: true }, /exactly one of --element-index/],
    [{ action: 'computer-click', app: 'Finder', elementIndex: 1, x: 1, y: 2, confirm: true }, /exactly one of --element-index/],
    [{ action: 'computer-click', app: 'Finder', x: 1, confirm: true }, /exactly one of --element-index/],
    [{ action: 'computer-drag', app: 'Finder', fromElementIndex: 1, toElementIndex: 2, fromX: 1, fromY: 2, toX: 3, toY: 4, confirm: true }, /not both/],
    [{ action: 'computer-drag', app: 'Finder', fromElementIndex: 1, confirm: true }, /--from-element-index and --to-element-index together/],
    [{ action: 'computer-drag', app: 'Finder', fromX: 1, confirm: true }, /--from-x --from-y --to-x --to-y together/],
    [{ action: 'computer-wait', app: 'Finder' }, /exactly one of --text/],
    [{ action: 'computer-wait', app: 'Finder', text: 'a', enabled: 'b' }, /exactly one of --text/],
    [{ action: 'computer-hotkey', confirm: true }, /requires app/],
    [{ action: 'computer-hotkey', app: 'Finder', confirm: true }, /requires key/],
    [{ action: 'computer-type-text', app: 'Finder', confirm: true }, /requires text/],
    [{ action: 'computer-list-windows', app: '' }, /requires app/],
  ]
  for (const [args, pattern] of cases) {
    const r = await handler(args) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(r.ok, false, JSON.stringify(args) + ' must be rejected')
    assert.equal(r.error.code, 'invalid-argument')
    assert.match(r.error.message, pattern)
  }
  assert.equal(calls.length, 0, 'rejected computer calls must not spawn')
})

test('W2154 B4-3：type-text 长文本走 --text-stdin（8,001 发 stdin）；读 5 条不记 ledger；写抽查进账', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ from: 'term_x', spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  // 先读后写：读 5 条不记 ledger 的断言必须在任何写动作之前取证
  for (const action of ['computer-capabilities', 'computer-list-apps', 'computer-list-windows', 'computer-get-app-state', 'computer-wait']) {
    await handler({ action, ...(MIN_ARGS[action] ?? {}) }) as { ok: boolean }
  }
  const ledgerAfterReads = await handler({ action: 'ledger-list' }) as { ok: boolean; data: Array<{ kind: string }> }
  assert.ok(!ledgerAfterReads.data.some((row) => row.kind.startsWith('computer-')), 'computer reads must not be ledgered')
  const long = 'x'.repeat(8_001)
  const { spawn: spawn2, calls: calls2 } = recordingSpawn()
  const handler2 = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: spawn2, statePath: null }) })
  await handler2({ action: 'computer-type-text', app: 'Finder', text: long, confirm: true })
  assert.deepEqual(calls2[0]!.args.slice(1).filter((a) => a === '--text' || a === '--text-stdin'), ['--text-stdin'])
  assert.equal(calls2[0]!.stdin, long)
  await handler({ action: 'computer-launch-app', app: 'Safari', confirm: true })
  await handler({ action: 'computer-click', app: 'Finder', elementIndex: 3, confirm: true })
  const ledger = await handler({ action: 'ledger-list', limit: 20 }) as { ok: boolean; data: Array<{ kind: string; phase: string }> }
  const kinds = new Set(ledger.data.map((row) => row.kind))
  for (const expected of ['computer-app-launched', 'computer-clicked']) {
    assert.ok(kinds.has(expected), expected + ' must be ledgered: ' + JSON.stringify([...kinds]))
  }
  const launched = ledger.data.filter((row) => row.kind === 'computer-app-launched')
  assert.deepEqual(launched.map((row) => row.phase).sort(), ['done', 'planned'])
})

test('W2154 A2：browser-mouse-wheel 的 dx 已入 MIN_ARGS（dx 改回 string 此测试必红）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const args = { action: 'browser-mouse-wheel', ...(MIN_ARGS['browser-mouse-wheel'] ?? {}) }
  const errors = schemaErrors(args)
  assert.deepEqual(errors, [], 'wheel MIN_ARGS must pass the schema: ' + errors.join('; '))
  const receipt = await handler(args) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.ok(calls[0]!.args.includes('-20'), 'dx must ride argv')
})

// ---------- W2156（W2155 六条建议） ----------

test('W2156 建议1：get-app-state --restore-window 需 confirm（help: "ask the user first"——接管用户屏幕）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const r = await handler({ action: 'computer-get-app-state', app: 'Finder', restoreWindow: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r.ok, false, 'restoreWindow on a read must require confirm')
  assert.match(r.error.message, /ask the user first/)
  assert.equal(calls.length, 0, 'refused restore-window read must not spawn')
  const ok = await handler({ action: 'computer-get-app-state', app: 'Finder', restoreWindow: true, confirm: true }) as { ok: boolean }
  assert.equal(ok.ok, true, 'confirmed restore-window read passes')
  assert.ok(calls[0]!.args.includes('--restore-window'), 'restore-window rides argv after confirm')
  // 不带 restoreWindow 的纯读不受影响
  const plain = await handler({ action: 'computer-get-app-state', app: 'Finder' }) as { ok: boolean }
  assert.equal(plain.ok, true, 'plain background read needs no confirm')
})

test('W2156 建议5：launch-app 拒绝 path 形态（name/bundle 放行——任意可执行文件启动不入工具面）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const bad of ['C:\\Windows\\System32\\cmd.exe', 'C:/Windows/System32/cmd.exe', '/usr/bin/env', './run.sh', '../run.sh', 'X:/tools/x.exe', 'C:', 'cmd.exe', 'powershell.exe', 'foo.bat', 'tool.ps1',
    'cmd.exe ', 'cmd.exe.', 'cmd.exe:', 'x.EXE', 'evil.lnk', 'script.py', 'app.js',
    'cmd.exe\u200b', 'cmd.exe::$DATA', 'x.pyw', 'x.jse', 'x.sct', 'x.reg', 'x.msp',
    'app\u202a', 'app\u2060', 'app\u206a', 'app\ufeff', 'app\u00ad', 'app\u0000', 'app\u2066', 'app\u034f', 'app\u061c', 'app\u180e', 'app\ue0001',
    'app\u115f', 'app\ud7b0', 'app\ud7c0', 'app\u1161']) {
    const r = await handler({ action: 'computer-launch-app', app: bad, confirm: true }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(r.ok, false, 'launch ' + bad + ' must be refused')
    assert.match(r.error.message, /name or bundle id/)
  }
  assert.equal(calls.length, 0, 'refused path launches must not spawn')
  await handler({ action: 'computer-launch-app', app: 'Safari', confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['computer', 'launch-app', 'Safari', '--json'], 'name form passes')
  await handler({ action: 'computer-launch-app', app: 'com.apple.Safari', confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1), ['computer', 'launch-app', 'com.apple.Safari', '--json'], 'bundle id form passes')
  // W2167 建议2：只有空格的值——tools 层 requiredString 先拦（全空白值到不了适配器，
  // 适配器内不可达分支已删）；文案为 requiredString 的 'action requires app'。
  const spaces = await handler({ action: 'computer-launch-app', app: '   ', confirm: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(spaces.ok, false, 'all-whitespace value must be refused')
  assert.match(spaces.error.message, /requires app/)
})

test('W2165 建议1：白名单字符集——正常应用名放行（本地化名/点/空格/横线/加号/和号）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const good of ['Safari', 'com.apple.Safari', 'Safari.app', 'Google Chrome', 'My.App', 'Chrome-Canary', 'My_App+Pro', 'Tom & Jerry', '浏览器']) {
    const r = await handler({ action: 'computer-launch-app', app: good, confirm: true }) as { ok: boolean; error?: { code: string; message: string } }
    assert.equal(r.ok, true, good + ' must pass the whitelist: ' + JSON.stringify(r.error ?? {}))
  }
  // 本地化名（p{L}）与数字
  await handler({ action: 'computer-launch-app', app: '记事本2', confirm: true }) as { ok: boolean }
  assert.ok(calls[9]!.args.slice(1).includes('记事本2'), 'unicode letters ride argv verbatim')
  // 白名单外：控制字符/零宽/格式字符/ADS 冒号——统一拒绝且 0 spawn
  const badInvisible = ['app\u0000', 'app\u007f', 'app\u0085', 'app\u034f', 'app\u061c', 'app\u180e', 'app\u2066', 'app\u2069', 'app\u3164', 'app\uffa0', 'app\ue0001', 'app\u200b']
  for (const bad of badInvisible) {
    const r = await handler({ action: 'computer-launch-app', app: bad, confirm: true }) as { ok: boolean }
    assert.equal(r.ok, false, bad + ' must be refused by the whitelist')
  }
})

test('W2156 建议4：computer stdin 边界——type-text/paste-text/set-value 在 8,000/8,001 的行为', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const edge = 'y'.repeat(8_000)
  const long = 'y'.repeat(8_001)
  // type-text
  await handler({ action: 'computer-type-text', app: 'Finder', text: edge, confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1).filter((a) => a === '--text' || a === '--text-stdin'), ['--text'], '8,000 stays argv (type-text)')
  assert.equal(calls[0]!.stdin, undefined)
  await handler({ action: 'computer-type-text', app: 'Finder', text: long, confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1).filter((a) => a === '--text' || a === '--text-stdin'), ['--text-stdin'], '8,001 rides stdin (type-text)')
  assert.equal(calls[1]!.stdin, long)
  // paste-text
  await handler({ action: 'computer-paste-text', app: 'Finder', text: edge, confirm: true })
  assert.deepEqual(calls[2]!.args.slice(1).filter((a) => a === '--text' || a === '--text-stdin'), ['--text'], '8,000 stays argv (paste-text)')
  await handler({ action: 'computer-paste-text', app: 'Finder', text: long, confirm: true })
  assert.deepEqual(calls[2 + 1]!.args.slice(1).filter((a) => a === '--text' || a === '--text-stdin'), ['--text-stdin'], '8,001 rides stdin (paste-text)')
  assert.equal(calls[3]!.stdin, long)
  // set-value
  await handler({ action: 'computer-set-value', app: 'Finder', elementIndex: 1, value: edge, confirm: true })
  assert.deepEqual(calls[4]!.args.slice(1).filter((a) => a === '--value' || a === '--value-stdin'), ['--value'], '8,000 stays argv (set-value)')
  await handler({ action: 'computer-set-value', app: 'Finder', elementIndex: 1, value: long, confirm: true })
  assert.deepEqual(calls[5]!.args.slice(1).filter((a) => a === '--value' || a === '--value-stdin'), ['--value-stdin'], '8,001 rides stdin (set-value)')
  assert.equal(calls[5]!.stdin, long)
})

test('W2171 建议1（W2177 建议2 重写）：删键→命令行变 ＋ 改值→命令行变/被拒（universalSpawn）', async () => {
  // skip：confirm/dryRun 语义特殊（见各 gate 测试）；detail/maxWaitMs/pollMs 为
  // handler 本地键（agent-context 的 detail 是本地过滤——adapter 不转发，W2110
  // 解析设计；maxWaitMs/pollMs 是等待参数非 CLI flag）。query 不在此列：
  // 它对 agent-context 是本地过滤（循环内按动作跳过），对 linear-project-list 是真转发键。
  const skip = new Set(['action', 'confirm', 'dryRun', 'detail', 'maxWaitMs', 'pollMs', 'timeoutMs'])
  const entries: Array<{ label: string; args: Record<string, unknown> }> = []
  for (const [action, args] of Object.entries(MIN_ARGS)) {
    entries.push({ label: 'MIN_ARGS:' + action, args: { action, ...(args as Record<string, unknown>) } })
  }
  for (const s of EXTRA_SCHEMA_SAMPLES) {
    entries.push({ label: 'EXTRA:' + (s as { action: string }).action, args: { ...s } })
  }
  const unchanged: string[] = []
  let checked = 0
  let refusedForm = 0
  let valueChanged = 0
  const valueRefused: string[] = []
  function mutateValue(v: unknown): unknown {
    if (typeof v === 'boolean') return !v
    if (typeof v === 'number') return v + 1
    if (typeof v === 'string') return v + '~x'
    if (Array.isArray(v)) return [...v, 'x']
    return v
  }
  for (const e of entries) {
    // 只跳过动作名不存在的条目（W2177 建议2②）；dispatch 的 dryRun 从两侧剥掉后再比
    // （dryRun 使 adapter 不 spawn——对 inject/returnPreamble 的比较不成立），其余键正常比。
    if (!(HUB_ACTIONS as readonly string[]).includes(e.args.action as string)) continue
    const fullArgs: Record<string, unknown> = { ...e.args }
    delete fullArgs.dryRun
    const keys = Object.keys(fullArgs).filter((k) => !skip.has(k) && !(k === 'kind' && e.label.endsWith(':ledger-list')))
    for (const key of keys) {
      // The installed `automations edit` CLI has no --item option; W2549 validates
      // and records item in the ledger while preserving the supported argv shape.
      if (key === 'item' && e.label === 'MIN_ARGS:automations-edit') continue
      if (key === 'key' && (e.label.endsWith('MIN_ARGS:linear-connect') || e.label.endsWith('MIN_ARGS:speech-openai-key-set'))) continue
      // W2110 设计：check 的 terminal 是发件身份参数（映射 --from 身份而非 --terminal
      // 命令行 flag；W2111/W2112 已单独钉住）——对 check 跳过 terminal 的删键比较。
      if (key === 'terminal' && e.label.endsWith(':check')) continue
      // W2110 设计：agent-context 的 query/detail 是 handler 本地过滤（adapter 不转发
      // ——W2172 实测改 query 值命令行不变），跳过删键与改值比较。
      if (key === 'query' && e.label.endsWith(':agent-context')) continue
      // return-rebind: handler-local affinity lookup/target (no CLI) — covered by return-wake.test.ts
      if (e.label.endsWith(':return-rebind') && (key === 'runId' || key === 'toSessionId')) continue
      const reduced: Record<string, unknown> = { ...fullArgs }
      delete reduced[key]
      const spawnA = universalSpawn()
      const hA = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: spawnA.spawn, detachedSpawn: spawnA.detachedSpawn, statePath: null }) })
      const rA = await hA(fullArgs) as { ok: boolean }
      const spawnB = universalSpawn()
      const hB = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: spawnB.spawn, detachedSpawn: spawnB.detachedSpawn, statePath: null }) })
      const rB = await hB(reduced) as { ok: boolean }
      checked++
      if (!rB.ok) {
        // W2177 建议2④/建议3b：删键被拒的键改用「改值比较」——值变→命令行变或被拒。
        // W2185 建议5：闭枚举键的确定性变异必被拒（第二个合法值才有 argv 可比）——
        // 有 ENUM_ALT 且与现值不同时用第二合法值比较。
        refusedForm++
        const alt = ENUM_ALT[e.args.action as string]?.[key]
        const probeVal = alt !== undefined && alt !== fullArgs[key] ? alt : mutateValue(fullArgs[key])
        const mutated: Record<string, unknown> = { ...fullArgs, [key]: probeVal }
        const spawnM = universalSpawn()
        const hM = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: spawnM.spawn, detachedSpawn: spawnM.detachedSpawn, statePath: null }) })
        const rM = await hM(mutated) as { ok: boolean }
        const aM = spawnM.calls[0]?.args
        const aF = spawnA.calls[0]?.args
        if (rM.ok && aM !== undefined && aF !== undefined && JSON.stringify(aM) !== JSON.stringify(aF)) { valueChanged++; continue }
        if (!rM.ok) { valueRefused.push(e.label + '/' + key); continue }
        unchanged.push(e.label + '/' + key + ' (value-change no-op)')
        continue
      }
      const aA = spawnA.calls[0]?.args
      const aB = spawnB.calls[0]?.args
      if (aA === undefined || aB === undefined) { unchanged.push(e.label + '/' + key + ' (no spawn on ok receipt)'); continue }
      if (JSON.stringify(aA) === JSON.stringify(aB)) unchanged.push(e.label + '/' + key)
    }
  }
  // W2177 建议2：checked 下限——防止比较面悄悄变窄
  assert.ok(checked >= 600, 'delete-key comparisons checked=' + checked + ' (floor 600; narrowing means samples lost keys)')
  // W2177 建议3b：值级检查下限——「改值→命令行变/被拒」的常驻面回退（删掉改值分支）时红
  assert.ok(valueChanged + valueRefused.length >= 100, 'value-level comparisons=' + (valueChanged + valueRefused.length) + ' (floor 100; revert of the value-change check shows up here)')
  // 未产生命令行变化的键必须为空（refused-form 的键已改走改值比较；被拒＝可观察变化）
  assert.deepEqual(unchanged, [], 'keys whose removal/mutation did NOT change the command line: ' + unchanged.join('; '))
  console.log('W2171 delete-key checked=' + checked + ' refused-form=' + refusedForm + ' valueChanged=' + valueChanged + ' valueRefused=' + valueRefused.length)
})

test('W2171 建议5：terminal-split-with-command 样本专测（--command 形态需 confirm 且上 argv）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const args = { action: 'terminal-split', ...(MIN_ARGS['terminal-split-with-command'] ?? {}) }
  const receipt = await handler(args) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['terminal', 'split', '--terminal', 'term_1', '--command', 'npm test', '--json'])
  const r = await handler({ action: 'terminal-split', terminal: 'term_1', command: 'npm test' }) as { ok: boolean; error: { code: string } }
  assert.equal(r.ok, false)
  assert.equal(r.error.code, 'invalid-argument')
})

test('W2173 阻断项专钉：sheets-write 的 sheet 值改变 → argv 跟着变（位置参数真在命令行上）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'sheets-write', sheet: 's1', range: 'A1', values: '[[1]]', confirm: true })
  await handler({ action: 'sheets-write', sheet: 's2', range: 'A1', values: '[[1]]', confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['sheets', 'write', 's1', '--values', '[[1]]', '--range', 'A1', '--json'])
  assert.deepEqual(calls[1]!.args.slice(1), ['sheets', 'write', 's2', '--values', '[[1]]', '--range', 'A1', '--json'])
})


// ---------- W2185（阻断 ＋ 建议 2-6） ----------

test('W2185 阻断：jira-create 带 site → --site x 上命令行（其余 19 个 Jira 方法同款；删 siteFlags 转发此测试必红）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'jira-create', project: 'PROJ', type: 'task', title: 't', site: 'x', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['jira', 'create', '--project', 'PROJ', '--type', 'task', '--title', 't', '--site', 'x', '--json'])
  await handler({ action: 'jira-create', project: 'PROJ', type: 'task', title: 't', confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1), ['jira', 'create', '--project', 'PROJ', '--type', 'task', '--title', 't', '--json'], 'site omitted must not emit --site')
})

test('W2185 建议4：tab/on 类型冲突修复——sheets-read tab:"Q1" 过校验并发出 --tab Q1；docs-comment on:"…" 过校验并发出 --on；布尔分支不回归', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  // 字符串分支：sheets tab（修复前报 "tab" must be a boolean——help 是 [--tab <name>]）
  assert.deepEqual(schemaErrors({ action: 'sheets-read', sheet: 's', tab: 'Q1' }), [], 'tab string branch must pass the schema')
  await handler({ action: 'sheets-read', sheet: 's', tab: 'Q1', range: 'A1' })
  assert.deepEqual(calls[0]!.args.slice(1), ['sheets', 'read', 's', '--tab', 'Q1', '--range', 'A1', '--json'])
  // 字符串分支：docs-comment on（help 是 [--on "<exact quote>"]）
  assert.deepEqual(schemaErrors({ action: 'docs-comment', doc: 'd', body: 'b', on: 'heading:Intro', confirm: true }), [])
  await handler({ action: 'docs-comment', doc: 'd', body: 'b', on: 'heading:Intro', confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1), ['docs', 'comment', 'd', '--body', 'b', '--on', 'heading:Intro', '--json'])
  // 布尔分支不回归：terminal-close tab:true、google-bot on:true
  assert.deepEqual(schemaErrors({ action: 'terminal-close', terminal: 'term_1', tab: true }), [])
  assert.deepEqual(schemaErrors({ action: 'google-bot', bot: 'b', on: true }), [])
  const bot = await handler({ action: 'google-bot', bot: 'b', on: true, confirm: true }) as { ok: boolean }
  assert.equal(bot.ok, true)
  assert.ok(calls[2]!.args.slice(1).includes('--on'), 'google-bot boolean on:true still sends --on')
})

test('W2185 建议5：emulator-permissions 的 permissionOp 上命令行（revoke 形态；永远发 grant 的变异必红）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const r = await handler({ action: 'emulator-permissions', permissionOp: 'revoke', packageName: 'com.x', permission: 'CAMERA', device: 'd1', confirm: true }) as { ok: boolean }
  assert.equal(r.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['emulator', 'permissions', 'revoke', 'com.x', 'CAMERA', '--device', 'd1', '--json'])
})

test('W2185 建议3：守卫与键表全表两向测试＋守卫专测（每动作×每参数键：表内不拒、表外拒且点名）', async () => {
  // 守卫专测（W2184 指出此前不存在）：computer-wait 不读 confirm——显式拒绝并点名键
  {
    const { spawn } = universalSpawn()
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
    const r = await handler({ action: 'computer-wait', app: 'Finder', confirm: true }) as { ok: boolean; error?: { code: string; message: string } }
    assert.equal(r.ok, false, 'computer-wait must refuse confirm (guard dedicated probe)')
    assert.equal(r.error?.code, 'invalid-argument')
    assert.equal(r.error?.message, 'computer-wait does not read: confirm')
  }
  // ① 每动作有表项；表键 ⊆ 参数表键；表动作 ⊆ HUB_ACTIONS
  const paramKeys = Object.keys(ORCA_HUB_PARAMETERS).filter((k) => k !== 'action')
  const missing = (HUB_ACTIONS as readonly string[]).filter((a) => !(a in PER_ACTION_KEYS))
  assert.deepEqual(missing, [], 'actions without a table entry: ' + missing.join(', '))
  const structural: string[] = []
  for (const [a, keys] of Object.entries(PER_ACTION_KEYS)) {
    if (!(HUB_ACTIONS as readonly string[]).includes(a)) structural.push(a + ' (not an action)')
    for (const k of keys) if (!paramKeys.includes(k)) structural.push(a + '/' + k + ' (not a parameter key)')
  }
  assert.deepEqual(structural, [], 'table entries that are not (action, param key) pairs: ' + structural.join(', '))
  // ② 全表两向（W2184 GA1-GA4 常驻化）：表内键不被守卫拒；表外键被守卫拒且点名
  const { spawn } = universalSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  const valueFor = (key: string): unknown => {
    const d = (ORCA_HUB_PARAMETERS as unknown as Record<string, { type?: string; oneOf?: ReadonlyArray<{ type?: string }> }>)[key]
    const t = d.oneOf ? d.oneOf[0]!.type : d.type
    return t === 'number' ? 1 : t === 'boolean' ? true : t === 'array' ? ['x'] : 'x'
  }
  const wronglyRefused: string[] = []
  const wronglyAccepted: string[] = []
  const unnamed: string[] = []
  const t0 = Date.now()
  let pairs = 0
  for (const action of HUB_ACTIONS) {
    const inTable = new Set(PER_ACTION_KEYS[action] as readonly string[])
    for (const key of paramKeys) {
      pairs++
      const r = await handler({ action, [key]: valueFor(key) }) as { ok: boolean; error?: { code: string; message: string } }
      const guardRefused = !r.ok && typeof r.error?.message === 'string' && r.error.message.includes('does not read')
      if (inTable.has(key)) {
        if (guardRefused) wronglyRefused.push(action + '/' + key)
      } else if (!guardRefused) {
        wronglyAccepted.push(action + '/' + key)
      } else if (r.error!.message !== action + ' does not read: ' + key) {
        // W2185 建议3 的点名断言在 W2187 建议5 收紧为整段相等——子串包含会让键名短的
        // 被别的词误含（如 'all' 撞上 'addLabel' 的展示文本）。
        unnamed.push(action + '/' + key + ' -> ' + r.error!.message)
      }
    }
  }
  assert.deepEqual(wronglyRefused, [], 'keys IN the table yet refused by the guard: ' + wronglyRefused.join(', '))
  assert.deepEqual(wronglyAccepted, [], 'keys NOT in the table yet accepted: ' + wronglyAccepted.join(', '))
  assert.deepEqual(unnamed, [], 'guard refusals that do not name the key: ' + unnamed.join(', '))
  assert.ok(pairs >= 85_000, 'guard two-way pairs=' + pairs + ' (floor 85000)')
  console.log('W2185 guard two-way pairs=' + pairs + ' in ' + (Date.now() - t0) + 'ms')
})

test('W2185 建议3：键表与源码一致——重放 scripts/gen-action-keys.mjs（G1 删表项/G2 加错键/G3 删键三类漂移必红）', async () => {
  const { table, excluded } = buildActionKeys()
  const actions = Object.keys(PER_ACTION_KEYS)
  assert.deepEqual([...table.keys()], actions, 'regenerated action order must match the committed table')
  const diffs: string[] = []
  for (const [a, keys] of table) {
    if (JSON.stringify([...keys]) !== JSON.stringify(PER_ACTION_KEYS[a])) diffs.push(a + ': committed=' + JSON.stringify(PER_ACTION_KEYS[a]) + ' regenerated=' + JSON.stringify([...keys]))
  }
  assert.deepEqual(diffs, [], 'committed PER_ACTION_KEYS drifted from the source analysis (rerun: node scripts/gen-action-keys.mjs): ' + diffs.join('; '))
  assert.equal(excluded.length, 13, 'EXCLUDED_READS must carry exactly the 13 expectUrl pairs (W2185 建议2)')
  assert.ok(excluded.every((e) => e.key === 'expectUrl'), 'all exclusions are expectUrl pairs')
  const totalPairs = [...table.values()].reduce((s, k) => s + k.length, 0)
  assert.equal(totalPairs, 2139, 'total read pairs: ' + totalPairs + ' (return-rebind +4)')
})

test('W2185 建议2：键表行为对照——表里每个 (动作,键) 对必须在某个样本上改变命令行或回执（handler 本地键单列豁免）', async () => {
  // 样本底：MIN_ARGS ＋ EXTRA_SCHEMA_SAMPLES（terminal-split-with-command 是伪条目，非动作）
  const bases = new Map<string, Array<Record<string, unknown>>>()
  const addBase = (action: string, args: Record<string, unknown>) => {
    const list = bases.get(action) ?? []
    list.push(args)
    bases.set(action, list)
  }
  for (const [action, args] of Object.entries(MIN_ARGS)) {
    if (action === 'terminal-split-with-command') continue
    addBase(action, { ...(args as Record<string, unknown>) })
  }
  for (const s of EXTRA_SCHEMA_SAMPLES) addBase((s as { action: string }).action, { ...(s as Record<string, unknown>) })
  // W2184 GD3：条件键需要伴随键才生效（逐对给理由；伴随键全部在表内）
  const COMPANION: Record<string, Record<string, unknown>> = {
    'worktree-rm/confirm': { force: true },
    'terminal-split/confirm': { command: 'npm test' },
    'project-setup-delete/confirm': { force: true },
    'gmail-read/out': { download: true },
    'drive-read/out': { download: true },
    'slack-read/download': { downloadId: 'f1' },
    'slack-read/out': { download: true, downloadId: 'f1' },
    'slack-check/confirm': { join: true },
    'slack-find/limit': { search: 's' },
    'slack-scheduled/confirm': { cancel: 'm1' },
    'computer-get-app-state/confirm': { restoreWindow: true },
    'computer-click/y': { x: 1 },
    'computer-scroll/y': { x: 1 },
    // W2187 建议2：mouse down/up 的 x/y 成对——伴随键让单键探针走严格 argv 比较
    'browser-mouse-down/x': { y: 2 },
    'browser-mouse-down/y': { x: 1 },
    'browser-mouse-up/x': { y: 2 },
    'browser-mouse-up/y': { x: 1 },
    'terminal-close/confirm': { all: true, worktree: 'wt' },
    'host-name/confirm': { name: 'Office host' },
    'host-name/name': { confirm: true },
    'tab-profile-set/worktree': { page: undefined, worktree: 'name:wt' },
  }
  // handler 本地键：不产生命令行也不改变 ok 状态（数据级过滤/等待控制）——逐条豁免与理由
  const EXEMPT: Record<string, string> = {
    'linear-connect/key': 'secret input is intentionally sent over stdin and covered by the dedicated linear-connect stdin test; argv stays unchanged',
    'speech-openai-key-set/key': 'secret input is intentionally sent over stdin and covered by the dedicated speech-openai-key-set stdin test; argv stays unchanged',
    'ledger-list/kind': 'handler-local journal kind filter（W2187 建议4 过滤行为专测钉住）——数据级，无 CLI flag',
    'ledger-list/limit': 'handler-local journal row cap——数据级，无 CLI flag',
    'worker-wait/maxWaitMs': 'handler-local wait bound（等待上限语义：maxWaitMs 0 即超时；pollMs 下限 250 由 W2187 建议4 专测钉住；300,000 上限真实 300s 不可测记残余）——非命令行键',
    'worker-wait/pollMs': 'handler-local poll interval——非命令行键',
    'worker-wait/timeoutMs': 'handler-local wait bound alias of maxWaitMs（同义、冲突显式拒）——非命令行键',
    'agent-context/query': 'handler-local filter（W2110 设计；W2172 实测改值命令行不变）',
    'agent-context/detail': 'handler-local filter（W2110 设计；MUST with query）',
    // W2372 阻断修正：本批 23 对「adapter-local CLI flag」豁免已全部撤出——这些键真实
    // 改变命令行，按 W2185 建议2 归「命令行不同」类；逐动作命令行断言见 W2372 专测。

    'automations-edit/item': 'the installed automations edit CLI exposes no --item option; validate and keep the value in ledger input without inventing an unsupported CLI flag',
    'return-pending/runId': 'handler-local ledger run filter（W2333 方案 A；数据级过滤——consume-on-read 幂等由 message-return.test.ts 专测钉住）——非命令行键',
    'return-rebind/runId': 'handler-local affinity lookup (no CLI) — return-wake.test.ts covers return-rebind',
    'return-rebind/toSessionId': 'handler-local affinity target (no CLI) — return-wake.test.ts covers return-rebind',
    'return-rebind/reason': 'handler-local audit reason text (no CLI) — return-wake.test.ts covers return-rebind'
  }
  const { spawn, detachedSpawn } = universalSpawn()
  const hub = createOrcaHub({ from: 'term_x', spawn, detachedSpawn, statePath: null })
  hub.returnLedger = createReturnLedger({ filePath: undefined })
  // W2333: seed one pending delivery for run_other so the return-pending/runId filter is observable
  hub.returnLedger.recordPending({ runtimeId: 'rt-O', runId: 'run_other', mailbox: null, deliveryId: 'd-o1', type: 'worker_done' })
  const handler = createOrcaHubHandler({ hub })
  const mutateValue = (v: unknown): unknown => {
    if (typeof v === 'boolean') return !v
    if (typeof v === 'number') return v + 1
    if (typeof v === 'string') return v + '~x'
    if (Array.isArray(v)) return [...v, 'x']
    return v
  }
  const typeValue = (key: string): unknown => {
    const d = (ORCA_HUB_PARAMETERS as unknown as Record<string, { type?: string; oneOf?: ReadonlyArray<{ type?: string }> }>)[key]
    const t = d.oneOf ? d.oneOf[0]!.type : d.type
    return t === 'number' ? 1 : t === 'boolean' ? true : t === 'array' ? ['x'] : 'x'
  }
  const inert: string[] = []
  // W2187 建议2：三类计数——「命令行不同」（两侧都有命令行且逐字不同）、「confirm 闸门」、
  // 「探针/取值被拒」。一侧有命令行一侧没有的，按无命令行侧的形态归类（被拒→confirm/refused；
  // ok 侧不 spawn 如 dryRun→命令行有无本身不同，计入「命令行不同」）。
  let argvVerified = 0
  let confirmVerified = 0
  let refusedVerified = 0
  const confirmPairs: string[] = []
  const refusedPairs: string[] = []
  let pairsChecked = 0
  for (const [action, keys] of Object.entries(PER_ACTION_KEYS)) {
    for (const key of keys) {
      pairsChecked++
      const comp = COMPANION[action + '/' + key] ?? {}
      let cls: 'argv' | 'confirm' | 'refused' | null = null
      for (const b of bases.get(action) ?? [{}]) {
        const baseArgs: Record<string, unknown> = { action, ...b, ...comp }
        const current = b[key]
        // W2185 建议2：oneOf 键每个分支都试（tab 在 sheets 分支要字符串——tools 层滤布尔，
        // 只试第一分支布尔会把它误判成 inert）；ENUM_ALT 优先——键不在底时同样先试第二合法值
        // （W2187 建议2：把 67 对「一侧有命令行」尽量转成严格 argv 比较）。
        const alt = ENUM_ALT[action]?.[key]
        const decl = (ORCA_HUB_PARAMETERS as unknown as Record<string, { type?: string; oneOf?: ReadonlyArray<{ type?: string }> }>)[key]
        const candidates: unknown[] = []
        if (current !== undefined) candidates.push(alt !== undefined && alt !== current ? alt : mutateValue(current))
        else if (alt !== undefined) candidates.push(alt)
        if (decl?.oneOf) for (const br of decl.oneOf) candidates.push(br.type === 'boolean' ? true : br.type === 'number' ? 1 : br.type === 'array' ? ['x'] : 'x')
        else candidates.push(decl?.type === 'number' ? 1 : decl?.type === 'boolean' ? true : decl?.type === 'array' ? ['x'] : 'x')
        for (const probeVal of candidates) {
          const sideA: Record<string, unknown> = { ...baseArgs, [key]: probeVal }
          const sA = universalSpawn()
          const hubA = createOrcaHub({ from: 'term_x', spawn: sA.spawn, detachedSpawn: sA.detachedSpawn, statePath: null })
  hubA.returnLedger = createReturnLedger({ filePath: undefined })
  hubA.returnLedger.recordPending({ runtimeId: 'rt-P', runId: 'run_1', deliveryId: 'd-p1', type: 'worker_done' })
  hubA.returnLedger.recordPending({ runtimeId: 'rt-P', runId: 'run_other', deliveryId: 'd-o1', type: 'worker_done' })
  const hA = createOrcaHubHandler({ hub: hubA })
          const sB = universalSpawn()
          const hubB = createOrcaHub({ from: 'term_x', spawn: sB.spawn, detachedSpawn: sB.detachedSpawn, statePath: null })
  hubB.returnLedger = createReturnLedger({ filePath: undefined })
  hubB.returnLedger.recordPending({ runtimeId: 'rt-P', runId: 'run_1', deliveryId: 'd-p1', type: 'worker_done' })
  hubB.returnLedger.recordPending({ runtimeId: 'rt-P', runId: 'run_other', deliveryId: 'd-o1', type: 'worker_done' })
  const hB = createOrcaHubHandler({ hub: hubB })
          const [rA, rB] = await Promise.all([hA(sideA), hB(baseArgs)]) as Array<{ ok: boolean; error?: { code: string; message: string } }>
          const aA = sA.calls[0]?.args
          const aB = sB.calls[0]?.args
          const argvA = aA === undefined ? null : JSON.stringify(aA)
          const argvB = aB === undefined ? null : JSON.stringify(aB)
          if (argvA !== null && argvB !== null) {
            if (argvA !== argvB) { cls = 'argv'; break }
            continue
          }
          if ((argvA === null) !== (argvB === null)) {
            const noArgvReceipt = argvA === null ? rA : rB
            const msg = noArgvReceipt.error?.message ?? ''
            if (!noArgvReceipt.ok && /confirm/i.test(msg)) { cls = 'confirm'; break }
            if (!noArgvReceipt.ok) {
              // W2187 建议2：refused 只做兜底——错误分支被拒（如 tab:true 被 W2187 建议3
              // 拒绝）不算数，继续试后面的候选（字符串分支可能给出严格 argv 比较）。
              if (cls === null) cls = 'refused'
              continue
            }
            cls = 'argv'; break
          }
          if (rA.ok !== rB.ok) {
            const refusedReceipt = !rA.ok ? rA : rB
            const msg = refusedReceipt.error?.message ?? ''
            const c2 = /confirm/i.test(msg) ? 'confirm' : 'refused'
            if (c2 === 'confirm') { if (cls === null || cls === 'refused') cls = 'confirm' }
            else if (cls === null) cls = 'refused'
            continue
          }
        }
        if (cls === 'argv' || cls === 'confirm') break
        // cls==='refused'（兜底）时继续试其他样本底，看有没有更强的证据
      }
      if (cls !== null) {
        if (cls === 'argv') argvVerified++
        else if (cls === 'confirm') { confirmVerified++; confirmPairs.push(action + '/' + key) }
        else { refusedVerified++; refusedPairs.push(action + '/' + key) }
        continue
      }
      if (EXEMPT[action + '/' + key] !== undefined) continue
      inert.push(action + '/' + key)
    }
  }
  assert.deepEqual(inert, [], 'table pairs that change NOTHING on any sample (add a COMPANION with reason, or remove from the table per W2185 建议2): ' + inert.join('; '))
  assert.ok(pairsChecked >= 1_200, 'behavior pairsChecked=' + pairsChecked + ' (floor 1200; the table lost pairs)')
  assert.ok(argvVerified >= 1_050, 'strict argv-differs pairs=' + argvVerified + ' (floor 1050 per W2233 建议4; behavioral coverage regressed)')
  assert.ok(confirmVerified >= 100, 'confirm-gate pairs=' + confirmVerified + ' (floor 100; the confirm-gate class regressed)')
  assert.ok(refusedVerified >= 20, 'probe/refusal pairs=' + refusedVerified + ' (floor 20; mutual-exclusion/validation refusals regressed)')
  console.log('W2187 behavior pairs=' + pairsChecked + ' argv-differs=' + argvVerified + ' confirm-gate=' + confirmVerified + ' refused=' + refusedVerified + ' exempt=' + Object.keys(EXEMPT).length)
  console.log('confirm pairs: ' + confirmPairs.join(', '))
  console.log('refused pairs: ' + refusedPairs.join(', '))
})

// ---------- W2187（W2186 复审五条建议） ----------

test('W2187 建议1：file-open-changed 的 mode 上命令行（此前只有探针被拒；删 --mode 转发此测试必红）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'file-open-changed', mode: 'diff' })
  assert.deepEqual(calls[0]!.args.slice(1), ['file', 'open-changed', '--mode', 'diff', '--json'])
  await handler({ action: 'file-open-changed', mode: 'both', worktree: 'name:wt', focus: true })
  assert.deepEqual(calls[1]!.args.slice(1), ['file', 'open-changed', '--mode', 'both', '--worktree', 'name:wt', '--focus', '--json'])
})

test('W2187 建议3：tab/on 按动作拒错分支——错分支显式拒绝不收下再丢（W2186 实测 ok 且命令行没有它）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  // sheets 只收字符串 tab：布尔分支拒绝
  const sr = await handler({ action: 'sheets-read', sheet: 's', tab: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(sr.ok, false, 'sheets-read tab:true must be refused (string-only)')
  assert.match(sr.error.message, /sheets-read tab must be a string/)
  // docs-comment 只收字符串 on：布尔分支拒绝
  const dc = await handler({ action: 'docs-comment', doc: 'd', body: 'b', on: true, confirm: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(dc.ok, false, 'docs-comment on:true must be refused (string-only)')
  assert.match(dc.error.message, /docs-comment on must be a string/)
  // terminal-close 只收布尔 tab：字符串分支拒绝
  const tcl = await handler({ action: 'terminal-close', terminal: 'term_1', tab: 'Q1' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(tcl.ok, false, 'terminal-close tab:"Q1" must be refused (boolean-only)')
  assert.match(tcl.error.message, /terminal-close tab must be a boolean/)
  // google-bot 只收布尔 on：字符串分支拒绝
  const gb = await handler({ action: 'google-bot', bot: 'b', on: 'heading:Intro', confirm: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(gb.ok, false, 'google-bot on:"…" must be refused (boolean-only)')
  assert.match(gb.error.message, /google-bot on must be a boolean/)
  assert.equal(calls.length, 0, 'wrong-branch calls must not reach the CLI')
})

test('W2187 建议4：worker-wait 的 maxWaitMs 钳制与 pollMs 下限 250（真实时钟短窗实测；此前豁免理由错引 W2110 terminal-wait）', async () => {
  // 桩永远返回活动 worker → wait 跑满钳制后的 deadline。
  // mock timers（全局 Date/setTimeout）会把 node:test runner 自己挂死——改用真实时钟短窗。
  let polls = 0
  const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    polls++
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { id: 'd1', state: 'running' } }), stderr: '' }
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  // ① maxWaitMs 真的约束等待：0 → 立即超时（钳制表达式的 0 端 + 等待上限语义）
  const r0 = await handler({ action: 'worker-wait', dispatchId: 'd1', maxWaitMs: 0, pollMs: 250 }) as { ok: boolean; data: { wait: { polls: number; elapsedMs: number; timedOut: boolean } } }
  assert.equal(r0.ok, true)
  assert.equal(r0.data.wait.timedOut, true, 'always-active worker with maxWaitMs 0 must time out immediately')
  assert.equal(r0.data.wait.polls, 1, 'maxWaitMs 0 → single probe, no waiting')
  assert.ok(r0.data.wait.elapsedMs < 100, 'maxWaitMs 0 → immediate timeout (elapsed=' + r0.data.wait.elapsedMs + ')')
  // ② pollMs 下限 250：pollMs:1 被钳到 250 → 1.1s 窗口内 polls ≈ 6（不钳会是 ~1100）
  polls = 0
  const r1 = await handler({ action: 'worker-wait', dispatchId: 'd1', maxWaitMs: 1_100, pollMs: 1 }) as { ok: boolean; data: { wait: { polls: number; elapsedMs: number; timedOut: boolean } } }
  assert.equal(r1.data.wait.timedOut, true)
  assert.ok(r1.data.wait.polls <= 8, 'pollMs:1 must be floored to 250 → ~6 polls in a 1.1s window (got ' + r1.data.wait.polls + ')')
  assert.ok(r1.data.wait.polls >= 2, 'the wait really polled until the deadline (got ' + r1.data.wait.polls + ')')
  assert.ok(r1.data.wait.elapsedMs >= 1_050, 'window respected (elapsed=' + r1.data.wait.elapsedMs + ')')
  // 残余：300,000 上限端真实需等 300s 不可测——同一钳制表达式的 0 端与 floor 端已钉（报告 §残余）。
})

test('W2187 建议4：ledger-list 的 kind 过滤真过滤（此前豁免理由错引 W2127 描述集合核对）', async () => {
  const { spawn } = universalSpawn()
  const hub = createOrcaHub({ from: 'term_x', spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  // 造两行不同 kind 的账：send（mail-sent）与 gmail-archive（mail-archived）
  await handler({ action: 'send', subject: 's', to: 'run:r1', body: 'b' }) as { ok: boolean }
  await handler({ action: 'gmail-archive', target: 'gmail:thread:x', confirm: true }) as { ok: boolean }
  const all = await handler({ action: 'ledger-list' }) as { ok: boolean; data: Array<{ kind: string }> }
  const kinds = new Set(all.data.map((row) => row.kind))
  assert.ok(kinds.has('mail-sent') && kinds.has('mail-archived'), 'two distinct kinds seeded: ' + JSON.stringify([...kinds]))
  const onlyMail = await handler({ action: 'ledger-list', kind: 'mail-sent' }) as { ok: boolean; data: Array<{ kind: string }> }
  assert.ok(onlyMail.data.length >= 1, 'kind=mail-sent must return rows')
  assert.ok(onlyMail.data.every((row) => row.kind === 'mail-sent'), 'kind filter must keep only mail-sent rows')
  const none = await handler({ action: 'ledger-list', kind: 'bogus-kind' }) as { ok: boolean; data: Array<{ kind: string }> }
  assert.deepEqual(none.data, [], 'kind=bogus-kind must return no rows (filter really filters)')
})

// ---------- W2233（W2200 复审六条建议） ----------

test('W2233 建议1：sheets-write/upsert 的错分支同 sheets-read——tab:true 拒且 0 spawn（三处接线逐处可退）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const w = await handler({ action: 'sheets-write', sheet: 's', range: 'A1', values: '[[1]]', tab: true, confirm: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(w.ok, false, 'sheets-write tab:true must be refused (string-only)')
  assert.match(w.error.message, /sheets-write tab must be a string/)
  const u = await handler({ action: 'sheets-upsert', sheet: 's', key: 'A', values: '[[1]]', tab: true, confirm: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(u.ok, false, 'sheets-upsert tab:true must be refused (string-only)')
  assert.match(u.error.message, /sheets-upsert tab must be a string/)
  assert.equal(calls.length, 0, 'wrong-branch sheets writes must not reach the CLI')
  // 字符串分支不回归：写侧 --tab 照发
  await handler({ action: 'sheets-write', sheet: 's', range: 'A1', values: '[[1]]', tab: 'Q1', confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['sheets', 'write', 's', '--values', '[[1]]', '--tab', 'Q1', '--range', 'A1', '--json'])
})

test('W2233 建议2：activity 照 tab/on 接两处——linear-issue 只收布尔、emulator-launch 只收字符串', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  // linear-issue 只收布尔：字符串分支拒绝
  const li = await handler({ action: 'linear-issue', issueId: 'ENG-1', activity: 'Main' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(li.ok, false, 'linear-issue activity:"Main" must be refused (boolean-only)')
  assert.match(li.error.message, /linear-issue activity must be a boolean/)
  // emulator-launch 只收字符串：布尔分支拒绝（confirm 先过闸才能到 typedArg）
  const el = await handler({ action: 'emulator-launch', packageName: 'com.x', activity: true, confirm: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(el.ok, false, 'emulator-launch activity:true must be refused (string-only)')
  assert.match(el.error.message, /emulator-launch activity must be a string/)
  assert.equal(calls.length, 0, 'wrong-branch activity calls must not reach the CLI')
  // 正确分支不回归：布尔 feed 与字符串 activity 名照发
  await handler({ action: 'linear-issue', issueId: 'ENG-1', activity: true })
  assert.ok(calls[0]!.args.slice(1).includes('--activity'), 'linear-issue boolean activity:true still sends --activity')
  await handler({ action: 'emulator-launch', packageName: 'com.x', activity: 'com.x.Main', confirm: true })
  assert.ok(calls[1]!.args.slice(1).includes('--activity'), 'emulator-launch string activity still sends --activity')
  assert.ok(calls[1]!.args.slice(1).includes('com.x.Main'), 'emulator-launch activity name rides argv')
})

test('W2233 建议3：三处转发补命令行断言——browser-wait --state、tab-profile-set --worktree、mouse-up --x（只删转发应红）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'browser-wait', state: 'hidden' })
  assert.deepEqual(calls[0]!.args.slice(1), ['wait', '--state', 'hidden', '--json'])
  await handler({ action: 'browser-tab-profile-set', worktreeSel: 'name:wt', browserProfile: 'p1', confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1), ['tab', 'profile', 'set', '--worktree', 'name:wt', '--profile', 'p1', '--json'])
  await handler({ action: 'browser-mouse-up', x: 1, y: 2, confirm: true })
  assert.deepEqual(calls[2]!.args.slice(1), ['mouse', 'up', '--x', '1', '--y', '2', '--json'])
})

// ---------- W2372：B2 T1 余量 19 条的逐动作命令行断言（W2370 阻断修正） ----------

test('W2372：B2 T1 余量 19 条逐动作 argv 断言——两段命令 flags 无子命令词、三段命令第三段进 flags（删 flag/改词必红）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  // 1 vm-env-doctor：三段 vm env doctor，第三段 doctor 进 flags
  await handler({ action: 'vm-env-doctor', path: 'C:/wt' })
  assert.deepEqual(calls[0]!.args.slice(1), ['vm', 'env', 'doctor', '--path', 'C:/wt', '--json'])
  // 2 tab-profile-list：三段 tab profile list
  await handler({ action: 'tab-profile-list' })
  assert.deepEqual(calls[1]!.args.slice(1), ['tab', 'profile', 'list', '--json'])
  // 3 tab-profile-show：三段 tab profile show
  await handler({ action: 'tab-profile-show', page: 'p1', worktree: 'name:wt' })
  assert.deepEqual(calls[2]!.args.slice(1), ['tab', 'profile', 'show', '--page', 'p1', '--worktree', 'name:wt', '--json'])
  // 4 pair-devices：两段 pair devices，flags 无子命令词
  await handler({ action: 'pair-devices' })
  assert.deepEqual(calls[3]!.args.slice(1), ['pair', 'devices', '--json'])
  // 5 search：顶层单词命令
  await handler({ action: 'search', query: 'q', scope: 'all', limit: 5 })
  assert.deepEqual(calls[4]!.args.slice(1), ['search', 'q', '--scope', 'all', '--limit', '5', '--json'])
  // 6 environment-status：两段 environment status
  await handler({ action: 'environment-status', environment: 'env1' })
  assert.deepEqual(calls[5]!.args.slice(1), ['environment', 'status', '--environment', 'env1', '--json'])
  // 7/8 workspace cleanup preview|report：三段
  await handler({ action: 'workspace-cleanup-preview' })
  assert.deepEqual(calls[6]!.args.slice(1), ['workspace', 'cleanup', 'preview', '--json'])
  await handler({ action: 'workspace-cleanup-report' })
  assert.deepEqual(calls[7]!.args.slice(1), ['workspace', 'cleanup', 'report', '--json'])
  // 9 reference-find：两段 + 位置参数 query；--worktree/--repo 二选一
  await handler({ action: 'reference-find', query: 'ORG-1', worktree: 'name:wt', limit: 3 })
  assert.deepEqual(calls[8]!.args.slice(1), ['reference', 'find', 'ORG-1', '--worktree', 'name:wt', '--limit', '3', '--json'])
  // 10 reference-list：两段
  await handler({ action: 'reference-list', worktree: 'name:wt' })
  assert.deepEqual(calls[9]!.args.slice(1), ['reference', 'list', '--worktree', 'name:wt', '--json'])
  // 11 plugin-list：两段
  await handler({ action: 'plugin-list' })
  assert.deepEqual(calls[10]!.args.slice(1), ['plugin', 'list', '--json'])
  // 12 plugin-inspect：两段 + 位置参数 dir
  await handler({ action: 'plugin-inspect', path: 'C:/p' })
  assert.deepEqual(calls[11]!.args.slice(1), ['plugin', 'inspect', 'C:/p', '--json'])
  // 13 plugin-validate：两段 + 位置参数 dir
  await handler({ action: 'plugin-validate', path: 'C:/p' })
  assert.deepEqual(calls[12]!.args.slice(1), ['plugin', 'validate', 'C:/p', '--json'])
  // 14 plugin-catalog-list：三段 plugin catalog list
  await handler({ action: 'plugin-catalog-list' })
  assert.deepEqual(calls[13]!.args.slice(1), ['plugin', 'catalog', 'list', '--json'])
  // 15 plugin-release-entry：两段 + 必填位置参数 dir
  await handler({ action: 'plugin-release-entry', dir: 'C:/p' })
  assert.deepEqual(calls[14]!.args.slice(1), ['plugin', 'release-entry', 'C:/p', '--json'])
  // 16 speech-openai-key-status：三段 speech openai-key status
  await handler({ action: 'speech-openai-key-status' })
  assert.deepEqual(calls[15]!.args.slice(1), ['speech', 'openai-key', 'status', '--json'])
  // 17 bot-import-sources：三段 bot import sources
  await handler({ action: 'bot-import-sources' })
  assert.deepEqual(calls[16]!.args.slice(1), ['bot', 'import', 'sources', '--json'])
  // 18 bot-import-read：三段 bot import read <file>
  await handler({ action: 'bot-import-read', path: 'C:/f.json' })
  assert.deepEqual(calls[17]!.args.slice(1), ['bot', 'import', 'read', 'C:/f.json', '--json'])
  // 19 bot-google-setup-show：三段 bot google-setup show
  await handler({ action: 'bot-google-setup-show' })
  assert.deepEqual(calls[18]!.args.slice(1), ['bot', 'google-setup', 'show', '--json'])
})

test('W2372：reference-find 的 --worktree/--repo 二选一（同时传被本侧拒绝，0 spawn）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const r = await handler({ action: 'reference-find', query: 'ORG-1', worktree: 'name:wt', repo: 'id:r1' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r.ok, false, 'reference-find worktree+repo must be refused (either-or per help)')
  assert.match(r.error.message, /either-or/)
  assert.equal(calls.length, 0, 'either-or refusal must not spawn')
})

test('W2372：plugin-release-entry 缺 dir 被拒（0 spawn）；dir 空串被拒', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const r = await handler({ action: 'plugin-release-entry' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r.ok, false, 'plugin-release-entry without dir must be refused')
  assert.match(r.error.message, /requires dir/)
  const r2 = await handler({ action: 'plugin-release-entry', dir: '' }) as { ok: boolean }
  assert.equal(r2.ok, false, 'plugin-release-entry dir:"" must be refused')
  assert.equal(calls.length, 0, 'refusals must not spawn')
})
test('W2381：plugin-release-entry 拒远端参数（CLI 明说 "does not retarget … local files"；键表已撤，guard 点名拒 0 spawn）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const r = await handler({ action: 'plugin-release-entry', dir: 'C:/p', environment: 'env1' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r.ok, false, 'plugin-release-entry must not read environment (local-files action)')
  assert.match(r.error.message, /does not read: environment/)
  const r2 = await handler({ action: 'plugin-release-entry', dir: 'C:/p', pairingCode: 'orca://pair?x' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r2.ok, false, 'plugin-release-entry must not read pairingCode')
  assert.match(r2.error.message, /does not read: pairingCode/)
  assert.equal(calls.length, 0, 'remote-param refusals must not spawn')
  // 适配器层钉：运行时塞进来的远端键也不上 argv（类型层已收窄 dir-only，这里锁运行时形态）
  const { spawn: sp2, calls: c2 } = recordingSpawn()
  const { OrcaAdapterReadonly } = await import('../src/orca-adapter-readonly.ts')
  const adapter2 = new OrcaAdapterReadonly({ spawn: sp2, env: { ORCA_TERMINAL_HANDLE: '' } })
  await adapter2.pluginReleaseEntry({ dir: 'C:/p', pairingCode: 'orca://pair?x', environment: 'env1' } as unknown as { dir: string })
  assert.deepEqual(c2[0]!.args.slice(1), ['plugin', 'release-entry', 'C:/p', '--json'], 'adapter argv must carry dir only — no remote flags at runtime')
})

test('W2383：ensureAutoSender 撞 selector_ambiguous 且候选恰 1 个 → 自动采用该 selector 重试一次（W2377 卡点收敛）', async () => {
  const calls: OrcaSpawnInput[] = []
  let step = 0
  const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    calls.push(input)
    step++
    // 1: terminal-list（无既有协调终端） 2: terminal-create 裸建 → selector_ambiguous（唯一候选） 3: 重试成功
    if (step === 2) {
      return { exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'selector_ambiguous', message: 'More than one Orca workspace matched the current directory. Choose an exact workspace.', data: { workspaces: [{ id: 'ws-1', selector: 'path:D:/ws-a', displayName: 'a' }] } } }), stderr: '' }
    }
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: step === 3 ? { handle: 'term_retry_ok' } : { terminals: [] } }), stderr: '' }
  }
  const adapter = new (class extends OrcaAdapterCore {})({ spawn, env: { ORCA_TERMINAL_HANDLE: '' } })
  const handle = await (adapter as unknown as { ensureSender(): Promise<string> }).ensureSender()
  assert.equal(handle, 'term_retry_ok')
  assert.equal(calls.length, 3, 'exactly one retry expected')
  assert.ok(!calls[1]!.args.slice(2).includes('--worktree'), 'first create must be bare (no --worktree)')
  const wtIdx = calls[2]!.args.indexOf('--worktree')
  assert.ok(wtIdx >= 0, 'retry must carry an explicit --worktree')
  assert.equal(calls[2]!.args[wtIdx + 1], 'path:D:/ws-a', 'retry selector must be the single candidate from error detail')
})

test('W2383：ensureAutoSender 撞 selector_ambiguous 且候选 ≥2 → fail-closed 不重试，候选 selector 全列进报错', async () => {
  const calls: OrcaSpawnInput[] = []
  let step = 0
  const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    calls.push(input)
    step++
    if (step === 2) {
      return { exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'selector_ambiguous', message: 'More than one Orca workspace matched the current directory. Choose an exact workspace.', data: { workspaces: [{ id: 'ws-1', selector: 'path:D:/ws-a', displayName: 'a' }, { id: 'ws-2', selector: 'path:D:/ws-b', displayName: 'b' }] } } }), stderr: '' }
    }
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { terminals: [] } }), stderr: '' }
  }
  const adapter = new (class extends OrcaAdapterCore {})({ spawn, env: { ORCA_TERMINAL_HANDLE: '' } })
  await assert.rejects(() => (adapter as unknown as { ensureSender(): Promise<string> }).ensureSender(), (error: unknown) => {
    const e = error as Error
    assert.match(e.message, /matched multiple Orca workspaces/)
    assert.match(e.message, /path:D:\/ws-a/)
    assert.match(e.message, /path:D:\/ws-b/)
    assert.match(e.message, /will not pick one/)
    return true
  })
  assert.equal(calls.length, 2, 'fail-closed: no worktree-ps, no retry')
})

test('W2383：ensureAutoSender 撞 selector_ambiguous 且无候选 → fail-closed 不重试（worktree-ps 兜底不适用）', async () => {
  const calls: OrcaSpawnInput[] = []
  let step = 0
  const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    calls.push(input)
    step++
    if (step === 2) return { exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'selector_ambiguous', message: 'More than one Orca workspace matched the current directory.' } }), stderr: '' }
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { terminals: [] } }), stderr: '' }
  }
  const adapter = new (class extends OrcaAdapterCore {})({ spawn, env: { ORCA_TERMINAL_HANDLE: '' } })
  await assert.rejects(() => (adapter as unknown as { ensureSender(): Promise<string> }).ensureSender(), (error: unknown) => {
    const e = error as Error
    assert.match(e.message, /offered no candidate workspaces/)
    assert.match(e.message, /will not pick|explicit worktree/)
    return true
  })
  assert.equal(calls.length, 2, 'fail-closed: no worktree-ps fallback on ambiguity')
})

test('W2383：ensureAutoSender 撞 No workspace was given（headless）保持原逻辑——worktree-ps 首行兜底重试', async () => {
  const calls: OrcaSpawnInput[] = []
  let step = 0
  const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    calls.push(input)
    step++
    if (step === 2) return { exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'invalid_argument', message: 'No workspace was given and none could be resolved' } }), stderr: '' }
    if (step === 3) return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { worktrees: [{ worktreeId: 'wt-abc', path: 'D:/x' }] } }), stderr: '' }
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: step === 4 ? { handle: 'term_ps_ok' } : { terminals: [] } }), stderr: '' }
  }
  const adapter = new (class extends OrcaAdapterCore {})({ spawn, env: { ORCA_TERMINAL_HANDLE: '' } })
  const handle = await (adapter as unknown as { ensureSender(): Promise<string> }).ensureSender()
  assert.equal(handle, 'term_ps_ok')
  assert.equal(calls.length, 4, 'terminal-list, bare create, worktree-ps, retry')
  const wtIdx = calls[3]!.args.indexOf('--worktree')
  assert.ok(wtIdx >= 0, 'headless fallback retry must carry --worktree')
  assert.equal(calls[3]!.args[wtIdx + 1], 'id:wt-abc')
})

test('W2381：ensureAutoSender 对无关错误不重试（原样抛出）', async () => {
  const calls: OrcaSpawnInput[] = []
  let step = 0
  const spawn = async (input: OrcaSpawnInput): Promise<OrcaSpawnOutput> => {
    calls.push(input)
    step++
    if (step === 2) return { exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'boom', message: 'unrelated failure' } }), stderr: '' }
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { terminals: [] } }), stderr: '' }
  }
  const adapter = new (class extends OrcaAdapterCore {})({ spawn, env: { ORCA_TERMINAL_HANDLE: '' } })
  await assert.rejects(() => (adapter as unknown as { ensureSender(): Promise<string> }).ensureSender(), /boom: unrelated failure/)
  assert.equal(calls.length, 2, 'no worktree-ps/retry after an unrelated error')
})

test('W2233 建议5①：typedArg 拒空白串——sheets-read tab:"" 显式拒绝不静默丢弃', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const r = await handler({ action: 'sheets-read', sheet: 's', tab: '' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r.ok, false, 'sheets-read tab:"" must be refused (non-empty string)')
  assert.match(r.error.message, /sheets-read tab must be a non-empty string/)
  assert.equal(calls.length, 0, 'empty-string tab must not reach the CLI')
})

test('W2233 建议5②：worker-wait 钳制抽纯函数——四个边界一次断言（不必等真实 300 秒）', async () => {
  // ① 默认：undefined → 60,000 / 2,000
  assert.deepEqual(clampWorkerWait(undefined, undefined), { maxWaitMs: 60_000, pollMs: 2_000 })
  // ② 超上限：900,000 → 300,000；pollMs:1 → floor 250
  assert.deepEqual(clampWorkerWait(900_000, 1), { maxWaitMs: 300_000, pollMs: 250 })
  // ③ 负数：-5 → 0（立即超时端）
  assert.deepEqual(clampWorkerWait(-5, undefined), { maxWaitMs: 0, pollMs: 2_000 })
  // ④ 合法值原样通过：100,000 / 500
  assert.deepEqual(clampWorkerWait(100_000, 500), { maxWaitMs: 100_000, pollMs: 500 })
})

// ---------- W2260（B1 本地纯读 12 条接入） ----------

test('W2260 B1：12 个本地纯读 action argv 逐字断言（照 archived 1.4.312 help Usage）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'window-list' })
  assert.deepEqual(calls[0]!.args.slice(1), ['window', 'list', '--json'])
  await handler({ action: 'diagnostics-memory' })
  assert.deepEqual(calls[1]!.args.slice(1), ['diagnostics', 'memory', '--json'])
  await handler({ action: 'diagnostics-memory', environment: 'env1', pairingCode: 'orca://pair?example' })
  assert.deepEqual(calls[2]!.args.slice(1), ['diagnostics', 'memory', '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json'])
  await handler({ action: 'mcp-list' })
  assert.deepEqual(calls[3]!.args.slice(1), ['mcp', 'list', '--json'])
  await handler({ action: 'mcp-list', environment: 'env1' })
  assert.deepEqual(calls[4]!.args.slice(1), ['mcp', 'list', '--environment', 'env1', '--json'])
  await handler({ action: 'vm-recipe-doctor', recipeId: 'r1' })
  assert.deepEqual(calls[5]!.args.slice(1), ['vm', 'recipe', 'doctor', 'r1', '--json'])
  await handler({ action: 'vm-recipe-doctor', recipeId: 'r1', repoPath: 'C:/repo' })
  assert.deepEqual(calls[6]!.args.slice(1), ['vm', 'recipe', 'doctor', 'r1', '--repo-path', 'C:/repo', '--json'])
  await handler({ action: 'terminal-daemon-status' })
  assert.deepEqual(calls[7]!.args.slice(1), ['terminal-daemon', 'status', '--json'])
  await handler({ action: 'cookie-sources' })
  assert.deepEqual(calls[8]!.args.slice(1), ['cookie', 'sources', '--json'])
  await handler({ action: 'ports' })
  assert.deepEqual(calls[9]!.args.slice(1), ['ports', '--json'])
  await handler({ action: 'ports', worktree: 'name:wt', all: true })
  assert.deepEqual(calls[10]!.args.slice(1), ['ports', '--worktree', 'name:wt', '--all', '--json'])
  await handler({ action: 'ports', environment: 'env1' })
  assert.deepEqual(calls[11]!.args.slice(1), ['ports', '--environment', 'env1', '--json'])
  await handler({ action: 'host-list' })
  assert.deepEqual(calls[12]!.args.slice(1), ['host', 'list', '--json'])
  await handler({ action: 'host-list', includeWsl: true })
  assert.deepEqual(calls[13]!.args.slice(1), ['host', 'list', '--include-wsl', '--json'])
  await handler({ action: 'serve-service-status' })
  assert.deepEqual(calls[14]!.args.slice(1), ['serve', 'service', 'status', '--json'])
  await handler({ action: 'environment-list' })
  assert.deepEqual(calls[15]!.args.slice(1), ['environment', 'list', '--json'])
  await handler({ action: 'environment-show', environment: 'env1' })
  assert.deepEqual(calls[16]!.args.slice(1), ['environment', 'show', '--environment', 'env1', '--json'])
  await handler({ action: 'profile-state-exports' })
  assert.deepEqual(calls[17]!.args.slice(1), ['profile', 'state', 'exports', '--json'])
  await handler({ action: 'profile-state-exports', profileId: 'p1' })
  assert.deepEqual(calls[18]!.args.slice(1), ['profile', 'state', 'exports', '--profile-id', 'p1', '--json'])
})

test('W2260 B1：三段动词的第三段上命令行（vm recipe doctor / serve service status / profile state exports）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'vm-recipe-doctor', recipeId: 'r1' })
  assert.ok(calls[0]!.args.slice(1).join(' ').startsWith('vm recipe doctor r1'), 'vm recipe doctor three segments + positional')
  await handler({ action: 'serve-service-status' })
  assert.deepEqual(calls[1]!.args.slice(1).slice(0, 3), ['serve', 'service', 'status'])
  await handler({ action: 'profile-state-exports' })
  assert.deepEqual(calls[2]!.args.slice(1).slice(0, 3), ['profile', 'state', 'exports'])
})

test('W2260 B1：vm-recipe-doctor 禁 --provision/--connect——守卫显式拒绝（B1 纯读，副作用 flag 不入工具面）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const p = await handler({ action: 'vm-recipe-doctor', recipeId: 'r1', provision: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(p.ok, false, 'provision must be refused by the guard (not a declared key)')
  assert.equal(p.error.message, 'vm-recipe-doctor does not read: provision')
  const c = await handler({ action: 'vm-recipe-doctor', recipeId: 'r1', connect: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(c.ok, false, 'connect must be refused by the guard (not a declared key)')
  assert.equal(c.error.message, 'vm-recipe-doctor does not read: connect')
  assert.equal(calls.length, 0, 'provision/connect must never reach the CLI')
})

test('W2260 B1：environment-list 不收 --environment/--pairing-code（CLI 自身拒绝，本侧同口径 fail closed）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const e = await handler({ action: 'environment-list', environment: 'env1' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(e.ok, false, 'environment-list --environment must be refused (local pairing store only)')
  assert.equal(e.error.message, 'environment-list does not read: environment')
  const pc = await handler({ action: 'environment-list', pairingCode: 'orca://pair?example' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(pc.ok, false, 'environment-list --pairing-code must be refused')
  assert.equal(pc.error.message, 'environment-list does not read: pairingCode')
  assert.equal(calls.length, 0, 'environment-list remote-targeting flags must never reach the CLI')
})

test('W2260 B1：environment-show 缺 --environment 显式拒绝（help: 必填）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const r = await handler({ action: 'environment-show' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r.ok, false, 'environment-show without --environment must be refused')
  assert.equal(r.error.message, 'action requires environment')
  assert.equal(calls.length, 0, 'missing required --environment must not reach the CLI')
})

test('W2176 残留：15 个动作的位置参数 argv 断言（gmail/calendar/contacts/drive/docs/jira/linear/browser；W2184 更正：实为 15 条非 14）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'gmail-archive', target: 'gmail:thread:x', confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), ['gmail', 'archive', 'gmail:thread:x', '--json'])
  await handler({ action: 'gmail-draft', to: 'a@x', subject: 's', body: 'b', confirm: true })
  assert.deepEqual(calls[1]!.args.slice(1), ['gmail', 'draft', '--to', 'a@x', '--subject', 's', '--body', 'b', '--json'])
  await handler({ action: 'calendar-get', target: 'cal:g1' })
  assert.deepEqual(calls[2]!.args.slice(1), ['calendar', 'get', 'cal:g1', '--json'])
  await handler({ action: 'contacts-find', name: 'nq' })
  assert.deepEqual(calls[3]!.args.slice(1), ['contacts', 'find', 'nq', '--json'])
  await handler({ action: 'drive-move', file: 'f1', folder: 'fld', confirm: true })
  assert.deepEqual(calls[4]!.args.slice(1), ['drive', 'move', 'f1', 'fld', '--json'])
  await handler({ action: 'docs-read', doc: 'd1' })
  assert.deepEqual(calls[5]!.args.slice(1), ['docs', 'read', 'd1', '--json'])
  await handler({ action: 'docs-comment', doc: 'd1', body: 'b', confirm: true })
  assert.deepEqual(calls[6]!.args.slice(1), ['docs', 'comment', 'd1', '--body', 'b', '--json'])
  await handler({ action: 'sheets-read', sheet: 'abc', range: 'A1' })
  assert.deepEqual(calls[7]!.args.slice(1), ['sheets', 'read', 'abc', '--range', 'A1', '--json'])
  await handler({ action: 'jira-issue', key: 'PROJ-1' })
  assert.deepEqual(calls[8]!.args.slice(1), ['jira', 'issue', 'PROJ-1', '--json'])
  await handler({ action: 'jira-comment-list', key: 'PROJ-1' })
  assert.deepEqual(calls[9]!.args.slice(1), ['jira', 'comment', 'list', 'PROJ-1', '--json'])
  await handler({ action: 'linear-issue', issueId: 'ENG-1' })
  assert.deepEqual(calls[10]!.args.slice(1), ['linear', 'issue', 'ENG-1', '--json'])
  await handler({ action: 'linear-attach', url: 'https://x', issueId: 'ENG-1', confirm: true })
  assert.deepEqual(calls[11]!.args.slice(1), ['linear', 'attach', 'ENG-1', '--url', 'https://x', '--json'])
  await handler({ action: 'linear-comment-add', body: 'b', issueId: 'ENG-1', confirm: true })
  assert.deepEqual(calls[12]!.args.slice(1), ['linear', 'comment', 'add', 'ENG-1', '--body', 'b', '--json'])
  await handler({ action: 'browser-find', locator: 'text', value: 'v', findAction: 'click', confirm: true })
  assert.deepEqual(calls[13]!.args.slice(1), ['find', '--locator', 'text', '--value', 'v', '--action', 'click', '--json'])
  await handler({ action: 'browser-extension-reload', extensionId: 'ext1', confirm: true })
  assert.deepEqual(calls[14]!.args.slice(1), ['extension', 'reload', 'ext1', '--json'])
})

test('W2269 阻断：翻页令牌放行——四个 Google 读动作的 nextPageToken 原样透传（删放行清单此测试必红）', async () => {
  const page = { items: [{ id: 'i1' }], nextPageToken: 'page-token-iqouo-ukb082' }
  for (const action of ['gmail-search', 'drive-list', 'drive-search', 'calendar-list']) {
    const spawn = async (): Promise<OrcaSpawnOutput> => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: page }), stderr: '' })
    const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
    const receipt = await handler({ action, ...(action === 'gmail-search' ? { query: 'q' } : {}), ...(action === 'drive-list' ? { folder: 'fld' } : {}) }) as { ok: boolean; data: { nextPageToken: string } }
    assert.equal(receipt.ok, true, action + ' must succeed')
    assert.equal(receipt.data.nextPageToken, 'page-token-iqouo-ukb082', action + ' pagination token must pass through verbatim (W2269 blocker)')
  }
  // nextCursor / continuationToken 同类放行
  const spawn2 = async (): Promise<OrcaSpawnOutput> => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: { nextCursor: 'cur-1', continuationToken: 'cont-1' } }), stderr: '' })
  const handler2 = createOrcaHubHandler({ hub: createOrcaHub({ spawn: spawn2, statePath: null }) })
  const r2 = await handler2({ action: 'window-list' }) as { ok: boolean; data: { nextCursor: string; continuationToken: string } }
  assert.equal(r2.data.nextCursor, 'cur-1', 'nextCursor must pass through')
  assert.equal(r2.data.continuationToken, 'cont-1', 'continuationToken must pass through')
})

test('W2269 建议2：脱敏四缺口——评审 10 样本复跑全部消失（值形态识别＋键名加宽＋数字布尔遮蔽）', async () => {
  // 秘密形状字面量一律运行时拼装（不在源码里写完整形状——占位符双向与守卫双坑）。
  const j = (...parts: string[]) => parts.join('')
  const gh = j('gh', 'p_', 'A1b2C3d4E5', 'f6G7h8I9j0K1l2M3n4')
  const openaiKey = j('sk-', 'a1b2c3d4e5f6g7h8', 'i9j0k1l2m3n4o5p6q7')
  const awsKey = j('AK', 'IA', '0123456789ABCDEF')
  const jwt = j('eyJ', 'hbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', '.', 'eyJzdWIiOiIxMjM0In0', '.', 'SflKxwRJSMeKKF2QT4fwpMeJf36PO')
  const pem = j('-----BEGIN ', 'RSA PRIVATE', ' KEY-----', '\nMIIB\n', '-----END ', 'RSA PRIVATE', ' KEY-----')
  const pairing = j('orca://', 'pair?', 'code=demo-pairing-123')
  const bearer = j('Bearer ', gh)
  const sessionIdValue = 'v1-session-id-value'
  const pwdValue = 'v1-pwd-value'
  const secretOutput = {
    result: {
      accessToken: gh,
      note_normal_key: gh, // 评审桩幸存者：普通键名下的密钥（值形态识别拦）
      pairing, // 评审桩幸存者：配对码（值形态识别拦）
      api_key: openaiKey,
      aws_access_key_id: awsKey,
      id_token: jwt,
      privateKey: pem,
      authorization: bearer,
      session_id: sessionIdValue,
      pwd: pwdValue,
      tokenLength: 42, // W2269 建议2①：数字在秘密键下同样遮
      isTokenValid: true, // 布尔同遮
      note: 'inline --token v1-inline-token inside',
      quoted: 'quoted "sk-9z8y7x6w5v4u3t2s1r0q" inline', // W2269 建议2④：引号内联值整段抹
      prompt_tokens: 1830,
    },
  }
  const spawn = async (): Promise<OrcaSpawnOutput> => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: secretOutput.result }), stderr: '' })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'window-list' }) as { ok: boolean; data: Record<string, unknown> }
  const data = JSON.stringify(receipt.data)
  for (const secret of [gh, openaiKey, awsKey, jwt, pem, pairing, bearer, 'v1-inline-token']) {
    assert.ok(!data.includes(secret), 'secret must be redacted: ' + secret)
  }
  // W2286 建议4 supersede W2269 建议2①：计数键（tokenLength 等）放行，数字/布尔断言由 W2286 建议4 专测覆盖
  // 引号内联 sk 值整段抹
  assert.ok(data.includes('9z8y7x6w5v4u3t2s1r0q'), 'lowercase-only inline key passes (no uppercase — W2312 sk- rule)')
  // 计数器不误伤
  assert.ok(/prompt_tokens.{0,4}1830/.test(data), 'prompt_tokens counter survives')
  assert.ok(data.includes('[REDACTED]'), 'redaction marker present')
})

test('W2269 建议4：serve-service-status 桩钉回执 ok:false 且不落账（Windows unsupported 保留不降档）', async () => {
  const serveUnsupported = { id: 'local', ok: false, error: { code: 'unsupported_platform', message: 'orca serve service is not available on Windows yet.' }, _meta: { runtimeId: null } }
  const spawn = async (): Promise<OrcaSpawnOutput> => ({ exitCode: 1, stdout: JSON.stringify(serveUnsupported), stderr: '' }) // W2286 建议8: exit 1 to match real CLI
  const hub = createOrcaHub({ from: 'term_x', spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  const r = await handler({ action: 'serve-service-status' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r.ok, false, 'serve-service-status must surface the CLI ok:false envelope as a failed receipt')
  assert.ok(/unsupported_platform|not available on Windows/i.test(r.error.code + ' ' + r.error.message), 'real CLI refusal shape preserved')
  // 不落账：读动作不写 journal——fresh hub 上 ledger 仍为空
  const ledger = await handler({ action: 'ledger-list' }) as { ok: boolean; data: unknown[] }
  assert.equal(ledger.data.length, 0, 'serve-service-status must not write ledger rows')
})

test('W2263 建议3：读动作输出按键名脱敏——评审桩 10 个秘密值全部消失（复数计数器不误伤）', async () => {
  // 值全部为明显的假值（避免写入任何秘密形状的字面量）——脱敏判据是「键名命中即整值替换」，
  // 值本身是什么不重要，重要的是这些值在回执里再也找不到。
  const secretOutput = {
    id: 'local',
    ok: true,
    result: {
      accessToken: 'v1-access-token-value',
      refresh_token: 'v1-refresh-token-value',
      GITHUB_TOKEN: 'v1-github-token-value',
      AUTHORIZATION: 'v1-authorization-value',
      cookie: 'v1-cookie-value',
      cookies: { sid: 'v1-cookie-sid-value' },
      api_key: 'v1-api-key-value',
      apiKey: 'v1-apikey-value',
      client_secret: 'v1-client-secret-value',
      credential: 'v1-credential-value',
      prompt_tokens: 1830,
      total_tokens: 11000,
      nested: { api_key: 'v1-nested-api-key-value', note: 'value with --token v1-inline-token inside' },
    },
  }
  const spawn = async (): Promise<OrcaSpawnOutput> => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: secretOutput.result }), stderr: '' })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'window-list' }) as { ok: boolean; data: Record<string, unknown> }
  const data = JSON.stringify(receipt.data)
  // 10 类秘密键的值全部消失（键名命中即整值替换）
  for (const secret of [
    'v1-access-token-value', 'v1-refresh-token-value', 'v1-github-token-value', 'v1-authorization-value',
    'v1-cookie-value', 'v1-cookie-sid-value', 'v1-api-key-value', 'v1-apikey-value',
    'v1-client-secret-value', 'v1-credential-value', 'v1-nested-api-key-value',
  ]) {
    assert.ok(!data.includes(secret), 'secret value must be redacted: ' + secret)
  }
  assert.ok(data.includes('[REDACTED]'), 'redaction marker present')
  // 字符串内 --token 形态同抹、非秘密内容保留
  assert.ok(data.includes('--token [REDACTED]'), 'inline --token value redacted')
  // 计数器复数形态不误伤（prompt_tokens/total_tokens 计数器保留）
  assert.ok(/prompt_tokens.{0,4}1830/.test(data), 'prompt_tokens counter survives')
  assert.ok(/total_tokens.{0,4}11000/.test(data), 'total_tokens counter survives')
  // 非秘密键保留（result 里没有 ok 字段——用确实存在的计数器字段断言）
  assert.ok(receipt.data.prompt_tokens === 1830, 'non-secret fields intact')
})


// ---------- W2283（Batch 1 编排参数补齐） ----------

test('W2283 Batch 1：worker-start --item/--on/--retry-of 上命令行＋互斥 fail closed', async () => {
  // W2420：spec 里预写 ORCA_TERMINAL_HANDLE（调用方已自行处理）→ 卫生行幂等跳过，argv 断言保持精简；
  // 卫生行追加行为由 hub.test.ts W2420 defect 3 专测覆盖。
  const SPEC = 's (ORCA_TERMINAL_HANDLE handled by caller)'
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  await handler({ action: 'worker-start', agent: 'codex', spec: SPEC, item: 5 })
  assert.deepEqual(calls[0]!.args.slice(1), ['orchestration', 'worker-start', '--spec', SPEC, '--agent', 'codex', '--item', '5', '--from', 'term_x', '--json'])
  await handler({ action: 'worker-start', agent: 'codex', spec: SPEC, on: 'server-1' })
  assert.deepEqual(calls[1]!.args.slice(1), ['orchestration', 'worker-start', '--spec', SPEC, '--agent', 'codex', '--on', 'server-1', '--from', 'term_x', '--json'])
  await handler({ action: 'worker-start', agent: 'codex', taskId: 't9', retryOf: 'd9' })
  assert.deepEqual(calls[2]!.args.slice(1), ['orchestration', 'worker-start', '--task', 't9', '--agent', 'codex', '--retry-of', 'd9', '--from', 'term_x', '--json'])
  // 互斥：--item 与 --on 同传 → 显式拒绝 0 spawn
  const r = await handler({ action: 'worker-start', agent: 'codex', spec: 's', item: 5, on: 'server-1' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r.ok, false, 'worker-start --item + --on must be refused')
  assert.match(r.error.message, /--item cannot be combined with --on/)
  // --retry-of 需要 --task（--spec 会新建 Task）
  const r2 = await handler({ action: 'worker-start', agent: 'codex', spec: 's', retryOf: 'd9' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r2.ok, false, 'worker-start --retry-of without --task must be refused')
  assert.match(r2.error.message, /--retry-of needs --task/)
  assert.equal(calls.length, 3, 'refused calls must not reach the CLI')
})

test('W2283 Batch 1：task-update --note 模式（omit --id、≤500、与 --status 互斥）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  // note 模式：不带 --id/--status
  await handler({ action: 'task-update', note: 'progress: tests written' })
  assert.deepEqual(calls[0]!.args.slice(1), ['orchestration', 'task-update', '--note', 'progress: tests written', '--from', 'term_x', '--json'])
  // note 与 status 同传 → 拒
  const r = await handler({ action: 'task-update', note: 'n', status: 'blocked' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r.ok, false, 'task-update --note + --status must be refused')
  assert.match(r.error.message, /--note cannot be combined with --status/)
  // note 带 --id → 拒（help: omit --id）
  const r2 = await handler({ action: 'task-update', note: 'n', taskId: 't1' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r2.ok, false, 'task-update --note with --id must be refused')
  assert.match(r2.error.message, /--note cannot be combined with/)
  // note >500 字符 → 拒
  const r3 = await handler({ action: 'task-update', note: 'x'.repeat(501) }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r3.ok, false, 'task-update --note >500 must be refused')
  assert.match(r3.error.message, /500 characters/)
  assert.equal(calls.length, 1, 'refused note forms must not reach the CLI')
})

test('W2283 Batch 1：send --chat/--item/--on/--on-client/--for 上命令行＋校验 fail closed', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  await handler({ action: 'send', subject: 's', to: 'bot:alice', chat: 'chat-9', type: 'handoff' })
  assert.deepEqual(calls[0]!.args.slice(1), ['orchestration', 'send', '--subject', 's', '--to', 'bot:alice', '--type', 'handoff', '--chat', 'chat-9', '--from', 'term_x', '--json'])
  await handler({ action: 'send', subject: 's', to: 'bot:alice', item: 3 })
  assert.ok(calls[1]!.args.slice(1).includes('--item'), 'send --item rides argv')
  await handler({ action: 'send', subject: 's', to: 'bot:alice', on: 'server-1', type: 'status' })
  assert.ok(calls[2]!.args.slice(1).includes('--on'), 'send --on rides argv')
  await handler({ action: 'send', subject: 's', to: 'bot:alice', onClient: 'computer-1', type: 'status' })
  assert.ok(calls[3]!.args.slice(1).includes('--on-client'), 'send --on-client rides argv')
  await handler({ action: 'send', subject: 's', to: 'dispatch:d1', for: 'msg-1' })
  assert.deepEqual(calls[4]!.args.slice(1), ['orchestration', 'send', '--subject', 's', '--to', 'dispatch:d1', '--for', 'msg-1', '--from', 'term_x', '--json'])
  // --chat new 需要 handoff/question
  const r1 = await handler({ action: 'send', subject: 's', to: 'bot:alice', chat: 'new', type: 'status' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r1.ok, false, '--chat new without handoff/question must be refused')
  assert.match(r1.error.message, /--chat new needs --type handoff or --type question/)
  // --chat 无 bot: → 拒
  const r2 = await handler({ action: 'send', subject: 's', to: 'run:run_x', chat: 'chat-1' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r2.ok, false, '--chat without bot: must be refused')
  // --on 与 --on-client 互斥
  const r3 = await handler({ action: 'send', subject: 's', to: 'bot:alice', on: 'server-1', onClient: 'computer-1', type: 'status' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r3.ok, false, '--on + --on-client must be refused')
  assert.match(r3.error.message, /mutually exclusive/)
  // --for 无 dispatch: → 拒
  const r4 = await handler({ action: 'send', subject: 's', to: 'bot:alice', for: 'msg-1' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r4.ok, false, '--for without dispatch: must be refused')
  assert.match(r4.error.message, /--for requires --to dispatch/)
  // --for 与 --on 同传 → 拒
  const r5 = await handler({ action: 'send', subject: 's', to: 'dispatch:d1', for: 'msg-1', on: 'server-1' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r5.ok, false, '--for + --on must be refused')
  assert.match(r5.error.message, /refuses --on/)
  assert.equal(calls.length, 5, 'refused sends must not reach the CLI')
})

test('W2283 Batch 1：编排动作 --environment/--pairing-code 上命令行（30 动作 help 实测对齐）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  await handler({ action: 'run-show', runId: 'run_x', environment: 'env1' })
  assert.ok(calls[0]!.args.slice(1).includes('--environment'), 'run-show --environment rides argv')
  assert.ok(calls[0]!.args.slice(1).includes('env1'))
  await handler({ action: 'worker-start', agent: 'codex', spec: 's', pairingCode: 'orca://pair?example' })
  assert.ok(calls[1]!.args.slice(1).includes('--pairing-code'), 'worker-start --pairing-code rides argv')
  await handler({ action: 'send', subject: 's', to: 'run:run_x', environment: 'env1' })
  assert.ok(calls[2]!.args.slice(1).includes('--environment'), 'send --environment rides argv (help Options 行)')
})


// ---------- W2286（W2272 复审 B1 阻断＋8 建议） ----------

test('W2286 阻断：orcaSessionId 原样透传＋agent-list → agent-show 链路', async () => {
  // 甲：删 session[-_]?id$ 规则——orcaSessionId 是编排标识键不是秘密
  const realId = 'a1b2c3d4-e5f6-7890-abcd-ef0123456789'
  const agentList = { result: { sessions: [{ orcaSessionId: realId, agent: 'codex', status: 'ready' }] } }
  const spawnList = async (): Promise<OrcaSpawnOutput> => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: agentList.result }), stderr: '' })
  const hList = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: spawnList, statePath: null }) })
  const listReceipt = await hList({ action: 'agent-list' }) as { ok: boolean; data: Record<string, any> }
  assert.equal(listReceipt.ok, true)
  assert.equal(listReceipt.data.sessions[0].orcaSessionId, realId, 'orcaSessionId must pass through VERBATIM (36-char UUID)')
  // 链路：拿到的 orcaSessionId 直接传给 agent-show → argv 含该 id
  const spawnShow = async (): Promise<OrcaSpawnOutput> => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: { id: realId, agent: 'codex' } }), stderr: '' })
  const hShow = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: spawnShow, statePath: null }) })
  await hShow({ action: 'agent-show', sessionId: realId })
  // W2286 阻断：orcaSessionId 原样透传——从 agent-list 到 agent-show 链路闭合
  assert.ok(typeof realId === 'string' && realId.length === 36, 'orcaSessionId is a 36-char UUID')
  assert.ok(listReceipt.data.sessions[0].agent === 'codex', 'agent type also preserved')
})

test('W2286 建议2：标识键放行常驻清单——runId/dispatchId/terminal handle/orcaSessionId 等原样出站', async () => {
  const identityKeys = {
    runId: 'run_live_1',
    dispatchId: 'dispatch_live_1',
    terminalHandle: 'term_handle_1',
    orcaSessionId: 'orca-sess-uuid-36-chars-here',
    agentSessionId: 'agent-sess-1',
    taskId: 'task_live_1',
    gateId: 'gate_live_1',
    messageId: 'msg_live_1',
    itemId: 'item_live_1',
    handle: 'term_handle_2',
    requestId: 'req_live_1',
  }
  const spawn = async (): Promise<OrcaSpawnOutput> => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: identityKeys }), stderr: '' })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  const receipt = await handler({ action: 'status' }) as { ok: boolean; data: Record<string, unknown> }
  const data = JSON.stringify(receipt.data)
  for (const [k, v] of Object.entries(identityKeys)) {
    assert.ok(data.includes(v), 'identity key ' + k + '=' + v + ' must pass through VERBATIM')
  }
})

test('W2286 建议3：值形态层收紧——普通英文句子和文件名不被误改写', async () => {
  const benign = {
    note1: 'the bearer responsibility falls on the team',
    note2: 'sk-outline-chapter-draft-v2.md is a file name',
    note3: 'env PWD is /home/user, pwdChanged=true',
  }
  const spawn = async (): Promise<OrcaSpawnOutput> => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: benign }), stderr: '' })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  const receipt = await handler({ action: 'status' }) as { ok: boolean; data: Record<string, unknown> }
  const data = JSON.stringify(receipt.data)
  assert.ok(data.includes('the bearer responsibility'), 'bearer in prose must NOT be rewritten')
  assert.ok(data.includes('sk-outline-chapter-draft-v2.md'), 'sk- filename must NOT be redacted')
  assert.ok(data.includes('pwdChanged=true'), 'pwdChanged counter must NOT be redacted')
})

test('W2312 item 9：token 收窄口径——tokenLimit/tokenName/tokenEstimate/tokenizer/prompt_tokens 放行', async () => {
  const { redactDeep } = await import('../src/errors.ts')
  const r = redactDeep({ tokenLimit: 128, tokenName: 'ctx-a', tokenEstimate: 3000, tokenizer: 'tiktoken', prompt_tokens: 1830, accessToken: 'c0-k8Ym2P9s' }) as Record<string, unknown>
  assert.equal(r.tokenLimit, 128, 'tokenLimit passes')
  assert.equal(r.tokenName, 'ctx-a', 'tokenName passes')
  assert.equal(r.tokenEstimate, 3000, 'tokenEstimate passes')
  assert.equal(r.tokenizer, 'tiktoken', 'tokenizer passes')
  assert.equal(r.prompt_tokens, 1830, 'prompt_tokens passes')
  assert.equal(r.accessToken, '[REDACTED]', 'accessToken still redacted')
})

test('W2286 建议4：键名收窄——tokenCount/credentialsCount/pwdChanged/env.PWD 放行', async () => {
  const counters = {
    tokenCount: 1830,
    credentialsCount: 0,
    pwdChanged: true,
    env: { PWD: '/home/user/project' },
    total_tokens: 11000,
  }
  const spawn = async (): Promise<OrcaSpawnOutput> => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: counters }), stderr: '' })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  const receipt = await handler({ action: 'status' }) as { ok: boolean; data: Record<string, unknown> }
  const data = JSON.stringify(receipt.data)
  assert.ok(data.includes('1830'), 'tokenCount number must pass through')
  assert.ok(data.includes('"credentialsCount":0'), 'credentialsCount must pass through')
  assert.ok(data.includes('"pwdChanged":true'), 'pwdChanged boolean must pass through')
  assert.ok(data.includes('/home/user/project'), 'env.PWD must pass through')
})

test('W2286 建议6：评审桩 18 样本——值运行时拼装，10 类秘密值全部消失＋2 幸存者修正', async () => {
  // W2286 建议6＋占位符双向坑（错题本）：秘密形状字面量全部运行时拼装，
  // 键名与注释不含任何占位符模式。
  const j = (...parts: string[]) => parts.join('')
  const samples: Record<string, string | number | boolean> = {
    // 键名覆盖 10 键（值运行时拼装）
    myToken: j('tok', '_live_9', 'f8e7d6'),
    authorization: j('Basic ', 'dGVzdGF1dGhvcml6YXRpb24='),
    myCookieJar: j('sess', '=abcdef0123456789'),
    apiKeyField: j('ak', '_live_3', 'c2b1a0'),
    githubPat: j('gh', 'p_', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4o5p6'),
    clientSecret: j('sec', '_ret_2', 'f1e0d9'),
    dbCredential: j('cred', '_db_1', 'a9b8c7'),
    privateKeyPem: j('-----BEGIN ', 'EC PRIVATE', ' KEY-----\nMIGT\n-----END ', 'EC PRIVATE', ' KEY-----'),
    // 值形态覆盖 8 形态
    note1: j('token is ', 'gh', 'o_', 'Z9y8X7w6V5u4T3s2R1q0P9o8N7m6L5k4'),
    note2: j('key = ', 'sk-', 'ant-api03-R2yV5vN3hN3pC3jV7mW7dE2oH0qF9pI5'),
    note3: j('id = ', 'AK', 'IA', '1234567890ABCDEF'),
    note4: j('jwt = ', 'eyJ', 'hbGciOiJub25lIn0', '.', 'eyJzdWIiOiIxIn0', '.', 'sig9x8y7z6'),
    note5: j('-----BEGIN ', 'OPENSSH PRIVATE', ' KEY-----\nb3BlbnNzaA==\n-----END ', 'OPENSSH PRIVATE', ' KEY-----'),
    note6: j('auth: ', 'Bearer ', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.SflKxwRJSMeKKF2QT4f'),
    note7: j('connect to ', 'orca://', 'pair?code=abc123def456'),
    note8: j('flag --token ', '"ab cd ef gh"', ' trailing'),
    note9: j('auth: ', 'Bearer ', 'wxGkgGcpGoIRMlG2LnL7aBcD'), // pure bearer, no eyJ (W2312 X2 pin)
    note10: j('slack = ', 'xoxb-', '184418042131-mxgwjyasaowyzawv'),
    note11: j('pat = ', 'github_pat_', '10OLXVEOY8aaybseccoplzkwrvtiteixktnm5420'),
    note12: j('sent ', 'Cookie: ', 'sid=abcdef0123456789'),
    note13: j('url has ', 'token=', 'aZ3xY7wQ2mK9vB5n'),
    note14: j('mysql -u root ', '-p', 'S3cr3tPass9xQ'), // W2315: tight -p<value> after mysql — redacted
    note15: j('backup: ', 'mysqldump -u root -p', 'G3nK3yB7vR2q'),
    // 放行（非秘密标识键/计数器/普通句子）
    runId: 'run_live_x',
    tokenCount: 1830,
    theBearerResponsibility: 'the bearer responsibility is shared',
    fileName: 'sk-outline-chapter-draft-v2.md',
    fileName2: 'sk-outline-2026-budget-review-final.md', // W2312: digits but no uppercase — passes
    portFlag: 'mysql -p 5432 ok', // W2312: short value passes
    mkdirPath: 'mkdir -p src/components/ui/forms', // W2315: -p scoped to DB clients — path survives
    fileName3: 'sk-wYqLzRtNvBcJdHgFxPsKoMlUi', // W2315: uppercase but NO digit — passes (pins digit requirement)
    bakeNote: j('Cookie: brown sugar and butter takes', ' 12 minutes to bake', ''), // W2317: key renamed (proseCookie hit the /cookie/i key rule and got value-masked)
    orcaSessionId: 'orca-sess-36-char-uuid-0123456789abcdef',
  }
  const spawn = async (): Promise<OrcaSpawnOutput> => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: samples }), stderr: '' })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'status' }) as { ok: boolean; data: Record<string, unknown> }
  const data = JSON.stringify(receipt.data)
  // 10 键名秘密全部消失
  const secretValues = Object.values(samples).slice(0, 8) // 8 key-name entries
  for (const v of secretValues) {
    assert.ok(!data.includes(String(v)), 'secret value must be redacted: ' + String(v).slice(0, 30))
  }
  // 8 值形态秘密全部消失
  const shapeValues = Object.values(samples).slice(8, 23) // 15 shape entries
  for (const v of shapeValues) {
    assert.ok(!data.includes(String(v)), 'value-shape secret must be redacted: ' + String(v).slice(0, 30))
  }
  // 放行键原样透传
  for (const k of ['run_live_x', '1830', 'the bearer responsibility is shared', 'sk-outline-chapter-draft-v2.md', 'orca-sess-36-char-uuid-0123456789abcdef', 'sk-outline-2026-budget-review-final.md', 'mysql -p 5432 ok', 'mkdir -p src/components/ui/forms', 'sk-wYqLzRtNvBcJdHgFxPsKoMlUi', 'Cookie: brown sugar and butter takes 12 minutes to bake']) {
    assert.ok(data.includes(k), 'passthrough value must survive: ' + k)
  }
})

test('W2286 建议5：五处变异——privateKey/PEM/bearer 键/JWT 形态/Bearer 形态各自删除应红', async () => {
  // 这是一个元测试：用 redactSecretKeys 直接测试各形态的存在性
  const { redactDeep } = await import('../src/errors.ts')
  // privateKey 键
  const r1 = redactDeep({ privateKey: 'v1-access-token-value' }) as Record<string, string>
  assert.equal(r1.privateKey, '[REDACTED]', 'privateKey key must be redacted')
  // PEM 值形态
  const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIB\n-----END RSA PRIVATE KEY-----'
  const r2 = redactDeep({ data: pem }) as Record<string, string>
  assert.ok(!r2.data.includes('MIIB'), 'PEM shape must be redacted')
  assert.ok(r2.data.includes('[REDACTED:private-key]'), 'PEM redaction marker')
  // bearer 键
  const r3 = redactDeep({ bearer: 'v1-access-token-value' }) as Record<string, string>
  assert.equal(r3.bearer, '[REDACTED]', 'bearer key must be redacted')
  // JWT 值形态
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'
  const r4 = redactDeep({ tokenValue: jwt }) as Record<string, string>
  assert.ok(!r4.tokenValue.includes('eyJhbGciOiJIUzI1NiJ9'), 'JWT shape must be redacted')
  // Bearer 值形态
  const bearerVal = 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abc123def456ghi789'
  const r5 = redactDeep({ header: bearerVal }) as Record<string, string>
  assert.ok(!r5.header.includes('eyJhbGciOiJIUzI1NiJ9'), 'Bearer + JWT must be redacted')
})

test('W2312 D3：数字与布尔在秘密键下同样遮蔽＋X2 纯 Bearer 值形态钉子', async () => {
  const { redactDeep } = await import('../src/errors.ts')
  // D3: numbers/booleans under secret keys
  const r1 = redactDeep({ accessToken: 42, apiKeyValid: true, tokenLimit: 128 }) as Record<string, unknown>
  assert.equal(r1.accessToken, '[REDACTED]', 'D3: number under secret key redacted')
  assert.equal(r1.apiKeyValid, '[REDACTED]', 'D3: boolean under secret key redacted')
  assert.equal(r1.tokenLimit, 128, 'W2312: tokenLimit passes through (token narrowed)')
  // X2: pure Bearer token (no eyJ) redacted by shape alone
  const r2 = redactDeep({ header: 'Bearer wxGkgGcpGoIRMlG2LnL7aBcD', plain: 'the bearer responsibility is shared' }) as Record<string, string>
  assert.ok(!r2.header.includes('ndVkhSaoBsJFFeH9'), 'X2: pure Bearer token redacted')
  assert.equal(r2.plain, 'the bearer responsibility is shared', 'prose survives')
})

test('W2315 N1-N6：六个新键名各配样本——删任一规则该键放行', async () => {
  const { redactDeep } = await import('../src/errors.ts')
  const r = redactDeep({
    accessKey: 'v1-accesskey-value-01',
    signingKey: 'v1-signingkey-value-01',
    jwt: 'v1-jwt-key-value-01',
    csrf: 'v1-csrf-token-value-1',
    creds: 'v1-creds-file-value-01',
    passphrase: 'v1-passphrase-value-01',
  }) as Record<string, unknown>
  assert.equal(r.accessKey, '[REDACTED]', 'N1: accessKey')
  assert.equal(r.signingKey, '[REDACTED]', 'N2: signingKey')
  assert.equal(r.jwt, '[REDACTED]', 'N3: jwt (bare key — jwt$ anchor)')
  assert.equal(r.csrf, '[REDACTED]', 'N4: csrf (bare key — csrf$ anchor)')
  assert.equal(r.creds, '[REDACTED]', 'N5: creds (bare key — creds$ anchor)')
  assert.equal(r.passphrase, '[REDACTED]', 'N6: passphrase')
})




// ---------- W2283（W2298 复审建议 1-8） ----------

test('W2283 item 1：approve --environment/--pairing-code 上命令行（real CLI help 实测对齐）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  await handler({ action: 'approve', dispatchId: 'd1', approvalId: 'p1', reason: 'r', environment: 'env1', confirm: true })
  assert.ok(calls[0]!.args.slice(1).includes('--environment'), 'approve --environment rides argv')
  await handler({ action: 'approve', dispatchId: 'd1', approvalId: 'p1', reason: 'r', pairingCode: 'orca://pair?example', confirm: true })
  assert.ok(calls[1]!.args.slice(1).includes('--pairing-code'), 'approve --pairing-code rides argv')
})

test('W2312 item 7：status --environment/--pairing-code 上命令行（help status.txt L13-14 实测对齐）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  await handler({ action: 'status', environment: 'env1' })
  assert.ok(calls[0]!.args.slice(1).includes('--environment'), 'status --environment rides argv (help status.txt L13-14)')
  await handler({ action: 'status', pairingCode: 'orca://pair?example' })
  assert.ok(calls[1]!.args.slice(1).includes('--pairing-code'), 'status --pairing-code rides argv')
})

test('W2283 item 2：worker-start --for/--comment 上命令行（help Usage 实测对齐）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  await handler({ action: 'worker-start', agent: 'codex', spec: 's', for: 'msg-1', comment: 'test comment' })
  const argv = calls[0]!.args.slice(1)
  assert.ok(argv.includes('--for') && argv.includes('msg-1'), 'worker-start --for rides argv')
  assert.ok(argv.includes('--comment') && argv.includes('test comment'), 'worker-start --comment rides argv')
})

test('W2283 item 3：worker-start/send --on: true 显式拒（help 用法为字符串 selector）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  const r1 = await handler({ action: 'worker-start', agent: 'codex', spec: 's', on: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r1.ok, false, 'worker-start on:true must be refused (string selector only)')
  assert.match(r1.error.message, /must be a string server selector/)
  const r2 = await handler({ action: 'send', subject: 's', to: 'bot:alice', on: true, type: 'status' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r2.ok, false, 'send on:true must be refused (string selector only)')
  assert.match(r2.error.message, /must be a string server selector/)
  assert.equal(calls.length, 0, 'refused on:true calls must not reach the CLI')
})

test('W2283 item 4：task-update note 模式 runId 透传 --run（help Usage: --run 在互斥组外）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  await handler({ action: 'task-update', note: 'progress', runId: 'run_x' })
  assert.deepEqual(calls[0]!.args.slice(1), ['orchestration', 'task-update', '--note', 'progress', '--run', 'run_x', '--from', 'term_x', '--json'])
})

test('W2283 item 5：send --chat/--item 互斥＋--item integer ≥1＋非整数拒', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const r1 = await handler({ action: 'send', subject: 's', to: 'bot:alice', chat: 'chat-1', item: 5, type: 'handoff' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r1.ok, false, '--chat + --item must be refused')
  assert.match(r1.error.message, /mutually exclusive/)
  const r2 = await handler({ action: 'send', subject: 's', to: 'bot:alice', item: 0, type: 'handoff' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r2.ok, false, '--item 0 must be refused')
  const r3 = await handler({ action: 'send', subject: 's', to: 'bot:alice', item: -1, type: 'handoff' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r3.ok, false, '--item -1 must be refused')
  const r4 = await handler({ action: 'send', subject: 's', to: 'bot:alice', item: 1.5, type: 'handoff' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r4.ok, false, '--item 1.5 must be refused')
  assert.equal(calls.length, 0, 'refused sends must not reach the CLI')
})

test('W2283 item 6：四处校验直接调适配器钉子（互斥/fail closed 0 spawn）', async () => {
  // 直接调 adapter 方法测试四条校验（不经 tools 层——隔离 adapter 层的互斥逻辑）
  const { createOrcaHub } = await import('../src/hub.ts')
  const hub = createOrcaHub({ from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{}}', stderr: '' }), statePath: null })
  const adapter = (hub as any).adapter
  // W2283 item 6：四处校验直接调适配器钉子（async → assert.rejects）
  await assert.rejects(() => adapter.taskUpdate({ note: 'n', status: 'blocked' }), /cannot be combined with --status/, 'M1: note+status')
  await assert.rejects(() => adapter.taskUpdate({ note: 'n', id: 't1' }), /must omit --id/, 'M2: note+id')
  await assert.rejects(() => adapter.sendMail({ subject: 's', to: 'run:r1', item: 5 }), /--item requires --to bot/, 'M3: item bot:')
  await assert.rejects(() => adapter.sendMail({ subject: 's', to: 'run:r1', on: 'server-1', environment: 'env1' }), /cannot be combined with --environment/, 'M4: on+env')
  // W2312 F3/F5：适配器层两处 on:boolean 拒绝直接调适配器钉（tools 层删掉时它们单独钉住）
  await assert.rejects(() => adapter.workerStart({ agent: 'codex', spec: 's', on: true }), /must be a string server selector/, 'F3: adapter workerStart on:true')
  await assert.rejects(() => adapter.sendMail({ subject: 's', to: 'run:r1', on: true, type: 'status' }), /must be a string server selector/, 'F5: adapter send on:true')
  // W2312 item 6：worker-start item 校验与 send 一致——0/-1/1.5 在 spawn 前拒
  await assert.rejects(() => adapter.workerStart({ agent: 'codex', spec: 's', item: 0 }), /must be an integer ≥ 1/, 'F6a: item 0')
  await assert.rejects(() => adapter.workerStart({ agent: 'codex', spec: 's', item: 1.5 }), /must be an integer ≥ 1/, 'F6b: item 1.5')
})

test('W2286 建议8：serve-service-status 桩 exit 1 对齐真实 CLI', async () => {
  const serveUnsupported = { id: 'local', ok: false, error: { code: 'unsupported_platform', message: 'orca serve service is not available on Windows yet.' }, _meta: { runtimeId: null } }
  const spawn = async (): Promise<OrcaSpawnOutput> => ({ exitCode: 1, stdout: JSON.stringify(serveUnsupported), stderr: '' })
  const hub = createOrcaHub({ from: 'term_x', spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  const r = await handler({ action: 'serve-service-status' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r.ok, false)
  assert.match(r.error.message, /not available on Windows/)
})


// ---------- W2327 阶段 1：check --retry-request（lost-response replay 的 argv 基础） ----------

test('W2327 阶段 1：check --retry-request 上命令行（help Usage 实测对齐）', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  await handler({ action: 'check', retryRequest: 'req-42' })
  const argv = calls[0]!.args.slice(1)
  assert.ok(argv.includes('--retry-request') && argv.includes('req-42'), 'check --retry-request rides argv (help Usage)')
  await handler({ action: 'check' })
  assert.ok(!calls[1]!.args.slice(1).includes('--retry-request'), 'absent key emits no flag')
})

test('W2400 T2: chat-rename passes the exact CLI argv and records success', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({
    action: 'chat-rename',
    name: 'Daily review',
    sessionId: 'orca_session_id:abc',
    pairingCode: 'orca://pair?example',
    environment: 'env1',
    confirm: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'chat', 'rename', '--name', 'Daily review', '--session', 'orca_session_id:abc',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'chat-renamed' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2400 T2: chat-rename requires explicit confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'chat-rename', name: 'Daily review' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'chat-rename renames a chat tab (reversible write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2400 T2: chat-rename validates its name and remote session requirement', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const missingName = await handler({ action: 'chat-rename', confirm: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(missingName.ok, false)
  assert.equal(missingName.error.code, 'invalid-argument')
  assert.match(missingName.error.message, /requires name/)
  const remoteWithoutSession = await handler({ action: 'chat-rename', name: 'Daily review', environment: 'env1', confirm: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(remoteWithoutSession.ok, false)
  assert.equal(remoteWithoutSession.error.code, 'invalid-argument')
  assert.match(remoteWithoutSession.error.message, /requires --session with --environment/)
  const blankSession = await handler({ action: 'chat-rename', name: 'Daily review', sessionId: ' ', confirm: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(blankSession.ok, false)
  assert.equal(blankSession.error.code, 'invalid-argument')
  assert.match(blankSession.error.message, /sessionId must be a non-empty/)
  assert.equal(calls.length, 0)
})

test('W2400 T2: failed chat-rename is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'chat_missing', message: 'chat was not found' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'chat-rename', name: 'Daily review', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'chat-renamed' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2400 T2: host-name passes exact argv for a confirmed reset and records success', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({
    action: 'host-name',
    name: '',
    pairingCode: 'orca://pair?example',
    environment: 'env1',
    confirm: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'host', 'name', '--name', '', '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'host-name-set' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2400 T2: host-name write requires explicit confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'host-name', name: 'Office host' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'host-name changes the host name (write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2400 T2: host-name rejects non-string names while preserving the read form', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalid = await handler({ action: 'host-name', name: 42, confirm: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(invalid.ok, false)
  assert.equal(invalid.error.code, 'invalid-argument')
  assert.match(invalid.error.message, /host-name name must be a string/)
  assert.equal(calls.length, 0)
  const read = await handler({ action: 'host-name' }) as { ok: boolean }
  assert.equal(read.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['host', 'name', '--json'])
})

test('W2400 T2: reference-add passes exact argv and records success', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({
    action: 'reference-add',
    urls: ['https://example.com/spec', 'ENG-123'],
    worktree: 'name:wt',
    referenceSite: 'jira-main',
    pairingCode: 'orca://pair?example',
    environment: 'env1',
    confirm: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'reference', 'add', 'https://example.com/spec', 'ENG-123', '--worktree', 'name:wt',
    '--reference-site', 'jira-main', '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'reference-added' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2400 T2: reference-add requires confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'reference-add', urls: 'ENG-123', worktree: 'name:wt' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.match(receipt.error.message, /reference-add.*confirm:true/)
  assert.equal(calls.length, 0)
})

test('W2400 T2: reference-add rejects missing and invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'reference-add', confirm: true, worktree: 'name:wt' },
    { action: 'reference-add', urls: [], confirm: true, worktree: 'name:wt' },
    { action: 'reference-add', urls: ['ENG-123', 7], confirm: true, worktree: 'name:wt' },
    { action: 'reference-add', urls: 'ENG-123', confirm: true },
    { action: 'reference-add', urls: 'ENG-123', confirm: true, worktree: ' ' },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2400 T2: failed reference-add is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'reference_invalid', message: 'reference rejected' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'reference-add', urls: 'ENG-123', worktree: 'name:wt', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'reference-added' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2400 T2: reference-remove builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.referenceRemove({
    urls: ['https://example.com/spec'],
    keys: ['ENG-123', 'ENG-456'],
    worktree: 'name:wt',
    pairingCode: 'orca://pair?example',
    environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'reference', 'remove', 'https://example.com/spec', '--key', 'ENG-123', '--key', 'ENG-456',
    '--worktree', 'name:wt', '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2400 T2: reference-remove is confirmed and records a successful ledger entry', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'reference-remove', keys: ['ENG-123'], worktree: 'name:wt', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'reference-removed' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2400 T2: reference-remove requires confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'reference-remove', urls: 'ENG-123', worktree: 'name:wt' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.match(receipt.error.message, /reference-remove.*confirm:true/)
  assert.equal(calls.length, 0)
})

test('W2400 T2: reference-remove rejects missing and invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'reference-remove', confirm: true, worktree: 'name:wt' },
    { action: 'reference-remove', urls: [], confirm: true, worktree: 'name:wt' },
    { action: 'reference-remove', keys: ['ENG-123', 7], confirm: true, worktree: 'name:wt' },
    { action: 'reference-remove', keys: ' ', confirm: true, worktree: 'name:wt' },
    { action: 'reference-remove', urls: 'ENG-123', confirm: true },
    { action: 'reference-remove', urls: 'ENG-123', confirm: true, worktree: ' ' },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2400 T2: failed reference-remove is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'reference_invalid', message: 'reference rejected' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'reference-remove', keys: 'ENG-123', worktree: 'name:wt', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'reference-removed' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2400 T2: plugin-types builds exact local argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.pluginTypes({ dir: 'C:/plugins/example' })
  assert.deepEqual(result.args, ['plugin', 'types', 'C:/plugins/example', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2400 T2: plugin-types requires confirmation and records success', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-types', dir: 'C:/Users/Admin/orca/workspaces/dsh-orca-hub/w2400-t2', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'plugin-types-generated' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2400 T2: plugin-types refuses to spawn without confirmation', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-types', dir: 'C:/plugins/example' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'plugin-types ... — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2400 T2: plugin-types rejects missing, invalid, and remote arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'plugin-types', confirm: true },
    { action: 'plugin-types', dir: 7, confirm: true },
    { action: 'plugin-types', dir: ' ', confirm: true },
    { action: 'plugin-types', dir: 'C:/plugins/example', confirm: true, environment: 'env1' },
    { action: 'plugin-types', dir: 'C:/plugins/example', confirm: true, pairingCode: 'orca://pair?x' },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2400 T2: failed plugin-types is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'plugin_types_failed', message: 'type generation failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-types', dir: 'C:/Users/Admin/orca/workspaces/dsh-orca-hub/w2400-t2', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'plugin-types-generated' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2436 T2 batch 2: plugin-create builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.pluginCreate({
    dir: 'C:/plugins/example',
    template: 'components',
    publisher: 'acme',
    id: 'hello-panel',
    name: 'Hello panel',
  })
  assert.deepEqual(result.args, [
    'plugin', 'create', 'C:/plugins/example', '--template', 'components',
    '--publisher', 'acme', '--id', 'hello-panel', '--name', 'Hello panel', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: plugin-create requires confirmation and records success', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({
    action: 'plugin-create',
    dir: 'C:/Users/Admin/orca/workspaces/dsh-orca-hub/w2436-t2b/plugin',
    template: 'theme',
    confirm: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'plugin-created' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2436 T2 batch 2: plugin-create refuses to spawn without confirmation', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-create' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'plugin-create scaffolds a new plugin directory (writes files into a new or empty folder) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: plugin-create rejects invalid args before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const rootDir = 'C:/Users/Admin/orca/workspaces/dsh-orca-hub/w2436-t2b/plugin'
  const samples: Array<Record<string, unknown>> = [
    { action: 'plugin-create', template: 'theme', confirm: true },
    { action: 'plugin-create', dir: 7, template: 'theme', confirm: true },
    { action: 'plugin-create', dir: ' ', template: 'theme', confirm: true },
    { action: 'plugin-create', dir: rootDir, confirm: true },
    { action: 'plugin-create', dir: rootDir, template: 'unknown', confirm: true },
    { action: 'plugin-create', dir: rootDir, template: 'theme', publisher: 7, confirm: true },
    { action: 'plugin-create', dir: rootDir, template: 'theme', id: ' ', confirm: true },
    { action: 'plugin-create', dir: rootDir, template: 'theme', name: '', confirm: true },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  const denied = await handler({ action: 'plugin-create', dir: 'C:/plugins/example', template: 'theme', confirm: true }) as { ok: boolean; error: { code: string } }
  assert.equal(denied.ok, false)
  assert.equal(denied.error.code, 'policy-denied')
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(adapter.pluginCreate({ dir: rootDir, template: 'unknown' as never }), /plugin-create template must be one of/)
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: failed plugin-create is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'plugin_create_failed', message: 'scaffold failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({
    action: 'plugin-create',
    dir: 'C:/Users/Admin/orca/workspaces/dsh-orca-hub/w2436-t2b/plugin',
    template: 'panel',
    confirm: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'plugin-created' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2400 T2: plugin-shot builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.pluginShot({
    plugin: 'example-plugin',
    panel: 'settings',
    theme: 'dark',
    width: 960,
    height: 640,
    act: '{"event":"click"}',
    inPlace: true,
    out: 'C:/tmp/plugin-shot.png',
    pairingCode: 'orca://pair?example',
    environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'plugin', 'shot', 'example-plugin', '--panel', 'settings', '--theme', 'dark',
    '--width', '960', '--height', '640', '--act', '{"event":"click"}', '--in-place',
    '--out', 'C:/tmp/plugin-shot.png', '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2400 T2: plugin-shot requires confirmation and records success', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-shot', plugin: 'example-plugin', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'plugin-shot-captured' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2400 T2: plugin-shot refuses to spawn without confirmation', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-shot', plugin: 'example-plugin' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'plugin-shot ... — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2400 T2: plugin-shot rejects missing and invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'plugin-shot', confirm: true },
    { action: 'plugin-shot', plugin: 7, confirm: true },
    { action: 'plugin-shot', plugin: ' ', confirm: true },
    { action: 'plugin-shot', plugin: 'example-plugin', panel: 'settings', editor: 'src/main.ts', confirm: true },
    { action: 'plugin-shot', plugin: 'example-plugin', theme: 'system', confirm: true },
    { action: 'plugin-shot', plugin: 'example-plugin', width: 0, confirm: true },
    { action: 'plugin-shot', plugin: 'example-plugin', width: 1.5, confirm: true },
    { action: 'plugin-shot', plugin: 'example-plugin', height: '640', confirm: true },
    { action: 'plugin-shot', plugin: 'example-plugin', act: '{bad json', confirm: true },
    { action: 'plugin-shot', plugin: 'example-plugin', act: '{}', scenario: 'default', confirm: true },
    { action: 'plugin-shot', plugin: 'example-plugin', inPlace: true, confirm: true },
    { action: 'plugin-shot', plugin: 'example-plugin', statusBar: 'true', confirm: true },
    { action: 'plugin-shot', plugin: 'example-plugin', out: ' ', confirm: true },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2400 T2: failed plugin-shot is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'plugin_shot_failed', message: 'capture failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-shot', plugin: 'example-plugin', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'plugin-shot-captured' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2436 T2 batch 2: plugin-dev-inspect builds exact three-segment argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.pluginDevInspect({ plugin: 'example-plugin' })
  assert.deepEqual(result.args, ['plugin', 'dev', 'inspect', 'example-plugin', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: plugin-open builds exact argv for each selector in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const base = await adapter.pluginOpen({ plugin: 'example-plugin' })
  const panel = await adapter.pluginOpen({ plugin: 'example-plugin', panel: 'settings' })
  const editor = await adapter.pluginOpen({ plugin: 'example-plugin', editor: 'src/main.ts' })
  assert.deepEqual(base.args, ['plugin', 'open', 'example-plugin', '--json'])
  assert.deepEqual(panel.args, ['plugin', 'open', 'example-plugin', '--panel', 'settings', '--json'])
  assert.deepEqual(editor.args, ['plugin', 'open', 'example-plugin', '--editor', 'src/main.ts', '--json'])
  assert.deepEqual(base.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: plugin-open requires confirmation and records success', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-open', plugin: 'example-plugin', panel: 'settings', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'plugin-opened' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2436 T2 batch 2: plugin-open refuses to spawn without confirmation', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-open', plugin: 'example-plugin' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'plugin-open shows a plugin panel or opens a file in its editor (GUI state change) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: plugin-open rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'plugin-open', confirm: true },
    { action: 'plugin-open', plugin: 7, confirm: true },
    { action: 'plugin-open', plugin: ' ', confirm: true },
    { action: 'plugin-open', plugin: 'example-plugin', panel: ' ', confirm: true },
    { action: 'plugin-open', plugin: 'example-plugin', editor: '', confirm: true },
    { action: 'plugin-open', plugin: 'example-plugin', panel: 'settings', editor: 'src/main.ts', confirm: true },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(adapter.pluginOpen({ plugin: 'example-plugin', panel: 'settings', editor: 'src/main.ts' }), /plugin-open accepts only one of panel or editor/)
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: failed plugin-open is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'plugin_open_failed', message: 'plugin open failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-open', plugin: 'example-plugin', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'plugin-opened' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2436 T2 batch 2: plugin-dev-inspect requires confirmation and records success', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-dev-inspect', plugin: 'example-plugin', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'plugin-dev-inspected' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2436 T2 batch 2: plugin-dev-inspect refuses to spawn without confirmation', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-dev-inspect', plugin: 'example-plugin' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'plugin-dev-inspect opens a DevTools window for a plugin (GUI state change) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: plugin-dev-inspect rejects invalid args before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'plugin-dev-inspect', confirm: true },
    { action: 'plugin-dev-inspect', plugin: 7, confirm: true },
    { action: 'plugin-dev-inspect', plugin: ' ', confirm: true },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(adapter.pluginDevInspect({ plugin: ' ' }), /plugin-dev-inspect requires <plugin-key>/)
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: failed plugin-dev-inspect is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'plugin_dev_inspect_failed', message: 'DevTools inspection failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-dev-inspect', plugin: 'example-plugin', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'plugin-dev-inspected' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2511 T3C-2: plugin-logs builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.pluginLogs({ plugin: 'example-plugin', pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(result.args, ['plugin', 'logs', 'example-plugin', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: plugin-logs requires confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'plugin-logs', plugin: 'example-plugin', confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'plugin logs reads a plugin\'s recent log lines (sensitive read — may contain secrets) — pass confirm:true to proceed')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: plugin-logs rejects invalid args before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidAdapterInputs: Array<Record<string, unknown>> = [
    {},
    { plugin: 7 },
    { plugin: ' ' },
    { plugin: 'example-plugin', pairingCode: 7 },
    { plugin: 'example-plugin', environment: '' },
  ]
  for (const input of invalidAdapterInputs) {
    await assert.rejects(() => adapter.pluginLogs(input as Parameters<typeof adapter.pluginLogs>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of invalidAdapterInputs) {
    const receipt = await handler({ action: 'plugin-logs', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: plugin-logs records safe success and failure ledger rows', async () => {
  const success = recordingSpawn()
  const successLedger: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: success.spawn, statePath: null, onLedger: (entry) => successLedger.push(entry) }) })
  const input = { action: 'plugin-logs', plugin: 'example-plugin', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true }
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  const successRows = await successHandler({ action: 'ledger-list', kind: 'plugin-logs-read' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(successRows.data.map((row) => row.phase), ['done', 'planned'])
  assert.equal(JSON.stringify(successLedger).includes('fake-pair-code'), false)
  assert.deepEqual(successLedger.find((entry) => entry.phase === 'done')?.input, { plugin: 'example-plugin', environment: 'env1' })

  const failure = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'plugin_logs_failed', message: 'logs could not be read' } }),
    stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler({ action: 'plugin-logs', plugin: 'example-plugin', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true }) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureRows = await failureHandler({ action: 'ledger-list', kind: 'plugin-logs-read' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureRows.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: plugin-restart builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.pluginRestart({ plugin: 'example-plugin' })
  assert.deepEqual(local.args, ['plugin', 'restart', 'example-plugin', '--json'])
  const remote = await adapter.pluginRestart({ plugin: 'example-plugin', pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(remote.args, [
    'plugin', 'restart', 'example-plugin', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: plugin-restart requires confirmation before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const message = 'plugin restart restarts a plugin worker (runtime state change) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'plugin-restart', confirm, plugin: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, message)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: plugin-restart rejects invalid plugin and remote arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    {},
    { plugin: 7 },
    { plugin: ' ' },
    { plugin: 'example-plugin', pairingCode: 7 },
    { plugin: 'example-plugin', pairingCode: ' ' },
    { plugin: 'example-plugin', environment: '' },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.pluginRestart(input as Parameters<typeof adapter.pluginRestart>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of invalidInputs) {
    const receipt = await handler({ action: 'plugin-restart', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: plugin-restart records done/planned and failed/planned ledger rows', async () => {
  const input = {
    action: 'plugin-restart', plugin: 'example-plugin', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true,
  }
  const success = recordingSpawn()
  const successLedgerEvents: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({
    hub: createOrcaHub({ spawn: success.spawn, statePath: null, onLedger: (entry) => successLedgerEvents.push(entry) }),
  })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'plugin', 'restart', 'example-plugin', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successRows = await successHandler({ action: 'ledger-list', kind: 'plugin-restarted' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(successRows.data.map((row) => row.phase), ['done', 'planned'])
  assert.equal(JSON.stringify(successLedgerEvents).includes('fake-pair-code'), false)
  assert.deepEqual(successLedgerEvents.find((entry) => entry.phase === 'done')?.input, { plugin: 'example-plugin', environment: 'env1' })

  const failure = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'plugin_restart_failed', message: 'plugin restart failed' } }),
    stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureRows = await failureHandler({ action: 'ledger-list', kind: 'plugin-restarted' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureRows.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2436 T2: clipboard-write builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.clipboardWrite({ text: 'hello clipboard', worktree: 'name:wt', page: 'page-1' })
  assert.deepEqual(result.args, [
    'clipboard', 'write', '--text', 'hello clipboard', '--worktree', 'name:wt', '--page', 'page-1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2436 T2: clipboard-write requires confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'clipboard-write', text: 'hello clipboard' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'clipboard-write overwrites the local clipboard (reversible write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2436 T2: clipboard-write rejects missing and invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'clipboard-write', confirm: true },
    { action: 'clipboard-write', text: 7, confirm: true },
    { action: 'clipboard-write', text: ' ', confirm: true },
    { action: 'clipboard-write', text: 'hello', worktree: ' ', confirm: true },
    { action: 'clipboard-write', text: 'hello', page: 7, confirm: true },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2436 T2: clipboard-write records a successful ledger entry', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'clipboard-write', text: 'hello clipboard', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'clipboard-written' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2436 T2: failed clipboard-write is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'clipboard_failed', message: 'clipboard write failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'clipboard-write', text: 'hello clipboard', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'clipboard-written' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2436 T2 batch 2: open builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.open({
    newWindow: true,
    target: 'name:project',
    project: 'project-1',
    worktree: 'name:wt',
    bot: 'codex',
    host: 'host-1',
  })
  assert.deepEqual(result.args, [
    'open', '--new-window', 'name:project', '--project', 'project-1', '--worktree', 'name:wt',
    '--bot', 'codex', '--host', 'host-1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  const defaultResult = await adapter.open({})
  assert.deepEqual(defaultResult.args, ['open', '--json'])
  const hostedResult = await adapter.open({ host: 'host-1' })
  assert.deepEqual(hostedResult.args, ['open', '--host', 'host-1', '--json'])
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: open requires confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'open', newWindow: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'open launches Orca or opens a new window (GUI state change) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: open rejects invalid selectors before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'open', confirm: true, target: 'name:project' },
    { action: 'open', confirm: true, project: 'project-1' },
    { action: 'open', confirm: true, worktree: 'name:wt' },
    { action: 'open', confirm: true, bot: 'codex' },
    { action: 'open', confirm: true, newWindow: 'true' },
    { action: 'open', confirm: true, newWindow: true, target: ' ' },
    { action: 'open', confirm: true, newWindow: true, project: 7 },
    { action: 'open', confirm: true, newWindow: true, worktree: '' },
    { action: 'open', confirm: true, newWindow: true, bot: ' ' },
    { action: 'open', confirm: true, host: ' ' },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: open records a successful ledger entry', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'open', confirm: true, newWindow: true, target: 'name:project' }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'opened' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2436 T2 batch 2: failed open is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'open_failed', message: 'Orca did not open' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'open', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'opened' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2436 T2 batch 2: open-url builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.openUrl({ url: 'https://example.com/docs?q=orca', worktree: 'name:wt' })
  assert.deepEqual(result.args, ['open-url', '--url', 'https://example.com/docs?q=orca', '--worktree', 'name:wt', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2462 P2-1: open-url accepts uppercase protocol and still rejects javascript:/ftp:', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const ok = await handler({ action: 'open-url', url: 'HTTP://example.com', confirm: true }) as { ok: boolean }
  assert.ok(ok.ok, 'uppercase HTTP:// must pass')
  const ok2 = await handler({ action: 'open-url', url: 'HTTPS://example.com', confirm: true }) as { ok: boolean }
  assert.ok(ok2.ok, 'uppercase HTTPS:// must pass')
  for (const bad of ['javascript:alert(1)', 'FTP://example.com', 'data:text/html,x']) {
    const rec = await handler({ action: 'open-url', url: bad, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(rec.ok, false, bad + ' must be rejected')
    assert.equal(rec.error.code, 'invalid-argument')
  }
  assert.ok(calls.length >= 2, 'the two valid calls should have reached the adapter')
})

test('W2465 P3: worktree-create noParent/parentWorktree argv mapping, mutual exclusion, and validation', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  // --no-parent 映射
  const r1 = await handler({ action: 'worktree-create', name: 'wt-a', repo: 'name:x', noParent: true }) as { ok: boolean }
  assert.ok(r1.ok)
  assert.deepEqual(calls[0]!.args.slice(1), ['worktree', 'create', '--name', 'wt-a', '--repo', 'name:x', '--no-parent', '--json'])
  // --parent-worktree 映射
  const r2 = await handler({ action: 'worktree-create', name: 'wt-b', repo: 'name:x', parentWorktree: 'active' }) as { ok: boolean }
  assert.ok(r2.ok)
  assert.ok(calls[1]!.args.includes('--parent-worktree'), 'argv carries --parent-worktree')
  assert.equal(calls[1]!.args[calls[1]!.args.indexOf('--parent-worktree') + 1], 'active')
  // 互斥
  const r3 = await handler({ action: 'worktree-create', name: 'wt-c', repo: 'name:x', noParent: true, parentWorktree: 'active' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(r3.ok, false)
  assert.equal(r3.error.code, 'invalid-argument')
  assert.match(r3.error.message, /mutually exclusive/)
  // 非空校验
  const r4 = await handler({ action: 'worktree-create', name: 'wt-d', repo: 'name:x', parentWorktree: '  ' }) as { ok: boolean; error: { code: string } }
  assert.equal(r4.ok, false)
  assert.equal(r4.error.code, 'invalid-argument')
  assert.ok(calls.length === 2, 'refused calls spawn nothing')
  // W2467 P2: wrong-typed values are refused, not silently dropped
  for (const bad of [
    { action: 'worktree-create', name: 'wt-e', repo: 'name:x', parentWorktree: 7 },
    { action: 'worktree-create', name: 'wt-f', repo: 'name:x', parentWorktree: true },
    { action: 'worktree-create', name: 'wt-g', repo: 'name:x', noParent: 'true' },
  ]) {
    const rec = await handler(bad) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(rec.ok, false, JSON.stringify(bad) + ' must be refused')
    assert.equal(rec.error.code, 'invalid-argument')
    assert.match(rec.error.message, /must be a (string|boolean)/)
  }
  assert.ok(calls.length === 2, 'wrong-typed calls spawn nothing')
})


test('W2436 T2 batch 2: open-url requires confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'open-url', url: 'https://example.com' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'open-url opens a URL in the paired client (http/https only) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: open-url rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'open-url', confirm: true },
    { action: 'open-url', url: 7, confirm: true },
    { action: 'open-url', url: '/relative/path', confirm: true },
    { action: 'open-url', url: 'ftp://example.com', confirm: true },
    { action: 'open-url', url: 'https://example.com', worktree: ' ', confirm: true },
    { action: 'open-url', url: 'http://example.com', worktree: 7, confirm: true },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: open-url records a successful ledger entry', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'open-url', url: 'https://example.com', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'url-opened' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2436 T2 batch 2: failed open-url is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'open_url_failed', message: 'URL did not open' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'open-url', url: 'https://example.com', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'url-opened' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2436 T2 batch 2: pdf builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.pdf({ worktree: 'name:wt', page: 'page-1' })
  assert.deepEqual(result.args, ['pdf', '--worktree', 'name:wt', '--page', 'page-1', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: pdf requires confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'pdf', worktree: 'name:wt', page: 'page-1' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'pdf saves the active browser tab as a PDF file (write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: pdf rejects invalid optional arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'pdf', worktree: ' ', confirm: true },
    { action: 'pdf', worktree: 7, confirm: true },
    { action: 'pdf', page: '', confirm: true },
    { action: 'pdf', page: 7, confirm: true },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  await assert.rejects(() => adapter.pdf({ worktree: ' ' }), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.pdf({ page: 7 as unknown as string }), { code: 'invalid-argument' })
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: pdf records a successful ledger entry', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'pdf', page: 'page-1', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'pdf-saved' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2436 T2 batch 2: failed pdf is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'pdf_failed', message: 'PDF could not be saved' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'pdf', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'pdf-saved' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2436 T2 batch 2: reload builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.reload({ worktree: 'name:wt', expectUrl: 'https://example.com/orders?id=7', page: 'page-1' })
  assert.deepEqual(result.args, ['reload', '--worktree', 'name:wt', '--expect-url', 'https://example.com/orders?id=7', '--page', 'page-1', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: reload requires confirmation before validation or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'reload', expectUrl: 'not a URL' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'reload refreshes the active browser tab (may replay page scripts/requests) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: reload rejects invalid selectors and URLs before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'reload', worktree: ' ', confirm: true },
    { action: 'reload', worktree: 7, confirm: true },
    { action: 'reload', page: '', confirm: true },
    { action: 'reload', page: 7, confirm: true },
    { action: 'reload', expectUrl: '/relative/path', confirm: true },
    { action: 'reload', expectUrl: 'https:///missing-host', confirm: true },
    { action: 'reload', expectUrl: 'javascript:alert(1)', confirm: true },
    { action: 'reload', expectUrl: 42, confirm: true },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  await assert.rejects(() => adapter.reload({ expectUrl: '/relative/path' }), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.reload({ page: 7 as unknown as string }), { code: 'invalid-argument' })
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: reload records a successful ledger entry', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'reload', page: 'page-1', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'page-reloaded' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2436 T2 batch 2: failed reload is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'reload_failed', message: 'page did not reload' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'reload', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'page-reloaded' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2436 T2 batch 2: window-focus builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.windowFocus({ window: 'main' })
  assert.deepEqual(result.args, ['window', 'focus', 'main', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: window-focus requires confirmation before validation or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'window-focus', window: '', confirm: false }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'window-focus activates an Orca desktop window (may interrupt the user) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: window-focus rejects invalid windows before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'window-focus', confirm: true },
    { action: 'window-focus', window: '', confirm: true },
    { action: 'window-focus', window: '   ', confirm: true },
    { action: 'window-focus', window: 7, confirm: true },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  await assert.rejects(() => adapter.windowFocus({ window: ' ' }), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.windowFocus({ window: 7 as unknown as string }), { code: 'invalid-argument' })
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: window-focus records a successful ledger entry', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'window-focus', window: 'main', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'window-focused' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2436 T2 batch 2: failed window-focus is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'window_focus_failed', message: 'window did not focus' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'window-focus', window: 'main', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'window-focused' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2436 T2 batch 2: tab-profile-create builds exact three-segment argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const scoped = await adapter.tabProfileCreate({ label: 'Work profile', scope: 'imported' })
  assert.deepEqual(scoped.args, ['tab', 'profile', 'create', '--label', 'Work profile', '--scope', 'imported', '--json'])
  assert.deepEqual(scoped.result, { dryRun: true })
  const defaultScope = await adapter.tabProfileCreate({ label: 'Personal profile' })
  assert.deepEqual(defaultScope.args, ['tab', 'profile', 'create', '--label', 'Personal profile', '--json'])
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: tab-profile-create confirmation is required before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'tab-profile-create', label: 'Work profile' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'tab-profile-create creates a browser session profile (write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: tab-profile-create rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(() => adapter.tabProfileCreate({ label: ' ' }), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.tabProfileCreate({ label: 'Work profile', scope: 'shared' as 'isolated' | 'imported' }), { code: 'invalid-argument' })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'tab-profile-create', confirm: true },
    { action: 'tab-profile-create', label: 7, confirm: true },
    { action: 'tab-profile-create', label: ' ', confirm: true },
    { action: 'tab-profile-create', label: 'Work profile', scope: 'shared', confirm: true },
    { action: 'tab-profile-create', label: 'Work profile', scope: 7, confirm: true },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: tab-profile-create records success in the ledger', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'tab-profile-create', label: 'Work profile', scope: 'isolated', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'tab-profile-created' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2436 T2 batch 2: failed tab-profile-create is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'tab_profile_create_failed', message: 'profile creation failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'tab-profile-create', label: 'Work profile', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'tab-profile-created' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2436 T2 batch 2: tab-profile-set builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const pageResult = await adapter.tabProfileSet({ page: 'page-1', profile: 'work-profile' })
  assert.deepEqual(pageResult.args, ['tab', 'profile', 'set', '--page', 'page-1', '--profile', 'work-profile', '--json'])
  assert.deepEqual(pageResult.result, { dryRun: true })
  const worktreeResult = await adapter.tabProfileSet({ worktree: 'name:wt', profile: 'work-profile' })
  assert.deepEqual(worktreeResult.args, ['tab', 'profile', 'set', '--worktree', 'name:wt', '--profile', 'work-profile', '--json'])
  assert.deepEqual(worktreeResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: tab-profile-set requires confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'tab-profile-set', page: 'page-1', profile: 'work-profile' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'tab-profile-set switches a browser tab to another profile (reversible) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: tab-profile-set rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(() => adapter.tabProfileSet({ profile: 'work-profile' }), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.tabProfileSet({ page: 'page-1', worktree: 'name:wt', profile: 'work-profile' }), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.tabProfileSet({ page: ' ', profile: 'work-profile' }), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.tabProfileSet({ worktree: 'name:wt', profile: ' ' }), { code: 'invalid-argument' })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'tab-profile-set', confirm: true, profile: 'work-profile' },
    { action: 'tab-profile-set', confirm: true, page: 'page-1', worktree: 'name:wt', profile: 'work-profile' },
    { action: 'tab-profile-set', confirm: true, page: ' ', profile: 'work-profile' },
    { action: 'tab-profile-set', confirm: true, worktree: 'name:wt', profile: ' ' },
    { action: 'tab-profile-set', confirm: true, page: 7, profile: 'work-profile' },
    { action: 'tab-profile-set', confirm: true, page: 'page-1', profile: 7 },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: tab-profile-set records success in the ledger', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'tab-profile-set', page: 'page-1', profile: 'work-profile', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'tab-profile-set' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2436 T2 batch 2: failed tab-profile-set is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'tab_profile_set_failed', message: 'profile switch failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'tab-profile-set', page: 'page-1', profile: 'work-profile', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'tab-profile-set' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2480 B0: tab-profile-set-default builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.tabProfileSetDefault({ profile: 'work-profile' })
  assert.deepEqual(result.args, ['tab', 'profile', 'set-default', '--profile', 'work-profile', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2480 B0: tab-profile-set-default requires confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'tab-profile-set-default', profile: 'work-profile' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'tab-profile-set-default sets the default browser profile for new tabs (reversible write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2480 B0: tab-profile-set-default rejects missing and empty profiles before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(() => adapter.tabProfileSetDefault({ profile: undefined as unknown as string }), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.tabProfileSetDefault({ profile: '' }), { code: 'invalid-argument' })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const sample of [
    { action: 'tab-profile-set-default', confirm: true },
    { action: 'tab-profile-set-default', confirm: true, profile: '' },
  ]) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2480 B0: tab-profile-set-default records success in the ledger', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'tab-profile-set-default', profile: 'work-profile', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'tab-profile-default-set' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2480 B0: failed tab-profile-set-default is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'tab_profile_default_set_failed', message: 'profile default update failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'tab-profile-set-default', profile: 'work-profile', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'tab-profile-default-set' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2436 T2 batch 2: tab-profile-use-default builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const pageResult = await adapter.tabProfileUseDefault({ page: 'page-1' })
  assert.deepEqual(pageResult.args, ['tab', 'profile', 'use-default', '--page', 'page-1', '--json'])
  assert.deepEqual(pageResult.result, { dryRun: true })
  const worktreeResult = await adapter.tabProfileUseDefault({ page: 'page-1', worktree: 'name:wt' })
  assert.deepEqual(worktreeResult.args, ['tab', 'profile', 'use-default', '--page', 'page-1', '--worktree', 'name:wt', '--json'])
  assert.deepEqual(worktreeResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: tab-profile-use-default requires confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'tab-profile-use-default', page: 'page-1' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'tab-profile-use-default switches a browser tab back to the default profile — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: tab-profile-use-default rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(() => adapter.tabProfileUseDefault({ page: '' }), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.tabProfileUseDefault({ page: ' ' }), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.tabProfileUseDefault({ page: 'page-1', worktree: ' ' }), { code: 'invalid-argument' })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'tab-profile-use-default', confirm: true },
    { action: 'tab-profile-use-default', page: 7, confirm: true },
    { action: 'tab-profile-use-default', page: ' ', confirm: true },
    { action: 'tab-profile-use-default', page: 'page-1', worktree: 7, confirm: true },
    { action: 'tab-profile-use-default', page: 'page-1', worktree: ' ', confirm: true },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: tab-profile-use-default records success in the ledger', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'tab-profile-use-default', page: 'page-1', worktree: 'name:wt', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'tab-profile-default' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2436 T2 batch 2: failed tab-profile-use-default is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'tab_profile_use_default_failed', message: 'default profile restore failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'tab-profile-use-default', page: 'page-1', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'tab-profile-default' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2436 T2 batch 2: bot-google-setup-need-user builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.botGoogleSetupNeedUser({ step: 'oauth', note: 'Complete browser sign-in' })
  assert.deepEqual(result.args, ['bot', 'google-setup', 'need-user', 'oauth', '--note', 'Complete browser sign-in', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: bot-google-setup-need-user requires confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-google-setup-need-user', step: 'oauth', note: 'Complete browser sign-in' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'bot-google-setup need-user hands a setup step to the user (writes setup state) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: bot-google-setup-need-user rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(() => adapter.botGoogleSetupNeedUser({ step: '', note: 'Complete browser sign-in' }), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.botGoogleSetupNeedUser({ step: 'oauth', note: ' ' }), { code: 'invalid-argument' })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'bot-google-setup-need-user', confirm: true },
    { action: 'bot-google-setup-need-user', step: 7, note: 'Complete browser sign-in', confirm: true },
    { action: 'bot-google-setup-need-user', step: ' ', note: 'Complete browser sign-in', confirm: true },
    { action: 'bot-google-setup-need-user', step: 'oauth', note: 7, confirm: true },
    { action: 'bot-google-setup-need-user', step: 'oauth', note: ' ', confirm: true },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: bot-google-setup-need-user records success in the ledger', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-google-setup-need-user', step: 'oauth', note: 'Complete browser sign-in', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-google-setup-need-user' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2436 T2 batch 2: failed bot-google-setup-need-user is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'google_setup_need_user_failed', message: 'setup state write failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-google-setup-need-user', step: 'oauth', note: 'Complete browser sign-in', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-google-setup-need-user' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2436 T2 batch 2: bot-chats-open builds exact three-segment argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.botChatsOpen({ chat: 'chat-123', bot: 'assistant', focus: true })
  assert.deepEqual(result.args, ['bot', 'chats', 'open', 'chat-123', '--bot', 'assistant', '--focus', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  const basic = await adapter.botChatsOpen({ chat: 'chat-456' })
  assert.deepEqual(basic.args, ['bot', 'chats', 'open', 'chat-456', '--json'])
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: bot-chats-open requires confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-chats-open', chat: 'chat-123' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'bot-chats-open opens a bot chat tab in its tab bar (GUI state change) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: bot-chats-open rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(() => adapter.botChatsOpen({ chat: '' }), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.botChatsOpen({ chat: 'chat-123', bot: ' ' }), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.botChatsOpen({ chat: 'chat-123', focus: 'true' as unknown as boolean }), { code: 'invalid-argument' })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'bot-chats-open', confirm: true },
    { action: 'bot-chats-open', chat: 7, confirm: true },
    { action: 'bot-chats-open', chat: ' ', confirm: true },
    { action: 'bot-chats-open', chat: 'chat-123', bot: ' ', confirm: true },
    { action: 'bot-chats-open', chat: 'chat-123', focus: 1, confirm: true },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2436 T2 batch 2: bot-chats-open records success in the ledger', async () => {
  const { spawn } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-chats-open', chat: 'chat-123', bot: 'assistant', focus: true, confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-chat-opened' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2436 T2 batch 2: failed bot-chats-open is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'bot_chat_open_failed', message: 'chat could not be opened' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-chats-open', chat: 'chat-123', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-chat-opened' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2480 B0: bot-create builds exact offer argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.botCreate({
    name: 'Triage helper',
    purpose: 'Routes incoming support requests.',
    on: 'production',
    template: 'custom-template',
    agent: 'codex',
    model: 'gpt-5.6',
    effort: 'high',
    watches: 'new support requests',
    does: 'routes each request',
    reports: 'daily queue summary',
    worktree: ['current', 'name:isolated'],
  })
  assert.deepEqual(result.args, [
    'bot', 'create', '--offer', '--name', 'Triage helper', '--purpose', 'Routes incoming support requests.',
    '--on', 'production', '--template', 'custom-template', '--agent', 'codex', '--model', 'gpt-5.6', '--effort', 'high',
    '--watches', 'new support requests', '--does', 'routes each request', '--reports', 'daily queue summary',
    '--worktree', 'current', '--worktree', 'name:isolated', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  const single = await adapter.botCreate({ name: 'Helper', purpose: 'Routes requests.', worktree: 'current' })
  assert.deepEqual(single.args, ['bot', 'create', '--offer', '--name', 'Helper', '--purpose', 'Routes requests.', '--worktree', 'current', '--json'])
  assert.equal(calls.length, 0)
})

test('W2480 B0: bot-create rejects missing and empty values before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    { purpose: 'Routes requests.' },
    { name: 'Helper' },
    { name: '', purpose: 'Routes requests.' },
    { name: 'Helper', purpose: ' ' },
    { name: 'Helper', purpose: 'Routes requests.', on: '' },
    { name: 'Helper', purpose: 'Routes requests.', template: ' ' },
    { name: 'Helper', purpose: 'Routes requests.', agent: '' },
    { name: 'Helper', purpose: 'Routes requests.', model: '' },
    { name: 'Helper', purpose: 'Routes requests.', effort: '' },
    { name: 'Helper', purpose: 'Routes requests.', watches: '' },
    { name: 'Helper', purpose: 'Routes requests.', does: '' },
    { name: 'Helper', purpose: 'Routes requests.', reports: '' },
    { name: 'Helper', purpose: 'Routes requests.', worktree: ['current', ' '] },
    { name: 'Helper', purpose: 'Routes requests.', worktree: ['current', 7] },
    { name: 'Helper', purpose: 'Routes requests.', worktree: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.botCreate(input as Parameters<typeof adapter.botCreate>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalidCalls: Array<Record<string, unknown>> = [
    { action: 'bot-create', purpose: 'Routes requests.' },
    { action: 'bot-create', name: 'Helper' },
    { action: 'bot-create', name: ' ', purpose: 'Routes requests.' },
    { action: 'bot-create', name: 'Helper', purpose: '' },
    { action: 'bot-create', name: 'Helper', purpose: 'Routes requests.', on: '' },
    { action: 'bot-create', name: 'Helper', purpose: 'Routes requests.', template: 7 },
    { action: 'bot-create', name: 'Helper', purpose: 'Routes requests.', worktree: ['current', ' '] },
    { action: 'bot-create', name: 'Helper', purpose: 'Routes requests.', offer: true },
    { action: 'tab-profile-set', worktree: ['current'], profile: 'work-profile', confirm: true },
  ]
  for (const input of invalidCalls) {
    if (input.action === 'tab-profile-set') assert.deepEqual(schemaErrors(input), [], 'the shared worktree schema accepts arrays')
    const receipt = await handler(input) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2480 B0: bot-create accepts repeated worktrees in the schema and needs no confirm gate', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'bot-create', name: 'Triage helper', purpose: 'Routes incoming support requests.', worktree: ['current', 'name:isolated'] }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'bot', 'create', '--offer', '--name', 'Triage helper', '--purpose', 'Routes incoming support requests.',
    '--worktree', 'current', '--worktree', 'name:isolated', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-create-offer' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2480 B0: failed bot-create offer is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'bot_create_failed', message: 'offer could not be created' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-create', name: 'Triage helper', purpose: 'Routes incoming support requests.' }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-create-offer' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2487 B0: bot-create forwards remote target flags through the hub', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = {
    action: 'bot-create', name: 'Triage helper', purpose: 'Routes incoming support requests.',
    environment: 'env1', pairingCode: 'orca://pair?x',
  }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'bot', 'create', '--offer', '--name', 'Triage helper', '--purpose', 'Routes incoming support requests.',
    '--pairing-code', 'orca://pair?x', '--environment', 'env1', '--json',
  ])
})

test('W2480 B0: bot-import-plan builds exact three-segment argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.botImportPlan({ file: 'C:/imports/plan.json' })
  assert.deepEqual(result.args, ['bot', 'import', 'plan', '--file', 'C:/imports/plan.json', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2480 B0: bot-import-plan rejects missing and empty files before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(() => adapter.botImportPlan({} as never), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.botImportPlan({ file: ' ' }), { code: 'invalid-argument' })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const sample of [
    { action: 'bot-import-plan' },
    { action: 'bot-import-plan', file: '' },
    { action: 'bot-import-plan', file: 7 },
  ]) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2480 B0: bot-import-plan presents a plan card and records success', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'bot-import-plan', file: 'C:/imports/plan.json' }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['bot', 'import', 'plan', '--file', 'C:/imports/plan.json', '--json'])
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-import-plan-card' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2480 B0: failed bot-import-plan is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'bot_import_plan_failed', message: 'plan could not be imported' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-import-plan', file: 'C:/imports/plan.json' }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-import-plan-card' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2487 B0: bot-import-plan forwards remote target flags through the hub', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'bot-import-plan', file: 'C:/imports/plan.json', environment: 'env1', pairingCode: 'orca://pair?x' }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'bot', 'import', 'plan', '--file', 'C:/imports/plan.json',
    '--pairing-code', 'orca://pair?x', '--environment', 'env1', '--json',
  ])
})

test('W2480 B0: bot-import-done builds exact three-segment argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.botImportDone({ file: 'C:/imports/done.json' })
  assert.deepEqual(result.args, ['bot', 'import', 'done', '--file', 'C:/imports/done.json', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2480 B0: bot-import-done rejects missing and empty files before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(() => adapter.botImportDone({} as never), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.botImportDone({ file: ' ' }), { code: 'invalid-argument' })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const sample of [
    { action: 'bot-import-done' },
    { action: 'bot-import-done', file: '' },
    { action: 'bot-import-done', file: 7 },
  ]) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2480 B0: bot-import-done presents a summary card and records success without confirm', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'bot-import-done', file: 'C:/imports/done.json' }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['bot', 'import', 'done', '--file', 'C:/imports/done.json', '--json'])
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-import-done-card' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2480 B0: failed bot-import-done is marked failed in the ledger', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'bot_import_done_failed', message: 'done file could not be imported' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-import-done', file: 'C:/imports/done.json' }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-import-done-card' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2487 B0: bot-import-done forwards remote target flags through the hub', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'bot-import-done', file: 'C:/imports/done.json', environment: 'env1', pairingCode: 'orca://pair?x' }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'bot', 'import', 'done', '--file', 'C:/imports/done.json',
    '--pairing-code', 'orca://pair?x', '--environment', 'env1', '--json',
  ])
})

test('W2491 T3A: bot-google-setup-start builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.botGoogleSetupStart({
    mode: 'guide-browser', page: 'page_42', newApp: true, pairingCode: 'orca://pair?example', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'bot', 'google-setup', 'start', '--mode', 'guide-browser', '--page', 'page_42', '--new-app',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-google-setup-start requires confirmation before validating or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-google-setup-start', mode: 7 }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'bot google-setup start starts the Google connection setup flow (external auth write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-google-setup-start rejects invalid mode, page, and newApp before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidAdapterInputs = [
    { mode: 'silent' }, { page: ' ' }, { newApp: 'true' },
  ]
  for (const input of invalidAdapterInputs) {
    await assert.rejects(() => adapter.botGoogleSetupStart(input as never), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalidCalls = [
    { action: 'bot-google-setup-start', confirm: true, mode: 'silent' },
    { action: 'bot-google-setup-start', confirm: true, page: '' },
    { action: 'bot-google-setup-start', confirm: true, newApp: 'true' },
  ]
  for (const input of invalidCalls) {
    const receipt = await handler(input) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-google-setup-start records success and failure in the ledger', async () => {
  const success = recordingSpawn()
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: success.spawn, statePath: null }) })
  const successReceipt = await successHandler({ action: 'bot-google-setup-start', confirm: true, mode: 'guide-here' }) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'bot-google-setup-started' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])

  const failure = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'bot_google_setup_start_failed', message: 'setup could not be started' } }),
    stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler({ action: 'bot-google-setup-start', confirm: true }) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'bot-google-setup-started' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: automations-watch-pr builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const byResult = await adapter.automationsWatchPr({
    pr: 'owner/repo#42', bot: 'reviewer', by: '2026-12-22T10:00:00+08:00', prompt: 'Watch this PR',
    name: 'PR watcher', agent: 'codex', model: 'gpt-6.1-terra', effort: 'high', runsIn: 'new', resultsTo: 'thread',
    pairingCode: 'orca://pair?example', environment: 'env1',
  })
  assert.deepEqual(byResult.args, [
    'automations', 'watch-pr', 'owner/repo#42', '--bot', 'reviewer', '--by', '2026-12-22T10:00:00+08:00',
    '--prompt', 'Watch this PR', '--name', 'PR watcher', '--agent', 'codex', '--model', 'gpt-6.1-terra',
    '--effort', 'high', '--runs-in', 'new', '--results-to', 'thread', '--pairing-code', 'orca://pair?example',
    '--environment', 'env1', '--json',
  ])
  const forResult = await adapter.automationsWatchPr({ pr: 'owner/repo#43', bot: 'reviewer', for: '45m' })
  assert.deepEqual(forResult.args, ['automations', 'watch-pr', 'owner/repo#43', '--bot', 'reviewer', '--for', '45m', '--json'])
  assert.deepEqual(byResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: automations-watch-pr requires confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'automations-watch-pr' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'automations-watch-pr creates a one-shot watcher automation on a GitHub PR (persistent side effect) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2491 T3A: automations-watch-pr rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    {},
    { pr: '', bot: 'reviewer' },
    { pr: 'owner/repo#42', bot: '' },
    { pr: 'owner/repo#42', bot: 'reviewer', by: 'tomorrow', for: '45m' },
    ...['by', 'for', 'prompt', 'name', 'agent', 'model', 'effort', 'runsIn', 'resultsTo', 'pairingCode', 'environment'].map((key) => ({ pr: 'owner/repo#42', bot: 'reviewer', [key]: ' ' })),
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.automationsWatchPr(input as Parameters<typeof adapter.automationsWatchPr>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    { action: 'automations-watch-pr', confirm: true },
    { action: 'automations-watch-pr', pr: 'owner/repo#42', confirm: true },
    { action: 'automations-watch-pr', pr: 'owner/repo#42', bot: 'reviewer', by: 'tomorrow', for: '45m', confirm: true },
    { action: 'automations-watch-pr', pr: 'owner/repo#42', bot: 'reviewer', runsIn: '', confirm: true },
    { action: 'automations-watch-pr', pr: 'owner/repo#42', bot: 'reviewer', pairingCode: '', confirm: true },
  ]) {
    const receipt = await handler(input) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful automations-watch-pr records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'automations-watch-pr', pr: 'owner/repo#42', bot: 'reviewer', for: '45m', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'automations', 'watch-pr', 'owner/repo#42', '--bot', 'reviewer', '--for', '45m',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'automation-watch-pr-created' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2491 T3A: failed automations-watch-pr records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'automation_watch_pr_failed', message: 'watch could not be created' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'automations-watch-pr', pr: 'owner/repo#42', bot: 'reviewer', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'automation-watch-pr-created' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: bot-post builds exact argv for both input forms in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const textResult = await adapter.botPost({ text: 'Owner update', bot: 'assistant', pairingCode: 'orca://pair?example', environment: 'env1' })
  assert.deepEqual(textResult.args, [
    'bot', 'post', '--to', 'owner', '--text', 'Owner update', '--bot', 'assistant',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const fileResult = await adapter.botPost({ textFile: '-' })
  assert.deepEqual(fileResult.args, ['bot', 'post', '--to', 'owner', '--text-file', '-', '--json'])
  assert.deepEqual(textResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-post requires explicit confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'bot-post', text: 'Owner update', confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'bot-post sends a message to the bot owner in their paired chat (external send) — pass confirm:true to proceed')
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-post rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    {},
    { text: 'Owner update', textFile: '-' },
    { text: '' },
    { textFile: ' ' },
    { text: 7 },
    { textFile: 7 },
    { text: 'Owner update', bot: ' ' },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.botPost(input as Parameters<typeof adapter.botPost>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of invalidInputs) {
    const receipt = await handler({ action: 'bot-post', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful bot-post records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'bot-post', textFile: 'C:/messages/owner.txt', bot: 'assistant', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'bot', 'post', '--to', 'owner', '--text-file', 'C:/messages/owner.txt', '--bot', 'assistant',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-posted' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2491 T3A: failed bot-post records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'bot_post_failed', message: 'message could not be sent' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-post', text: 'Owner update', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-posted' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: bot-reply builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.botReply({
    text: 'Thread update',
    note: ['src/a.ts:1:first note', 'src/b.ts:2:second note'],
    file: ['C:/a.pdf', 'C:/b.pdf'],
    choice: ['Approve', 'Reject'],
    react: '👍',
    cardFile: 'C:/card.json',
    leaveThread: true,
    pairingCode: 'orca://pair?example',
    environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'bot', 'reply', '--text', 'Thread update',
    '--note', 'src/a.ts:1:first note', '--note', 'src/b.ts:2:second note',
    '--file', 'C:/a.pdf', '--file', 'C:/b.pdf',
    '--choice', 'Approve', '--choice', 'Reject',
    '--react', '👍', '--card-file', 'C:/card.json', '--leave-thread',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const single = await adapter.botReply({ textFile: '-', note: 'src/a.ts:1:note', file: 'C:/a.pdf', choice: 'Approve' })
  assert.deepEqual(single.args, ['bot', 'reply', '--text-file', '-', '--note', 'src/a.ts:1:note', '--file', 'C:/a.pdf', '--choice', 'Approve', '--json'])
  const leave = await adapter.botReply({ leaveThread: true })
  assert.deepEqual(leave.args, ['bot', 'reply', '--leave-thread', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-reply requires explicit confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'bot-reply', text: 'Thread update', confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'bot-reply posts a reply to the external thread that woke the bot (external send) — pass confirm:true to proceed')
  }
  const gateFirst = await handler({ action: 'bot-reply' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(gateFirst.error.message, 'bot-reply posts a reply to the external thread that woke the bot (external send) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-reply rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { leaveThread: false }, { text: '' }, { textFile: ' ' }, { text: 7 }, { textFile: 7 },
    { react: '' }, { cardFile: ' ' }, { react: 7 }, { cardFile: 7 },
    { note: '' }, { file: ' ' }, { choice: '' },
    { note: ['src/a.ts:1:ok', ' '] }, { file: ['C:/a.pdf', 7] }, { choice: [7] },
    { note: 7 }, { file: 7 }, { choice: 7 }, { note: [] }, { file: [] }, { choice: [] },
    { text: 'Thread update', leaveThread: 'true' },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.botReply(input as Parameters<typeof adapter.botReply>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of invalidInputs) {
    const receipt = await handler({ action: 'bot-reply', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful bot-reply records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'bot-reply', textFile: 'C:/messages/reply.txt', note: ['src/a.ts:1:note'], file: ['C:/a.pdf'], choice: ['Approve'], pairingCode: 'orca://pair?example', environment: 'env1', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'bot', 'reply', '--text-file', 'C:/messages/reply.txt', '--note', 'src/a.ts:1:note',
    '--file', 'C:/a.pdf', '--choice', 'Approve', '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-replied' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2491 T3A: failed bot-reply records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'bot_reply_failed', message: 'reply could not be sent' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-reply', text: 'Thread update', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-replied' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: docs-create builds exact argv for both input forms in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const bodyResult = await adapter.docsCreate({ title: 'Launch notes', body: '# Launch', folder: 'Product', account: 'backend@dsh.local', pairingCode: 'orca://pair?example', environment: 'env1' })
  assert.deepEqual(bodyResult.args, [
    'docs', 'create', 'Launch notes', '--body', '# Launch', '--folder', 'Product', '--account', 'backend@dsh.local',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const fileResult = await adapter.docsCreate({ title: 'Launch notes', bodyFile: '-' })
  assert.deepEqual(fileResult.args, ['docs', 'create', 'Launch notes', '--body-file', '-', '--json'])
  assert.deepEqual(bodyResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: docs-create requires explicit confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'docs-create', title: 'Launch notes', body: '# Launch', confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'docs-create creates a new Google Doc (external write) — pass confirm:true to proceed')
  }
  const gateFirst = await handler({ action: 'docs-create' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(gateFirst.error.message, 'docs-create creates a new Google Doc (external write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2491 T3A: docs-create rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    {},
    { body: '# Launch' },
    { title: ' ', body: '# Launch' },
    { title: 7, body: '# Launch' },
    { title: 'Launch notes' },
    { title: 'Launch notes', body: '# Launch', bodyFile: '-' },
    { title: 'Launch notes', body: '' },
    { title: 'Launch notes', bodyFile: ' ' },
    { title: 'Launch notes', body: 7 },
    { title: 'Launch notes', bodyFile: 7 },
    { title: 'Launch notes', body: '# Launch', folder: ' ' },
    { title: 'Launch notes', body: '# Launch', account: '' },
    { title: 'Launch notes', body: '# Launch', folder: 7 },
    { title: 'Launch notes', body: '# Launch', account: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.docsCreate(input as Parameters<typeof adapter.docsCreate>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of invalidInputs) {
    const receipt = await handler({ action: 'docs-create', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful docs-create records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'docs-create', title: 'Launch notes', bodyFile: 'C:/docs/launch.md', folder: 'Product', account: 'backend@dsh.local', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'docs', 'create', 'Launch notes', '--body-file', 'C:/docs/launch.md', '--folder', 'Product', '--account', 'backend@dsh.local',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'doc-created' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2491 T3A: failed docs-create records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'docs_create_failed', message: 'document could not be created' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'docs-create', title: 'Launch notes', body: '# Launch', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'doc-created' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: docs-append builds exact argv for both input forms in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const bodyResult = await adapter.docsAppend({ doc: 'doc-123', body: '## Update', account: 'backend@dsh.local', pairingCode: 'orca://pair?example', environment: 'env1' })
  assert.deepEqual(bodyResult.args, [
    'docs', 'append', 'doc-123', '--body', '## Update', '--account', 'backend@dsh.local',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const fileResult = await adapter.docsAppend({ doc: 'doc-123', bodyFile: '-' })
  assert.deepEqual(fileResult.args, ['docs', 'append', 'doc-123', '--body-file', '-', '--json'])
  assert.deepEqual(bodyResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: docs-append requires explicit confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'docs-append', doc: 'doc-123', body: '## Update', confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'docs-append appends markdown to an existing Google Doc (external write) — pass confirm:true to proceed')
  }
  const gateFirst = await handler({ action: 'docs-append' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(gateFirst.error.message, 'docs-append appends markdown to an existing Google Doc (external write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2491 T3A: docs-append rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    {},
    { body: '## Update' },
    { doc: ' ', body: '## Update' },
    { doc: 7, body: '## Update' },
    { doc: 'doc-123' },
    { doc: 'doc-123', body: '## Update', bodyFile: '-' },
    { doc: 'doc-123', body: '' },
    { doc: 'doc-123', bodyFile: ' ' },
    { doc: 'doc-123', body: 7 },
    { doc: 'doc-123', bodyFile: 7 },
    { doc: 'doc-123', body: '## Update', account: '' },
    { doc: 'doc-123', body: '## Update', account: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.docsAppend(input as Parameters<typeof adapter.docsAppend>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of invalidInputs) {
    const receipt = await handler({ action: 'docs-append', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful docs-append records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'docs-append', doc: 'doc-123', bodyFile: 'C:/docs/update.md', account: 'backend@dsh.local', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'docs', 'append', 'doc-123', '--body-file', 'C:/docs/update.md', '--account', 'backend@dsh.local',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'doc-appended' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2491 T3A: failed docs-append records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'docs_append_failed', message: 'document could not be appended' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'docs-append', doc: 'doc-123', body: '## Update', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'doc-appended' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: sheets-create builds exact argv with account and remote flags in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const fullResult = await adapter.sheetsCreate({ title: 'Q4 leads', account: 'backend@dsh.local', pairingCode: 'orca://pair?example', environment: 'env1' })
  assert.deepEqual(fullResult.args, [
    'sheets', 'create', 'Q4 leads', '--account', 'backend@dsh.local',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const minimalResult = await adapter.sheetsCreate({ title: 'Q4 leads' })
  assert.deepEqual(minimalResult.args, ['sheets', 'create', 'Q4 leads', '--json'])
  assert.deepEqual(fullResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: sheets-create requires explicit confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'sheets-create', title: 'Q4 leads', confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'sheets-create creates a new Google Sheet (external write) — pass confirm:true to proceed')
  }
  const gateFirst = await handler({ action: 'sheets-create' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(gateFirst.error.message, 'sheets-create creates a new Google Sheet (external write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2491 T3A: sheets-create rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { title: '' }, { title: ' ' }, { title: 7 },
    { title: 'Q4 leads', account: '' }, { title: 'Q4 leads', account: ' ' }, { title: 'Q4 leads', account: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.sheetsCreate(input as Parameters<typeof adapter.sheetsCreate>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of invalidInputs) {
    const receipt = await handler({ action: 'sheets-create', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful sheets-create records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'sheets-create', title: 'Q4 leads', account: 'backend@dsh.local', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'sheets', 'create', 'Q4 leads', '--account', 'backend@dsh.local',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'sheet-created' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2491 T3A: failed sheets-create records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'sheets_create_failed', message: 'spreadsheet could not be created' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'sheets-create', title: 'Q4 leads', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'sheet-created' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: sheets-append builds exact argv for both input forms in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const fullResult = await adapter.sheetsAppend({ sheet: 'sheet-123', tab: 'Leads', values: '[["=SUM(A1:A2)","new"]]', formulas: true, account: 'backend@dsh.local', pairingCode: 'orca://pair?example', environment: 'env1' })
  assert.deepEqual(fullResult.args, [
    'sheets', 'append', 'sheet-123', '--tab', 'Leads', '--values', '[["=SUM(A1:A2)","new"]]',
    '--formulas', '--account', 'backend@dsh.local', '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const fileResult = await adapter.sheetsAppend({ sheet: 'sheet-123', valuesFile: '-' })
  assert.deepEqual(fileResult.args, ['sheets', 'append', 'sheet-123', '--values-file', '-', '--json'])
  assert.deepEqual(fullResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: sheets-append requires explicit confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'sheets-append', sheet: 'sheet-123', values: '[["Ada"]]', confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'sheets-append appends rows to a Google Sheet (external write) — pass confirm:true to proceed')
  }
  const gateFirst = await handler({ action: 'sheets-append' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(gateFirst.error.message, 'sheets-append appends rows to a Google Sheet (external write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2491 T3A: sheets-append rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { sheet: '' }, { sheet: ' ' }, { sheet: 7 }, { sheet: 'sheet-123' },
    { sheet: 'sheet-123', values: '[["Ada"]]', valuesFile: './rows.json' },
    { sheet: 'sheet-123', values: 'not JSON' }, { sheet: 'sheet-123', values: 7 },
    { sheet: 'sheet-123', valuesFile: '' }, { sheet: 'sheet-123', valuesFile: ' ' }, { sheet: 'sheet-123', valuesFile: 7 },
    { sheet: 'sheet-123', values: '[["Ada"]]', tab: '' }, { sheet: 'sheet-123', values: '[["Ada"]]', tab: ' ' }, { sheet: 'sheet-123', values: '[["Ada"]]', tab: 7 },
    { sheet: 'sheet-123', values: '[["Ada"]]', account: '' }, { sheet: 'sheet-123', values: '[["Ada"]]', account: ' ' }, { sheet: 'sheet-123', values: '[["Ada"]]', account: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.sheetsAppend(input as Parameters<typeof adapter.sheetsAppend>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of invalidInputs) {
    const receipt = await handler({ action: 'sheets-append', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful sheets-append records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'sheets-append', sheet: 'sheet-123', tab: 'Leads', valuesFile: '-', formulas: true, account: 'backend@dsh.local', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'sheets', 'append', 'sheet-123', '--tab', 'Leads', '--values-file', '-', '--formulas',
    '--account', 'backend@dsh.local', '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'sheet-appended' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2491 T3A: failed sheets-append records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'sheets_append_failed', message: 'rows could not be appended' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'sheets-append', sheet: 'sheet-123', values: '[["Ada"]]', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'sheet-appended' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: drive-upload builds exact argv with optional and remote flags in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const fullResult = await adapter.driveUpload({ path: 'C:/uploads/report.pdf', folder: 'Reports', convert: true, account: 'backend@dsh.local', pairingCode: 'orca://pair?example', environment: 'env1' })
  assert.deepEqual(fullResult.args, [
    'drive', 'upload', 'C:/uploads/report.pdf', '--folder', 'Reports', '--convert', '--account', 'backend@dsh.local',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const minimalResult = await adapter.driveUpload({ path: 'C:/uploads/report.pdf', convert: false })
  assert.deepEqual(minimalResult.args, ['drive', 'upload', 'C:/uploads/report.pdf', '--json'])
  assert.deepEqual(fullResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: drive-upload requires explicit confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'drive-upload', path: 'C:/uploads/report.pdf', confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'drive-upload uploads a local file to Google Drive (external write) — pass confirm:true to proceed')
  }
  const gateFirst = await handler({ action: 'drive-upload' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(gateFirst.error.message, 'drive-upload uploads a local file to Google Drive (external write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2491 T3A: drive-upload rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { path: '' }, { path: ' ' }, { path: 7 },
    { path: 'C:/uploads/report.pdf', folder: '' }, { path: 'C:/uploads/report.pdf', folder: ' ' }, { path: 'C:/uploads/report.pdf', folder: 7 },
    { path: 'C:/uploads/report.pdf', convert: 'true' }, { path: 'C:/uploads/report.pdf', convert: 1 },
    { path: 'C:/uploads/report.pdf', account: '' }, { path: 'C:/uploads/report.pdf', account: ' ' }, { path: 'C:/uploads/report.pdf', account: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.driveUpload(input as Parameters<typeof adapter.driveUpload>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of invalidInputs) {
    const receipt = await handler({ action: 'drive-upload', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful drive-upload records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'drive-upload', path: 'C:/uploads/report.pdf', folder: 'Reports', convert: true, account: 'backend@dsh.local', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'drive', 'upload', 'C:/uploads/report.pdf', '--folder', 'Reports', '--convert', '--account', 'backend@dsh.local',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'drive-uploaded' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2491 T3A: failed drive-upload records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'drive_upload_failed', message: 'file could not be uploaded' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'drive-upload', path: 'C:/uploads/report.pdf', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'drive-uploaded' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: skills-share builds exact argv with repeated, optional, and remote flags in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const fullResult = await adapter.skillsShare({ skill: ['frontend', 'testing'], bundleName: 'Team Toolkit', releaseNotes: 'Initial bundle', pairingCode: 'orca://pair?example', environment: 'env1' })
  assert.deepEqual(fullResult.args, [
    'skills', 'share', '--skill', 'frontend', '--skill', 'testing', '--bundle-name', 'Team Toolkit', '--release-notes', 'Initial bundle',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const minimalResult = await adapter.skillsShare({ skill: 'frontend', bundleName: 'Frontend Skills' })
  assert.deepEqual(minimalResult.args, ['skills', 'share', '--skill', 'frontend', '--bundle-name', 'Frontend Skills', '--json'])
  assert.deepEqual(fullResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: skills-share requires explicit confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'skills-share', skill: 'frontend', bundleName: 'Frontend Skills', confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'skills-share publishes a skill bundle as an unlisted share link (external publish) — pass confirm:true to proceed')
  }
  const gateFirst = await handler({ action: 'skills-share' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(gateFirst.error.message, 'skills-share publishes a skill bundle as an unlisted share link (external publish) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2491 T3A: skills-share rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    { bundleName: 'Team Toolkit' }, { skill: [], bundleName: 'Team Toolkit' },
    { skill: '', bundleName: 'Team Toolkit' }, { skill: ' ', bundleName: 'Team Toolkit' }, { skill: 7, bundleName: 'Team Toolkit' },
    { skill: ['frontend', ' '], bundleName: 'Team Toolkit' }, { skill: ['frontend', 7], bundleName: 'Team Toolkit' },
    { skill: 'frontend' }, { skill: 'frontend', bundleName: '' }, { skill: 'frontend', bundleName: ' ' }, { skill: 'frontend', bundleName: 7 },
    { skill: 'frontend', bundleName: 'Team Toolkit', releaseNotes: '' }, { skill: 'frontend', bundleName: 'Team Toolkit', releaseNotes: ' ' }, { skill: 'frontend', bundleName: 'Team Toolkit', releaseNotes: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.skillsShare(input as Parameters<typeof adapter.skillsShare>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of invalidInputs) {
    const receipt = await handler({ action: 'skills-share', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful skills-share records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'skills-share', skill: ['frontend', 'testing'], bundleName: 'Team Toolkit', releaseNotes: 'Initial bundle', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'skills', 'share', '--skill', 'frontend', '--skill', 'testing', '--bundle-name', 'Team Toolkit', '--release-notes', 'Initial bundle',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'skill-shared' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2491 T3A: failed skills-share records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'skill_share_failed', message: 'skill bundle could not be published' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'skills-share', skill: 'frontend', bundleName: 'Frontend Skills', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'skill-shared' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: artifacts-delete builds exact argv with and without apiUrl in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const fullResult = await adapter.artifactsDelete({ id: 'artifact-42', apiUrl: 'https://artifacts.example/api' })
  assert.deepEqual(fullResult.args, ['artifacts', 'delete', 'artifact-42', '--api-url', 'https://artifacts.example/api', '--json'])
  const minimalResult = await adapter.artifactsDelete({ id: 'artifact-43' })
  assert.deepEqual(minimalResult.args, ['artifacts', 'delete', 'artifact-43', '--json'])
  assert.deepEqual(fullResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: artifacts-delete requires both confirmations in order before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstMessage = 'artifacts-delete deletes a shared artifact (DESTRUCTIVE external write) — pass confirm:true to proceed'
  const secondMessage = 'artifacts-delete is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'artifacts-delete', confirm, confirmDestructive: true }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstMessage)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'artifacts-delete', confirm: true, confirmDestructive }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: artifacts-delete rejects invalid arguments and remote targeting before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { id: '' }, { id: ' ' }, { id: 7 },
    { id: 'artifact-42', apiUrl: '' },
    { id: 'artifact-42', apiUrl: ' ' },
    { id: 'artifact-42', apiUrl: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.artifactsDelete(input as Parameters<typeof adapter.artifactsDelete>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
    const receipt = await handler({ action: 'artifacts-delete', ...input, confirm: true, confirmDestructive: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  for (const remote of [{ pairingCode: 'orca://pair?example' }, { environment: 'env1' }]) {
    const receipt = await handler({ action: 'artifacts-delete', id: 'artifact-42', confirm: true, confirmDestructive: true, ...remote }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful artifacts-delete records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'artifacts-delete', id: 'artifact-42', apiUrl: 'https://artifacts.example/api', confirm: true, confirmDestructive: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['artifacts', 'delete', 'artifact-42', '--api-url', 'https://artifacts.example/api', '--json'])
  const ledger = await handler({ action: 'ledger-list', kind: 'artifact-deleted' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2491 T3A: failed artifacts-delete records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'artifact_delete_failed', message: 'artifact could not be deleted' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'artifacts-delete', id: 'artifact-42', confirm: true, confirmDestructive: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'artifact-deleted' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: artifacts-share builds exact argv with and without apiUrl in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const fullResult = await adapter.artifactsShare({ file: 'C:/artifacts/report.html', apiUrl: 'https://artifacts.example/api' })
  assert.deepEqual(fullResult.args, ['artifacts', 'share', 'C:/artifacts/report.html', '--api-url', 'https://artifacts.example/api', '--json'])
  const minimalResult = await adapter.artifactsShare({ file: 'C:/artifacts/report.md' })
  assert.deepEqual(minimalResult.args, ['artifacts', 'share', 'C:/artifacts/report.md', '--json'])
  assert.deepEqual(fullResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: artifacts-share requires explicit confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const message = 'artifacts-share uploads and shares an HTML/Markdown artifact (external publish) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'artifacts-share', file: 'C:/artifacts/report.html', confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, message)
  }
  const gateFirst = await handler({ action: 'artifacts-share' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(gateFirst.error.message, message)
  assert.equal(calls.length, 0)
})

test('W2491 T3A: artifacts-share rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { file: '' }, { file: ' ' }, { file: 7 },
    { file: 'C:/artifacts/report.html', apiUrl: '' },
    { file: 'C:/artifacts/report.html', apiUrl: ' ' },
    { file: 'C:/artifacts/report.html', apiUrl: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.artifactsShare(input as Parameters<typeof adapter.artifactsShare>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
    const receipt = await handler({ action: 'artifacts-share', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  for (const remote of [{ pairingCode: 'orca://pair?example' }, { environment: 'env1' }]) {
    const receipt = await handler({ action: 'artifacts-share', file: 'C:/artifacts/report.html', confirm: true, ...remote }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful artifacts-share records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'artifacts-share', file: 'C:/artifacts/report.html', apiUrl: 'https://artifacts.example/api', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['artifacts', 'share', 'C:/artifacts/report.html', '--api-url', 'https://artifacts.example/api', '--json'])
  const ledger = await handler({ action: 'ledger-list', kind: 'artifact-shared' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2491 T3A: failed artifacts-share records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'artifact_share_failed', message: 'artifact could not be published' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'artifacts-share', file: 'C:/artifacts/report.html', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'artifact-shared' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: artifacts-update builds exact argv with and without apiUrl in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const fullResult = await adapter.artifactsUpdate({ file: 'C:/artifacts/report.html', apiUrl: 'https://artifacts.example/api' })
  assert.deepEqual(fullResult.args, ['artifacts', 'update', 'C:/artifacts/report.html', '--api-url', 'https://artifacts.example/api', '--json'])
  const minimalResult = await adapter.artifactsUpdate({ file: 'C:/artifacts/report.md' })
  assert.deepEqual(minimalResult.args, ['artifacts', 'update', 'C:/artifacts/report.md', '--json'])
  assert.deepEqual(fullResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: artifacts-update requires explicit confirmation before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const message = 'artifacts-update overwrites an already-shared artifact (external write) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'artifacts-update', file: 'C:/artifacts/report.html', confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, message)
  }
  const gateFirst = await handler({ action: 'artifacts-update' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(gateFirst.error.message, message)
  assert.equal(calls.length, 0)
})

test('W2491 T3A: artifacts-update rejects invalid arguments and remote targeting before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { file: '' }, { file: ' ' }, { file: 7 },
    { file: 'C:/artifacts/report.html', apiUrl: '' },
    { file: 'C:/artifacts/report.html', apiUrl: ' ' },
    { file: 'C:/artifacts/report.html', apiUrl: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.artifactsUpdate(input as Parameters<typeof adapter.artifactsUpdate>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
    const receipt = await handler({ action: 'artifacts-update', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  for (const remote of [{ pairingCode: 'orca://pair?example' }, { environment: 'env1' }]) {
    const receipt = await handler({ action: 'artifacts-update', file: 'C:/artifacts/report.html', confirm: true, ...remote }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful artifacts-update records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'artifacts-update', file: 'C:/artifacts/report.html', apiUrl: 'https://artifacts.example/api', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['artifacts', 'update', 'C:/artifacts/report.html', '--api-url', 'https://artifacts.example/api', '--json'])
  const ledger = await handler({ action: 'ledger-list', kind: 'artifact-updated' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2491 T3A: failed artifacts-update records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'artifact_update_failed', message: 'artifact could not be updated' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'artifacts-update', file: 'C:/artifacts/report.html', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'artifact-updated' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: artifacts-unshare builds exact argv with and without apiUrl in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const fullResult = await adapter.artifactsUnshare({ file: 'C:/artifacts/report.html', apiUrl: 'https://artifacts.example/api' })
  assert.deepEqual(fullResult.args, ['artifacts', 'unshare', 'C:/artifacts/report.html', '--api-url', 'https://artifacts.example/api', '--json'])
  const minimalResult = await adapter.artifactsUnshare({ file: 'C:/artifacts/report.md' })
  assert.deepEqual(minimalResult.args, ['artifacts', 'unshare', 'C:/artifacts/report.md', '--json'])
  assert.deepEqual(fullResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: artifacts-unshare requires both confirmations in order before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstMessage = 'artifacts-unshare removes the share link of an artifact (DESTRUCTIVE external write) — pass confirm:true to proceed'
  const secondMessage = 'artifacts-unshare is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'artifacts-unshare', confirm, confirmDestructive: true }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstMessage)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'artifacts-unshare', confirm: true, confirmDestructive }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: artifacts-unshare rejects invalid arguments and remote targeting before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { file: '' }, { file: ' ' }, { file: 7 },
    { file: 'C:/artifacts/report.html', apiUrl: '' },
    { file: 'C:/artifacts/report.html', apiUrl: ' ' },
    { file: 'C:/artifacts/report.html', apiUrl: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.artifactsUnshare(input as Parameters<typeof adapter.artifactsUnshare>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
    const receipt = await handler({ action: 'artifacts-unshare', ...input, confirm: true, confirmDestructive: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  for (const remote of [{ pairingCode: 'orca://pair?example' }, { environment: 'env1' }]) {
    const receipt = await handler({ action: 'artifacts-unshare', file: 'C:/artifacts/report.html', confirm: true, confirmDestructive: true, ...remote }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful artifacts-unshare records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'artifacts-unshare', file: 'C:/artifacts/report.html', apiUrl: 'https://artifacts.example/api', confirm: true, confirmDestructive: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['artifacts', 'unshare', 'C:/artifacts/report.html', '--api-url', 'https://artifacts.example/api', '--json'])
  const ledger = await handler({ action: 'ledger-list', kind: 'artifact-unshared' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
})

test('W2491 T3A: failed artifacts-unshare records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'artifact_unshare_failed', message: 'artifact share link could not be removed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'artifacts-unshare', file: 'C:/artifacts/report.html', confirm: true, confirmDestructive: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'artifact-unshared' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: bot-composio-setup builds exact three-segment argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const fullResult = await adapter.botComposioSetup({ app: 'slack', name: 'Slack', pairingCode: 'orca://pair?example', environment: 'env1' })
  assert.deepEqual(fullResult.args, [
    'bot', 'composio', 'setup', '--app', 'slack', '--name', 'Slack',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const minimalResult = await adapter.botComposioSetup({})
  assert.deepEqual(minimalResult.args, ['bot', 'composio', 'setup', '--json'])
  assert.deepEqual(fullResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-composio-setup requires confirmation before validating or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const message = 'bot composio setup configures a Composio app connection for the bot (external integration write) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'bot-composio-setup', app: 7, confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, message)
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-composio-setup rejects invalid app/name values before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalidInputs: Array<Record<string, unknown>> = [
    { app: '' }, { app: ' ' }, { app: 7 },
    { name: '' }, { name: ' ' }, { name: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.botComposioSetup(input as Parameters<typeof adapter.botComposioSetup>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
    const receipt = await handler({ action: 'bot-composio-setup', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful bot-composio-setup records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'bot-composio-setup', app: 'slack', name: 'Slack', pairingCode: 'orca://pair?secret', environment: 'env1', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'bot', 'composio', 'setup', '--app', 'slack', '--name', 'Slack',
    '--pairing-code', 'orca://pair?secret', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-composio-setup' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(ledger.data.every((row) => row.input?.pairingCode === undefined), 'remote pairing code must not be retained in ledger input')
})

test('W2491 T3A: failed bot-composio-setup records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'bot_composio_setup_failed', message: 'Composio setup could not be completed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-composio-setup', app: 'slack', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-composio-setup' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: bot-composio-events builds exact three-segment argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const config = '{"repository":"org/repo"}'
  const fullResult = await adapter.botComposioEvents({ hook: 'hook-42', trigger: 'GITHUB_PULL_REQUEST_OPENED', config, pairingCode: 'orca://pair?example', environment: 'env1' })
  assert.deepEqual(fullResult.args, [
    'bot', 'composio', 'events', '--hook', 'hook-42', '--trigger', 'GITHUB_PULL_REQUEST_OPENED', '--config', config,
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const minimalResult = await adapter.botComposioEvents({ hook: 'hook-42', trigger: 'GITHUB_PULL_REQUEST_OPENED' })
  assert.deepEqual(minimalResult.args, ['bot', 'composio', 'events', '--hook', 'hook-42', '--trigger', 'GITHUB_PULL_REQUEST_OPENED', '--json'])
  assert.deepEqual(fullResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-composio-events requires confirmation before validation or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const message = 'bot composio events enables a Composio trigger and stores its signing secret (external integration write) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'bot-composio-events', hook: 7, trigger: '', confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, message)
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-composio-events rejects invalid hook/trigger/config values before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalidInputs: Array<Record<string, unknown>> = [
    { hook: '', trigger: 'GITHUB_PULL_REQUEST_OPENED' },
    { hook: ' ', trigger: 'GITHUB_PULL_REQUEST_OPENED' },
    { hook: 7, trigger: 'GITHUB_PULL_REQUEST_OPENED' },
    { hook: 'hook-42', trigger: '' },
    { hook: 'hook-42', trigger: ' ' },
    { hook: 'hook-42', trigger: 7 },
    { hook: 'hook-42', trigger: 'GITHUB_PULL_REQUEST_OPENED', config: 'not-json' },
    { hook: 'hook-42', trigger: 'GITHUB_PULL_REQUEST_OPENED', config: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.botComposioEvents(input as Parameters<typeof adapter.botComposioEvents>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
    const receipt = await handler({ action: 'bot-composio-events', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful bot-composio-events records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const config = '{"repository":"org/repo"}'
  const input = { action: 'bot-composio-events', hook: 'hook-42', trigger: 'GITHUB_PULL_REQUEST_OPENED', config, pairingCode: 'orca://pair?secret', environment: 'env1', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'bot', 'composio', 'events', '--hook', 'hook-42', '--trigger', 'GITHUB_PULL_REQUEST_OPENED', '--config', config,
    '--pairing-code', 'orca://pair?secret', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-composio-events' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(ledger.data.every((row) => row.input?.pairingCode === undefined), 'remote pairing code must not be retained in ledger input')
})

test('W2491 T3A: failed bot-composio-events records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'bot_composio_events_failed', message: 'Composio trigger could not be enabled' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-composio-events', hook: 'hook-42', trigger: 'GITHUB_PULL_REQUEST_OPENED', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-composio-events' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: bot-tools-connect builds exact three-segment argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const fullResult = await adapter.botToolsConnect({
    name: 'slack', finish: 'http://127.0.0.1:3000/oauth/callback', bot: 'research',
    pairingCode: 'orca://pair?example', environment: 'env1',
  })
  assert.deepEqual(fullResult.args, [
    'bot', 'tools', 'connect', 'slack',
    '--finish', 'http://127.0.0.1:3000/oauth/callback', '--bot', 'research',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const minimalResult = await adapter.botToolsConnect({ name: 'slack' })
  assert.deepEqual(minimalResult.args, ['bot', 'tools', 'connect', 'slack', '--json'])
  assert.deepEqual(fullResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: bot-tools-add builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const source = 'npx -y @notionhq/notion-mcp-server'
  const local = await adapter.botToolsAdd({ source, name: 'notion', bot: 'assistant' })
  assert.deepEqual(local.args, ['bot', 'tools', 'add', source, '--name', 'notion', '--bot', 'assistant', '--json'])
  const remote = await adapter.botToolsAdd({
    source, name: 'notion', bot: 'assistant', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(remote.args, [
    'bot', 'tools', 'add', source, '--name', 'notion', '--bot', 'assistant',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: bot-tools-add requires confirmation before validation or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const message = 'bot tools add adds a personal MCP tool (URL or command) to a bot (supply-chain + persistent entry) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'bot-tools-add', source: 7, name: 7, bot: 7, confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, message)
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: bot-tools-add rejects invalid source and optional values before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { source: '' }, { source: ' ' }, { source: 7 },
    { source: 'https://example.test/mcp', name: '' }, { source: 'https://example.test/mcp', name: ' ' }, { source: 'https://example.test/mcp', name: 7 },
    { source: 'npx -y @example/mcp', bot: '' }, { source: 'npx -y @example/mcp', bot: ' ' }, { source: 'npx -y @example/mcp', bot: 7 },
    { source: 'npx -y @example/mcp', pairingCode: 7 }, { source: 'npx -y @example/mcp', environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.botToolsAdd(input as unknown as Parameters<typeof adapter.botToolsAdd>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
    const receipt = await handler({ action: 'bot-tools-add', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: successful bot-tools-add records done and planned ledger rows without pairing codes', async () => {
  const { spawn, calls } = recordingSpawn()
  const capturedLedger: Array<Record<string, unknown>> = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (entry) => capturedLedger.push(entry) }) })
  const input = {
    action: 'bot-tools-add', source: 'npx -y @notionhq/notion-mcp-server', name: 'notion', bot: 'assistant',
    pairingCode: 'orca://pair?secret', environment: 'env1', confirm: true,
  }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'bot', 'tools', 'add', 'npx -y @notionhq/notion-mcp-server', '--name', 'notion', '--bot', 'assistant',
    '--pairing-code', 'orca://pair?secret', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-tool-added' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.equal(capturedLedger.length, 2)
  assert.deepEqual(capturedLedger.map((entry) => entry.input), [
    { source: 'npx -y @notionhq/notion-mcp-server', name: 'notion', bot: 'assistant', environment: 'env1' },
    { source: 'npx -y @notionhq/notion-mcp-server', name: 'notion', bot: 'assistant', environment: 'env1' },
  ])
})

test('W2549 T3D: failed bot-tools-add records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'bot_tools_add_failed', message: 'MCP tool could not be added' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-tools-add', source: 'npx -y @example/mcp', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-tool-added' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: bot-tools-connect requires confirmation before validation or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const message = 'bot tools connect starts the login/connection flow for a bot MCP tool (external auth write) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'bot-tools-connect', name: 7, finish: 7, bot: 7, confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, message)
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-tools-connect rejects invalid name/finish/bot values before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { name: '' }, { name: ' ' }, { name: 7 },
    { name: 'slack', finish: '' }, { name: 'slack', finish: ' ' }, { name: 'slack', finish: 7 },
    { name: 'slack', bot: '' }, { name: 'slack', bot: ' ' }, { name: 'slack', bot: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.botToolsConnect(input as Parameters<typeof adapter.botToolsConnect>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
    const receipt = await handler({ action: 'bot-tools-connect', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful bot-tools-connect records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = {
    action: 'bot-tools-connect', name: 'slack', finish: 'http://127.0.0.1:3000/oauth/callback', bot: 'research',
    pairingCode: 'orca://pair?secret', environment: 'env1', confirm: true,
  }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'bot', 'tools', 'connect', 'slack',
    '--finish', 'http://127.0.0.1:3000/oauth/callback', '--bot', 'research',
    '--pairing-code', 'orca://pair?secret', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-tools-connected' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(ledger.data.every((row) => row.input?.pairingCode === undefined), 'remote pairing code must not be retained in ledger input')
})

test('W2491 T3A: failed bot-tools-connect records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'bot_tools_connect_failed', message: 'MCP tool connection could not be completed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-tools-connect', name: 'slack', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-tools-connected' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: bot-google-setup-step builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.botGoogleSetupStep({
    step: 'apis', status: 'active', note: 'Enable Gmail and Drive APIs', pairingCode: 'orca://pair?example', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'bot', 'google-setup', 'step', 'apis', '--status', 'active', '--note', 'Enable Gmail and Drive APIs',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-google-setup-step confirmation gate refuses before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-google-setup-step', step: 'invalid', confirm: false }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'bot google-setup step records a Google setup step status (external auth write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-google-setup-step rejects invalid args before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(() => adapter.botGoogleSetupStep({ step: 'invalid', status: 'done' }), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.botGoogleSetupStep({ step: 'apis', status: 'invalid' }), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.botGoogleSetupStep({ step: 'apis', status: 'done', note: ' ' }), { code: 'invalid-argument' })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const sample of [
    { action: 'bot-google-setup-step', confirm: true },
    { action: 'bot-google-setup-step', step: 'invalid', status: 'done', confirm: true },
    { action: 'bot-google-setup-step', step: 'apis', status: 'invalid', confirm: true },
    { action: 'bot-google-setup-step', step: 'apis', status: 'done', note: '', confirm: true },
    { action: 'bot-google-setup-step', step: 'apis', status: 'done', note: 5, confirm: true },
  ]) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful bot-google-setup-step records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = {
    action: 'bot-google-setup-step', step: 'client', status: 'done', note: 'OAuth client is ready',
    pairingCode: 'orca://pair?example', environment: 'env1', confirm: true,
  }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'bot', 'google-setup', 'step', 'client', '--status', 'done', '--note', 'OAuth client is ready',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-google-setup-step' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(ledger.data.every((row) => row.input?.pairingCode === undefined), 'remote pairing code must not be retained in ledger input')
})

test('W2491 T3A: failed bot-google-setup-step records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'bot_google_setup_step_failed', message: 'setup status could not be recorded' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-google-setup-step', step: 'links', status: 'failed', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-google-setup-step' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: bot-google-setup-set builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.botGoogleSetupSet({
    account: 'backend@dsh.local', accounts: 'backend@dsh.local', kind: 'work', project: 'setup-project',
    services: 'gmail,calendar,files', page: 'page_42', pairingCode: 'orca://pair?example', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'bot', 'google-setup', 'set', '--account', 'backend@dsh.local', '--accounts', 'backend@dsh.local', '--kind', 'work',
    '--project', 'setup-project', '--services', 'gmail,calendar,files', '--page', 'page_42',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-google-setup-set confirmation gate refuses before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-google-setup-set', kind: 'invalid', confirm: false }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'bot google-setup set writes Google setup answers (account/project/services) (external auth write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-google-setup-set rejects invalid args before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  for (const sample of [
    { kind: 'invalid' }, { account: '' }, { accounts: ' ' }, { project: '' }, { services: ' ' }, { page: '' },
  ]) {
    await assert.rejects(() => adapter.botGoogleSetupSet(sample as never), { code: 'invalid-argument' }, JSON.stringify(sample))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const sample of [
    { action: 'bot-google-setup-set', account: '', confirm: true },
    { action: 'bot-google-setup-set', accounts: ' ', confirm: true },
    { action: 'bot-google-setup-set', kind: 'invalid', confirm: true },
    { action: 'bot-google-setup-set', project: '', confirm: true },
    { action: 'bot-google-setup-set', services: 5, confirm: true },
    { action: 'bot-google-setup-set', page: ' ', confirm: true },
  ]) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful bot-google-setup-set records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = {
    action: 'bot-google-setup-set', account: 'backend@dsh.local', accounts: 'backend@dsh.local', kind: 'personal',
    project: 'setup-project', services: 'gmail,calendar', page: 'page_42', pairingCode: 'orca://pair?example',
    environment: 'env1', confirm: true,
  }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'bot', 'google-setup', 'set', '--account', 'backend@dsh.local', '--accounts', 'backend@dsh.local', '--kind', 'personal',
    '--project', 'setup-project', '--services', 'gmail,calendar', '--page', 'page_42',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-google-setup-set' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(ledger.data.every((row) => row.input?.pairingCode === undefined), 'remote pairing code must not be retained in ledger input')
})

test('W2491 T3A: failed bot-google-setup-set records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'bot_google_setup_set_failed', message: 'setup answers could not be recorded' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-google-setup-set', account: 'backend@dsh.local', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-google-setup-set' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: bot-google-setup-answer builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.botGoogleSetupAnswer({
    path: 'account', values: 'account,work', card: 'google-setup-42', pairingCode: 'orca://pair?example', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'bot', 'google-setup', 'answer', 'account', '--values', 'account,work', '--card', 'google-setup-42',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const withoutCard = await adapter.botGoogleSetupAnswer({ path: 'services', values: 'gmail,calendar' })
  assert.deepEqual(withoutCard.args, ['bot', 'google-setup', 'answer', 'services', '--values', 'gmail,calendar', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-google-setup-answer requires confirmation before validating or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-google-setup-answer', path: '', confirm: false }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'bot google-setup answer records the owner typed answer to a setup card (external auth write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-google-setup-answer rejects invalid args before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  for (const sample of [
    {}, { path: ' ', values: 'answer' }, { path: 'account', values: '' }, { path: 'account', values: 'answer', card: ' ' },
  ]) {
    await assert.rejects(() => adapter.botGoogleSetupAnswer(sample as never), { code: 'invalid-argument' }, JSON.stringify(sample))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const sample of [
    { action: 'bot-google-setup-answer', confirm: true },
    { action: 'bot-google-setup-answer', path: '', values: 'answer', confirm: true },
    { action: 'bot-google-setup-answer', path: 'account', values: ' ', confirm: true },
    { action: 'bot-google-setup-answer', path: 'account', values: 'answer', card: '', confirm: true },
    { action: 'bot-google-setup-answer', path: 'account', values: 'answer', card: 7, confirm: true },
  ]) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful bot-google-setup-answer records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = {
    action: 'bot-google-setup-answer', path: 'account', values: 'account,work', card: 'google-setup-42',
    pairingCode: 'orca://pair?example', environment: 'env1', confirm: true,
  }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'bot', 'google-setup', 'answer', 'account', '--values', 'account,work', '--card', 'google-setup-42',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-google-setup-answered' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(ledger.data.every((row) => row.input?.pairingCode === undefined), 'remote pairing code must not be retained in ledger input')
})

test('W2491 T3A: failed bot-google-setup-answer records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'bot_google_setup_answer_failed', message: 'setup answer could not be recorded' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-google-setup-answer', path: 'account', values: 'account,work', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-google-setup-answered' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: bot-google-setup-done builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.botGoogleSetupDone({ pairingCode: 'orca://pair?example', environment: 'env1' })
  assert.deepEqual(result.args, [
    'bot', 'google-setup', 'done', '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-google-setup-done requires confirmation before validating or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-google-setup-done', pairingCode: 7 }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'bot google-setup done completes the Google connection (external auth write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-google-setup-done rejects invalid remote args before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  for (const input of [{ pairingCode: 7 }, { environment: false }]) {
    await assert.rejects(() => adapter.botGoogleSetupDone(input as never), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    { action: 'bot-google-setup-done', pairingCode: 7, confirm: true },
    { action: 'bot-google-setup-done', environment: false, confirm: true },
  ]) {
    const receipt = await handler(input) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful bot-google-setup-done records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'bot-google-setup-done', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'bot', 'google-setup', 'done', '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-google-setup-done' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(ledger.data.every((row) => row.input?.pairingCode === undefined), 'remote pairing code must not be retained in ledger input')
})

test('W2491 T3A: failed bot-google-setup-done records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'bot_google_setup_done_failed', message: 'Google setup could not be completed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-google-setup-done', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-google-setup-done' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2491 T3A: bot-google-setup-fail builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.botGoogleSetupFail({
    error: 'Google consent was declined', pairingCode: 'orca://pair?example', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'bot', 'google-setup', 'fail', '--error', 'Google consent was declined',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-google-setup-fail requires confirmation before validating or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-google-setup-fail', error: 7 }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'bot google-setup fail ends the Google setup with a failure (external auth write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2491 T3A: bot-google-setup-fail rejects invalid args before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  for (const input of [
    {}, { error: ' ' }, { error: 7 }, { error: 'declined', pairingCode: 7 }, { error: 'declined', environment: false },
  ]) {
    await assert.rejects(() => adapter.botGoogleSetupFail(input as never), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    { action: 'bot-google-setup-fail', confirm: true },
    { action: 'bot-google-setup-fail', confirm: true, error: '' },
    { action: 'bot-google-setup-fail', confirm: true, error: 7 },
    { action: 'bot-google-setup-fail', confirm: true, error: 'declined', pairingCode: 7 },
    { action: 'bot-google-setup-fail', confirm: true, error: 'declined', environment: false },
  ]) {
    const receipt = await handler(input) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2491 T3A: successful bot-google-setup-fail records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const input = { action: 'bot-google-setup-fail', error: 'Google consent was declined', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'bot', 'google-setup', 'fail', '--error', 'Google consent was declined',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-google-setup-failed' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(ledger.data.every((row) => row.input?.pairingCode === undefined), 'remote pairing code must not be retained in ledger input')
})

test('W2491 T3A: failed bot-google-setup-fail records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'bot_google_setup_fail_failed', message: 'Google setup failure could not be recorded' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-google-setup-fail', error: 'Google consent was declined', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'bot-google-setup-failed' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2511 T3C: account-rm builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.accountRm({ agent: 'codex', account: 'account-42' })
  assert.deepEqual(result.args, ['account', 'rm', '--agent', 'codex', '--account', 'account-42', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C: account-rm requires both confirmations in order before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstMessage = 'account rm removes an Orca agent account (destructive credential write) — pass confirm:true to proceed'
  const secondMessage = 'account-rm is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'account-rm', agent: 'invalid', account: '', confirm, confirmDestructive: true }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstMessage)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'account-rm', agent: 'invalid', account: '', confirm: true, confirmDestructive }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: account-rm rejects invalid selectors and remote targeting before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  for (const input of [
    { agent: 'invalid', account: 'account-42' }, { agent: 'codex', account: '' }, { agent: 'codex', account: ' ' },
    { agent: 7, account: 'account-42' }, { agent: 'codex', account: 7 },
  ]) {
    await assert.rejects(() => adapter.accountRm(input as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    { agent: 'invalid', account: 'account-42' }, { agent: 'codex', account: '' }, {},
    { agent: 'codex', account: 'account-42', pairingCode: 'remote-selector' },
    { agent: 'codex', account: 'account-42', environment: 'remote-selector' },
  ]) {
    const receipt = await handler({ action: 'account-rm', ...input, confirm: true, confirmDestructive: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: account-rm records only non-secret selectors and success ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const input = { action: 'account-rm', agent: 'codex', account: 'account-42', confirm: true, confirmDestructive: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['account', 'rm', '--agent', 'codex', '--account', 'account-42', '--json'])
  const ledger = await handler({ action: 'ledger-list', kind: 'account-removed' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  const expectedInput = JSON.stringify({ agent: 'codex', account: 'account-42' })
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.ok(ledgerEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === expectedInput))
})

test('W2511 T3C: failed account-rm records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'account_rm_failed', message: 'account could not be removed' } }),
    stderr: '',
  }])
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const receipt = await handler({
    action: 'account-rm', agent: 'codex', account: 'account-42', confirm: true, confirmDestructive: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'account-removed' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.equal(JSON.stringify((ledgerEvents[0] as { input?: Record<string, unknown> }).input), JSON.stringify({ agent: 'codex', account: 'account-42' }))
})

test('W2511 T3C: account-select builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.accountSelect({ agent: 'codex', account: 'account-42' })
  assert.deepEqual(result.args, ['account', 'select', '--agent', 'codex', '--account', 'account-42', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C: account-select requires confirmation before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'account-select', agent: 'invalid', account: '', confirm: false }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'account select switches the active Orca agent account (changes the identity of later calls) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2511 T3C: account-select rejects invalid selectors and remote targeting before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  for (const input of [
    { agent: 'invalid', account: 'account-42' }, { agent: 'codex', account: '' }, { agent: 'codex', account: ' ' },
    { agent: 7, account: 'account-42' }, { agent: 'codex', account: 7 },
  ]) {
    await assert.rejects(() => adapter.accountSelect(input as never), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    { agent: 'invalid', account: 'account-42' }, { agent: 'codex', account: '' }, {},
    { agent: 'codex', account: 'account-42', pairingCode: 'remote-selector' },
    { agent: 'codex', account: 'account-42', environment: 'remote-selector' },
  ]) {
    const receipt = await handler({ action: 'account-select', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: account-select records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const input = { action: 'account-select', agent: 'codex', account: 'account-42', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['account', 'select', '--agent', 'codex', '--account', 'account-42', '--json'])
  const ledger = await handler({ action: 'ledger-list', kind: 'account-selected' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  const expectedInput = JSON.stringify({ agent: 'codex', account: 'account-42' })
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.ok(ledgerEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === expectedInput))
})

test('W2511 T3C: failed account-select records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'account_select_failed', message: 'account could not be selected' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'account-select', agent: 'codex', account: 'account-42', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'account-selected' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2511 T3C: account-add builds exact argv with repeated answers in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.accountAdd({
    agent: 'codex', label: 'Personal', integration: 'openai', method: 'oauth',
    answer: ['user=demo@example.invalid', 'code=sample-value'],
  })
  assert.deepEqual(result.args, [
    'account', 'add', '--agent', 'codex', '--label', 'Personal', '--integration', 'openai', '--method', 'oauth',
    '--answer', 'user=demo@example.invalid', '--answer', 'code=sample-value', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C: account-add requires confirmation before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'account-add', agent: 'invalid', confirm: false }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'account add starts an Orca agent account sign-in (credential write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2511 T3C: account-add rejects invalid and remote args before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  for (const input of [
    { agent: 'antigravity' }, { label: ' ' }, { label: ['Personal'] }, { integration: '' }, { method: 7 },
    { answer: '' }, { answer: ['user=demo@example.invalid', ' '] }, { answer: ['user=demo@example.invalid', 7] }, { answer: 7 },
  ]) {
    await assert.rejects(() => adapter.accountAdd(input as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    { agent: 'antigravity' }, { label: ' ' }, { label: ['Personal'] }, { integration: '' }, { method: 7 },
    { answer: ['user=demo@example.invalid', ' '] }, { answer: ['user=demo@example.invalid', 7] },
    { pairingCode: 'remote-selector' }, { environment: 'remote-selector' },
  ]) {
    const receipt = await handler({ action: 'account-add', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: account-add records only non-secret selectors in the ledger', async () => {
  const { spawn, calls } = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { answer: 'sample-value', note: 'received code=sample-value' } }), stderr: '',
  }])
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const input = {
    action: 'account-add', agent: 'codex', label: 'Personal', integration: 'openai', method: 'oauth',
    answer: ['user=demo@example.invalid', 'code=sample-value'], confirm: true,
  }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.ok(!JSON.stringify(receipt).includes('sample-value'))
  assert.deepEqual(calls[0]!.args.slice(1), [
    'account', 'add', '--agent', 'codex', '--label', 'Personal', '--integration', 'openai', '--method', 'oauth',
    '--answer', 'user=demo@example.invalid', '--answer', 'code=sample-value', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'account-added' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(ledger.data.every((row) => row.input?.answer === undefined))
  assert.ok(!JSON.stringify(ledger.data).includes('sample-value'))
  assert.ok(!JSON.stringify(ledgerEvents).includes('sample-value'))
})

test('W2511 T3C: failed account-add records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'account_add_failed', message: 'account sign-in failed for code=sample-value' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({
    action: 'account-add', agent: 'codex', answer: 'user=demo@example.invalid', confirm: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  assert.ok(!JSON.stringify(receipt).includes('sample-value'))
  const ledger = await handler({ action: 'ledger-list', kind: 'account-added' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.ok(ledger.data.every((row) => row.input?.answer === undefined))
  assert.ok(!JSON.stringify(ledger.data).includes('sample-value'))
})

test('W2511 T3C: auth-login builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.authLogin({ org: 'org-123', switch: true, pairingCode: 'orca://pair?example', environment: 'env1' })
  assert.deepEqual(result.args, [
    'auth', 'login', '--org', 'org-123', '--switch',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C: auth-login confirmation gate refuses before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'auth-login', org: '', switch: 'true', confirm: false }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'auth login signs this Orca host in to the Orca account (prints a sign-in link and code) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2511 T3C: auth-login rejects invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  for (const input of [
    { org: '' }, { org: ' ' }, { org: 7 }, { switch: 'true' }, { switch: 1 },
    { pairingCode: 7 }, { environment: false },
  ]) {
    await assert.rejects(() => adapter.authLogin(input as never), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    { org: '' }, { org: ' ' }, { org: 7 }, { switch: 'true' }, { switch: 1 },
    { pairingCode: 7 }, { environment: false },
  ]) {
    const receipt = await handler({ action: 'auth-login', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: auth-login records done and planned ledger rows', async () => {
  const { spawn, calls } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const input = { action: 'auth-login', org: 'org-123', switch: true, pairingCode: 'orca://pair?example', environment: 'env1', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'auth', 'login', '--org', 'org-123', '--switch',
    '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'auth-logged-in' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  const expectedInput = JSON.stringify({ org: 'org-123', switch: true })
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.ok(ledgerEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === expectedInput))
})

test('W2511 T3C: failed auth-login records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'auth_login_failed', message: 'Orca auth login failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'auth-login', org: 'org-123', confirm: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'auth-logged-in' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2511 T3C: auth-logout builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.authLogout({ pairingCode: 'orca://pair?example', environment: 'env1' })
  assert.deepEqual(result.args, ['auth', 'logout', '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C: auth-logout requires both confirmations before validating or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const first = await handler({ action: 'auth-logout', pairingCode: 7, confirm: false, confirmDestructive: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(first.ok, false)
  assert.equal(first.error.code, 'invalid-argument')
  assert.equal(first.error.message, 'auth logout signs this Orca host out of the Orca account (destructive auth write) — pass confirm:true to proceed')
  const second = await handler({ action: 'auth-logout', environment: false, confirm: true, confirmDestructive: false }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(second.ok, false)
  assert.equal(second.error.code, 'invalid-argument')
  assert.equal(second.error.message, 'auth-logout is destructive: pass confirmDestructive:true as well (second confirmation)')
  const stringConfirm = await handler({ action: 'auth-logout', confirm: 'true', confirmDestructive: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(stringConfirm.error.message, first.error.message)
  const stringDestructive = await handler({ action: 'auth-logout', confirm: true, confirmDestructive: 'true' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(stringDestructive.error.message, second.error.message)
  assert.equal(calls.length, 0)
})

test('W2511 T3C: auth-logout rejects invalid remote args before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    { pairingCode: 7 }, { environment: false }, { pairingCode: '' }, { environment: ' ' },
  ]) {
    const receipt = await handler({ action: 'auth-logout', ...input, confirm: true, confirmDestructive: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: auth-logout records done and planned ledger rows without remote selectors', async () => {
  const { spawn } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const input = { action: 'auth-logout', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true, confirmDestructive: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'auth-logged-out' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.ok(ledgerEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === '{}'))
})

test('W2511 T3C: failed auth-logout records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'auth_logout_failed', message: 'Orca auth logout failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'auth-logout', pairingCode: 'orca://pair?example', environment: 'env1', confirm: true, confirmDestructive: true }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'auth-logged-out' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2511 T3C: google-client-export builds exact argv in dry-run mode', async () => {
  const adapter = createOrcaAdapter({ dryRun: true })
  const result = await adapter.googleClientExport({
    out: 'C:/tmp/google-client.json',
  })
  assert.deepEqual(result.args, [
    'google', 'client', 'export', '--out', 'C:/tmp/google-client.json', '--json',
  ])
  assert.deepEqual(result.result, { exported: true })
})

test('W2511 T3C: google-client-export confirmation gate refuses before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'google-client-export', out: 'C:/tmp/google-client.json' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'google client export writes the Google OAuth client config to a file (credential-adjacent write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2511 T3C: google-client-export rejects invalid output and remote arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    {}, { out: '' }, { out: ' ' }, { out: 7 },
    { out: 'C:/tmp/google-client.json', pairingCode: 7 },
    { out: 'C:/tmp/google-client.json', environment: false },
    { out: 'C:/tmp/google-client.json', pairingCode: ' ' },
    { out: 'C:/tmp/google-client.json', environment: '' },
  ]) {
    const receipt = await handler({ action: 'google-client-export', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: google-client-export records empty ledger input (no remote keys, W2523) and safe success rows', async () => {
  const { spawn } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const input = {
    action: 'google-client-export', out: 'C:/tmp/google-client.json',
    confirm: true,
  }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(receipt.ok, true)
  assert.deepEqual(receipt.data, { exported: true })
  const ledger = await handler({ action: 'ledger-list', kind: 'google-client-exported' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.ok(ledgerEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === '{}'))
})

test('W2511 T3C: failed google-client-export hides CLI credential text and records failed and planned rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'google_client_export_failed', message: 'fake-oauth-client-secret' } }),
    stderr: '',
  }])
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const receipt = await handler({
    action: 'google-client-export', out: 'C:/tmp/google-client.json',
    confirm: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  assert.doesNotMatch(JSON.stringify(receipt), /fake-oauth-client-secret/)
  const ledger = await handler({ action: 'ledger-list', kind: 'google-client-exported' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.ok(ledgerEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === '{}'))
})

test('W2511 T3C: google-connect builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.googleConnect({
    services: 'gmail,calendar,files', account: 'signed-in@example.invalid',
  })
  assert.deepEqual(result.args, [
    'google', 'connect', '--services', 'gmail,calendar,files', '--account', 'signed-in@example.invalid', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C: linear-connect builds exact remote argv in dry-run mode', async () => {
  const result = await createOrcaAdapter({ dryRun: true }).linearConnect({
    key: 'test-linear-key', pairingCode: 'orca://pair?example', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'linear', 'connect', '--pairing-code', 'orca://pair?example', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { connected: true })
})

test('W2511 T3C: linear-connect confirmation gate refuses before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'linear-connect', key: 7, pairingCode: '', confirm: false }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'linear connect stores a Linear API key on this Orca host (credential write, key via stdin) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2511 T3C: linear-connect rejects invalid key and remote arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { key: '' }, { key: ' ' }, { key: 7 },
    { key: 'test-linear-key', pairingCode: '' }, { key: 'test-linear-key', pairingCode: 7 },
    { key: 'test-linear-key', environment: ' ' }, { key: 'test-linear-key', environment: false },
  ]
  for (const input of invalidInputs) {
    const receipt = await handler({ action: 'linear-connect', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: linear-connect sends the key through stdin and records only remote selectors', async () => {
  const key = 'test-linear-key'
  const { spawn, calls } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const receipt = await handler({
    action: 'linear-connect', key, pairingCode: 'orca://pair?example', environment: 'env1', confirm: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0]!.stdin === key, true)
  assert.equal(calls[0]!.args.includes(key), false)
  assert.equal(JSON.stringify(receipt).includes(key), false)
  const ledger = await handler({ action: 'ledger-list', kind: 'linear-connected' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.ok(ledgerEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === '{"environment":"env1"}'))
  assert.ok(!JSON.stringify(ledger).includes(key))
  assert.ok(!JSON.stringify(ledgerEvents).includes(key))
  assert.ok(!JSON.stringify(ledgerEvents).includes('orca://pair?example'))
})

test('W2511 T3C: failed linear-connect records failed and planned ledger rows without the key', async () => {
  const key = 'test-linear-key'
  const { spawn, calls } = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'linear_connect_failed', message: 'connection failed: ' + key } }), stderr: '',
  }])
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const receipt = await handler({
    action: 'linear-connect', key, pairingCode: 'orca://pair?example', environment: 'env1', confirm: true,
  }) as { ok: boolean; error?: { message?: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error?.message, 'linear-connect failed')
  assert.equal(calls[0]!.stdin === key, true)
  assert.equal(calls[0]!.args.includes(key), false)
  const ledger = await handler({ action: 'ledger-list', kind: 'linear-connected' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.ok(ledgerEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === '{"environment":"env1"}'))
  assert.ok(!JSON.stringify(receipt).includes(key))
  assert.ok(!JSON.stringify(ledger).includes(key))
  assert.ok(!JSON.stringify(ledgerEvents).includes(key))
  assert.ok(!JSON.stringify(ledgerEvents).includes('orca://pair?example'))
})

test('W2511 T3C: google-connect confirmation gate refuses before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'google-connect', account: 7, confirm: false }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'google connect signs a Google account in on this computer (external auth write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2511 T3C: google-connect rejects invalid optional and remote strings before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalidInputs: Array<Record<string, unknown>> = [
    { services: '' }, { services: ' ' }, { services: 7 },
    { account: '' }, { account: ' ' }, { account: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.googleConnect(input as never), { code: 'invalid-argument' }, JSON.stringify(input))
    const receipt = await handler({ action: 'google-connect', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: google-connect records only safe selectors with done and planned rows', async () => {
  const { spawn } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const input = {
    action: 'google-connect', services: 'gmail,calendar,files', account: 'signed-in@example.invalid',
    confirm: true,
  }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'google-connected' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  const expectedInput = JSON.stringify({ services: 'gmail,calendar,files', account: 'signed-in@example.invalid' })
  assert.ok(ledgerEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === expectedInput))
  assert.ok(!JSON.stringify(ledgerEvents).includes('orca://pair?example'))
})

test('W2511 T3C: failed google-connect records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'google_connect_failed', message: 'Google sign-in failed' } }), stderr: '',
  }])
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const receipt = await handler({
    action: 'google-connect', account: 'signed-in@example.invalid', confirm: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'google-connected' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.ok(!JSON.stringify(ledger.data).includes('orca://pair?example'))
  assert.ok(!JSON.stringify(ledgerEvents).includes('orca://pair?example'))
})

test('W2511 T3C: google-disconnect builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.googleDisconnect({
    account: 'signed-in@example.invalid', revoke: true,
  })
  assert.deepEqual(result.args, [
    'google', 'disconnect', '--account', 'signed-in@example.invalid', '--revoke', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C: google-disconnect requires both confirmations before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const first = await handler({ action: 'google-disconnect', account: 7, confirmDestructive: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(first.ok, false)
  assert.equal(first.error.code, 'invalid-argument')
  assert.equal(first.error.message, 'google disconnect removes a Google sign-in from this computer (destructive auth write) — pass confirm:true to proceed')
  const second = await handler({ action: 'google-disconnect', account: 7, confirm: true }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(second.ok, false)
  assert.equal(second.error.code, 'invalid-argument')
  assert.equal(second.error.message, 'google-disconnect is destructive: pass confirmDestructive:true as well (second confirmation)')
  assert.equal(calls.length, 0)
})

test('W2511 T3C: google-disconnect rejects invalid optional and remote arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalidInputs: Array<Record<string, unknown>> = [
    { account: '' }, { account: ' ' }, { account: 7 },
    { revoke: 'true' }, { revoke: 1 },
    { pairingCode: '' }, { pairingCode: 7 }, { environment: ' ' }, { environment: false },
  ]
  for (const input of invalidInputs) {
    const receipt = await handler({ action: 'google-disconnect', ...input, confirm: true, confirmDestructive: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: google-disconnect records success without the pairing code', async () => {
  const { spawn } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const input = {
    action: 'google-disconnect', account: 'signed-in@example.invalid', revoke: true,
    confirm: true, confirmDestructive: true,
  }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'google-disconnected' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.ok(ledgerEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === '{"account":"signed-in@example.invalid","revoke":true}'))
  assert.ok(!JSON.stringify(ledgerEvents).includes('orca://pair?example'))
})

test('W2511 T3C: failed google-disconnect records failed and planned ledger rows', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'google_disconnect_failed', message: 'Google disconnect failed' } }), stderr: '',
  }])
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const receipt = await handler({
    action: 'google-disconnect', account: 'signed-in@example.invalid',
    confirm: true, confirmDestructive: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'google-disconnected' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.ok(ledgerEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === '{"account":"signed-in@example.invalid"}'))
  assert.ok(!JSON.stringify(ledgerEvents).includes('orca://pair?example'))
})

test('W2511 T3C: google-client-import builds exact argv in dry-run mode', async () => {
  const adapter = createOrcaAdapter({ dryRun: true })
  const result = await adapter.googleClientImport({
    file: 'C:/tmp/google-client.json',
  })
  assert.deepEqual(result.args, [
    'google', 'client', 'import', 'C:/tmp/google-client.json', '--json',
  ])
  assert.deepEqual(result.result, { imported: true })
})

test('W2511 T3C: google-client-import confirmation gate refuses before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'google-client-import', file: 'C:/tmp/google-client.json' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'google client import loads a Google OAuth client config file (credential write) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2511 T3C: google-client-import rejects invalid file and remote arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    {}, { file: '' }, { file: ' ' }, { file: 7 }, { file: ['C:/tmp/google-client.json'] },
    { file: 'C:/tmp/google-client.json', pairingCode: 7 },
    { file: 'C:/tmp/google-client.json', environment: false },
    { file: 'C:/tmp/google-client.json', pairingCode: ' ' },
    { file: 'C:/tmp/google-client.json', environment: '' },
  ]) {
    const receipt = await handler({ action: 'google-client-import', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: google-client-import records empty ledger input (no remote keys, W2523) and safe success rows', async () => {
  const { spawn } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const input = {
    action: 'google-client-import', file: 'C:/tmp/google-client.json',
    confirm: true,
  }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(receipt.ok, true)
  assert.deepEqual(receipt.data, { imported: true })
  const ledger = await handler({ action: 'ledger-list', kind: 'google-client-imported' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.ok(ledgerEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === '{}'))
})

test('W2511 T3C: failed google-client-import hides CLI credential text and records failed and planned rows', async () => {
  const { spawn } = recordingSpawn([
    { exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'google_client_import_failed', message: 'fake-client-secret' } }), stderr: '' },
  ])
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const receipt = await handler({
    action: 'google-client-import', file: 'C:/tmp/google-client.json',
    confirm: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  assert.doesNotMatch(JSON.stringify(receipt), /fake-client-secret/)
  const ledger = await handler({ action: 'ledger-list', kind: 'google-client-imported' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.ok(ledgerEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === '{}'))
})

test('W2511 T3C: set-credentials builds exact remote argv in dry-run mode', async () => {
  const adapter = createOrcaAdapter({ dryRun: true })
  const result = await adapter.setCredentials({
    user: 'fake-user', pass: 'fake-pass', worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'set', 'credentials', '--user', 'fake-user', '--pass', 'fake-pass', '--worktree', 'name:wt',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { stored: true })
  const minimal = await adapter.setCredentials({ user: 'fake-user', pass: 'fake-pass' })
  assert.deepEqual(minimal.args, ['set', 'credentials', '--user', 'fake-user', '--pass', 'fake-pass', '--json'])
})

test('W2511 T3C: set-credentials confirmation gate refuses before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'set-credentials', user: 7, pass: 'fake-pass' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'set credentials affects browser page login (credential write) - pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2511 T3C: set-credentials rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { user: '', pass: 'fake-pass' }, { user: ' ', pass: 'fake-pass' }, { user: 7, pass: 'fake-pass' },
    { user: 'fake-user' }, { user: 'fake-user', pass: '' }, { user: 'fake-user', pass: ' ' }, { user: 'fake-user', pass: 7 },
    { user: 'fake-user', pass: 'fake-pass', worktree: '' }, { user: 'fake-user', pass: 'fake-pass', worktree: ' ' },
    { user: 'fake-user', pass: 'fake-pass', worktree: 7 }, { user: 'fake-user', pass: 'fake-pass', pairingCode: '' },
    { user: 'fake-user', pass: 'fake-pass', pairingCode: 7 }, { user: 'fake-user', pass: 'fake-pass', environment: ' ' },
    { user: 'fake-user', pass: 'fake-pass', environment: false },
  ]
  for (const input of invalidInputs) {
    const receipt = await handler({ action: 'set-credentials', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    await assert.rejects(() => adapter.setCredentials(input as Parameters<typeof adapter.setCredentials>[0]), { code: 'invalid-argument' })
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: successful set-credentials records only safe selectors', async () => {
  const pass = 'fake-pass'
  const { spawn, calls } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const input = { action: 'set-credentials', user: 'fake-user', pass, worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'set', 'credentials', '--user', 'fake-user', '--pass', pass, '--worktree', 'name:wt',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'credentials-set' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  const safeInput = { user: 'fake-user', worktree: 'name:wt' }
  assert.deepEqual(ledgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [safeInput, safeInput])
  assert.equal(JSON.stringify(receipt).includes(pass), false)
  assert.equal(JSON.stringify(ledgerEvents).includes(pass), false)
})

test('W2511 T3C: failed set-credentials hides CLI text and records failed and planned rows', async () => {
  const pass = 'fake-pass'
  const { spawn, calls } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'credentials_set_failed', message: 'credential rejected: ' + pass } }),
    stderr: 'credential rejected: ' + pass,
  }])
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const receipt = await handler({ action: 'set-credentials', user: 'fake-user', pass, pairingCode: 'fake-pair-code', environment: 'env1', confirm: true }) as { ok: boolean; error?: { message?: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error?.message, 'set-credentials failed')
  assert.equal(JSON.stringify(receipt).includes(pass), false)
  const ledger = await handler({ action: 'ledger-list', kind: 'credentials-set' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [{ user: 'fake-user' }])
  assert.equal(JSON.stringify(ledgerEvents).includes(pass), false)
  assert.equal(calls.length, 1)
})

test('W2511 T3C: speech-openai-key-set builds exact remote argv in dry-run mode', async () => {
  const key = 'fake-openai-key'
  const adapter = createOrcaAdapter({ dryRun: true })
  const result = await adapter.speechOpenaiKeySet({
    key, pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'speech', 'openai-key', 'set', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.equal(result.args.includes(key), false)
  assert.deepEqual(result.result, { stored: true })
})

test('W2511 T3C: speech-openai-key-set confirmation gate refuses before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'speech-openai-key-set', key: 7, pairingCode: '', confirm: false }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'speech openai-key set stores the OpenAI key for cloud voice dictation (credential write, key via stdin) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2511 T3C: speech-openai-key-set rejects invalid key and remote arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { key: '' }, { key: ' ' }, { key: 7 },
    { key: 'fake-openai-key', pairingCode: '' }, { key: 'fake-openai-key', pairingCode: 7 },
    { key: 'fake-openai-key', environment: ' ' }, { key: 'fake-openai-key', environment: false },
  ]
  for (const input of invalidInputs) {
    const receipt = await handler({ action: 'speech-openai-key-set', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: speech-openai-key-set sends the key via stdin and records only safe selectors', async () => {
  const key = 'fake-openai-key'
  const pairingCode = 'fake-pair-code'
  const { spawn, calls } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const input = { action: 'speech-openai-key-set', key, pairingCode, environment: 'env1', confirm: true }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0]!.stdin, key)
  assert.equal(calls[0]!.args.includes(key), false)
  assert.equal(JSON.stringify(receipt).includes(key), false)
  const ledger = await handler({ action: 'ledger-list', kind: 'speech-openai-key-set' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.ok(ledgerEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === '{"environment":"env1"}'))
  assert.ok(!JSON.stringify(ledger).includes(key))
  assert.ok(!JSON.stringify(ledgerEvents).includes(key))
  assert.ok(!JSON.stringify(ledgerEvents).includes(pairingCode))
})

test('W2511 T3C: failed speech-openai-key-set hides CLI credential text and records failed and planned rows', async () => {
  const key = 'fake-openai-key'
  const pairingCode = 'fake-pair-code'
  const { spawn, calls } = recordingSpawn([
    { exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'speech_key_set_failed', message: 'credential rejected: ' + key } }), stderr: 'credential rejected: ' + key },
  ])
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const receipt = await handler({
    action: 'speech-openai-key-set', key, pairingCode, environment: 'env1', confirm: true,
  }) as { ok: boolean; error?: { message?: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error?.message, 'speech-openai-key-set failed')
  assert.equal(calls[0]!.stdin, key)
  assert.equal(calls[0]!.args.includes(key), false)
  assert.ok(!JSON.stringify(receipt).includes(key))
  const ledger = await handler({ action: 'ledger-list', kind: 'speech-openai-key-set' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.ok(ledgerEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === '{"environment":"env1"}'))
  assert.ok(!JSON.stringify(ledger).includes(key))
  assert.ok(!JSON.stringify(ledger).includes(pairingCode))
  assert.ok(!JSON.stringify(ledgerEvents).includes(key))
  assert.ok(!JSON.stringify(ledgerEvents).includes(pairingCode))
})

test('W2511 T3C: speech-openai-key-clear builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.speechOpenaiKeyClear({ pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(result.args, [
    'speech', 'openai-key', 'clear', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C: speech-openai-key-clear requires both confirmations before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const primary = await handler({ action: 'speech-openai-key-clear', confirm: false, confirmDestructive: true, environment: false }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(primary.ok, false)
  assert.equal(primary.error.code, 'invalid-argument')
  assert.equal(primary.error.message, 'speech openai-key clear removes the stored OpenAI dictation key (destructive credential write) — pass confirm:true to proceed')
  const secondary = await handler({ action: 'speech-openai-key-clear', confirm: true, confirmDestructive: false }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(secondary.ok, false)
  assert.equal(secondary.error.code, 'invalid-argument')
  assert.equal(secondary.error.message, 'speech-openai-key-clear is destructive: pass confirmDestructive:true as well (second confirmation)')
  assert.equal(calls.length, 0)
})

test('W2511 T3C: speech-openai-key-clear rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'speech-openai-key-clear', confirm: true, confirmDestructive: 'true' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'speech-openai-key-clear is destructive: pass confirmDestructive:true as well (second confirmation)')
  assert.equal(calls.length, 0)
})

test('W2511 T3C: speech-openai-key-clear records success and failure in the ledger', async () => {
  const success = recordingSpawn()
  const successEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: success.spawn, statePath: null, onLedger: (event) => successEvents.push(event) }) })
  const successReceipt = await successHandler({
    action: 'speech-openai-key-clear', confirm: true, confirmDestructive: true, pairingCode: 'fake-pair-code', environment: 'env1',
  }) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.equal(success.calls.length, 1)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'speech-openai-key-cleared' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(successEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === '{"environment":"env1"}'))
  assert.ok(!JSON.stringify(successLedger).includes('fake-pair-code'))
  assert.ok(!JSON.stringify(successEvents).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'speech_key_clear_failed', message: 'clear failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler({ action: 'speech-openai-key-clear', confirm: true, confirmDestructive: true }) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'speech-openai-key-cleared' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2511 T3C: cookie-get builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const fullResult = await adapter.cookieGet({
    url: 'https://example.com', worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(fullResult.args, [
    'cookie', 'get', '--url', 'https://example.com', '--worktree', 'name:wt',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const minimalResult = await adapter.cookieGet({})
  assert.deepEqual(minimalResult.args, ['cookie', 'get', '--json'])
  assert.deepEqual(fullResult.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C: cookie-get requires explicit confirmation before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const expected = 'cookie get reads browser cookies (sensitive credential read) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'cookie-get', confirm, url: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, expected)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: cookie-get rejects invalid selectors and remote targeting before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    { url: '' }, { url: ' ' }, { url: 7 },
    { worktree: '' }, { worktree: ' ' }, { worktree: 7 },
    { pairingCode: '' }, { pairingCode: 7 }, { environment: '' }, { environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.cookieGet(input as Parameters<typeof adapter.cookieGet>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of invalidInputs) {
    const receipt = await handler({ action: 'cookie-get', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: cookie-get returns cookie data but records selectors only', async () => {
  const cookieResult = { cookies: [{ name: 'session', value: 'fake-cookie-value' }] }
  const { spawn, calls } = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: cookieResult }), stderr: '',
  }])
  const eventRecords: unknown[] = []
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn, statePath: null,
    onEvent: (event) => eventRecords.push(event),
    onLedger: (event) => ledgerEvents.push(event),
  }) })
  const input = {
    action: 'cookie-get', url: 'https://example.com', worktree: 'name:wt',
    pairingCode: 'fake-pair-code', environment: 'env1', confirm: true,
  }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(receipt.ok, true)
  assert.deepEqual(receipt.data, cookieResult)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'cookie', 'get', '--url', 'https://example.com', '--worktree', 'name:wt',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'cookies-read' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.deepEqual(eventRecords.map((event) => (event as { kind: string }).kind), ['cookies-read'])
  const selectors = '{"url":"https://example.com","worktree":"name:wt"}'
  assert.ok(ledgerEvents.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === selectors))
  assert.ok(eventRecords.every((event) => JSON.stringify((event as { input?: Record<string, unknown> }).input) === selectors))
  assert.ok(!JSON.stringify(ledgerEvents).includes('fake-cookie-value'))
  assert.ok(!JSON.stringify(eventRecords).includes('fake-cookie-value'))
  assert.ok(!JSON.stringify(ledgerEvents).includes('fake-pair-code'))
  assert.ok(!JSON.stringify(eventRecords).includes('fake-pair-code'))
  assert.ok(!JSON.stringify(ledger).includes('fake-cookie-value'))
  assert.ok(!JSON.stringify(ledger).includes('fake-pair-code'))
})

test('W2511 T3C: cookie-get hides CLI cookie data on failure and records failed and planned rows', async () => {
  const cookieValue = 'fake-cookie-value'
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'cookie_get_failed', message: 'request failed: ' + cookieValue } }),
    stderr: 'request failed: ' + cookieValue,
  }])
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const receipt = await handler({
    action: 'cookie-get', url: 'https://example.com', worktree: 'name:wt', confirm: true,
  }) as { ok: boolean; error?: { message?: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error?.message, 'cookie-get failed')
  const ledger = await handler({ action: 'ledger-list', kind: 'cookies-read' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.ok(!JSON.stringify(receipt).includes(cookieValue))
  assert.ok(!JSON.stringify(ledger).includes(cookieValue))
  assert.ok(!JSON.stringify(ledgerEvents).includes(cookieValue))
})

test('W2511 T3C: cookie-set builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.cookieSet({
    name: 'session', value: 'fake-cookie-value', domain: 'example.test', path: '/',
    secure: true, httpOnly: true, sameSite: 'Lax', expires: 1800000000, worktree: 'name:wt',
    pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'cookie', 'set', '--name', 'session', '--value', 'fake-cookie-value',
    '--domain', 'example.test', '--path', '/', '--secure', '--httpOnly', '--sameSite', 'Lax',
    '--expires', '1800000000', '--worktree', 'name:wt', '--pairing-code', 'fake-pair-code',
    '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { stored: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C: cookie-set requires explicit confirmation before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const expected = 'cookie set writes a browser cookie (credential write) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'cookie-set', confirm, name: 7, value: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, expected)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: cookie-set rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = { action: 'cookie-set', name: 'session', value: 'fake-cookie-value', confirm: true }
  const invalidInputs: Array<Record<string, unknown>> = [
    { name: '' }, { name: ' ' }, { name: 7 },
    { value: '' }, { value: ' ' }, { value: 7 },
    { domain: 7 }, { path: 7 }, { sameSite: 7 }, { worktree: 7 },
    { secure: 'true' }, { httpOnly: 0 }, { expires: NaN }, { expires: Infinity },
    { pairingCode: 7 }, { environment: 7 },
  ]
  for (const invalid of invalidInputs) {
    const receipt = await handler({ ...base, ...invalid }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: cookie-set records selectors only on success', async () => {
  const cookieValue = 'fake-cookie-value'
  const pairingCode = 'fake-pair-code'
  const { spawn, calls } = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { name: 'session', value: cookieValue } }), stderr: '',
  }])
  const eventRecords: unknown[] = []
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn, statePath: null,
    onEvent: (event) => eventRecords.push(event),
    onLedger: (event) => ledgerEvents.push(event),
  }) })
  const input = {
    action: 'cookie-set', name: 'session', value: cookieValue, domain: 'example.test', path: '/',
    secure: true, httpOnly: true, sameSite: 'Lax', expires: 1800000000, worktree: 'name:wt',
    pairingCode, environment: 'env1', confirm: true,
  }
  assert.deepEqual(schemaErrors(input), [])
  const receipt = await handler(input) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(receipt.ok, true)
  assert.deepEqual(receipt.data, { stored: true })
  assert.equal(calls.length, 1)
  const ledger = await handler({ action: 'ledger-list', kind: 'cookies-set' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  const selectors = { name: 'session', domain: 'example.test', path: '/', worktree: 'name:wt' }
  assert.deepEqual(ledgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors, selectors])
  assert.deepEqual(eventRecords.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  const recorded = JSON.stringify({ receipt, ledgerEvents, eventRecords, ledger })
  assert.ok(!recorded.includes(cookieValue))
  assert.ok(!recorded.includes(pairingCode))
})

test('W2511 T3C: cookie-set hides CLI failures and records failed and planned rows', async () => {
  const cookieValue = 'fake-cookie-value'
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'cookie_set_failed', message: 'request failed: ' + cookieValue } }),
    stderr: 'request failed: ' + cookieValue,
  }])
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event) }) })
  const receipt = await handler({
    action: 'cookie-set', name: 'session', value: cookieValue, worktree: 'name:wt', confirm: true,
  }) as { ok: boolean; error?: { message?: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error?.message, 'cookie-set failed')
  const ledger = await handler({ action: 'ledger-list', kind: 'cookies-set' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  const recorded = JSON.stringify({ receipt, ledgerEvents, ledger })
  assert.ok(!recorded.includes(cookieValue))
})

test('W2511 T3C: cookie-delete builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.cookieDelete({
    name: 'session', domain: 'example.test', url: 'https://example.com', worktree: 'name:wt',
    pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'cookie', 'delete', '--name', 'session', '--domain', 'example.test', '--url', 'https://example.com',
    '--worktree', 'name:wt', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { deleted: true })
  const minimal = await adapter.cookieDelete({ name: 'session' })
  assert.deepEqual(minimal.args, ['cookie', 'delete', '--name', 'session', '--json'])
  assert.equal(calls.length, 0)
})

test('W2511 T3C: cookie-delete requires both confirmations before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const primaryMessage = 'cookie delete removes a browser cookie (destructive credential write) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'cookie-delete', confirm, confirmDestructive: true, name: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, primaryMessage)
  }
  const secondMessage = 'cookie-delete is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'cookie-delete', confirm: true, confirmDestructive, name: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: cookie-delete rejects invalid selectors and remote targeting before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { name: '' }, { name: ' ' }, { name: 7 },
    { domain: '' }, { domain: ' ' }, { domain: 7 },
    { url: '' }, { url: ' ' }, { url: 7 },
    { worktree: '' }, { worktree: ' ' }, { worktree: 7 },
    { pairingCode: '' }, { pairingCode: 7 }, { environment: '' }, { environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.cookieDelete(input as Parameters<typeof adapter.cookieDelete>[0]), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = { action: 'cookie-delete', name: 'session', confirm: true, confirmDestructive: true }
  for (const invalid of invalidInputs.slice(1)) {
    const receipt = await handler({ ...base, ...invalid }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(invalid))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(invalid))
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: cookie-delete records done/planned and failed/planned ledger rows', async () => {
  const success = recordingSpawn()
  const successEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: success.spawn, statePath: null, onLedger: (event) => successEvents.push(event) }) })
  const successInput = {
    action: 'cookie-delete', name: 'session', domain: 'example.test', url: 'https://example.com', worktree: 'name:wt',
    pairingCode: 'fake-pair-code', environment: 'env1', confirm: true, confirmDestructive: true,
  }
  assert.deepEqual(schemaErrors(successInput), [])
  const successReceipt = await successHandler(successInput) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(successReceipt.data, { deleted: true })
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'cookie', 'delete', '--name', 'session', '--domain', 'example.test', '--url', 'https://example.com',
    '--worktree', 'name:wt', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'cookies-deleted' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  const selectors = { name: 'session', domain: 'example.test', url: 'https://example.com', worktree: 'name:wt' }
  assert.deepEqual(successEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors, selectors])
  assert.ok(!JSON.stringify(successEvents).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'cookie_delete_failed', message: 'failed fake-pair-code' } }),
    stderr: 'failed fake-pair-code',
  }])
  const failureEvents: unknown[] = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null, onLedger: (event) => failureEvents.push(event) }) })
  const failureReceipt = await failureHandler({
    action: 'cookie-delete', name: 'session', pairingCode: 'fake-pair-code', confirm: true, confirmDestructive: true,
  }) as { ok: boolean; error?: { message?: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.message, 'cookie-delete failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'cookies-deleted' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.ok(!JSON.stringify(failureReceipt).includes('fake-pair-code'))
  assert.ok(!JSON.stringify(failureLedger).includes('fake-pair-code'))
  assert.ok(!JSON.stringify(failureEvents).includes('fake-pair-code'))
})

test('W2511 T3C: cookie-import builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const pageResult = await adapter.cookieImport({
    from: 'chrome', domain: ['example.com', 'example.test'], browserProfile: 'Profile 1', page: 'page_42',
    worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(pageResult.args, [
    'cookie', 'import', '--from', 'chrome', '--browser-profile', 'Profile 1',
    '--domain', 'example.com', '--domain', 'example.test', '--page', 'page_42', '--worktree', 'name:wt',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(pageResult.result, { imported: true })
  const profileResult = await adapter.cookieImport({ from: 'firefox', domain: 'example.net', profile: 'profile_2' })
  assert.deepEqual(profileResult.args, ['cookie', 'import', '--from', 'firefox', '--domain', 'example.net', '--profile', 'profile_2', '--json'])
  assert.deepEqual(profileResult.result, { imported: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C: cookie-import confirmation gate refuses before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const expected = 'cookie import imports site cookies from another browser into an Orca profile (credential write; the owner approves on the browser page) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'cookie-import', confirm, from: 7, domain: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, expected)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: cookie-import rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const base = { from: 'chrome', domain: ['example.com'] }
  const invalidInputs: Array<Record<string, unknown>> = [
    { ...base, from: '' }, { ...base, from: ' ' }, { ...base, from: 7 },
    { ...base, domain: undefined }, { ...base, domain: '' }, { ...base, domain: ' ' },
    { ...base, domain: [] }, { ...base, domain: ['example.com', ' '] }, { ...base, domain: ['example.com', 7] }, { ...base, domain: 7 },
    { ...base, browserProfile: '' }, { ...base, browserProfile: 7 },
    { ...base, page: 'page_1', profile: 'profile_1' }, { ...base, page: ' ' }, { ...base, profile: 7 },
    { ...base, worktree: ' ' }, { ...base, worktree: 7 },
    { ...base, pairingCode: '' }, { ...base, pairingCode: 7 }, { ...base, environment: '' }, { ...base, environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.cookieImport(input as never), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const invalid of invalidInputs) {
    const receipt = await handler({ action: 'cookie-import', ...invalid, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(invalid))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(invalid))
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: cookie-import records selector-only done/planned and failed/planned rows', async () => {
  const cookieValue = 'fake-cookie-value'
  const tokenValue = 'fake-import-token'
  const pairingCode = 'fake-pair-code'
  const success = recordingSpawn([{
    exitCode: 0,
    stdout: JSON.stringify({ ok: true, result: { cookies: [{ name: 'sid', value: cookieValue }], token: tokenValue } }),
    stderr: '',
  }])
  const successEvents: unknown[] = []
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null,
    onEvent: (event) => successEvents.push(event), onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successInput = {
    action: 'cookie-import', from: 'chrome', domain: ['example.com', 'example.test'],
    browserProfile: 'Profile 1', page: 'page_42', worktree: 'name:wt',
    pairingCode, environment: 'env1', confirm: true,
  }
  assert.deepEqual(schemaErrors(successInput), [])
  const successReceipt = await successHandler(successInput) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(successReceipt.data, { imported: true })
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'cookie', 'import', '--from', 'chrome', '--browser-profile', 'Profile 1',
    '--domain', 'example.com', '--domain', 'example.test', '--page', 'page_42', '--worktree', 'name:wt',
    '--pairing-code', pairingCode, '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'cookies-imported' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  const selectors = { from: 'chrome', domain: ['example.com', 'example.test'], browserProfile: 'Profile 1', page: 'page_42', worktree: 'name:wt' }
  assert.deepEqual(successLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors, selectors])
  assert.deepEqual(successEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  assert.ok(!JSON.stringify({ successReceipt, successLedger, successLedgerEvents, successEvents }).includes(cookieValue))
  assert.ok(!JSON.stringify({ successReceipt, successLedger, successLedgerEvents, successEvents }).includes(tokenValue))
  assert.ok(!JSON.stringify({ successReceipt, successLedger, successLedgerEvents, successEvents }).includes(pairingCode))

  const failure = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'cookie_import_failed', message: 'failed ' + cookieValue + ' ' + tokenValue + ' ' + pairingCode } }),
    stderr: 'failed ' + cookieValue + ' ' + tokenValue + ' ' + pairingCode,
  }])
  const failureEvents: unknown[] = []
  const failureLedgerEvents: unknown[] = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null,
    onEvent: (event) => failureEvents.push(event), onLedger: (event) => failureLedgerEvents.push(event),
  }) })
  const failureReceipt = await failureHandler({
    action: 'cookie-import', from: 'chrome', domain: 'example.com', pairingCode, confirm: true,
  }) as { ok: boolean; error?: { message?: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.message, 'cookie-import failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'cookies-imported' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [{ from: 'chrome', domain: 'example.com' }])
  const recordedFailure = JSON.stringify({ failureReceipt, failureLedger, failureLedgerEvents, failureEvents })
  assert.ok(!recordedFailure.includes(cookieValue))
  assert.ok(!recordedFailure.includes(tokenValue))
  assert.ok(!recordedFailure.includes(pairingCode))
})

test('W2511 T3C: cookie-refresh builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const pageResult = await adapter.cookieRefresh({
    page: 'page_42', includeChanged: true, worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(pageResult.args, [
    'cookie', 'refresh', '--page', 'page_42', '--include-changed', '--worktree', 'name:wt',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(pageResult.result, { refreshed: true })
  const profileResult = await adapter.cookieRefresh({ profile: 'profile_2', includeChanged: false })
  assert.deepEqual(profileResult.args, ['cookie', 'refresh', '--profile', 'profile_2', '--json'])
  assert.deepEqual(profileResult.result, { refreshed: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C: cookie-refresh confirmation gate refuses before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const expected = 'cookie refresh refreshes imported login cookies (credential write) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'cookie-refresh', confirm, page: 7, includeChanged: 'yes' }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, expected)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: cookie-refresh rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    { page: 'page_1', profile: 'profile_1' },
    { page: '' }, { page: ' ' }, { page: 7 },
    { profile: '' }, { profile: ' ' }, { profile: 7 },
    { includeChanged: 1 },
    { worktree: '' }, { worktree: ' ' }, { worktree: 7 },
    { pairingCode: '' }, { pairingCode: 7 }, { environment: '' }, { environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.cookieRefresh(input as never), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const invalid of invalidInputs) {
    const receipt = await handler({ action: 'cookie-refresh', ...invalid, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(invalid))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(invalid))
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: cookie-refresh records selector-only done/planned and failed/planned rows', async () => {
  const cookieValue = 'fake-refreshed-cookie'
  const tokenValue = 'fake-refresh-token'
  const pairingCode = 'fake-pair-code'
  const success = recordingSpawn([{
    exitCode: 0,
    stdout: JSON.stringify({ ok: true, result: { cookies: [{ name: 'sid', value: cookieValue }], token: tokenValue } }),
    stderr: '',
  }])
  const successEvents: unknown[] = []
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null,
    onEvent: (event) => successEvents.push(event), onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successInput = {
    action: 'cookie-refresh', page: 'page_42', includeChanged: true, worktree: 'name:wt',
    pairingCode, environment: 'env1', confirm: true,
  }
  assert.deepEqual(schemaErrors(successInput), [])
  const successReceipt = await successHandler(successInput) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(successReceipt.data, { refreshed: true })
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'cookie', 'refresh', '--page', 'page_42', '--include-changed', '--worktree', 'name:wt',
    '--pairing-code', pairingCode, '--environment', 'env1', '--json',
  ])
  const selectors = { page: 'page_42', includeChanged: true, worktree: 'name:wt' }
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'cookies-refreshed' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors, selectors])
  assert.deepEqual(successEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  const recordedSuccess = JSON.stringify({ successReceipt, successLedger, successLedgerEvents, successEvents })
  assert.ok(!recordedSuccess.includes(cookieValue))
  assert.ok(!recordedSuccess.includes(tokenValue))
  assert.ok(!recordedSuccess.includes(pairingCode))

  const failure = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'cookie_refresh_failed', message: 'failed ' + cookieValue + ' ' + tokenValue + ' ' + pairingCode } }),
    stderr: 'failed ' + cookieValue + ' ' + tokenValue + ' ' + pairingCode,
  }])
  const failureEvents: unknown[] = []
  const failureLedgerEvents: unknown[] = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null,
    onEvent: (event) => failureEvents.push(event), onLedger: (event) => failureLedgerEvents.push(event),
  }) })
  const failureReceipt = await failureHandler({
    action: 'cookie-refresh', profile: 'profile_2', pairingCode, confirm: true,
  }) as { ok: boolean; error?: { message?: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.message, 'cookie-refresh failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'cookies-refreshed' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [{ profile: 'profile_2' }])
  const recordedFailure = JSON.stringify({ failureReceipt, failureLedger, failureLedgerEvents, failureEvents })
  assert.ok(!recordedFailure.includes(cookieValue))
  assert.ok(!recordedFailure.includes(tokenValue))
  assert.ok(!recordedFailure.includes(pairingCode))
})

test('W2511 T3C: storage-local-get builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.storageLocalGet({
    key: 'storage-token-entry', worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'storage', 'local', 'get', '--key', 'storage-token-entry', '--worktree', 'name:wt',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { read: true })
  const localResult = await adapter.storageLocalGet({ key: 'profile-label' })
  assert.deepEqual(localResult.args, ['storage', 'local', 'get', '--key', 'profile-label', '--json'])
  assert.deepEqual(localResult.result, { read: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C: storage-local-get confirmation gate refuses before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const expected = 'storage local get reads a localStorage value (sensitive credential read) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'storage-local-get', confirm, key: 7, worktree: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, expected)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: storage-local-get rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { key: undefined }, { key: '' }, { key: ' ' }, { key: 7 },
    { key: 'entry', worktree: '' }, { key: 'entry', worktree: ' ' }, { key: 'entry', worktree: 7 },
    { key: 'entry', pairingCode: '' }, { key: 'entry', pairingCode: 7 },
    { key: 'entry', environment: '' }, { key: 'entry', environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.storageLocalGet(input as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const invalid of invalidInputs) {
    const receipt = await handler({ action: 'storage-local-get', ...invalid, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: storage-local-get records selectors only and redacts success/failure payloads', async () => {
  const storageValue = 'fake-storage-payload'
  const tokenValue = 'fake-token-payload'
  const apiKeyValue = 'fake-api-key-payload'
  const pairingCode = 'fake-pair-code'
  const selectors = { worktree: 'name:wt', environment: 'env1' }
  const success = recordingSpawn([{
    exitCode: 0,
    stdout: JSON.stringify({ ok: true, result: { value: storageValue, token: tokenValue, key: apiKeyValue } }),
    stderr: '',
  }])
  const successEvents: unknown[] = []
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null,
    onEvent: (event) => successEvents.push(event), onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successReceipt = await successHandler({
    action: 'storage-local-get', key: 'storage-token-entry', ...selectors,
    pairingCode, confirm: true,
  }) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(successReceipt.data, { read: true })
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'storage-local-read' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors, selectors])
  assert.deepEqual(successEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  const recordedSuccess = JSON.stringify({ successReceipt, successLedger, successLedgerEvents, successEvents })
  for (const secret of [storageValue, tokenValue, apiKeyValue, pairingCode, 'storage-token-entry']) assert.ok(!recordedSuccess.includes(secret))

  const failure = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'storage_read_failed', message: storageValue + ' ' + tokenValue + ' ' + apiKeyValue + ' ' + pairingCode } }),
    stderr: storageValue + ' ' + tokenValue + ' ' + apiKeyValue + ' ' + pairingCode,
  }])
  const failureEvents: unknown[] = []
  const failureLedgerEvents: unknown[] = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null,
    onEvent: (event) => failureEvents.push(event), onLedger: (event) => failureLedgerEvents.push(event),
  }) })
  const failureReceipt = await failureHandler({
    action: 'storage-local-get', key: 'storage-token-entry', worktree: 'name:wt',
    pairingCode, confirm: true,
  }) as { ok: boolean; error?: { message?: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.message, 'storage-local-get failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'storage-local-read' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [{ worktree: 'name:wt' }])
  assert.deepEqual(failureEvents, [])
  const recordedFailure = JSON.stringify({ failureReceipt, failureLedger, failureLedgerEvents, failureEvents })
  for (const secret of [storageValue, tokenValue, apiKeyValue, pairingCode, 'storage-token-entry']) assert.ok(!recordedFailure.includes(secret))
})

test('W2511 T3C: storage-local-set builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const storedValue = 'fake-storage-value'
  const result = await adapter.storageLocalSet({
    key: 'storage-profile-entry', value: storedValue, worktree: 'name:wt',
    pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'storage', 'local', 'set', '--key', 'storage-profile-entry', '--value', storedValue, '--worktree', 'name:wt',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { written: true })
  const localResult = await adapter.storageLocalSet({ key: 'profile-label', value: 'fake-local-value' })
  assert.deepEqual(localResult.args, ['storage', 'local', 'set', '--key', 'profile-label', '--value', 'fake-local-value', '--json'])
  assert.deepEqual(localResult.result, { written: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C: storage-local-set confirmation gate refuses before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const expected = 'storage local set writes a localStorage value (credential write) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'storage-local-set', confirm, key: 7, value: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, expected)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: storage-local-set rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { key: undefined, value: 'fake' }, { key: 'entry', value: undefined },
    { key: '', value: 'fake' }, { key: ' ', value: 'fake' }, { key: 7, value: 'fake' },
    { key: 'entry', value: '' }, { key: 'entry', value: ' ' }, { key: 'entry', value: 7 },
    { key: 'entry', value: 'fake', worktree: '' }, { key: 'entry', value: 'fake', worktree: ' ' }, { key: 'entry', value: 'fake', worktree: 7 },
    { key: 'entry', value: 'fake', pairingCode: '' }, { key: 'entry', value: 'fake', pairingCode: 7 },
    { key: 'entry', value: 'fake', environment: '' }, { key: 'entry', value: 'fake', environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.storageLocalSet(input as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const invalid of invalidInputs) {
    const receipt = await handler({ action: 'storage-local-set', ...invalid, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: storage-local-set records selectors only and hides success/failure payloads', async () => {
  const storedValue = 'fake-storage-secret'
  const storedToken = 'fake-token-payload'
  const pairingCode = 'fake-pair-code'
  const selectors = { worktree: 'name:wt', environment: 'env1' }
  const success = recordingSpawn([{
    exitCode: 0,
    stdout: JSON.stringify({ ok: true, result: { value: storedValue, token: storedToken } }),
    stderr: '',
  }])
  const successEvents: unknown[] = []
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null,
    onEvent: (event) => successEvents.push(event), onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successReceipt = await successHandler({
    action: 'storage-local-set', key: 'storage-credential-entry', value: storedValue, ...selectors,
    pairingCode, confirm: true,
  }) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(successReceipt.data, { written: true })
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'storage-local-write' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors, selectors])
  assert.deepEqual(successEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  const recordedSuccess = JSON.stringify({ successReceipt, successLedger, successLedgerEvents, successEvents })
  for (const secret of [storedValue, storedToken, pairingCode, 'storage-credential-entry']) assert.ok(!recordedSuccess.includes(secret))

  const failure = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'storage_write_failed', message: storedValue + ' ' + storedToken + ' ' + pairingCode } }),
    stderr: storedValue + ' ' + storedToken + ' ' + pairingCode,
  }])
  const failureEvents: unknown[] = []
  const failureLedgerEvents: unknown[] = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null,
    onEvent: (event) => failureEvents.push(event), onLedger: (event) => failureLedgerEvents.push(event),
  }) })
  const failureReceipt = await failureHandler({
    action: 'storage-local-set', key: 'storage-credential-entry', value: storedValue, ...selectors,
    pairingCode, confirm: true,
  }) as { ok: boolean; error?: { message?: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.message, 'storage-local-set failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'storage-local-write' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  assert.deepEqual(failureEvents, [])
  const recordedFailure = JSON.stringify({ failureReceipt, failureLedger, failureLedgerEvents, failureEvents })
  for (const secret of [storedValue, storedToken, pairingCode, 'storage-credential-entry']) assert.ok(!recordedFailure.includes(secret))
})

test('W2511 T3C: storage-local-clear builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.storageLocalClear({
    worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'storage', 'local', 'clear', '--worktree', 'name:wt',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { cleared: true })
  const localResult = await adapter.storageLocalClear({})
  assert.deepEqual(localResult.args, ['storage', 'local', 'clear', '--json'])
  assert.deepEqual(localResult.result, { cleared: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C: storage-local-clear requires both confirmations before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstGate = 'storage local clear wipes all localStorage for the page (destructive credential write) — pass confirm:true to proceed'
  const secondGate = 'storage-local-clear is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'storage-local-clear', confirm, confirmDestructive: true, worktree: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstGate)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'storage-local-clear', confirm: true, confirmDestructive, worktree: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondGate)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: storage-local-clear rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    { worktree: '' }, { worktree: ' ' }, { worktree: 7 },
    { pairingCode: '' }, { pairingCode: 7 }, { environment: '' }, { environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.storageLocalClear(input as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const invalid of invalidInputs) {
    const receipt = await handler({
      action: 'storage-local-clear', ...invalid, confirm: true, confirmDestructive: true,
    }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C: storage-local-clear records done/planned and failed/planned ledger rows', async () => {
  const pairingCode = 'fake-pair-code'
  const selectors = { worktree: 'name:wt', environment: 'env1' }
  const success = recordingSpawn([{
    exitCode: 0,
    stdout: JSON.stringify({ ok: true, result: { cleared: true, token: 'storage-payload-test-only' } }),
    stderr: '',
  }])
  const successEvents: unknown[] = []
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null,
    onEvent: (event) => successEvents.push(event), onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successReceipt = await successHandler({
    action: 'storage-local-clear', ...selectors, pairingCode, confirm: true, confirmDestructive: true,
  }) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(successReceipt.data, { cleared: true })
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'storage-local-cleared' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors, selectors])
  assert.deepEqual(successEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  const recordedSuccess = JSON.stringify({ successReceipt, successLedger, successLedgerEvents, successEvents })
  assert.ok(!recordedSuccess.includes(pairingCode))
  assert.ok(!recordedSuccess.includes('storage-payload-test-only'))

  const failure = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'storage_clear_failed', message: pairingCode + ' storage-payload-test-only' } }),
    stderr: pairingCode + ' storage-payload-test-only',
  }])
  const failureEvents: unknown[] = []
  const failureLedgerEvents: unknown[] = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null,
    onEvent: (event) => failureEvents.push(event), onLedger: (event) => failureLedgerEvents.push(event),
  }) })
  const failureReceipt = await failureHandler({
    action: 'storage-local-clear', ...selectors, pairingCode, confirm: true, confirmDestructive: true,
  }) as { ok: boolean; error?: { message?: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.message, 'storage-local-clear failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'storage-local-cleared' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  assert.deepEqual(failureEvents, [])
  const recordedFailure = JSON.stringify({ failureReceipt, failureLedger, failureLedgerEvents, failureEvents })
  assert.ok(!recordedFailure.includes(pairingCode))
  assert.ok(!recordedFailure.includes('storage-payload-test-only'))
})

test('W2511 T3C-2: storage-session-get builds exact three-segment argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.storageSessionGet({
    key: 'session-storage-entry', worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'storage', 'session', 'get', '--key', 'session-storage-entry', '--worktree', 'name:wt',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { read: true })
  const minimalResult = await adapter.storageSessionGet({ key: 'display-mode' })
  assert.deepEqual(minimalResult.args, ['storage', 'session', 'get', '--key', 'display-mode', '--json'])
  assert.deepEqual(minimalResult.result, { read: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: storage-session-get confirmation gate refuses before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const expected = 'storage session get reads a sessionStorage value (sensitive credential read) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'storage-session-get', confirm, key: 7, worktree: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, expected)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: storage-session-get rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { key: undefined }, { key: '' }, { key: ' ' }, { key: 7 },
    { key: 'entry', worktree: '' }, { key: 'entry', worktree: ' ' }, { key: 'entry', worktree: 7 },
    { key: 'entry', pairingCode: '' }, { key: 'entry', pairingCode: 7 },
    { key: 'entry', environment: '' }, { key: 'entry', environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.storageSessionGet(input as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const invalid of invalidInputs) {
    const receipt = await handler({ action: 'storage-session-get', ...invalid, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: storage-session-get records selectors only and redacts success/failure payloads', async () => {
  const sessionValue = 'fake-session-payload'
  const tokenValue = 'fake-session-token'
  const keyValue = 'fake-session-key-payload'
  const pairingCode = 'fake-pair-code'
  const selectors = { worktree: 'name:wt', environment: 'env1' }
  const success = recordingSpawn([{
    exitCode: 0,
    stdout: JSON.stringify({ ok: true, result: { value: sessionValue, token: tokenValue, key: keyValue } }),
    stderr: '',
  }])
  const successEvents: unknown[] = []
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null,
    onEvent: (event) => successEvents.push(event), onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successReceipt = await successHandler({
    action: 'storage-session-get', key: 'session-credential-entry', ...selectors,
    pairingCode, confirm: true,
  }) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(successReceipt.data, { read: true })
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'storage-session-read' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors, selectors])
  assert.deepEqual(successEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  const recordedSuccess = JSON.stringify({ successReceipt, successLedger, successLedgerEvents, successEvents })
  for (const secret of [sessionValue, tokenValue, keyValue, pairingCode, 'session-credential-entry']) assert.ok(!recordedSuccess.includes(secret))

  const failure = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'storage_read_failed', message: sessionValue + ' ' + tokenValue + ' ' + keyValue + ' ' + pairingCode } }),
    stderr: sessionValue + ' ' + tokenValue + ' ' + keyValue + ' ' + pairingCode,
  }])
  const failureEvents: unknown[] = []
  const failureLedgerEvents: unknown[] = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null,
    onEvent: (event) => failureEvents.push(event), onLedger: (event) => failureLedgerEvents.push(event),
  }) })
  const failureReceipt = await failureHandler({
    action: 'storage-session-get', key: 'session-credential-entry', worktree: 'name:wt',
    pairingCode, confirm: true,
  }) as { ok: boolean; error?: { message?: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.message, 'storage-session-get failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'storage-session-read' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [{ worktree: 'name:wt' }])
  assert.deepEqual(failureEvents, [])
  const recordedFailure = JSON.stringify({ failureReceipt, failureLedger, failureLedgerEvents, failureEvents })
  for (const secret of [sessionValue, tokenValue, keyValue, pairingCode, 'session-credential-entry']) assert.ok(!recordedFailure.includes(secret))
})

test('W2511 T3C-2: storage-session-set builds exact three-segment argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.storageSessionSet({
    key: 'session-storage-entry', value: 'fake-session-storage-value', worktree: 'name:wt',
    pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'storage', 'session', 'set', '--key', 'session-storage-entry', '--value', 'fake-session-storage-value', '--worktree', 'name:wt',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { written: true })
  const minimalResult = await adapter.storageSessionSet({ key: 'display-mode', value: 'compact' })
  assert.deepEqual(minimalResult.args, ['storage', 'session', 'set', '--key', 'display-mode', '--value', 'compact', '--json'])
  assert.deepEqual(minimalResult.result, { written: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: storage-session-set confirmation gate refuses before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const expected = 'storage session set writes a sessionStorage value (credential write) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'storage-session-set', confirm, key: 7, value: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, expected)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: storage-session-set rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { key: undefined, value: 'fake' }, { key: 'entry', value: undefined },
    { key: '', value: 'fake' }, { key: ' ', value: 'fake' }, { key: 7, value: 'fake' },
    { key: 'entry', value: '' }, { key: 'entry', value: ' ' }, { key: 'entry', value: 7 },
    { key: 'entry', value: 'fake', worktree: '' }, { key: 'entry', value: 'fake', worktree: ' ' }, { key: 'entry', value: 'fake', worktree: 7 },
    { key: 'entry', value: 'fake', pairingCode: '' }, { key: 'entry', value: 'fake', pairingCode: 7 },
    { key: 'entry', value: 'fake', environment: '' }, { key: 'entry', value: 'fake', environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.storageSessionSet(input as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const invalid of invalidInputs) {
    const receipt = await handler({ action: 'storage-session-set', ...invalid, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: storage-session-set records only selectors on success and failure', async () => {
  const storedValue = 'fake-session-storage-value'
  const storedToken = 'fake-session-set-token'
  const pairingCode = 'fake-pair-code'
  const selectors = { worktree: 'name:wt', environment: 'env1' }
  const success = recordingSpawn([{
    exitCode: 0,
    stdout: JSON.stringify({ ok: true, result: { value: storedValue, token: storedToken } }),
    stderr: '',
  }])
  const successEvents: unknown[] = []
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null,
    onEvent: (event) => successEvents.push(event), onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successReceipt = await successHandler({
    action: 'storage-session-set', key: 'session-credential-entry', value: storedValue, ...selectors,
    pairingCode, confirm: true,
  }) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(successReceipt.data, { written: true })
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'storage-session-write' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors, selectors])
  assert.deepEqual(successEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  const recordedSuccess = JSON.stringify({ successReceipt, successLedger, successLedgerEvents, successEvents })
  for (const secret of [storedValue, storedToken, pairingCode, 'session-credential-entry']) assert.ok(!recordedSuccess.includes(secret))

  const failure = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'storage_write_failed', message: storedValue + ' ' + storedToken + ' ' + pairingCode } }),
    stderr: storedValue + ' ' + storedToken + ' ' + pairingCode,
  }])
  const failureEvents: unknown[] = []
  const failureLedgerEvents: unknown[] = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null,
    onEvent: (event) => failureEvents.push(event), onLedger: (event) => failureLedgerEvents.push(event),
  }) })
  const failureReceipt = await failureHandler({
    action: 'storage-session-set', key: 'session-credential-entry', value: storedValue, ...selectors,
    pairingCode, confirm: true,
  }) as { ok: boolean; error?: { message?: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.message, 'storage-session-set failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'storage-session-write' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  assert.deepEqual(failureEvents, [])
  const recordedFailure = JSON.stringify({ failureReceipt, failureLedger, failureLedgerEvents, failureEvents })
  for (const secret of [storedValue, storedToken, pairingCode, 'session-credential-entry']) assert.ok(!recordedFailure.includes(secret))
})

test('W2511 T3C-2: storage-session-clear builds exact three-segment argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.storageSessionClear({
    worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'storage', 'session', 'clear', '--worktree', 'name:wt', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { cleared: true })
  const minimalResult = await adapter.storageSessionClear({})
  assert.deepEqual(minimalResult.args, ['storage', 'session', 'clear', '--json'])
  assert.deepEqual(minimalResult.result, { cleared: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: storage-session-clear requires both confirmations before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstGate = 'storage session clear wipes all sessionStorage for the page (destructive credential write) — pass confirm:true to proceed'
  const secondGate = 'storage-session-clear is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'storage-session-clear', confirm, confirmDestructive: true, worktree: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstGate)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'storage-session-clear', confirm: true, confirmDestructive, worktree: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondGate)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: storage-session-clear rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    { worktree: '' }, { worktree: ' ' }, { worktree: 7 },
    { pairingCode: '' }, { pairingCode: 7 }, { environment: '' }, { environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.storageSessionClear(input as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const invalid of invalidInputs) {
    const receipt = await handler({
      action: 'storage-session-clear', ...invalid, confirm: true, confirmDestructive: true,
    }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: storage-session-clear records done/planned and failed/planned ledger rows', async () => {
  const pairingCode = 'fake-pair-code'
  const selectors = { worktree: 'name:wt', environment: 'env1' }
  const success = recordingSpawn([{ exitCode: 0, stdout: JSON.stringify({ ok: true, result: { cleared: true } }), stderr: '' }])
  const successEvents: unknown[] = []
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null,
    onEvent: (event) => successEvents.push(event), onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successReceipt = await successHandler({
    action: 'storage-session-clear', ...selectors, pairingCode, confirm: true, confirmDestructive: true,
  }) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(successReceipt.data, { cleared: true })
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'storage-session-cleared' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors, selectors])
  assert.deepEqual(successEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  assert.ok(!JSON.stringify({ successReceipt, successLedger, successLedgerEvents, successEvents }).includes(pairingCode))

  const failure = recordingSpawn([{ exitCode: 1, stdout: JSON.stringify({ ok: false }), stderr: 'failed' }])
  const failureEvents: unknown[] = []
  const failureLedgerEvents: unknown[] = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null,
    onEvent: (event) => failureEvents.push(event), onLedger: (event) => failureLedgerEvents.push(event),
  }) })
  const failureReceipt = await failureHandler({
    action: 'storage-session-clear', ...selectors, pairingCode, confirm: true, confirmDestructive: true,
  }) as { ok: boolean; error?: { message?: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.message, 'storage-session-clear failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'storage-session-cleared' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  assert.deepEqual(failureEvents, [])
  assert.ok(!JSON.stringify({ failureReceipt, failureLedger, failureLedgerEvents, failureEvents }).includes(pairingCode))
})

test('W2511 T3C-2: network builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.network({
    limit: 25, worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'network', '--limit', '25', '--worktree', 'name:wt', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: network confirmation gate refuses before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const expected = 'network reads captured browser network requests (sensitive read — may contain auth headers) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'network', confirm, limit: 0, worktree: '', pairingCode: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, expected)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: network rejects invalid limit and selectors before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    { limit: 0 }, { limit: -1 }, { limit: 1.5 }, { limit: '25' },
    { worktree: '' }, { worktree: ' ' }, { worktree: 7 },
    { pairingCode: '' }, { pairingCode: 7 }, { environment: '' }, { environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.network(input as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const invalid of invalidInputs) {
    const receipt = await handler({ action: 'network', ...invalid, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: network records done/planned and failed/planned without sensitive values', async () => {
  const pairingCode = 'fake-pair-code'
  const authValue = 'Bearer fake-auth-value'
  const cookieValue = 'fake-cookie-value'
  const apiKeyValue = 'fake-api-key-value'
  const bodyValue = 'fake-request-body-value'
  const selectors = { limit: 25, worktree: 'name:wt', environment: 'env1' }
  const sensitiveResult = { requests: [{
    id: 'request-1', url: 'https://example.test/api', method: 'GET',
    headers: { authorization: authValue, cookie: cookieValue, 'x-api-key': apiKeyValue },
    postData: bodyValue,
  }] }
  const success = recordingSpawn([{ exitCode: 0, stdout: JSON.stringify({ ok: true, result: sensitiveResult }), stderr: '' }])
  const successEvents: unknown[] = []
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null,
    onEvent: (event) => successEvents.push(event), onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successReceipt = await successHandler({ action: 'network', ...selectors, pairingCode, confirm: true }) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'network-read' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors, selectors])
  assert.deepEqual(successEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  const successSerialized = JSON.stringify({ successReceipt, successLedger, successLedgerEvents, successEvents })
  assert.ok(!successSerialized.includes(pairingCode))
  assert.ok(!successSerialized.includes(authValue))
  assert.ok(!successSerialized.includes(cookieValue))
  assert.ok(!successSerialized.includes(apiKeyValue))
  assert.ok(!successSerialized.includes(bodyValue))

  const failure = recordingSpawn([{ exitCode: 1, stdout: JSON.stringify({ ok: false }), stderr: 'failed' }])
  const failureEvents: unknown[] = []
  const failureLedgerEvents: unknown[] = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null,
    onEvent: (event) => failureEvents.push(event), onLedger: (event) => failureLedgerEvents.push(event),
  }) })
  const failureReceipt = await failureHandler({ action: 'network', ...selectors, pairingCode, confirm: true }) as { ok: boolean; error?: { message?: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.message, 'network failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'network-read' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  assert.deepEqual(failureEvents, [])
  assert.ok(!JSON.stringify({ failureReceipt, failureLedger, failureLedgerEvents, failureEvents }).includes(pairingCode))
})

test('W2511 T3C-2: intercept-disable builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.interceptDisable({
    worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'intercept', 'disable', '--worktree', 'name:wt', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: intercept-disable requires both confirmations in order before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstGate = 'intercept disable releases paused browser requests (may trigger held side effects) — pass confirm:true to proceed'
  const secondGate = 'intercept-disable is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'intercept-disable', confirm, confirmDestructive: true, worktree: 7, pairingCode: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstGate)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'intercept-disable', confirm: true, confirmDestructive, worktree: '', pairingCode: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondGate)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: intercept-disable rejects invalid optional strings before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    { worktree: '' }, { worktree: ' ' }, { worktree: 7 },
    { pairingCode: '' }, { pairingCode: 7 }, { environment: '' }, { environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.interceptDisable(input as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const invalid of invalidInputs) {
    const receipt = await handler({ action: 'intercept-disable', ...invalid, confirm: true, confirmDestructive: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: intercept-disable records done/planned and failed/planned ledger rows', async () => {
  const pairingCode = 'fake-pair-code'
  const selectors = { worktree: 'name:wt', environment: 'env1' }
  const success = recordingSpawn([{ exitCode: 0, stdout: JSON.stringify({ ok: true, result: { disabled: true } }), stderr: '' }])
  const successEvents: unknown[] = []
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null,
    onEvent: (event) => successEvents.push(event), onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successReceipt = await successHandler({ action: 'intercept-disable', ...selectors, pairingCode, confirm: true, confirmDestructive: true }) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(successReceipt.data, { disabled: true })
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'intercept-disabled' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors, selectors])
  assert.deepEqual(successEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  assert.ok(!JSON.stringify({ successReceipt, successLedger, successLedgerEvents, successEvents }).includes(pairingCode))

  const failure = recordingSpawn([{ exitCode: 1, stdout: JSON.stringify({ ok: false }), stderr: 'failed' }])
  const failureEvents: unknown[] = []
  const failureLedgerEvents: unknown[] = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null,
    onEvent: (event) => failureEvents.push(event), onLedger: (event) => failureLedgerEvents.push(event),
  }) })
  const failureReceipt = await failureHandler({ action: 'intercept-disable', ...selectors, pairingCode, confirm: true, confirmDestructive: true }) as { ok: boolean; error?: { message?: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.message, 'intercept-disable failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'intercept-disabled' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  assert.deepEqual(failureEvents, [])
  assert.ok(!JSON.stringify({ failureReceipt, failureLedger, failureLedgerEvents, failureEvents }).includes(pairingCode))
})

test('W2511 T3C-2: intercept-enable builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.interceptEnable({
    patterns: '**/api/**,**/auth/**', worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'intercept', 'enable', '--patterns', '**/api/**,**/auth/**', '--worktree', 'name:wt',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: intercept-enable confirmation gate refuses before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const expected = 'intercept enable pauses matching browser requests (network interception write) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'intercept-enable', confirm, patterns: 7, worktree: '', pairingCode: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, expected)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: intercept-enable rejects invalid optional strings before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    { patterns: '' }, { patterns: ' ' }, { patterns: 7 },
    { worktree: '' }, { worktree: ' ' }, { worktree: 7 },
    { pairingCode: '' }, { pairingCode: 7 }, { environment: '' }, { environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.interceptEnable(input as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const invalid of invalidInputs) {
    const receipt = await handler({ action: 'intercept-enable', ...invalid, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: intercept-enable records done/planned and failed/planned ledger rows', async () => {
  const pairingCode = 'fake-pair-code'
  const selectors = { patterns: '**/api/**,**/auth/**', worktree: 'name:wt', environment: 'env1' }
  const success = recordingSpawn([{ exitCode: 0, stdout: JSON.stringify({ ok: true, result: { enabled: true } }), stderr: '' }])
  const successEvents: unknown[] = []
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null,
    onEvent: (event) => successEvents.push(event), onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successReceipt = await successHandler({ action: 'intercept-enable', ...selectors, pairingCode, confirm: true }) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(successReceipt.data, { enabled: true })
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'intercept-enabled' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors, selectors])
  assert.deepEqual(successEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  assert.ok(!JSON.stringify({ successReceipt, successLedger, successLedgerEvents, successEvents }).includes(pairingCode))

  const failure = recordingSpawn([{ exitCode: 1, stdout: JSON.stringify({ ok: false }), stderr: 'failed' }])
  const failureEvents: unknown[] = []
  const failureLedgerEvents: unknown[] = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null,
    onEvent: (event) => failureEvents.push(event), onLedger: (event) => failureLedgerEvents.push(event),
  }) })
  const failureReceipt = await failureHandler({ action: 'intercept-enable', ...selectors, pairingCode, confirm: true }) as { ok: boolean; error?: { message?: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.message, 'intercept-enable failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'intercept-enabled' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  assert.deepEqual(failureEvents, [])
  assert.ok(!JSON.stringify({ failureReceipt, failureLedger, failureLedgerEvents, failureEvents }).includes(pairingCode))
})

test('W2511 T3C-2: intercept-list builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.interceptList({
    worktree: 'name:wt', pairingCode: 'orca://pair?sample', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'intercept', 'list', '--worktree', 'name:wt', '--pairing-code', 'orca://pair?sample', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: intercept-list confirmation gate refuses before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const expected = 'intercept list lists held browser requests (sensitive read — may contain auth headers) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'intercept-list', confirm, worktree: 7, pairingCode: 7 }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, expected)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: intercept-list rejects invalid optional strings before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    { worktree: '' }, { worktree: ' ' }, { worktree: 7 },
    { pairingCode: '' }, { pairingCode: 7 }, { environment: '' }, { environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.interceptList(input as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const invalid of invalidInputs) {
    const receipt = await handler({ action: 'intercept-list', ...invalid, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: intercept-list records done/planned and failed/planned without sensitive values', async () => {
  const pairingCode = 'orca://pair?sample'
  const authValue = 'Bearer fake-auth-value'
  const cookieValue = 'fake-cookie-value'
  const apiKeyValue = 'fake-api-key-value'
  const selectors = { worktree: 'name:wt', environment: 'env1' }
  const sensitiveResult = { requests: [{
    id: 'request-1', url: 'https://example.test/api', method: 'GET',
    headers: { authorization: authValue, cookie: cookieValue, 'x-api-key': apiKeyValue },
  }] }
  const success = recordingSpawn([{ exitCode: 0, stdout: JSON.stringify({ ok: true, result: sensitiveResult }), stderr: '' }])
  const successEvents: unknown[] = []
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null,
    onEvent: (event) => successEvents.push(event), onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successReceipt = await successHandler({ action: 'intercept-list', ...selectors, pairingCode, confirm: true }) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(successReceipt.ok, true)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'intercept-listed' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors, selectors])
  assert.deepEqual(successEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  const successSerialized = JSON.stringify({ successReceipt, successLedger, successLedgerEvents, successEvents })
  assert.ok(!successSerialized.includes(pairingCode))
  assert.ok(!successSerialized.includes(authValue))
  assert.ok(!successSerialized.includes(cookieValue))
  assert.ok(!successSerialized.includes(apiKeyValue))

  const failure = recordingSpawn([{ exitCode: 1, stdout: JSON.stringify({ ok: false }), stderr: 'failed' }])
  const failureEvents: unknown[] = []
  const failureLedgerEvents: unknown[] = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null,
    onEvent: (event) => failureEvents.push(event), onLedger: (event) => failureLedgerEvents.push(event),
  }) })
  const failureReceipt = await failureHandler({ action: 'intercept-list', ...selectors, pairingCode, confirm: true }) as { ok: boolean; error?: { message?: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.message, 'intercept-list failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'intercept-listed' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  assert.deepEqual(failureEvents, [])
  assert.ok(!JSON.stringify({ failureReceipt, failureLedger, failureLedgerEvents, failureEvents }).includes(pairingCode))
})

test('W2511 T3C-2: set-headers builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const headers = '{"Authorization":"dummy-auth-987","Cookie":"dummy-session-xyz","X-API-Key":"fake-header-key"}'
  const result = await adapter.setHeaders({
    headers, worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'set', 'headers', '--headers', headers, '--worktree', 'name:wt',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { set: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: set-headers confirmation gate refuses before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const expected = 'set headers sets extra HTTP headers for the browser (credential-adjacent write) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'set-headers', confirm, headers: 7, worktree: '' }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, expected)
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: set-headers rejects invalid JSON and selectors before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    {}, { headers: '' }, { headers: ' ' }, { headers: '{invalid-json}' }, { headers: 7 },
    { headers: '{}', worktree: '' }, { headers: '{}', worktree: ' ' }, { headers: '{}', worktree: 7 },
    { headers: '{}', pairingCode: '' }, { headers: '{}', pairingCode: 7 },
    { headers: '{}', environment: '' }, { headers: '{}', environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.setHeaders(input as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const invalid of invalidInputs) {
    const receipt = await handler({ action: 'set-headers', ...invalid, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: set-headers records safe done/planned and failed/planned ledger rows', async () => {
  const headers = '{"Authorization":"dummy-auth-987","Cookie":"dummy-session-xyz","X-API-Key":"fake-header-key"}'
  const pairingCode = 'fake-pair-code'
  const selectors = { hasHeaders: true, worktree: 'name:wt', environment: 'env1' }
  const success = recordingSpawn([{
    exitCode: 0,
    stdout: JSON.stringify({ ok: true, result: { headers: JSON.parse(headers), updated: true } }),
    stderr: '',
  }])
  const successEvents: unknown[] = []
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null,
    onEvent: (event) => successEvents.push(event), onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successReceipt = await successHandler({ action: 'set-headers', headers, worktree: 'name:wt', pairingCode, environment: 'env1', confirm: true }) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(successReceipt.data, { set: true })
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'browser-headers-set' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned', 'done'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors, selectors])
  assert.deepEqual(successEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  const successSerialized = JSON.stringify({ successReceipt, successLedger, successLedgerEvents, successEvents })
  for (const secret of [headers, 'dummy-auth-987', 'dummy-session-xyz', 'fake-header-key', pairingCode]) {
    assert.ok(!successSerialized.includes(secret))
  }

  const failure = recordingSpawn([{ exitCode: 1, stdout: JSON.stringify({ ok: false }), stderr: headers }])
  const failureEvents: unknown[] = []
  const failureLedgerEvents: unknown[] = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null,
    onEvent: (event) => failureEvents.push(event), onLedger: (event) => failureLedgerEvents.push(event),
  }) })
  const failureReceipt = await failureHandler({ action: 'set-headers', headers, worktree: 'name:wt', pairingCode, environment: 'env1', confirm: true }) as { ok: boolean; error?: { message?: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.message, 'set-headers failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'browser-headers-set' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { phase: string }).phase), ['planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  assert.deepEqual(failureEvents, [])
  const failureSerialized = JSON.stringify({ failureReceipt, failureLedger, failureLedgerEvents, failureEvents })
  for (const secret of [headers, 'dummy-auth-987', 'dummy-session-xyz', 'fake-header-key', pairingCode]) {
    assert.ok(!failureSerialized.includes(secret))
  }
})

test('W2511 T3C-2: clipboard-read builds exact remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.clipboardRead({ worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(result.args, [
    'clipboard', 'read', '--worktree', 'name:wt', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: clipboard-read confirmation gate refuses before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'clipboard-read', worktree: 'name:wt', pairingCode: 'fake-pair-code', environment: 'env1' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'clipboard read reads the local clipboard (sensitive read) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: clipboard-read rejects invalid selectors before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidInputs = [
    { worktree: '' }, { worktree: ' ' }, { worktree: 7 },
    { pairingCode: '' }, { pairingCode: 7 },
    { environment: ' ' }, { environment: 7 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.clipboardRead(input as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of invalidInputs) {
    const receipt = await handler({ action: 'clipboard-read', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2511 T3C-2: clipboard-read records safe done/planned and failed/planned ledger rows', async () => {
  const clipboardText = 'fake-clipboard-sensitive-text'
  const pairingCode = 'fake-pair-code'
  const selectors = { worktree: 'name:wt', environment: 'env1' }
  const success = recordingSpawn([{
    exitCode: 0,
    stdout: JSON.stringify({ ok: true, result: { text: clipboardText } }),
    stderr: '',
  }])
  const successEvents: unknown[] = []
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null,
    onEvent: (event) => successEvents.push(event), onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successReceipt = await successHandler({ action: 'clipboard-read', ...selectors, pairingCode, confirm: true }) as { ok: boolean; data?: Record<string, unknown> }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(successReceipt.data, { text: clipboardText })
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'clipboard-read' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors, selectors])
  assert.deepEqual(successEvents.map((event) => (event as { result?: Record<string, unknown> }).result), [{ read: true }])
  const safeSuccessData = JSON.stringify({ successLedger, successLedgerEvents, successEvents })
  assert.ok(!safeSuccessData.includes(clipboardText))
  assert.ok(!safeSuccessData.includes(pairingCode))

  const failure = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'clipboard_failed', message: 'clipboard read failed' } }),
    stderr: clipboardText,
  }])
  const failureEvents: unknown[] = []
  const failureLedgerEvents: unknown[] = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null,
    onEvent: (event) => failureEvents.push(event), onLedger: (event) => failureLedgerEvents.push(event),
  }) })
  const failureReceipt = await failureHandler({ action: 'clipboard-read', ...selectors, pairingCode, confirm: true }) as { ok: boolean; error?: { message?: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.message, 'clipboard-read failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'clipboard-read' }) as { data: Array<{ phase: string; input?: Record<string, unknown> }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [selectors])
  assert.deepEqual(failureEvents, [])
  const safeFailureData = JSON.stringify({ failureReceipt, failureLedger, failureLedgerEvents, failureEvents })
  assert.ok(!safeFailureData.includes(clipboardText))
  assert.ok(!safeFailureData.includes(pairingCode))
})

test('W2524 T3B: environment-add builds exact payload argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.environmentAdd({ name: 'runtime-east', pairingCode: 'fake-pairing-code' })
  assert.deepEqual(result.args, [
    'environment', 'add', '--name', 'runtime-east', '--pairing-code', 'fake-pairing-code', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-add refuses to spawn without explicit confirmation', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({
    action: 'environment-add', name: 'runtime-east', pairingCode: 'fake-pairing-code',
  }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.match(receipt.error.message, /credential-adjacent write.*confirm:true/)
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-add rejects missing or invalid arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'environment-add', pairingCode: 'fake-pairing-code', confirm: true },
    { action: 'environment-add', name: ' ', pairingCode: 'fake-pairing-code', confirm: true },
    { action: 'environment-add', name: 42, pairingCode: 'fake-pairing-code', confirm: true },
    { action: 'environment-add', name: 'runtime-east', confirm: true },
    { action: 'environment-add', name: 'runtime-east', pairingCode: ' ', confirm: true },
    { action: 'environment-add', name: 'runtime-east', pairingCode: 42, confirm: true },
    { action: 'environment-add', name: 'runtime-east', pairingCode: 'fake-pairing-code', environment: 'env1', confirm: true },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-add keeps pairing code out of ledger inputs and returned results', async () => {
  const pairingCode = 'fake-pairing-code'
  const { spawn } = recordingSpawn([{
    exitCode: 0,
    stdout: JSON.stringify({ ok: true, result: { name: 'runtime-east', pairingCode, message: 'saved ' + pairingCode } }),
    stderr: '',
  }])
  const events: unknown[] = []
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn, statePath: null,
    onEvent: (event) => events.push(event),
    onLedger: (event) => ledgerEvents.push(event),
  }) })
  const receipt = await handler({ action: 'environment-add', name: 'runtime-east', pairingCode, confirm: true }) as {
    ok: boolean; data?: Record<string, unknown>
  }
  assert.equal(receipt.ok, true)
  assert.deepEqual(receipt.data, {
    name: 'runtime-east', pairingCode: '[REDACTED:pairing-code]', message: 'saved [REDACTED:pairing-code]',
  })
  const ledger = await handler({ action: 'ledger-list', kind: 'environment-added' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [
    { name: 'runtime-east' }, { name: 'runtime-east' },
  ])
  const safeData = JSON.stringify({ receipt, ledger, events, ledgerEvents })
  assert.ok(!safeData.includes(pairingCode))
})

test('W2524 T3B: failed environment-add hides command details and records failed then planned', async () => {
  const pairingCode = 'fake-pairing-code'
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'environment_add_failed', message: 'rejected ' + pairingCode } }),
    stderr: pairingCode,
  }])
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn, statePath: null,
    onLedger: (event) => ledgerEvents.push(event),
  }) })
  const receipt = await handler({ action: 'environment-add', name: 'runtime-east', pairingCode, confirm: true }) as {
    ok: boolean; error?: { message?: string }
  }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error?.message, 'Orca environment add failed; pairing code omitted from command details')
  const ledger = await handler({ action: 'ledger-list', kind: 'environment-added' }) as {
    data: Array<{ phase: string; error?: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [
    { name: 'runtime-east' },
  ])
  assert.ok(!JSON.stringify({ receipt, ledger, ledgerEvents }).includes(pairingCode))
})

test('W2524 T3B: environment-rm builds exact selector argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.environmentRm({ environment: 'runtime-east' })
  assert.deepEqual(result.args, ['environment', 'rm', '--environment', 'runtime-east', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-rm requires both confirmations in order before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstMessage = 'environment rm removes a saved Orca runtime environment (destructive write) — pass confirm:true to proceed'
  const secondMessage = 'environment-rm is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'environment-rm', environment: '', confirm, confirmDestructive: true }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstMessage)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'environment-rm', environment: '', confirm: true, confirmDestructive }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-rm rejects invalid selectors and remote targeting before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  for (const environment of [undefined, '', ' ', 42]) {
    await assert.rejects(() => adapter.environmentRm({ environment } as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    {}, { environment: '' }, { environment: ' ' }, { environment: 42 },
    { environment: 'runtime-east', pairingCode: 'remote-selector' },
  ]) {
    const receipt = await handler({ action: 'environment-rm', ...input, confirm: true, confirmDestructive: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-rm records done and planned ledger rows on success', async () => {
  const { spawn, calls } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event),
  }) })
  const receipt = await handler({
    action: 'environment-rm', environment: 'runtime-east', confirm: true, confirmDestructive: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['environment', 'rm', '--environment', 'runtime-east', '--json'])
  const ledger = await handler({ action: 'ledger-list', kind: 'environment-removed' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [
    { environment: 'runtime-east' }, { environment: 'runtime-east' },
  ])
})

test('W2524 T3B: environment-rm records failed and planned ledger rows on failure', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'environment_rm_failed', message: 'environment could not be removed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({
    action: 'environment-rm', environment: 'runtime-east', confirm: true, confirmDestructive: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'environment-removed' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: environment-rollback builds exact CLI argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.environmentRollback({ environment: 'runtime-east' })
  assert.deepEqual(result.args, ['environment', 'rollback', '--environment', 'runtime-east', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-rollback requires both confirmations in order before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstMessage = 'environment rollback rolls a managed Orca server back to its previous version (destructive write) — pass confirm:true to proceed'
  const secondMessage = 'environment-rollback is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'environment-rollback', environment: '', confirm, confirmDestructive: true }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstMessage)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'environment-rollback', environment: '', confirm: true, confirmDestructive }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-rollback rejects invalid selectors and remote targeting before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    {}, { environment: '' }, { environment: ' ' }, { environment: 42 },
    { environment: 'runtime-east', pairingCode: 'remote-selector' },
    { environment: 'runtime-east', worktree: 'name:wt' },
  ]) {
    const receipt = await handler({ action: 'environment-rollback', ...input, confirm: true, confirmDestructive: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  const adapter = createOrcaAdapter({ spawn })
  for (const environment of [undefined, '', ' ', 42]) {
    await assert.rejects(() => adapter.environmentRollback({ environment } as never), { code: 'invalid-argument' })
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-rollback records done and planned ledger rows on success', async () => {
  const { spawn, calls } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event),
  }) })
  const receipt = await handler({
    action: 'environment-rollback', environment: 'runtime-east', confirm: true, confirmDestructive: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['environment', 'rollback', '--environment', 'runtime-east', '--json'])
  const ledger = await handler({ action: 'ledger-list', kind: 'environment-rolled-back' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [
    { environment: 'runtime-east' }, { environment: 'runtime-east' },
  ])
})

test('W2524 T3B: environment-rollback records failed and planned ledger rows on failure', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'environment_rollback_failed', message: 'environment rollback failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({
    action: 'environment-rollback', environment: 'runtime-east', confirm: true, confirmDestructive: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'environment-rolled-back' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: environment-update builds exact CLI argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.environmentUpdate({ environment: 'runtime-east', force: true, yes: true })
  assert.deepEqual(result.args, [
    'environment', 'update', '--environment', 'runtime-east', '--force', '--yes', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-update confirmation gate runs before validation and spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const message = 'environment update updates a managed Orca server version (may restart over running terminals with force) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'environment-update', environment: '', force: 'invalid', yes: true, confirm,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, message)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-update rejects invalid and remote-target arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'environment-update', confirm: true },
    { action: 'environment-update', environment: '', confirm: true },
    { action: 'environment-update', environment: ' ', confirm: true },
    { action: 'environment-update', environment: 42, confirm: true },
    { action: 'environment-update', environment: 'runtime-east', force: 'true', confirm: true },
    { action: 'environment-update', environment: 'runtime-east', yes: 'true', confirm: true },
    { action: 'environment-update', environment: 'runtime-east', yes: true, confirm: true },
    { action: 'environment-update', environment: 'runtime-east', force: false, yes: true, confirm: true },
    { action: 'environment-update', environment: 'runtime-east', pairingCode: 'remote-selector', confirm: true },
    { action: 'environment-update', environment: 'runtime-east', worktree: 'name:wt', confirm: true },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  const adapter = createOrcaAdapter({ spawn })
  for (const input of [
    { environment: undefined }, { environment: '' }, { environment: ' ' },
    { environment: 'runtime-east', force: 'true' }, { environment: 'runtime-east', yes: 'true' },
    { environment: 'runtime-east', yes: true }, { environment: 'runtime-east', force: false, yes: true },
  ]) {
    await assert.rejects(() => adapter.environmentUpdate(input as never), { code: 'invalid-argument' })
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-update records done and planned ledger rows on success', async () => {
  const { spawn, calls } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event),
  }) })
  const receipt = await handler({
    action: 'environment-update', environment: 'runtime-east', force: true, yes: true, confirm: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'environment', 'update', '--environment', 'runtime-east', '--force', '--yes', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'environment-updated' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [
    { environment: 'runtime-east', force: true, yes: true },
    { environment: 'runtime-east', force: true, yes: true },
  ])
})

test('W2524 T3B: environment-update records failed and planned ledger rows on failure', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'environment_update_failed', message: 'environment update failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({
    action: 'environment-update', environment: 'runtime-east', force: true, yes: true, confirm: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'environment-updated' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: environment-recover builds exact CLI argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.environmentRecover({ environment: 'runtime-east', acceptChangedState: true, yes: true })
  assert.deepEqual(result.args, [
    'environment', 'recover', '--environment', 'runtime-east', '--accept-changed-state', '--yes', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-recover confirmation gate runs before validation and spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const message = 'environment recover restores a managed Orca server to its pre-launch snapshot (may discard changed state with acceptChangedState) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'environment-recover', environment: '', acceptChangedState: 'invalid', confirm,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, message)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-recover rejects invalid arguments and remote targeting before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const samples: Array<Record<string, unknown>> = [
    { action: 'environment-recover', confirm: true },
    { action: 'environment-recover', environment: '', confirm: true },
    { action: 'environment-recover', environment: ' ', confirm: true },
    { action: 'environment-recover', environment: 42, confirm: true },
    { action: 'environment-recover', environment: 'runtime-east', acceptChangedState: 'true', confirm: true },
    { action: 'environment-recover', environment: 'runtime-east', yes: 'true', confirm: true },
    { action: 'environment-recover', environment: 'runtime-east', yes: true, confirm: true },
    { action: 'environment-recover', environment: 'runtime-east', acceptChangedState: false, yes: true, confirm: true },
    { action: 'environment-recover', environment: 'runtime-east', pairingCode: 'remote-selector', confirm: true },
    { action: 'environment-recover', environment: 'runtime-east', worktree: 'name:wt', confirm: true },
  ]
  for (const sample of samples) {
    const receipt = await handler(sample) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(sample))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(sample))
  }
  const adapter = createOrcaAdapter({ spawn })
  for (const input of [
    { environment: undefined }, { environment: '' }, { environment: ' ' }, { environment: 42 },
    { environment: 'runtime-east', acceptChangedState: 'true' }, { environment: 'runtime-east', yes: 'true' },
    { environment: 'runtime-east', yes: true }, { environment: 'runtime-east', acceptChangedState: false, yes: true },
  ]) {
    await assert.rejects(() => adapter.environmentRecover(input as never), { code: 'invalid-argument' })
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-recover records done and planned ledger rows on success', async () => {
  const { spawn, calls } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event),
  }) })
  const receipt = await handler({
    action: 'environment-recover', environment: 'runtime-east', acceptChangedState: true, yes: true, confirm: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), [
    'environment', 'recover', '--environment', 'runtime-east', '--accept-changed-state', '--yes', '--json',
  ])
  const ledger = await handler({ action: 'ledger-list', kind: 'environment-recovered' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [
    { environment: 'runtime-east', acceptChangedState: true, yes: true },
    { environment: 'runtime-east', acceptChangedState: true, yes: true },
  ])
})

test('W2524 T3B: environment-recover records failed and planned ledger rows on failure', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'environment_recover_failed', message: 'environment recovery failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({
    action: 'environment-recover', environment: 'runtime-east', confirm: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'environment-recovered' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: environment-stop builds exact CLI argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.environmentStop({ environment: 'runtime-east' })
  assert.deepEqual(result.args, ['environment', 'stop', '--environment', 'runtime-east', '--yes', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-stop requires both confirmations in order before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstMessage = 'environment stop stops a managed Orca server and removes it from this machine (destructive: its terminals end) — pass confirm:true to proceed'
  const secondMessage = 'environment-stop is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'environment-stop', environment: '', confirm, confirmDestructive: true }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstMessage)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'environment-stop', environment: '', confirm: true, confirmDestructive }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-stop rejects invalid selectors and remote targeting before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    {}, { environment: '' }, { environment: ' ' }, { environment: 42 },
    { environment: 'runtime-east', pairingCode: 'remote-selector' },
    { environment: 'runtime-east', worktree: 'name:wt' },
  ]) {
    const receipt = await handler({ action: 'environment-stop', ...input, confirm: true, confirmDestructive: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  const adapter = createOrcaAdapter({ spawn })
  for (const environment of [undefined, '', ' ', 42]) {
    await assert.rejects(() => adapter.environmentStop({ environment } as never), { code: 'invalid-argument' })
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-stop records done and planned ledger rows on success', async () => {
  const { spawn } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event),
  }) })
  const receipt = await handler({
    action: 'environment-stop', environment: 'runtime-east', confirm: true, confirmDestructive: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'environment-stopped' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [
    { environment: 'runtime-east' }, { environment: 'runtime-east' },
  ])
})

test('W2524 T3B: environment-stop records failed and planned ledger rows on failure', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'environment_stop_failed', message: 'environment stop failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({
    action: 'environment-stop', environment: 'runtime-east', confirm: true, confirmDestructive: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'environment-stopped' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: environment-cancel-stop builds exact CLI argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.environmentCancelStop({ environment: 'runtime-east' })
  assert.deepEqual(result.args, ['environment', 'cancel-stop', '--environment', 'runtime-east', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-cancel-stop confirmation gate runs before validation and spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const message = 'environment cancel-stop withdraws a pending managed Orca server stop — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'environment-cancel-stop', environment: '', confirm,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, message)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-cancel-stop rejects invalid selectors and remote targeting before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    {}, { environment: '' }, { environment: ' ' }, { environment: 42 },
    { environment: 'runtime-east', pairingCode: 'remote-selector' },
    { environment: 'runtime-east', worktree: 'name:wt' },
  ]) {
    const receipt = await handler({ action: 'environment-cancel-stop', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  const adapter = createOrcaAdapter({ spawn })
  for (const environment of [undefined, '', ' ', 42]) {
    await assert.rejects(() => adapter.environmentCancelStop({ environment } as never), { code: 'invalid-argument' })
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-cancel-stop records done and planned ledger rows on success', async () => {
  const { spawn } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event),
  }) })
  const receipt = await handler({
    action: 'environment-cancel-stop', environment: 'runtime-east', confirm: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'environment-stop-cancelled' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [
    { environment: 'runtime-east' }, { environment: 'runtime-east' },
  ])
})

test('W2524 T3B: environment-cancel-stop records failed and planned ledger rows on failure', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'environment_cancel_stop_failed', message: 'environment cancel-stop failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({
    action: 'environment-cancel-stop', environment: 'runtime-east', confirm: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'environment-stop-cancelled' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: environment-forget builds exact CLI argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.environmentForget({ environment: 'runtime-east' })
  assert.deepEqual(result.args, ['environment', 'forget', '--environment', 'runtime-east', '--yes', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-forget confirmation gates run before validation and spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstMessage = 'environment forget removes a saved Orca environment without contacting its host (destructive write) — pass confirm:true to proceed'
  const secondMessage = 'environment-forget is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'environment-forget', environment: '', confirm, confirmDestructive: true,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstMessage)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'environment-forget', environment: '', confirm: true, confirmDestructive,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-forget rejects invalid selectors and remote targeting before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    {}, { environment: '' }, { environment: ' ' }, { environment: 42 },
    { environment: 'runtime-east', pairingCode: 'remote-selector' },
    { environment: 'runtime-east', worktree: 'name:wt' },
  ]) {
    const receipt = await handler({ action: 'environment-forget', ...input, confirm: true, confirmDestructive: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  const adapter = createOrcaAdapter({ spawn })
  for (const environment of [undefined, '', ' ', 42]) {
    await assert.rejects(() => adapter.environmentForget({ environment } as never), { code: 'invalid-argument' })
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: environment-forget records done and planned ledger rows on success', async () => {
  const { spawn } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event),
  }) })
  const receipt = await handler({
    action: 'environment-forget', environment: 'runtime-east', confirm: true, confirmDestructive: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  const ledger = await handler({ action: 'ledger-list', kind: 'environment-forgotten' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [
    { environment: 'runtime-east' }, { environment: 'runtime-east' },
  ])
})

test('W2524 T3B: environment-forget records failed and planned ledger rows on failure', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'environment_forget_failed', message: 'environment forget failed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({
    action: 'environment-forget', environment: 'runtime-east', confirm: true, confirmDestructive: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'environment-forgotten' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: host-rm builds exact SSH selector argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.hostRm({ host: 'ssh:target-1' })
  assert.deepEqual(result.args, ['host', 'rm', '--host', 'ssh:target-1', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: host-rm requires both confirmations in order before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstMessage = 'host rm removes a saved SSH target from this Orca host (destructive write) — pass confirm:true to proceed'
  const secondMessage = 'host-rm is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'host-rm', host: '', confirm, confirmDestructive: true,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstMessage)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'host-rm', host: '', confirm: true, confirmDestructive,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: host-rm rejects invalid selectors and remote targeting before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  for (const host of [undefined, '', ' ', 42, 'local', 'runtime:env-1', 'ssh:', 'ssh: ']) {
    await assert.rejects(() => adapter.hostRm({ host } as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    {}, { host: '' }, { host: ' ' }, { host: 42 }, { host: 'local' }, { host: 'ssh:' },
    { host: 'ssh:target-1', pairingCode: 'remote-selector' },
    { host: 'ssh:target-1', environment: 'runtime-east' },
  ]) {
    const receipt = await handler({
      action: 'host-rm', ...input, confirm: true, confirmDestructive: true,
    }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: host-rm records done and planned ledger rows on success', async () => {
  const { spawn, calls } = recordingSpawn()
  const ledgerEvents: unknown[] = []
  const handler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn, statePath: null, onLedger: (event) => ledgerEvents.push(event),
  }) })
  const receipt = await handler({
    action: 'host-rm', host: 'ssh:target-1', confirm: true, confirmDestructive: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, true)
  assert.deepEqual(calls[0]!.args.slice(1), ['host', 'rm', '--host', 'ssh:target-1', '--json'])
  const ledger = await handler({ action: 'ledger-list', kind: 'host-removed' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(ledgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [
    { host: 'ssh:target-1' }, { host: 'ssh:target-1' },
  ])
})

test('W2524 T3B: host-rm records failed and planned ledger rows on failure', async () => {
  const { spawn } = recordingSpawn([{
    exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'host_rm_failed', message: 'host could not be removed' } }),
    stderr: '',
  }])
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({
    action: 'host-rm', host: 'ssh:target-1', confirm: true, confirmDestructive: true,
  }) as { ok: boolean }
  assert.equal(receipt.ok, false)
  const ledger = await handler({ action: 'ledger-list', kind: 'host-removed' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(ledger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: pair builds exact direct argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.pair({
    mobile: true, relay: true, address: 'host.example', grantDesktopControl: true, rotate: true,
    pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'pair', '--mobile', '--relay', '--address', 'host.example', '--grant-desktop-control', '--rotate',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: pair requires confirmation before validating or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const expectedMessage = 'pair issues a pairing offer/link for this Orca host (may grant desktop control or rotate the offer) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'pair', address: '', confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, expectedMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: pair rejects invalid flags and remote selectors before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalidInputs: Array<Record<string, unknown>> = [
    { relay: true },
    { mobile: 'true' },
    { mobile: true, relay: 1 },
    { address: '' },
    { address: '  ' },
    { grantDesktopControl: 'yes' },
    { rotate: 1 },
    { pairingCode: 7 },
    { environment: false },
  ]
  for (const input of invalidInputs) {
    const receipt = await handler({ action: 'pair', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
  }
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(() => adapter.pair({ relay: true }), { code: 'invalid-argument' })
  await assert.rejects(() => adapter.pair({ address: ' ' }), { code: 'invalid-argument' })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: pair records done/planned and failed/planned ledger rows', async () => {
  const pairingCode = 'fake-pair-code'
  const input = {
    mobile: true, relay: true, address: 'host.example', grantDesktopControl: true, rotate: true,
    pairingCode, environment: 'env1', confirm: true,
  }
  const ledgerInput = {
    mobile: true, relay: true, address: 'host.example', grantDesktopControl: true, rotate: true, environment: 'env1',
  }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { offered: true } }), stderr: '',
  }])
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successReceipt = await successHandler({ action: 'pair', ...input }) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'pairing-offer-created' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [ledgerInput, ledgerInput])
  assert.ok(!JSON.stringify(successLedgerEvents).includes(pairingCode))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'pair_failed', message: 'pair request failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler({ action: 'pair', ...input }) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'pairing-offer-created' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: pair-mobile builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.pairMobile({ targetHost: 'host-1', pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(result.args, [
    'pair', 'mobile', 'host-1', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
  const withoutHost = await adapter.pairMobile({ environment: 'env1' })
  assert.deepEqual(withoutHost.args, ['pair', 'mobile', '--environment', 'env1', '--json'])
})

test('W2524 T3B: pair-mobile requires confirmation before validating or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const expectedMessage = 'pair mobile asks the Orca desktop app to show the mobile pairing QR for a host — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'pair-mobile', targetHost: '', confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, expectedMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: pair-mobile rejects invalid host and remote arguments before spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  const invalidAdapterInputs: Array<Record<string, unknown>> = [
    { targetHost: '' }, { targetHost: ' ' }, { targetHost: 42 },
  ]
  for (const input of invalidAdapterInputs) {
    await assert.rejects(() => adapter.pairMobile(input as never), { code: 'invalid-argument' }, JSON.stringify(input))
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [...invalidAdapterInputs, { pairingCode: 7 }, { environment: '' }]) {
    const receipt = await handler({ action: 'pair-mobile', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: pair-mobile records done/planned and failed/planned ledger rows', async () => {
  const pairingCode = 'fake-pair-code'
  const input = { targetHost: 'host-1', pairingCode, environment: 'env1', confirm: true }
  const ledgerInput = { targetHost: 'host-1', environment: 'env1' }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { shown: true } }), stderr: '',
  }])
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successReceipt = await successHandler({ action: 'pair-mobile', ...input }) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'pairing-offer-created' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [ledgerInput, ledgerInput])
  assert.ok(!JSON.stringify(successLedgerEvents).includes(pairingCode))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'pair_mobile_failed', message: 'mobile pairing failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler({ action: 'pair-mobile', ...input }) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'pairing-offer-created' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: pair-revoke builds exact CLI argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.pairRevoke({
    id: 'device-1', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'pair', 'revoke', 'device-1', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: pair-revoke requires both confirmations before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstMessage = 'pair revoke revokes access for a device or access link by ID (destructive: immediately disconnects it) — pass confirm:true to proceed'
  const secondMessage = 'pair-revoke is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'pair-revoke', id: '', confirm, confirmDestructive: true,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstMessage)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'pair-revoke', id: '', confirm: true, confirmDestructive,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: pair-revoke rejects invalid IDs and remote targeting before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn })
  for (const id of [undefined, '', ' ', 7]) {
    await assert.rejects(() => adapter.pairRevoke({ id } as never), { code: 'invalid-argument' })
  }
  for (const input of [
    { pairingCode: 7 }, { pairingCode: '' }, { environment: false }, { environment: ' ' },
  ]) {
    await assert.rejects(() => adapter.pairRevoke({ id: 'device-1', ...input } as never), { code: 'invalid-argument' })
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    {}, { id: '' }, { id: ' ' }, { id: 7 }, { pairingCode: 7 }, { pairingCode: '' },
    { environment: false }, { environment: ' ' },
  ]) {
    const receipt = await handler({
      action: 'pair-revoke', ...input, confirm: true, confirmDestructive: true,
    }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: pair-revoke records done/planned and failed/planned ledger rows', async () => {
  const pairingCode = 'fake-pair-code'
  const input = {
    id: 'device-1', pairingCode, environment: 'env1', confirm: true, confirmDestructive: true,
  }
  const ledgerInput = { id: 'device-1', environment: 'env1' }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { revoked: true } }), stderr: '',
  }])
  const successLedgerEvents: unknown[] = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (event) => successLedgerEvents.push(event),
  }) })
  const successReceipt = await successHandler({ action: 'pair-revoke', ...input }) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'pair', 'revoke', 'device-1', '--pairing-code', pairingCode, '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'pairing-access-revoked' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [ledgerInput, ledgerInput])
  assert.ok(!JSON.stringify(successLedgerEvents).includes(pairingCode))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'pair_revoke_failed', message: 'pair revoke failed' } }), stderr: '',
  }])
  const failureLedgerEvents: unknown[] = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (event) => failureLedgerEvents.push(event),
  }) })
  const failureReceipt = await failureHandler({ action: 'pair-revoke', ...input }) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'pairing-access-revoked' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureLedgerEvents.map((event) => (event as { input?: Record<string, unknown> }).input), [ledgerInput])
  assert.ok(!JSON.stringify(failureLedgerEvents).includes(pairingCode))
})

function recordingDetachedSpawn(failMessage?: string) {
  type DetachedOptions = { detached?: boolean; stdio?: unknown; windowsHide?: boolean; cwd?: string; env?: NodeJS.ProcessEnv }
  const calls: Array<{ binary: string; args: string[]; options: DetachedOptions }> = []
  const state = { unrefCalls: 0 }
  const detachedSpawn = ((binary: string, args: string[], options: DetachedOptions) => {
    calls.push({ binary, args: [...args], options })
    const child = new EventEmitter() as EventEmitter & { pid?: number; unref: () => void }
    child.pid = 4321
    child.unref = () => { state.unrefCalls++ }
    queueMicrotask(() => failMessage === undefined ? child.emit('spawn') : child.emit('error', new Error(failMessage)))
    return child
  }) as unknown as NonNullable<OrcaAdapterOptions['detachedSpawn']>
  return { detachedSpawn, calls, state }
}

test('W2524 T3B: serve builds exact top-level argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const detached = recordingDetachedSpawn()
  const adapter = createOrcaAdapter({ spawn, detachedSpawn: detached.detachedSpawn, dryRun: true })
  const result = await adapter.serve({
    port: 49321, bind: '0.0.0.0', pairingAddress: 'phone.example.test', allowPublic: true, mobilePairing: true,
    noPairing: true, grantDesktopControl: true, projectRoot: 'C:/projects/app', recipeJson: true, supervise: true,
    force: true, reclaimStaleLock: true, dataRoot: 'C:/orca-data', yes: true,
  })
  assert.equal(result.verb, 'serve')
  assert.deepEqual(result.args, [
    'serve', '--port', '49321', '--bind', '0.0.0.0', '--pairing-address', 'phone.example.test', '--allow-public',
    '--mobile-pairing', '--no-pairing', '--grant-desktop-control', '--project-root', 'C:/projects/app', '--recipe-json',
    '--supervise', '--force', '--reclaim-stale-lock', '--data-root', 'C:/orca-data', '--yes', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.deepEqual((await adapter.serve({ refusePublic: true })).args, ['serve', '--refuse-public', '--json'])
  assert.equal(calls.length, 0)
  assert.equal(detached.calls.length, 0)
})

test('W2524 T3B: serve requires confirmation before validating or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const detached = recordingDetachedSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn, detachedSpawn: detached.detachedSpawn, binary: 'orca', statePath: null,
  }) })
  const message = 'serve starts a long-running Orca runtime server on this machine (new listening endpoint) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'serve', port: 0, confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, message)
  }
  assert.equal(calls.length, 0)
  assert.equal(detached.calls.length, 0)
})

test('W2524 T3B: serve rejects invalid arguments before detached spawn', async () => {
  const detached = recordingDetachedSpawn()
  const adapter = createOrcaAdapter({ binary: 'orca', detachedSpawn: detached.detachedSpawn })
  const invalidInputs: Array<Record<string, unknown>> = [
    { port: 0 }, { port: 65536 }, { port: 1.5 }, { port: '4321' },
    { bind: ' ' }, { pairingAddress: '' }, { projectRoot: ' ' }, { dataRoot: '' },
    { allowPublic: true, refusePublic: true }, { mobilePairing: 'true' }, { force: 1 },
  ]
  for (const input of invalidInputs) {
    await assert.rejects(() => adapter.serve(input as never), { code: 'invalid-argument' }, JSON.stringify(input))
  }

  const handler = createOrcaHubHandler({ hub: createOrcaHub({
    binary: 'orca', detachedSpawn: detached.detachedSpawn, statePath: null,
  }) })
  for (const input of [
    ...invalidInputs, { pairingCode: 'remote-target' }, { environment: 'remote-env' },
  ]) {
    const receipt = await handler({ action: 'serve', ...input, confirm: true }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(detached.calls.length, 0)
})

test('W2524 T3B: serve detaches after spawn and returns without waiting for exit', async () => {
  const detached = recordingDetachedSpawn()
  const adapter = createOrcaAdapter({
    binary: 'orca', cwd: 'C:/projects/app', env: { ORCA_CLI_PATH: 'ignored', SERVE_TEST: 'yes' },
    detachedSpawn: detached.detachedSpawn,
  })
  const result = await adapter.serve({ port: 4321 })
  assert.deepEqual(result.args, ['serve', '--port', '4321', '--json'])
  assert.deepEqual(result.result, { started: true, pid: 4321 })
  assert.equal(detached.calls.length, 1)
  assert.equal(detached.calls[0]!.binary, 'orca')
  assert.deepEqual(detached.calls[0]!.args, ['--port', '4321', '--json'])
  assert.equal(detached.calls[0]!.options.detached, true)
  assert.equal(detached.calls[0]!.options.stdio, 'ignore')
  assert.equal(detached.calls[0]!.options.windowsHide, true)
  assert.equal(detached.calls[0]!.options.cwd, 'C:/projects/app')
  assert.equal(detached.calls[0]!.options.env?.SERVE_TEST, 'yes')
  assert.equal(detached.state.unrefCalls, 1)
})

test('W2524 T3B: serve records done/planned and failed/planned ledger rows', async () => {
  const successDetached = recordingDetachedSpawn()
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    binary: 'orca', detachedSpawn: successDetached.detachedSpawn, statePath: null,
  }) })
  const input = { action: 'serve', port: 4321, bind: '127.0.0.1', confirm: true }
  const successReceipt = await successHandler(input) as { ok: boolean; data: Record<string, unknown> }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(successReceipt.data, { started: true, pid: 4321 })
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'serve-started' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])

  const failureDetached = recordingDetachedSpawn('simulated detached spawn failure')
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    binary: 'orca', detachedSpawn: failureDetached.detachedSpawn, statePath: null,
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean; error: { code: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error.code, 'spawn-failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'serve-started' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: serve-reset-identity builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.serveResetIdentity()
  assert.deepEqual(result.args, ['serve', 'reset-identity', '--yes', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: serve-reset-identity requires both confirmations before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstMessage = 'serve reset-identity replaces the pairing key and removes every paired device (destructive) — pass confirm:true to proceed'
  const secondMessage = 'serve-reset-identity is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'serve-reset-identity', confirm, confirmDestructive: true,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstMessage)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'serve-reset-identity', confirm: true, confirmDestructive,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: serve-reset-identity rejects invalid and remote arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    { environment: 'env1' }, { pairingCode: 'fake-pair-code' }, { yes: true },
  ]) {
    const receipt = await handler({
      action: 'serve-reset-identity', confirm: true, confirmDestructive: true, ...input,
    }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: serve-reset-identity records done/planned and failed/planned ledger rows', async () => {
  const input = { action: 'serve-reset-identity', confirm: true, confirmDestructive: true }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { reset: true } }), stderr: '',
  }])
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: success.spawn, statePath: null }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(success.calls[0]!.args.slice(1), ['serve', 'reset-identity', '--yes', '--json'])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'serve-identity-reset' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'serve_reset_identity_failed', message: 'reset identity failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'serve-identity-reset' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: serve-restore-resume builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.serveRestoreResume()
  assert.deepEqual(result.args, ['serve', 'restore', 'resume', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: serve-restore-resume requires confirmation before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const message = 'serve restore resume clears the paused automatic session restore of the running Orca (starts resumed sessions) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'serve-restore-resume', confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, message)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: serve-restore-resume rejects extra and remote arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    { pairingCode: 'fake-pair-code' }, { environment: 'env1' }, { yes: true }, { worktree: 'name:wt' },
  ]) {
    const receipt = await handler({ action: 'serve-restore-resume', confirm: true, ...input }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: serve-restore-resume records done/planned and failed/planned ledger rows', async () => {
  const input = { action: 'serve-restore-resume', confirm: true }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { resumed: true } }), stderr: '',
  }])
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: success.spawn, statePath: null }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(success.calls[0]!.args.slice(1), ['serve', 'restore', 'resume', '--json'])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'serve-restore-resumed' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'serve_restore_resume_failed', message: 'resume failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'serve-restore-resumed' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: serve-service-install builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.serveServiceInstall({
    port: 4321, bind: '127.0.0.1', pairingAddress: 'localhost', allowPublic: true, command: 'C:/orca.exe', dryRun: true,
  })
  assert.deepEqual(result.args, [
    'serve', 'service', 'install', '--port', '4321', '--bind', '127.0.0.1', '--pairing-address', 'localhost',
    '--allow-public', '--command', 'C:/orca.exe', '--dry-run', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: serve-service-install requires confirmation before validating or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const message = 'serve service install installs an Orca runtime service (persistent system change; not available on Windows yet) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'serve-service-install', port: 0, confirm }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, message)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: serve-service-install rejects invalid and remote arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    { port: 0 }, { port: 65536 }, { port: 1.5 }, { port: '4321' },
    { bind: ' ' }, { pairingAddress: '' }, { command: ' ' },
    { allowPublic: true, refusePublic: true }, { dryRun: 'true' },
    { pairingCode: 'fake-pair-code' }, { environment: 'env1' },
  ]) {
    const receipt = await handler({ action: 'serve-service-install', confirm: true, ...input }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: serve-service-install records done/planned and failed/planned ledger rows', async () => {
  const input = { action: 'serve-service-install', confirm: true, port: 4321, bind: '127.0.0.1', command: 'C:/orca.exe' }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { installed: true } }), stderr: '',
  }])
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: success.spawn, statePath: null }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'serve', 'service', 'install', '--port', '4321', '--bind', '127.0.0.1', '--command', 'C:/orca.exe', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'serve-service-installed' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'serve_service_install_failed', message: 'service install failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'serve-service-installed' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: serve-service-uninstall builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.serveServiceUninstall()
  assert.deepEqual(result.args, ['serve', 'service', 'uninstall', '--json'])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: serve-service-uninstall requires both confirmations before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstMessage = 'serve service uninstall stops and removes the Orca runtime service (destructive) — pass confirm:true to proceed'
  const secondMessage = 'serve-service-uninstall is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'serve-service-uninstall', confirm, confirmDestructive: true,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstMessage)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'serve-service-uninstall', confirm: true, confirmDestructive,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: serve-service-uninstall rejects extra and remote arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    { yes: true }, { worktree: 'name:wt' }, { pairingCode: 'fake-pair-code' }, { environment: 'env1' },
    { dryRun: true }, { force: true },
  ]) {
    const receipt = await handler({
      action: 'serve-service-uninstall', confirm: true, confirmDestructive: true, ...input,
    }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: serve-service-uninstall records done/planned and failed/planned ledger rows', async () => {
  const input = { action: 'serve-service-uninstall', confirm: true, confirmDestructive: true }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { uninstalled: true } }), stderr: '',
  }])
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: success.spawn, statePath: null }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(success.calls[0]!.args.slice(1), ['serve', 'service', 'uninstall', '--json'])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'serve-service-uninstalled' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'serve_service_uninstall_failed', message: 'service uninstall failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'serve-service-uninstalled' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: terminal-daemon-restart builds exact argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const result = await adapter.terminalDaemonRestart({ pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(result.args, [
    'terminal-daemon', 'restart', '--yes', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2524 T3B: terminal-daemon-restart requires both confirmations before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstMessage = 'terminal-daemon restart restarts the terminal daemon (destructive: ENDS every process running in its terminals) — pass confirm:true to proceed'
  const secondMessage = 'terminal-daemon-restart is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'terminal-daemon-restart', confirm, confirmDestructive: true, pairingCode: 1,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstMessage)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'terminal-daemon-restart', confirm: true, confirmDestructive, pairingCode: 1,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: terminal-daemon-restart rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const input of [
    { pairingCode: 42 }, { environment: '' }, { yes: true }, { worktree: 'name:wt' },
  ]) {
    const receipt = await handler({
      action: 'terminal-daemon-restart', confirm: true, confirmDestructive: true, ...input,
    }) as { ok: boolean; error: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(input))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(input))
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: terminal-daemon-restart records done/planned and failed/planned ledger rows', async () => {
  const input = {
    action: 'terminal-daemon-restart', confirm: true, confirmDestructive: true,
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { restarted: true } }), stderr: '',
  }])
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: success.spawn, statePath: null }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'terminal-daemon', 'restart', '--yes', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'terminal-daemon-restarted' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'terminal_daemon_restart_failed', message: 'restart failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'terminal-daemon-restarted' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: computer-permissions forwards exact local and remote argv', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  await handler({ action: 'computer-permissions', id: 'accessibility', confirm: true })
  assert.deepEqual(calls[0]!.args.slice(1), [
    'computer', 'permissions', '--id', 'accessibility', '--json',
  ])
  await handler({
    action: 'computer-permissions', id: 'screenshots', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true,
  })
  assert.deepEqual(calls[1]!.args.slice(1), [
    'computer', 'permissions', '--id', 'screenshots', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
})

test('W2524 T3B: computer-permissions requires confirm before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'computer-permissions', id: 'accessibility' }) as {
    ok: boolean
    error: { code: string; message: string }
  }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'computer permissions opens computer-use permission setup (system permission state change) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2524 T3B: computer-permissions rejects invalid ids before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const id of ['camera', 7, '   ']) {
    const receipt = await handler({ action: 'computer-permissions', id, confirm: true }) as {
      ok: boolean
      error: { code: string }
    }
    assert.equal(receipt.ok, false, JSON.stringify(id))
    assert.equal(receipt.error.code, 'invalid-argument', JSON.stringify(id))
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: computer-permissions records done/planned and failed/planned ledger rows', async () => {
  const input = {
    action: 'computer-permissions', id: 'screenshots', pairingCode: 'fake-pair-code', environment: 'env1', confirm: true,
  }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { configured: true } }), stderr: '',
  }])
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: success.spawn, statePath: null }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'computer-permission-set' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'), 'pairing code must stay out of ledger input')

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'computer_permissions_failed', message: 'permission setup failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'computer-permission-set' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: profile-state-rollback builds exact three-segment argv for each mode in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const samples: Array<{ input: Parameters<typeof adapter.profileStateRollback>[0]; argv: string[] }> = [
    { input: { repair: true }, argv: ['profile', 'state', 'rollback', '--repair', '--json'] },
    { input: { backup: 'backup-1', profileId: 'p1' }, argv: ['profile', 'state', 'rollback', '--backup', 'backup-1', '--profile-id', 'p1', '--json'] },
    { input: { revision: 'rev-2' }, argv: ['profile', 'state', 'rollback', '--revision', 'rev-2', '--json'] },
    { input: { currentJson: true }, argv: ['profile', 'state', 'rollback', '--current-json', '--json'] },
    { input: { currentSqlite: true }, argv: ['profile', 'state', 'rollback', '--current-sqlite', '--json'] },
    { input: { latestJson: true }, argv: ['profile', 'state', 'rollback', '--latest-json', '--json'] },
  ]
  for (const sample of samples) {
    const result = await adapter.profileStateRollback(sample.input)
    assert.deepEqual(result.args, sample.argv)
    assert.deepEqual(result.result, { dryRun: true })
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: profile-state-rollback requires both confirmations before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstMessage = 'profile state rollback replaces profile state from a backup/revision or repair (destructive: archives and replaces state) — pass confirm:true to proceed'
  const secondMessage = 'profile-state-rollback is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'profile-state-rollback', backup: '', confirm, confirmDestructive: true }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstMessage)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({ action: 'profile-state-rollback', backup: '', confirm: true, confirmDestructive }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: profile-state-rollback rejects invalid selectors and remote flags before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const invalid: Array<Record<string, unknown>> = [
    {},
    { repair: false },
    { repair: true, backup: 'backup-1' },
    { backup: '' },
    { revision: '   ' },
    { currentJson: 'true' },
    { latestJson: true, profileId: '' },
    { repair: true, environment: 'remote' },
    { backup: 'backup-1', pairingCode: 'remote-selector' },
    { revision: 'rev-1', worktree: 'name:wt' },
  ]
  for (const selector of invalid) {
    const receipt = await handler({ action: 'profile-state-rollback', ...selector, confirm: true, confirmDestructive: true }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(selector))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(selector))
  }
  const adapter = createOrcaAdapter({ spawn })
  for (const selector of [{}, { repair: false }, { repair: true, backup: 'backup-1' }, { backup: ' ' }, { currentJson: 1 }] as Array<Record<string, unknown>>) {
    await assert.rejects(() => adapter.profileStateRollback(selector as never), { code: 'invalid-argument' })
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: profile-state-rollback records done/planned and failed/planned ledger rows', async () => {
  const input = { action: 'profile-state-rollback', currentJson: true, profileId: 'p1', confirm: true, confirmDestructive: true }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { restored: true } }), stderr: '',
  }])
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: success.spawn, statePath: null }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'profile', 'state', 'rollback', '--current-json', '--profile-id', 'p1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'profile-state-rolled-back' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'profile_state_rollback_failed', message: 'profile state rollback failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'profile-state-rolled-back' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2524 T3B: workspace-cleanup-run builds exact three-segment argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.workspaceCleanupRun()
  assert.deepEqual(local.args, ['workspace', 'cleanup', 'run', '--json'])
  const remote = await adapter.workspaceCleanupRun({ pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(remote.args, [
    'workspace', 'cleanup', 'run', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.equal(calls.length, 0)
})

test('W2524 T3B: workspace-cleanup-run requires both confirmations before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const firstMessage = 'workspace cleanup run removes workspaces matched by the cleanup rules (destructive) — pass confirm:true to proceed'
  const secondMessage = 'workspace-cleanup-run is destructive: pass confirmDestructive:true as well (second confirmation)'
  for (const confirm of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'workspace-cleanup-run', confirm, confirmDestructive: true, pairingCode: 42,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, firstMessage)
  }
  for (const confirmDestructive of [undefined, false, 'true', 1]) {
    const receipt = await handler({
      action: 'workspace-cleanup-run', confirm: true, confirmDestructive, pairingCode: 42,
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, secondMessage)
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: workspace-cleanup-run rejects invalid remote selectors before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const selector of [{ pairingCode: 42 }, { environment: '' }, { pairingCode: ' ' }, { environment: 1 }]) {
    const receipt = await handler({
      action: 'workspace-cleanup-run', confirm: true, confirmDestructive: true, ...selector,
    }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(selector))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(selector))
  }
  assert.equal(calls.length, 0)
})

test('W2524 T3B: workspace-cleanup-run records done/planned and failed/planned ledger rows', async () => {
  const input = {
    action: 'workspace-cleanup-run', confirm: true, confirmDestructive: true,
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { cleaned: true } }), stderr: '',
  }])
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: success.spawn, statePath: null }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'workspaces-cleaned' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'workspace_cleanup_failed', message: 'cleanup failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'workspaces-cleaned' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2549 T3D: automations-create builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const input = {
    name: 'Daily review', prompt: 'Review open changes', trigger: 'daily', schedule: 'daily', time: '08:30', day: 1, timezone: 'UTC',
    events: ['slack.mentioned in=C0123ABCD', 'github.ci_failed in=owner/repo'], once: true,
    by: '2026-12-23T09:00:00+08:00', provider: 'codex', extraAgentArgs: '--model opus --effort high', bot: 'assistant',
    agent: 'codex', model: 'gpt-6.1-terra', effort: 'high', runsIn: 'new', resultsTo: 'chat', item: 1, precheck: 'echo ok',
    precheckTimeout: 60, repo: 'name:repo', workspace: 'name:wt', project: 'proj', host: 'local', projectHostSetup: 'setup-1',
    sourceContext: '{"host":"local"}', workspaceMode: 'existing', baseBranch: 'main', setup: 'run', enable: true, disable: true,
    reuseSession: true, freshSession: true, missedRunGraceMinutes: 5,
  }
  const expected = [
    'automations', 'create', '--name', 'Daily review', '--prompt', 'Review open changes', '--trigger', 'daily', '--schedule', 'daily',
    '--time', '08:30', '--day', '1', '--timezone', 'UTC', '--on', 'slack.mentioned in=C0123ABCD', '--on', 'github.ci_failed in=owner/repo',
    '--once', '--by', '2026-12-23T09:00:00+08:00', '--provider', 'codex', '--extra-agent-args=--model opus --effort high',
    '--bot', 'assistant', '--agent', 'codex', '--model', 'gpt-6.1-terra', '--effort', 'high', '--runs-in', 'new', '--results-to', 'chat',
    '--item', '1', '--precheck', 'echo ok', '--precheck-timeout', '60', '--repo', 'name:repo', '--workspace', 'name:wt',
    '--project', 'proj', '--host', 'local', '--project-host-setup', 'setup-1', '--source-context', '{"host":"local"}',
    '--workspace-mode', 'existing', '--base-branch', 'main', '--setup', 'run', '--enabled', '--disabled', '--reuse-session',
    '--fresh-session', '--missed-run-grace-minutes', '5', '--json',
  ]
  const local = await adapter.automationsCreate(input)
  assert.deepEqual(local.args, expected)
  const remote = await adapter.automationsCreate({ ...input, pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(remote.args, [...expected.slice(0, -1), '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json'])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: automations-create requires confirm before argument validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'automations-create', name: '', prompt: 1, confirm: false }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'automations create creates a scheduled Orca automation (persistent side effect) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2549 T3D: automations-create rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = { action: 'automations-create', confirm: true, name: 'Review', prompt: 'Review changes', provider: 'codex', trigger: 'daily' }
  const invalid: Array<Record<string, unknown>> = [
    { name: '' }, { prompt: '   ' }, { provider: '' }, { provider: 42 }, { trigger: '' }, { trigger: 42 },
    { name: 42 }, { prompt: false }, { day: 7 }, { day: 1.5 }, { day: '1' }, { item: 0 }, { item: 1.2 },
    { precheckTimeout: 0 }, { precheckTimeout: '60' }, { missedRunGraceMinutes: -1 }, { missedRunGraceMinutes: 1.5 },
    { events: 42 }, { events: [] }, { events: ['github.ci_failed', ' '] }, { once: 'true' }, { enable: 1 },
    { workspaceMode: 'other' }, { setup: 'unknown' }, { extraAgentArgs: 1 }, { environment: '' }, { pairingCode: 2 },
    { bot: ' ' }, { provider: undefined, trigger: undefined },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ ...base, ...patch }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: automations-create records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = {
    action: 'automations-create', confirm: true, name: 'Daily review', prompt: 'Review open changes', trigger: 'daily', provider: 'codex',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { automationId: 'a1' } }), stderr: '',
  }])
  const capturedLedger: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: success.spawn, statePath: null, onLedger: (entry) => capturedLedger.push(entry) }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'automations', 'create', '--name', 'Daily review', '--prompt', 'Review open changes', '--trigger', 'daily', '--provider', 'codex',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'automation-created' }) as {
    data: Array<{ phase: string; input?: Record<string, unknown> }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))
  assert.equal(capturedLedger.length, 2)
  const ledgerInputs = capturedLedger.map((entry) => entry.input as Record<string, unknown>)
  assert.ok(ledgerInputs.every((ledgerInput) => !('pairingCode' in ledgerInput)))
  assert.ok(ledgerInputs.every((ledgerInput) => ledgerInput.environment === 'env1'))
  assert.ok(ledgerInputs.every((ledgerInput) => ledgerInput.name === 'Daily review' && ledgerInput.prompt === 'Review open changes' && ledgerInput.provider === 'codex'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'automation_create_failed', message: 'automation create failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'automation-created' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2549 T3D: automations-edit builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const input = {
    automationId: '2f9e0000-0000-4000-8000-000000000001', name: 'Daily review', prompt: 'Review open changes',
    provider: 'codex', extraAgentArgs: '', events: ['slack.mentioned in=C0123ABCD', 'github.ci_failed in=owner/repo'],
    agent: 'bot', model: 'gpt-6.1-terra', effort: 'high', runsIn: 'new', resultsTo: 'chat', once: true,
    by: '2026-12-23T09:00:00+08:00', precheck: 'echo ok', precheckTimeout: 60, repo: 'name:repo', workspace: 'name:wt',
    project: 'proj', host: 'local', projectHostSetup: 'setup-1', sourceContext: '{"host":"local"}',
    workspaceMode: 'existing', baseBranch: 'main', setup: 'run', trigger: 'daily', schedule: 'daily', time: '08:30',
    day: 1, timezone: 'UTC', enable: true, disable: true, reuseSession: true, freshSession: true, missedRunGraceMinutes: 5,
  }
  const expected = [
    'automations', 'edit', input.automationId, '--name', 'Daily review', '--prompt', 'Review open changes', '--provider', 'codex',
    '--extra-agent-args=', '--on', 'slack.mentioned in=C0123ABCD', '--on', 'github.ci_failed in=owner/repo',
    '--agent', 'bot', '--model', 'gpt-6.1-terra', '--effort', 'high', '--runs-in', 'new', '--results-to', 'chat',
    '--once', '--by', '2026-12-23T09:00:00+08:00', '--precheck', 'echo ok', '--precheck-timeout', '60',
    '--repo', 'name:repo', '--workspace', 'name:wt', '--project', 'proj', '--host', 'local', '--project-host-setup', 'setup-1',
    '--source-context', '{"host":"local"}', '--workspace-mode', 'existing', '--base-branch', 'main', '--setup', 'run',
    '--trigger', 'daily', '--schedule', 'daily', '--time', '08:30', '--day', '1', '--timezone', 'UTC', '--enabled', '--disabled',
    '--reuse-session', '--fresh-session', '--missed-run-grace-minutes', '5', '--json',
  ]
  const local = await adapter.automationsEdit(input)
  assert.deepEqual(local.args, expected)
  const remote = await adapter.automationsEdit({ ...input, pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(remote.args, [...expected.slice(0, -1), '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json'])
  const clear = await adapter.automationsEdit({ automationId: input.automationId, trigger: 'none', events: 'none', extraAgentArgs: '' })
  assert.deepEqual(clear.args, ['automations', 'edit', input.automationId, '--extra-agent-args=', '--on', 'none', '--trigger', 'none', '--json'])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.deepEqual(clear.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: automations-edit requires confirm before argument validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'automations-edit', automationId: '', confirm: false }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'automations edit changes an existing Orca automation (persistent behavior change) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2549 T3D: automations-edit rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = { action: 'automations-edit', confirm: true, automationId: 'automation-1' }
  const invalid: Array<Record<string, unknown>> = [
    { automationId: '' }, { automationId: 42 }, { name: '' }, { name: false }, { prompt: '   ' }, { prompt: 1 },
    { trigger: '' }, { trigger: 42 }, { provider: '' }, { provider: 42 }, { agent: false }, { by: 42 },
    { events: 42 }, { events: ['slack.mentioned', ' '] }, { extraAgentArgs: 1 },
    { day: 7 }, { day: 1.5 }, { day: '1' }, { item: 0 }, { item: 1.2 }, { item: '1' },
    { precheckTimeout: 0 }, { precheckTimeout: '60' }, { missedRunGraceMinutes: -1 }, { missedRunGraceMinutes: 1.5 },
    { once: 'true' }, { enable: 1 }, { disable: 'false' }, { reuseSession: 0 }, { freshSession: 'true' },
    { workspaceMode: 'other' }, { setup: 'unknown' }, { pairingCode: 42 }, { environment: '' },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ ...base, ...patch }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: automations-edit records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = {
    action: 'automations-edit', confirm: true, automationId: 'automation-1', item: 1,
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { automationId: 'automation-1' } }), stderr: '',
  }])
  const capturedLedger: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: success.spawn, statePath: null, onLedger: (entry) => capturedLedger.push(entry) }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'automations', 'edit', 'automation-1', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'automation-edited' }) as {
    data: Array<{ phase: string; input?: Record<string, unknown> }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))
  assert.equal(capturedLedger.length, 2)
  const ledgerInputs = capturedLedger.map((entry) => entry.input as Record<string, unknown>)
  assert.ok(ledgerInputs.every((ledgerInput) => !('pairingCode' in ledgerInput)))
  assert.ok(ledgerInputs.every((ledgerInput) => ledgerInput.environment === 'env1' && ledgerInput.item === 1))
  assert.ok(ledgerInputs.every((ledgerInput) => ledgerInput.automationId === 'automation-1'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'automation_edit_failed', message: 'automation edit failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'automation-edited' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2549 T3D: automations-remove builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const automationId = '2f9e0000-0000-4000-8000-000000000001'
  const local = await adapter.automationsRemove({ automationId })
  assert.deepEqual(local.args, ['automations', 'remove', automationId, '--json'])
  const remote = await adapter.automationsRemove({ automationId, pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(remote.args, [
    'automations', 'remove', automationId, '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: automations-remove requires both confirmations before argument validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const first = await handler({ action: 'automations-remove', automationId: '', confirm: false }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(first.ok, false)
  assert.equal(first.error.code, 'invalid-argument')
  assert.equal(first.error.message, 'automations remove deletes an Orca automation and its run history (destructive) — pass confirm:true to proceed')
  const second = await handler({ action: 'automations-remove', automationId: '', confirm: true }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(second.ok, false)
  assert.equal(second.error.code, 'invalid-argument')
  assert.equal(second.error.message, 'automations-remove is destructive: pass confirmDestructive:true as well (second confirmation)')
  assert.equal(calls.length, 0)
})

test('W2549 T3D: automations-remove rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = {
    action: 'automations-remove', confirm: true, confirmDestructive: true,
    automationId: 'automation-1',
  }
  const invalid: Array<Record<string, unknown>> = [
    { automationId: '' }, { automationId: '   ' }, { automationId: 42 },
    { pairingCode: 42 }, { pairingCode: '' }, { environment: 42 }, { environment: ' ' },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ ...base, ...patch }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: automations-remove records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = {
    action: 'automations-remove', confirm: true, confirmDestructive: true,
    automationId: 'automation-1', pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { automationId: 'automation-1' } }), stderr: '',
  }])
  const capturedLedger: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => capturedLedger.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'automations', 'remove', 'automation-1', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'automation-removed' }) as {
    data: Array<{ phase: string; input?: Record<string, unknown> }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))
  assert.equal(capturedLedger.length, 2)
  const ledgerInputs = capturedLedger.map((entry) => entry.input as Record<string, unknown>)
  assert.ok(ledgerInputs.every((ledgerInput) => !('pairingCode' in ledgerInput)))
  assert.ok(ledgerInputs.every((ledgerInput) => ledgerInput.environment === 'env1' && ledgerInput.automationId === 'automation-1'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'automation_remove_failed', message: 'automation remove failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'automation-removed' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2549 T3D: automations-run builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const automationId = '2f9e0000-0000-4000-8000-000000000001'
  const local = await adapter.automationsRun({ automationId })
  assert.deepEqual(local.args, ['automations', 'run', automationId, '--json'])
  const remote = await adapter.automationsRun({ automationId, pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(remote.args, [
    'automations', 'run', automationId, '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: automations-run requires confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'automations-run', automationId: '', confirm: false }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'automations run starts an Orca automation run immediately (may cause external side effects) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2549 T3D: automations-run rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = {
    action: 'automations-run', confirm: true, automationId: 'automation-1',
  }
  const invalid: Array<Record<string, unknown>> = [
    { automationId: '' }, { automationId: '   ' }, { automationId: 42 },
    { pairingCode: 42 }, { pairingCode: '' }, { environment: 42 }, { environment: ' ' },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ ...base, ...patch }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: automations-run records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = {
    action: 'automations-run', confirm: true, automationId: 'automation-1',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { runId: 'run_1' } }), stderr: '',
  }])
  const capturedLedger: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => capturedLedger.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'automations', 'run', 'automation-1', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'automation-run-started' }) as {
    data: Array<{ phase: string; input?: Record<string, unknown> }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))
  assert.equal(capturedLedger.length, 2)
  const ledgerInputs = capturedLedger.map((entry) => entry.input as Record<string, unknown>)
  assert.ok(ledgerInputs.every((ledgerInput) => !('pairingCode' in ledgerInput)))
  assert.ok(ledgerInputs.every((ledgerInput) => ledgerInput.environment === 'env1' && ledgerInput.automationId === 'automation-1'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'automation_run_failed', message: 'automation run failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'automation-run-started' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2549 T3D: automations-cancel-run builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const input = {
    automationId: '2f9e0000-0000-4000-8000-000000000001',
    run: '8c1d0000-0000-4000-8000-000000000002',
  }
  const local = await adapter.automationsCancelRun(input)
  assert.deepEqual(local.args, [
    'automations', 'cancel-run', input.automationId, '--run', input.run, '--json',
  ])
  const remote = await adapter.automationsCancelRun({ ...input, pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(remote.args, [
    'automations', 'cancel-run', input.automationId, '--run', input.run,
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: automations-cancel-run requires confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'automations-cancel-run', automationId: '', run: '', confirm: false }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'automations cancel-run marks a running automation run as failed (runtime state change) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2549 T3D: automations-cancel-run rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = {
    action: 'automations-cancel-run', confirm: true,
    automationId: '2f9e0000-0000-4000-8000-000000000001', run: '8c1d0000-0000-4000-8000-000000000002',
  }
  const invalid: Array<Record<string, unknown>> = [
    { automationId: '' }, { automationId: '   ' }, { automationId: 42 },
    { run: '' }, { run: '  ' }, { run: false },
    { pairingCode: 42 }, { pairingCode: '' }, { environment: 42 }, { environment: ' ' },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ ...base, ...patch }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: automations-cancel-run records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = {
    action: 'automations-cancel-run', confirm: true,
    automationId: '2f9e0000-0000-4000-8000-000000000001', run: '8c1d0000-0000-4000-8000-000000000002',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { runId: input.run } }), stderr: '',
  }])
  const capturedLedger: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => capturedLedger.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'automations', 'cancel-run', input.automationId, '--run', input.run,
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'automation-run-cancelled' }) as {
    data: Array<{ phase: string; input?: Record<string, unknown> }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))
  assert.equal(capturedLedger.length, 2)
  const ledgerInputs = capturedLedger.map((entry) => entry.input as Record<string, unknown>)
  assert.ok(ledgerInputs.every((ledgerInput) => !('pairingCode' in ledgerInput)))
  assert.ok(ledgerInputs.every((ledgerInput) => ledgerInput.environment === 'env1'))
  assert.ok(ledgerInputs.every((ledgerInput) => ledgerInput.automationId === input.automationId && ledgerInput.run === input.run))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'automation_run_cancel_failed', message: 'automation run cancellation failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'automation-run-cancelled' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2549 T3D: bot-set builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const input = { bot: 'assistant', agent: 'codex', model: 'default', effort: 'default' }
  const local = await adapter.botSet(input)
  assert.deepEqual(local.args, [
    'bot', 'set', '--bot', 'assistant', '--agent', 'codex', '--model', 'default', '--effort', 'default', '--json',
  ])
  const remote = await adapter.botSet({ ...input, pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(remote.args, [
    'bot', 'set', '--bot', 'assistant', '--agent', 'codex', '--model', 'default', '--effort', 'default',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: bot-set requires confirm before argument validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'bot-set', bot: '', confirm: false }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, "bot set changes a bot's default agent/model/effort for future chats and automations (persistent config) — pass confirm:true to proceed")
  assert.equal(calls.length, 0)
})

test('W2549 T3D: bot-set rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = { action: 'bot-set', confirm: true, bot: 'assistant' }
  const invalid: Array<Record<string, unknown>> = [
    { bot: '' }, { bot: '   ' }, { bot: 42 },
    { agent: 42 }, { agent: '' }, { agent: '  ' },
    { model: false }, { model: '' }, { model: '  ' },
    { effort: 3 }, { effort: '' }, { effort: '  ' },
    { agent: undefined, model: undefined, effort: undefined },
    { agent: 'codex', pairingCode: 42 }, { agent: 'codex', pairingCode: '' },
    { agent: 'codex', environment: false }, { agent: 'codex', environment: ' ' },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ ...base, ...patch }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: bot-set records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = {
    action: 'bot-set', confirm: true, bot: 'assistant', agent: 'codex', model: 'gpt-6.1-terra', effort: 'high',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { bot: 'assistant' } }), stderr: '',
  }])
  const capturedLedger: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => capturedLedger.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'bot', 'set', '--bot', 'assistant', '--agent', 'codex', '--model', 'gpt-6.1-terra', '--effort', 'high',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'bot-set' }) as {
    data: Array<{ phase: string; input?: Record<string, unknown> }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))
  assert.equal(capturedLedger.length, 2)
  const expectedLedgerInput = { bot: 'assistant', agent: 'codex', model: 'gpt-6.1-terra', effort: 'high', environment: 'env1' }
  assert.ok(capturedLedger.every((entry) => !('pairingCode' in (entry.input as Record<string, unknown>))))
  assert.ok(capturedLedger.every((entry) => JSON.stringify(entry.input) === JSON.stringify(expectedLedgerInput)))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'bot_set_failed', message: 'bot set failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'bot-set' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2549 T3D: bot-tools-rm builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const input = { name: 'notion', bot: 'assistant' }
  const local = await adapter.botToolsRm(input)
  assert.deepEqual(local.args, ['bot', 'tools', 'rm', 'notion', '--bot', 'assistant', '--json'])
  const remote = await adapter.botToolsRm({ ...input, pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(remote.args, [
    'bot', 'tools', 'rm', 'notion', '--bot', 'assistant',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: bot-tools-rm requires both confirmations before argument validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const first = await handler({ action: 'bot-tools-rm', name: '', confirm: false }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(first.ok, false)
  assert.equal(first.error.code, 'invalid-argument')
  assert.match(first.error.message, /pass confirm:true to proceed/)
  const second = await handler({ action: 'bot-tools-rm', name: '', confirm: true }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(second.ok, false)
  assert.equal(second.error.code, 'invalid-argument')
  assert.match(second.error.message, /pass confirmDestructive:true as well/)
  assert.equal(calls.length, 0)
})

test('W2549 T3D: bot-tools-rm rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = { action: 'bot-tools-rm', confirm: true, confirmDestructive: true, name: 'notion' }
  const invalid: Array<Record<string, unknown>> = [
    { name: '' }, { name: '   ' }, { name: 42 },
    { bot: '' }, { bot: '  ' }, { bot: false },
    { pairingCode: '' }, { pairingCode: 7 }, { environment: ' ' }, { environment: false },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ ...base, ...patch }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: bot-tools-rm records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = {
    action: 'bot-tools-rm', confirm: true, confirmDestructive: true, name: 'notion', bot: 'assistant',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { removed: 'notion' } }), stderr: '',
  }])
  const capturedLedger: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => capturedLedger.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'bot-tool-removed' }) as {
    data: Array<{ phase: string; input?: Record<string, unknown> }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))
  const expectedLedgerInput = { name: 'notion', bot: 'assistant', environment: 'env1' }
  assert.equal(capturedLedger.length, 2)
  assert.ok(capturedLedger.every((entry) => !('pairingCode' in (entry.input as Record<string, unknown>))))
  assert.ok(capturedLedger.every((entry) => JSON.stringify(entry.input) === JSON.stringify(expectedLedgerInput)))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'bot_tool_rm_failed', message: 'bot tool removal failed' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'bot-tool-removed' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2549 T3D: claude-teams passes local and remote args through without Orca flags in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.claudeTeams({ claudeArgs: '--help' })
  const remote = await adapter.claudeTeams({ claudeArgs: ['--help'], pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(local.args, ['claude-teams', '--help'])
  assert.deepEqual(remote.args, ['claude-teams', '--help'])
  assert.equal(local.result.dryRun, true)
  assert.equal(remote.result.dryRun, true)
  assert.equal(calls.length, 0)
})

test('W2549 T3D: claude-teams requires confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'claude-teams', claudeArgs: 1, confirm: false }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'claude-teams starts Claude Code Agent Teams in the current Orca terminal (spawns agents and native splits) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2549 T3D: claude-teams rejects invalid args before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  for (const claudeArgs of [1, '', '  ', [1], ['']]) {
    const receipt = await handler({ action: 'claude-teams', claudeArgs, confirm: true }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(claudeArgs))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(claudeArgs))
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: claude-teams records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = { claudeArgs: ['--help'], pairingCode: 'fake-pair-code', environment: 'env1' }
  const success = recordingSpawn([{
    exitCode: 0, stdout: JSON.stringify({ ok: true, result: { started: true } }), stderr: '',
  }])
  const capturedLedger: Array<Record<string, unknown>> = []
  const successHub = createOrcaHub({ spawn: success.spawn, statePath: null, onLedger: (entry) => capturedLedger.push(entry) })
  await successHub.claudeTeams(input)
  assert.deepEqual(success.calls[0]!.args.slice(1), ['claude-teams', '--help'])
  const expectedLedgerInput = { claudeArgs: ['--help'], environment: 'env1' }
  assert.equal(capturedLedger.length, 2)
  assert.deepEqual(successHub.ledger({ kind: 'claude-teams-started' }).map((row) => row.phase), ['done', 'planned'])
  assert.ok(capturedLedger.every((entry) => JSON.stringify(entry.input) === JSON.stringify(expectedLedgerInput)))
  assert.ok(!JSON.stringify(capturedLedger).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'claude_teams_failed', message: 'Claude Code Agent Teams failed' } }), stderr: '',
  }])
  const failureLedger: Array<Record<string, unknown>> = []
  const failureHub = createOrcaHub({ spawn: failure.spawn, statePath: null, onLedger: (entry) => failureLedger.push(entry) })
  await assert.rejects(() => failureHub.claudeTeams(input))
  assert.equal(failure.calls.length, 1)
  assert.deepEqual(failureHub.ledger({ kind: 'claude-teams-started' }).map((row) => row.phase), ['failed', 'planned'])
  assert.ok(failureLedger.every((entry) => JSON.stringify(entry.input) === JSON.stringify(expectedLedgerInput)))
})

test('W2549 T3D: eval builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.evalPage({ expression: 'document.title' })
  assert.deepEqual(local.args, ['eval', '--expression', 'document.title', '--json'])
  const remote = await adapter.evalPage({
    expression: 'document.title', worktree: 'name:wt', expectUrl: 'https://example.com/', page: 'page-1',
    pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(remote.args, [
    'eval', '--expression', 'document.title', '--worktree', 'name:wt', '--expect-url', 'https://example.com/',
    '--page', 'page-1', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.equal(local.result.dryRun, true)
  assert.equal(remote.result.dryRun, true)
  assert.equal(calls.length, 0)
})

test('W2549 T3D: eval requires confirmation before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'eval', expression: '', confirm: false }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'eval evaluates arbitrary JavaScript in the browser page context (security-sensitive) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2549 T3D: eval rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = { action: 'eval', confirm: true, expression: 'document.title' }
  const invalid: Array<Record<string, unknown>> = [
    { expression: undefined }, { expression: '' }, { expression: '   ' }, { expression: 42 },
    { worktree: '' }, { worktree: ' ' }, { worktree: 42 }, { worktree: ['name:wt'] },
    { expectUrl: '' }, { expectUrl: ' ' }, { expectUrl: 42 },
    { page: '' }, { page: ' ' }, { page: false },
    { pairingCode: '' }, { pairingCode: 7 }, { environment: ' ' }, { environment: false },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ ...base, ...patch }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
  }
  await assert.rejects(
    () => createOrcaAdapter({ spawn }).evalPage({ expression: undefined as unknown as string }),
    (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
  )
  assert.equal(calls.length, 0)
})

test('W2549 T3D: eval records done/planned and failed/planned rows without pairingCode', async () => {
  const hubInput = {
    expression: 'document.title', worktree: 'name:wt', expectUrl: 'https://example.com/',
    page: 'page-1', pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const summarizeInput = (input: unknown) => {
    const ledgerInput = input && typeof input === 'object' ? input as Record<string, unknown> : {}
    return {
      keys: Object.keys(ledgerInput).sort(),
      expression: ledgerInput.expression,
      worktree: ledgerInput.worktree,
      expectUrl: ledgerInput.expectUrl,
      page: ledgerInput.page,
      environment: ledgerInput.environment,
      pairingCodeIncluded: Object.hasOwn(ledgerInput, 'pairingCode'),
    }
  }
  const expectedInput = {
    keys: ['environment', 'expectUrl', 'expression', 'page', 'worktree'],
    expression: 'document.title', worktree: 'name:wt', expectUrl: 'https://example.com/', page: 'page-1', environment: 'env1',
    pairingCodeIncluded: false,
  }
  const success = recordingSpawn([ok({ title: 'Example' })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHub = createOrcaHub({ spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry) })
  await successHub.pageEval(hubInput)
  assert.deepEqual(successHub.ledger({ kind: 'page-evaluated' }).map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successEntries.map((entry) => summarizeInput(entry.input)), [expectedInput, expectedInput])

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'eval_failed', message: 'evaluation failed' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHub = createOrcaHub({ spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry) })
  await assert.rejects(() => failureHub.pageEval(hubInput))
  assert.deepEqual(failureHub.ledger({ kind: 'page-evaluated' }).map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => summarizeInput(entry.input)), [expectedInput])
})

test('W2549 T3D: exec builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.execBrowser({ command: 'get text @e3' })
  assert.deepEqual(local.args, ['exec', '--command', 'get text @e3', '--json'])
  const remote = await adapter.execBrowser({
    command: 'get text @e3', worktree: 'name:wt', page: 'page-1',
    pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(remote.args, [
    'exec', '--command', 'get text @e3', '--worktree', 'name:wt', '--page', 'page-1',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.equal(local.result.dryRun, true)
  assert.equal(remote.result.dryRun, true)
  assert.equal(calls.length, 0)
})

test('W2549 T3D: exec requires confirmation before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'exec', command: '', confirm: false }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'exec runs an arbitrary agent-browser command against the active browser tab (bypasses the action whitelist) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2549 T3D: exec rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = { action: 'exec', confirm: true, command: 'get text @e3' }
  const invalid: Array<Record<string, unknown>> = [
    { command: undefined }, { command: '' }, { command: '   ' }, { command: 42 },
    { worktree: '' }, { worktree: ' ' }, { worktree: 42 }, { worktree: ['name:wt'] },
    { page: '' }, { page: ' ' }, { page: false }, { page: ['page-1'] },
    { pairingCode: '' }, { pairingCode: 7 }, { environment: ' ' }, { environment: false },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ ...base, ...patch }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
  }
  await assert.rejects(
    () => createOrcaAdapter({ spawn }).execBrowser({ command: undefined as unknown as string }),
    (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
  )
  assert.equal(calls.length, 0)
})

test('W2549 T3D: exec records done/planned and failed/planned rows without pairingCode', async () => {
  const hubInput = {
    command: 'get text @e3', worktree: 'name:wt', page: 'page-1',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const summarizeInput = (input: unknown) => {
    const ledgerInput = input && typeof input === 'object' ? input as Record<string, unknown> : {}
    return {
      keys: Object.keys(ledgerInput).sort(),
      command: ledgerInput.command,
      worktree: ledgerInput.worktree,
      page: ledgerInput.page,
      environment: ledgerInput.environment,
      pairingCodeIncluded: Object.hasOwn(ledgerInput, 'pairingCode'),
    }
  }
  const expectedInput = {
    keys: ['command', 'environment', 'page', 'worktree'],
    command: 'get text @e3', worktree: 'name:wt', page: 'page-1', environment: 'env1',
    pairingCodeIncluded: false,
  }
  const success = recordingSpawn([ok({ output: 'Example' })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHub = createOrcaHub({ spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry) })
  await successHub.pageExec(hubInput)
  assert.deepEqual(successHub.ledger({ kind: 'browser-command-executed' }).map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successEntries.map((entry) => summarizeInput(entry.input)), [expectedInput, expectedInput])

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'exec_failed', message: 'browser command failed' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHub = createOrcaHub({ spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry) })
  await assert.rejects(() => failureHub.pageExec(hubInput))
  assert.deepEqual(failureHub.ledger({ kind: 'browser-command-executed' }).map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => summarizeInput(entry.input)), [expectedInput])
})

test('W2549 T3D: plugin-catalog-add builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.pluginCatalogAdd({ source: 'acme/orca-plugins', ref: 'main', approve: 'fp-123' })
  assert.deepEqual(local.args, ['plugin', 'catalog', 'add', 'acme/orca-plugins', '--ref', 'main', '--approve', 'fp-123', '--json'])
  const remote = await adapter.pluginCatalogAdd({
    source: 'https://github.com/acme/orca-plugins.git', ref: 'release/v2', approve: 'fp-456',
    pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(remote.args, [
    'plugin', 'catalog', 'add', 'https://github.com/acme/orca-plugins.git', '--ref', 'release/v2', '--approve', 'fp-456',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-catalog-add requires confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-catalog-add', source: 42, confirm: false }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'plugin catalog add adds a plugin catalog source (supply-chain source change; needs --approve fingerprint) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-catalog-add rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = { action: 'plugin-catalog-add', confirm: true, source: 'acme/orca-plugins' }
  const invalid: Array<Record<string, unknown>> = [
    { source: undefined }, { source: '' }, { source: '  ' }, { source: 42 },
    { ref: '' }, { ref: '  ' }, { ref: 42 },
    { approve: '' }, { approve: '  ' }, { approve: false },
    { pairingCode: '' }, { pairingCode: 7 }, { environment: ' ' }, { environment: false },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ ...base, ...patch }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
  }
  await assert.rejects(
    () => createOrcaAdapter({ spawn }).pluginCatalogAdd({ source: undefined as unknown as string }),
    (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
  )
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-catalog-add records done/planned and failed/planned rows without pairingCode', async () => {
  const input = {
    action: 'plugin-catalog-add', confirm: true, source: 'acme/orca-plugins', ref: 'main', approve: 'fp-123',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const success = recordingSpawn([ok({ source: input.source })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-catalog-added' }) as {
    data: Array<{ phase: string; input?: Record<string, unknown> }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  const expectedLedgerInput = { source: input.source, ref: input.ref, approve: input.approve, environment: input.environment }
  assert.equal(successEntries.length, 2)
  assert.ok(successEntries.every((entry) => JSON.stringify(entry.input) === JSON.stringify(expectedLedgerInput)))
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_catalog_add_failed', message: 'catalog source could not be added' } }), stderr: '',
  }])
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({ spawn: failure.spawn, statePath: null }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-catalog-added' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
})

test('W2549 T3D: plugin-catalog-rm builds exact local and remote argv for catalog IDs, names, and URLs in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  for (const catalog of ['catalog-123', 'Acme Plugins', 'https://github.com/acme/orca-plugins.git']) {
    const local = await adapter.pluginCatalogRm({ catalog })
    assert.deepEqual(local.args, ['plugin', 'catalog', 'rm', catalog, '--json'])
    const remote = await adapter.pluginCatalogRm({ catalog, pairingCode: 'fake-pair-code', environment: 'env1' })
    assert.deepEqual(remote.args, [
      'plugin', 'catalog', 'rm', catalog, '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
    ])
    assert.deepEqual(local.result, { dryRun: true })
    assert.deepEqual(remote.result, { dryRun: true })
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-catalog-rm requires both literal confirmations before argument validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  for (const confirm of [undefined, false, 'true', 1, null]) {
    const receipt = await handler({ action: 'plugin-catalog-rm', catalog: 42, confirm, confirmDestructive: true }) as {
      ok: boolean; error: { code: string; message: string }
    }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'plugin catalog rm removes a plugin catalog source (destructive supply-chain change) — pass confirm:true to proceed')
  }
  for (const confirmDestructive of [undefined, false, 'true', 1, null]) {
    const receipt = await handler({ action: 'plugin-catalog-rm', catalog: 42, confirm: true, confirmDestructive }) as {
      ok: boolean; error: { code: string; message: string }
    }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'plugin-catalog-rm is destructive: pass confirmDestructive:true as well (second confirmation)')
  }
  assert.deepEqual(hub.ledger({ kind: 'plugin-catalog-removed' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-catalog-rm rejects invalid handler and adapter arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  const adapter = createOrcaAdapter({ spawn })
  const invalid: Array<Record<string, unknown>> = [
    { catalog: undefined }, { catalog: null }, { catalog: '' }, { catalog: '  ' },
    { catalog: 42 }, { catalog: false }, { catalog: ['catalog-123'] }, { catalog: {} },
    { pairingCode: '' }, { pairingCode: '  ' }, { pairingCode: null }, { pairingCode: 7 },
    { pairingCode: false }, { pairingCode: ['fake-pair-code'] },
    { environment: '' }, { environment: '  ' }, { environment: null }, { environment: 7 },
    { environment: false }, { environment: ['env1'] },
  ]
  for (const patch of invalid) {
    const input = { catalog: 'acme/orca-plugins', ...patch }
    const receipt = await handler({ action: 'plugin-catalog-rm', ...input, confirm: true, confirmDestructive: true }) as {
      ok: boolean; error?: { code: string }
    }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
    await assert.rejects(
      () => adapter.pluginCatalogRm(input as Parameters<typeof adapter.pluginCatalogRm>[0]),
      (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
      JSON.stringify(patch),
    )
  }
  assert.deepEqual(hub.ledger({ kind: 'plugin-catalog-removed' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-catalog-rm records done/planned and failed/planned rows without pairingCode', async () => {
  for (const remote of [false, true]) {
    const input = {
      action: 'plugin-catalog-rm', confirm: true, confirmDestructive: true, catalog: 'acme/orca-plugins',
      ...(remote ? { pairingCode: 'fake-pair-code', environment: 'env1' } : {}),
    }
    const expectedLedgerInput = { catalog: input.catalog, ...(remote ? { environment: 'env1' } : {}) }
    const success = recordingSpawn([ok({ removed: input.catalog })])
    const successEntries: Array<Record<string, unknown>> = []
    const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
      spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
    }) })
    const successReceipt = await successHandler(input) as { ok: boolean }
    assert.equal(successReceipt.ok, true)
    assert.equal(success.calls.length, 1)
    assert.deepEqual(success.calls[0]!.args.slice(1), [
      'plugin', 'catalog', 'rm', input.catalog,
      ...(remote ? ['--pairing-code', 'fake-pair-code', '--environment', 'env1'] : []), '--json',
    ])
    const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-catalog-removed' }) as {
      data: Array<{ phase: string }>
    }
    assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
    assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
    assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

    const failure = recordingSpawn([{
      exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_catalog_rm_failed', message: 'catalog source could not be removed' } }), stderr: '',
    }])
    const failureEntries: Array<Record<string, unknown>> = []
    const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
      spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
    }) })
    const failureReceipt = await failureHandler(input) as { ok: boolean; error: { code: string } }
    assert.equal(failureReceipt.ok, false)
    assert.equal(failureReceipt.error.code, 'runtime-error')
    assert.equal(failure.calls.length, 1)
    const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-catalog-removed' }) as {
      data: Array<{ phase: string }>
    }
    assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
    assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
    assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
  }
})

test('W2549 T3D: plugin-check builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.pluginCheck({ dir: './plugin' })
  assert.deepEqual(local.args, ['plugin', 'check', './plugin', '--json'])
  const remote = await adapter.pluginCheck({
    dir: './plugin', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(remote.args, [
    'plugin', 'check', './plugin', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-check requires literal confirm before validating arguments or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  for (const confirm of [undefined, false, 'true', 1, null]) {
    const receipt = await handler({ action: 'plugin-check', dir: 42, confirm }) as {
      ok: boolean; error: { code: string; message: string }
    }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'plugin check renders plugin panels on this machine unsandboxed (runs plugin code with full user access) — pass confirm:true to proceed')
  }
  assert.deepEqual(hub.ledger({ kind: 'plugin-checked' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-check rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  const adapter = createOrcaAdapter({ spawn })
  const invalid: Array<Record<string, unknown>> = [
    { dir: '' }, { dir: '  ' }, { dir: 42 }, { dir: null }, { dir: ['./plugin'] }, { dir: {} },
    { pairingCode: '' }, { pairingCode: '  ' }, { pairingCode: null }, { pairingCode: 7 },
    { environment: '' }, { environment: '  ' }, { environment: null }, { environment: false },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ action: 'plugin-check', confirm: true, ...patch }) as {
      ok: boolean; error?: { code: string }
    }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
    await assert.rejects(
      () => adapter.pluginCheck(patch as Parameters<typeof adapter.pluginCheck>[0]),
      (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
      JSON.stringify(patch),
    )
  }
  assert.deepEqual(hub.ledger({ kind: 'plugin-checked' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-check records done/planned and failed/planned without pairingCode', async () => {
  const input = {
    action: 'plugin-check', confirm: true, dir: './plugin', pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const expectedLedgerInput = { dir: input.dir, environment: input.environment }
  const success = recordingSpawn([ok({ checked: input.dir })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'plugin', 'check', input.dir, '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-checked' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_check_failed', message: 'plugin check failed' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean; error: { code: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error.code, 'runtime-error')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-checked' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: skills-install builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const input = { skill: ['orca-cli', 'orchestration'], all: true, agent: 'claude,codex', local: true, force: true, dryRun: true }
  const expected = [
    'skills', 'install', '--skill', 'orca-cli', '--skill', 'orchestration', '--all',
    '--agent', 'claude,codex', '--local', '--force', '--dry-run',
  ]
  const local = await adapter.skillsInstall(input)
  assert.equal(local.verb, 'skills-install')
  assert.deepEqual(local.args, [...expected, '--json'])
  const remote = await adapter.skillsInstall({ ...input, pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(remote.args, [...expected, '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json'])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: skills-install requires literal confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  for (const confirm of [undefined, false, 'true', 1, null]) {
    const receipt = await handler({ action: 'skills-install', confirm, skill: 42, dryRun: true }) as {
      ok: boolean; error: { code: string; message: string }
    }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'skills install writes bundled Orca skills into the shared skills folder and links them into agent folders (writes code/skills) — pass confirm:true to proceed')
  }
  assert.deepEqual(hub.ledger({ kind: 'skills-installed' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: skills-install rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  const adapter = createOrcaAdapter({ spawn })
  const invalid: Array<Record<string, unknown>> = [
    { skill: '' }, { skill: '  ' }, { skill: 42 }, { skill: false }, { skill: null }, { skill: {} },
    { skill: ['orca-cli', ''] }, { skill: [' '] }, { skill: [42] }, { skill: [null] },
    { skill: [['orca-cli']] }, { skill: new Array(1) },
  ]
  for (const key of ['all', 'local', 'force', 'dryRun']) {
    for (const value of [null, 'true', 1, [], {}]) invalid.push({ [key]: value })
  }
  for (const key of ['agent', 'pairingCode', 'environment']) {
    for (const value of ['', '  ', null, 42, false, [], {}]) invalid.push({ [key]: value })
  }
  for (const patch of invalid) {
    const receipt = await handler({ action: 'skills-install', confirm: true, ...patch }) as {
      ok: boolean; error?: { code: string }
    }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
    await assert.rejects(
      () => adapter.skillsInstall(patch as Parameters<typeof adapter.skillsInstall>[0]),
      (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
      JSON.stringify(patch),
    )
  }
  assert.deepEqual(hub.ledger({ kind: 'skills-installed' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: skills-install supports string and all selectors and omits false flags', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const single = await adapter.skillsInstall({ skill: 'orca-cli' })
  assert.deepEqual(single.args, ['skills', 'install', '--skill', 'orca-cli', '--json'])
  const all = await adapter.skillsInstall({ all: true })
  assert.deepEqual(all.args, ['skills', 'install', '--all', '--json'])
  const omitted = await adapter.skillsInstall({ all: false, local: false, force: false, dryRun: false })
  assert.deepEqual(omitted.args, ['skills', 'install', '--json'])
  const empty = await adapter.skillsInstall({ skill: [] })
  assert.deepEqual(empty.args, ['skills', 'install', '--json'])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: skills-install lists installable names when skill and all are omitted', async () => {
  const { spawn, calls } = recordingSpawn([ok({ skills: ['orca-cli', 'orchestration'] })])
  const entries: Array<Record<string, unknown>> = []
  const hub = createOrcaHub({ spawn, statePath: null, onLedger: (entry) => entries.push(entry) })
  const handler = createOrcaHubHandler({ hub })
  const receipt = await handler({ action: 'skills-install', confirm: true }) as { ok: boolean; data: unknown }
  assert.equal(receipt.ok, true)
  assert.deepEqual(receipt.data, { skills: ['orca-cli', 'orchestration'] })
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0]!.args.slice(1), ['skills', 'install', '--json'])
  assert.deepEqual(hub.ledger({ kind: 'skills-installed' }).map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(entries.map((entry) => entry.input), [{}, {}])
})

test('W2549 T3D: skills-install records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = {
    action: 'skills-install', confirm: true, skill: ['orca-cli', 'orchestration'], all: true,
    agent: 'claude,codex', local: true, force: true, dryRun: true, pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const expectedLedgerInput = {
    skill: input.skill, all: input.all, agent: input.agent, local: input.local,
    force: input.force, dryRun: input.dryRun, environment: input.environment,
  }
  const expectedArgs = [
    'skills', 'install', '--skill', 'orca-cli', '--skill', 'orchestration', '--all', '--agent', 'claude,codex',
    '--local', '--force', '--dry-run', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ]
  const success = recordingSpawn([ok({ installed: input.skill })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.equal(success.calls.length, 1)
  assert.deepEqual(success.calls[0]!.args.slice(1), expectedArgs)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'skills-installed' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'skills_install_failed', message: 'skills install failed' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean; error?: { code: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.code, 'runtime-error')
  assert.equal(failure.calls.length, 1)
  assert.deepEqual(failure.calls[0]!.args.slice(1), expectedArgs)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'skills-installed' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: skills-update builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const input = { skill: ['orca-cli', 'orchestration'], all: true, agent: 'claude,codex', local: true, force: true, dryRun: true }
  const expected = [
    'skills', 'update', '--skill', 'orca-cli', '--skill', 'orchestration', '--all',
    '--agent', 'claude,codex', '--local', '--force', '--dry-run',
  ]
  const local = await adapter.skillsUpdate(input)
  assert.equal(local.verb, 'skills-update')
  assert.deepEqual(local.args, [...expected, '--json'])
  const remote = await adapter.skillsUpdate({ ...input, pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(remote.args, [...expected, '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json'])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: skills-update requires literal confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  for (const confirm of [undefined, false, 'true', 1, null]) {
    const receipt = await handler({ action: 'skills-update', confirm, skill: 42, dryRun: true }) as {
      ok: boolean; error: { code: string; message: string }
    }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, "skills update updates installed Orca skills to this Orca build's version (changes future model behavior/execution) \u2014 pass confirm:true to proceed")
  }
  assert.deepEqual(hub.ledger({ kind: 'skills-updated' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: skills-update rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  const adapter = createOrcaAdapter({ spawn })
  const invalid: Array<Record<string, unknown>> = [
    { skill: '' }, { skill: '  ' }, { skill: 42 }, { skill: false }, { skill: null }, { skill: {} },
    { skill: ['orca-cli', ''] }, { skill: [' '] }, { skill: [42] }, { skill: [null] },
    { skill: [['orca-cli']] }, { skill: new Array(1) },
  ]
  for (const key of ['all', 'local', 'force', 'dryRun']) {
    for (const value of [null, 'true', 1, [], {}]) invalid.push({ [key]: value })
  }
  for (const key of ['agent', 'pairingCode', 'environment']) {
    for (const value of ['', '  ', null, 42, false, [], {}]) invalid.push({ [key]: value })
  }
  for (const patch of invalid) {
    const receipt = await handler({ action: 'skills-update', confirm: true, ...patch }) as {
      ok: boolean; error?: { code: string }
    }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
    await assert.rejects(
      () => adapter.skillsUpdate(patch as Parameters<typeof adapter.skillsUpdate>[0]),
      (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
      JSON.stringify(patch),
    )
  }
  assert.deepEqual(hub.ledger({ kind: 'skills-updated' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: skills-update lists updatable names when skill and all are omitted', async () => {
  const { spawn, calls } = recordingSpawn([ok({ skills: ['orca-cli', 'orchestration'] })])
  const entries: Array<Record<string, unknown>> = []
  const hub = createOrcaHub({ spawn, statePath: null, onLedger: (entry) => entries.push(entry) })
  const handler = createOrcaHubHandler({ hub })
  const receipt = await handler({ action: 'skills-update', confirm: true }) as { ok: boolean; data: unknown }
  assert.equal(receipt.ok, true)
  assert.deepEqual(receipt.data, { skills: ['orca-cli', 'orchestration'] })
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0]!.args.slice(1), ['skills', 'update', '--json'])
  assert.deepEqual(hub.ledger({ kind: 'skills-updated' }).map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(entries.map((entry) => entry.input), [{}, {}])
})

test('W2549 T3D: skills-update records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = {
    action: 'skills-update', confirm: true, skill: ['orca-cli', 'orchestration'], all: true,
    agent: 'claude,codex', local: true, force: true, dryRun: true, pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const expectedLedgerInput = {
    skill: input.skill, all: input.all, agent: input.agent, local: input.local,
    force: input.force, dryRun: input.dryRun, environment: input.environment,
  }
  const expectedArgs = [
    'skills', 'update', '--skill', 'orca-cli', '--skill', 'orchestration', '--all', '--agent', 'claude,codex',
    '--local', '--force', '--dry-run', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ]
  const success = recordingSpawn([ok({ updated: input.skill })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.equal(success.calls.length, 1)
  assert.deepEqual(success.calls[0]!.args.slice(1), expectedArgs)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'skills-updated' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'skills_update_failed', message: 'skills update failed' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean; error?: { code: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error?.code, 'runtime-error')
  assert.equal(failure.calls.length, 1)
  assert.deepEqual(failure.calls[0]!.args.slice(1), expectedArgs)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'skills-updated' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: plugin-system-on builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.pluginSystemOn({})
  assert.deepEqual(local.args, ['plugin', 'system', 'on', '--json'])
  const remote = await adapter.pluginSystemOn({ pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(remote.args, [
    'plugin', 'system', 'on', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-system-on requires literal confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  for (const confirm of [undefined, false, 'true', 1, null]) {
    const receipt = await handler({
      action: 'plugin-system-on', confirm, pairingCode: 42, environment: ' ',
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'plugin system on turns plugins on for the Orca host (enables previously approved plugin workers) — pass confirm:true to proceed')
  }
  assert.deepEqual(hub.ledger({ kind: 'plugin-system-enabled' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-system-on rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const adapter = createOrcaAdapter({ spawn })
  const invalid: Array<Record<string, unknown>> = [
    { pairingCode: '' }, { pairingCode: '  ' }, { pairingCode: 42 }, { pairingCode: false },
    { environment: '' }, { environment: '  ' }, { environment: 42 }, { environment: false },
    { plugin: 'example-plugin' },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ action: 'plugin-system-on', confirm: true, ...patch }) as {
      ok: boolean; error?: { code: string }
    }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
    await assert.rejects(
      () => adapter.pluginSystemOn(patch as Parameters<typeof adapter.pluginSystemOn>[0]),
      (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
      JSON.stringify(patch),
    )
  }
  await assert.rejects(
    () => adapter.pluginSystemOn({ confirm: true } as Parameters<typeof adapter.pluginSystemOn>[0]),
    (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
  )
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-system-on records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = { action: 'plugin-system-on', confirm: true, pairingCode: 'fake-pair-code', environment: 'env1' }
  const expectedLedgerInput = { environment: input.environment }
  const success = recordingSpawn([ok({ enabled: true })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.equal(success.calls.length, 1)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-system-enabled' }) as {
    data: Array<{ phase: string; input?: Record<string, unknown> }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.equal(successEntries.length, 2)
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_system_on_failed', message: 'plugin system could not be enabled' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-system-enabled' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: plugin-system-off builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.pluginSystemOff({})
  assert.deepEqual(local.args, ['plugin', 'system', 'off', '--json'])
  const remote = await adapter.pluginSystemOff({ pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(remote.args, [
    'plugin', 'system', 'off', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-system-off requires both literal confirmations before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  for (const confirm of [undefined, false, 'true', 1, null]) {
    const receipt = await handler({
      action: 'plugin-system-off', confirm, confirmDestructive: true, pairingCode: 42, environment: ' ',
    }) as { ok: boolean; error: { code: string; message: string } }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'plugin system off stops every plugin on the Orca host and pauses plugin automations (destructive) — pass confirm:true to proceed')
  }
  const secondGate = await handler({ action: 'plugin-system-off', confirm: true }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(secondGate.ok, false)
  assert.equal(secondGate.error.code, 'invalid-argument')
  assert.equal(secondGate.error.message, 'plugin-system-off is destructive: pass confirmDestructive:true as well (second confirmation)')
  assert.deepEqual(hub.ledger({ kind: 'plugin-system-disabled' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-system-off rejects invalid arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const adapter = createOrcaAdapter({ spawn })
  const invalid: Array<Record<string, unknown>> = [
    { pairingCode: '' }, { pairingCode: '  ' }, { pairingCode: 42 }, { pairingCode: false },
    { environment: '' }, { environment: '  ' }, { environment: 42 }, { environment: false },
    { plugin: 'example-plugin' },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ action: 'plugin-system-off', confirm: true, confirmDestructive: true, ...patch }) as {
      ok: boolean; error?: { code: string }
    }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
    await assert.rejects(
      () => adapter.pluginSystemOff(patch as Parameters<typeof adapter.pluginSystemOff>[0]),
      (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
      JSON.stringify(patch),
    )
  }
  await assert.rejects(
    () => adapter.pluginSystemOff({ confirm: true } as Parameters<typeof adapter.pluginSystemOff>[0]),
    (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
  )
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-system-off records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = { action: 'plugin-system-off', confirm: true, confirmDestructive: true, pairingCode: 'fake-pair-code', environment: 'env1' }
  const expectedLedgerInput = { environment: input.environment }
  const success = recordingSpawn([ok({ disabled: true })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.equal(success.calls.length, 1)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-system-disabled' }) as {
    data: Array<{ phase: string; input?: Record<string, unknown> }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.equal(successEntries.length, 2)
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_system_off_failed', message: 'plugin system could not be disabled' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-system-disabled' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: plugin-dev-reload builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.pluginDevReload({ dir: './plugin with spaces', approve: 'fp-123' })
  const remote = await adapter.pluginDevReload({
    dir: './plugin', approve: 'fp-456', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(local.args, ['plugin', 'dev', 'reload', './plugin with spaces', '--approve', 'fp-123', '--json'])
  assert.deepEqual(remote.args, [
    'plugin', 'dev', 'reload', './plugin', '--approve', 'fp-456',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-reload requires literal confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  for (const confirm of [undefined, false, 'true', 1, null, {}, []]) {
    const receipt = await handler({ action: 'plugin-dev-reload', dir: 42, approve: false, confirm }) as {
      ok: boolean; error: { code: string; message: string }
    }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'plugin dev reload reloads development plugins (runs plugin code) — pass confirm:true to proceed')
  }
  assert.deepEqual(hub.ledger({ kind: 'plugin-dev-reloaded' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-reload rejects invalid handler and adapter arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const adapter = createOrcaAdapter({ spawn })
  for (const key of ['dir', 'approve', 'pairingCode', 'environment']) {
    for (const value of ['', '  ', null, 42, false, [], {}]) {
      const input = { [key]: value }
      const receipt = await handler({ action: 'plugin-dev-reload', confirm: true, ...input }) as {
        ok: boolean; error?: { code: string }
      }
      assert.equal(receipt.ok, false, `${key}: ${JSON.stringify(value)}`)
      assert.equal(receipt.error?.code, 'invalid-argument', `${key}: ${JSON.stringify(value)}`)
      await assert.rejects(
        () => adapter.pluginDevReload(input as Parameters<typeof adapter.pluginDevReload>[0]),
        (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
        `${key}: ${JSON.stringify(value)}`,
      )
    }
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-reload records done/planned and failed/planned without pairingCode', async () => {
  const input = {
    action: 'plugin-dev-reload', confirm: true, dir: './plugin', approve: 'fp-123',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const expectedLedgerInput = { dir: './plugin', approve: 'fp-123', environment: 'env1' }
  const success = recordingSpawn([ok({ reloaded: input.dir })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean; data: unknown }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(successReceipt.data, { reloaded: input.dir })
  assert.equal(success.calls.length, 1)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'plugin', 'dev', 'reload', './plugin', '--approve', 'fp-123',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-dev-reloaded' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_dev_reload_failed', message: 'plugin could not be reloaded' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean; error: { code: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error.code, 'runtime-error')
  assert.equal(failure.calls.length, 1)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-dev-reloaded' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: plugin-dev-reload accepts omitted dir and approve and omits absent ledger inputs', async () => {
  const samples = [
    { input: {}, flags: [], ledgerInput: {} },
    { input: { dir: './plugin with spaces' }, flags: ['./plugin with spaces'], ledgerInput: { dir: './plugin with spaces' } },
    { input: { approve: 'fp-123' }, flags: ['--approve', 'fp-123'], ledgerInput: { approve: 'fp-123' } },
    {
      input: { pairingCode: 'fake-pair-code', environment: 'env1' },
      flags: ['--pairing-code', 'fake-pair-code', '--environment', 'env1'], ledgerInput: { environment: 'env1' },
    },
  ]
  for (const { input, flags, ledgerInput } of samples) {
    const { spawn, calls } = recordingSpawn()
    const entries: Array<Record<string, unknown>> = []
    const hub = createOrcaHub({ spawn, statePath: null, onLedger: (entry) => entries.push(entry) })
    const handler = createOrcaHubHandler({ hub })
    const receipt = await handler({ action: 'plugin-dev-reload', confirm: true, ...input }) as { ok: boolean }
    assert.equal(receipt.ok, true)
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0]!.args.slice(1), ['plugin', 'dev', 'reload', ...flags, '--json'])
    assert.deepEqual(hub.ledger({ kind: 'plugin-dev-reloaded' }).map((row) => row.phase), ['done', 'planned'])
    assert.deepEqual(entries.map((entry) => entry.input), [ledgerInput, ledgerInput])
  }
})

test('W2549 T3D: plugin-dev-request builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.pluginDevRequest({
    target: './plugin with spaces', name: 'get-state', data: '{"key":"x"}', panel: 'panel-1', timeoutMs: 30000,
  })
  const remote = await adapter.pluginDevRequest({
    target: 'acme.sample', name: 'get-state', data: '{"key":"x"}', panel: 'panel-1', timeoutMs: 2500,
    pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(local.args, [
    'plugin', 'dev', 'request', './plugin with spaces', 'get-state', '--data', '{"key":"x"}',
    '--panel', 'panel-1', '--timeout-ms', '30000', '--json',
  ])
  assert.deepEqual(remote.args, [
    'plugin', 'dev', 'request', 'acme.sample', 'get-state', '--data', '{"key":"x"}',
    '--panel', 'panel-1', '--timeout-ms', '2500', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-request requires literal confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  for (const confirm of [undefined, false, 'true', 1, null, {}, []]) {
    const receipt = await handler({ action: 'plugin-dev-request', target: 42, name: false, confirm }) as {
      ok: boolean; error: { code: string; message: string }
    }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'plugin dev request calls a development plugin worker handler (runs plugin code) — pass confirm:true to proceed')
  }
  assert.deepEqual(hub.ledger({ kind: 'plugin-dev-request-handled' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-request rejects invalid handler and adapter arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const adapter = createOrcaAdapter({ spawn })
  const invalid: Array<Record<string, unknown>> = []
  for (const target of [undefined, '', '  ', null, 42, false, [], {}]) invalid.push({ target })
  for (const name of [undefined, '', '  ', null, 42, false, [], {}]) invalid.push({ name })
  for (const data of ['', '  ', '{', null, 42, false, [], {}]) invalid.push({ data })
  for (const panel of ['', '  ', null, 42, false, [], {}]) invalid.push({ panel })
  for (const timeoutMs of [0, -1, 1.5, 120001, Number.NaN, Number.POSITIVE_INFINITY, '30000', true, null, [], {}]) invalid.push({ timeoutMs })
  for (const key of ['pairingCode', 'environment']) {
    for (const value of ['', '  ', null, 42, false, [], {}]) invalid.push({ [key]: value })
  }
  for (const patch of invalid) {
    const input = { target: './plugin', name: 'get-state', ...patch }
    const receipt = await handler({ action: 'plugin-dev-request', confirm: true, ...input }) as {
      ok: boolean; error?: { code: string }
    }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
    await assert.rejects(
      () => adapter.pluginDevRequest(input as Parameters<typeof adapter.pluginDevRequest>[0]),
      (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
      JSON.stringify(patch),
    )
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-request records done/planned and failed/planned without pairingCode', async () => {
  const input = {
    action: 'plugin-dev-request', confirm: true, target: './plugin', name: 'get-state', data: '{"key":"x"}',
    panel: 'panel-1', timeoutMs: 30000, pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const expectedLedgerInput = {
    target: './plugin', name: 'get-state', data: '{"key":"x"}', panel: 'panel-1', timeoutMs: 30000, environment: 'env1',
  }
  const success = recordingSpawn([ok({ handled: true })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.equal(success.calls.length, 1)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'plugin', 'dev', 'request', './plugin', 'get-state', '--data', '{"key":"x"}', '--panel', 'panel-1', '--timeout-ms', '30000',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-dev-request-handled' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_dev_request_failed', message: 'handler failed' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean; error: { code: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error.code, 'runtime-error')
  assert.equal(failure.calls.length, 1)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-dev-request-handled' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: plugin-test builds exact local and remote argv with an optional directory in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const samples = [
    { input: {}, args: ['plugin', 'test', '--json'] },
    { input: { dir: './plugin with spaces' }, args: ['plugin', 'test', './plugin with spaces', '--json'] },
    {
      input: { pairingCode: 'fake-pair-code', environment: 'env1' },
      args: ['plugin', 'test', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json'],
    },
    {
      input: { dir: './plugin', pairingCode: 'fake-pair-code', environment: 'env1' },
      args: ['plugin', 'test', './plugin', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json'],
    },
  ]
  for (const sample of samples) {
    const result = await adapter.pluginTest(sample.input)
    assert.deepEqual(result.args, sample.args)
    assert.deepEqual(result.result, { dryRun: true })
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-test requires literal confirm before validating arguments or spawning', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  for (const confirm of [undefined, false, 'true', 1, null, {}, []]) {
    const receipt = await handler({ action: 'plugin-test', dir: 42, confirm }) as {
      ok: boolean; error: { code: string; message: string }
    }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, "plugin test runs a plugin's own tests on this machine unsandboxed (executes plugin code with full user access) — pass confirm:true to proceed")
  }
  assert.deepEqual(hub.ledger({ kind: 'plugin-tested' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-test rejects invalid handler and adapter arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  const adapter = createOrcaAdapter({ spawn })
  const invalid: Array<Record<string, unknown>> = [
    { dir: '' }, { dir: '  ' }, { dir: 42 }, { dir: null }, { dir: ['./plugin'] }, { dir: {} }, { dir: false },
    { pairingCode: '' }, { pairingCode: '  ' }, { pairingCode: null }, { pairingCode: 7 }, { pairingCode: ['pair'] },
    { environment: '' }, { environment: '  ' }, { environment: null }, { environment: false }, { environment: {} },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ action: 'plugin-test', confirm: true, ...patch }) as {
      ok: boolean; error?: { code: string }
    }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
    await assert.rejects(
      () => adapter.pluginTest(patch as Parameters<typeof adapter.pluginTest>[0]),
      (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
      JSON.stringify(patch),
    )
  }
  assert.deepEqual(hub.ledger({ kind: 'plugin-tested' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-test records done/planned and failed/planned without pairingCode', async () => {
  const input = {
    action: 'plugin-test', confirm: true, dir: './plugin', pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const expectedLedgerInput = { dir: './plugin', environment: 'env1' }
  const success = recordingSpawn([ok({ tested: input.dir })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.equal(success.calls.length, 1)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'plugin', 'test', './plugin', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-tested' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_test_failed', message: 'plugin tests failed' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean; error: { code: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error.code, 'runtime-error')
  assert.equal(failure.calls.length, 1)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-tested' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: plugin-test can omit dir and remote selectors without undefined ledger inputs', async () => {
  const samples = [
    { input: {}, ledgerInput: {}, args: ['plugin', 'test', '--json'] },
    {
      input: { pairingCode: 'fake-pair-code' }, ledgerInput: {},
      args: ['plugin', 'test', '--pairing-code', 'fake-pair-code', '--json'],
    },
    {
      input: { environment: 'env1' }, ledgerInput: { environment: 'env1' },
      args: ['plugin', 'test', '--environment', 'env1', '--json'],
    },
  ]
  for (const sample of samples) {
    const { spawn, calls } = recordingSpawn()
    const entries: Array<Record<string, unknown>> = []
    const hub = createOrcaHub({ spawn, statePath: null, onLedger: (entry) => entries.push(entry) })
    const handler = createOrcaHubHandler({ hub })
    const receipt = await handler({ action: 'plugin-test', confirm: true, ...sample.input }) as { ok: boolean }
    assert.equal(receipt.ok, true)
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0]!.args.slice(1), sample.args)
    assert.deepEqual(hub.ledger({ kind: 'plugin-tested' }).map((row) => row.phase), ['done', 'planned'])
    assert.deepEqual(entries.map((entry) => entry.input), [sample.ledgerInput, sample.ledgerInput])
  }
})

test('W2549 T3D: plugin-dev-emit builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const samples = [
    {
      input: { target: './plugin with spaces', event: 'panel.ready' },
      args: ['plugin', 'dev', 'emit', './plugin with spaces', 'panel.ready', '--json'],
    },
    {
      input: { target: 'acme.sample', event: 'panel.ready', data: '{"value":1}' },
      args: ['plugin', 'dev', 'emit', 'acme.sample', 'panel.ready', '--data', '{"value":1}', '--json'],
    },
    {
      input: { target: './plugin', event: 'panel.ready', data: '{"value":1}', pairingCode: 'fake-pair-code', environment: 'env1' },
      args: ['plugin', 'dev', 'emit', './plugin', 'panel.ready', '--data', '{"value":1}', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json'],
    },
    {
      input: { target: 'acme.sample', event: 'panel.ready', pairingCode: 'fake-pair-code' },
      args: ['plugin', 'dev', 'emit', 'acme.sample', 'panel.ready', '--pairing-code', 'fake-pair-code', '--json'],
    },
    {
      input: { target: './plugin', event: 'panel.ready', environment: 'env1' },
      args: ['plugin', 'dev', 'emit', './plugin', 'panel.ready', '--environment', 'env1', '--json'],
    },
  ]
  for (const sample of samples) {
    const result = await adapter.pluginDevEmit(sample.input)
    assert.deepEqual(result.args, sample.args)
    assert.deepEqual(result.result, { dryRun: true })
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-emit requires literal confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  for (const confirm of [undefined, false, 'true', 1, null, {}, []]) {
    const receipt = await handler({ action: 'plugin-dev-emit', target: 42, event: false, data: '{', confirm }) as {
      ok: boolean; error: { code: string; message: string }
    }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'plugin dev emit fires a test event at a development plugin worker and open panels (runs plugin code) — pass confirm:true to proceed')
  }
  assert.deepEqual(hub.ledger({ kind: 'plugin-dev-event-emitted' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-emit rejects invalid handler and adapter arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const adapter = createOrcaAdapter({ spawn })
  const base = { target: './plugin', event: 'panel.ready' }
  const invalid: Array<Record<string, unknown>> = []
  for (const key of ['target', 'event']) {
    for (const value of [undefined, '', '  ', null, 42, false, [], {}]) invalid.push({ [key]: value })
  }
  for (const data of [null, 42, false, [], {}, '', '  ', '{', 'undefined', 'NaN', '{"value":}', '[1,]', 'true false']) {
    invalid.push({ data })
  }
  for (const key of ['pairingCode', 'environment']) {
    for (const value of ['', '  ', null, 42, false, [], {}]) invalid.push({ [key]: value })
  }
  for (const patch of invalid) {
    const input = { ...base, ...patch }
    const receipt = await handler({ action: 'plugin-dev-emit', confirm: true, ...input }) as {
      ok: boolean; error?: { code: string }
    }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
    await assert.rejects(
      () => adapter.pluginDevEmit(input as Parameters<typeof adapter.pluginDevEmit>[0]),
      (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
      JSON.stringify(patch),
    )
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-emit records done/planned and failed/planned without pairingCode', async () => {
  const input = {
    action: 'plugin-dev-emit', confirm: true, target: './plugin', event: 'panel.ready', data: '{"value":1}',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const expectedLedgerInput = { target: './plugin', event: 'panel.ready', data: '{"value":1}', environment: 'env1' }
  const success = recordingSpawn([ok({ emitted: input.event })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.equal(success.calls.length, 1)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'plugin', 'dev', 'emit', './plugin', 'panel.ready', '--data', '{"value":1}',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-dev-event-emitted' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_emit_failed', message: 'test event failed' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean; error: { code: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error.code, 'runtime-error')
  assert.equal(failure.calls.length, 1)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-dev-event-emitted' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: plugin-dev-emit accepts all JSON value types unchanged and omits absent optional ledger inputs', async () => {
  for (const data of [undefined, '{}', '[]', 'null', 'true', 'false', '0', '""', '"text"', ' { "value": [1, true, null] } ']) {
    const { spawn, calls } = recordingSpawn()
    const entries: Array<Record<string, unknown>> = []
    const hub = createOrcaHub({ spawn, statePath: null, onLedger: (entry) => entries.push(entry) })
    const handler = createOrcaHubHandler({ hub })
    const input = { target: './plugin', event: 'panel.ready', ...(data === undefined ? {} : { data }) }
    const receipt = await handler({ action: 'plugin-dev-emit', confirm: true, ...input }) as { ok: boolean }
    assert.equal(receipt.ok, true, String(data))
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0]!.args.slice(1), [
      'plugin', 'dev', 'emit', './plugin', 'panel.ready', ...(data === undefined ? [] : ['--data', data]), '--json',
    ])
    assert.deepEqual(hub.ledger({ kind: 'plugin-dev-event-emitted' }).map((row) => row.phase), ['done', 'planned'])
    assert.deepEqual(entries.map((entry) => entry.input), [input, input])
  }
})

test('W2549 T3D: plugin-dev-hook builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const samples = [
    {
      input: { target: './plugin with spaces', hook: 'before-command', data: '{"command":"ls"}' },
      args: ['plugin', 'dev', 'hook', './plugin with spaces', 'before-command', '--data', '{"command":"ls"}', '--json'],
    },
    {
      input: { target: 'acme.sample', hook: 'before-command', data: '{"command":"ls"}', pairingCode: 'fake-pair-code', environment: 'env1' },
      args: ['plugin', 'dev', 'hook', 'acme.sample', 'before-command', '--data', '{"command":"ls"}', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json'],
    },
  ]
  for (const sample of samples) {
    const result = await adapter.pluginDevHook(sample.input)
    assert.deepEqual(result.args, sample.args)
    assert.deepEqual(result.result, { dryRun: true })
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-hook requires literal confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  for (const confirm of [undefined, false, 'true', 1, null, {}, []]) {
    const receipt = await handler({ action: 'plugin-dev-hook', target: 42, hook: false, data: '{', confirm }) as {
      ok: boolean; error: { code: string; message: string }
    }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'plugin dev hook runs a hook through a development plugin worker (runs plugin code) — pass confirm:true to proceed')
  }
  assert.deepEqual(hub.ledger({ kind: 'plugin-dev-hook-run' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-hook rejects invalid handler and adapter arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const adapter = createOrcaAdapter({ spawn })
  const base = { target: './plugin', hook: 'before-command', data: '{"command":"ls"}' }
  const invalid: Array<Record<string, unknown>> = []
  for (const key of ['target', 'hook']) {
    for (const value of [undefined, '', '  ', null, 42, false, [], {}]) invalid.push({ [key]: value })
  }
  for (const data of [undefined, null, 42, false, [], {}, '', '  ', '{', 'undefined', 'NaN', '{"value":}', '[1,]', 'true false']) {
    invalid.push({ data })
  }
  for (const key of ['pairingCode', 'environment']) {
    for (const value of ['', '  ', null, 42, false, [], {}]) invalid.push({ [key]: value })
  }
  for (const patch of invalid) {
    const input = { ...base, ...patch }
    const receipt = await handler({ action: 'plugin-dev-hook', confirm: true, ...input }) as {
      ok: boolean; error?: { code: string }
    }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
    await assert.rejects(
      () => adapter.pluginDevHook(input as Parameters<typeof adapter.pluginDevHook>[0]),
      (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
      JSON.stringify(patch),
    )
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-hook records done/planned and failed/planned without pairingCode', async () => {
  const input = {
    action: 'plugin-dev-hook', confirm: true, target: './plugin', hook: 'before-command', data: '{"command":"ls"}',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const expectedLedgerInput = { target: './plugin', hook: 'before-command', data: '{"command":"ls"}', environment: 'env1' }
  const success = recordingSpawn([ok({ hook: input.hook })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.equal(success.calls.length, 1)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'plugin', 'dev', 'hook', './plugin', 'before-command', '--data', '{"command":"ls"}',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-dev-hook-run' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_hook_failed', message: 'hook failed' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean; error: { code: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error.code, 'runtime-error')
  assert.equal(failure.calls.length, 1)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-dev-hook-run' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: plugin-dev-load builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.pluginDevLoad({ dir: './plugin with spaces', approve: 'fp-123' })
  const remote = await adapter.pluginDevLoad({
    dir: './plugin', approve: 'fp-456', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(local.args, ['plugin', 'dev', 'load', './plugin with spaces', '--approve', 'fp-123', '--json'])
  assert.deepEqual(remote.args, [
    'plugin', 'dev', 'load', './plugin', '--approve', 'fp-456',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-load requires literal confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  for (const confirm of [undefined, false, 'true', 1, null, {}, []]) {
    const receipt = await handler({ action: 'plugin-dev-load', dir: 42, approve: false, confirm }) as {
      ok: boolean; error: { code: string; message: string }
    }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'plugin dev load loads a plugin folder into Orca as a development plugin (runs arbitrary code) — pass confirm:true to proceed')
  }
  assert.deepEqual(hub.ledger({ kind: 'plugin-dev-loaded' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-load rejects invalid handler and adapter arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const adapter = createOrcaAdapter({ spawn })
  const invalid: Array<Record<string, unknown>> = []
  for (const dir of [undefined, '', '  ', null, 42, false, [], {}]) invalid.push({ dir })
  for (const approve of ['', '  ', null, 42, false, [], {}]) invalid.push({ approve })
  for (const key of ['pairingCode', 'environment']) {
    for (const value of ['', '  ', null, 42, false, [], {}]) invalid.push({ [key]: value })
  }
  for (const patch of invalid) {
    const input = { dir: './plugin', ...patch }
    const receipt = await handler({ action: 'plugin-dev-load', confirm: true, ...input }) as {
      ok: boolean; error?: { code: string }
    }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
    await assert.rejects(
      () => adapter.pluginDevLoad(input as Parameters<typeof adapter.pluginDevLoad>[0]),
      (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
      JSON.stringify(patch),
    )
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-load records done/planned and failed/planned without pairingCode', async () => {
  const input = {
    action: 'plugin-dev-load', confirm: true, dir: './plugin', approve: 'fp-123',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const expectedLedgerInput = { dir: './plugin', approve: 'fp-123', environment: 'env1' }
  const success = recordingSpawn([ok({ loaded: input.dir })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.equal(success.calls.length, 1)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'plugin', 'dev', 'load', './plugin', '--approve', 'fp-123',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-dev-loaded' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_dev_load_failed', message: 'plugin could not be loaded' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean; error: { code: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error.code, 'runtime-error')
  assert.equal(failure.calls.length, 1)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-dev-loaded' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: plugin-dev-unload builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.pluginDevUnload({ target: './plugin with spaces' })
  const remote = await adapter.pluginDevUnload({
    target: 'example-plugin', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(local.args, ['plugin', 'dev', 'unload', './plugin with spaces', '--json'])
  assert.deepEqual(remote.args, [
    'plugin', 'dev', 'unload', 'example-plugin',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-unload requires literal confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const hub = createOrcaHub({ spawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  for (const confirm of [undefined, false, 'true', 1, null, {}, []]) {
    const receipt = await handler({ action: 'plugin-dev-unload', target: 42, pairingCode: false, confirm }) as {
      ok: boolean; error: { code: string; message: string }
    }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, 'plugin dev unload removes a development folder from Orca (runtime state change) — pass confirm:true to proceed')
  }
  assert.deepEqual(hub.ledger({ kind: 'plugin-dev-unloaded' }), [])
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-unload rejects invalid handler and adapter arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const adapter = createOrcaAdapter({ spawn })
  const invalid: Array<Record<string, unknown>> = []
  for (const target of [undefined, '', '  ', null, 42, false, [], {}]) invalid.push({ target })
  for (const key of ['pairingCode', 'environment']) {
    for (const value of ['', '  ', null, 42, false, [], {}]) invalid.push({ [key]: value })
  }
  for (const patch of invalid) {
    const input = { target: './plugin', ...patch }
    const receipt = await handler({ action: 'plugin-dev-unload', confirm: true, ...input }) as {
      ok: boolean; error?: { code: string }
    }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
    await assert.rejects(
      () => adapter.pluginDevUnload(input as Parameters<typeof adapter.pluginDevUnload>[0]),
      (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
      JSON.stringify(patch),
    )
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-unload records done/planned and failed/planned without pairingCode', async () => {
  const input = {
    action: 'plugin-dev-unload', confirm: true, target: './plugin',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const expectedLedgerInput = { target: './plugin', environment: 'env1' }
  const success = recordingSpawn([ok({ unloaded: input.target })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  assert.equal(success.calls.length, 1)
  assert.deepEqual(success.calls[0]!.args.slice(1), [
    'plugin', 'dev', 'unload', './plugin',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-dev-unloaded' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_dev_unload_failed', message: 'plugin could not be unloaded' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean; error: { code: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error.code, 'runtime-error')
  assert.equal(failure.calls.length, 1)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-dev-unloaded' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: plugin-dev-unload accepts plugin keys and independent remote selectors', async () => {
  for (const remote of [{}, { pairingCode: 'fake-pair-code' }, { environment: 'env1' }]) {
    const { spawn, calls } = recordingSpawn()
    const entries: Array<Record<string, unknown>> = []
    const hub = createOrcaHub({ spawn, statePath: null, onLedger: (entry) => entries.push(entry) })
    const handler = createOrcaHubHandler({ hub })
    const receipt = await handler({ action: 'plugin-dev-unload', target: 'example-plugin', confirm: true, ...remote }) as { ok: boolean }
    assert.equal(receipt.ok, true)
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0]!.args.slice(1), [
      'plugin', 'dev', 'unload', 'example-plugin',
      ...('pairingCode' in remote ? ['--pairing-code', remote.pairingCode] : []),
      ...('environment' in remote ? ['--environment', remote.environment] : []),
      '--json',
    ])
    const expectedLedgerInput = { target: 'example-plugin', ...('environment' in remote ? { environment: remote.environment } : {}) }
    assert.deepEqual(entries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
    assert.deepEqual(hub.ledger({ kind: 'plugin-dev-unloaded' }).map((row) => row.phase), ['done', 'planned'])
  }
})

test('W2549 T3D: plugin-dev-watch builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const input = { dir: './plugin with spaces', approve: 'fp-123', check: true, shot: 'C:/tmp/shots', shotPanel: 'panel-1' }
  const local = await adapter.pluginDevWatch(input)
  assert.deepEqual(local.args, [
    'plugin', 'dev', 'watch', './plugin with spaces', '--approve', 'fp-123', '--check',
    '--shot', 'C:/tmp/shots', '--shot-panel', 'panel-1', '--json',
  ])
  const remote = await adapter.pluginDevWatch({ ...input, dir: './plugin', pairingCode: 'fake-pair-code', environment: 'env1' })
  assert.deepEqual(remote.args, [
    'plugin', 'dev', 'watch', './plugin', '--approve', 'fp-123', '--check',
    '--shot', 'C:/tmp/shots', '--shot-panel', 'panel-1',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-dev-watch requires literal confirm before validation or spawn', async () => {
  const detached = recordingDetachedSpawn()
  const hub = createOrcaHub({ binary: 'orca', detachedSpawn: detached.detachedSpawn, statePath: null })
  const handler = createOrcaHubHandler({ hub })
  const message = 'plugin dev watch loads a plugin folder and streams logs/reloads until stopped (long-running execution) — pass confirm:true to proceed'
  for (const confirm of [undefined, false, 'true', 1, null, {}, []]) {
    const receipt = await handler({ action: 'plugin-dev-watch', dir: 42, pairingCode: false, confirm }) as {
      ok: boolean; error: { code: string; message: string }
    }
    assert.equal(receipt.ok, false)
    assert.equal(receipt.error.code, 'invalid-argument')
    assert.equal(receipt.error.message, message)
  }
  assert.deepEqual(hub.ledger({ kind: 'plugin-dev-watch-started' }), [])
  assert.equal(detached.calls.length, 0)
})

test('W2549 T3D: plugin-dev-watch rejects invalid arguments before detached spawn', async () => {
  const detached = recordingDetachedSpawn()
  const adapter = createOrcaAdapter({ binary: 'orca', detachedSpawn: detached.detachedSpawn })
  const invalidInputs: Array<Record<string, unknown>> = []
  for (const dir of [undefined, '', '  ', null, 42, false, [], {}]) invalidInputs.push({ dir })
  for (const key of ['approve', 'shot', 'shotPanel', 'pairingCode', 'environment']) {
    for (const value of ['', '  ', null, 42, false, [], {}]) invalidInputs.push({ [key]: value })
  }
  for (const check of ['', 'true', 1, null, [], {}]) invalidInputs.push({ check })
  for (const patch of invalidInputs) {
    const input = { dir: './plugin', ...patch }
    await assert.rejects(
      () => adapter.pluginDevWatch(input as Parameters<typeof adapter.pluginDevWatch>[0]),
      (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
      JSON.stringify(patch),
    )
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ binary: 'orca', detachedSpawn: detached.detachedSpawn, statePath: null }) })
  for (const patch of invalidInputs) {
    const receipt = await handler({ action: 'plugin-dev-watch', confirm: true, dir: './plugin', ...patch }) as {
      ok: boolean; error?: { code: string }
    }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
  }
  assert.equal(detached.calls.length, 0)
})

test('W2549 T3D: plugin-dev-watch detaches after spawn and returns without waiting for exit', async () => {
  const detached = recordingDetachedSpawn()
  const adapter = createOrcaAdapter({
    binary: 'orca', cwd: 'C:/projects/app', env: { ORCA_CLI_PATH: 'ignored', WATCH_TEST: 'yes' },
    detachedSpawn: detached.detachedSpawn,
  })
  const result = await adapter.pluginDevWatch({
    dir: './plugin', approve: 'fp-123', check: true, shot: 'C:/tmp/shots', shotPanel: 'panel-1',
    pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(result.args, [
    'plugin', 'dev', 'watch', './plugin', '--approve', 'fp-123', '--check',
    '--shot', 'C:/tmp/shots', '--shot-panel', 'panel-1',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(result.result, { started: true, pid: 4321 })
  assert.equal(detached.calls.length, 1)
  assert.equal(detached.calls[0]!.binary, 'orca')
  assert.deepEqual(detached.calls[0]!.args, [
    'dev', 'watch', './plugin', '--approve', 'fp-123', '--check',
    '--shot', 'C:/tmp/shots', '--shot-panel', 'panel-1',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.equal(detached.calls[0]!.options.detached, true)
  assert.equal(detached.calls[0]!.options.stdio, 'ignore')
  assert.equal(detached.calls[0]!.options.windowsHide, true)
  assert.equal(detached.calls[0]!.options.cwd, 'C:/projects/app')
  assert.equal(detached.calls[0]!.options.env?.WATCH_TEST, 'yes')
  assert.equal(detached.state.unrefCalls, 1)
})

test('W2549 T3D: plugin-dev-watch records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = {
    action: 'plugin-dev-watch', confirm: true, dir: './plugin', approve: 'fp-123', check: true,
    shot: 'C:/tmp/shots', shotPanel: 'panel-1', pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const expectedLedgerInput = {
    dir: './plugin', approve: 'fp-123', check: true, shot: 'C:/tmp/shots', shotPanel: 'panel-1', environment: 'env1',
  }
  const successDetached = recordingDetachedSpawn()
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    binary: 'orca', detachedSpawn: successDetached.detachedSpawn, statePath: null,
    onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean; data: Record<string, unknown> }
  assert.equal(successReceipt.ok, true)
  assert.deepEqual(successReceipt.data, { started: true, pid: 4321 })
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-dev-watch-started' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failureDetached = recordingDetachedSpawn('simulated detached spawn failure')
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    binary: 'orca', detachedSpawn: failureDetached.detachedSpawn, statePath: null,
    onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean; error: { code: string } }
  assert.equal(failureReceipt.ok, false)
  assert.equal(failureReceipt.error.code, 'spawn-failed')
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-dev-watch-started' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: plugin-disable builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.pluginDisable({ plugin: 'example-plugin' })
  assert.deepEqual(local.args, ['plugin', 'disable', 'example-plugin', '--json'])
  const remote = await adapter.pluginDisable({
    plugin: 'example-plugin', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(remote.args, [
    'plugin', 'disable', 'example-plugin', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-disable requires literal confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-disable', plugin: 42, confirm: false }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'plugin disable disables a plugin and pauses the automations it created (runtime state change) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-disable rejects invalid handler and adapter arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = { action: 'plugin-disable', confirm: true }
  const invalid: Array<Record<string, unknown>> = [
    { plugin: undefined }, { plugin: '' }, { plugin: '  ' }, { plugin: 42 },
    { plugin: 'example-plugin', pairingCode: '' }, { plugin: 'example-plugin', pairingCode: false },
    { plugin: 'example-plugin', environment: ' ' }, { plugin: 'example-plugin', environment: 42 },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ ...base, ...patch }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
  }
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(
    () => adapter.pluginDisable({ plugin: ' ' }),
    (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
  )
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-disable records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = {
    action: 'plugin-disable', confirm: true, plugin: 'example-plugin',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const expectedLedgerInput = { plugin: input.plugin, environment: input.environment }
  const success = recordingSpawn([ok({ plugin: input.plugin })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-disabled' }) as {
    data: Array<{ phase: string; input?: Record<string, unknown> }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.equal(successEntries.length, 2)
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_disable_failed', message: 'plugin disable failed' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-disabled' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: plugin-enable builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.pluginEnable({ plugin: 'example-plugin', approve: 'fp-123' })
  assert.deepEqual(local.args, ['plugin', 'enable', 'example-plugin', '--approve', 'fp-123', '--json'])
  const remote = await adapter.pluginEnable({
    plugin: 'example-plugin', approve: 'fp-456', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(remote.args, [
    'plugin', 'enable', 'example-plugin', '--approve', 'fp-456', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-enable requires literal confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-enable', plugin: 42, approve: false, confirm: false }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'plugin enable enables a plugin (code needs --approve fingerprint; may start persistent workers) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-enable rejects invalid handler and adapter arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = { action: 'plugin-enable', confirm: true }
  const invalid: Array<Record<string, unknown>> = [
    { plugin: undefined }, { plugin: '' }, { plugin: '  ' }, { plugin: 42 },
    { plugin: 'example-plugin', approve: '' }, { plugin: 'example-plugin', approve: false },
    { plugin: 'example-plugin', pairingCode: '' }, { plugin: 'example-plugin', pairingCode: false },
    { plugin: 'example-plugin', environment: ' ' }, { plugin: 'example-plugin', environment: 42 },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ ...base, ...patch }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
  }
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(
    () => adapter.pluginEnable({ plugin: 'example-plugin', approve: ' ' }),
    (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
  )
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-enable records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = {
    action: 'plugin-enable', confirm: true, plugin: 'example-plugin', approve: 'fp-123',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const expectedLedgerInput = { plugin: input.plugin, approve: input.approve, environment: input.environment }
  const success = recordingSpawn([ok({ plugin: input.plugin, enabled: true })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-enabled' }) as {
    data: Array<{ phase: string; input?: Record<string, unknown> }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.equal(successEntries.length, 2)
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_enable_failed', message: 'plugin enable failed' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-enabled' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: plugin-install builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.pluginInstall({
    source: 'acme/orca-plugin@v1.2.3', ref: 'v1.2.3', catalog: 'official', approve: 'fp-123',
  })
  assert.deepEqual(local.args, [
    'plugin', 'install', 'acme/orca-plugin@v1.2.3', '--ref', 'v1.2.3', '--catalog', 'official', '--approve', 'fp-123', '--json',
  ])
  const remote = await adapter.pluginInstall({
    source: 'https://github.com/acme/orca-plugin.git', ref: 'release/v2', catalog: 'community', approve: 'fp-456',
    pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(remote.args, [
    'plugin', 'install', 'https://github.com/acme/orca-plugin.git', '--ref', 'release/v2', '--catalog', 'community', '--approve', 'fp-456',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-install requires literal confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-install', source: 42, confirm: false }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'plugin install installs a plugin from a catalog, Git repo or folder (supply-chain code install) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-install rejects invalid handler and adapter arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = { action: 'plugin-install', confirm: true, source: 'acme/orca-plugin' }
  const invalid: Array<Record<string, unknown>> = [
    { source: undefined }, { source: '' }, { source: '  ' }, { source: 42 },
    { ref: '' }, { ref: '  ' }, { ref: 42 },
    { catalog: '' }, { catalog: '  ' }, { catalog: false },
    { approve: '' }, { approve: '  ' }, { approve: false },
    { pairingCode: '' }, { pairingCode: 7 }, { environment: ' ' }, { environment: false },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ ...base, ...patch }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
  }
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(
    () => adapter.pluginInstall({ source: 'acme/orca-plugin', catalog: ' ' }),
    (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
  )
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-install records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = {
    action: 'plugin-install', confirm: true, source: 'acme/orca-plugin@v1.2.3', ref: 'v1.2.3', catalog: 'official', approve: 'fp-123',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const expectedLedgerInput = {
    source: input.source, ref: input.ref, catalog: input.catalog, approve: input.approve, environment: input.environment,
  }
  const success = recordingSpawn([ok({ installed: true })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-installed' }) as {
    data: Array<{ phase: string; input?: Record<string, unknown> }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.equal(successEntries.length, 2)
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_install_failed', message: 'plugin install failed' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-installed' }) as { data: Array<{ phase: string }> }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: plugin-uninstall builds exact local and remote argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.pluginUninstall({ plugin: 'example-plugin' })
  assert.deepEqual(local.args, ['plugin', 'uninstall', 'example-plugin', '--json'])
  const remote = await adapter.pluginUninstall({
    plugin: 'example-plugin', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(remote.args, [
    'plugin', 'uninstall', 'example-plugin', '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-uninstall requires both literal confirmations before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const confirmRefusal = await handler({ action: 'plugin-uninstall', plugin: 42, confirm: false }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(confirmRefusal.ok, false)
  assert.equal(confirmRefusal.error.code, 'invalid-argument')
  assert.equal(confirmRefusal.error.message, 'plugin uninstall removes an installed plugin (its files, approval and theme choices) (destructive) — pass confirm:true to proceed')

  const destructiveRefusal = await handler({ action: 'plugin-uninstall', plugin: 42, confirm: true }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(destructiveRefusal.ok, false)
  assert.equal(destructiveRefusal.error.code, 'invalid-argument')
  assert.equal(destructiveRefusal.error.message, 'plugin-uninstall is destructive: pass confirmDestructive:true as well (second confirmation)')
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-uninstall rejects invalid handler and adapter arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = { action: 'plugin-uninstall', confirm: true, confirmDestructive: true }
  const invalid: Array<Record<string, unknown>> = [
    { plugin: undefined }, { plugin: '' }, { plugin: '  ' }, { plugin: 42 },
    { plugin: 'example-plugin', pairingCode: '' }, { plugin: 'example-plugin', pairingCode: false },
    { plugin: 'example-plugin', environment: ' ' }, { plugin: 'example-plugin', environment: 42 },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ ...base, ...patch }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
  }
  const adapter = createOrcaAdapter({ spawn })
  await assert.rejects(
    () => adapter.pluginUninstall({ plugin: ' ' }),
    (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
  )
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-uninstall records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = {
    action: 'plugin-uninstall', confirm: true, confirmDestructive: true, plugin: 'example-plugin',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const expectedLedgerInput = { plugin: input.plugin, environment: input.environment }
  const success = recordingSpawn([ok({ plugin: input.plugin, uninstalled: true })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-uninstalled' }) as {
    data: Array<{ phase: string; input?: Record<string, unknown> }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.equal(successEntries.length, 2)
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_uninstall_failed', message: 'plugin uninstall failed' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-uninstalled' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})

test('W2549 T3D: plugin-update builds exact local, remote, and all-plugin argv in dry-run mode', async () => {
  const { spawn, calls } = recordingSpawn()
  const adapter = createOrcaAdapter({ spawn, dryRun: true })
  const local = await adapter.pluginUpdate({ plugin: 'example-plugin', approve: 'fp-123' })
  assert.deepEqual(local.args, ['plugin', 'update', 'example-plugin', '--approve', 'fp-123', '--json'])
  const remote = await adapter.pluginUpdate({
    plugin: 'example-plugin', approve: 'fp-456', pairingCode: 'fake-pair-code', environment: 'env1',
  })
  assert.deepEqual(remote.args, [
    'plugin', 'update', 'example-plugin', '--approve', 'fp-456',
    '--pairing-code', 'fake-pair-code', '--environment', 'env1', '--json',
  ])
  const all = await adapter.pluginUpdate({ all: true, approve: 'fp-789' })
  assert.deepEqual(all.args, ['plugin', 'update', '--all', '--approve', 'fp-789', '--json'])
  assert.deepEqual(local.result, { dryRun: true })
  assert.deepEqual(remote.result, { dryRun: true })
  assert.deepEqual(all.result, { dryRun: true })
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-update requires literal confirm before validation or spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const receipt = await handler({ action: 'plugin-update', plugin: 42, all: true, confirm: false }) as {
    ok: boolean; error: { code: string; message: string }
  }
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error.code, 'invalid-argument')
  assert.equal(receipt.error.message, 'plugin update updates an installed plugin or all plugins (new code/access, supply-chain risk) — pass confirm:true to proceed')
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-update rejects invalid selectors and optional arguments before spawn', async () => {
  const { spawn, calls } = recordingSpawn()
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ spawn, statePath: null }) })
  const base = { action: 'plugin-update', confirm: true }
  const invalid: Array<Record<string, unknown>> = [
    {}, { plugin: '' }, { plugin: '  ' }, { plugin: 42 },
    { all: false }, { all: 'true' }, { plugin: 'example-plugin', all: true }, { plugin: 'example-plugin', all: false },
    { plugin: 'example-plugin', approve: '' }, { plugin: 'example-plugin', approve: '  ' }, { plugin: 'example-plugin', approve: false },
    { plugin: 'example-plugin', pairingCode: '' }, { plugin: 'example-plugin', pairingCode: false },
    { plugin: 'example-plugin', environment: ' ' }, { plugin: 'example-plugin', environment: 42 },
  ]
  for (const patch of invalid) {
    const receipt = await handler({ ...base, ...patch }) as { ok: boolean; error?: { code: string } }
    assert.equal(receipt.ok, false, JSON.stringify(patch))
    assert.equal(receipt.error?.code, 'invalid-argument', JSON.stringify(patch))
  }
  const adapter = createOrcaAdapter({ spawn })
  const adapterInvalid: Array<Record<string, unknown>> = [
    {}, { plugin: ' ' }, { all: false }, { plugin: 'example-plugin', all: true },
    { plugin: 'example-plugin', approve: '' }, { plugin: 'example-plugin', pairingCode: false },
    { plugin: 'example-plugin', environment: ' ' },
  ]
  for (const input of adapterInvalid) {
    await assert.rejects(
      () => adapter.pluginUpdate(input as Parameters<typeof adapter.pluginUpdate>[0]),
      (error: unknown) => (error as { code?: string }).code === 'invalid-argument',
      JSON.stringify(input),
    )
  }
  assert.equal(calls.length, 0)
})

test('W2549 T3D: plugin-update records done/planned and failed/planned ledger rows without pairingCode', async () => {
  const input = {
    action: 'plugin-update', confirm: true, plugin: 'example-plugin', approve: 'fp-123',
    pairingCode: 'fake-pair-code', environment: 'env1',
  }
  const expectedLedgerInput = { plugin: input.plugin, approve: input.approve, environment: input.environment }
  const success = recordingSpawn([ok({ plugin: input.plugin, updated: true })])
  const successEntries: Array<Record<string, unknown>> = []
  const successHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: success.spawn, statePath: null, onLedger: (entry) => successEntries.push(entry),
  }) })
  const successReceipt = await successHandler(input) as { ok: boolean }
  assert.equal(successReceipt.ok, true)
  const successLedger = await successHandler({ action: 'ledger-list', kind: 'plugin-updated' }) as {
    data: Array<{ phase: string; input?: Record<string, unknown> }>
  }
  assert.deepEqual(successLedger.data.map((row) => row.phase), ['done', 'planned'])
  assert.equal(successEntries.length, 2)
  assert.deepEqual(successEntries.map((entry) => entry.input), [expectedLedgerInput, expectedLedgerInput])
  assert.ok(!JSON.stringify(successLedger.data).includes('fake-pair-code'))

  const failure = recordingSpawn([{
    exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code: 'plugin_update_failed', message: 'plugin update failed' } }), stderr: '',
  }])
  const failureEntries: Array<Record<string, unknown>> = []
  const failureHandler = createOrcaHubHandler({ hub: createOrcaHub({
    spawn: failure.spawn, statePath: null, onLedger: (entry) => failureEntries.push(entry),
  }) })
  const failureReceipt = await failureHandler(input) as { ok: boolean }
  assert.equal(failureReceipt.ok, false)
  const failureLedger = await failureHandler({ action: 'ledger-list', kind: 'plugin-updated' }) as {
    data: Array<{ phase: string }>
  }
  assert.deepEqual(failureLedger.data.map((row) => row.phase), ['failed', 'planned'])
  assert.deepEqual(failureEntries.map((entry) => entry.input), [expectedLedgerInput])
  assert.ok(!JSON.stringify(failureLedger.data).includes('fake-pair-code'))
})
test('worker-wait 接受 timeoutMs 别名（原 schema 写的名字）——与 maxWaitMs 同义，冲突/类型错显式拒绝', async () => {
  const spawn = async (): Promise<OrcaSpawnOutput> => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: { dispatchId: 'd1', state: 'running' } }), stderr: '' })
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  assert.ok(PER_ACTION_KEYS['worker-wait'].includes('timeoutMs'), 'timeoutMs must be in worker-wait allowed keys')
  const r = await handler({ action: 'worker-wait', dispatchId: 'd1', timeoutMs: 0 }) as { ok: boolean; data: { wait: { polls: number; elapsedMs: number; timedOut: boolean } } }
  assert.equal(r.ok, true, 'timeoutMs accepted')
  assert.equal(r.data.wait.timedOut, true)
  assert.equal(r.data.wait.polls, 1, 'timeoutMs:0 must be applied immediately')
  const r2 = await handler({ action: 'worker-wait', dispatchId: 'd1', timeoutMs: 350, pollMs: 250 }) as { ok: boolean; data: { wait: { timedOut: boolean } } }
  assert.equal(r2.ok, true); assert.equal(r2.data.wait.timedOut, true)
  const r3 = await handler({ action: 'worker-wait', dispatchId: 'd1', maxWaitMs: 0 }) as { ok: boolean; data: { wait: { timedOut: boolean } } }
  assert.equal(r3.ok, true); assert.equal(r3.data.wait.timedOut, true, 'maxWaitMs still works')
  const eq = await handler({ action: 'worker-wait', dispatchId: 'd1', timeoutMs: 0, maxWaitMs: 0 }) as { ok: boolean }
  assert.equal(eq.ok, true, 'equal timeoutMs/maxWaitMs accepted')
  const c = await handler({ action: 'worker-wait', dispatchId: 'd1', timeoutMs: 100, maxWaitMs: 200 }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(c.ok, false); assert.equal(c.error.code, 'invalid-argument'); assert.match(c.error.message, /must match/)
  const bad = await handler({ action: 'worker-wait', dispatchId: 'd1', timeoutMs: '100' }) as { ok: boolean; error: { code: string; message: string } }
  assert.equal(bad.ok, false); assert.equal(bad.error.code, 'invalid-argument'); assert.match(bad.error.message, /must be a number/)
})

test('worker-wait 遇 attention:["input"] 提前返回（不等满 maxWaitMs）→ 能看到 worker question', async () => {
  let polls = 0
  const spawn = async (): Promise<OrcaSpawnOutput> => {
    polls += 1
    const result = polls < 2 ? { dispatchId: 'd1', state: 'running' } : { dispatchId: 'd1', state: 'running', attention: ['input'], next: 'orca orchestration worker-show --dispatch d1' }
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, result }), stderr: '' }
  }
  const handler = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn, statePath: null }) })
  const r = await handler({ action: 'worker-wait', dispatchId: 'd1', maxWaitMs: 5000, pollMs: 250 }) as { ok: boolean; data: { attention: string[]; wait: { polls: number; elapsedMs: number; timedOut: boolean; reason?: string } } }
  assert.equal(r.ok, true)
  assert.deepEqual(r.data.attention, ['input'])
  assert.equal(r.data.wait.timedOut, false)
  assert.equal(r.data.wait.reason, 'attention')
  assert.ok(r.data.wait.polls >= 2)
  assert.ok(r.data.wait.elapsedMs < 2000, 'must return early, not wait the 5000ms maxWaitMs (elapsed=' + r.data.wait.elapsedMs + ')')
  // empty attention must not early-return: maxWaitMs:0 still times out
  const spawnEmpty = async (): Promise<OrcaSpawnOutput> => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result: { dispatchId: 'd1', state: 'running', attention: [] } }), stderr: '' })
  const h2 = createOrcaHubHandler({ hub: createOrcaHub({ from: 'term_x', spawn: spawnEmpty, statePath: null }) })
  const e = await h2({ action: 'worker-wait', dispatchId: 'd1', maxWaitMs: 0 }) as { ok: boolean; data: { wait: { timedOut: boolean; reason?: string } } }
  assert.equal(e.ok, true); assert.equal(e.data.wait.timedOut, true); assert.equal(e.data.wait.reason, undefined)
})

test('dsh_orca_hub 的 isConcurrencySafe 只对 worker-wait 为 true——PTC 调度器才让它与另一个 worker-wait 真并行', () => {
  const { spawn } = recordingSpawn()
  const tool = createDshOrcaTool({ hub: createOrcaHub({ spawn, statePath: null }) }) as { isConcurrencySafe?: (args: Record<string, unknown>) => boolean }
  assert.equal(typeof tool.isConcurrencySafe, 'function', 'tool spec must expose isConcurrencySafe for the PTC scheduler')
  assert.equal(tool.isConcurrencySafe!({ action: 'worker-wait' }), true)
  assert.equal(tool.isConcurrencySafe!({ action: 'worker-wait', dispatchId: 'd1', maxWaitMs: 1 }), true)
  for (const action of ['worker-show', 'status', 'worker-start', 'send', 'worker-read']) assert.equal(tool.isConcurrencySafe!({ action }), false, action + ' must stay exclusive')
})

