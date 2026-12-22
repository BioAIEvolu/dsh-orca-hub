/**
 * Orca adapter facade: core (spawn/gate/legacy verbs) lives in
 * orca-adapter-core.ts, the W2105 P1 typed surface in orca-adapter-p1.ts.
 * Split in W2108 to respect the 800-line simplicity budget.
 */
import { OrcaAdapterCore, type OrcaAdapterOptions } from './orca-adapter-core.ts'
import { OrcaAdapterGoogle } from './orca-adapter-google.ts'
import { OrcaAdapterSlack } from './orca-adapter-slack.ts'
import { OrcaAdapterEmulator } from './orca-adapter-emulator.ts'
import { OrcaAdapterReadonly } from './orca-adapter-readonly.ts'
import { OrcaAdapterBrowser } from './orca-adapter-browser.ts'
import { OrcaAdapterComputer } from './orca-adapter-computer.ts'
import { OrcaAdapterT3d } from './orca-adapter-t3d.ts'

export type { OrcaAdapterOptions, OrcaCall, OrcaServeInput, OrcaSpawnInput, OrcaSpawnOutput, OrcaVerb } from './orca-adapter-core.ts'
export { ORCA_VERBS, orcaFailure, resolveOrcaBinary, defaultSpawn } from './orca-adapter-core.ts'
export { OrcaAdapterCore } from './orca-adapter-core.ts'
export { OrcaAdapter } from './orca-adapter-p1.ts'
export { OrcaAdapterLinear } from './orca-adapter-linear.ts'
export { OrcaAdapterJira } from './orca-adapter-jira.ts'
export { OrcaAdapterGoogle } from './orca-adapter-google.ts'
export { OrcaAdapterSlack } from './orca-adapter-slack.ts'
export { OrcaAdapterEmulator } from './orca-adapter-emulator.ts'
export { OrcaAdapterReadonly } from './orca-adapter-readonly.ts'
export { OrcaAdapterBrowser } from './orca-adapter-browser.ts'
export { OrcaAdapterComputer } from './orca-adapter-computer.ts'
export { OrcaAdapterT3d }

export function createOrcaAdapter(options: OrcaAdapterOptions = {}): OrcaAdapterT3d {
  return new OrcaAdapterT3d(options)
}
