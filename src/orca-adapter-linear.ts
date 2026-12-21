import { OrcaAdapter } from './orca-adapter-p1.ts'
import { OrcaHubError } from './errors.ts'
import type { OrcaCall, OrcaVerb } from './orca-adapter-core.ts'

/**
 * W2129 B3: Linear typed surface (34 CLI commands, including connect). Every flag verified against
 * the archived 1.4.312 help in workspace/w2123-orca-full-cli/help/linear_*.txt.
 * Third command segments (clear/set/add/remove/list/issues/...) ride the flags.
 * Long bodies ride stdin (--body-file -), same as mail verbs.
 */
export class OrcaAdapterLinear extends OrcaAdapter {
  async linearConnect(input: { key: string; pairingCode?: string; environment?: string }): Promise<OrcaCall> {
    if (typeof input.key !== 'string' || input.key.trim() === '') {
      throw new OrcaHubError('invalid-argument', 'linear-connect requires a non-empty key')
    }
    for (const [name, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
        throw new OrcaHubError('invalid-argument', `linear-connect ${name} must be a non-empty string`)
      }
    }
    try {
      const call = await this.call('linear-connect', [...this.remoteTargetFlags(input)], { stdin: input.key })
      return { verb: call.verb, args: call.args, result: { connected: true } }
    } catch {
      throw new OrcaHubError('runtime-error', 'linear-connect failed')
    }
  }

  private targetFlags(input: { issueId?: string; current?: boolean }): string[] {
    const flags: string[] = []
    if (input.issueId) flags.push(input.issueId)
    if (input.current === true) flags.push('--current')
    return flags
  }

  // ---- reads ----

  async linearIssue(input: { issueId?: string; current?: boolean; comments?: boolean; children?: boolean; depth?: number; attachments?: boolean; relations?: boolean; activity?: boolean; full?: boolean; workspace?: string }): Promise<OrcaCall> {
    if (!input.issueId && input.current !== true) throw new OrcaHubError('invalid-argument', 'linear-issue needs an issue id (or current:true for the worktree-linked issue)')
    const flags = this.targetFlags(input)
    if (input.comments === true) flags.push('--comments')
    if (input.children === true) flags.push('--children')
    if (input.depth !== undefined) flags.push('--depth', String(input.depth))
    if (input.attachments === true) flags.push('--attachments')
    if (input.relations === true) flags.push('--relations')
    if (input.activity === true) flags.push('--activity')
    if (input.full === true) flags.push('--full')
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.call('linear-issue', flags)
  }

  async linearList(input: { filter?: string; team?: string; limit?: number; workspace?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.filter) flags.push('--filter', input.filter)
    if (input.team) flags.push('--team', input.team)
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.call('linear-list', flags)
  }

  async linearListIssues(input: Record<string, unknown> & { limit?: number; workspace?: string; depth_like?: undefined }): Promise<OrcaCall> {
    const flags: string[] = []
    const strFlags: Array<[string, unknown]> = [
      ['--team', input.team], ['--cycle', input.cycle], ['--label', input.label], ['--query', input.query],
      ['--state', input.state], ['--cursor', input.cursor], ['--order-by', input.orderBy], ['--project', input.project],
      ['--release', input.release], ['--assignee', input.assignee], ['--delegate', input.delegate],
      ['--parent-id', input.parentId], ['--priority', input.priority], ['--created-at', input.createdAt],
      ['--updated-at', input.updatedAt], ['--workspace', input.workspace],
    ]
    for (const [flag, value] of strFlags) if (typeof value === 'string' && value !== '') flags.push(flag, value)
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    if (input.includeArchived === true) flags.push('--include-archived')
    return this.call('linear-list-issues', flags)
  }

  async linearProjectList(input: { query?: string; limit?: number; workspace?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.query) flags.push('--query', input.query)
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.call('linear-project-list', ['list', ...flags])
  }

  async linearSearch(input: { query: string; limit?: number; workspace?: string }): Promise<OrcaCall> {
    if (!input.query) throw new OrcaHubError('invalid-argument', 'linear-search requires a query')
    const flags: string[] = [input.query]
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.call('linear-search', flags)
  }

