import { type HubToolDeps, fail, requiredString } from './tools-shared.ts'

/**
 * W2131 C: Jira branch table (21 actions). Reads plain; writes confirm-gated
 * (strict === true) and ledgered by the hub.
 */
export async function jiraSwitch(action: string, args: Record<string, unknown>, deps: HubToolDeps): Promise<Record<string, unknown> | undefined> {
  switch (action) {
    case 'jira-issue':
      return { ok: true, action, data: await deps.hub.jiraIssue({ key: requiredString(args, 'key'), site: typeof args.site === 'string' ? args.site : undefined }) }
    case 'jira-comment-list':
      return { ok: true, action, data: await deps.hub.jiraCommentList({ key: requiredString(args, 'key'), site: typeof args.site === 'string' ? args.site : undefined }) }
    case 'jira-comment-add':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'jira comment-add mutates the external Jira site (write) — pass confirm:true to proceed')
          }
      return { ok: true, action, data: await deps.hub.jiraCommentAdd({ key: requiredString(args, 'key'), site: typeof args.site === 'string' ? args.site : undefined, body: requiredString(args, 'body') }) }
    case 'jira-assignee-list':
      return { ok: true, action, data: await deps.hub.jiraAssigneeList({ key: requiredString(args, 'key'), site: typeof args.site === 'string' ? args.site : undefined, query: typeof args.query === 'string' ? args.query : undefined }) }
    case 'jira-assignee-set':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'jira assignee-set mutates the external Jira site (write) — pass confirm:true to proceed')
          }
      return { ok: true, action, data: await deps.hub.jiraAssigneeSet({ key: requiredString(args, 'key'), site: typeof args.site === 'string' ? args.site : undefined, toId: requiredString(args, 'toId') }) }
    case 'jira-assignee-clear':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'jira assignee-clear mutates the external Jira site (write) — pass confirm:true to proceed')
          }
      return { ok: true, action, data: await deps.hub.jiraAssigneeClear({ key: requiredString(args, 'key'), site: typeof args.site === 'string' ? args.site : undefined }) }
    case 'jira-list':
      return { ok: true, action, data: await deps.hub.jiraList({
        filter: typeof args.filter === 'string' ? args.filter : undefined,
        limit: typeof args.limit === 'number' ? args.limit : undefined,
        site: typeof args.site === 'string' ? args.site : undefined,
      }) }
    case 'jira-connection':
      return { ok: true, action, data: await deps.hub.jiraConnection() }
    case 'jira-create':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'jira create mutates the external Jira site (write) — pass confirm:true to proceed')
          }
      return { ok: true, action, data: await deps.hub.jiraCreate({
        project: requiredString(args, 'project'),
        type: requiredString(args, 'type'),
        title: requiredString(args, 'title'),
        body: typeof args.body === 'string' ? args.body : undefined,
        fieldsJson: typeof args.fieldsJson === 'string' ? args.fieldsJson : undefined,
        userFields: typeof args.userField === 'string' ? [args.userField] : (Array.isArray(args.userField) ? args.userField.map(String) : undefined),
        site: typeof args.site === 'string' ? args.site : undefined,
      }) }
    case 'jira-label-add':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'jira label-add mutates the external Jira site (write) — pass confirm:true to proceed')
          }
      return { ok: true, action, data: await deps.hub.jiraLabelAdd({
        key: requiredString(args, 'key'),
        labels: (typeof args.label === 'string' ? [args.label] : (Array.isArray(args.label) ? args.label.map(String) : undefined)) ?? [],
        site: typeof args.site === 'string' ? args.site : undefined,
      }) }
    case 'jira-label-rm':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'jira label-rm mutates the external Jira site (write) — pass confirm:true to proceed')
          }
      return { ok: true, action, data: await deps.hub.jiraLabelRm({
        key: requiredString(args, 'key'),
        labels: (typeof args.label === 'string' ? [args.label] : (Array.isArray(args.label) ? args.label.map(String) : undefined)) ?? [],
        site: typeof args.site === 'string' ? args.site : undefined,
      }) }
    case 'jira-label-set':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'jira label-set mutates the external Jira site (write) — pass confirm:true to proceed')
          }
      return { ok: true, action, data: await deps.hub.jiraLabelSet({
        key: requiredString(args, 'key'),
        labels: (typeof args.label === 'string' ? [args.label] : (Array.isArray(args.label) ? args.label.map(String) : undefined)) ?? [],
        site: typeof args.site === 'string' ? args.site : undefined,
      }) }
    case 'jira-priority-clear':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'jira priority-clear mutates the external Jira site (write) — pass confirm:true to proceed')
          }
      return { ok: true, action, data: await deps.hub.jiraPriorityClear({ key: requiredString(args, 'key'), site: typeof args.site === 'string' ? args.site : undefined }) }
    case 'jira-priority-list':
      return { ok: true, action, data: await deps.hub.jiraPriorityList({ site: typeof args.site === 'string' ? args.site : undefined }) }
    case 'jira-priority-set':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'jira priority-set mutates the external Jira site (write) — pass confirm:true to proceed')
          }
      return { ok: true, action, data: await deps.hub.jiraPrioritySet({ key: requiredString(args, 'key'), site: typeof args.site === 'string' ? args.site : undefined, toId: requiredString(args, 'toId') }) }
    case 'jira-project-fields':
      return { ok: true, action, data: await deps.hub.jiraProjectFields({
        project: requiredString(args, 'project'),
        type: requiredString(args, 'type'),
        site: typeof args.site === 'string' ? args.site : undefined,
      }) }
    case 'jira-project-list':
      return { ok: true, action, data: await deps.hub.jiraProjectList({ site: typeof args.site === 'string' ? args.site : undefined }) }
    case 'jira-project-types':
      return { ok: true, action, data: await deps.hub.jiraProjectTypes({
        project: requiredString(args, 'project'),
        site: typeof args.site === 'string' ? args.site : undefined,
      }) }
    case 'jira-search':
      return { ok: true, action, data: await deps.hub.jiraSearch({
        jql: requiredString(args, 'jql'),
        limit: typeof args.limit === 'number' ? args.limit : undefined,
        site: typeof args.site === 'string' ? args.site : undefined,
      }) }
    case 'jira-status-list':
      return { ok: true, action, data: await deps.hub.jiraStatusList({ key: requiredString(args, 'key'), site: typeof args.site === 'string' ? args.site : undefined }) }
    case 'jira-status-set':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'jira status-set mutates the external Jira site (write) — pass confirm:true to proceed')
          }
      return { ok: true, action, data: await deps.hub.jiraStatusSet({
        key: requiredString(args, 'key'),
        to: typeof args.to === 'string' ? args.to : undefined,
        toId: typeof args.toId === 'string' ? args.toId : undefined,
        site: typeof args.site === 'string' ? args.site : undefined,
      }) }
    default:
      return undefined
  }
}
