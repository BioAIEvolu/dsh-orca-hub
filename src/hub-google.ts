import { OrcaHubJira } from './hub-jira.ts'
import type { OrcaHubCore } from './hub-core.ts'

/**
 * W2135 B3: Google family surface (30 actions across gmail/google/calendar/
 * contacts/drive/docs/sheets; google connect/client-export/client-import/
 * disconnect skipped — credential/OAuth paths). Reads are plain; writes are
 * confirm-gated at the tools layer and ledgered here.
 */
export class OrcaHubGoogle extends OrcaHubJira {
  async gmailArchive(input: { targets: string[]; account?: string }): Promise<Record<string, unknown>> {
    return this.mutating('mail-archived', { ...input }, () => this.adapter.gmailArchive(input))
  }

  async gmailLabel(input: { targets: string[]; addLabels?: string[]; removeLabels?: string[]; account?: string }): Promise<Record<string, unknown>> {
    return this.mutating('mail-labeled', { ...input }, () => this.adapter.gmailLabel(input))
  }

  async gmailMarkRead(input: { targets: string[]; account?: string }): Promise<Record<string, unknown>> {
    return this.mutating('mail-marked-read', { ...input }, () => this.adapter.gmailMarkRead(input))
  }

  async gmailRead(input: { target: string; offset?: number; download?: boolean; out?: string; account?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.gmailRead(input)).result
  }

  async gmailSearch(input: { query: string; limit?: number; pageToken?: string; account?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.gmailSearch(input)).result
  }

  async gmailDraft(input: { to?: string; subject: string; body: string; replyTo?: string; replyAll?: boolean; forward?: string; draft?: string; cc?: string; bcc?: string; attachments?: string[]; account?: string }): Promise<Record<string, unknown>> {
    return this.mutating('mail-drafted', { ...input }, () => this.adapter.gmailDraft(input))
  }

  async gmailSend(input: { draft: string; account?: string }): Promise<Record<string, unknown>> {
    // W2137 建议4：gmail-send 单独用 gmail-sent，与 Orca send 的 mail-sent 区分。
    return this.mutating('gmail-sent', { ...input }, () => this.adapter.gmailSend(input))
  }

  async googleBot(input: { bot: string; on?: boolean; accounts?: string }): Promise<Record<string, unknown>> {
    return this.mutating('google-bot-set', { ...input }, () => this.adapter.googleBot(input))
  }

  async googleDefault(input: { email?: string }): Promise<Record<string, unknown>> {
    return this.mutating('google-default-set', { ...input }, () => this.adapter.googleDefault(input))
  }

