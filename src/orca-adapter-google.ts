import { OrcaAdapterJira } from './orca-adapter-jira.ts'
import { OrcaHubError } from './errors.ts'
import type { OrcaCall } from './orca-adapter-core.ts'

/**
 * W2135 B3: Google family typed surface (30 actions across gmail/google/
 * calendar/contacts/drive/docs/sheets; google connect/client-export/
 * client-import/disconnect skipped — credential/OAuth paths; jira-connection
 * analogue google-status IS a read and IS included).
 * Every flag verified against archived + fresh 1.4.312 help
 * (workspace/w2135-cli-probe/*.txt). Long bodies ride stdin (--body-file -
 * / --values-file -) only when actually sent — short text stays on argv.
 */
export class OrcaAdapterGoogle extends OrcaAdapterJira {
  private acct(site?: string, account?: string): string[] {
    return account ? ['--account', account] : []
  }

  async gmailArchive(input: { targets: string[]; account?: string }): Promise<OrcaCall> {
    if (!input.targets || input.targets.length === 0) throw new OrcaHubError('invalid-argument', 'gmail-archive requires at least one thread/msg id or Gmail link')
    return this.call('gmail-archive', [...input.targets, ...this.acct(undefined, input.account)])
  }

  async gmailLabel(input: { targets: string[]; addLabels?: string[]; removeLabels?: string[]; account?: string }): Promise<OrcaCall> {
    if (!input.targets || input.targets.length === 0) throw new OrcaHubError('invalid-argument', 'gmail-label requires at least one thread/msg id or Gmail link')
    const flags: string[] = [...input.targets]
    for (const l of input.addLabels ?? []) flags.push('--add', l)
    for (const l of input.removeLabels ?? []) flags.push('--remove', l)
    return this.call('gmail-label', [...flags, ...this.acct(undefined, input.account)])
  }

  async gmailMarkRead(input: { targets: string[]; account?: string }): Promise<OrcaCall> {
    if (!input.targets || input.targets.length === 0) throw new OrcaHubError('invalid-argument', 'gmail-mark-read requires at least one thread/msg id or Gmail link')
    return this.call('gmail-mark-read', [...input.targets, ...this.acct(undefined, input.account)])
  }

