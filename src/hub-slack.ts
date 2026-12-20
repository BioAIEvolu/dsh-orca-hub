import { OrcaHubGoogle } from './hub-google.ts'

/** W2139 B3: Slack surface (12 actions). scheduled 双形态：读不记；cancel 记。 */
export class OrcaHubSlack extends OrcaHubGoogle {
  async slackAttach(input: { place: string; attachFile: string; text?: string }): Promise<Record<string, unknown>> {
    return this.mutating('slack-attached', { ...input }, () => this.adapter.slackAttach(input))
  }

  async slackCanvas(input: { place: string; canvasTitle: string; markdown?: string }): Promise<Record<string, unknown>> {
    return this.mutating('slack-canvas-created', { ...input }, () => this.adapter.slackCanvas(input))
  }

  async slackCheck(input: { place: string; join?: boolean }): Promise<Record<string, unknown>> {
    return (await this.adapter.slackCheck(input)).result
  }

  async slackCheckJoin(input: { place: string }): Promise<Record<string, unknown>> {
    return this.mutating('slack-channel-joined', { ...input }, () => this.adapter.slackCheck({ ...input, join: true }))
  }

  async slackDelete(input: { message: string }): Promise<Record<string, unknown>> {
    return this.mutating('slack-message-deleted', { ...input }, () => this.adapter.slackDelete(input))
  }

  async slackEdit(input: { message: string; text: string }): Promise<Record<string, unknown>> {
    return this.mutating('slack-message-edited', { ...input }, () => this.adapter.slackEdit(input))
  }

  async slackFind(input: { name?: string; search?: string; workspace?: string; limit?: number }): Promise<Record<string, unknown>> {
    return (await this.adapter.slackFind(input)).result
  }

  async slackList(input: { place: string; canvasTitle: string; items: string[] }): Promise<Record<string, unknown>> {
    return this.mutating('slack-list-created', { ...input }, () => this.adapter.slackList(input))
  }

  async slackPin(input: { message: string; remove?: boolean }): Promise<Record<string, unknown>> {
    return this.mutating('slack-pin-toggled', { ...input }, () => this.adapter.slackPin(input))
  }

  async slackPost(input: { place: string; text: string; at?: string }): Promise<Record<string, unknown>> {
    return this.mutating('slack-posted', { ...input }, () => this.adapter.slackPost(input))
  }

  async slackReact(input: { message: string; emoji: string; remove?: boolean }): Promise<Record<string, unknown>> {
    return this.mutating('slack-react-toggled', { ...input }, () => this.adapter.slackReact(input))
  }

  async slackRead(input: { place: string; limit?: number; before?: string; download?: boolean; downloadId?: string; out?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.slackRead(input)).result
  }

  async slackScheduledRead(input: { place: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.slackScheduled(input)).result
  }

  async slackScheduledCancel(input: { place: string; cancel: string }): Promise<Record<string, unknown>> {
    return this.mutating('slack-schedule-cancelled', { ...input }, () => this.adapter.slackScheduled(input))
  }
}
