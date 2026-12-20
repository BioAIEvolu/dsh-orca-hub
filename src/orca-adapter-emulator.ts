import { OrcaAdapterSlack } from './orca-adapter-slack.ts'
import { OrcaHubError } from './errors.ts'
import type { OrcaCall } from './orca-adapter-core.ts'

/**
 * W2139 B3: emulator typed surface (16 commands). Reads plain; writes drive a
 * real Android device — confirm-gated at the tools layer and ledgered.
 */
export class OrcaAdapterEmulator extends OrcaAdapterSlack {
  private devFlags(input: { device?: string; worktreeSel?: string }): string[] {
    const flags: string[] = []
    if (input.device) flags.push('--device', input.device)
    if (input.worktreeSel) flags.push('--worktree', input.worktreeSel)
    return flags
  }

  async emulatorAttach(input: { device?: string; worktreeSel?: string; focus?: boolean }): Promise<OrcaCall> {
    const flags = this.devFlags(input)
    if (input.focus === true) flags.push('--focus')
    return this.call('emulator-attach', flags)
  }

  async emulatorAx(input: { device?: string; worktreeSel?: string } = {}): Promise<OrcaCall> {
    return this.call('emulator-ax', this.devFlags(input))
  }

  async emulatorButton(input: { name: string; device?: string; worktreeSel?: string }): Promise<OrcaCall> {
    if (!input.name) throw new OrcaHubError('invalid-argument', 'emulator-button requires a button name')
    return this.call('emulator-button', [input.name, ...this.devFlags(input)])
  }

  async emulatorDevices(input: { worktreeSel?: string } = {}): Promise<OrcaCall> {
    return this.call('emulator-devices', this.devFlags(input))
  }

  async emulatorExec(input: { command: string; device?: string; worktreeSel?: string }): Promise<OrcaCall> {
    if (!input.command) throw new OrcaHubError('invalid-argument', 'emulator-exec requires --command')
    return this.call('emulator-exec', ['--command', input.command, ...this.devFlags(input)])
  }

  async emulatorGesture(input: { gestureJson: string; device?: string; worktreeSel?: string }): Promise<OrcaCall> {
    if (!input.gestureJson) throw new OrcaHubError('invalid-argument', 'emulator-gesture requires gesture JSON')
    return this.call('emulator-gesture', [input.gestureJson, ...this.devFlags(input)])
  }

  async emulatorInstall(input: { apkPath: string; reinstall?: boolean; device?: string }): Promise<OrcaCall> {
    if (!input.apkPath) throw new OrcaHubError('invalid-argument', 'emulator-install requires an APK path')
    const flags: string[] = [input.apkPath]
    if (input.reinstall === true) flags.push('--reinstall')
    if (input.device) flags.push('--device', input.device)
    return this.call('emulator-install', flags)
  }

  async emulatorKill(input: { device?: string; worktreeSel?: string } = {}): Promise<OrcaCall> {
    return this.call('emulator-kill', this.devFlags(input))
  }

  async emulatorLaunch(input: { packageName: string; activity?: string; device?: string }): Promise<OrcaCall> {
    if (!input.packageName) throw new OrcaHubError('invalid-argument', 'emulator-launch requires a package name')
    const flags: string[] = [input.packageName]
    if (input.activity) flags.push('--activity', input.activity)
    if (input.device) flags.push('--device', input.device)
    return this.call('emulator-launch', flags)
  }

  async emulatorList(input: { worktreeSel?: string } = {}): Promise<OrcaCall> {
    return this.call('emulator-list', this.devFlags(input))
  }

  async emulatorLogcat(input: { lines?: number; device?: string; worktreeSel?: string } = {}): Promise<OrcaCall> {
    const flags = this.devFlags(input)
    if (input.lines !== undefined) flags.push('--lines', String(input.lines))
    return this.call('emulator-logcat', flags)
  }

  async emulatorPermissions(input: { permissionOp: string; packageName: string; permission: string; device?: string }): Promise<OrcaCall> {
    if (input.permissionOp !== 'grant' && input.permissionOp !== 'revoke') throw new OrcaHubError('invalid-argument', 'emulator-permissions op must be grant or revoke')
    if (!input.packageName) throw new OrcaHubError('invalid-argument', 'emulator-permissions requires a package name')
    if (!input.permission) throw new OrcaHubError('invalid-argument', 'emulator-permissions requires a permission name')
    return this.call('emulator-permissions', [input.permissionOp, input.packageName, input.permission, ...(input.device ? ['--device', input.device] : [])])
  }

  async emulatorRotate(input: { orientation: string; device?: string; worktreeSel?: string }): Promise<OrcaCall> {
    if (!input.orientation) throw new OrcaHubError('invalid-argument', 'emulator-rotate requires an orientation')
    return this.call('emulator-rotate', [input.orientation, ...this.devFlags(input)])
  }

  async emulatorShutdown(input: { device?: string; emulator?: string; worktreeSel?: string } = {}): Promise<OrcaCall> {
    const flags = this.devFlags(input)
    if (input.emulator) flags.push('--emulator', input.emulator)
    return this.call('emulator-shutdown', flags)
  }

  async emulatorTap(input: { tapX: number; tapY: number; device?: string; worktreeSel?: string }): Promise<OrcaCall> {
    if (input.tapX === undefined || input.tapY === undefined) throw new OrcaHubError('invalid-argument', 'emulator-tap requires x and y coordinates')
    // W2145 A1：help 原文「Tap at normalized 0..1 coords (preferred for single taps)」——
    // 坐标是归一化 0..1，负数、>1、非有限数全部拒绝（W2141 时的「像素坐标无上限」前提有误）。
    if (!Number.isFinite(input.tapX) || !Number.isFinite(input.tapY) || input.tapX < 0 || input.tapX > 1 || input.tapY < 0 || input.tapY > 1) {
      throw new OrcaHubError('invalid-argument', 'emulator-tap coordinates must be normalized 0..1 (per CLI help: "Tap at normalized 0..1 coords")')
    }
    return this.call('emulator-tap', [String(input.tapX), String(input.tapY), ...this.devFlags(input)])
  }

  async emulatorType(input: { typeText: string; device?: string; worktreeSel?: string }): Promise<OrcaCall> {
    if (!input.typeText) throw new OrcaHubError('invalid-argument', 'emulator-type requires text')
    return this.call('emulator-type', [input.typeText, ...this.devFlags(input)])
  }
}
