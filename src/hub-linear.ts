import { OrcaHubP1 } from './hub-p1.ts'
import type { HubExternalEvent } from './hub-core.ts'
import type { OrcaAdapterLinear } from './orca-adapter.ts'

/**
 * W2129 B3: Linear integration (34 actions; connect reads its key from stdin).
 * Reads are plain; writes are confirm-gated at the tools layer and ledgered here.
 */
export class OrcaHubLinear extends OrcaHubP1 {
  async linearConnect(input: { key: string; pairingCode?: string; environment?: string }): Promise<Record<string, unknown>> {
    const ledgerInput = input.environment === undefined ? {} : { environment: input.environment }
    return this.mutating('linear-connected', ledgerInput, () => this.adapter.linearConnect(input))
  }

  async linearIssue(input: { issueId?: string; current?: boolean; comments?: boolean; children?: boolean; depth?: number; attachments?: boolean; relations?: boolean; activity?: boolean; full?: boolean; workspace?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.linearIssue(input)).result
  }

  async linearList(input: { filter?: string; team?: string; limit?: number; workspace?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.linearList(input)).result
  }

  async linearListIssues(input: { team?: string; cycle?: string; label?: string; limit?: number; query?: string; state?: string; cursor?: string; orderBy?: string; project?: string; release?: string; assignee?: string; delegate?: string; parentId?: string; priority?: string; createdAt?: string; updatedAt?: string; includeArchived?: boolean; workspace?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.linearListIssues(input)).result
  }

  async linearSearch(input: { query: string; limit?: number; workspace?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.linearSearch(input)).result
  }

  async linearProjectList(input: { query?: string; limit?: number; workspace?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.linearProjectList(input)).result
  }

  async linearTeamList(input: { workspace?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.linearTeamList(input)).result
  }

  async linearTeamLabels(input: { team: string; workspace?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.linearTeamSub('labels', input)).result
  }

  async linearTeamMembers(input: { team: string; workspace?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.linearTeamSub('members', input)).result
  }

  async linearTeamStates(input: { team: string; workspace?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.linearTeamSub('states', input)).result
  }

  async linearViewList(input: { model?: string; limit?: number; workspace?: string } = {}): Promise<Record<string, unknown>> {
    return (await this.adapter.linearViewList(input)).result
  }

  async linearViewIssues(input: { target: string; limit?: number; workspace?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.linearViewTarget('issues', input)).result
  }

  async linearViewProjects(input: { target: string; limit?: number; workspace?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.linearViewTarget('projects', input)).result
  }

  async linearViewShow(input: { target: string; model?: string; workspace?: string }): Promise<Record<string, unknown>> {
    return (await this.adapter.linearViewTarget('show', input)).result
  }

  async linearCreate(input: { title: string; body?: string; team?: string; project?: string; state?: string; assignee?: string; priority?: string; estimate?: string; dueDate?: string; labels?: string[]; parent?: string; parentCurrent?: boolean; writeId?: string; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-issue-created', { ...input }, () => this.adapter.linearCreate(input))
  }

  async linearSaveIssue(input: { issueId?: string; current?: boolean; team?: string; title?: string; description?: string; state?: string; assignee?: string; priority?: string; estimate?: string; dueDate?: string; labels?: string[]; project?: string; parentId?: string; writeId?: string; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-issue-saved', { ...input }, () => this.adapter.linearSaveIssue(input))
  }

  async linearStatusSet(input: { to: string; issueId?: string; current?: boolean; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-status-set', { ...input }, () => this.adapter.linearStatusSet(input))
  }

  async linearPrioritySet(input: { to: string; issueId?: string; current?: boolean; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-priority-set', { ...input }, () => this.adapter.linearPrioritySet(input))
  }

  async linearPriorityClear(input: { issueId?: string; current?: boolean; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-priority-cleared', { ...input }, () => this.adapter.linearPriorityClear(input))
  }

  async linearAssigneeSet(input: { me?: boolean; toId?: string; issueId?: string; current?: boolean; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-assignee-set', { ...input }, () => this.adapter.linearAssigneeSet(input))
  }

  async linearAssigneeClear(input: { issueId?: string; current?: boolean; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-assignee-cleared', { ...input }, () => this.adapter.linearAssigneeClear(input))
  }

  async linearLabelSet(input: { labels?: string[]; issueId?: string; current?: boolean; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-label-set', { ...input }, () => this.adapter.linearLabelOp('set', input))
  }

  async linearLabelAdd(input: { labels?: string[]; issueId?: string; current?: boolean; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-label-added', { ...input }, () => this.adapter.linearLabelOp('add', input))
  }

  async linearLabelRemove(input: { labels?: string[]; issueId?: string; current?: boolean; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-label-removed', { ...input }, () => this.adapter.linearLabelOp('remove', input))
  }

  async linearDueDateSet(input: { to: string; issueId?: string; current?: boolean; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-due-date-set', { ...input }, () => this.adapter.linearDueDateSet(input))
  }

  async linearDueDateClear(input: { issueId?: string; current?: boolean; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-due-date-cleared', { ...input }, () => this.adapter.linearDueDateClear(input))
  }

  async linearEstimateSet(input: { to: string; issueId?: string; current?: boolean; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-estimate-set', { ...input }, () => this.adapter.linearEstimateSet(input))
  }

  async linearEstimateClear(input: { issueId?: string; current?: boolean; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-estimate-cleared', { ...input }, () => this.adapter.linearEstimateClear(input))
  }

  async linearAttach(input: { url: string; title?: string; writeId?: string; issueId?: string; current?: boolean; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-attached', { ...input }, () => this.adapter.linearAttach(input))
  }

  async linearCommentAdd(input: { body: string; replyTo?: string; writeId?: string; issueId?: string; current?: boolean; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-comment-added', { ...input }, () => this.adapter.linearCommentAdd(input))
  }

  async linearCommentEdit(input: { commentId: string; body: string; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-comment-edited', { ...input }, () => this.adapter.linearCommentEdit(input))
  }

  async linearCommentDelete(input: { commentId: string; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-comment-deleted', { ...input }, () => this.adapter.linearCommentDelete(input))
  }

  async linearRelationAdd(input: { related: string; type: string; issueId?: string; current?: boolean; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-relation-added', { ...input }, () => this.adapter.linearRelationOp('add', input))
  }

  async linearRelationRemove(input: { related: string; type: string; issueId?: string; current?: boolean; workspace?: string }): Promise<Record<string, unknown>> {
    return this.mutating('linear-relation-removed', { ...input }, () => this.adapter.linearRelationOp('remove', input))
  }
}
