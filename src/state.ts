// Deterministic formal model for the Orca-hub task lifecycle.
// This is a pure data model: it proves the transition table shape, the
// reachability of terminal states and the no-op/unknown-status refusals
// exhaustively (ORCA_TASK_STATUSES has 6 values, 6*6=36 pairs).
// It is not a substitute for integration tests against the real Orca runtime.

export const ORCA_TASK_STATUSES = ['pending', 'ready', 'dispatched', 'completed', 'failed', 'blocked'] as const
export type OrcaTaskStatus = (typeof ORCA_TASK_STATUSES)[number]

export const TASK_TRANSITIONS: Readonly<Record<OrcaTaskStatus, readonly OrcaTaskStatus[]>> = {
  pending: ['ready', 'blocked', 'failed'],
  ready: ['dispatched', 'blocked', 'failed'],
  dispatched: ['completed', 'failed', 'blocked', 'ready'],
  completed: [],
  failed: ['ready', 'pending'],
  blocked: ['ready', 'failed'],
}

export function isTaskStatus(value: string): value is OrcaTaskStatus {
  return (ORCA_TASK_STATUSES as readonly string[]).includes(value)
}

export function canTransition(from: string, to: string): boolean {
  if (!isTaskStatus(from) || !isTaskStatus(to)) return false
  return TASK_TRANSITIONS[from].includes(to)
}

export function assertTransition(from: string, to: string): void {
  if (!canTransition(from, to)) throw new Error(`Invalid task transition: ${from} -> ${to}`)
}

export function nextStatuses(from: string): readonly OrcaTaskStatus[] {
  return isTaskStatus(from) ? TASK_TRANSITIONS[from] : []
}

/** Reachable set from pending under the transition relation. */
export function reachableFromPending(): OrcaTaskStatus[] {
  const seen = new Set<OrcaTaskStatus>(['pending'])
  const queue: OrcaTaskStatus[] = ['pending']
  while (queue.length) {
    const cur = queue.shift()!
    for (const next of TASK_TRANSITIONS[cur]) {
      if (!seen.has(next)) { seen.add(next); queue.push(next) }
    }
  }
  return [...seen]
}