  async googleStatus(input: { check?: boolean } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.googleStatus(input)).result
  }

  async googleConnect(input: { services?: string; account?: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('google-connected', ledgerInput, () => this.adapter.googleConnect(input))
  }

  async googleDisconnect(input: { account?: string; revoke?: boolean; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('google-disconnected', ledgerInput, () => this.adapter.googleDisconnect(input))
  }

  async googleClientExport(input: { out: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = input.environment === undefined ? {} : { environment: input.environment }
    return this.mutating('google-client-exported', ledgerInput, () => this.adapter.googleClientExport(input))
  }

  async googleClientImport(input: { file: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = input.environment === undefined ? {} : { environment: input.environment }
    return this.mutating('google-client-imported', ledgerInput, () => this.adapter.googleClientImport(input))
  }

  async calendarList(input: { from?: string; to?: string; calendarId?: string; pageToken?: string; calendars?: boolean; account?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.calendarList(input)).result
  }

  async calendarGet(input: { target: string; calendarId?: string; account?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.calendarGet(input)).result
  }

  async calendarCreate(input: { title: string; calendarId?: string; start: string; end?: string; duration?: string; allDay?: boolean; tz?: string; with?: string; where?: string; body?: string; repeat?: string; meet?: boolean; noNotify?: boolean; account?: string }): Promise<Record<string, unknown>> {
    return this.mutating('calendar-event-created', { ...input }, () => this.adapter.calendarCreate(input))
  }

  async calendarUpdate(input: { target: string; calendarId?: string; title?: string; start?: string; end?: string; duration?: string; allDay?: boolean; tz?: string; where?: string; body?: string; with?: string; without?: string; meet?: boolean; series?: boolean; noNotify?: boolean; account?: string }): Promise<Record<string, unknown>> {
    return this.mutating('calendar-event-updated', { ...input }, () => this.adapter.calendarUpdate(input))
  }

  async calendarDelete(input: { target: string; series?: boolean; noNotify?: boolean; account?: string }): Promise<Record<string, unknown>> {
    return this.mutating('calendar-event-deleted', { ...input }, () => this.adapter.calendarDelete(input))
  }

  async calendarRespond(input: { target: string; response: string; series?: boolean; account?: string }): Promise<Record<string, unknown>> {
    return this.mutating('calendar-invite-responded', { ...input }, () => this.adapter.calendarRespond(input))
  }

  async calendarSuggestTime(input: { with: string; duration: string; hours?: string; from?: string; to?: string; account?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.calendarSuggestTime(input)).result
  }

  async contactsFind(input: { name: string; account?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.contactsFind(input)).result
  }

  async driveSearch(input: { query?: string; in?: string; limit?: number; pageToken?: string; account?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.driveSearch(input)).result
  }

  async driveList(input: { folder: string; limit?: number; pageToken?: string; account?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.driveList(input)).result
  }

  async driveRead(input: { file: string; offset?: number; download?: boolean; out?: string; account?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.driveRead(input)).result
  }

  async driveMkdir(input: { name: string; in?: string; account?: string }): Promise<Record<string, unknown>> {
    return this.mutating('drive-folder-created', { ...input }, () => this.adapter.driveMkdir(input))
  }

  async driveMove(input: { file: string; folder: string; account?: string }): Promise<Record<string, unknown>> {
    return this.mutating('drive-file-moved', { ...input }, () => this.adapter.driveMove(input))
  }

  async driveShare(input: { file: string; with: string; role?: string; noNotify?: boolean; account?: string }): Promise<Record<string, unknown>> {
    return this.mutating('drive-file-shared', { ...input }, () => this.adapter.driveShare(input))
  }

  async docsRead(input: { doc: string; offset?: number; account?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.docsRead(input)).result
  }

  async docsCreate(input: Parameters<OrcaHubCore['adapter']['docsCreate']>[0]): Promise<Record<string, unknown>> {
    const { pairingCode: _pairingCode, ...ledgerInput } = input
    return this.mutating('doc-created', ledgerInput, () => this.adapter.docsCreate(input))
  }

  async docsReplace(input: { doc: string; pairs?: string; oldText?: string; newText?: string; suggest?: boolean; all?: boolean; matchCase?: boolean; account?: string }): Promise<Record<string, unknown>> {
    return this.mutating('doc-replaced', { ...input }, () => this.adapter.docsReplace(input))
  }

  async docsComment(input: { doc: string; body: string; on?: string; account?: string }): Promise<Record<string, unknown>> {
    return this.mutating('doc-commented', { ...input }, () => this.adapter.docsComment(input))
  }

  async sheetsRead(input: { sheet: string; tab?: string; range?: string; account?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.sheetsRead(input)).result
  }

  async sheetsWrite(input: { sheet: string; tab?: string; range: string; values: string; formulas?: boolean; account?: string }): Promise<Record<string, unknown>> {
    return this.mutating('sheet-written', { ...input }, () => this.adapter.sheetsWrite(input))
  }

  async sheetsUpsert(input: { sheet: string; key: string; tab?: string; values: string; formulas?: boolean; account?: string }): Promise<Record<string, unknown>> {
    return this.mutating('sheet-upserted', { ...input }, () => this.adapter.sheetsUpsert(input))
  }}
