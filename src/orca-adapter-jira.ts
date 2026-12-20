import { OrcaAdapterLinear } from './orca-adapter-linear.ts'
import { OrcaHubError } from './errors.ts'
import type { OrcaCall, OrcaVerb } from './orca-adapter-core.ts'

/**
 * W2131 C: Jira typed surface (21 CLI commands; every flag verified against the
 * archived 1.4.312 help). jira connection is a read-only connection-status probe.
 * Third command segments (clear/set/add/rm/list/fields/types) ride the flags.
 * Long bodies ride stdin (--body-file -), same as mail/linear verbs.
 */
export class OrcaAdapterJira extends OrcaAdapterLinear {
  private siteFlags(site?: string): string[] {
    return site ? ['--site', site] : []
  }

  // ---- reads ----

  async jiraIssue(key: string, site?: string): Promise<OrcaCall> {
    if (!key) throw new OrcaHubError('invalid-argument', 'jira-issue requires an issue key')
    return this.call('jira-issue', [key, ...this.siteFlags(site)])
  }

  async jiraCommentList(key: string, site?: string): Promise<OrcaCall> {
    if (!key) throw new OrcaHubError('invalid-argument', 'jira-comment-list requires an issue key')
    return this.call('jira-comment-list', ['list', key, ...this.siteFlags(site)])
  }

  async jiraAssigneeList(key: string, query?: string, site?: string): Promise<OrcaCall> {
    if (!key) throw new OrcaHubError('invalid-argument', 'jira-assignee-list requires an issue key')
    const flags: string[] = ['list', key]
    if (query) flags.push('--query', query)
    return this.call('jira-assignee-list', [...flags, ...this.siteFlags(site)])
  }

  async jiraList(input: { filter?: string; limit?: number; site?: string } = {}): Promise<OrcaCall> {
    const flags: string[] = []
    if (input.filter) flags.push('--filter', input.filter)
    if (input.limit !== undefined) flags.push('--limit', String(input.limit))
    return this.call('jira-list', [...flags, ...this.siteFlags(input.site)])
  }

  async jiraPriorityList(site?: string): Promise<OrcaCall> {
    return this.call('jira-priority-list', ['list', ...this.siteFlags(site)])
  }

  async jiraProjectFields(project: string, type: string, site?: string): Promise<OrcaCall> {
    if (!project) throw new OrcaHubError('invalid-argument', 'jira-project-fields requires --project')
    if (!type) throw new OrcaHubError('invalid-argument', 'jira-project-fields requires --type')
    return this.call('jira-project-fields', ['fields', '--project', project, '--type', type, ...this.siteFlags(site)])
  }

  async jiraProjectList(site?: string): Promise<OrcaCall> {
    return this.call('jira-project-list', ['list', ...this.siteFlags(site)])
  }

  async jiraProjectTypes(project: string, site?: string): Promise<OrcaCall> {
    if (!project) throw new OrcaHubError('invalid-argument', 'jira-project-types requires --project')
    return this.call('jira-project-types', ['types', '--project', project, ...this.siteFlags(site)])
  }

  async jiraSearch(jql: string, limit?: number, site?: string): Promise<OrcaCall> {
    if (!jql) throw new OrcaHubError('invalid-argument', 'jira-search requires a JQL query')
    const flags: string[] = [jql]
    if (limit !== undefined) flags.push('--limit', String(limit))
    return this.call('jira-search', [...flags, ...this.siteFlags(site)])
  }

  async jiraStatusList(key: string, site?: string): Promise<OrcaCall> {
    if (!key) throw new OrcaHubError('invalid-argument', 'jira-status-list requires an issue key')
    return this.call('jira-status-list', ['list', key, ...this.siteFlags(site)])
  }

  async jiraConnection(): Promise<OrcaCall> {
    return this.call('jira-connection' as OrcaVerb)
  }

  // ---- writes (confirm-gated at the tools layer; ledgered by the hub) ----

  private async jiraWrite(verb: OrcaVerb, sub: string | undefined, flags: string[], body?: string): Promise<OrcaCall> {
    if (sub !== undefined) flags.unshift(sub)
    // W2133 阻断修复：同 linearWrite——短正文留在 argv，不换 --body-file -。
    const stdin = body !== undefined && body.length > 8_000 ? body : undefined
    if (stdin !== undefined) {
      const idx = flags.indexOf('--body')
      if (idx >= 0) flags.splice(idx, 2, '--body-file', '-')
    }
    return this.call(verb, flags, stdin !== undefined ? { stdin } : {})
  }

  async jiraAssigneeClear(key: string, site?: string): Promise<OrcaCall> {
    if (!key) throw new OrcaHubError('invalid-argument', 'jira-assignee-clear requires an issue key')
    return this.jiraWrite('jira-assignee-clear', 'clear', [key, ...this.siteFlags(site)])
  }

