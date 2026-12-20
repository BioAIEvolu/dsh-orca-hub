import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { isRecord } from './errors.ts'

export interface OrcaRunBinding {
  runId: string
  objective?: string
  createdAt: number
  updatedAt: number
}

interface BindingsSnapshot {
  activeRunId?: string
  bindings: Record<string, OrcaRunBinding>
}

/** Default durable store path; used by the host wiring layer, not by the pure hub. */
export function defaultStatePath(): string {
  return join(homedir(), '.dsh', 'orca-hub', 'state.json')
}

/**
 * Resolve the store path for a host wiring layer: explicit option wins, then
 * ORCA_HUB_STATE_PATH, then the default under ~/.dsh/orca-hub. Explicit null
 * opts out of disk persistence entirely (memory-only bindings).
 */
export function resolveStatePath(explicit?: string | null, env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (explicit === null) return undefined
  if (typeof explicit === 'string' && explicit.trim() !== '') return explicit
  const fromEnv = env.ORCA_HUB_STATE_PATH?.trim()
  return fromEnv !== undefined && fromEnv !== '' ? fromEnv : defaultStatePath()
}

/**
 * Durable run bindings for the hub: which runs this hub instance manages and which
 * one is active. Survives host restarts so callers do not have to re-pass run ids.
 *
 * Fail-soft by contract: a missing, corrupt or unwritable store degrades to memory
 * and records the reason in lastError; it never makes an Orca call fail.
 */
export class OrcaRunBindings {
  private snapshot: BindingsSnapshot = { bindings: {} }
  private loaded = false
  readonly path?: string
  lastError?: string

  constructor(statePath?: string | null) {
    this.path = typeof statePath === 'string' && statePath.trim() !== '' ? statePath : undefined
  }

  private load(): void {
    if (this.loaded || !this.path) return
    this.loaded = true
    if (!existsSync(this.path)) return
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.path, 'utf8'))
      if (isRecord(parsed) && isRecord(parsed.bindings)) {
        this.snapshot = {
          activeRunId: typeof parsed.activeRunId === 'string' ? parsed.activeRunId : undefined,
          bindings: parsed.bindings as Record<string, OrcaRunBinding>,
        }
      }
    } catch (error) {
      // Corrupt store: rename it for forensics and start clean. Never throw.
      this.lastError = error instanceof Error ? error.message : String(error)
      try { renameSync(this.path, this.path + '.broken-' + Date.now()) } catch {}
    }
  }

  private save(): void {
    if (!this.path) return
    try {
      mkdirSync(dirname(this.path), { recursive: true })
      const tmp = this.path + '.tmp-' + process.pid
      writeFileSync(tmp, JSON.stringify(this.snapshot, null, 2) + '\n', 'utf8')
      renameSync(tmp, this.path)
      this.lastError = undefined
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error)
    }
  }

  /** Record a run (creating or refreshing its row) and make it the active binding. */
  bind(runId: string, meta: { objective?: string } = {}): OrcaRunBinding {
    this.load()
    const now = Date.now()
    const previous = this.snapshot.bindings[runId]
    const binding: OrcaRunBinding = {
      runId,
      objective: meta.objective ?? previous?.objective,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    }
    this.snapshot.bindings[runId] = binding
    this.snapshot.activeRunId = runId
    this.save()
    return binding
  }

  /** Switch the active binding without creating a row. False when unknown. */
  setActive(runId: string): boolean {
    this.load()
    if (this.snapshot.bindings[runId] === undefined) return false
    this.snapshot.activeRunId = runId
    this.save()
    return true
  }

  active(): string | undefined {
    this.load()
    return this.snapshot.activeRunId
  }

  /** W2095: clear a stale active binding (run no longer in Orca). Returns the cleared id. */
  clearActive(): string | undefined {
    this.load()
    const stale = this.snapshot.activeRunId
    if (stale === undefined) return undefined
    this.snapshot.activeRunId = undefined
    this.save()
    return stale
  }

  get(runId: string): OrcaRunBinding | undefined {
    this.load()
    return this.snapshot.bindings[runId]
  }

  /** Newest-first snapshot. */
  list(): OrcaRunBinding[] {
    this.load()
    return Object.values(this.snapshot.bindings).sort((a, b) => b.updatedAt - a.updatedAt)
  }
}
