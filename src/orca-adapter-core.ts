import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { OrcaHubError, isRecord, redactUrlUserInfo, redactDeep } from './errors.ts'
import { parseOrcaJson, stringField, type ParsedOutput } from './parse.ts'

export interface OrcaSpawnInput {
  args: string[]
  cwd?: string
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
  /** W2108: payload delivered over stdin (CLI --body-file - / --spec-file -). */
  stdin?: string
}

export interface OrcaSpawnOutput {
  exitCode: number | null
  stdout: string
  stderr: string
}

export type OrcaSpawn = (input: OrcaSpawnInput) => Promise<OrcaSpawnOutput>

export interface OrcaServeInput {
  port?: number
  bind?: string
  pairingAddress?: string
  allowPublic?: boolean
  refusePublic?: boolean
  mobilePairing?: boolean
  noPairing?: boolean
  grantDesktopControl?: boolean
  projectRoot?: string
  recipeJson?: boolean
  supervise?: boolean
  force?: boolean
  reclaimStaleLock?: boolean
  dataRoot?: string
  yes?: boolean
}

export interface OrcaAdapterOptions {
  /** W2401: min interval between cached-autoFrom liveness probes (terminal-list) on the
   * async ensure path (ensureSender/ensureSenderHandle). Sender verbs themselves validate
   * ON FAILURE (stable_pane_required → invalidate + retry once) — zero happy-path cost. */
  senderVerifyThrottleMs?: number
  /** W2420: default worker-start --base-branch to the cwd's CURRENT git branch for
   * new-child/new-top-level worktrees (W2402: new worktrees defaulted to the repo's
   * default branch). Default true; set false to keep the CLI default. */
  workerBaseBranchAuto?: boolean
  /** W2428 (W2426 P2-4): git binary for the base-branch probe (default 'git'; tests
   * inject an absolute path so the probe does not depend on PATH). */
  gitBinary?: string
  /** Explicit Orca CLI path. Resolution falls back to source/orca, PATH and the Windows default install. */
  binary?: string
  /** Test injection; production uses node:child_process.spawn with shell:false. */
  spawn?: OrcaSpawn
  /** Test injection for long-running commands that detach after the spawn event. */
  detachedSpawn?: typeof spawn
  env?: NodeJS.ProcessEnv
  /** Default sender terminal handle passed as --from to sender verbs. */
  from?: string
  /** Default worker agent id passed to worker-start --agent. */
  agent?: string
  /** Working directory passed to the Orca CLI spawn. Defaults to ORCA_CWD, then process.cwd().
   * Selector verbs without --run resolve the Orca workspace from this directory (R1). */
  cwd?: string
  setup?: 'run' | 'skip' | 'inherit'
  /** Hard cap for one Orca CLI call. */
  timeoutMs?: number
  /** Dry-run records argv without spawning; default false for the real adapter. */
  dryRun?: boolean
  /** When no ORCA_TERMINAL_HANDLE is configured, create one dedicated coordinator terminal on first sender verb. Default true. */
  autoSender?: boolean
}

export interface OrcaCall {
  verb: string
  args: string[]
  result: Record<string, unknown>
  raw?: unknown
}

// W2154 A3: the verb registry lives in orca-verbs.ts (800-line budget);
// re-exported here so every importer keeps its import path.
import { ORCA_VERBS, type OrcaVerb } from './orca-verbs.ts'

export type OrcaRemoteTarget = { pairingCode?: string; environment?: string }
export { ORCA_VERBS, type OrcaVerb } from './orca-verbs.ts'
export function resolveOrcaBinary(options: OrcaAdapterOptions = {}, platform: NodeJS.Platform = process.platform): string {
  const candidates: string[] = []
  const explicit = options.binary?.trim()
  if (explicit) candidates.push(explicit)
  const envBinary = (options.env?.ORCA_CLI_PATH ?? process.env.ORCA_CLI_PATH)?.trim()
  if (envBinary) candidates.push(envBinary)
  if (platform === 'win32') {
    if (process.env.LOCALAPPDATA) candidates.push(join(process.env.LOCALAPPDATA, 'Programs', 'orca', 'resources', 'bin', 'orca.exe'))
    if (process.env.USERPROFILE) candidates.push(join(process.env.USERPROFILE, 'AppData', 'Local', 'Programs', 'orca', 'resources', 'bin', 'orca.exe'))
    candidates.push('orca.exe')
  } else if (platform === 'linux') {
    candidates.push('orca', 'orca-ide')
  } else {
    candidates.push('orca')
  }
  for (const candidate of candidates) {
    if (!candidate) continue
    if (isAbsolute(candidate) || candidate.includes('\\') || candidate.includes('/')) {
      if (existsSync(candidate)) return candidate
    } else {
      return candidate
    }
  }
  throw new OrcaHubError('not-configured', 'Orca CLI not found: set ORCA_CLI_PATH or install Orca')
}

