import { fail, type HubToolDeps } from './tools-shared.ts'
import { automationsCreateInput, automationsEditInput } from './tools-t3d-input.ts'

/** W2549 T3D: branch table for the 32 T3D actions. */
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
    default:
      return undefined
  }
}
