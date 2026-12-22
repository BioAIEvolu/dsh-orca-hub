import { fail, type HubToolDeps, requiredString, typedArg } from './tools-shared.ts'
import { remoteOf } from './tools-shared.ts'

/**
 * W2145 B3: read-only branch table (15 actions). Pure reads — no confirm, no ledger.
 * W2511 T3C / W2524 T3B: confirmed-write exceptions in this family module include account-add, account-rm, account-select, environment-add, environment-rm, environment-rollback, and plugin-restart.
 */
export async function readonlySwitch(action: string, args: Record<string, unknown>, deps: HubToolDeps): Promise<Record<string, unknown> | undefined> {
  switch (action) {
    case 'account-add':
      if (args.confirm !== true) return fail('invalid-argument', 'account add starts an Orca agent account sign-in (credential write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.accountAdd({
        agent: args.agent as string | undefined,
        label: args.label as string | undefined,
        integration: args.integration as string | undefined,
        method: args.method as string | undefined,
        answer: args.answer as string | string[] | undefined,
      }) }
    case 'account-rm':
      if (args.confirm !== true) return fail('invalid-argument', 'account rm removes an Orca agent account (destructive credential write) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'account-rm is destructive: pass confirmDestructive:true as well (second confirmation)')
      return { ok: true, action, data: await deps.hub.accountRm({
        agent: args.agent as string,
        account: args.account as string,
      }) }
    case 'account-select':
      if (args.confirm !== true) return fail('invalid-argument', 'account select switches the active Orca agent account (changes the identity of later calls) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.accountSelect({
        agent: args.agent as string,
        account: args.account as string,
      }) }
    case 'account-list':
      return { ok: true, action, data: await deps.hub.accountList({ agent: typeof args.agent === 'string' ? args.agent : undefined }) }
    case 'auth-login':
      if (args.confirm !== true) return fail('invalid-argument', 'auth login signs this Orca host in to the Orca account (prints a sign-in link and code) — pass confirm:true to proceed')
      { const org = typedArg<string>(args, 'org', 'string', action), useSwitch = typedArg<boolean>(args, 'switch', 'boolean', action)
        typedArg<string>(args, 'pairingCode', 'string', action)
        typedArg<string>(args, 'environment', 'string', action)
        return { ok: true, action, data: await deps.hub.authLogin({ org, switch: useSwitch, ...remoteOf(args) }) } }
    case 'auth-logout':
      if (args.confirm !== true) return fail('invalid-argument', 'auth logout signs this Orca host out of the Orca account (destructive auth write) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'auth-logout is destructive: pass confirmDestructive:true as well (second confirmation)')
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.authLogout({ ...remoteOf(args) }) }
    case 'auth-status':
      return { ok: true, action, data: await deps.hub.authStatus() }
    case 'artifacts-list':
      return { ok: true, action, data: await deps.hub.artifactsList({ cursor: typeof args.cursor === 'string' ? args.cursor : undefined }) }
    case 'automations-list':
      return { ok: true, action, data: await deps.hub.automationsList() }
    case 'automations-runs':
      return { ok: true, action, data: await deps.hub.automationsRuns({
        automationId: typeof args.automationId === 'string' ? args.automationId : undefined,
        limit: typeof args.limit === 'number' ? args.limit : undefined,
        cursor: typeof args.cursor === 'string' ? args.cursor : undefined,
      }) }
    case 'automations-show':
      return { ok: true, action, data: await deps.hub.automationsShow({
        automationId: typeof args.automationId === 'string' ? args.automationId : '',
      }) }
    case 'automations-trigger-options':
      return { ok: true, action, data: await deps.hub.automationsTriggerOptions({
        bot: typeof args.bot === 'string' ? args.bot : undefined,
        source: typeof args.source === 'string' ? args.source : undefined,
      }) }
    case 'bot-asks':
      return { ok: true, action, data: await deps.hub.botAsks() }
    case 'bot-chats':
      return { ok: true, action, data: await deps.hub.botChats({
        bot: typeof args.bot === 'string' ? args.bot : undefined,
        all: args.all === true,
      }) }
    case 'bot-connectors':
      return { ok: true, action, data: await deps.hub.botConnectors() }
    case 'bot-list':
      return { ok: true, action, data: await deps.hub.botList() }
    case 'bot-tools':
      return { ok: true, action, data: await deps.hub.botTools({ bot: typeof args.bot === 'string' ? args.bot : undefined }) }
    case 'skills-get':
      return { ok: true, action, data: await deps.hub.skillsGet({
        topic: typeof args.topic === 'string' ? args.topic : '',
        full: args.full === true,
        reference: typeof args.reference === 'string' ? args.reference : undefined,
        references: args.references === true,
      }) }
    case 'skills-installed':
      return { ok: true, action, data: await deps.hub.skillsInstalled() }
    case 'skills-list':
      return { ok: true, action, data: await deps.hub.skillsList() }
    // ---- W2260 B1: local pure reads (12) — plain reads, no confirm, no ledger.
    case 'window-list':
      return { ok: true, action, data: await deps.hub.windowList() }
    case 'diagnostics-memory':
      return { ok: true, action, data: await deps.hub.diagnosticsMemory({
        pairingCode: typeof args.pairingCode === 'string' ? args.pairingCode : undefined,
        environment: typeof args.environment === 'string' ? args.environment : undefined,
      }) }
    case 'mcp-list':
      return { ok: true, action, data: await deps.hub.mcpList({
        pairingCode: typeof args.pairingCode === 'string' ? args.pairingCode : undefined,
        environment: typeof args.environment === 'string' ? args.environment : undefined,
      }) }
    case 'vm-recipe-doctor':
      return { ok: true, action, data: await deps.hub.vmRecipeDoctor({
        recipeId: requiredString(args, 'recipeId'),
        repoPath: typeof args.repoPath === 'string' ? args.repoPath : undefined,
      }) }
    case 'terminal-daemon-status':
      return { ok: true, action, data: await deps.hub.terminalDaemonStatus({
        pairingCode: typeof args.pairingCode === 'string' ? args.pairingCode : undefined,
        environment: typeof args.environment === 'string' ? args.environment : undefined,
      }) }
    case 'terminal-daemon-restart':
      if (args.confirm !== true) return fail('invalid-argument', 'terminal-daemon restart restarts the terminal daemon (destructive: ENDS every process running in its terminals) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'terminal-daemon-restart is destructive: pass confirmDestructive:true as well (second confirmation)')
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.terminalDaemonRestart({ ...remoteOf(args) }) }
    case 'cookie-sources':
      return { ok: true, action, data: await deps.hub.cookieSources({
        pairingCode: typeof args.pairingCode === 'string' ? args.pairingCode : undefined,
        environment: typeof args.environment === 'string' ? args.environment : undefined,
      }) }
    case 'ports':
      return { ok: true, action, data: await deps.hub.ports({
        worktree: typeof args.worktree === 'string' ? args.worktree : undefined,
        all: args.all === true,
        pairingCode: typeof args.pairingCode === 'string' ? args.pairingCode : undefined,
        environment: typeof args.environment === 'string' ? args.environment : undefined,
      }) }
    case 'host-list':
      return { ok: true, action, data: await deps.hub.hostList({
        includeWsl: args.includeWsl === true,
      }) }
    case 'host-rm':
      if (args.confirm !== true) return fail('invalid-argument', 'host rm removes a saved SSH target from this Orca host (destructive write) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'host-rm is destructive: pass confirmDestructive:true as well (second confirmation)')
      return { ok: true, action, data: await deps.hub.hostRm({
        host: requiredString(args, 'host'),
      }) }
    case 'serve-service-status':
      return { ok: true, action, data: await deps.hub.serveServiceStatus() }
    case 'serve-reset-identity':
      if (args.confirm !== true) return fail('invalid-argument', 'serve reset-identity replaces the pairing key and removes every paired device (destructive) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'serve-reset-identity is destructive: pass confirmDestructive:true as well (second confirmation)')
      return { ok: true, action, data: await deps.hub.serveResetIdentity() }
    case 'serve-restore-resume':
      if (args.confirm !== true) return fail('invalid-argument', 'serve restore resume clears the paused automatic session restore of the running Orca (starts resumed sessions) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.serveRestoreResume() }
    case 'serve-service-install':
      if (args.confirm !== true) return fail('invalid-argument', 'serve service install installs an Orca runtime service (persistent system change; not available on Windows yet) — pass confirm:true to proceed')
      { const port = args.port as number | undefined
        const bind = typedArg<string>(args, 'bind', 'string', action)
        const pairingAddress = typedArg<string>(args, 'pairingAddress', 'string', action)
        const allowPublic = typedArg<boolean>(args, 'allowPublic', 'boolean', action)
        const refusePublic = typedArg<boolean>(args, 'refusePublic', 'boolean', action)
        const command = typedArg<string>(args, 'command', 'string', action)
        const dryRun = typedArg<boolean>(args, 'dryRun', 'boolean', action)
        return { ok: true, action, data: await deps.hub.serveServiceInstall({ port, bind, pairingAddress, allowPublic, refusePublic, command, dryRun }) } }
    case 'serve-service-uninstall':
      if (args.confirm !== true) return fail('invalid-argument', 'serve service uninstall stops and removes the Orca runtime service (destructive) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'serve-service-uninstall is destructive: pass confirmDestructive:true as well (second confirmation)')
      return { ok: true, action, data: await deps.hub.serveServiceUninstall() }
    case 'serve':
      if (args.confirm !== true) return fail('invalid-argument', 'serve starts a long-running Orca runtime server on this machine (new listening endpoint) — pass confirm:true to proceed')
      if (args.pairingCode !== undefined || args.environment !== undefined) return fail('invalid-argument', 'serve is local and does not accept remote target selectors')
      { const port = args.port as number | undefined
        const bind = typedArg<string>(args, 'bind', 'string', action)
        const pairingAddress = typedArg<string>(args, 'pairingAddress', 'string', action)
        const allowPublic = typedArg<boolean>(args, 'allowPublic', 'boolean', action)
        const refusePublic = typedArg<boolean>(args, 'refusePublic', 'boolean', action)
        const mobilePairing = typedArg<boolean>(args, 'mobilePairing', 'boolean', action)
        const noPairing = typedArg<boolean>(args, 'noPairing', 'boolean', action)
        const grantDesktopControl = typedArg<boolean>(args, 'grantDesktopControl', 'boolean', action)
        const projectRoot = typedArg<string>(args, 'projectRoot', 'string', action)
        const recipeJson = typedArg<boolean>(args, 'recipeJson', 'boolean', action)
        const supervise = typedArg<boolean>(args, 'supervise', 'boolean', action)
        const force = typedArg<boolean>(args, 'force', 'boolean', action)
        const reclaimStaleLock = typedArg<boolean>(args, 'reclaimStaleLock', 'boolean', action)
        const dataRoot = typedArg<string>(args, 'dataRoot', 'string', action)
        const yes = typedArg<boolean>(args, 'yes', 'boolean', action)
        return { ok: true, action, data: await deps.hub.serve({
          port, bind, pairingAddress, allowPublic, refusePublic, mobilePairing, noPairing, grantDesktopControl,
          projectRoot, recipeJson, supervise, force, reclaimStaleLock, dataRoot, yes,
        }) } }
    case 'environment-list':
      return { ok: true, action, data: await deps.hub.environmentList() }
    case 'environment-show':
      return { ok: true, action, data: await deps.hub.environmentShow({
        environment: requiredString(args, 'environment'),
      }) }
    case 'environment-add':
      if (args.confirm !== true) return fail('invalid-argument', 'environment add saves a remote Orca runtime environment from a pairing code (credential-adjacent write) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.environmentAdd({
        name: requiredString(args, 'name'),
        pairingCode: requiredString(args, 'pairingCode'),
      }) }
    case 'environment-rm':
      if (args.confirm !== true) return fail('invalid-argument', 'environment rm removes a saved Orca runtime environment (destructive write) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'environment-rm is destructive: pass confirmDestructive:true as well (second confirmation)')
      return { ok: true, action, data: await deps.hub.environmentRm({
        environment: requiredString(args, 'environment'),
      }) }
    case 'environment-forget':
      if (args.confirm !== true) return fail('invalid-argument', 'environment forget removes a saved Orca environment without contacting its host (destructive write) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'environment-forget is destructive: pass confirmDestructive:true as well (second confirmation)')
      return { ok: true, action, data: await deps.hub.environmentForget({
        environment: requiredString(args, 'environment'),
      }) }
    case 'environment-rollback':
      if (args.confirm !== true) return fail('invalid-argument', 'environment rollback rolls a managed Orca server back to its previous version (destructive write) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'environment-rollback is destructive: pass confirmDestructive:true as well (second confirmation)')
      return { ok: true, action, data: await deps.hub.environmentRollback({
        environment: requiredString(args, 'environment'),
      }) }
    case 'environment-stop':
      if (args.confirm !== true) return fail('invalid-argument', 'environment stop stops a managed Orca server and removes it from this machine (destructive: its terminals end) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'environment-stop is destructive: pass confirmDestructive:true as well (second confirmation)')
      return { ok: true, action, data: await deps.hub.environmentStop({
        environment: requiredString(args, 'environment'),
      }) }
    case 'environment-cancel-stop':
      if (args.confirm !== true) return fail('invalid-argument', 'environment cancel-stop withdraws a pending managed Orca server stop — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.environmentCancelStop({
        environment: requiredString(args, 'environment'),
      }) }
    case 'environment-update':
      if (args.confirm !== true) return fail('invalid-argument', 'environment update updates a managed Orca server version (may restart over running terminals with force) — pass confirm:true to proceed')
      { const environment = requiredString(args, 'environment')
        const force = typedArg<boolean>(args, 'force', 'boolean', action)
        const yes = typedArg<boolean>(args, 'yes', 'boolean', action)
        if (yes === true && force !== true) return fail('invalid-argument', 'environment-update --yes requires force:true')
        return { ok: true, action, data: await deps.hub.environmentUpdate({ environment, force, yes }) } }
    case 'environment-recover':
      if (args.confirm !== true) return fail('invalid-argument', 'environment recover restores a managed Orca server to its pre-launch snapshot (may discard changed state with acceptChangedState) — pass confirm:true to proceed')
      { const environment = requiredString(args, 'environment')
        const acceptChangedState = typedArg<boolean>(args, 'acceptChangedState', 'boolean', action)
        const yes = typedArg<boolean>(args, 'yes', 'boolean', action)
        if (yes === true && acceptChangedState !== true) return fail('invalid-argument', 'environment-recover --yes requires acceptChangedState:true')
        return { ok: true, action, data: await deps.hub.environmentRecover({ environment, acceptChangedState, yes }) } }
    case 'profile-state-exports':
      return { ok: true, action, data: await deps.hub.profileStateExports({
        profileId: typeof args.profileId === 'string' ? args.profileId : undefined,
      }) }
    case 'profile-state-rollback':
      if (args.confirm !== true) return fail('invalid-argument', 'profile state rollback replaces profile state from a backup/revision or repair (destructive: archives and replaces state) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'profile-state-rollback is destructive: pass confirmDestructive:true as well (second confirmation)')
      { const repair = typedArg<boolean>(args, 'repair', 'boolean', action)
        const backup = typedArg<string>(args, 'backup', 'string', action)
        const revision = typedArg<string>(args, 'revision', 'string', action)
        const currentJson = typedArg<boolean>(args, 'currentJson', 'boolean', action)
        const currentSqlite = typedArg<boolean>(args, 'currentSqlite', 'boolean', action)
        const latestJson = typedArg<boolean>(args, 'latestJson', 'boolean', action)
        const profileId = typedArg<string>(args, 'profileId', 'string', action)
        const selectedModes = Number(repair === true) + Number(backup !== undefined) + Number(revision !== undefined) + Number(currentJson === true) + Number(currentSqlite === true) + Number(latestJson === true)
        if (selectedModes !== 1) return fail('invalid-argument', 'profile-state-rollback requires exactly one mode: repair, backup, revision, currentJson, currentSqlite, or latestJson')
        return { ok: true, action, data: await deps.hub.profileStateRollback({ repair, backup, revision, currentJson, currentSqlite, latestJson, profileId }) } }
  // W2335 B2 T1 余量（19 条外部/GUI 只读）
  case 'vm-env-doctor':
    return { ok: true, action, data: await deps.hub.vmEnvDoctor({ path: typeof args.path === 'string' ? args.path : undefined }) }
  case 'tab-profile-list':
    return { ok: true, action, data: await deps.hub.tabProfileList(remoteOf(args)) }
  case 'tab-profile-show':
    return { ok: true, action, data: await deps.hub.tabProfileShow({
      page: requiredString(args, 'page'),
      worktree: typeof args.worktree === 'string' ? args.worktree : undefined,
      ...remoteOf(args),
    }) }
  case 'pair-devices':
    return { ok: true, action, data: await deps.hub.pairDevices(remoteOf(args)) }
  case 'pair-mobile':
    if (args.confirm !== true) return fail('invalid-argument', 'pair mobile asks the Orca desktop app to show the mobile pairing QR for a host — pass confirm:true to proceed')
    { const targetHost = typedArg<string>(args, 'targetHost', 'string', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.pairMobile({ targetHost, ...remoteOf(args) }) } }
  case 'pair-revoke':
    if (args.confirm !== true) return fail('invalid-argument', 'pair revoke revokes access for a device or access link by ID (destructive: immediately disconnects it) — pass confirm:true to proceed')
    if (args.confirmDestructive !== true) return fail('invalid-argument', 'pair-revoke is destructive: pass confirmDestructive:true as well (second confirmation)')
    { const id = requiredString(args, 'id')
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.pairRevoke({ id, ...remoteOf(args) }) } }
  case 'pair':
    if (args.confirm !== true) return fail('invalid-argument', 'pair issues a pairing offer/link for this Orca host (may grant desktop control or rotate the offer) — pass confirm:true to proceed')
    { const mobile = typedArg<boolean>(args, 'mobile', 'boolean', action)
      const relay = typedArg<boolean>(args, 'relay', 'boolean', action)
      const address = typedArg<string>(args, 'address', 'string', action)
      const grantDesktopControl = typedArg<boolean>(args, 'grantDesktopControl', 'boolean', action)
      const rotate = typedArg<boolean>(args, 'rotate', 'boolean', action)
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      if (relay === true && mobile !== true) return fail('invalid-argument', '--relay is part of --mobile')
      return { ok: true, action, data: await deps.hub.pair({ mobile, relay, address, grantDesktopControl, rotate, ...remoteOf(args) }) } }
  case 'search':
    return { ok: true, action, data: await deps.hub.search({
      query: requiredString(args, 'query'),
      scope: typeof args.scope === 'string' ? args.scope : undefined,
      fresh: args.fresh === true,
      limit: typeof args.limit === 'number' ? args.limit : undefined,
      cursor: typeof args.cursor === 'string' ? args.cursor : undefined,
      agent: typeof args.agent === 'string' ? args.agent : undefined,
      path: typeof args.path === 'string' ? args.path : undefined,
      since: typeof args.since === 'string' ? args.since : undefined,
      sort: typeof args.sort === 'string' ? args.sort : undefined,
      debug: args.debug === true,
      ...remoteOf(args),
    }) }
  case 'environment-status':
    return { ok: true, action, data: await deps.hub.environmentStatus({ environment: requiredString(args, 'environment') }) }
  case 'workspace-cleanup-preview':
    return { ok: true, action, data: await deps.hub.workspaceCleanupPreview(remoteOf(args)) }
  case 'workspace-cleanup-report':
    return { ok: true, action, data: await deps.hub.workspaceCleanupReport(remoteOf(args)) }
  case 'workspace-cleanup-run':
    if (args.confirm !== true) return fail('invalid-argument', 'workspace cleanup run removes workspaces matched by the cleanup rules (destructive) — pass confirm:true to proceed')
    if (args.confirmDestructive !== true) return fail('invalid-argument', 'workspace-cleanup-run is destructive: pass confirmDestructive:true as well (second confirmation)')
    typedArg<string>(args, 'pairingCode', 'string', action)
    typedArg<string>(args, 'environment', 'string', action)
    return { ok: true, action, data: await deps.hub.workspaceCleanupRun({ ...remoteOf(args) }) }
  case 'reference-find':
    return { ok: true, action, data: await deps.hub.referenceFind({
      query: requiredString(args, 'query'),
      worktree: typeof args.worktree === 'string' ? args.worktree : undefined,
      repo: typeof args.repo === 'string' ? args.repo : undefined,
      includeArchived: args.includeArchived === true,
      limit: typeof args.limit === 'number' ? args.limit : undefined,
      ...remoteOf(args),
    }) }
  case 'reference-list':
    return { ok: true, action, data: await deps.hub.referenceList({
      worktree: requiredString(args, 'worktree'),
      ...remoteOf(args),
    }) }
  case 'plugin-list':
    return { ok: true, action, data: await deps.hub.pluginList(remoteOf(args)) }
  case 'plugin-logs':
    if (args.confirm !== true) return fail('invalid-argument', 'plugin logs reads a plugin\'s recent log lines (sensitive read — may contain secrets) — pass confirm:true to proceed')
    { const plugin = requiredString(args, 'plugin')
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.pluginLogs({ plugin, ...remoteOf(args) }) } }
  case 'plugin-restart':
    if (args.confirm !== true) return fail('invalid-argument', 'plugin restart restarts a plugin worker (runtime state change) — pass confirm:true to proceed')
    { const plugin = requiredString(args, 'plugin')
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.pluginRestart({ plugin, ...remoteOf(args) }) } }
  case 'plugin-inspect':
    return { ok: true, action, data: await deps.hub.pluginInspect({ path: requiredString(args, 'path') }) }
  case 'plugin-validate':
    return { ok: true, action, data: await deps.hub.pluginValidate({ path: requiredString(args, 'path') }) }
  case 'plugin-catalog-list':
    return { ok: true, action, data: await deps.hub.pluginCatalogList(remoteOf(args)) }
  case 'plugin-release-entry':
    // W2381: no remoteOf here — the CLI refuses --environment/--pairing-code on
    // plugin release-entry (local-files action), so the key table drops them and
    // the guard rejects these keys for this action outright.
    return { ok: true, action, data: await deps.hub.pluginReleaseEntry({ dir: requiredString(args, 'dir') }) }
  case 'speech-openai-key-status':
    return { ok: true, action, data: await deps.hub.speechOpenaiKeyStatus(remoteOf(args)) }
  case 'speech-openai-key-set':
    if (args.confirm !== true) return fail('invalid-argument', 'speech openai-key set stores the OpenAI key for cloud voice dictation (credential write, key via stdin) — pass confirm:true to proceed')
    { const key = requiredString(args, 'key')
      typedArg<string>(args, 'pairingCode', 'string', action)
      typedArg<string>(args, 'environment', 'string', action)
      return { ok: true, action, data: await deps.hub.speechOpenaiKeySet({ key, ...remoteOf(args) }) } }
  case 'speech-openai-key-clear':
    if (args.confirm !== true) return fail('invalid-argument', 'speech openai-key clear removes the stored OpenAI dictation key (destructive credential write) — pass confirm:true to proceed')
    if (args.confirmDestructive !== true) return fail('invalid-argument', 'speech-openai-key-clear is destructive: pass confirmDestructive:true as well (second confirmation)')
    return { ok: true, action, data: await deps.hub.speechOpenaiKeyClear({ ...remoteOf(args) }) }
  case 'bot-import-sources':
    return { ok: true, action, data: await deps.hub.botImportSources(remoteOf(args)) }
  case 'bot-import-read':
    return { ok: true, action, data: await deps.hub.botImportRead({
      path: requiredString(args, 'path'),
      ...remoteOf(args),
    }) }
  case 'bot-google-setup-show':
    return { ok: true, action, data: await deps.hub.botGoogleSetupShow(remoteOf(args)) }
    default:
      return undefined
  }
}
