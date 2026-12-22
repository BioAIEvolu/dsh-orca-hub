import { OrcaHubError } from './errors.ts'
import { requiredString, typedArg } from './tools-shared.ts'
import type { AutomationsCreateInput, AutomationsEditInput } from './orca-adapter-t3d.ts'

/** W2549 T3D: input helpers for T3D actions. */
export function automationsCreateInput(args: Record<string, unknown>, action: string): AutomationsCreateInput {
  const day = args.day
  const item = args.item
  const precheckTimeout = args.precheckTimeout
  const missedRunGraceMinutes = args.missedRunGraceMinutes
  const events = args.events
  const extraAgentArgs = args.extraAgentArgs

  for (const [key, value] of Object.entries({ day, item, precheckTimeout, missedRunGraceMinutes })) {
    if (value !== undefined && typeof value !== 'number') {
      throw new OrcaHubError('invalid-argument', `${action} ${key} must be a number (got ${typeof value})`)
    }
  }
  if (extraAgentArgs !== undefined && typeof extraAgentArgs !== 'string') {
    throw new OrcaHubError('invalid-argument', `${action} extraAgentArgs must be a string (got ${typeof extraAgentArgs})`)
  }
  let normalizedEvents: string | string[] | undefined
  if (events !== undefined) {
    if (typeof events === 'string') {
      normalizedEvents = events
    } else if (Array.isArray(events)) {
      if (!events.every((event) => typeof event === 'string' && event.trim() !== '')) {
        throw new OrcaHubError('invalid-argument', `${action} events must be a string or an array of non-empty strings`)
      }
      normalizedEvents = events as string[]
    } else {
      throw new OrcaHubError('invalid-argument', `${action} events must be a string or an array of non-empty strings`)
    }
  }

  return {
    name: requiredString(args, 'name'),
    prompt: requiredString(args, 'prompt'),
    trigger: typedArg<string>(args, 'trigger', 'string', action),
    schedule: typedArg<string>(args, 'schedule', 'string', action),
    time: typedArg<string>(args, 'time', 'string', action),
    day: day as number | undefined,
    timezone: typedArg<string>(args, 'timezone', 'string', action),
    events: normalizedEvents,
    once: typedArg<boolean>(args, 'once', 'boolean', action),
    by: typedArg<string>(args, 'by', 'string', action),
    provider: typedArg<string>(args, 'provider', 'string', action),
    extraAgentArgs: extraAgentArgs as string | undefined,
    bot: typedArg<string>(args, 'bot', 'string', action),
    agent: typedArg<string>(args, 'agent', 'string', action),
    model: typedArg<string>(args, 'model', 'string', action),
    effort: typedArg<string>(args, 'effort', 'string', action),
    runsIn: typedArg<string>(args, 'runsIn', 'string', action),
    resultsTo: typedArg<string>(args, 'resultsTo', 'string', action),
    item: item as number | undefined,
    precheck: typedArg<string>(args, 'precheck', 'string', action),
    precheckTimeout: precheckTimeout as number | undefined,
    repo: typedArg<string>(args, 'repo', 'string', action),
    workspace: typedArg<string>(args, 'workspace', 'string', action),
    project: typedArg<string>(args, 'project', 'string', action),
    host: typedArg<string>(args, 'host', 'string', action),
    projectHostSetup: typedArg<string>(args, 'projectHostSetup', 'string', action),
    sourceContext: typedArg<string>(args, 'sourceContext', 'string', action),
    workspaceMode: typedArg<string>(args, 'workspaceMode', 'string', action),
    baseBranch: typedArg<string>(args, 'baseBranch', 'string', action),
    setup: typedArg<string>(args, 'setup', 'string', action),
    enable: typedArg<boolean>(args, 'enable', 'boolean', action),
    disable: typedArg<boolean>(args, 'disable', 'boolean', action),
    reuseSession: typedArg<boolean>(args, 'reuseSession', 'boolean', action),
    freshSession: typedArg<boolean>(args, 'freshSession', 'boolean', action),
    missedRunGraceMinutes: missedRunGraceMinutes as number | undefined,
    pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
    environment: typedArg<string>(args, 'environment', 'string', action),
  }
}

