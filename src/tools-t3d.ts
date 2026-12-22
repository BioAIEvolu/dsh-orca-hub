import { fail, requiredString, typedArg, type HubToolDeps } from './tools-shared.ts'
import { automationsCreateInput, automationsEditInput } from './tools-t3d-input.ts'

/** W2549 T3D: branch table for the 33 T3D actions. */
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
    default:
      return undefined
  }
}
