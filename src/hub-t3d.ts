import { OrcaHubComputer } from './hub-computer.ts'
import type { AutomationsCreateInput, AutomationsEditInput, AutomationsRemoveInput, OrcaAdapterT3d } from './orca-adapter-t3d.ts'

/** W2549 T3D: hub methods for the 32 T3D actions. */
export class OrcaHubT3d extends OrcaHubComputer {
  async automationsCreate(input: AutomationsCreateInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('automation-created', ledgerInput, () => (this.adapter as OrcaAdapterT3d).automationsCreate(input))
  }

  async automationsEdit(input: AutomationsEditInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('automation-edited', ledgerInput, () => (this.adapter as OrcaAdapterT3d).automationsEdit(input))
  }

  async automationsRemove(input: AutomationsRemoveInput): Promise<Record<string, unknown>> {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'pairingCode' && value !== undefined))
    return this.mutating('automation-removed', ledgerInput, () => (this.adapter as OrcaAdapterT3d).automationsRemove(input))
  }
}