export function automationsEditInput(args: Record<string, unknown>, action: string): AutomationsEditInput {
  const day = args.day
  const item = args.item
  const precheckTimeout = args.precheckTimeout
  const missedRunGraceMinutes = args.missedRunGraceMinutes
  const events = args.events
  const extraAgentArgs = args.extraAgentArgs

  for (const [key, value] of Object.entries({ day, item, precheckTimeout, missedRunGraceMinutes })) {
    if (value !== undefined && typeof value !== 'number') {
      throw new OrcaHubError('invalid-argument', `${action} ${key} must be a number (got ${typeof value})`)
    }
  }
  if (extraAgentArgs !== undefined && typeof extraAgentArgs !== 'string') {
    throw new OrcaHubError('invalid-argument', `${action} extraAgentArgs must be a string (got ${typeof extraAgentArgs})`)
  }
  let normalizedEvents: string | string[] | undefined
  if (events !== undefined) {
    if (typeof events === 'string') {
      normalizedEvents = events
    } else if (Array.isArray(events)) {
      if (!events.every((event) => typeof event === 'string' && event.trim() !== '')) {
        throw new OrcaHubError('invalid-argument', `${action} events must be a string or an array of non-empty strings`)
      }
      normalizedEvents = events as string[]
    } else {
      throw new OrcaHubError('invalid-argument', `${action} events must be a string or an array of non-empty strings`)
    }
  }

  return {
    automationId: requiredString(args, 'automationId'),
    name: typedArg<string>(args, 'name', 'string', action),
    prompt: typedArg<string>(args, 'prompt', 'string', action),
    trigger: typedArg<string>(args, 'trigger', 'string', action),
    schedule: typedArg<string>(args, 'schedule', 'string', action),
    time: typedArg<string>(args, 'time', 'string', action),
    day: day as number | undefined,
    timezone: typedArg<string>(args, 'timezone', 'string', action),
    events: normalizedEvents,
    once: typedArg<boolean>(args, 'once', 'boolean', action),
    by: typedArg<string>(args, 'by', 'string', action),
    provider: typedArg<string>(args, 'provider', 'string', action),
    extraAgentArgs: extraAgentArgs as string | undefined,
    agent: typedArg<string>(args, 'agent', 'string', action),
    model: typedArg<string>(args, 'model', 'string', action),
    effort: typedArg<string>(args, 'effort', 'string', action),
    runsIn: typedArg<string>(args, 'runsIn', 'string', action),
    resultsTo: typedArg<string>(args, 'resultsTo', 'string', action),
    item: item as number | undefined,
    precheck: typedArg<string>(args, 'precheck', 'string', action),
    precheckTimeout: precheckTimeout as number | undefined,
    repo: typedArg<string>(args, 'repo', 'string', action),
    workspace: typedArg<string>(args, 'workspace', 'string', action),
    project: typedArg<string>(args, 'project', 'string', action),
    host: typedArg<string>(args, 'host', 'string', action),
    projectHostSetup: typedArg<string>(args, 'projectHostSetup', 'string', action),
    sourceContext: typedArg<string>(args, 'sourceContext', 'string', action),
    workspaceMode: typedArg<string>(args, 'workspaceMode', 'string', action),
    baseBranch: typedArg<string>(args, 'baseBranch', 'string', action),
    setup: typedArg<string>(args, 'setup', 'string', action),
    enable: typedArg<boolean>(args, 'enable', 'boolean', action),
    disable: typedArg<boolean>(args, 'disable', 'boolean', action),
    reuseSession: typedArg<boolean>(args, 'reuseSession', 'boolean', action),
    freshSession: typedArg<boolean>(args, 'freshSession', 'boolean', action),
    missedRunGraceMinutes: missedRunGraceMinutes as number | undefined,
    pairingCode: typedArg<string>(args, 'pairingCode', 'string', action),
    environment: typedArg<string>(args, 'environment', 'string', action),
  }
}
