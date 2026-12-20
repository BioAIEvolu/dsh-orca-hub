import { OrcaAdapterGoogle } from './orca-adapter-google.ts'
import { OrcaHubError } from './errors.ts'
import type { OrcaCall } from './orca-adapter-core.ts'

/**
 * W2139 B3: Slack typed surface (12 commands; every flag verified against the
 * archived 1.4.312 help). Long text rides stdin (--text-file -) only when
 * actually sent — short text stays on argv (W2133 rule).
 */
export class OrcaAdapterSlack extends OrcaAdapterGoogle {
  private textFlags(text: string): { flags: string[]; stdin?: string } {
    const stdin = text.length > 8_000 ? text : undefined
    return { flags: stdin !== undefined ? ['--text-file', '-'] : [text], stdin }
  }

  // W2141 建议1：短评论用 --text <text> flag（textFlags 的位置参数形态只适用于
  // post/edit 的正文位置参数；attach 的评论是 --text flag）。
  async slackAttach(input: { place: string; attachFile: string; text?: string }): Promise<OrcaCall> {
    if (!input.place) throw new OrcaHubError('invalid-argument', 'slack-attach requires a place or @person')
    if (!input.attachFile) throw new OrcaHubError('invalid-argument', 'slack-attach requires --file')
    const flags: string[] = [input.place, '--file', input.attachFile]
    let stdin: string | undefined
    if (input.text !== undefined) {
      if (input.text.length > 8_000) { stdin = input.text; flags.push('--text-file', '-') }
      else flags.push('--text', input.text)
    }
    return this.call('slack-attach', flags, stdin !== undefined ? { stdin } : {})
  }

  async slackCanvas(input: { place: string; canvasTitle: string; markdown?: string }): Promise<OrcaCall> {
    if (!input.place) throw new OrcaHubError('invalid-argument', 'slack-canvas requires a place')
    if (!input.canvasTitle) throw new OrcaHubError('invalid-argument', 'slack-canvas requires --title')
    if (!input.markdown) throw new OrcaHubError('invalid-argument', 'slack-canvas requires markdown content')
    const { flags, stdin } = this.textFlags(input.markdown)
    return this.call('slack-canvas', [input.place, '--title', input.canvasTitle, ...flags], stdin !== undefined ? { stdin } : {})
  }

  async slackCheck(input: { place: string; join?: boolean }): Promise<OrcaCall> {
    if (!input.place) throw new OrcaHubError('invalid-argument', 'slack-check requires a place')
    const flags: string[] = [input.place]
    if (input.join === true) flags.push('--join')
    return this.call('slack-check', flags)
  }

  async slackDelete(input: { message: string }): Promise<OrcaCall> {
    if (!input.message) throw new OrcaHubError('invalid-argument', 'slack-delete requires a message ref')
    return this.call('slack-delete', [input.message])
  }

  async slackEdit(input: { message: string; text: string }): Promise<OrcaCall> {
    if (!input.message) throw new OrcaHubError('invalid-argument', 'slack-edit requires a message ref')
    if (!input.text) throw new OrcaHubError('invalid-argument', 'slack-edit requires text')
    const { flags, stdin } = this.textFlags(input.text)
    return this.call('slack-edit', [input.message, ...flags], stdin !== undefined ? { stdin } : {})
  }

  async slackFind(input: { name?: string; search?: string; workspace?: string; limit?: number }): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.search) flags.push('--search', input.search)
    else if (input.name) flags.push(input.name)
    else throw new OrcaHubError('invalid-argument', 'slack-find requires a name/link/@person or --search')
    if (input.workspace) flags.push('--workspace', input.workspace)
    // W2141 建议6：--limit 只属于 --search 形态（help 里 name 形态无 --limit）。
    if (input.search && input.limit !== undefined) flags.push('--limit', String(input.limit))
    return this.call('slack-find', flags)
  }

  async slackList(input: { place: string; canvasTitle: string; items: string[] }): Promise<OrcaCall> {
    if (!input.place) throw new OrcaHubError('invalid-argument', 'slack-list requires a place')
    if (!input.canvasTitle) throw new OrcaHubError('invalid-argument', 'slack-list requires --title')
    if (!input.items || input.items.length === 0) throw new OrcaHubError('invalid-argument', 'slack-list requires --item (repeatable)')
    const flags: string[] = [input.place, '--title', input.canvasTitle]
    for (const item of input.items) flags.push('--item', item)
    return this.call('slack-list', flags)
  }

  async slackPin(input: { message: string; remove?: boolean }): Promise<OrcaCall> {
    if (!input.message) throw new OrcaHubError('invalid-argument', 'slack-pin requires a message ref')
    const flags: string[] = [input.message]
    if (input.remove === true) flags.push('--remove')
    return this.call('slack-pin', flags)
  }

  async slackPost(input: { place: string; text: string; at?: string }): Promise<OrcaCall> {
    if (!input.place) throw new OrcaHubError('invalid-argument', 'slack-post requires a place or @person')
    if (!input.text) throw new OrcaHubError('invalid-argument', 'slack-post requires text')
    const { flags, stdin } = this.textFlags(input.text)
    if (input.at) flags.push('--at', input.at)
    return this.call('slack-post', [input.place, ...flags], stdin !== undefined ? { stdin } : {})
  }

  async slackReact(input: { message: string; emoji: string; remove?: boolean }): Promise<OrcaCall> {
    if (!input.message) throw new OrcaHubError('invalid-argument', 'slack-react requires a message ref')
    if (!input.emoji) throw new OrcaHubError('invalid-argument', 'slack-react requires an emoji')
    const flags: string[] = [input.message, input.emoji]
    if (input.remove === true) flags.push('--remove')
    return this.call('slack-react', flags)
  }

  // W2141 建议2：下载形态与 gmail/drive 同款修正——--download <文件id>，--out 可省略。
  async slackRead(input: { place: string; limit?: number; before?: string; download?: boolean; downloadId?: string; out?: string }): Promise<OrcaCall> {
    if (!input.place) throw new OrcaHubError('invalid-argument', 'slack-read requires a place')
    const flags: string[] = [input.place]
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    if (input.before) flags.push('--before', input.before)
    // W2145 A5：downloadId 单独传不静默当普通读——fail fast（与 file-open column 需 line 同口径）。
    // 选「拒绝」而非「当成下载」：调用方漏了 download:true 时静默降级会让「文件没下」
    // 被误读成「读完了」，显式报错把意图错误当场暴露出来。
    if (input.downloadId !== undefined && input.download !== true) {
      throw new OrcaHubError('invalid-argument', 'slack-read downloadId only applies to the download form — pass download:true (or omit downloadId for a plain read)')
    }
    if (input.download === true) {
      if (!input.downloadId) throw new OrcaHubError('invalid-argument', 'slack-read --download requires a file id (gmail/drive style)')
      flags.push('--download', input.downloadId)
      if (input.out) flags.push('--out', input.out)
    }
    return this.call('slack-read', flags)
  }

  async slackScheduled(input: { place: string; cancel?: string }): Promise<OrcaCall> {
    if (!input.place) throw new OrcaHubError('invalid-argument', 'slack-scheduled requires a place')
    const flags: string[] = [input.place]
    if (input.cancel) flags.push('--cancel', input.cancel)
    return this.call('slack-scheduled', flags)
  }
}
