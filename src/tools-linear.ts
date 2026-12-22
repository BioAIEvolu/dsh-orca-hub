import { type HubToolDeps, fail, remoteOf, requiredString, typedArg } from './tools-shared.ts'

/**
 * W2129 B3: Linear branch table (34 actions; connect receives its key via stdin).
 * Reads return plain receipts; every write refuses without a strict
 * confirm === true (no truthy aliases) and is ledgered by the hub.
 */
export async function linearSwitch(action: string, args: Record<string, unknown>, deps: HubToolDeps): Promise<Record<string, unknown> | undefined> {
  switch (action) {
        case 'linear-connect':
          if (args.confirm !== true) return fail('invalid-argument', 'linear connect stores a Linear API key on this Orca host (credential write, key via stdin) — pass confirm:true to proceed')
          { const key = requiredString(args, 'key')
            typedArg<string>(args, 'pairingCode', 'string', action)
            typedArg<string>(args, 'environment', 'string', action)
            return { ok: true, action, data: await deps.hub.linearConnect({ key, ...remoteOf(args) }) } }
        case 'linear-issue':
          return { ok: true, action, data: await deps.hub.linearIssue({
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            comments: args.comments === true,
            children: args.children === true,
            depth: typeof args.depth === 'number' ? args.depth : undefined,
            attachments: args.attachments === true,
            relations: args.relations === true,
            // W2233 建议2：activity 在本动作只收布尔——字符串分支（emulator-launch 的
            // activity 名）显式拒绝，照 tab/on 的 typedArg 做法。
            activity: typedArg<boolean>(args, 'activity', 'boolean', action) === true,
            full: args.full === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-list':
          return { ok: true, action, data: await deps.hub.linearList({
            filter: typeof args.filter === 'string' ? args.filter : undefined,
            team: typeof args.team === 'string' ? args.team : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-list-issues':
          return { ok: true, action, data: await deps.hub.linearListIssues({
            team: typeof args.team === 'string' ? args.team : undefined,
            cycle: typeof args.cycle === 'string' ? args.cycle : undefined,
            label: typeof args.label === 'string' ? args.label : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            query: typeof args.query === 'string' ? args.query : undefined,
            state: typeof args.state === 'string' ? args.state : undefined,
            cursor: typeof args.cursor === 'string' ? args.cursor : undefined,
            orderBy: typeof args.order === 'string' ? args.order : undefined,
            project: typeof args.project === 'string' ? args.project : undefined,
            release: typeof args.release === 'string' ? args.release : undefined,
            assignee: typeof args.assignee === 'string' ? args.assignee : undefined,
            delegate: typeof args.delegate === 'string' ? args.delegate : undefined,
            parentId: typeof args.parentId === 'string' ? args.parentId : undefined,
            priority: typeof args.priority === 'string' ? args.priority : undefined,
            createdAt: typeof args.createdAt === 'string' ? args.createdAt : undefined,
            updatedAt: typeof args.updatedAt === 'string' ? args.updatedAt : undefined,
            includeArchived: args.includeArchived === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-search':
          return { ok: true, action, data: await deps.hub.linearSearch({
            query: requiredString(args, 'query'),
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-project-list':
          return { ok: true, action, data: await deps.hub.linearProjectList({
            query: typeof args.query === 'string' ? args.query : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-team-list':
          return { ok: true, action, data: await deps.hub.linearTeamList({
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-team-labels':
          return { ok: true, action, data: await deps.hub.linearTeamLabels({
            team: requiredString(args, 'team'),
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-team-members':
          return { ok: true, action, data: await deps.hub.linearTeamMembers({
            team: requiredString(args, 'team'),
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-team-states':
          return { ok: true, action, data: await deps.hub.linearTeamStates({
            team: requiredString(args, 'team'),
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-view-list':
          return { ok: true, action, data: await deps.hub.linearViewList({
            model: typeof args.model === 'string' ? args.model : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-view-issues':
          return { ok: true, action, data: await deps.hub.linearViewIssues({
            target: requiredString(args, 'target'),
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-view-projects':
          return { ok: true, action, data: await deps.hub.linearViewProjects({
            target: requiredString(args, 'target'),
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-view-show':
          return { ok: true, action, data: await deps.hub.linearViewShow({
            target: requiredString(args, 'target'),
            model: typeof args.model === 'string' ? args.model : undefined,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-create':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear create mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearCreate({
            title: requiredString(args, 'title'),
            body: typeof args.body === 'string' ? args.body : undefined,
            team: typeof args.team === 'string' ? args.team : undefined,
            project: typeof args.project === 'string' ? args.project : undefined,
            state: typeof args.state === 'string' ? args.state : undefined,
            assignee: typeof args.assignee === 'string' ? args.assignee : undefined,
            priority: typeof args.priority === 'string' ? args.priority : undefined,
            estimate: typeof args.estimate === 'string' ? args.estimate : undefined,
            dueDate: typeof args.dueDate === 'string' ? args.dueDate : undefined,
            labels: (typeof args.label === 'string' ? [args.label] : (Array.isArray(args.label) ? args.label.map(String) : undefined)),
            parent: typeof args.parent === 'string' ? args.parent : undefined,
            parentCurrent: args.parentCurrent === true,
            writeId: typeof args.writeId === 'string' ? args.writeId : undefined,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-save-issue':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear save-issue mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearSaveIssue({
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            team: typeof args.team === 'string' ? args.team : undefined,
            title: typeof args.title === 'string' ? args.title : undefined,
            description: typeof args.body === 'string' ? args.body : undefined,
            state: typeof args.state === 'string' ? args.state : undefined,
            assignee: typeof args.assignee === 'string' ? args.assignee : undefined,
            priority: typeof args.priority === 'string' ? args.priority : undefined,
            estimate: typeof args.estimate === 'string' ? args.estimate : undefined,
            dueDate: typeof args.dueDate === 'string' ? args.dueDate : undefined,
            labels: (typeof args.label === 'string' ? [args.label] : (Array.isArray(args.label) ? args.label.map(String) : undefined)),
            project: typeof args.project === 'string' ? args.project : undefined,
            parentId: typeof args.parentId === 'string' ? args.parentId : undefined,
            writeId: typeof args.writeId === 'string' ? args.writeId : undefined,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-status-set':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear status-set mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearStatusSet({
            to: requiredString(args, 'to'),
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-priority-set':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear priority-set mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearPrioritySet({
            to: requiredString(args, 'to'),
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-priority-clear':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear priority-clear mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearPriorityClear({
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-assignee-set':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear assignee-set mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearAssigneeSet({
            me: args.me === true,
            toId: typeof args.toId === 'string' ? args.toId : undefined,
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-assignee-clear':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear assignee-clear mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearAssigneeClear({
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-label-set':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear label-set mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearLabelSet({
            labels: (typeof args.label === 'string' ? [args.label] : (Array.isArray(args.label) ? args.label.map(String) : undefined)),
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-label-add':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear label-add mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearLabelAdd({
            labels: (typeof args.label === 'string' ? [args.label] : (Array.isArray(args.label) ? args.label.map(String) : undefined)),
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-label-remove':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear label-remove mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearLabelRemove({
            labels: (typeof args.label === 'string' ? [args.label] : (Array.isArray(args.label) ? args.label.map(String) : undefined)),
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-due-date-set':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear due-date-set mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearDueDateSet({
            to: requiredString(args, 'to'),
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-due-date-clear':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear due-date-clear mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearDueDateClear({
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-estimate-set':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear estimate-set mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearEstimateSet({
            to: requiredString(args, 'to'),
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-estimate-clear':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear estimate-clear mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearEstimateClear({
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-attach':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear attach mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearAttach({
            url: requiredString(args, 'url'),
            title: typeof args.title === 'string' ? args.title : undefined,
            writeId: typeof args.writeId === 'string' ? args.writeId : undefined,
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-comment-add':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear comment-add mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearCommentAdd({
            body: requiredString(args, 'body'),
            replyTo: typeof args.replyTo === 'string' ? args.replyTo : undefined,
            writeId: typeof args.writeId === 'string' ? args.writeId : undefined,
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-comment-edit':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear comment-edit mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearCommentEdit({
            commentId: requiredString(args, 'commentId'),
            body: requiredString(args, 'body'),
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-comment-delete':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear comment-delete mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearCommentDelete({
            commentId: requiredString(args, 'commentId'),
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-relation-add':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear relation-add mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearRelationAdd({
            related: requiredString(args, 'related'),
            type: requiredString(args, 'type'),
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
        case 'linear-relation-remove':
          if (args.confirm !== true) {
            return fail('invalid-argument', 'linear relation-remove mutates the external Linear workspace (write) — pass confirm:true to proceed')
          }
          return { ok: true, action, data: await deps.hub.linearRelationRemove({
            related: requiredString(args, 'related'),
            type: requiredString(args, 'type'),
            issueId: typeof args.issueId === 'string' ? args.issueId : undefined,
            current: args.current === true,
            workspace: typeof args.workspace === 'string' ? args.workspace : undefined,
          }) }
    default:
      return undefined
  }
}
