/**
 * Orca hub facade: infrastructure + legacy orchestration in hub-core.ts,
 * the W2105/W2125/W2127 P1 surface in hub-p1.ts, and the W2129 Linear
 * surface in hub-linear.ts — split in W2129 for the 800-line budget.
 */
import type { OrcaHubOptions } from './hub-core.ts'
import { OrcaHubReadonly } from './hub-readonly.ts'
import { OrcaHubBrowser } from './hub-browser.ts'
import { OrcaHubComputer } from './hub-computer.ts'
import { OrcaHubT3d } from './hub-t3d.ts'

export type { HubExternalEvent, TaskRef, OrcaHubOptions } from './hub-core.ts'
export type { OrcaJournalEntry } from './journal.ts'
export type { OrcaRunBinding } from './bindings.ts'
export { OrcaHubCore } from './hub-core.ts'
export { OrcaHubP1 } from './hub-p1.ts'
export { OrcaHubLinear } from './hub-linear.ts'
export { OrcaHubJira } from './hub-jira.ts'
export { OrcaHubGoogle } from './hub-google.ts'
export { OrcaHubSlack } from './hub-slack.ts'
export { OrcaHubEmulator } from './hub-emulator.ts'
export { OrcaHubReadonly } from './hub-readonly.ts'
export { OrcaHubBrowser } from './hub-browser.ts'
export { OrcaHubComputer } from './hub-computer.ts'
export { OrcaHubT3d }
export { OrcaHubT3d as OrcaHub } from './hub-t3d.ts'

export function createOrcaHub(options: OrcaHubOptions = {}): OrcaHubT3d {
  return new OrcaHubT3d(options)
}

export function toolErrorFromCardinality(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const rec = value as Record<string, unknown>
  if (typeof rec.error === 'string') return rec.error
  if (typeof rec.error === 'object' && rec.error !== null && !Array.isArray(rec.error)) {
    const err = rec.error as Record<string, unknown>
    if (typeof err.message === 'string') return err.message
  }
  return undefined
}