  // W2137 建议1：按 help 修正两形态——下载是「--download <附件引用> [--out <路径>]」
  //（无位置参数），读是「<gmail:thread|msg 引用> [--offset]」。
  async gmailRead(input: { target: string; offset?: number; download?: boolean; out?: string; account?: string }): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.download === true) {
      if (!input.target) throw new OrcaHubError('invalid-argument', 'gmail-read --download requires an attachment reference (gmail:att:…)')
      flags.push('--download', input.target)
      if (input.out) flags.push('--out', input.out)
    } else {
      if (!input.target) throw new OrcaHubError('invalid-argument', 'gmail-read requires a thread/msg id or Gmail link')
      flags.push(input.target)
      if (input.offset !== undefined) flags.push('--offset', String(input.offset))
    }
    return this.call('gmail-read', [...flags, ...this.acct(undefined, input.account)])
  }

  async gmailSearch(input: { query: string; limit?: number; pageToken?: string; account?: string }): Promise<OrcaCall> {
    if (!input.query) throw new OrcaHubError('invalid-argument', 'gmail-search requires a query')
    const flags: string[] = [input.query]
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    if (input.pageToken) flags.push('--page', input.pageToken)
    return this.call('gmail-search', [...flags, ...this.acct(undefined, input.account)])
  }

  async gmailDraft(input: { to?: string; subject: string; body: string; replyTo?: string; replyAll?: boolean; forward?: string; draft?: string; cc?: string; bcc?: string; attachments?: string[]; account?: string }): Promise<OrcaCall> {
    if (!input.subject) throw new OrcaHubError('invalid-argument', 'gmail-draft requires --subject')
    const flags: string[] = []
    if (input.to) flags.push('--to', input.to)
    flags.push('--subject', input.subject)
    const stdin = input.body !== undefined && input.body.length > 8_000 ? input.body : undefined
    if (input.body !== undefined) flags.push(...(stdin !== undefined ? ['--body-file', '-'] : ['--body', input.body]))
    if (input.replyTo) flags.push('--reply-to', input.replyTo)
    if (input.replyAll === true) flags.push('--reply-all')
    if (input.forward) flags.push('--forward', input.forward)
    if (input.draft) flags.push('--draft', input.draft)
    if (input.cc) flags.push('--cc', input.cc)
    if (input.bcc) flags.push('--bcc', input.bcc)
    for (const a of input.attachments ?? []) flags.push('--attach', a)
    if (input.account) flags.push('--account', input.account)
    return this.call('gmail-draft', flags, stdin !== undefined ? { stdin } : {})
  }

  async gmailSend(input: { draft: string; account?: string }): Promise<OrcaCall> {
    if (!input.draft) throw new OrcaHubError('invalid-argument', 'gmail-send requires the gmail:draft id to send')
    return this.call('gmail-send', [input.draft, ...this.acct(undefined, input.account)])
  }

  // W2137 建议3：help 是 --on|--off|--accounts——on:false 时发 --off，可以关闭。
  async googleBot(input: { bot: string; on?: boolean; accounts?: string }): Promise<OrcaCall> {
    if (!input.bot) throw new OrcaHubError('invalid-argument', 'google-bot requires the bot name')
    const flags: string[] = [input.bot]
    if (input.on === true) flags.push('--on')
    if (input.on === false) flags.push('--off')
    if (input.accounts) flags.push('--accounts', input.accounts)
    return this.call('google-bot', flags)
  }

  async googleDefault(input: { email?: string }): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.email) flags.push(input.email)
    return this.call('google-default', flags)
  }

  async googleStatus(input: { check?: boolean } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.check === true) flags.push('--check')
    return this.call('google-status', flags)
  }

  async googleConnect(input: { services?: string; account?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [key, value] of Object.entries({ services: input.services, account: input.account, pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `google-connect ${key} must be a non-empty string`)
      }
    }
    const flags = [
      ...(input.services !== undefined ? ['--services', input.services] : []),
      ...(input.account !== undefined ? ['--account', input.account] : []),
      ...this.remoteTargetFlags(input),
    ]
    return this.call('google-connect', flags)
  }

  async googleDisconnect(input: { account?: string; revoke?: boolean; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    for (const [key, value] of Object.entries({ account: input.account, revoke: input.revoke, pairingCode: input.pairingCode, environment: input.environment })) {
      if (key === 'revoke') {
        if (value !== undefined && typeof value !== 'boolean') {
          throw new OrcaHubError('invalid-argument', 'google-disconnect revoke must be a boolean')
        }
      } else if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `google-disconnect ${key} must be a non-empty string`)
      }
    }
    const flags = [
      ...(input.account !== undefined ? ['--account', input.account] : []),
      ...(input.revoke === true ? ['--revoke'] : []),
      ...this.remoteTargetFlags(input),
    ]
    return this.call('google-disconnect', flags)
  }

  async googleClientExport(input: { out: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (typeof input.out !== 'string' || input.out.trim() === '') throw new OrcaHubError('invalid-argument', 'google client export requires a non-empty out path')
    const remoteFlags = this.remoteTargetFlags(input)
    try {
      const call = await this.call('google-client-export', ['export', '--out', input.out, ...remoteFlags])
      return { ...call, result: { exported: true } }
    } catch (error) {
      const code = error instanceof OrcaHubError && error.code === 'invalid-argument' ? 'invalid-argument' : 'runtime-error'
      const message = code === 'invalid-argument'
        ? 'google client export arguments are invalid'
        : 'google client export failed; credential details were withheld'
      throw new OrcaHubError(code, message)
    }
  }

  async googleClientImport(input: { file: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (typeof input.file !== 'string' || input.file.trim() === '') throw new OrcaHubError('invalid-argument', 'google client import requires a non-empty file path')
    const remoteFlags = this.remoteTargetFlags(input)
    try {
      const call = await this.call('google-client-import', ['import', input.file, ...remoteFlags])
      return { ...call, result: { imported: true } }
    } catch (error) {
      const code = error instanceof OrcaHubError && error.code === 'invalid-argument' ? 'invalid-argument' : 'runtime-error'
      const message = code === 'invalid-argument'
        ? 'google client import arguments are invalid'
        : 'google client import failed; credential details were withheld'
      throw new OrcaHubError(code, message)
    }
  }

  private calAcct(input: { calendarId?: string; account?: string }): string[] {
    const flags: string[] = []
    if (input.calendarId) flags.push('--calendar', input.calendarId)
    return [...flags, ...(input.account ? ['--account', input.account] : [])]
  }

  async calendarList(input: { from?: string; to?: string; calendarId?: string; pageToken?: string; calendars?: boolean; account?: string }): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.from) flags.push('--from', input.from)
    if (input.to) flags.push('--to', input.to)
    if (input.pageToken) flags.push('--page', input.pageToken)
    if (input.calendars === true) flags.push('--calendars')
    return this.call('calendar-list', [...flags, ...this.calAcct(input)])
  }

  async calendarGet(input: { target: string; calendarId?: string; account?: string }): Promise<OrcaCall> {
    if (!input.target) throw new OrcaHubError('invalid-argument', 'calendar-get requires an event id or URL')
    return this.call('calendar-get', [input.target, ...this.calAcct(input)])
  }

  async calendarCreate(input: { title: string; calendarId?: string; start: string; end?: string; duration?: string; allDay?: boolean; tz?: string; with?: string; where?: string; body?: string; repeat?: string; meet?: boolean; noNotify?: boolean; account?: string }): Promise<OrcaCall> {
    if (!input.title) throw new OrcaHubError('invalid-argument', 'calendar-create requires --title')
    if (!input.start) throw new OrcaHubError('invalid-argument', 'calendar-create requires --start')
    const flags: string[] = ['--title', input.title, '--start', input.start]
    if (input.end) flags.push('--end', input.end)
    if (input.duration) flags.push('--duration', input.duration)
    if (input.allDay === true) flags.push('--all-day')
    if (input.tz) flags.push('--tz', input.tz)
    if (input.with) flags.push('--with', input.with)
    if (input.where) flags.push('--where', input.where)
    const stdin = input.body !== undefined && input.body.length > 8_000 ? input.body : undefined
    if (input.body !== undefined) flags.push(...(stdin !== undefined ? ['--body-file', '-'] : ['--body', input.body]))
    if (input.repeat) flags.push('--repeat', input.repeat)
    if (input.meet === true) flags.push('--meet')
    if (input.noNotify === true) flags.push('--no-notify')
    // W2137 建议6：calendar-create 的 --calendar 此前漏接（走 calAcct）
    return this.call('calendar-create', [...flags, ...this.calAcct(input)], stdin !== undefined ? { stdin } : {})
  }

  async calendarUpdate(input: { target: string; calendarId?: string; title?: string; start?: string; end?: string; duration?: string; allDay?: boolean; tz?: string; where?: string; body?: string; with?: string; without?: string; meet?: boolean; series?: boolean; noNotify?: boolean; account?: string }): Promise<OrcaCall> {
    if (!input.target) throw new OrcaHubError('invalid-argument', 'calendar-update requires an event id or URL')
    const flags: string[] = [input.target]
    if (input.title) flags.push('--title', input.title)
    if (input.start) flags.push('--start', input.start)
    if (input.end) flags.push('--end', input.end)
    if (input.duration) flags.push('--duration', input.duration)
    if (input.allDay === true) flags.push('--all-day')
    if (input.tz) flags.push('--tz', input.tz)
    if (input.where) flags.push('--where', input.where)
    const stdin = input.body !== undefined && input.body.length > 8_000 ? input.body : undefined
    if (input.body !== undefined) flags.push(...(stdin !== undefined ? ['--body-file', '-'] : ['--body', input.body]))
    if (input.with) flags.push('--with', input.with)
    if (input.without) flags.push('--without', input.without)
    if (input.meet === true) flags.push('--meet')
    if (input.series === true) flags.push('--series')
    if (input.noNotify === true) flags.push('--no-notify')
    return this.call('calendar-update', [...flags, ...this.calAcct(input)], stdin !== undefined ? { stdin } : {})
  }

  async calendarDelete(input: { target: string; series?: boolean; noNotify?: boolean; account?: string }): Promise<OrcaCall> {
    if (!input.target) throw new OrcaHubError('invalid-argument', 'calendar-delete requires an event id or URL')
    const flags: string[] = [input.target]
    if (input.series === true) flags.push('--series')
    if (input.noNotify === true) flags.push('--no-notify')
    return this.call('calendar-delete', [...flags, ...this.acct(undefined, input.account)])
  }

  async calendarRespond(input: { target: string; response: string; series?: boolean; account?: string }): Promise<OrcaCall> {
    if (!input.target) throw new OrcaHubError('invalid-argument', 'calendar-respond requires an event id or URL')
    if (!input.response) throw new OrcaHubError('invalid-argument', 'calendar-respond requires a response: accept, decline or maybe')
    return this.call('calendar-respond', [input.target, input.response, ...(input.series === true ? ['--series'] : []), ...this.acct(undefined, input.account)])
  }

  async calendarSuggestTime(input: { with: string; duration: string; hours?: string; from?: string; to?: string; account?: string }): Promise<OrcaCall> {
    if (!input.with) throw new OrcaHubError('invalid-argument', 'calendar-suggest-time requires --with')
    if (!input.duration) throw new OrcaHubError('invalid-argument', 'calendar-suggest-time requires --duration')
    const flags: string[] = ['--with', input.with, '--duration', input.duration]
    if (input.hours) flags.push('--hours', input.hours)
    if (input.from) flags.push('--from', input.from)
    if (input.to) flags.push('--to', input.to)
    return this.call('calendar-suggest-time', [...flags, ...this.acct(undefined, input.account)])
  }

  async contactsFind(input: { name: string; account?: string }): Promise<OrcaCall> {
    if (!input.name) throw new OrcaHubError('invalid-argument', 'contacts-find requires a name')
    return this.call('contacts-find', [input.name, ...this.acct(undefined, input.account)])
  }

  async driveSearch(input: { query?: string; in?: string; limit?: number; pageToken?: string; account?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.query) flags.push(input.query)
    if (input.in) flags.push('--in', input.in)
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    if (input.pageToken) flags.push('--page', input.pageToken)
    return this.call('drive-search', [...flags, ...this.acct(undefined, input.account)])
  }

  async driveList(input: { folder: string; limit?: number; pageToken?: string; account?: string }): Promise<OrcaCall> {
    if (!input.folder) throw new OrcaHubError('invalid-argument', 'drive-list requires a folder')
    const flags: string[] = [input.folder]
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    if (input.pageToken) flags.push('--page', input.pageToken)
    return this.call('drive-list', [...flags, ...this.acct(undefined, input.account)])
  }

  // W2137 建议2：按 help 修正两形态——下载是「--download <file> [--out <路径>]」，
  // 读是「<file> [--offset]」；两个形态都不带多余位置参数。
  async driveRead(input: { file: string; offset?: number; download?: boolean; out?: string; account?: string }): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.download === true) {
      if (!input.file) throw new OrcaHubError('invalid-argument', 'drive-read --download requires a file')
      flags.push('--download', input.file)
      if (input.out) flags.push('--out', input.out)
    } else {
      if (!input.file) throw new OrcaHubError('invalid-argument', 'drive-read requires a file')
      flags.push(input.file)
      if (input.offset !== undefined) flags.push('--offset', String(input.offset))
    }
    return this.call('drive-read', [...flags, ...this.acct(undefined, input.account)])
  }

  async driveMkdir(input: { name: string; in?: string; account?: string }): Promise<OrcaCall> {
    if (!input.name) throw new OrcaHubError('invalid-argument', 'drive-mkdir requires a folder name')
    const flags: string[] = [input.name]
    if (input.in) flags.push('--in', input.in)
    return this.call('drive-mkdir', [...flags, ...this.acct(undefined, input.account)])
  }

  async driveMove(input: { file: string; folder: string; account?: string }): Promise<OrcaCall> {
    if (!input.file) throw new OrcaHubError('invalid-argument', 'drive-move requires a file')
    if (!input.folder) throw new OrcaHubError('invalid-argument', 'drive-move requires a target folder')
    return this.call('drive-move', [input.file, input.folder, ...this.acct(undefined, input.account)])
  }

  async driveShare(input: { file: string; with: string; role?: string; noNotify?: boolean; account?: string }): Promise<OrcaCall> {
    if (!input.file) throw new OrcaHubError('invalid-argument', 'drive-share requires a file')
    if (!input.with) throw new OrcaHubError('invalid-argument', 'drive-share requires --with emails')
    if (input.role !== undefined && input.role !== 'reader' && input.role !== 'commenter' && input.role !== 'writer') throw new OrcaHubError('invalid-argument', 'drive-share --role must be reader, commenter or writer')
    const flags: string[] = [input.file, '--with', input.with]
    if (input.role) flags.push('--role', input.role)
    if (input.noNotify === true) flags.push('--no-notify')
    return this.call('drive-share', [...flags, ...this.acct(undefined, input.account)])
  }

  async docsRead(input: { doc: string; offset?: number; account?: string }): Promise<OrcaCall> {
    if (!input.doc) throw new OrcaHubError('invalid-argument', 'docs-read requires a doc id or URL')
    const flags: string[] = [input.doc]
    if (input.offset !== undefined) flags.push('--offset', String(input.offset))
    return this.call('docs-read', [...flags, ...this.acct(undefined, input.account)])
  }

  async docsCreate(input: { title: string; body?: string; bodyFile?: string; folder?: string; account?: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (typeof input.title !== 'string' || input.title.trim() === '') throw new OrcaHubError('invalid-argument', 'docs-create requires a non-empty title string')
    const hasBody = input.body !== undefined
    const hasBodyFile = input.bodyFile !== undefined
    if (hasBody === hasBodyFile) throw new OrcaHubError('invalid-argument', 'docs-create requires exactly one of body or bodyFile')
    if (hasBody && (typeof input.body !== 'string' || input.body.trim() === '')) throw new OrcaHubError('invalid-argument', 'docs-create body must be a non-empty string')
    if (hasBodyFile && (typeof input.bodyFile !== 'string' || input.bodyFile.trim() === '')) throw new OrcaHubError('invalid-argument', 'docs-create bodyFile must be a non-empty string')
    for (const [key, value] of Object.entries({ folder: input.folder, account: input.account })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) throw new OrcaHubError('invalid-argument', `docs-create ${key} must be a non-empty string`)
    }
    return this.call('docs-create', [input.title, ...(hasBody ? ['--body', input.body!] : ['--body-file', input.bodyFile!]), ...(input.folder ? ['--folder', input.folder] : []), ...(input.account ? ['--account', input.account] : []), ...this.remoteTargetFlags(input)])
  }

  async docsReplace(input: { doc: string; oldText?: string; newText?: string; pairs?: string; suggest?: boolean; all?: boolean; matchCase?: boolean; account?: string }): Promise<OrcaCall> {
    if (!input.doc) throw new OrcaHubError('invalid-argument', 'docs-replace requires a doc id or URL')
    const flags: string[] = [input.doc]
    // W2139 A2（选②）：pairs 是「JSON pairs 列表文件路径」，直传 --pairs-file <path>；
    // 内容型 stdin 已移除——路径本身就是文件，不需要再经 stdin。
    if (input.pairs !== undefined) {
      flags.push('--pairs-file', input.pairs)
      if (input.suggest === true) flags.push('--suggest')
      return this.call('docs-replace', [...flags, ...this.acct(undefined, input.account)])
    }
    if (!input.oldText || !input.newText) throw new OrcaHubError('invalid-argument', 'docs-replace requires old and new text (or pairs)')
    flags.push(input.oldText, input.newText)
    if (input.suggest === true) flags.push('--suggest')
    if (input.all === true) flags.push('--all')
    if (input.matchCase === true) flags.push('--match-case')
    return this.call('docs-replace', [...flags, ...this.acct(undefined, input.account)])
  }

  async docsComment(input: { doc: string; body: string; on?: string; account?: string }): Promise<OrcaCall> {
    if (!input.doc) throw new OrcaHubError('invalid-argument', 'docs-comment requires a doc id or URL')
    if (!input.body) throw new OrcaHubError('invalid-argument', 'docs-comment requires --body')
    const flags: string[] = [input.doc, '--body', input.body]
    if (input.on) flags.push('--on', input.on)
    return this.call('docs-comment', [...flags, ...this.acct(undefined, input.account)])
  }

  async sheetsRead(input: { sheet: string; tab?: string; range?: string; account?: string }): Promise<OrcaCall> {
    if (!input.sheet) throw new OrcaHubError('invalid-argument', 'sheets-read requires a sheet id or URL')
    const flags: string[] = [input.sheet]
    if (input.tab) flags.push('--tab', input.tab)
    if (input.range) flags.push('--range', input.range)
    return this.call('sheets-read', [...flags, ...this.acct(undefined, input.account)])
  }

  private sheetValuesFlags(input: { values?: string; formulas?: boolean }): { flags: string[]; stdin?: string } {
    const flags: string[] = []
    const stdin = input.values !== undefined && input.values.length > 8_000 ? input.values : undefined
    if (input.values !== undefined) flags.push(...(stdin !== undefined ? ['--values-file', '-'] : ['--values', input.values]))
    if (input.formulas === true) flags.push('--formulas')
    return { flags, stdin }
  }

  async sheetsWrite(input: { sheet: string; tab?: string; range: string; values: string; formulas?: boolean; account?: string }): Promise<OrcaCall> {
    if (!input.sheet) throw new OrcaHubError('invalid-argument', 'sheets-write requires a sheet id or URL')
    if (!input.range) throw new OrcaHubError('invalid-argument', 'sheets-write requires --range')
    // W2173：help Usage 是 sheets write <sheet> [--tab …] --range … —— <sheet> 是必填
    // 位置参数且在最前（照 sheets read <sheet> 的写法）；W2172 审出此前从未上命令行。
    const { flags, stdin } = this.sheetValuesFlags(input)
    if (input.tab) flags.push('--tab', input.tab)
    flags.push('--range', input.range)
    return this.call('sheets-write', [input.sheet, ...flags, ...this.acct(undefined, input.account)], stdin !== undefined ? { stdin } : {})
  }

  async sheetsUpsert(input: { sheet: string; key: string; tab?: string; values: string; formulas?: boolean; account?: string }): Promise<OrcaCall> {
    if (!input.sheet) throw new OrcaHubError('invalid-argument', 'sheets-upsert requires a sheet id or URL')
    if (!input.key) throw new OrcaHubError('invalid-argument', 'sheets-upsert requires --key column')
    // W2173：help Usage 是 sheets upsert <sheet> --key <column> [--tab …] --values …
    // —— <sheet> 同为必填位置参数（照 sheets read <sheet> 的写法）。
    const { flags, stdin } = this.sheetValuesFlags(input)
    if (input.tab) flags.push('--tab', input.tab)
    flags.push('--key', input.key)
    return this.call('sheets-upsert', [input.sheet, ...flags, ...this.acct(undefined, input.account)], stdin !== undefined ? { stdin } : {})
  }
}