/**
 * Map an Orca `ok:false` error to a hub error. The original Orca code is preserved
 * both as detail.orcaCode and as a `code: message` prefix so callers can branch
 * on Orca semantics (worker_identity_changed, dispatch_not_found, ...) without guessing.
 */
export function orcaFailure(
  verb: string,
  error: ParsedOutput['error'],
  extra: Record<string, unknown> = {},
): OrcaHubError {
  const code = error?.code === 'no_active_sender_terminal' ? 'no-sender' : 'runtime-error'
  const orcaCode = error?.code
  let message = error?.message ?? `Orca ${verb} failed`
  // W2129: CLI output can echo authenticated URLs — redact userinfo everywhere
  // it could reach a receipt (message, extra stdout/stderr, error.data).
  message = redactUrlUserInfo(message)
  // W2131 A5: deep-redact the whole extra block (stdout/stderr/data.* fields alike)
  // and the CLI error payload, not just four known fields.
  const redactedExtra = redactDeep(extra) as Record<string, unknown>
  if (error && isRecord(error.data)) {
    error = { ...error, data: redactDeep(error.data) as Record<string, unknown> }
  }
  if (orcaCode === 'selector_ambiguous') {
    message += ' — pass runId, or configure the adapter cwd option / ORCA_CWD so the workspace resolves unambiguously'
  }
  return new OrcaHubError(code, orcaCode ? `${orcaCode}: ${message}` : message, {
    verb,
    ...redactedExtra,
    // W2102: omit orcaCode entirely when the CLI error carries no code — an
    // explicit undefined member fails the host's lossless gate.
    ...(orcaCode !== undefined ? { orcaCode } : {}),
    // W2095: omit data entirely when the CLI error carries none — an explicit
    // undefined member fails the host's lossless gate.
    ...(error?.data !== undefined ? { data: error.data } : {}),
  })
}

export function defaultSpawn(input: OrcaSpawnInput): Promise<OrcaSpawnOutput> {
  return new Promise((resolve, reject) => {
    const child = spawn(input.args[0]!, input.args.slice(1), {
      cwd: input.cwd,
      env: input.env ?? process.env,
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    // W2108: deliver long payloads over stdin (keeps them off the argv size limit).
    // W2110 N1: attach the error handler BEFORE writing — if the child exits early
    // (crash, bad flag) the stdin pipe emits EPIPE and an unhandled 'error' event
    // would kill the whole calling process (the DSH host).
    child.stdin?.on('error', () => {})
    if (input.stdin !== undefined) {
      child.stdin?.end(input.stdin, 'utf8')
    } else {
      child.stdin?.end()
    }
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      try { child.kill() } catch {}
      reject(new OrcaHubError('spawn-failed', `Orca CLI timed out after ${input.timeoutMs ?? 0}ms`))
    }, input.timeoutMs ?? 120_000)
    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => { stdout += chunk })
    child.stderr?.on('data', (chunk: string) => { stderr += chunk })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(new OrcaHubError('spawn-failed', `Failed to spawn Orca CLI: ${error.message}`))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ exitCode: code, stdout, stderr })
    })
  })
}

export class OrcaAdapterCore {
  protected readonly options: OrcaAdapterOptions
  protected autoFrom?: string
  /** W2401: last time the cached autoFrom was probed for liveness (Date.now ms). */
  protected autoFromCheckedAt = 0
  /** W2401: where the --from of the LAST built argv came from — 'auto' (the
   * autoFrom cache) vs 'explicit' (config/env). The stale-handle retry only
   * fires for 'auto': an explicitly configured identity is never silently swapped. */
  protected lastFromSource: 'auto' | 'explicit' | null = null
  /** W2401: coalesce concurrent ensureAutoSender runs (attach's fire-and-forget
   * ensureSender races the watcher provider's async re-resolution) — one
   * discovery/creation round-trip, all callers share the result. */
  private ensureInFlight?: Promise<void>

  constructor(options: OrcaAdapterOptions = {}) {
    this.options = options
  }

  protected timeoutMs(): number {
    return this.options.timeoutMs ?? 120_000
  }

  /** True when the spawn cwd is explicitly configured (option or ORCA_CWD env). */
  get cwdConfigured(): boolean {
    return this.options.cwd !== undefined || (this.options.env?.ORCA_CWD?.trim() ?? process.env.ORCA_CWD?.trim() ?? '') !== ''
  }

  /** Resolve (or create) the coordinator terminal handle; public for isolated live runners. */
  async ensureSender(): Promise<string> {
    await this.ensureAutoSender()
    if (!this.autoFrom) throw new OrcaHubError('no-sender', 'No coordinator terminal handle could be resolved')
    return this.autoFrom
  }

  /** W2110: the hub's own coordinator handle, for verbs that identify by terminal. */
  get senderHandle(): string | undefined {
    return this.sender()
  }

  protected sender(): string | undefined {
    const from = this.options.from?.trim() || this.autoFrom || this.options.env?.ORCA_TERMINAL_HANDLE?.trim() || process.env.ORCA_TERMINAL_HANDLE?.trim()
    return from || undefined
  }