  async linearTeamList(input: { workspace?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.call('linear-team-list', ['list', ...flags])
  }

  async linearTeamSub(sub: 'labels' | 'members' | 'states', input: { team?: string; workspace?: string }): Promise<OrcaCall> {
    if (!input.team) throw new OrcaHubError(`invalid-argument`, `linear-team-${sub} requires --team`)
    const flags: string[] = ['--team', input.team]
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.call((`linear-team-${sub}`) as OrcaVerb, [sub, ...flags])
  }

  async linearViewList(input: { model?: string; limit?: number; workspace?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.model) flags.push('--model', input.model)
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.call('linear-view-list', ['list', ...flags])
  }

  async linearViewTarget(sub: 'issues' | 'projects' | 'show', input: { target: string; limit?: number; model?: string; workspace?: string }): Promise<OrcaCall> {
    if (!input.target) throw new OrcaHubError(`invalid-argument`, `linear-view-${sub} requires an id or url`)
    const flags: string[] = [input.target]
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    if (input.model) flags.push('--model', input.model)
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.call((`linear-view-${sub}`) as OrcaVerb, [sub, ...flags])
  }

  // ---- writes (confirm-gated at the tools layer; ledgered by the hub) ----

  private async linearWrite(verb: OrcaVerb, sub: string | undefined, flags: string[], body?: string, bodyFlag: '--body' | '--description' = '--body'): Promise<OrcaCall> {
    if (sub !== undefined) flags.unshift(sub)
    // W2131 A2: save-issue carries its long text as --description — the stdin
    // switch must target the flag actually present, not only --body.
    // W2133 阻断修复：替换 --body-file - 的唯一条件是「确实要发 stdin」——
    // 短正文留在 argv 上，否则 stdin 关闭后 CLI 从 --body-file - 读到空、正文静默丢。
    const stdin = body !== undefined && body.length > 8_000 ? body : undefined
    if (stdin !== undefined) {
      const idx = flags.indexOf(bodyFlag)
      if (idx >= 0) flags.splice(idx, 2, '--body-file', '-')
    }
    return this.call(verb, flags, stdin !== undefined ? { stdin } : {})
  }

  async linearCreate(input: { title: string; body?: string; team?: string; project?: string; state?: string; assignee?: string; priority?: string; estimate?: string; dueDate?: string; labels?: string[]; parent?: string; parentCurrent?: boolean; writeId?: string; workspace?: string }): Promise<OrcaCall> {
    if (!input.title) throw new OrcaHubError('invalid-argument', 'linear-create requires --title')
    const flags: string[] = ['--title', input.title]
    if (input.body !== undefined) flags.push('--body', input.body)
    if (input.team) flags.push('--team', input.team)
    if (input.project) flags.push('--project', input.project)
    if (input.state) flags.push('--state', input.state)
    if (input.assignee) flags.push('--assignee', input.assignee)
    if (input.priority) flags.push('--priority', input.priority)
    if (input.estimate) flags.push('--estimate', input.estimate)
    if (input.dueDate) flags.push('--due-date', input.dueDate)
    for (const label of input.labels ?? []) flags.push('--label', label)
    if (input.parent) flags.push('--parent', input.parent)
    if (input.parentCurrent === true) flags.push('--parent-current')
    if (input.writeId) flags.push('--write-id', input.writeId)
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite('linear-create', undefined, flags, input.body)
  }

  async linearSaveIssue(input: { issueId?: string; current?: boolean; team?: string; title?: string; description?: string; state?: string; assignee?: string; priority?: string; estimate?: string; dueDate?: string; labels?: string[]; project?: string; parentId?: string; writeId?: string; workspace?: string }): Promise<OrcaCall> {
    const flags = this.targetFlags(input)
    if (input.team) flags.push('--team', input.team)
    if (input.title) flags.push('--title', input.title)
    if (input.description !== undefined) flags.push('--description', input.description)
    if (input.state) flags.push('--state', input.state)
    if (input.assignee) flags.push('--assignee', input.assignee)
    if (input.priority) flags.push('--priority', input.priority)
    if (input.estimate) flags.push('--estimate', input.estimate)
    if (input.dueDate) flags.push('--due-date', input.dueDate)
    for (const label of input.labels ?? []) flags.push('--label', label)
    if (input.project) flags.push('--project', input.project)
    if (input.parentId) flags.push('--parent-id', input.parentId)
    if (input.writeId) flags.push('--write-id', input.writeId)
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite('linear-save-issue', undefined, flags, input.description, '--description')
  }

  async linearStatusSet(input: { to: string } & { issueId?: string; current?: boolean; workspace?: string }): Promise<OrcaCall> {
    if (!input.to) throw new OrcaHubError('invalid-argument', 'linear-status-set requires --to')
    const flags = this.targetFlags(input)
    flags.push('--to', input.to)
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite('linear-status-set', 'set', flags)
  }

  async linearPrioritySet(input: { to: string } & { issueId?: string; current?: boolean; workspace?: string }): Promise<OrcaCall> {
    if (!input.to) throw new OrcaHubError('invalid-argument', 'linear-priority-set requires --to')
    const flags = this.targetFlags(input)
    flags.push('--to', input.to)
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite('linear-priority-set', 'set', flags)
  }

  async linearPriorityClear(input: { issueId?: string; current?: boolean; workspace?: string }): Promise<OrcaCall> {
    const flags = this.targetFlags(input)
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite('linear-priority-clear', 'clear', flags)
  }

  async linearAssigneeSet(input: { me?: boolean; toId?: string } & { issueId?: string; current?: boolean; workspace?: string }): Promise<OrcaCall> {
    if (input.me !== true && !input.toId) throw new OrcaHubError('invalid-argument', 'linear-assignee-set needs --me or --to-id')
    const flags = this.targetFlags(input)
    if (input.me === true) flags.push('--me')
    if (input.toId) flags.push('--to-id', input.toId)
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite('linear-assignee-set', 'set', flags)
  }

  async linearAssigneeClear(input: { issueId?: string; current?: boolean; workspace?: string }): Promise<OrcaCall> {
    const flags = this.targetFlags(input)
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite('linear-assignee-clear', 'clear', flags)
  }

  async linearLabelOp(op: 'set' | 'add' | 'remove', input: { labels?: string[] } & { issueId?: string; current?: boolean; workspace?: string }): Promise<OrcaCall> {
    if (!input.labels || input.labels.length === 0) throw new OrcaHubError(`invalid-argument`, `linear-label-${op} requires --label (repeatable)`)
    const flags = this.targetFlags(input)
    for (const label of input.labels) flags.push('--label', label)
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite((`linear-label-${op}`) as OrcaVerb, op, flags)
  }

  async linearDueDateSet(input: { to: string } & { issueId?: string; current?: boolean; workspace?: string }): Promise<OrcaCall> {
    if (!input.to) throw new OrcaHubError('invalid-argument', 'linear-due-date-set requires --to')
    const flags = this.targetFlags(input)
    flags.push('--to', input.to)
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite('linear-due-date-set', 'set', flags)
  }

  async linearDueDateClear(input: { issueId?: string; current?: boolean; workspace?: string }): Promise<OrcaCall> {
    const flags = this.targetFlags(input)
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite('linear-due-date-clear', 'clear', flags)
  }

  async linearEstimateSet(input: { to: string } & { issueId?: string; current?: boolean; workspace?: string }): Promise<OrcaCall> {
    if (!input.to) throw new OrcaHubError('invalid-argument', 'linear-estimate-set requires --to')
    const flags = this.targetFlags(input)
    flags.push('--to', input.to)
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite('linear-estimate-set', 'set', flags)
  }

  async linearEstimateClear(input: { issueId?: string; current?: boolean; workspace?: string }): Promise<OrcaCall> {
    const flags = this.targetFlags(input)
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite('linear-estimate-clear', 'clear', flags)
  }

  async linearAttach(input: { url: string; title?: string; writeId?: string } & { issueId?: string; current?: boolean; workspace?: string }): Promise<OrcaCall> {
    if (!input.url) throw new OrcaHubError('invalid-argument', 'linear-attach requires --url')
    const flags = this.targetFlags(input)
    flags.push('--url', input.url)
    if (input.title) flags.push('--title', input.title)
    if (input.writeId) flags.push('--write-id', input.writeId)
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite('linear-attach', undefined, flags)
  }

  async linearCommentAdd(input: { body: string; replyTo?: string; writeId?: string } & { issueId?: string; current?: boolean; workspace?: string }): Promise<OrcaCall> {
    if (!input.body) throw new OrcaHubError('invalid-argument', 'linear-comment-add requires --body')
    const flags = this.targetFlags(input)
    flags.push('--body', input.body)
    if (input.replyTo) flags.push('--reply-to', input.replyTo)
    if (input.writeId) flags.push('--write-id', input.writeId)
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite('linear-comment-add', 'add', flags, input.body)
  }

  async linearCommentEdit(input: { commentId: string; body: string; workspace?: string }): Promise<OrcaCall> {
    if (!input.commentId) throw new OrcaHubError('invalid-argument', 'linear-comment-edit requires a comment id')
    if (!input.body) throw new OrcaHubError('invalid-argument', 'linear-comment-edit requires --body')
    const flags: string[] = [input.commentId, '--body', input.body]
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite('linear-comment-edit', 'edit', flags, input.body)
  }

  async linearCommentDelete(input: { commentId: string; workspace?: string }): Promise<OrcaCall> {
    if (!input.commentId) throw new OrcaHubError('invalid-argument', 'linear-comment-delete requires a comment id')
    const flags: string[] = [input.commentId]
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite('linear-comment-delete', undefined, flags)
  }

  async linearRelationOp(op: 'add' | 'remove', input: { related: string; type: string } & { issueId?: string; current?: boolean; workspace?: string }): Promise<OrcaCall> {
    if (!input.related) throw new OrcaHubError(`invalid-argument`, `linear-relation-${op} requires --related`)
    if (!input.type) throw new OrcaHubError(`invalid-argument`, `linear-relation-${op} requires --type`)
    const flags = this.targetFlags(input)
    flags.push('--related', input.related, '--type', input.type)
    if (input.workspace) flags.push('--workspace', input.workspace)
    return this.linearWrite((`linear-relation-${op}`) as OrcaVerb, op, flags)
  }
}
