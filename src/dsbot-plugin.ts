import { OrcaHubError, isRecord } from './errors.ts'
import { createOrcaHub, type OrcaHub, type OrcaHubOptions } from './hub.ts'
import { resolveStatePath } from './bindings.ts'
import { HUB_ACTIONS, ORCA_HUB_PARAMETER_SCHEMA, ORCA_HUB_OUTPUT_SCHEMA, createOrcaHubHandler } from './tools.ts'

/**
 * DS Bot native plugin bridge. Dependency-free on purpose: the DS Bot host must be
 * able to import it without loading DSH peer packages.
 */
export interface DsBotHostLike {
  registerTool?: (tool: Record<string, unknown>) => unknown
  addSystemPrompt?: (text: string) => unknown
  onDispose?: (fn: () => void) => unknown
  rt?: unknown
}

export interface DsBotMountOptions {
  hubOptions?: OrcaHubOptions
  /** Existing hub instance, useful for tests and shared host wiring. */
  hub?: OrcaHub
  pluginId?: string
}

export const DSBOT_PLUGIN_ID = 'dsh-orca-hub'
export const DSBOT_PLUGIN_NAME = 'Orca Hub'
/** W2319：不再经 index.apply 走 DS Bot 原生插件注册（单一插件条目）；本文件保留为可选桥，
 * 供直接调用方使用，编排约定已并入工具描述。 */
export const DSBOT_PLUGIN_VERSION = '0.1.3'

export const DSBOT_SYSTEM_PROMPT = [
  'You coordinate multi-agent development through Orca. You are the single orchestrator: Orca is the execution hub, never a second bot brain.',
  'Use dsh_orca_hub to create the Run, break work into tasks, start workers on isolated Orca worktrees (codex, claude, kimi, dsh), watch worker status and output, stop or release workers, and create or resolve decision gates.',
  'Worker agents may open/update/merge pull requests only after a human says yes.',
].join(' ')

export function createDsBotMount(options: DsBotMountOptions = {}) {
  return async function mount(host: DsBotHostLike) {
    // The DS Bot mount is the primary closed-loop consumer: run bindings persist by
    // default (explicit null opts out) so the chief does not re-pass run ids after
    // a host restart. run-create/run-use record and activate bindings automatically.
    const hub = options.hub ?? createOrcaHub({
      ...options.hubOptions,
      statePath: resolveStatePath(options.hubOptions?.statePath),
    })
    const handler = createOrcaHubHandler({ hub })
    const tool = {
      name: 'dsh_orca_hub',
      // W2129: the count is derived from HUB_ACTIONS so it can never go stale.
      description: `Coordinate multi-agent work through Orca from DS Bot: ${HUB_ACTIONS.length} actions across orchestration runs/tasks/workers/dispatches, inter-agent mail (send/check/ask/reply), decision gates, worktrees, live terminals, agent sessions, project/repo registration, Linear issues and a capability probe (agent-context). Collaboration verbs force the hub coordinator handle; destructive verbs (reset, worktree-rm --force, terminal-close --all, project-setup-delete --force) require confirm:true; waiting verbs can block up to ~10.5 minutes (timeoutMs).`,
      parameters: ORCA_HUB_PARAMETER_SCHEMA,
      output: {
        schema: ORCA_HUB_OUTPUT_SCHEMA,
        render: (_args: unknown, value: unknown) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      // (args, exec) keeps the host execution context available; the handler is single-arg by design.
      execute: (args: Record<string, unknown>) => handler(args),
    }
    if (typeof host.registerTool !== 'function') {
      throw new OrcaHubError('not-configured', 'DS Bot mount requires host.registerTool')
    }
    host.registerTool(tool)
    if (typeof host.addSystemPrompt === 'function') host.addSystemPrompt(DSBOT_SYSTEM_PROMPT)
    const handle = {
      hub,
      dispose() {
        // The host owns the registered tool lifecycle; the hub holds no timers.
      },
    }
    if (typeof host.onDispose === 'function') host.onDispose(handle.dispose)
    return handle
  }
}

export interface DsBotPluginSpec {
  id: string
  name: string
  description: string
  version: string
  category: string
  execution: string
  capabilities: string[]
  toolPrefixes: string[]
  supportsPerBot: boolean
  supportsGrants: boolean
  mount: ReturnType<typeof createDsBotMount>
}

export function createDsBotPluginSpec(options: DsBotMountOptions = {}): DsBotPluginSpec {
  return {
    id: options.pluginId ?? DSBOT_PLUGIN_ID,
    name: DSBOT_PLUGIN_NAME,
    description: 'DS Bot hub for Orca: one orchestrator, isolated worktrees, Codex/Claude/Kimi/DSH workers, decision gates.',
    version: DSBOT_PLUGIN_VERSION,
    category: 'dev',
    execution: 'trusted-worker',
    capabilities: ['tools.register', 'orca.cli'],
    toolPrefixes: ['dsh_orca_hub'],
    supportsPerBot: true,
    supportsGrants: false,
    mount: createDsBotMount(options),
  }
}

/**
 * Locate the DS Bot plugin service on a host context.
 *
 * Real Cordis throws when an uninjected service property is read directly on ctx, and
 * this plugin must load without DS Bot, so `ctx.get(name)` is the only accessor used.
 */
export function resolveDsBotPluginsService(ctx: Record<string, unknown>): Record<string, unknown> | undefined {
  // Real Cordis throws when an uninjected service property is read directly on ctx
  // (ds-bot src/host/plugins/index.js: "Only read pluginManager through ctx.get"),
  // and this plugin never injects dsBotPlugins (it must load without DS Bot),
  // so ctx.get is the only accessor. Plain-property hosts are never needed: DS Bot
  // itself installs the service through ctx.provide.
  const get = ctx.get
  if (typeof get !== 'function') return undefined
  try {
    const service = (get as (name: string) => unknown).call(ctx, 'dsBotPlugins')
    return isRecord(service) ? service : undefined
  } catch {
    // A throwing accessor means the service is absent or not injected on this host.
    return undefined
  }
}

export function registerDsBotPlugin(
  ctx: Record<string, unknown>,
  options: DsBotMountOptions = {},
): () => void {
  const service = resolveDsBotPluginsService(ctx)
  if (!service || typeof service.registerPlugin !== 'function') {
    throw new OrcaHubError('not-configured', 'DS Bot plugin service (ctx.get("dsBotPlugins").registerPlugin) is unavailable')
  }
  const spec = createDsBotPluginSpec(options)
  const define = typeof service.defineBotPlugin === 'function'
    ? (service.defineBotPlugin as (s: Record<string, unknown>) => unknown)
    : (s: Record<string, unknown>) => s
  const descriptor = define({ ...spec })
  const dispose = (service.registerPlugin as (s: unknown) => unknown)(descriptor)
  return typeof dispose === 'function' ? (dispose as () => void) : () => {}
}

export function pluginHealth(value: unknown): { ok: boolean; id: string; error?: string } {
  if (!isRecord(value)) return { ok: false, id: DSBOT_PLUGIN_ID, error: 'plugin handle is not an object' }
  return { ok: true, id: DSBOT_PLUGIN_ID }
}