  protected senderNeeded(verb: OrcaVerb, out: string[]): boolean {
    const meta = ORCA_VERBS[verb] as { sender?: boolean; senderWhen?: (args: string[]) => boolean }
    if (!meta.sender) return false
    return !meta.senderWhen || meta.senderWhen(out)
  }

  /**
   * DS Bot chief has no Orca terminal handle by default. When a sender verb needs one
   * and none is configured, create one dedicated Orca coordinator terminal and reuse it.
   */
  protected async ensureAutoSender(): Promise<void> {
    if (this.options.autoSender === false) return
    if (this.ensureInFlight) return await this.ensureInFlight
    const run = this.ensureAutoSenderInner()
    // W2401 (fix): store the run ITSELF as the in-flight marker and clear it in a
    // separately-attached handler — comparing the marker against the DERIVED
    // .then() promise never matched, so the marker never cleared and the stale-
    // sender recovery's ensureAutoSender call coalesced into the stale result.
    this.ensureInFlight = run
    const clear = () => { if (this.ensureInFlight === run) this.ensureInFlight = undefined }
    run.then(clear, clear)
    return await run
  }

  private async ensureAutoSenderInner(): Promise<void> {
    if (this.autoFrom) {
      // W2401: validate the CACHED handle before reuse (throttled — one probe per
      // window, not per call). Dead → drop the cache and fall through to the
      // discovery/creation rules below (W2383 fail-closed preserved).
      await this.verifyAutoSender()
      if (this.autoFrom) return
    }
    // Reuse a coordinator terminal this hub created earlier (titles are advisory, the handle is copied from Orca).
    // Only a live/connected terminal may be adopted. A matching but exited row must never be
    // silently reused (it has no pane/mailbox for replies and causes terminal_not_found later).
    let listed: OrcaCall | undefined
    try {
      listed = await this.call('terminal-list')
    } catch {
      // Fall through to create a fresh coordinator terminal.
    }
    if (listed) {
      const rows = Array.isArray(listed.result.terminals) ? (listed.result.terminals as Array<Record<string, unknown>>) : []
      const named = rows.filter((row) => row.title === 'DS Bot Orca Hub' && typeof row.handle === 'string' && row.handle.trim() !== '')
      const live = named.filter((row) => this.isLiveSenderTerminal(row))
      if (live.length > 1) {
        throw new OrcaHubError('runtime-error', `Multiple live "DS Bot Orca Hub" terminals found (${live.map((row) => String(row.handle)).join(', ')}); hub auto-sender will not pick one — close extras or set an explicit coordinator handle.`)
      }
      if (live.length === 1) {
        this.autoFrom = String(live[0]!.handle)
        return
      }
      if (named.length > 0) {
        throw new OrcaHubError('no-sender', `Found "DS Bot Orca Hub" terminal(s) but none is live/connected (${named.map((row) => `${String(row.handle)}:connected=${String(row.connected ?? 'unknown')},verdict=${String(row.verdict ?? 'unknown')}`).join('; ')}); refusing to reuse a non-live coordinator terminal. Create/resume a live terminal or set an explicit coordinator handle.`)
      }
    }
    let created: OrcaCall
    try {
      created = await this.call('terminal-create', ['--title', 'DS Bot Orca Hub', '--keep-open'])
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const ambiguous = /selector_ambiguous/i.test(message)
      if (!ambiguous && !/No workspace was given/i.test(message)) throw error
      if (ambiguous) {
        // W2383（W2382 建议，用户裁定）：与 selector 动词同一政策——绝不静默挑工作区。
        // CLI 错误恰给一个候选 selector 时才自动采用重试一次；≥2 个或没有候选一律
        // 不重试，候选 selector 全列进报错由调用方显式选择（显式 terminal-create
        // 带 worktree，或配置 cwd）。
        const detail = error instanceof OrcaHubError ? error.detail : undefined
        const data = detail && isRecord(detail.data) ? (detail.data as Record<string, unknown>) : undefined
        const wsList = data && Array.isArray(data.workspaces) ? (data.workspaces as Array<Record<string, unknown>>) : []
        const selectors = wsList
          .map((row) => (isRecord(row) ? row.selector : undefined))
          .filter((s): s is string => typeof s === 'string' && s.trim() !== '')
        if (selectors.length === 1) {
          created = await this.call('terminal-create', ['--title', 'DS Bot Orca Hub', '--worktree', selectors[0]!, '--keep-open'])
        } else {
          throw new OrcaHubError('runtime-error', selectors.length > 0
            ? `terminal-create matched multiple Orca workspaces for the cwd (${selectors.join(', ')}); hub auto-sender will not pick one — create the coordinator terminal with an explicit worktree (terminal-create worktree:<selector>) or configure cwd (adapter cwd option / ORCA_CWD)`
            : `terminal-create failed with selector_ambiguous and the CLI error offered no candidate workspaces; create the coordinator terminal with an explicit worktree (terminal-create worktree:<selector>) or configure cwd (adapter cwd option / ORCA_CWD)`)
        }
      } else {
        // W2110 headless: no workspace at all — pick the first worktree-ps row explicitly.
        const ps = await this.call('worktree-ps')
        const rows = Array.isArray(ps.result.worktrees) ? (ps.result.worktrees as Array<Record<string, unknown>>) : []
        const wid = rows.length > 0 && typeof rows[0]!.worktreeId === 'string' ? String(rows[0]!.worktreeId) : undefined
        if (!wid) throw error
        created = await this.call('terminal-create', ['--title', 'DS Bot Orca Hub', '--worktree', `id:${wid}`, '--keep-open'])
      }
    }
    const record = created.result as Record<string, unknown>
    const terminal = record.terminal && typeof record.terminal === 'object' ? (record.terminal as Record<string, unknown>) : undefined
    const handle = stringField(record, 'handle') ?? stringField(terminal, 'handle')
    if (!handle) {
      throw new OrcaHubError('no-sender', 'Live sender verb needs a coordinator terminal handle; Orca terminal-create returned no handle')
    }
    this.autoFrom = handle
  }

