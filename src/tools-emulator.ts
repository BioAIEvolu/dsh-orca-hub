import { type HubToolDeps, fail, requiredString, typedArg } from './tools-shared.ts'

/**
 * W2139 B3: emulator branch table (16 actions). Reads plain; writes confirm-gated
 * (strict === true) and ledgered.
 */
export async function emulatorSwitch(action: string, args: Record<string, unknown>, deps: HubToolDeps): Promise<Record<string, unknown> | undefined> {
  switch (action) {
        case 'emulator-attach':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'emulator attach drives a real Android device (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.emulatorAttach({             device: typeof args.device === 'string' ? args.device : undefined,
            worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined,
            focus: args.focus === true }) }
        case 'emulator-ax':
          return { ok: true, action, data: await deps.hub.emulatorAx({             device: typeof args.device === 'string' ? args.device : undefined,
            worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined, }) }
        case 'emulator-button':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'emulator button drives a real Android device (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.emulatorButton({ name: requiredString(args, 'name'),             device: typeof args.device === 'string' ? args.device : undefined,
            worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined, }) }
        case 'emulator-devices':
          return { ok: true, action, data: await deps.hub.emulatorDevices({ worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined }) }
        case 'emulator-exec':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'emulator exec drives a real Android device (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.emulatorExec({ command: requiredString(args, 'command'),             device: typeof args.device === 'string' ? args.device : undefined,
            worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined, }) }
        case 'emulator-gesture':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'emulator gesture drives a real Android device (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.emulatorGesture({ gestureJson: requiredString(args, 'gestureJson'),             device: typeof args.device === 'string' ? args.device : undefined,
            worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined, }) }
        case 'emulator-install':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'emulator install drives a real Android device (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.emulatorInstall({
            apkPath: requiredString(args, 'apkPath'),
            reinstall: args.reinstall === true,
            device: typeof args.device === 'string' ? args.device : undefined,
          }) }
        case 'emulator-kill':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'emulator kill drives a real Android device (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.emulatorKill({             device: typeof args.device === 'string' ? args.device : undefined,
            worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined, }) }
        case 'emulator-launch':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'emulator launch drives a real Android device (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.emulatorLaunch({
            packageName: requiredString(args, 'packageName'),
            // W2233 建议2：activity 在本动作只收字符串（--activity <name>）——布尔分支
            // （linear-issue 的 activity feed）显式拒绝，照 tab/on 的 typedArg 做法。
            activity: typedArg<string>(args, 'activity', 'string', action),
            device: typeof args.device === 'string' ? args.device : undefined,
          }) }
        case 'emulator-list':
          return { ok: true, action, data: await deps.hub.emulatorList({ worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined }) }
        case 'emulator-logcat':
          return { ok: true, action, data: await deps.hub.emulatorLogcat({
            lines: typeof args.lines === 'number' ? args.lines : undefined,
                        device: typeof args.device === 'string' ? args.device : undefined,
            worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined,
          }) }
        case 'emulator-permissions':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'emulator permissions drives a real Android device (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.emulatorPermissions({
            permissionOp: requiredString(args, 'permissionOp'),
            packageName: requiredString(args, 'packageName'),
            permission: requiredString(args, 'permission'),
            device: typeof args.device === 'string' ? args.device : undefined,
          }) }
        case 'emulator-rotate':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'emulator rotate drives a real Android device (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.emulatorRotate({
            orientation: requiredString(args, 'orientation'),
            device: typeof args.device === 'string' ? args.device : undefined,
            worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined,
          }) }
        case 'emulator-shutdown':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'emulator shutdown drives a real Android device (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.emulatorShutdown({             device: typeof args.device === 'string' ? args.device : undefined,
            worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined,
            emulator: typeof args.emulator === 'string' ? args.emulator : undefined }) }
        case 'emulator-tap':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'emulator tap drives a real Android device (write) — pass confirm:true to proceed')
          }
          if (typeof args.tapX !== 'number' || typeof args.tapY !== 'number') {
            return fail('invalid-argument', 'emulator-tap requires numeric tapX and tapY')
          }
          return { ok: true, action, data: await deps.hub.emulatorTap({
            tapX: args.tapX,
            tapY: args.tapY,
                        device: typeof args.device === 'string' ? args.device : undefined,
            worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined,
          }) }
        case 'emulator-type':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'emulator type drives a real Android device (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.emulatorType({
            typeText: requiredString(args, 'typeText'),
                        device: typeof args.device === 'string' ? args.device : undefined,
            worktreeSel: typeof args.worktreeSel === 'string' ? args.worktreeSel : undefined,
          }) }
    default:
      return undefined
  }
}