  async jiraAssigneeSet(key: string, toId: string, site?: string): Promise<OrcaCall> {
    if (!key) throw new OrcaHubError('invalid-argument', 'jira-assignee-set requires an issue key')
    if (!toId) throw new OrcaHubError('invalid-argument', 'jira-assignee-set requires --to-id')
    return this.jiraWrite('jira-assignee-set', 'set', [key, '--to-id', toId, ...this.siteFlags(site)])
  }

  async jiraCommentAdd(key: string, body: string, site?: string): Promise<OrcaCall> {
    if (!key) throw new OrcaHubError('invalid-argument', 'jira-comment-add requires an issue key')
    if (!body) throw new OrcaHubError('invalid-argument', 'jira-comment-add requires --body')
    return this.jiraWrite('jira-comment-add', 'add', [key, '--body', body, ...this.siteFlags(site)], body)
  }

  async jiraCreate(input: { project: string; type: string; title: string; body?: string; fieldsJson?: string; userFields?: string[]; site?: string }): Promise<OrcaCall> {
    if (!input.project) throw new OrcaHubError('invalid-argument', 'jira-create requires --project')
    if (!input.type) throw new OrcaHubError('invalid-argument', 'jira-create requires --type')
    if (!input.title) throw new OrcaHubError('invalid-argument', 'jira-create requires --title')
    const flags: string[] = ['--project', input.project, '--type', input.type, '--title', input.title]
    if (input.body !== undefined) flags.push('--body', input.body)
    if (input.fieldsJson) flags.push('--fields-json', input.fieldsJson)
    for (const uf of input.userFields ?? []) flags.push('--user-field', uf)
    // W2185 阻断：help jira create 的 Usage 有 [--site <id>]，其余 19 个 Jira 方法都带
    // siteFlags——漏带会让多站点调用方的 issue 静默建到默认站点（写动作，回执仍 ok）。
    return this.jiraWrite('jira-create', undefined, [...flags, ...this.siteFlags(input.site)], input.body)
  }

  async jiraLabelAdd(key: string, labels: string[], site?: string): Promise<OrcaCall> {
    if (!key) throw new OrcaHubError('invalid-argument', 'jira-label-add requires an issue key')
    if (!labels || labels.length === 0) throw new OrcaHubError('invalid-argument', 'jira-label-add requires --label (repeatable)')
    const flags: string[] = ['add', key]
    for (const label of labels) flags.push('--label', label)
    return this.jiraWrite('jira-label-add', undefined, [...flags, ...this.siteFlags(site)])
  }

  async jiraLabelRm(key: string, labels: string[], site?: string): Promise<OrcaCall> {
    if (!key) throw new OrcaHubError('invalid-argument', 'jira-label-rm requires an issue key')
    if (!labels || labels.length === 0) throw new OrcaHubError('invalid-argument', 'jira-label-rm requires --label (repeatable)')
    const flags: string[] = ['rm', key]
    for (const label of labels) flags.push('--label', label)
    return this.jiraWrite('jira-label-rm', undefined, [...flags, ...this.siteFlags(site)])
  }

  async jiraLabelSet(key: string, labels: string[], site?: string): Promise<OrcaCall> {
    if (!key) throw new OrcaHubError('invalid-argument', 'jira-label-set requires an issue key')
    if (!labels || labels.length === 0) throw new OrcaHubError('invalid-argument', 'jira-label-set requires --label')
    const flags: string[] = ['set', key]
    for (const label of labels) flags.push('--label', label)
    return this.jiraWrite('jira-label-set', undefined, [...flags, ...this.siteFlags(site)])
  }

  async jiraPriorityClear(key: string, site?: string): Promise<OrcaCall> {
    if (!key) throw new OrcaHubError('invalid-argument', 'jira-priority-clear requires an issue key')
    return this.jiraWrite('jira-priority-clear', 'clear', [key, ...this.siteFlags(site)])
  }

  async jiraPrioritySet(key: string, toId: string, site?: string): Promise<OrcaCall> {
    if (!key) throw new OrcaHubError('invalid-argument', 'jira-priority-set requires an issue key')
    if (!toId) throw new OrcaHubError('invalid-argument', 'jira-priority-set requires --to-id')
    return this.jiraWrite('jira-priority-set', 'set', [key, '--to-id', toId, ...this.siteFlags(site)])
  }

  async jiraStatusSet(input: { key: string; to?: string; toId?: string; site?: string }): Promise<OrcaCall> {
    if (!input.key) throw new OrcaHubError('invalid-argument', 'jira-status-set requires an issue key')
    if (!input.to && !input.toId) throw new OrcaHubError('invalid-argument', 'jira-status-set needs --to <name> or --to-id <transitionId>')
    const flags: string[] = ['set', input.key]
    if (input.to) flags.push('--to', input.to)
    if (input.toId) flags.push('--to-id', input.toId)
    return this.jiraWrite('jira-status-set', undefined, [...flags, ...this.siteFlags(input.site)])
  }
}
