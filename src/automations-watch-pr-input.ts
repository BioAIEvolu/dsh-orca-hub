import { OrcaHubError } from './errors.ts'

export type AutomationsWatchPrInput = {
  pr: string
  bot: string
  by?: string
  for?: string
  prompt?: string
  name?: string
  agent?: string
  model?: string
  effort?: string
  runsIn?: string
  resultsTo?: string
  pairingCode?: string
  environment?: string
}

export function automationsWatchPrArgs(input: AutomationsWatchPrInput): string[] {
  if (typeof input.pr !== 'string' || input.pr.trim() === '') throw new OrcaHubError('invalid-argument', 'automations-watch-pr requires a non-empty PR string')
  if (typeof input.bot !== 'string' || input.bot.trim() === '') throw new OrcaHubError('invalid-argument', 'automations-watch-pr requires a non-empty bot string')
  if (input.by !== undefined && input.for !== undefined) throw new OrcaHubError('invalid-argument', 'automations-watch-pr --by and --for are mutually exclusive')
  for (const [key, value] of Object.entries({ by: input.by, for: input.for, prompt: input.prompt, name: input.name, agent: input.agent, model: input.model, effort: input.effort, runsIn: input.runsIn, resultsTo: input.resultsTo, pairingCode: input.pairingCode, environment: input.environment })) {
    if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) throw new OrcaHubError('invalid-argument', `automations-watch-pr ${key} must be a non-empty string`)
  }
  const options: Array<[string, string | undefined]> = [
    ['--by', input.by], ['--for', input.for], ['--prompt', input.prompt], ['--name', input.name],
    ['--agent', input.agent], ['--model', input.model], ['--effort', input.effort],
    ['--runs-in', input.runsIn], ['--results-to', input.resultsTo],
  ]
  const flags = [input.pr, '--bot', input.bot]
  for (const [flag, value] of options) if (value !== undefined) flags.push(flag, value)
  return flags
}
