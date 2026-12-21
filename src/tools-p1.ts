import { type HubToolDeps, fail, requiredString, typedArg, remoteOf, botReplyInput, automationsWatchPrInput, optionalJsonConfig } from './tools-shared.ts'; import { isAbsolute as pathIsAbsolute, relative as pathRelative, resolve as pathResolve, join as pathJoin, dirname as pathDirname } from 'node:path'; import { homedir as osHomedir, tmpdir as osTmpdir } from 'node:os'; import { realpathSync as fsRealpathSync } from 'node:fs'; import { PLUGIN_CREATE_TEMPLATES } from './plugin-create-input.ts'
// W2409 P1-2: write targets are allowed only under an Orca workspace, cwd, OS temp, or ORCA_ALLOWED_OUTPUT_ROOTS (semicolon-separated); relative paths resolve against cwd.
function isAllowedWriteRoot(candidate: string): boolean {
  // W2430 P1-2 (W2427 review): a lexical check passes paths that TRAVEL through a
  // symlink/junction pointing outside the root (a junction inside an authorized
  // root is creatable by a normal account). Resolve the REAL location of the
  // candidate (and of each root) before the containment check: a link that
  // points outside resolves to an outside path and is refused.
  const real = (p: string): string | null => {
    try { return fsRealpathSync(p) } catch {
      // not-yet-existing candidate: resolve the deepest EXISTING ancestor and re-join
      // the tail. path.dirname walks up safely; a drive-relative prefix like "C:"
      // alone is skipped (realpathSync("C:") silently resolves against the cwd).
      let cur = pathResolve(p)
      for (;;) {
        const parent = pathDirname(cur)
        if (parent === cur) return null // reached the drive root with nothing resolvable
        cur = parent
        let rp: string
        try { rp = fsRealpathSync(cur) } catch { continue }
        const tail = pathRelative(cur, pathResolve(p))
        return pathJoin(rp, tail)
      }
    }
  }
  const normalizedRaw = pathIsAbsolute(candidate) ? candidate : pathResolve(candidate); const normalized = real(normalizedRaw) ?? normalizedRaw
  const roots: string[] = []; const pushReal = (r: string) => { const rr = real(r); if (rr) roots.push(rr) }
  pushReal(process.cwd())
  pushReal(pathJoin(osHomedir(), 'orca', 'workspaces'))
  if (process.env.ORCA_WORKSPACES_ROOT) pushReal(process.env.ORCA_WORKSPACES_ROOT)
  pushReal(osTmpdir())
  // W2437 (W2432 P2): the extra-roots list must not split drive-qualified Windows paths.
  // ';' is the documented separator; a bare ':' split tore "C:\root" into "C" +
  // "\root" (the letter lost, the tail resolved drive-relatively against the cwd's
  // drive) so registered roots silently vanished. Keep POSIX multi-root compat by
  // re-joining a lone letter with the segment that follows it.
  const extraRoots: string[] = []
  for (const part of (process.env.ORCA_ALLOWED_OUTPUT_ROOTS ?? '').split(';')) {
    const segs = part.split(':').map((x) => x.trim()).filter(Boolean)
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i]
      if (seg.length === 1 && i + 1 < segs.length && /^[\\/]/.test(segs[i + 1] ?? '')) {
        extraRoots.push(seg + ':' + segs[i + 1])
        i += 1
      } else {
        extraRoots.push(seg)
      }
    }
  }
  for (const extra of extraRoots.map((x) => x.trim()).filter(Boolean)) pushReal(extra)
  for (const root of roots) {
    const rel = pathRelative(root, normalized)
    if (rel === '' || (!rel.startsWith('..') && !pathIsAbsolute(rel))) return true
  }
  return false
}
/** W2105/W2125/W2127 P1 branch table; the tools.ts switch falls through for P1 actions. */
export async function p1Switch(action: string, args: Record<string, unknown>, deps: HubToolDeps): Promise<Record<string, unknown> | undefined> {
  switch (action) {
        case 'run-current':
          return { ok: true, action, data: await deps.hub.runCurrent(args.full === true, remoteOf(args)) }
        case 'send':
          if (args.on !== undefined && typeof args.on !== 'string') return fail('invalid-argument', 'send --on must be a string server selector (help: --on <server>), not a boolean')
          return { ok: true, action, data: await deps.hub.sendMail({
            subject: requiredString(args, 'subject'),
            // W2107: recipient is mandatory — the CLI default for an omitted --to
            // (worker→coordinator) is meaningless or self-directed for the chief.
            to: requiredString(args, 'to'),
            body: typeof args.body === 'string' ? args.body : undefined,
            run: typeof args.runId === 'string' ? args.runId : undefined,
            type: typeof args.type === 'string' ? args.type : undefined,
            priority: typeof args.priority === 'string' ? args.priority : undefined,
            threadId: typeof args.threadId === 'string' ? args.threadId : undefined,
            payload: typeof args.payload === 'string' ? args.payload : undefined,
            taskId: typeof args.taskId === 'string' ? args.taskId : undefined,
            dispatchId: typeof args.dispatchId === 'string' ? args.dispatchId : undefined,
            outcome: typeof args.outcome === 'string' ? args.outcome : undefined,
            filesModified: typeof args.filesModified === 'string' ? args.filesModified : undefined,
            reportPath: typeof args.reportPath === 'string' ? args.reportPath : undefined,
            chat: typeof args.chat === 'string' ? args.chat : undefined,
            item: typeof args.item === 'number' ? args.item : undefined,
            on: typeof args.on === 'string' ? args.on : undefined,
            onClient: typeof args.onClient === 'string' ? args.onClient : undefined,
            for: typeof args.for === 'string' ? args.for : undefined,
            ...remoteOf(args),
          }) }
        case 'check':
          return { ok: true, action, data: await deps.hub.checkMail({
            // W2110: default to the hub's own coordinator handle; explicit
            // terminal still wins. Refuses only when neither exists.
            terminal: typeof args.terminal === 'string' && args.terminal.trim() !== '' ? args.terminal : deps.hub.senderHandle,
            run: typeof args.runId === 'string' ? args.runId : undefined,
            ack: typeof args.ack === 'string' ? args.ack : undefined,
            unread: args.unread === true,
            peek: args.peek === true,
            all: args.all === true,
            types: typeof args.types === 'string' ? args.types : undefined,
            wait: args.wait === true,
            timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined,
            retryRequest: typeof args.retryRequest === 'string' ? args.retryRequest : undefined,
            ...remoteOf(args),
          }) }
        case 'ask':
          return { ok: true, action, data: await deps.hub.askCoordinator({
            question: typeof args.question === 'string' ? args.question : undefined,
            resume: typeof args.resume === 'string' ? args.resume : undefined,
            // W2107: mandatory target — omitting it would ask our own coordinator (ourselves).
            to: requiredString(args, 'to'),
            run: typeof args.runId === 'string' ? args.runId : undefined,
            options: typeof args.options === 'string' ? args.options : (Array.isArray(args.options) ? args.options.map(String).join(',') : undefined),
            wait: args.wait === true,
            timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined,
            ...remoteOf(args),
          }) }
        case 'reply':
          return { ok: true, action, data: await deps.hub.replyMail({
            id: requiredString(args, 'messageId'),
            body: requiredString(args, 'body'),
            run: typeof args.runId === 'string' ? args.runId : undefined,
            ...remoteOf(args),
          }) }
        case 'deny':
          return { ok: true, action, data: await deps.hub.denyPrompt({
            dispatchId: requiredString(args, 'dispatchId'),
            approvalId: requiredString(args, 'approvalId'),
            reason: requiredString(args, 'reason'),
            ...remoteOf(args),
          }) }
        case 'dispatch':
          return { ok: true, action, data: await deps.hub.dispatchTask({
            taskId: requiredString(args, 'taskId'),
            to: requiredString(args, 'to'),
            run: typeof args.runId === 'string' ? args.runId : undefined,
            inject: args.inject === true,
            dryRun: args.dryRun === true,
            returnPreamble: args.returnPreamble === true,
            ...remoteOf(args),
          }) }
        case 'dispatch-show':
          return { ok: true, action, data: await deps.hub.dispatchShow({
            taskId: requiredString(args, 'taskId'),
            preamble: args.preamble === true,
            ...remoteOf(args),
          }) }
        case 'brief':
          return { ok: true, action, data: await deps.hub.brief(requiredString(args, 'dispatchId'), remoteOf(args)) }
        case 'worker-list':
          return { ok: true, action, data: await deps.hub.workerList({
            run: typeof args.runId === 'string' ? args.runId : undefined,
            terminalState: typeof args.terminalState === 'string' ? args.terminalState : undefined,
            includeRemote: args.includeRemote === true,
            cursor: typeof args.cursor === 'string' ? args.cursor : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            ...remoteOf(args),
          }) }
        case 'worker-keep-open':
          return { ok: true, action, data: await deps.hub.workerKeepOpen(requiredString(args, 'dispatchId'), remoteOf(args)) }
        case 'worker-abandon':
          return { ok: true, action, data: await deps.hub.workerAbandon(requiredString(args, 'dispatchId'), remoteOf(args)) }
        case 'request-show':
          return { ok: true, action, data: await deps.hub.requestShow(requiredString(args, 'requestId'), remoteOf(args)) }
        case 'reset': {
          const scope = requiredString(args, 'scope') as 'all' | 'tasks' | 'messages'
          // W2110: every reset scope is a global wipe in the CLI (no --run scoping
          // exists) — require an explicit second confirmation for all of them.
          if (args.confirm !== true) {
            return fail('invalid-argument', `reset scope=${scope} wipes Orca orchestration state for that scope globally (the CLI has no run-level scoping) — pass confirm:true to proceed`)
          }
          return { ok: true, action, data: await deps.hub.resetScope(scope, remoteOf(args)) }
        }
        case 'worktree-list':
          return { ok: true, action, data: await deps.hub.worktreeList({
            repo: typeof args.repo === 'string' ? args.repo : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
          }) }
        case 'worktree-create':
          if (args.noParent !== undefined && typeof args.noParent !== 'boolean') return fail('invalid-argument', 'worktree-create noParent must be a boolean, got ' + typeof args.noParent)
          if (args.parentWorktree !== undefined && typeof args.parentWorktree !== 'string') return fail('invalid-argument', 'worktree-create parentWorktree must be a string, got ' + typeof args.parentWorktree)
          return { ok: true, action, data: await deps.hub.worktreeCreate({
            name: requiredString(args, 'name'),
            repo: typeof args.repo === 'string' ? args.repo : undefined,
            project: typeof args.project === 'string' ? args.project : undefined,
            agent: typeof args.agent === 'string' ? args.agent : undefined,
            prompt: typeof args.prompt === 'string' ? args.prompt : undefined,
            model: typeof args.model === 'string' ? args.model : undefined,
            effort: typeof args.effort === 'string' ? args.effort : undefined,
            surface: typeof args.surface === 'string' ? args.surface : undefined,
            setup: typeof args.setup === 'string' ? args.setup : undefined,
            baseBranch: typeof args.baseBranch === 'string' ? args.baseBranch : undefined,
            activate: args.activate === true,
            noParent: args.noParent === true,
            parentWorktree: typeof args.parentWorktree === 'string' ? args.parentWorktree : undefined,
          }) }
        case 'worktree-show':
          return { ok: true, action, data: await deps.hub.worktreeShow(requiredString(args, 'worktree')) }
        case 'worktree-rm':
          if (args.force === true && args.confirm !== true) {
            return fail('invalid-argument', 'worktree-rm --force discards uncommitted and untracked work (DESTRUCTIVE) — pass confirm:true to proceed, or commit/stash first')
          }
          return { ok: true, action, data: await deps.hub.worktreeRm({
            worktree: requiredString(args, 'worktree'),
            force: args.force === true,
            deleteBranch: args.deleteBranch === true,
            runHooks: args.runHooks === true,
          }) }
        case 'worktree-ps':
          return { ok: true, action, data: await deps.hub.worktreePs({
            since: typeof args.since === 'string' ? args.since : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            agentWait: args.agentWait === true,
          }) }
        case 'terminal-read':
          return { ok: true, action, data: await deps.hub.terminalRead({
            // W2108 B5: explicit target required (CLI default reads the active terminal).
            terminal: requiredString(args, 'terminal'),
            // W2107: the CLI --cursor here is a line number — a dedicated number-typed
            // parameter (lineCursor) replaces the silently-dropped string cursor.
            cursor: typeof args.lineCursor === 'number' ? args.lineCursor : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            screen: args.screen === true,
          }) }
        case 'terminal-send':
          return { ok: true, action, data: await deps.hub.terminalSendText({
            // W2107: mandatory handle — the CLI default (active terminal in the current
            // worktree) is an unsafe implicit target for a headless chief.
            terminal: requiredString(args, 'terminal'),
            text: typeof args.text === 'string' ? args.text : undefined,
            enter: args.enter === true,
            interrupt: args.interrupt === true,
            waitSubmit: typeof args.waitSubmit === 'number' ? args.waitSubmit : undefined,
          }) }
        case 'terminal-wait':
          return { ok: true, action, data: await deps.hub.terminalWaitFor({
            // W2108 B5: explicit target required.
            terminal: requiredString(args, 'terminal'),
            waitFor: requiredString(args, 'waitFor') as 'exit' | 'tui-idle',
            timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined,
          }) }
        case 'terminal-close':
          if (typeof args.worktree === 'string' && args.all === true && args.confirm !== true) {
            return fail('invalid-argument', 'terminal-close with --worktree + --all closes EVERY terminal in that worktree (DESTRUCTIVE) — pass confirm:true to proceed, or close terminals one by one')
          }
          return { ok: true, action, data: await deps.hub.terminalCloseTarget({
            terminal: typeof args.terminal === 'string' ? args.terminal : undefined,
            // W2187 建议3：tab 在本动作只收布尔——字符串分支（sheets 的标签名）显式拒绝
            tab: typedArg<boolean>(args, 'tab', 'boolean', action) === true,
            worktree: typeof args.worktree === 'string' ? args.worktree : undefined,
            all: args.all === true,
          }) }
        case 'agent-installed':
          return { ok: true, action, data: await deps.hub.agentInstalled({
            worktree: typeof args.worktree === 'string' ? args.worktree : undefined,
          }) }
        case 'agent-models':
          return { ok: true, action, data: await deps.hub.agentModels({
            agent: requiredString(args, 'agent'),
            worktree: typeof args.worktree === 'string' ? args.worktree : undefined,
          }) }
        case 'agent-launch':
          return { ok: true, action, data: await deps.hub.agentLaunch({
            agent: requiredString(args, 'agent'),
            // W2108 B5: red-team ruling — the CLI default lands where the chief did not choose.
            worktree: requiredString(args, 'worktree'),
            prompt: typeof args.prompt === 'string' ? args.prompt : undefined,
            model: typeof args.model === 'string' ? args.model : undefined,
            effort: typeof args.effort === 'string' ? args.effort : undefined,
            surface: typeof args.surface === 'string' ? args.surface : undefined,
          }) }
        case 'agent-list':
          return { ok: true, action, data: await deps.hub.agentList({
            worktree: typeof args.worktree === 'string' ? args.worktree : undefined,
            state: typeof args.state === 'string' ? args.state : undefined,
          }) }
        case 'agent-show':
          return { ok: true, action, data: await deps.hub.agentShow(requiredString(args, 'sessionId')) }
        case 'agent-read':
          return { ok: true, action, data: await deps.hub.agentRead(requiredString(args, 'sessionId'), typeof args.limit === 'number' ? args.limit : undefined) }
        case 'agent-send':
          return { ok: true, action, data: await deps.hub.agentSendText({
            sessionId: requiredString(args, 'sessionId'),
            text: requiredString(args, 'text'),
            now: args.now === true,
          }) }
        case 'agent-wait':
          return { ok: true, action, data: await deps.hub.agentWaitTurn({
            requestId: requiredString(args, 'requestId'),
            timeoutSeconds: typeof args.timeoutSeconds === 'number' ? args.timeoutSeconds : undefined,
          }) }
        case 'file-diff':
          return { ok: true, action, data: await deps.hub.fileDiff({
            path: requiredString(args, 'path'),
            staged: args.staged === true,
            worktree: typeof args.worktree === 'string' ? args.worktree : undefined,
          }) }
        case 'agent-context':
          return { ok: true, action, data: await deps.hub.agentContext({
            query: typeof args.query === 'string' ? args.query : undefined,
            detail: args.detail === true,
          }) }
        // ---- W2125 P1 branches ----
        case 'approve':
          // W2125: allowing a permission prompt is a write — needs the user's
          // explicit confirmation AND the hub handle; Orca's own gate (Let
          // coordinators approve) refuses fail-closed when it is off, and the
          // user's Allow/Deny answer at the Orca side always wins.
          if (args.confirm !== true) {
            return fail('invalid-argument', 'approve allows a worker permission prompt (write) — pass confirm:true to proceed; note Orca refuses unless "Let coordinators approve worker permission prompts" is enabled, and the user still sees Allow/Deny (first answer wins)')
          }
          return { ok: true, action, data: await deps.hub.approvePrompt({
            dispatchId: requiredString(args, 'dispatchId'),
            approvalId: requiredString(args, 'approvalId'),
            reason: requiredString(args, 'reason'),
            ...remoteOf(args),
          }) }
        case 'project-list':
          return { ok: true, action, data: await deps.hub.projectList() }
        case 'project-setups':
          return { ok: true, action, data: await deps.hub.projectSetups({
            project: typeof args.project === 'string' ? args.project : undefined,
            host: typeof args.host === 'string' ? args.host : undefined,
          }) }
        case 'project-setup-existing-folder':
          return { ok: true, action, data: await deps.hub.projectSetupExistingFolder({
            project: requiredString(args, 'project'),
            host: requiredString(args, 'host'),
            path: requiredString(args, 'path'),
            kind: typeof args.kind === 'string' ? args.kind : undefined,
            displayName: typeof args.displayName === 'string' ? args.displayName : undefined,
          }) }
        case 'repo-add':
          return { ok: true, action, data: await deps.hub.repoAdd({
            path: requiredString(args, 'path'),
            kind: typeof args.kind === 'string' ? args.kind : undefined,
          }) }
        case 'repo-list':
          return { ok: true, action, data: await deps.hub.repoList() }
        case 'repo-show':
          return { ok: true, action, data: await deps.hub.repoShow(requiredString(args, 'repo')) }
        case 'reference-add': {
          if (args.confirm !== true) return fail('invalid-argument', 'reference-add ... — pass confirm:true to proceed')
          const rawUrls = args.urls
          const urls = typeof rawUrls === 'string'
            ? (rawUrls.trim() === '' ? undefined : rawUrls)
            : Array.isArray(rawUrls) && rawUrls.length > 0 && rawUrls.every((url) => typeof url === 'string' && url.trim() !== '')
              ? rawUrls as string[]
              : undefined
          if (urls === undefined) return fail('invalid-argument', 'reference-add requires urls (a non-empty string or string array)')
          return { ok: true, action, data: await deps.hub.referenceAdd({
            urls,
            worktree: requiredString(args, 'worktree'),
            referenceSite: typedArg<string>(args, 'referenceSite', 'string', action),
            ...remoteOf(args),
          }) }
        }
        case 'reference-remove': {
          if (args.confirm !== true) return fail('invalid-argument', 'reference-remove removes references from a worktree (reversible write) - pass confirm:true to proceed')
          const rawUrls = args.urls
          const urls = rawUrls === undefined ? undefined : typeof rawUrls === 'string' && rawUrls.trim() !== '' ? rawUrls : Array.isArray(rawUrls) && rawUrls.length > 0 && rawUrls.every((url) => typeof url === 'string' && url.trim() !== '') ? rawUrls as string[] : null
          if (urls === null) return fail('invalid-argument', 'reference-remove urls must be a non-empty string or string array')
          const rawKeys = args.keys
          const keys = rawKeys === undefined ? undefined : typeof rawKeys === 'string' && rawKeys.trim() !== '' ? rawKeys : Array.isArray(rawKeys) && rawKeys.length > 0 && rawKeys.every((key) => typeof key === 'string' && key.trim() !== '') ? rawKeys as string[] : null
          if (keys === null) return fail('invalid-argument', 'reference-remove keys must be a non-empty string or string array')
          if (urls === undefined && keys === undefined) return fail('invalid-argument', 'reference-remove requires at least one URL or Jira key')
          return { ok: true, action, data: await deps.hub.referenceRemove({
            ...(urls !== undefined ? { urls } : {}),
            ...(keys !== undefined ? { keys } : {}),
            worktree: requiredString(args, 'worktree'),
            ...remoteOf(args),
          }) }
        }
        case 'clipboard-write': {
          if (args.confirm !== true) return fail('invalid-argument', 'clipboard-write overwrites the local clipboard (reversible write) — pass confirm:true to proceed')
          const text = typedArg<string>(args, 'text', 'string', action)
          if (text === undefined) return fail('invalid-argument', 'clipboard-write requires a non-empty text string')
          const worktree = typedArg<string>(args, 'worktree', 'string', action)
          const page = typedArg<string>(args, 'page', 'string', action)
          return { ok: true, action, data: await deps.hub.clipboardWrite({ text, worktree, page }) }
        }
        case 'open': {
          if (args.confirm !== true) return fail('invalid-argument', 'open launches Orca or opens a new window (GUI state change) — pass confirm:true to proceed')
          const newWindow = args.newWindow
          if (newWindow !== undefined && typeof newWindow !== 'boolean') return fail('invalid-argument', 'open newWindow must be a boolean')
          const values = { target: args.target, project: args.project, worktree: args.worktree, bot: args.bot, host: args.host }
          for (const [key, value] of Object.entries(values)) {
            if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) return fail('invalid-argument', `open ${key} must be a non-empty string`)
          }
          if (newWindow !== true && [args.target, args.project, args.worktree, args.bot].some((value) => value !== undefined)) {
            return fail('invalid-argument', 'open target, project, worktree, and bot require newWindow:true')
          }
          return { ok: true, action, data: await deps.hub.open({
            newWindow: newWindow as boolean | undefined,
            target: args.target as string | undefined,
            project: args.project as string | undefined,
            worktree: args.worktree as string | undefined,
            bot: args.bot as string | undefined,
            host: args.host as string | undefined,
          }) }
        }
        case 'open-url': {
          if (args.confirm !== true) return fail('invalid-argument', 'open-url opens a URL in the paired client (http/https only) — pass confirm:true to proceed')
          const url = args.url
          if (typeof url !== 'string' || (!/^https?:\/\//i.test(url))) {
            return fail('invalid-argument', 'open-url url must start with http:// or https://')
          }
          const worktree = args.worktree
          if (worktree !== undefined && (typeof worktree !== 'string' || worktree.trim() === '')) {
            return fail('invalid-argument', 'open-url worktree must be a non-empty string')
          }
          return { ok: true, action, data: await deps.hub.openUrl({ url, worktree: worktree as string | undefined }) }
        }
        case 'pdf': {
          if (args.confirm !== true) return fail('invalid-argument', 'pdf saves the active browser tab as a PDF file (write) — pass confirm:true to proceed')
          const worktree = args.worktree
          const page = args.page
          if (worktree !== undefined && (typeof worktree !== 'string' || worktree.trim() === '')) return fail('invalid-argument', 'pdf worktree must be a non-empty string')
          if (page !== undefined && (typeof page !== 'string' || page.trim() === '')) return fail('invalid-argument', 'pdf page must be a non-empty string')
          return { ok: true, action, data: await deps.hub.pdf({ worktree: worktree as string | undefined, page: page as string | undefined }) }
        }
        case 'plugin-types': {
          if (args.confirm !== true) return fail('invalid-argument', 'plugin-types ... — pass confirm:true to proceed')
          if (typeof args.dir !== 'string' || args.dir.trim() === '') return fail('invalid-argument', 'plugin-types requires a non-empty dir string')
          if (!isAllowedWriteRoot(args.dir)) return fail('policy-denied', 'plugin-types dir must be inside an authorized workspace root (Orca workspaces, the current workspace, the temp dir, or ORCA_ALLOWED_OUTPUT_ROOTS); got ' + args.dir)
          return { ok: true, action, data: await deps.hub.pluginTypes({ dir: args.dir }) }
        }
        case 'plugin-dev-inspect': {
          if (args.confirm !== true) return fail('invalid-argument', 'plugin-dev-inspect opens a DevTools window for a plugin (GUI state change) — pass confirm:true to proceed')
          if (typeof args.plugin !== 'string' || args.plugin.trim() === '') return fail('invalid-argument', 'plugin-dev-inspect requires a non-empty plugin string')
          return { ok: true, action, data: await deps.hub.pluginDevInspect({ plugin: args.plugin }) }
        }
        case 'plugin-create': {
          if (args.confirm !== true) return fail('invalid-argument', 'plugin-create scaffolds a new plugin directory (writes files into a new or empty folder) — pass confirm:true to proceed')
          const dir = args.dir
          if (typeof dir !== 'string' || dir.trim() === '') return fail('invalid-argument', 'plugin-create requires a non-empty dir string')
          if (!isAllowedWriteRoot(dir)) return fail('policy-denied', 'plugin-create dir must be inside an authorized workspace root (Orca workspaces, the current workspace, the temp dir, or ORCA_ALLOWED_OUTPUT_ROOTS); got ' + dir)
          if (typeof args.template !== 'string' || !PLUGIN_CREATE_TEMPLATES.includes(args.template as (typeof PLUGIN_CREATE_TEMPLATES)[number])) {
            return fail('invalid-argument', 'plugin-create template must be one of: ' + PLUGIN_CREATE_TEMPLATES.join(', '))
          }
          for (const key of ['publisher', 'id', 'name'] as const) {
            const value = args[key]
            if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
              return fail('invalid-argument', `plugin-create ${key} must be a non-empty string when supplied`)
            }
          }
          return { ok: true, action, data: await deps.hub.pluginCreate({
            dir, template: args.template as (typeof PLUGIN_CREATE_TEMPLATES)[number],
            publisher: args.publisher as string | undefined, id: args.id as string | undefined, name: args.name as string | undefined,
          }) }
        }
        case 'tab-profile-create': {
          if (args.confirm !== true) return fail('invalid-argument', 'tab-profile-create creates a browser session profile (write) — pass confirm:true to proceed')
          if (typeof args.label !== 'string' || args.label.trim() === '') return fail('invalid-argument', 'tab-profile-create requires a non-empty label string')
          if (args.scope !== undefined && args.scope !== 'isolated' && args.scope !== 'imported') return fail('invalid-argument', 'tab-profile-create scope must be isolated or imported')
          return { ok: true, action, data: await deps.hub.tabProfileCreate({ label: args.label, scope: args.scope as 'isolated' | 'imported' | undefined }) }
        }
        case 'tab-profile-set': {
          if (args.confirm !== true) return fail('invalid-argument', 'tab-profile-set switches a browser tab to another profile (reversible) — pass confirm:true to proceed')
          const page = args.page
          const worktree = args.worktree
          const profile = args.profile
          const hasPage = page !== undefined
          const hasWorktree = worktree !== undefined
          if (hasPage === hasWorktree) return fail('invalid-argument', 'tab-profile-set requires exactly one of page or worktree')
          if (typeof profile !== 'string' || profile.trim() === '') return fail('invalid-argument', 'tab-profile-set requires a non-empty profile string')
          if (hasPage && (typeof page !== 'string' || page.trim() === '')) return fail('invalid-argument', 'tab-profile-set page must be a non-empty string')
          if (hasWorktree && (typeof worktree !== 'string' || worktree.trim() === '')) return fail('invalid-argument', 'tab-profile-set worktree must be a non-empty string')
          return { ok: true, action, data: await deps.hub.tabProfileSet({ page: page as string | undefined, worktree: worktree as string | undefined, profile }) }
        }
        case 'tab-profile-set-default': {
          if (args.confirm !== true) return fail('invalid-argument', 'tab-profile-set-default sets the default browser profile for new tabs (reversible write) — pass confirm:true to proceed'); const profile = args.profile; if (typeof profile !== 'string' || profile.trim() === '') return fail('invalid-argument', 'tab-profile-set-default requires a non-empty profile string'); return { ok: true, action, data: await deps.hub.tabProfileSetDefault({ profile }) } }
        case 'tab-profile-use-default': {
          if (args.confirm !== true) return fail('invalid-argument', 'tab-profile-use-default switches a browser tab back to the default profile — pass confirm:true to proceed')
          const page = args.page
          const worktree = args.worktree
          if (typeof page !== 'string' || page.trim() === '') return fail('invalid-argument', 'tab-profile-use-default page must be a non-empty string')
          if (worktree !== undefined && (typeof worktree !== 'string' || worktree.trim() === '')) return fail('invalid-argument', 'tab-profile-use-default worktree must be a non-empty string')
          return { ok: true, action, data: await deps.hub.tabProfileUseDefault({ page, worktree: worktree as string | undefined }) }
        }
        case 'reload': {
          if (args.confirm !== true) return fail('invalid-argument', 'reload refreshes the active browser tab (may replay page scripts/requests) — pass confirm:true to proceed')
          const worktree = args.worktree
          const expectUrl = args.expectUrl
          const page = args.page
          for (const [key, value] of Object.entries({ worktree, expectUrl, page })) {
            if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) return fail('invalid-argument', 'reload ' + key + ' must be a non-empty string')
          }
          if (expectUrl !== undefined) {
            let validUrl = false
            try {
              const url = new URL(expectUrl as string)
              validUrl = /^https?:\/\/[^/?#]+(?:[/?#]|$)/i.test(expectUrl as string) && (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== ''
            } catch {}
            if (!validUrl) return fail('invalid-argument', 'reload expectUrl must be an absolute http(s) URL')
          }
          return { ok: true, action, data: await deps.hub.reload({
            worktree: worktree as string | undefined,
            expectUrl: expectUrl as string | undefined,
            page: page as string | undefined,
          }) }
        }
        case 'window-focus': {
          if (args.confirm !== true) return fail('invalid-argument', 'window-focus activates an Orca desktop window (may interrupt the user) — pass confirm:true to proceed')
          const window = args.window
          if (typeof window !== 'string' || window.trim() === '') return fail('invalid-argument', 'window-focus requires a non-empty window string')
          return { ok: true, action, data: await deps.hub.windowFocus({ window }) }
        }
        case 'plugin-open': {
          if (args.confirm !== true) return fail('invalid-argument', 'plugin-open shows a plugin panel or opens a file in its editor (GUI state change) — pass confirm:true to proceed')
          const plugin = args.plugin
          const panel = args.panel
          const editor = args.editor
          if (typeof plugin !== 'string' || plugin.trim() === '') return fail('invalid-argument', 'plugin-open requires a non-empty plugin string')
          if (panel !== undefined && (typeof panel !== 'string' || panel.trim() === '')) return fail('invalid-argument', 'plugin-open panel must be a non-empty string')
          if (editor !== undefined && (typeof editor !== 'string' || editor.trim() === '')) return fail('invalid-argument', 'plugin-open editor must be a non-empty string')
          if (panel !== undefined && editor !== undefined) return fail('invalid-argument', 'plugin-open accepts only one of panel or editor')
          return { ok: true, action, data: await deps.hub.pluginOpen({ plugin, panel: panel as string | undefined, editor: editor as string | undefined }) }
        }
        case 'plugin-shot': {
          if (args.confirm !== true) return fail('invalid-argument', 'plugin-shot ... — pass confirm:true to proceed')
          const plugin = requiredString(args, 'plugin')
          const panel = typedArg<string>(args, 'panel', 'string', action)
          const editor = typedArg<string>(args, 'editor', 'string', action)
          const statusBar = typedArg<boolean>(args, 'statusBar', 'boolean', action)
          const window = typedArg<boolean>(args, 'window', 'boolean', action)
          const theme = typedArg<string>(args, 'theme', 'string', action)
          const act = typedArg<string>(args, 'act', 'string', action)
          const inPlace = typedArg<boolean>(args, 'inPlace', 'boolean', action)
          const scenario = typedArg<string>(args, 'scenario', 'string', action)
          const out = typedArg<string>(args, 'out', 'string', action)
          const width = args.width
          const height = args.height
          for (const [key, value] of Object.entries({ width, height })) {
            if (value !== undefined && (typeof value !== 'number' || !Number.isInteger(value) || value <= 0)) {
              return fail('invalid-argument', `plugin-shot ${key} must be a positive integer`)
            }
          }
          if (theme !== undefined && theme !== 'light' && theme !== 'dark') return fail('invalid-argument', 'plugin-shot theme must be light or dark')
          const selectorCount = [panel !== undefined, editor !== undefined, statusBar === true, window === true].filter(Boolean).length
          if (selectorCount > 1) return fail('invalid-argument', 'plugin-shot accepts only one of panel, editor, statusBar, or window')
          if (act !== undefined && scenario !== undefined) return fail('invalid-argument', 'plugin-shot act and scenario are mutually exclusive')
          if (inPlace === true && act === undefined) return fail('invalid-argument', 'plugin-shot inPlace requires act')
          if (act !== undefined) {
            try { JSON.parse(act) } catch { return fail('invalid-argument', 'plugin-shot act must be valid JSON') }
          }
          if (out !== undefined && !isAllowedWriteRoot(out)) return fail('policy-denied', 'plugin-shot --out must be inside an authorized output root (Orca workspaces, the current workspace, the temp dir, or ORCA_ALLOWED_OUTPUT_ROOTS); got ' + out)
          return { ok: true, action, data: await deps.hub.pluginShot({ plugin, panel, editor, statusBar, window, theme: theme as 'light' | 'dark' | undefined, width: width as number | undefined, height: height as number | undefined, act, inPlace, scenario, out, ...remoteOf(args) }) }
        }
        // ---- W2127 B2 branches ----
        case 'terminal-show':
          return { ok: true, action, data: await deps.hub.terminalShow({ terminal: requiredString(args, 'terminal') }) }
        case 'terminal-rename':
          return { ok: true, action, data: await deps.hub.terminalRename({
            terminal: requiredString(args, 'terminal'),
            title: typeof args.title === 'string' ? args.title : undefined,
          }) }
        case 'chat-rename':
          if (args.confirm !== true) return fail('invalid-argument', 'chat-rename renames a chat tab (reversible write) — pass confirm:true to proceed')
          return { ok: true, action, data: await deps.hub.chatRename({
            name: requiredString(args, 'name'),
            sessionId: typedArg<string>(args, 'sessionId', 'string', action),
            ...remoteOf(args),
          }) }
        case 'host-name': {
          const hasName = args.name !== undefined
          if (hasName && typeof args.name !== 'string') return fail('invalid-argument', 'host-name name must be a string (got ' + typeof args.name + ')')
          if (hasName && args.confirm !== true) return fail('invalid-argument', 'host-name changes the host name (write) — pass confirm:true to proceed')
          return { ok: true, action, data: await deps.hub.hostName({
            name: hasName ? args.name as string : undefined,
            ...remoteOf(args),
          }) }
        }
        case 'bot-google-setup-need-user': {
          if (args.confirm !== true) return fail('invalid-argument', 'bot-google-setup need-user hands a setup step to the user (writes setup state) — pass confirm:true to proceed'); const step = requiredString(args, 'step'), note = requiredString(args, 'note')
          return { ok: true, action, data: await deps.hub.botGoogleSetupNeedUser({ step, note }) } }
        case 'bot-google-setup-start': {
          if (args.confirm !== true) return fail('invalid-argument', 'bot google-setup start starts the Google connection setup flow (external auth write) — pass confirm:true to proceed'); const mode = typedArg<string>(args, 'mode', 'string', action), page = typedArg<string>(args, 'page', 'string', action), newApp = typedArg<boolean>(args, 'newApp', 'boolean', action); if (mode !== undefined && mode !== 'do-it-for-me' && mode !== 'guide-here' && mode !== 'guide-browser') return fail('invalid-argument', 'bot-google-setup-start mode must be do-it-for-me, guide-here, or guide-browser'); if (page !== undefined && page.trim() === '') return fail('invalid-argument', 'bot-google-setup-start page must be a non-empty string'); return { ok: true, action, data: await deps.hub.botGoogleSetupStart({ mode, page, newApp, ...remoteOf(args) }) } }
        case 'bot-google-setup-step': {
          if (args.confirm !== true) return fail('invalid-argument', 'bot google-setup step records a Google setup step status (external auth write) — pass confirm:true to proceed'); const step = requiredString(args, 'step'), status = requiredString(args, 'status'), note = typedArg<string>(args, 'note', 'string', action); if (!['account', 'project', 'apis', 'branding', 'links', 'publish', 'client', 'connect'].includes(step)) return fail('invalid-argument', 'bot-google-setup-step step must be account, project, apis, branding, links, publish, client, or connect'); if (!['active', 'done', 'skipped', 'failed', 'pending'].includes(status)) return fail('invalid-argument', 'bot-google-setup-step status must be active, done, skipped, failed, or pending'); if (note !== undefined && note.trim() === '') return fail('invalid-argument', 'bot-google-setup-step note must be a non-empty string'); return { ok: true, action, data: await deps.hub.botGoogleSetupStep({ step, status, note, ...remoteOf(args) }) } }
        case 'bot-google-setup-set': {
          if (args.confirm !== true) return fail('invalid-argument', 'bot google-setup set writes Google setup answers (account/project/services) (external auth write) — pass confirm:true to proceed'); const account = typedArg<string>(args, 'account', 'string', action), accounts = typedArg<string>(args, 'accounts', 'string', action), kind = typedArg<string>(args, 'kind', 'string', action), project = typedArg<string>(args, 'project', 'string', action), services = typedArg<string>(args, 'services', 'string', action), page = typedArg<string>(args, 'page', 'string', action); for (const [key, value] of Object.entries({ account, accounts, project, services, page })) if (value !== undefined && value.trim() === '') return fail('invalid-argument', `bot-google-setup-set ${key} must be a non-empty string`); if (kind !== undefined && kind !== 'work' && kind !== 'personal') return fail('invalid-argument', 'bot-google-setup-set kind must be work or personal'); return { ok: true, action, data: await deps.hub.botGoogleSetupSet({ account, accounts, kind: kind as 'work' | 'personal' | undefined, project, services, page, ...remoteOf(args) }) } }
        case 'bot-google-setup-answer': {
          if (args.confirm !== true) return fail('invalid-argument', 'bot google-setup answer records the owner typed answer to a setup card (external auth write) — pass confirm:true to proceed'); const path = requiredString(args, 'path'), values = requiredString(args, 'values'), card = typedArg<string>(args, 'card', 'string', action); if (card !== undefined && card.trim() === '') return fail('invalid-argument', 'bot-google-setup-answer card must be a non-empty string'); return { ok: true, action, data: await deps.hub.botGoogleSetupAnswer({ path, values, card, ...remoteOf(args) }) } }
        case 'bot-google-setup-done': {
          if (args.confirm !== true) return fail('invalid-argument', 'bot google-setup done completes the Google connection (external auth write) — pass confirm:true to proceed'); typedArg<string>(args, 'pairingCode', 'string', action); typedArg<string>(args, 'environment', 'string', action); return { ok: true, action, data: await deps.hub.botGoogleSetupDone({ ...remoteOf(args) }) } }
        case 'bot-google-setup-fail': {
          if (args.confirm !== true) return fail('invalid-argument', 'bot google-setup fail ends the Google setup with a failure (external auth write) — pass confirm:true to proceed'); const error = requiredString(args, 'error'); typedArg<string>(args, 'pairingCode', 'string', action); typedArg<string>(args, 'environment', 'string', action); return { ok: true, action, data: await deps.hub.botGoogleSetupFail({ error, ...remoteOf(args) }) } }
        case 'bot-create': {
          const name = requiredString(args, 'name'), purpose = requiredString(args, 'purpose'); const on = typedArg<string>(args, 'on', 'string', action); const template = typedArg<string>(args, 'template', 'string', action); const agent = typedArg<string>(args, 'agent', 'string', action)
          const model = typedArg<string>(args, 'model', 'string', action); const effort = typedArg<string>(args, 'effort', 'string', action)
          const watches = typedArg<string>(args, 'watches', 'string', action)
          const does = typedArg<string>(args, 'does', 'string', action)
          const reports = typedArg<string>(args, 'reports', 'string', action)
          const rawWorktree = args.worktree
          if (rawWorktree !== undefined) {
            const worktrees = Array.isArray(rawWorktree) ? rawWorktree : [rawWorktree]
            if (worktrees.some((worktree) => typeof worktree !== 'string' || worktree.trim() === '')) return fail('invalid-argument', 'bot-create worktree entries must be non-empty strings')
          }
          return { ok: true, action, data: await deps.hub.botCreate({
            name, purpose, on, template, agent, model, effort, watches, does, reports,
            worktree: rawWorktree as string | string[] | undefined,
          }) }
        }
        case 'bot-composio-setup':
          if (args.confirm !== true) return fail('invalid-argument', 'bot composio setup configures a Composio app connection for the bot (external integration write) — pass confirm:true to proceed'); { const app = typedArg<string>(args, 'app', 'string', action), name = typedArg<string>(args, 'name', 'string', action); return { ok: true, action, data: await deps.hub.botComposioSetup({ app, name, ...remoteOf(args) }) } }
        case 'bot-composio-events':
          if (args.confirm !== true) return fail('invalid-argument', 'bot composio events enables a Composio trigger and stores its signing secret (external integration write) — pass confirm:true to proceed'); return { ok: true, action, data: await deps.hub.botComposioEvents({ hook: requiredString(args, 'hook'), trigger: requiredString(args, 'trigger'), config: args.config === undefined ? undefined : optionalJsonConfig(args, action), ...remoteOf(args) }) }
        case 'bot-tools-connect':
          if (args.confirm !== true) return fail('invalid-argument', 'bot tools connect starts the login/connection flow for a bot MCP tool (external auth write) — pass confirm:true to proceed'); { const name = requiredString(args, 'name'), finish = typedArg<string>(args, 'finish', 'string', action), bot = typedArg<string>(args, 'bot', 'string', action); return { ok: true, action, data: await deps.hub.botToolsConnect({ name, finish, bot, ...remoteOf(args) }) } }
        case 'bot-post': {
          if (args.confirm !== true) return fail('invalid-argument', 'bot-post sends a message to the bot owner in their paired chat (external send) — pass confirm:true to proceed'); const text = typedArg<string>(args, 'text', 'string', action), textFile = typedArg<string>(args, 'textFile', 'string', action), bot = typedArg<string>(args, 'bot', 'string', action)
          if ((text !== undefined) === (textFile !== undefined)) return fail('invalid-argument', 'bot-post requires exactly one of text or textFile'); return { ok: true, action, data: await deps.hub.botPost({ text, textFile, bot, ...remoteOf(args) }) } }
        case 'bot-reply': {
          if (args.confirm !== true) return fail('invalid-argument', 'bot-reply posts a reply to the external thread that woke the bot (external send) — pass confirm:true to proceed')
          const text = typedArg<string>(args, 'text', 'string', action), textFile = typedArg<string>(args, 'textFile', 'string', action), react = typedArg<string>(args, 'react', 'string', action), cardFile = typedArg<string>(args, 'cardFile', 'string', action), leaveThread = typedArg<boolean>(args, 'leaveThread', 'boolean', action)
          return { ok: true, action, data: await deps.hub.botReply({ text, textFile, react, cardFile, leaveThread, choice: args.choice as string | string[] | undefined, ...botReplyInput(args, action), ...remoteOf(args) }) }
        }
        case 'docs-create':
          if (args.confirm !== true) return fail('invalid-argument', 'docs-create creates a new Google Doc (external write) — pass confirm:true to proceed')
          return { ok: true, action, data: await deps.hub.docsCreate({ title: requiredString(args, 'title'), body: typedArg<string>(args, 'body', 'string', action), bodyFile: typedArg<string>(args, 'bodyFile', 'string', action), folder: typedArg<string>(args, 'folder', 'string', action), account: typedArg<string>(args, 'account', 'string', action), ...remoteOf(args) }) }
        case 'docs-append':
          if (args.confirm !== true) return fail('invalid-argument', 'docs-append appends markdown to an existing Google Doc (external write) — pass confirm:true to proceed')
          { const doc = requiredString(args, 'doc'), body = typedArg<string>(args, 'body', 'string', action), bodyFile = typedArg<string>(args, 'bodyFile', 'string', action), account = typedArg<string>(args, 'account', 'string', action); if ((body !== undefined) === (bodyFile !== undefined)) return fail('invalid-argument', 'docs-append requires exactly one of body or bodyFile'); return { ok: true, action, data: await deps.hub.docsAppend({ doc, body, bodyFile, account, ...remoteOf(args) }) } }
        case 'sheets-create':
          if (args.confirm !== true) return fail('invalid-argument', 'sheets-create creates a new Google Sheet (external write) — pass confirm:true to proceed')
          return { ok: true, action, data: await deps.hub.sheetsCreate({ title: requiredString(args, 'title'), account: typedArg<string>(args, 'account', 'string', action), ...remoteOf(args) }) }
        case 'sheets-append':
          if (args.confirm !== true) return fail('invalid-argument', 'sheets-append appends rows to a Google Sheet (external write) — pass confirm:true to proceed')
          { const sheet = requiredString(args, 'sheet'), tab = typedArg<string>(args, 'tab', 'string', action), values = typedArg<string>(args, 'values', 'string', action), valuesFile = typedArg<string>(args, 'valuesFile', 'string', action), formulas = typedArg<boolean>(args, 'formulas', 'boolean', action), account = typedArg<string>(args, 'account', 'string', action); if ((values !== undefined) === (valuesFile !== undefined)) return fail('invalid-argument', 'sheets-append requires exactly one of values or valuesFile'); try { if (values !== undefined) JSON.parse(values) } catch { return fail('invalid-argument', 'sheets-append values must be valid JSON') } return { ok: true, action, data: await deps.hub.sheetsAppend({ sheet, tab, values, valuesFile, formulas, account, ...remoteOf(args) }) } }
        case 'drive-upload':
          if (args.confirm !== true) return fail('invalid-argument', 'drive-upload uploads a local file to Google Drive (external write) — pass confirm:true to proceed')
          { const path = requiredString(args, 'path'), folder = typedArg<string>(args, 'folder', 'string', action), convert = typedArg<boolean>(args, 'convert', 'boolean', action), account = typedArg<string>(args, 'account', 'string', action); return { ok: true, action, data: await deps.hub.driveUpload({ path, folder, convert, account, ...remoteOf(args) }) } }
        case 'skills-share':
          if (args.confirm !== true) return fail('invalid-argument', 'skills-share publishes a skill bundle as an unlisted share link (external publish) — pass confirm:true to proceed')
          { const rawSkills = args.skill; const skills = rawSkills === undefined ? [] : Array.isArray(rawSkills) ? rawSkills : [rawSkills]; if (skills.length === 0 || skills.some((skill) => typeof skill !== 'string' || skill.trim() === '')) return fail('invalid-argument', 'skills-share requires one or more non-empty skill selectors'); const bundleName = requiredString(args, 'bundleName'); const releaseNotes = typedArg<string>(args, 'releaseNotes', 'string', action); return { ok: true, action, data: await deps.hub.skillsShare({ skill: skills as string[], bundleName, releaseNotes, ...remoteOf(args) }) } }
        case 'bot-import-plan':
          typedArg<boolean>(args, 'confirm', 'boolean', action); return { ok: true, action, data: await deps.hub.botImportPlan({ file: requiredString(args, 'file') }) }
        case 'bot-import-done':
          typedArg<boolean>(args, 'confirm', 'boolean', action); return { ok: true, action, data: await deps.hub.botImportDone({ file: requiredString(args, 'file') }) }
        case 'automations-watch-pr':
          if (args.confirm !== true) return fail('invalid-argument', 'automations-watch-pr creates a one-shot watcher automation on a GitHub PR (persistent side effect) — pass confirm:true to proceed'); typedArg<string>(args, 'by', 'string', action); typedArg<string>(args, 'runsIn', 'string', action); typedArg<string>(args, 'resultsTo', 'string', action); return { ok: true, action, data: await deps.hub.automationsWatchPr({ ...automationsWatchPrInput(args, action), ...remoteOf(args) }) };
        case 'artifacts-share':
          { if (args.confirm !== true) return fail('invalid-argument', 'artifacts-share uploads and shares an HTML/Markdown artifact (external publish) — pass confirm:true to proceed'); return { ok: true, action, data: await deps.hub.artifactsShare({ file: requiredString(args, 'file'), apiUrl: typedArg<string>(args, 'apiUrl', 'string', action) }) } }
        case 'artifacts-update':
          { if (args.confirm !== true) return fail('invalid-argument', 'artifacts-update overwrites an already-shared artifact (external write) — pass confirm:true to proceed'); return { ok: true, action, data: await deps.hub.artifactsUpdate({ file: requiredString(args, 'file'), apiUrl: typedArg<string>(args, 'apiUrl', 'string', action) }) } }
        case 'artifacts-delete':
          { if (args.confirm !== true) return fail('invalid-argument', 'artifacts-delete deletes a shared artifact (DESTRUCTIVE external write) — pass confirm:true to proceed'); if (args.confirmDestructive !== true) return fail('invalid-argument', 'artifacts-delete is destructive: pass confirmDestructive:true as well (second confirmation)'); return { ok: true, action, data: await deps.hub.artifactsDelete({ id: requiredString(args, 'id'), apiUrl: typedArg<string>(args, 'apiUrl', 'string', action) }) } }
        case 'artifacts-unshare':
          { if (args.confirm !== true) return fail('invalid-argument', 'artifacts-unshare removes the share link of an artifact (DESTRUCTIVE external write) — pass confirm:true to proceed'); if (args.confirmDestructive !== true) return fail('invalid-argument', 'artifacts-unshare is destructive: pass confirmDestructive:true as well (second confirmation)'); return { ok: true, action, data: await deps.hub.artifactsUnshare({ file: requiredString(args, 'file'), apiUrl: typedArg<string>(args, 'apiUrl', 'string', action) }) } }
        case 'bot-chats-open': {
          if (args.confirm !== true) return fail('invalid-argument', 'bot-chats-open opens a bot chat tab in its tab bar (GUI state change) — pass confirm:true to proceed')
          const chat = args.chat, bot = args.bot, focus = args.focus
          if (typeof chat !== 'string' || chat.trim() === '') return fail('invalid-argument', 'bot-chats-open requires a non-empty chat id string')
          if (bot !== undefined && (typeof bot !== 'string' || bot.trim() === '')) return fail('invalid-argument', 'bot-chats-open bot must be a non-empty string')
          if (focus !== undefined && typeof focus !== 'boolean') return fail('invalid-argument', 'bot-chats-open focus must be a boolean')
          return { ok: true, action, data: await deps.hub.botChatsOpen({ chat, bot: bot as string | undefined, focus: focus as boolean | undefined }) }
        }
        case 'terminal-set-pane-title':
          return { ok: true, action, data: await deps.hub.terminalSetPaneTitle({ terminal: requiredString(args, 'terminal'), title: requiredString(args, 'title') }) }
        case 'terminal-split':
          // W2129: splitting with a command RUNS that command in a new pane —
          // an execution effect, same class as terminal-send. Strict === true:
          // "true"/1/"1"/objects must all be refused.
          if (typeof args.command === 'string' && args.command.trim() !== '' && args.confirm !== true) {
            return fail('invalid-argument', 'terminal-split --command executes the command in a new pane (execution effect) — pass confirm:true (boolean) to proceed, or split without --command')
          }
          return { ok: true, action, data: await deps.hub.terminalSplit({
            terminal: requiredString(args, 'terminal'),
            direction: typeof args.direction === 'string' ? args.direction : undefined,
            command: typeof args.command === 'string' ? args.command : undefined,
            keepOpen: args.keepOpen === true,
          }) }
        case 'terminal-switch':
          // Orca's own note: agents should run this only when the user asked to switch.
          return { ok: true, action, data: await deps.hub.terminalSwitch({ terminal: requiredString(args, 'terminal') }) }
        case 'worktree-activate':
          return { ok: true, action, data: await deps.hub.worktreeActivate(requiredString(args, 'worktree')) }
        case 'worktree-current':
          return { ok: true, action, data: await deps.hub.worktreeCurrent() }
        case 'worktree-set':
          return { ok: true, action, data: await deps.hub.worktreeSet({
            worktree: requiredString(args, 'worktree'),
            displayName: typeof args.displayName === 'string' ? args.displayName : undefined,
            issue: typeof args.issue === 'string' ? args.issue : undefined,
            pr: typeof args.pr === 'string' ? args.pr : undefined,
            linearIssue: typeof args.linearIssue === 'string' ? args.linearIssue : undefined,
            comment: typeof args.comment === 'string' ? args.comment : undefined,
            workspaceStatus: typeof args.workspaceStatus === 'string' ? args.workspaceStatus : undefined,
            unread: args.unread === true,
            read: args.read === true,
          }) }
        case 'agent-hooks-on':
          // W2129: turns agent hooks on for the whole Orca host — confirm required.
          if (args.confirm !== true) {
            return fail('invalid-argument', 'agent-hooks-on changes global agent hooks state (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.agentHooksOn() }
        case 'agent-hooks-off':
          // W2129: turns agent hooks off for the whole Orca host — confirm required.
          if (args.confirm !== true) {
            return fail('invalid-argument', 'agent-hooks-off changes global agent hooks state (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.agentHooksOff() }
        case 'agent-hooks-prepare-codex':
          return { ok: true, action, data: await deps.hub.agentHooksPrepareCodex() }
        case 'agent-hooks-status':
          return { ok: true, action, data: await deps.hub.agentHooksStatus() }
        case 'file-open':
          return { ok: true, action, data: await deps.hub.fileOpen({
            path: requiredString(args, 'path'),
            line: typeof args.line === 'number' ? args.line : undefined,
            column: typeof args.column === 'number' ? args.column : undefined,
            worktree: typeof args.worktree === 'string' ? args.worktree : undefined,
            focus: args.focus === true,
          }) }
        case 'file-open-changed':
          return { ok: true, action, data: await deps.hub.fileOpenChanged({
            mode: typeof args.mode === 'string' ? args.mode : undefined,
            worktree: typeof args.worktree === 'string' ? args.worktree : undefined,
            focus: args.focus === true,
          }) }
        case 'project-setup-clone':
          // W2129: cloning writes a repository to the host filesystem — confirm required.
          if (args.confirm !== true) {
            return fail('invalid-argument', 'project-setup-clone clones a repository to the host path (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.projectSetupClone({
            project: requiredString(args, 'project'),
            host: requiredString(args, 'host'),
            url: requiredString(args, 'url'),
            destination: requiredString(args, 'destination'),
            folderName: typeof args.folderName === 'string' ? args.folderName : undefined,
            displayName: typeof args.displayName === 'string' ? args.displayName : undefined,
          }) }
        case 'project-setup-create':
          return { ok: true, action, data: await deps.hub.projectSetupCreate({
            project: requiredString(args, 'project'),
            host: requiredString(args, 'host'),
            setupId: typeof args.setupId === 'string' ? args.setupId : undefined,
            path: typeof args.path === 'string' ? args.path : undefined,
            kind: typeof args.kind === 'string' ? args.kind : undefined,
            displayName: typeof args.displayName === 'string' ? args.displayName : undefined,
            worktreeBasePath: typeof args.worktreeBasePath === 'string' ? args.worktreeBasePath : undefined,
            gitUsername: typeof args.gitUsername === 'string' ? args.gitUsername : undefined,
            state: typeof args.state === 'string' ? args.state : undefined,
            method: typeof args.method === 'string' ? args.method : undefined,
          }) }
        case 'project-setup-delete':
          if (args.force === true && args.confirm !== true) {
            return fail('invalid-argument', 'project-setup-delete --force discards the setup record (DESTRUCTIVE) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.projectSetupDelete({
            setupId: requiredString(args, 'setupId'),
            host: typeof args.host === 'string' ? args.host : undefined,
            force: args.force === true,
          }) }
        case 'project-setup-update':
          return { ok: true, action, data: await deps.hub.projectSetupUpdate({
            setupId: requiredString(args, 'setupId'),
            host: typeof args.host === 'string' ? args.host : undefined,
            displayName: typeof args.displayName === 'string' ? args.displayName : undefined,
            path: typeof args.path === 'string' ? args.path : undefined,
            worktreeBasePath: typeof args.worktreeBasePath === 'string' ? args.worktreeBasePath : undefined,
            gitUsername: typeof args.gitUsername === 'string' ? args.gitUsername : undefined,
            kind: typeof args.kind === 'string' ? args.kind : undefined,
            state: typeof args.state === 'string' ? args.state : undefined,
            method: typeof args.method === 'string' ? args.method : undefined,
          }) }
        case 'repo-hide':
          return { ok: true, action, data: await deps.hub.repoHide({
            repo: requiredString(args, 'repo'),
            host: typeof args.host === 'string' ? args.host : undefined,
          }) }
        case 'repo-unhide':
          return { ok: true, action, data: await deps.hub.repoUnhide({
            repo: requiredString(args, 'repo'),
            host: typeof args.host === 'string' ? args.host : undefined,
          }) }
        case 'repo-search-refs':
          return { ok: true, action, data: await deps.hub.repoSearchRefs({
            repo: requiredString(args, 'repo'),
            query: requiredString(args, 'query'),
            limit: typeof args.limit === 'number' ? args.limit : undefined,
          }) }
        case 'repo-set-base-ref':
          return { ok: true, action, data: await deps.hub.repoSetBaseRef({
            repo: requiredString(args, 'repo'),
            ref: requiredString(args, 'ref'),
          }) }
        case 'repo-set':
          return { ok: true, action, data: await deps.hub.repoSet({
            repo: requiredString(args, 'repo'),
            externalWorktreeVisibility: typeof args.externalWorktreeVisibility === 'string' ? args.externalWorktreeVisibility : undefined,
            browserProfile: typeof args.browserProfile === 'string' ? args.browserProfile : undefined,
          }) }
    default:
      return undefined
  }
}