  /** A coordinator terminal is reusable only when Orca reports it as
   * actively connected and live. Missing/unknown liveness is not good enough. */
  protected isLiveSenderTerminal(row: Record<string, unknown>): boolean {
    if (row.connected !== true) return false
    if (row.orphaned === true) return false
    if (typeof row.verdict === 'string' && row.verdict !== 'live') return false
    return true
  }

  /** W2401: is the handle still backed by a live terminal? Probe failure counts
   * as dead (dispatch rule). A listed row counts as alive only when it is
   * connected and not orphaned (verifies the connected/live state). */
  protected async senderAlive(handle: string): Promise<boolean> {
    try {
      const listed = await this.call('terminal-list')
      const rows = Array.isArray(listed.result.terminals) ? (listed.result.terminals as Array<Record<string, unknown>>) : []
      const row = rows.find((r) => typeof r.handle === 'string' && r.handle === handle)
      if (!row) return false
      return this.isLiveSenderTerminal(row)
    } catch {
      return false
    }
  }

  /** W2401: validate the CACHED autoFrom at most once per throttle window; clears
   * it when dead so the caller falls through to W2383 discovery/creation. */
  protected async verifyAutoSender(): Promise<void> {
    if (!this.autoFrom) return
    const throttle = Number(this.options.senderVerifyThrottleMs ?? 30_000)
    const nowMs = Date.now()
    if (throttle > 0 && nowMs - this.autoFromCheckedAt < throttle) return
    this.autoFromCheckedAt = nowMs
    const alive = await this.senderAlive(this.autoFrom)
    if (!alive) this.autoFrom = undefined
  }

  /** W2401: drop the cached coordinator handle (stale terminal). The next sender
   * verb re-resolves per the W2383 rules; explicit config/env identities are
   * untouched. Public so the hub/watcher wiring can react to stable_pane_required. */
  invalidateSender(): void {
    this.autoFrom = undefined
    this.autoFromCheckedAt = 0
  }

  /** W2428 (W2426 P1-1): the live branch of a REGISTERED repo's main checkout,
   * straight from Orca's worktree registry (rows carry repoId/path/branch —
   * verified on 1.4.315: "refs/heads/main"). Resolution:
   *   id:<id>   → that repo's main worktree row
   *   name:<n>  → repo-list row by displayName, then its main worktree row
   *   path:<p>  → repo-list row by path, then its main worktree row
   *   bare path/anything else → undefined (caller falls back to the cwd probe)
   * The branch is stripped of refs/heads/; empty branch fields are skipped. */
  protected async resolveRepoBaseBranch(repoSelector?: string): Promise<string | undefined> {
    if (!repoSelector || typeof repoSelector !== 'string') return undefined
    try {
      const selector = repoSelector.trim()
      let repoId: string | undefined
      let repoPath: string | undefined
      if (/^id:/i.test(selector)) {
        repoId = selector.slice(3).trim()
      } else {
        const listed = await this.call('repo-list')
        const repos = Array.isArray(listed.result.repos) ? (listed.result.repos as Array<Record<string, unknown>>) : []
        const wanted = selector.replace(/^(name|path):/i, '').trim().toLowerCase()
        const row = repos.find((r) => {
          const p = typeof r.path === 'string' ? r.path.toLowerCase().replace(/[\/]+$/, '') : ''
          const n = typeof r.displayName === 'string' ? r.displayName.toLowerCase() : ''
          return p === wanted.toLowerCase() || n === wanted
        })
        if (!row || typeof row.id !== 'string') return undefined
        repoId = row.id
        repoPath = typeof row.path === 'string' ? row.path : undefined
      }
      if (!repoId) return undefined
      const listed = await this.call('worktree-list')
      const rows = Array.isArray(listed.result.worktrees) ? (listed.result.worktrees as Array<Record<string, unknown>>) : []
      const mine = rows.filter((r) => r.repoId === repoId)
      const main = mine.find((r) => r.isMainWorktree === true) ?? mine[0]
      const raw = main ? main.branch : undefined
      if (typeof raw !== 'string' || raw.trim() === '') return undefined
      const branch = raw.trim().replace(/^refs\/heads\//i, '')
      if (branch === '' || branch === 'HEAD' || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch)) return undefined
      // sanity: the registry branch must belong to a checkout that still exists on disk
      const path = typeof main?.path === 'string' ? main.path : undefined
      const probePath = repoPath ?? path
      if (probePath) {
        try { if (!existsSync(probePath)) return undefined } catch { return undefined }
      }
      return branch
    } catch {
      return undefined
    }
  }

