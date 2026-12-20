import { OrcaHubLinear } from './hub-linear.ts'

/**
 * W2131 C: Jira surface (21 actions; connection is a read-only status probe).
 * Reads are plain; writes are confirm-gated at the tools layer and ledgered.
 */
export class OrcaHubJira extends OrcaHubLinear {
  // ---- reads ----

  async jiraIssue(input: { key: string; site?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.jiraIssue(input.key, input.site)).result
  }

  async jiraCommentList(input: { key: string; site?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.jiraCommentList(input.key, input.site)).result
  }

  async jiraAssigneeList(input: { key: string; query?: string; site?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.jiraAssigneeList(input.key, input.query, input.site)).result
  }

  async jiraList(input: { filter?: string; limit?: number; site?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.jiraList(input)).result
  }

  async jiraPriorityList(input: { site?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.jiraPriorityList(input.site)).result
  }

  async jiraProjectFields(input: { project: string; type: string; site?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.jiraProjectFields(input.project, input.type, input.site)).result
  }

  async jiraProjectList(input: { site?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.jiraProjectList(input.site)).result
  }

  async jiraProjectTypes(input: { project: string; site?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.jiraProjectTypes(input.project, input.site)).result
  }

  async jiraSearch(input: { jql: string; limit?: number; site?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.jiraSearch(input.jql, input.limit, input.site)).result
  }

  async jiraStatusList(input: { key: string; site?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.jiraStatusList(input.key, input.site)).result
  }

  async jiraConnection(): Promise<Record<string, unknown>> {
    return (await this.adapter.jiraConnection()).result
  }

  // ---- writes (confirm-gated at the tools layer; ledgered) ----

  async jiraAssigneeClear(input: { key: string; site?: string }): Promise<Record<string, unknown>> {
    return this.mutating('jira-assignee-cleared', { ...input }, () => this.adapter.jiraAssigneeClear(input.key, input.site))
  }

  async jiraAssigneeSet(input: { key: string; toId: string; site?: string }): Promise<Record<string, unknown>> {
    return this.mutating('jira-assignee-set', { ...input }, () => this.adapter.jiraAssigneeSet(input.key, input.toId, input.site))
  }

  async jiraCommentAdd(input: { key: string; body: string; site?: string }): Promise<Record<string, unknown>> {
    return this.mutating('jira-comment-added', { ...input }, () => this.adapter.jiraCommentAdd(input.key, input.body, input.site))
  }

  async jiraCreate(input: { project: string; type: string; title: string; body?: string; fieldsJson?: string; userFields?: string[]; site?: string }): Promise<Record<string, unknown>> {
    return this.mutating('jira-issue-created', { ...input }, () => this.adapter.jiraCreate(input))
  }

  async jiraLabelAdd(input: { key: string; labels: string[]; site?: string }): Promise<Record<string, unknown>> {
    return this.mutating('jira-label-added', { ...input }, () => this.adapter.jiraLabelAdd(input.key, input.labels, input.site))
  }

  async jiraLabelRm(input: { key: string; labels: string[]; site?: string }): Promise<Record<string, unknown>> {
    return this.mutating('jira-label-removed', { ...input }, () => this.adapter.jiraLabelRm(input.key, input.labels, input.site))
  }

  async jiraLabelSet(input: { key: string; labels: string[]; site?: string }): Promise<Record<string, unknown>> {
    return this.mutating('jira-label-set', { ...input }, () => this.adapter.jiraLabelSet(input.key, input.labels, input.site))
  }

  async jiraPriorityClear(input: { key: string; site?: string }): Promise<Record<string, unknown>> {
    return this.mutating('jira-priority-cleared', { ...input }, () => this.adapter.jiraPriorityClear(input.key, input.site))
  }

  async jiraPrioritySet(input: { key: string; toId: string; site?: string }): Promise<Record<string, unknown>> {
    return this.mutating('jira-priority-set', { ...input }, () => this.adapter.jiraPrioritySet(input.key, input.toId, input.site))
  }

  async jiraStatusSet(input: { key: string; to?: string; toId?: string; site?: string }): Promise<Record<string, unknown>> {
    return this.mutating('jira-status-set', { ...input }, () => this.adapter.jiraStatusSet(input))
  }
}
