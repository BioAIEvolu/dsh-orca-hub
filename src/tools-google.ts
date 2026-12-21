import { type HubToolDeps, fail, remoteOf, requiredString, typedArg } from './tools-shared.ts'

/**
 * W2135 B3: Google branch table (30 actions). Reads plain; writes confirm-gated
 * (strict === true) and ledgered by the hub.
 */
export async function googleSwitch(action: string, args: Record<string, unknown>, deps: HubToolDeps): Promise<Record<string, unknown> | undefined> {
  switch (action) {
        case 'gmail-archive':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google archive is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.gmailArchive({
            targets: (typeof args.target === 'string' ? [args.target] : (Array.isArray(args.target) ? args.target.map(String) : undefined)) ?? [],
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'gmail-label':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google label is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.gmailLabel({
            targets: (typeof args.target === 'string' ? [args.target] : (Array.isArray(args.target) ? args.target.map(String) : undefined)) ?? [],
            addLabels: (typeof args.addLabel === 'string' ? [args.addLabel] : (Array.isArray(args.addLabel) ? args.addLabel.map(String) : undefined)),
            removeLabels: (typeof args.removeLabel === 'string' ? [args.removeLabel] : (Array.isArray(args.removeLabel) ? args.removeLabel.map(String) : undefined)),
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'gmail-mark-read':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google mark-read is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.gmailMarkRead({
            targets: (typeof args.target === 'string' ? [args.target] : (Array.isArray(args.target) ? args.target.map(String) : undefined)) ?? [],
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'gmail-read':
          return { ok: true, action, data: await deps.hub.gmailRead({
            target: requiredString(args, 'target'),
            offset: typeof args.offset === 'number' ? args.offset : undefined,
            download: args.download === true,
            out: typeof args.out === 'string' ? args.out : undefined,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'gmail-search':
          return { ok: true, action, data: await deps.hub.gmailSearch({
            query: requiredString(args, 'query'),
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            pageToken: typeof args.pageToken === 'string' ? args.pageToken : undefined,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'gmail-draft':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google draft is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.gmailDraft({
            to: typeof args.to === 'string' ? args.to : undefined,
            subject: requiredString(args, 'subject'),
            body: requiredString(args, 'body'),
            replyTo: typeof args.replyTo === 'string' ? args.replyTo : undefined,
            replyAll: args.replyAll === true,
            forward: typeof args.forward === 'string' ? args.forward : undefined,
            draft: typeof args.draft === 'string' ? args.draft : undefined,
            cc: typeof args.cc === 'string' ? args.cc : undefined,
            bcc: typeof args.bcc === 'string' ? args.bcc : undefined,
            attachments: (typeof args.attachment === 'string' ? [args.attachment] : (Array.isArray(args.attachment) ? args.attachment.map(String) : undefined)),
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'gmail-send':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google send is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.gmailSend({
            draft: requiredString(args, 'draft'),
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'google-bot':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google google-bot is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.googleBot({
            bot: requiredString(args, 'bot'),
            // W2139 A1: 三态透传——true 发 --on、false 发 --off、不传都不发（不传 ≠ 关）。
            // W2187 建议3：on 在本动作只收布尔——字符串分支（docs-comment 的锚点）显式拒绝。
            on: typedArg<boolean>(args, 'on', 'boolean', action),
            accounts: typeof args.accounts === 'string' ? args.accounts : undefined,
          }) }
        case 'google-default':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google google-default is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.googleDefault({
            email: typeof args.to === 'string' ? args.to : undefined,
          }) }
        case 'google-status':
          return { ok: true, action, data: await deps.hub.googleStatus({ check: args.check === true }) }
        case 'google-connect':
          if (args.confirm !== true) return fail('invalid-argument', 'google connect signs a Google account in on this computer (external auth write) — pass confirm:true to proceed')
          { const services = typedArg<string>(args, 'services', 'string', action), account = typedArg<string>(args, 'account', 'string', action)
            typedArg<string>(args, 'pairingCode', 'string', action)
            typedArg<string>(args, 'environment', 'string', action)
            return { ok: true, action, data: await deps.hub.googleConnect({ services, account, ...remoteOf(args) }) } }
        case 'google-disconnect':
          if (args.confirm !== true) return fail('invalid-argument', 'google disconnect removes a Google sign-in from this computer (destructive auth write) — pass confirm:true to proceed')
          if (args.confirmDestructive !== true) return fail('invalid-argument', 'google-disconnect is destructive: pass confirmDestructive:true as well (second confirmation)')
          { const account = typedArg<string>(args, 'account', 'string', action), revoke = typedArg<boolean>(args, 'revoke', 'boolean', action)
            typedArg<string>(args, 'pairingCode', 'string', action)
            typedArg<string>(args, 'environment', 'string', action)
            return { ok: true, action, data: await deps.hub.googleDisconnect({ account, revoke, ...remoteOf(args) }) } }
        case 'google-client-export':
          if (args.confirm !== true) return fail('invalid-argument', 'google client export writes the Google OAuth client config to a file (credential-adjacent write) — pass confirm:true to proceed')
          const out = requiredString(args, 'out')
          typedArg<string>(args, 'pairingCode', 'string', action)
          typedArg<string>(args, 'environment', 'string', action)
          return { ok: true, action, data: await deps.hub.googleClientExport({ out, ...remoteOf(args) }) }
        case 'google-client-import':
          if (args.confirm !== true) return fail('invalid-argument', 'google client import loads a Google OAuth client config file (credential write) — pass confirm:true to proceed')
          const file = requiredString(args, 'file')
          typedArg<string>(args, 'pairingCode', 'string', action)
          typedArg<string>(args, 'environment', 'string', action)
          return { ok: true, action, data: await deps.hub.googleClientImport({ file, ...remoteOf(args) }) }
        case 'calendar-list':
          return { ok: true, action, data: await deps.hub.calendarList({
            from: typeof args.from === 'string' ? args.from : undefined,
            to: typeof args.to === 'string' ? args.to : undefined,
            calendarId: typeof args.calendarId === 'string' ? args.calendarId : undefined,
            pageToken: typeof args.pageToken === 'string' ? args.pageToken : undefined,
            calendars: args.calendars === true,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'calendar-get':
          return { ok: true, action, data: await deps.hub.calendarGet({
            target: requiredString(args, 'target'),
            calendarId: typeof args.calendarId === 'string' ? args.calendarId : undefined,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'calendar-create':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google calendar-create is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.calendarCreate({
            title: requiredString(args, 'title'),
            start: requiredString(args, 'start'),
            calendarId: typeof args.calendarId === 'string' ? args.calendarId : undefined,
            end: typeof args.end === 'string' ? args.end : undefined,
            duration: typeof args.duration === 'string' ? args.duration : undefined,
            allDay: args.allDay === true,
            tz: typeof args.tz === 'string' ? args.tz : undefined,
            with: typeof args.with === 'string' ? args.with : undefined,
            where: typeof args.where === 'string' ? args.where : undefined,
            body: typeof args.body === 'string' ? args.body : undefined,
            repeat: typeof args.repeat === 'string' ? args.repeat : undefined,
            meet: args.meet === true,
            noNotify: args.noNotify === true,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'calendar-update':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google calendar-update is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.calendarUpdate({
            target: requiredString(args, 'target'),
            calendarId: typeof args.calendarId === 'string' ? args.calendarId : undefined,
            title: typeof args.title === 'string' ? args.title : undefined,
            start: typeof args.start === 'string' ? args.start : undefined,
            end: typeof args.end === 'string' ? args.end : undefined,
            duration: typeof args.duration === 'string' ? args.duration : undefined,
            allDay: args.allDay === true,
            tz: typeof args.tz === 'string' ? args.tz : undefined,
            where: typeof args.where === 'string' ? args.where : undefined,
            body: typeof args.body === 'string' ? args.body : undefined,
            with: typeof args.with === 'string' ? args.with : undefined,
            without: typeof args.without === 'string' ? args.without : undefined,
            meet: args.meet === true,
            series: args.series === true,
            noNotify: args.noNotify === true,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'calendar-delete':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google calendar-delete is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.calendarDelete({
            target: requiredString(args, 'target'),
            series: args.series === true,
            noNotify: args.noNotify === true,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'calendar-respond':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google calendar-respond is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.calendarRespond({
            target: requiredString(args, 'target'),
            response: requiredString(args, 'response'),
            series: args.series === true,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'calendar-suggest-time':
          return { ok: true, action, data: await deps.hub.calendarSuggestTime({
            with: requiredString(args, 'with'),
            duration: requiredString(args, 'duration'),
            hours: typeof args.hours === 'string' ? args.hours : undefined,
            from: typeof args.from === 'string' ? args.from : undefined,
            to: typeof args.to === 'string' ? args.to : undefined,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'contacts-find':
          return { ok: true, action, data: await deps.hub.contactsFind({
            name: requiredString(args, 'name'),
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'drive-search':
          return { ok: true, action, data: await deps.hub.driveSearch({
            query: typeof args.query === 'string' ? args.query : undefined,
            in: typeof args.in === 'string' ? args.in : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            pageToken: typeof args.pageToken === 'string' ? args.pageToken : undefined,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'drive-list':
          return { ok: true, action, data: await deps.hub.driveList({
            folder: requiredString(args, 'folder'),
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            pageToken: typeof args.pageToken === 'string' ? args.pageToken : undefined,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'drive-read':
          return { ok: true, action, data: await deps.hub.driveRead({
            file: requiredString(args, 'file'),
            offset: typeof args.offset === 'number' ? args.offset : undefined,
            download: args.download === true,
            out: typeof args.out === 'string' ? args.out : undefined,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'drive-mkdir':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google drive-mkdir is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.driveMkdir({
            name: requiredString(args, 'name'),
            in: typeof args.in === 'string' ? args.in : undefined,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'drive-move':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google drive-move is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.driveMove({
            file: requiredString(args, 'file'),
            folder: requiredString(args, 'folder'),
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'drive-share':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google drive-share is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.driveShare({
            file: requiredString(args, 'file'),
            with: requiredString(args, 'with'),
            role: typeof args.role === 'string' ? args.role : undefined,
            noNotify: args.noNotify === true,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'docs-read':
          return { ok: true, action, data: await deps.hub.docsRead({
            doc: requiredString(args, 'doc'),
            offset: typeof args.offset === 'number' ? args.offset : undefined,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'docs-replace':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google docs-replace is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.docsReplace({
            doc: requiredString(args, 'doc'),
            pairs: typeof args.pairs === 'string' ? args.pairs : undefined,
            oldText: typeof args.oldText === 'string' ? args.oldText : undefined,
            newText: typeof args.newText === 'string' ? args.newText : undefined,
            suggest: args.suggest === true,
            all: args.all === true,
            matchCase: args.matchCase === true,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'docs-comment':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google docs-comment is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.docsComment({
            doc: requiredString(args, 'doc'),
            body: requiredString(args, 'body'),
            // W2187 建议3：on 在本动作只收字符串（--on "<exact quote>" 锚点）——布尔分支显式拒绝。
            on: typedArg<string>(args, 'on', 'string', action),
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'sheets-read':
          return { ok: true, action, data: await deps.hub.sheetsRead({
            sheet: requiredString(args, 'sheet'),
            // W2187 建议3：tab 在 sheets 只收字符串（--tab <name> 标签名）——布尔分支（terminal-close）显式拒绝。
            tab: typedArg<string>(args, 'tab', 'string', action),
            range: typeof args.range === 'string' ? args.range : undefined,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'sheets-write':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google sheets-write is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.sheetsWrite({
            sheet: requiredString(args, 'sheet'),
            // W2187 建议3：tab 在 sheets 只收字符串（--tab <name> 标签名）——布尔分支（terminal-close）显式拒绝。
            tab: typedArg<string>(args, 'tab', 'string', action),
            range: requiredString(args, 'range'),
            values: requiredString(args, 'values'),
            formulas: args.formulas === true,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
        case 'sheets-upsert':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'google sheets-upsert is an external side effect (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.sheetsUpsert({
            sheet: requiredString(args, 'sheet'),
            key: requiredString(args, 'key'),
            // W2187 建议3：tab 在 sheets 只收字符串（--tab <name> 标签名）——布尔分支（terminal-close）显式拒绝。
            tab: typedArg<string>(args, 'tab', 'string', action),
            values: requiredString(args, 'values'),
            formulas: args.formulas === true,
            account: typeof args.account === 'string' ? args.account : undefined,
          }) }
    default:
      return undefined
  }
}