  /** W2420 (W2402 finding 1): the CURRENT branch of the git checkout at the cwd —
   * used to default worker-start --base-branch for new worktrees. Best-effort:
   * any failure (no git, not a checkout, timeout) returns undefined and the CLI
   * default applies. Runs through defaultSpawn (a REAL git subprocess — it probes
   * the machine, not the Orca fake), only when a new worktree is requested and
   * workerBaseBranchAuto is not disabled. */
  protected async currentGitBranch(): Promise<string | undefined> {
    if (this.options.workerBaseBranchAuto === false) return undefined
    const cwd = this.options.cwd ?? (this.options.env?.ORCA_CWD?.trim() || process.cwd())
    const env = { ...process.env, ...this.options.env }
    const git = this.options.gitBinary?.trim() || 'git'
    try {
      const output = await defaultSpawn({ args: [git, '-C', cwd, 'rev-parse', '--abbrev-ref', 'HEAD'], cwd, env, timeoutMs: 5_000 })
      if (output.exitCode !== 0) return undefined
      const branch = output.stdout.trim()
      // a git branch/ref name: letters/digits start, then word chars . / - _; 'HEAD' is not a branch
      if (branch === '' || branch === 'HEAD' || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch)) return undefined
      return branch
    } catch {
      return undefined
    }
  }

  /** W2401: does this error mean the coordinator handle lost its terminal? */
  private isStaleSenderFailure(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error ?? '')
    return /stable_pane_required/i.test(message)
  }

  protected buildArgs(verb: OrcaVerb, flags: string[]): string[] {
    const meta = ORCA_VERBS[verb] as { group: string | null; verb?: string; sender?: boolean; senderAuto?: boolean; noJson?: boolean; senderWhen?: (args: string[]) => boolean }
    const head = meta.verb ?? verb
    const args = meta.group ? [meta.group, head] : [head]
    const out = [...args, ...flags]
    // W2127: verbs whose CLI does not accept --json (agent hooks prepare-codex).
    if (meta.noJson === true) return out
    if (this.options.dryRun === true) {
      out.push('--json')
      return out
    }
    if (this.senderNeeded(verb, out)) {
      const from = this.sender()
      if (!from) {
        throw new OrcaHubError('no-sender', `Live ${verb} needs a coordinator terminal handle; set ORCA_TERMINAL_HANDLE or pass from`)
      }
      this.lastFromSource = this.autoFrom !== undefined && from === this.autoFrom ? 'auto' : 'explicit'
      out.push('--from', from)
    }
    out.push('--json')
    return out
  }

  /**
   * Call an Orca CLI verb. Every call is fail-closed: non-zero exit, unparsable output,
   * or an ok:false envelope throws; ids are copied only from Orca output.
   */
  async call<T extends Record<string, unknown> = Record<string, unknown>>(verb: OrcaVerb, flags: string[] = [], opts: { timeoutMs?: number; stdin?: string } = {}): Promise<OrcaCall> {
    if (this.options.dryRun !== true && verb !== 'terminal-create' && !this.sender()) {
      const meta = ORCA_VERBS[verb] as { group: string | null; verb?: string; sender?: boolean; senderAuto?: boolean; senderWhen?: (args: string[]) => boolean }
      const head = meta.verb ?? verb
      const base = meta.group ? [meta.group, head, ...flags] : [head, ...flags]
      // W2110: senderAuto defaults to true (legacy write verbs rely on the auto
      // coordinator terminal); read verbs with senderAuto:false must fail fast
      // with no-sender instead of spawning a terminal as a side effect.
      if (meta.sender && meta.senderAuto !== false && (!meta.senderWhen || meta.senderWhen(base))) {
        await this.ensureAutoSender()
      }
    }
    try {
      return await this.spawnCall(verb, flags, opts)
    } catch (error) {
      // W2401: a cached autoFrom can go stale (its terminal was closed) — Orca
      // refuses sender verbs with stable_pane_required. On that exact failure,
      // and only when the --from came from the autoFrom cache (an explicitly
      // configured identity is never silently swapped), drop the cache and retry
      // ONCE with a freshly resolved handle (W2383 rules apply to the re-resolve).
      if (!this.isStaleSenderFailure(error) || this.lastFromSource !== 'auto' || this.options.autoSender === false) throw error
      this.invalidateSender()
      this.lastFromSource = null
      // re-resolve per the W2383 rules (discovery by title → creation) before retrying
      await this.ensureAutoSender()
      return await this.spawnCall(verb, flags, opts)
    }
  }

  /** W2401: build args and run one CLI round-trip (the stale-sender retry calls
   * this a second time with a freshly resolved handle). */
  private async spawnCall<T extends Record<string, unknown> = Record<string, unknown>>(verb: OrcaVerb, flags: string[], opts: { timeoutMs?: number; stdin?: string }): Promise<OrcaCall> {
    this.lastFromSource = null
    const args = this.buildArgs(verb, flags)
    if (this.options.dryRun === true) {
      return { verb, args, result: { dryRun: true } }
    }
    const binary = resolveOrcaBinary(this.options)
    const env = { ...process.env, ...this.options.env }
    const runner = this.options.spawn ?? defaultSpawn
    const cwd = this.options.cwd ?? (this.options.env?.ORCA_CWD?.trim() || process.cwd())
    // W2108: fail fast on oversized argv (Windows ~32K limit) instead of letting the
    // spawn die with an ENAMETOOLONG that misclassifies as a generic runtime error.
    const argvLength = args.join(' ').length
    // W2110 N2: the cap applies regardless of stdin — other flags (subject, to,
    // task ids...) ride argv too and still hit the Windows ~32K limit.
    if (argvLength > 30_000) {
      throw new OrcaHubError('invalid-argument', `Orca ${verb} argv is ${argvLength} chars (> 30000) — use the verb's file/stdin-based input flag if it has one, or shorten the payload`)
    }
    const output = await runner({ args: [binary, ...args], cwd, env, timeoutMs: opts.timeoutMs ?? this.timeoutMs(), stdin: opts.stdin })
    if (output.exitCode !== 0) {
      let parsedError: ParsedOutput['error']
      try { parsedError = parseOrcaJson(output.stdout).error } catch {}
      throw orcaFailure(verb, parsedError, {
        exitCode: output.exitCode,
        stdout: output.stdout,
        stderr: output.stderr,
      })
    }
    const parsed = parseOrcaJson(output.stdout)
    if (!parsed.ok) throw orcaFailure(verb, parsed.error, { exitCode: 0, stdout: output.stdout })
    return { verb, args, result: parsed.result as Record<string, unknown>, raw: parsed.raw }
  }

  // ---- typed surface ----

  /** W2260/W2283: remote-target flags (--pairing-code/--environment), shared by the
   * readonly batch and (W2283 Batch 1) every orchestration verb whose 1.4.312 help
   * lists them. Kept on the base class so every subclass inherits one definition. */
  remoteTargetFlags(remote?: OrcaRemoteTarget): string[] {
    // OrcaRemoteTarget is declared at module level below (exported for hub/p1 layers).
    const flags: string[] = []
    if (remote?.pairingCode) flags.push('--pairing-code', remote.pairingCode)
    if (remote?.environment) flags.push('--environment', remote.environment)
    return flags
  }

  async status(remote?: OrcaRemoteTarget): Promise<OrcaCall> {
    // W2312 item 7：help status.txt L13-14 列了 --pairing-code/--environment——按「有远端 flag 的透传」口径接入。
    return this.call('status', [...this.remoteTargetFlags(remote ?? {})])
  }

  /**
   * List live Orca terminals. This is how a host that has no ORCA_TERMINAL_HANDLE
   * (a DS Bot chief outside an Orca pane) finds a handle to pass as --from.
   */
  async terminalList(worktree?: string): Promise<OrcaCall> {
    const flags = worktree ? ['--worktree', worktree] : []
    return this.call('terminal-list', flags)
  }

  /** Create a dedicated coordinator terminal in an Orca worktree and return its handle. */
  async terminalCreate(input: { worktree?: string; title?: string; command?: string; keepOpen?: boolean } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.worktree) flags.push('--worktree', input.worktree)
    if (input.title) flags.push('--title', input.title)
    if (input.command) flags.push('--command', input.command)
    if (input.keepOpen) flags.push('--keep-open')
    return this.call('terminal-create', flags)
  }

  async runCreate(objective: string, remote?: { pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!objective || objective.trim() === '') throw new OrcaHubError('invalid-argument', 'run-create requires --objective')
    return this.call('run-create', ['--objective', objective, ...this.remoteTargetFlags(remote)])
  }

  async runShow(runId: string, remote?: { pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!runId) throw new OrcaHubError('invalid-argument', 'run-show requires run id')
    return this.call('run-show', ['--id', runId, ...this.remoteTargetFlags(remote)])
  }

  async runList(remote?: { pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    return this.call('run-list', this.remoteTargetFlags(remote))
  }

  async runUse(runId: string, remote?: { pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!runId) throw new OrcaHubError('invalid-argument', 'run-use requires run id')
    return this.call('run-use', ['--id', runId, ...this.remoteTargetFlags(remote)])
  }

  async taskCreate(input: { spec: string; taskTitle?: string; deps?: string; parent?: string; run?: string; displayName?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!input.spec || input.spec.trim() === '') throw new OrcaHubError('invalid-argument', 'task-create requires spec')
    // W2108: long specs go over stdin (--spec-file -, verified against 1.4.312 help).
    const stdin = input.spec.length > 8_000 ? input.spec : undefined
    const flags = stdin !== undefined ? ['--spec-file', '-'] : ['--spec', input.spec]
    if (input.taskTitle) flags.push('--task-title', input.taskTitle)
    if (input.displayName) flags.push('--display-name', input.displayName)
    if (input.deps) flags.push('--deps', input.deps)
    if (input.parent) flags.push('--parent', input.parent)
    if (input.run) flags.push('--run', input.run)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('task-create', flags, stdin !== undefined ? { stdin } : {})
  }

  async taskList(input: { run?: string; status?: string; ready?: boolean; brief?: boolean; pairingCode?: string; environment?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.run) flags.push('--run', input.run)
    if (input.status) flags.push('--status', input.status)
    if (input.ready) flags.push('--ready')
    if (input.brief) flags.push('--brief')
    flags.push(...this.remoteTargetFlags(input))
    return this.call('task-list', flags)
  }

  async taskUpdate(input: { id?: string; status?: string; result?: string; note?: string; run?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    // W2283 Batch 1（help task-update Notes）：--note（≤500 字符、active workers only、
    // omit --id）与 --status 互斥两种形态——note 模式不送 --id/--status，fail closed。
    if (input.note !== undefined) {
      if (input.status !== undefined || input.result !== undefined) throw new OrcaHubError('invalid-argument', 'task-update --note cannot be combined with --status/--result (help: --note <text> | --status <status> [--result])')
      if (input.id !== undefined) throw new OrcaHubError('invalid-argument', 'task-update --note must omit --id (help Notes: active workers only)')
      if (input.note.length > 500) throw new OrcaHubError('invalid-argument', 'task-update --note is limited to 500 characters (got ' + input.note.length + ')')
      const noteFlags: string[] = ['--note', input.note]
      if (input.run) noteFlags.push('--run', input.run)
      noteFlags.push(...this.remoteTargetFlags(input))
      return this.call('task-update', noteFlags)
    }
    if (!input.id) throw new OrcaHubError('invalid-argument', 'task-update requires --id (or --note for the passive-progress form)')
    if (!input.status) throw new OrcaHubError('invalid-argument', 'task-update requires --status')
    const flags = ['--id', input.id, '--status', input.status]
    if (input.result) flags.push('--result', input.result)
    if (input.run) flags.push('--run', input.run)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('task-update', flags)
  }

  async workerStart(input: { task?: string; spec?: string; run?: string; agent?: string; model?: string; effort?: string; worktree?: string; name?: string; repo?: string; baseBranch?: string; displayName?: string; setup?: string; deps?: string; parent?: string; taskTitle?: string; keepOpen?: boolean; timeoutMs?: number; item?: number; on?: string; retryOf?: string; for?: string; comment?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    const agent = (input.agent ?? this.options.agent ?? '').trim()
    if (!agent) throw new OrcaHubError('no-agent', 'worker-start requires --agent (<id> such as claude, codex, kimi, dsh)')
    if (!input.task && !input.spec) throw new OrcaHubError('invalid-argument', 'worker-start requires --task or --spec')
    // W2283 Batch 1（help worker-start Notes）：--item 与 --on 不能同用；--retry-of
    // 需要 --task（--spec 会新建 Task）。
    if (typeof input.on === 'boolean') throw new OrcaHubError('invalid-argument', 'worker-start --on must be a string server selector, not a boolean (help: --on <saved-environment>)')
        // W2312 item 6：item 校验与 send 一致——非整数或 <1 在 spawn 前拒。
    if (input.item !== undefined && (!Number.isInteger(input.item) || input.item < 1)) throw new OrcaHubError('invalid-argument', 'worker-start --item must be an integer ≥ 1 (got ' + input.item + ')')
    if (input.item !== undefined && input.on !== undefined) throw new OrcaHubError('invalid-argument', 'worker-start --item cannot be combined with --on (help Notes)')
    if (input.retryOf !== undefined && !input.task) throw new OrcaHubError('invalid-argument', 'worker-start --retry-of needs --task naming the failed Task (help Notes: --spec creates a new one)')
    // W2420 (W2402 finding 1): a NEW worktree (new-child/new-top-level) is created
    // from the repo's DEFAULT branch when --base-branch is omitted — the W2402
    // pilot got a master-based worktree instead of the working branch and the
    // worker adapted to the wrong layout. When the caller did not pin a base and
    // the cwd is inside a git checkout, default --base-branch to the CURRENT
    // branch (one best-effort git call; any failure falls back to the CLI default).
    const createsWorktree = input.worktree === 'new-child' || input.worktree === 'new-top-level'
    let baseBranch = input.baseBranch
    if (createsWorktree && !baseBranch && this.options.workerBaseBranchAuto !== false) {
      // W2428 (W2426 P1-1): the plugin cwd is usually NOT the code checkout — the
      // W2402 pilot's coordinator cwd was D:/Project/DSH and the cwd git probe
      // came up empty, so the CLI fell back to the repo default branch again.
      // Resolution order for the base branch: repo-registry FIRST (Orca's own
      // worktree rows carry the registered checkout's live branch, keyed by the
      // --repo selector), then the cwd git probe (kept for repo-cwd callers).
      baseBranch = await this.resolveRepoBaseBranch(input.repo)
      if (!baseBranch) baseBranch = await this.currentGitBranch()
    }
    const flags: string[] = []
    if (input.task) flags.push('--task', input.task)
    if (input.spec) flags.push('--spec', input.spec)
    if (input.run) flags.push('--run', input.run)
    if (input.agent) flags.push('--agent', agent)
    if (input.model) flags.push('--model', input.model)
    if (input.effort) flags.push('--effort', input.effort)
    if (input.worktree) flags.push('--worktree', input.worktree)
    if (input.name) flags.push('--name', input.name)
    if (input.repo) flags.push('--repo', input.repo)
    if (baseBranch) flags.push('--base-branch', baseBranch)
    if (input.displayName) flags.push('--display-name', input.displayName)
    if (input.taskTitle) flags.push('--task-title', input.taskTitle)
    if (input.deps) flags.push('--deps', input.deps)
    if (input.parent) flags.push('--parent', input.parent)
    const setup = input.setup ?? this.options.setup
    if (setup) flags.push('--setup', setup)
    if (input.keepOpen) flags.push('--keep-open')
    if (input.timeoutMs !== undefined) flags.push('--timeout-ms', String(input.timeoutMs))
    if (input.item !== undefined) flags.push('--item', String(input.item))
    if (input.on) flags.push('--on', input.on)
    if (input.retryOf) flags.push('--retry-of', input.retryOf)
    if (input.for) flags.push('--for', input.for)
    if (input.comment) flags.push('--comment', input.comment)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('worker-start', flags)
  }

  async workerShow(dispatchId: string, remote?: { pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!dispatchId) throw new OrcaHubError('invalid-argument', 'worker-show requires dispatch id')
    return this.call('worker-show', ['--dispatch', dispatchId, ...this.remoteTargetFlags(remote)])
  }

  async workerRead(dispatchId: string, source?: string, cursor?: string, limit?: number, remote?: { pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!dispatchId) throw new OrcaHubError('invalid-argument', 'worker-read requires dispatch id')
    const flags = ['--dispatch', dispatchId]
    if (source) flags.push('--source', source)
    if (cursor) flags.push('--cursor', cursor)
    if (limit !== undefined) flags.push('--limit', String(limit))
    flags.push(...this.remoteTargetFlags(remote))
    return this.call('worker-read', flags)
  }

  async workerStop(dispatchId: string, remote?: { pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!dispatchId) throw new OrcaHubError('invalid-argument', 'worker-stop requires dispatch id')
    return this.call('worker-stop', ['--dispatch', dispatchId, ...this.remoteTargetFlags(remote)])
  }

  async workerRelease(dispatchId: string, remote?: { pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!dispatchId) throw new OrcaHubError('invalid-argument', 'worker-release requires dispatch id')
    return this.call('worker-release', ['--dispatch', dispatchId, ...this.remoteTargetFlags(remote)])
  }

  async gateCreate(input: { task: string; question: string; options?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!input.task) throw new OrcaHubError('invalid-argument', 'gate-create requires --task')
    if (!input.question) throw new OrcaHubError('invalid-argument', 'gate-create requires --question')
    const flags = ['--task', input.task, '--question', input.question]
    if (input.options) flags.push('--options', input.options)
    flags.push(...this.remoteTargetFlags(input))
    return this.call('gate-create', flags)
  }

  async gateResolve(gateId: string, resolution: string, remote?: { pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (!gateId) throw new OrcaHubError('invalid-argument', 'gate-resolve requires gate id')
    if (!resolution) throw new OrcaHubError('invalid-argument', 'gate-resolve requires resolution')
    return this.call('gate-resolve', ['--id', gateId, '--resolution', resolution, ...this.remoteTargetFlags(remote)])
  }

  async gateList(run?: string, remote?: { pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    const flags = run ? ['--run', run] : []
    flags.push(...this.remoteTargetFlags(remote))
    return this.call('gate-list', flags)
  }

  async inbox(run?: string, remote?: { pairingCode?: string; environment?: string }, full?: boolean): Promise<OrcaCall> {
    const flags = run ? ['--run', run] : []
    // W2330: reconciliation sweep — help orchestration_inbox.txt Usage lists --full.
    if (full === true) flags.push('--full')
    flags.push(...this.remoteTargetFlags(remote))
    return this.call('inbox', flags)
  }

}
