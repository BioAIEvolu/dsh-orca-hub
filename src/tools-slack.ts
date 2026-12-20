import { type HubToolDeps, fail, requiredString } from './tools-shared.ts'

/**
 * W2139 B3: Slack branch table (12 actions). Reads plain; writes confirm-gated
 * (strict === true) and ledgered. scheduled 双形态：cancel 是写，其余读。
 */
export async function slackSwitch(action: string, args: Record<string, unknown>, deps: HubToolDeps): Promise<Record<string, unknown> | undefined> {
  switch (action) {
        case 'slack-attach':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'slack attach posts to a shared workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.slackAttach({
            place: requiredString(args, 'place'),
            attachFile: requiredString(args, 'attachFile'),
            text: typeof args.text === 'string' ? args.text : undefined,
          }) }
        case 'slack-canvas':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'slack canvas posts to a shared workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.slackCanvas({
            place: requiredString(args, 'place'),
            canvasTitle: requiredString(args, 'canvasTitle'),
            markdown: typeof args.markdown === 'string' ? args.markdown : undefined,
          }) }
        case 'slack-check':
          // W2141 建议4：join 会把 bot 加进频道（对外副作用）——需要 confirm 且 ledger；
          // 纯查询（无 join）保持读。二选一取「加闸保留」：join 是 slack-check 的核心用法。
          if (args.join === true && args.confirm !== true) {
            return fail('invalid-argument', 'slack-check --join adds the bot to the channel (write) — pass confirm:true to proceed, or omit join for a read-only check')
          }
          if (args.join === true) {
            return { ok: true, action, data: await deps.hub.slackCheckJoin({ place: requiredString(args, 'place') }) }
          }
          return { ok: true, action, data: await deps.hub.slackCheck({ place: requiredString(args, 'place') }) }
        case 'slack-delete':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'slack delete posts to a shared workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.slackDelete({ message: requiredString(args, 'message') }) }
        case 'slack-edit':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'slack edit posts to a shared workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.slackEdit({
            message: requiredString(args, 'message'),
            text: requiredString(args, 'text'),
          }) }
        case 'slack-find':
          return { ok: true, action, data: await deps.hub.slackFind({
            name: typeof args.name === 'string' ? args.name : undefined,
            search: typeof args.search === 'string' ? args.search : undefined,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
          }) }
        case 'slack-list':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'slack list posts to a shared workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.slackList({
            place: requiredString(args, 'place'),
            canvasTitle: requiredString(args, 'canvasTitle'),
            items: (typeof args.items === 'string' ? [args.items] : (Array.isArray(args.items) ? args.items.map(String) : undefined)) ?? [],
          }) }
        case 'slack-pin':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'slack pin posts to a shared workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.slackPin({
            message: requiredString(args, 'message'),
            remove: args.remove === true,
          }) }
        case 'slack-post':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'slack post posts to a shared workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.slackPost({
            place: requiredString(args, 'place'),
            text: requiredString(args, 'text'),
            at: typeof args.at === 'string' ? args.at : undefined,
          }) }
        case 'slack-react':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'slack react posts to a shared workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.slackReact({
            message: requiredString(args, 'message'),
            emoji: requiredString(args, 'emoji'),
            remove: args.remove === true,
          }) }
        case 'slack-read':
          return { ok: true, action, data: await deps.hub.slackRead({
            place: requiredString(args, 'place'),
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            before: typeof args.before === 'string' ? args.before : undefined,
            download: args.download === true,
            downloadId: typeof args.downloadId === 'string' ? args.downloadId : undefined,
            out: typeof args.out === 'string' ? args.out : undefined,
          }) }
        case 'slack-scheduled':
          if (typeof args.cancel === 'string' && args.cancel.trim() !== '' && args.confirm !== true) {
            return fail('invalid-argument', 'slack-scheduled --cancel withdraws a scheduled message (write) — pass confirm:true to proceed')
          }
          if (typeof args.cancel === 'string' && args.cancel.trim() !== '') {
            return { ok: true, action, data: await deps.hub.slackScheduledCancel({ place: requiredString(args, 'place'), cancel: args.cancel }) }
          }
          return { ok: true, action, data: await deps.hub.slackScheduledRead({ place: requiredString(args, 'place') }) }
    default:
      return undefined
  }
}
