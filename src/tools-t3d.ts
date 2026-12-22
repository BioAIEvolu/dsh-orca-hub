import { fail, requiredString, typedArg, type HubToolDeps } from './tools-shared.ts'
import { automationsCreateInput, automationsEditInput } from './tools-t3d-input.ts'

/** W2549 T3D: branch table for the 31 T3D actions. */
export async function t3dSwitch(action: string, args: Record<string, unknown>, deps: HubToolDeps): Promise<Record<string, unknown> | undefined> {
  switch (action) {
    case 'automations-create': {
      if (args.confirm !== true) return fail('invalid-argument', 'automations create creates a scheduled Orca automation (persistent side effect) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.automationsCreate(automationsCreateInput(args, action)) }
    }
    case 'automations-edit': {
      if (args.confirm !== true) return fail('invalid-argument', 'automations edit changes an existing Orca automation (persistent behavior change) — pass confirm:true to proceed')
      return { ok: true, action, data: await deps.hub.automationsEdit(automationsEditInput(args, action)) }
    }
    case 'automations-remove': {
      if (args.confirm !== true) return fail('invalid-argument', 'automations remove deletes an Orca automation and its run history (destructive) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'automations-remove is destructive: pass confirmDestructive:true as well (second confirmation)')
      const input = {
        automationId: requiredString(args, 'automationId'),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.automationsRemove(input) }
    }
    case 'automations-run': {
      if (args.confirm !== true) return fail('invalid-argument', 'automations run starts an Orca automation run immediately (may cause external side effects) — pass confirm:true to proceed')
      const input = {
        automationId: requiredString(args, 'automationId'),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.automationsRun(input) }
    }
    case 'automations-cancel-run': {
      if (args.confirm !== true) return fail('invalid-argument', 'automations cancel-run marks a running automation run as failed (runtime state change) — pass confirm:true to proceed')
      const input = {
        automationId: requiredString(args, 'automationId'),
        run: requiredString(args, 'run'),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.automationsCancelRun(input) }
    }
    case 'bot-set': {
      if (args.confirm !== true) return fail('invalid-argument', 'bot set changes a bot\'s default agent/model/effort for future chats and automations (persistent config) — pass confirm:true to proceed')
      const input = {
        bot: requiredString(args, 'bot'),
        agent: typedArg<string>(args, 'agent', 'string', action),
        model: typedArg<string>(args, 'model', 'string', action),
        effort: typedArg<string>(args, 'effort', 'string', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.botSet(input) }
    }
    case 'bot-tools-add': {
      if (args.confirm !== true) return fail('invalid-argument', 'bot tools add adds a personal MCP tool (URL or command) to a bot (supply-chain + persistent entry) — pass confirm:true to proceed')
      const input = {
        source: requiredString(args, 'source'),
        name: typedArg<string>(args, 'name', 'string', action),
        bot: typedArg<string>(args, 'bot', 'string', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.botToolsAdd(input) }
    }
    case 'bot-tools-rm': {
      if (args.confirm !== true) return fail('invalid-argument', "bot tools rm removes one of a bot's own MCP tools (capability boundary change, destructive) — pass confirm:true to proceed")
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'bot-tools-rm is destructive: pass confirmDestructive:true as well (second confirmation)')
      const input = {
        name: requiredString(args, 'name'),
        bot: typedArg<string>(args, 'bot', 'string', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.botToolsRm(input) }
    }
    case 'claude-teams': {
      if (args.confirm !== true) return fail('invalid-argument', 'claude-teams starts Claude Code Agent Teams in the current Orca terminal (spawns agents and native splits) — pass confirm:true to proceed')
      const claudeArgs = args.claudeArgs
      if (claudeArgs !== undefined && typeof claudeArgs !== 'string' && !Array.isArray(claudeArgs)) {
        return fail('invalid-argument', 'claude-teams claudeArgs must be a string or an array of non-empty strings')
      }
      if ((typeof claudeArgs === 'string' && claudeArgs.trim() === '') || (Array.isArray(claudeArgs) && ![...claudeArgs].every((value) => typeof value === 'string' && value.trim() !== ''))) {
        return fail('invalid-argument', 'claude-teams claudeArgs must be a non-empty string or an array of non-empty strings')
      }
      return { ok: true, action, data: await deps.hub.claudeTeams({ claudeArgs: claudeArgs as string | string[] | undefined }) }
    }
    case 'eval': {
      if (args.confirm !== true) return fail('invalid-argument', 'eval evaluates arbitrary JavaScript in the browser page context (security-sensitive) — pass confirm:true to proceed')
      const input = {
        expression: requiredString(args, 'expression'),
        worktree: typedArg<string>(args, 'worktree', 'string', action),
        expectUrl: typedArg<string>(args, 'expectUrl', 'string', action),
        page: typedArg<string>(args, 'page', 'string', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pageEval(input) }
    }
    case 'exec': {
      if (args.confirm !== true) return fail('invalid-argument', 'exec runs an arbitrary agent-browser command against the active browser tab (bypasses the action whitelist) — pass confirm:true to proceed')
      const input = {
        command: requiredString(args, 'command'),
        worktree: typedArg<string>(args, 'worktree', 'string', action),
        page: typedArg<string>(args, 'page', 'string', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pageExec(input) }
    }
    case 'plugin-catalog-add': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin catalog add adds a plugin catalog source (supply-chain source change; needs --approve fingerprint) — pass confirm:true to proceed')
      const input = {
        source: requiredString(args, 'source'),
        ref: typedArg<string>(args, 'ref', 'string', action),
        approve: typedArg<string>(args, 'approve', 'string', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginCatalogAdd(input) }
    }
    case 'plugin-catalog-rm': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin catalog rm removes a plugin catalog source (destructive supply-chain change) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'plugin-catalog-rm is destructive: pass confirmDestructive:true as well (second confirmation)')
      const input = {
        catalog: requiredString(args, 'catalog'),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginCatalogRm(input) }
    }
    case 'plugin-check': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin check renders plugin panels on this machine unsandboxed (runs plugin code with full user access) — pass confirm:true to proceed')
      const input = {
        dir: typedArg<string>(args, 'dir', 'string', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginCheck(input) }
    }
    case 'plugin-test': {
      if (args.confirm !== true) return fail('invalid-argument', "plugin test runs a plugin's own tests on this machine unsandboxed (executes plugin code with full user access) — pass confirm:true to proceed")
      const input = {
        dir: typedArg<string>(args, 'dir', 'string', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginTest(input) }
    }
    case 'plugin-dev-emit': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin dev emit fires a test event at a development plugin worker and open panels (runs plugin code) — pass confirm:true to proceed')
      const input = {
        target: requiredString(args, 'target'),
        event: requiredString(args, 'event'),
        data: typedArg<string>(args, 'data', 'string', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginDevEmit(input) }
    }
    case 'plugin-dev-hook': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin dev hook runs a hook through a development plugin worker (runs plugin code) — pass confirm:true to proceed')
      const input = {
        target: requiredString(args, 'target'),
        hook: requiredString(args, 'hook'),
        data: requiredString(args, 'data'),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginDevHook(input) }
    }
    case 'plugin-dev-load': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin dev load loads a plugin folder into Orca as a development plugin (runs arbitrary code) — pass confirm:true to proceed')
      const input = {
        dir: requiredString(args, 'dir'),
        approve: typedArg<string>(args, 'approve', 'string', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginDevLoad(input) }
    }
    case 'plugin-dev-reload': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin dev reload reloads development plugins (runs plugin code) — pass confirm:true to proceed')
      const input = {
        dir: typedArg<string>(args, 'dir', 'string', action),
        approve: typedArg<string>(args, 'approve', 'string', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginDevReload(input) }
    }
    case 'plugin-dev-request': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin dev request calls a development plugin worker handler (runs plugin code) — pass confirm:true to proceed')
      if (args.timeoutMs !== undefined && typeof args.timeoutMs !== 'number') {
        return fail('invalid-argument', 'plugin-dev-request timeoutMs must be a number')
      }
      const input = {
        target: requiredString(args, 'target'),
        name: requiredString(args, 'name'),
        data: typedArg<string>(args, 'data', 'string', action),
        panel: typedArg<string>(args, 'panel', 'string', action),
        timeoutMs: args.timeoutMs as number | undefined,
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginDevRequest(input) }
    }
    case 'plugin-dev-unload': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin dev unload removes a development folder from Orca (runtime state change) — pass confirm:true to proceed')
      const input = {
        target: requiredString(args, 'target'),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginDevUnload(input) }
    }
    case 'plugin-dev-watch': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin dev watch loads a plugin folder and streams logs/reloads until stopped (long-running execution) — pass confirm:true to proceed')
      if (args.check !== undefined && typeof args.check !== 'boolean') {
        return fail('invalid-argument', 'plugin-dev-watch check must be a boolean')
      }
      const input = {
        dir: requiredString(args, 'dir'),
        approve: typedArg<string>(args, 'approve', 'string', action),
        check: args.check as boolean | undefined,
        shot: typedArg<string>(args, 'shot', 'string', action),
        shotPanel: typedArg<string>(args, 'shotPanel', 'string', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginDevWatch(input) }
    }
    case 'plugin-disable': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin disable disables a plugin and pauses the automations it created (runtime state change) — pass confirm:true to proceed')
      const input = {
        plugin: requiredString(args, 'plugin'),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginDisable(input) }
    }
    case 'plugin-enable': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin enable enables a plugin (code needs --approve fingerprint; may start persistent workers) — pass confirm:true to proceed')
      const input = {
        plugin: requiredString(args, 'plugin'),
        approve: typedArg<string>(args, 'approve', 'string', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginEnable(input) }
    }
    case 'plugin-install': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin install installs a plugin from a catalog, Git repo or folder (supply-chain code install) — pass confirm:true to proceed')
      const input = {
        source: requiredString(args, 'source'),
        ref: typedArg<string>(args, 'ref', 'string', action),
        catalog: typedArg<string>(args, 'catalog', 'string', action),
        approve: typedArg<string>(args, 'approve', 'string', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginInstall(input) }
    }
    case 'plugin-uninstall': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin uninstall removes an installed plugin (its files, approval and theme choices) (destructive) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'plugin-uninstall is destructive: pass confirmDestructive:true as well (second confirmation)')
      const input = {
        plugin: requiredString(args, 'plugin'),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginUninstall(input) }
    }
    case 'plugin-update': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin update updates an installed plugin or all plugins (new code/access, supply-chain risk) — pass confirm:true to proceed')
      const input = {
        plugin: typedArg<string>(args, 'plugin', 'string', action),
        all: typedArg<boolean>(args, 'all', 'boolean', action),
        approve: typedArg<string>(args, 'approve', 'string', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginUpdate(input) }
    }
    case 'plugin-system-on': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin system on turns plugins on for the Orca host (enables previously approved plugin workers) — pass confirm:true to proceed')
      const unexpectedKey = Object.keys(args).find((key) => !['action', 'confirm', 'pairingCode', 'environment'].includes(key))
      if (unexpectedKey !== undefined) return fail('invalid-argument', `plugin-system-on does not accept ${unexpectedKey}`)
      const input = {
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginSystemOn(input) }
    }
    case 'plugin-system-off': {
      if (args.confirm !== true) return fail('invalid-argument', 'plugin system off stops every plugin on the Orca host and pauses plugin automations (destructive) — pass confirm:true to proceed')
      if (args.confirmDestructive !== true) return fail('invalid-argument', 'plugin-system-off is destructive: pass confirmDestructive:true as well (second confirmation)')
      const unexpectedKey = Object.keys(args).find((key) => !['action', 'confirm', 'confirmDestructive', 'pairingCode', 'environment'].includes(key))
      if (unexpectedKey !== undefined) return fail('invalid-argument', 'plugin-system-off does not accept ' + unexpectedKey)
      const input = {
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.pluginSystemOff(input) }
    }
    case 'skills-install': {
      if (args.confirm !== true) return fail('invalid-argument', 'skills install writes bundled Orca skills into the shared skills folder and links them into agent folders (writes code/skills) — pass confirm:true to proceed')
      const skill = args.skill
      if (skill !== undefined && !(typeof skill === 'string' && skill.trim() !== '' || Array.isArray(skill) && [...skill].every((value) => typeof value === 'string' && value.trim() !== ''))) {
        return fail('invalid-argument', 'skills-install skill must be a non-empty string or an array of non-empty strings')
      }
      const input = {
        skill: skill as string | string[] | undefined,
        all: typedArg<boolean>(args, 'all', 'boolean', action),
        agent: typedArg<string>(args, 'agent', 'string', action),
        local: typedArg<boolean>(args, 'local', 'boolean', action),
        force: typedArg<boolean>(args, 'force', 'boolean', action),
        dryRun: typedArg<boolean>(args, 'dryRun', 'boolean', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.skillsInstall(input) }
    }
    case 'skills-update': {
      if (args.confirm !== true) return fail('invalid-argument', "skills update updates installed Orca skills to this Orca build's version (changes future model behavior/execution) \u2014 pass confirm:true to proceed")
      const skill = args.skill
      if (skill !== undefined && !(typeof skill === 'string' && skill.trim() !== '' || Array.isArray(skill) && [...skill].every((value) => typeof value === 'string' && value.trim() !== ''))) {
        return fail('invalid-argument', 'skills-update skill must be a non-empty string or an array of non-empty strings')
      }
      const input = {
        skill: skill as string | string[] | undefined,
        all: typedArg<boolean>(args, 'all', 'boolean', action),
        agent: typedArg<string>(args, 'agent', 'string', action),
        local: typedArg<boolean>(args, 'local', 'boolean', action),
        force: typedArg<boolean>(args, 'force', 'boolean', action),
        dryRun: typedArg<boolean>(args, 'dryRun', 'boolean', action),
        pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
        environment: typedArg<string>(args, 'environment', 'string', action),
      }
      return { ok: true, action, data: await deps.hub.skillsUpdate(input) }
    }
    default:
      return undefined
  }
}
