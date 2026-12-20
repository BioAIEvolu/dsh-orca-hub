import { OrcaHubSlack } from './hub-slack.ts'

/** W2139 B3: emulator surface (16 actions). Reads plain; writes ledgered. */
export class OrcaHubEmulator extends OrcaHubSlack {
  async emulatorAttach(input: { device?: string; worktreeSel?: string; focus?: boolean }): Promise<Record<string, unknown>> {
    return this.mutating('emulator-attached', { ...input }, () => this.adapter.emulatorAttach(input))
  }

  async emulatorAx(input: { device?: string; worktreeSel?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.emulatorAx(input)).result
  }

  async emulatorButton(input: { name: string; device?: string; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return this.mutating('emulator-button-pressed', { ...input }, () => this.adapter.emulatorButton(input))
  }

  async emulatorDevices(input: { worktreeSel?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.emulatorDevices(input)).result
  }

  async emulatorExec(input: { command: string; device?: string; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return this.mutating('emulator-command-executed', { ...input }, () => this.adapter.emulatorExec(input))
  }

  async emulatorGesture(input: { gestureJson: string; device?: string; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return this.mutating('emulator-gesture-performed', { ...input }, () => this.adapter.emulatorGesture(input))
  }

  async emulatorInstall(input: { apkPath: string; reinstall?: boolean; device?: string }): Promise<Record<string, unknown>> {
    return this.mutating('emulator-apk-installed', { ...input }, () => this.adapter.emulatorInstall(input))
  }

  async emulatorKill(input: { device?: string; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return this.mutating('emulator-killed', { ...input }, () => this.adapter.emulatorKill(input))
  }

  async emulatorLaunch(input: { packageName: string; activity?: string; device?: string }): Promise<Record<string, unknown>> {
    return this.mutating('emulator-app-launched', { ...input }, () => this.adapter.emulatorLaunch(input))
  }

  async emulatorList(input: { worktreeSel?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.emulatorList(input)).result
  }

  async emulatorLogcat(input: { lines?: number; device?: string; worktreeSel?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.emulatorLogcat(input)).result
  }

  async emulatorPermissions(input: { permissionOp: string; packageName: string; permission: string; device?: string }): Promise<Record<string, unknown>> {
    return this.mutating('emulator-permission-set', { ...input }, () => this.adapter.emulatorPermissions(input))
  }

  async emulatorRotate(input: { orientation: string; device?: string; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return this.mutating('emulator-rotated', { ...input }, () => this.adapter.emulatorRotate(input))
  }

  async emulatorShutdown(input: { device?: string; emulator?: string; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return this.mutating('emulator-shutdown', { ...input }, () => this.adapter.emulatorShutdown(input))
  }

  async emulatorTap(input: { tapX: number; tapY: number; device?: string; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return this.mutating('emulator-tapped', { ...input }, () => this.adapter.emulatorTap(input))
  }

  async emulatorType(input: { typeText: string; device?: string; worktreeSel?: string }): Promise<Record<string, unknown>> {
    return this.mutating('emulator-text-typed', { ...input }, () => this.adapter.emulatorType(input))
  }
}
