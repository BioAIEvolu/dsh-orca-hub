import { OrcaHubError } from './errors.ts'

export type BotCreateInput = {
  name: string
  purpose: string
  on?: string
  template?: string
  agent?: string
  model?: string
  effort?: string
  watches?: string
  does?: string
  reports?: string
  worktree?: string | string[]
  pairingCode?: string
  environment?: string
}

export function botCreateArgs(input: BotCreateInput): string[] {
  if (!input || typeof input !== 'object') throw new OrcaHubError('invalid-argument', 'bot-create requires name and purpose')
  for (const key of ['name', 'purpose'] as const) {
    const value = input[key]
    if (typeof value !== 'string' || value.trim() === '') throw new OrcaHubError('invalid-argument', 'bot-create requires a non-empty ' + key + ' string')
  }
  const optional = [
    ['on', input.on], ['template', input.template], ['agent', input.agent], ['model', input.model],
    ['effort', input.effort], ['watches', input.watches], ['does', input.does], ['reports', input.reports],
  ] as const
  for (const [key, value] of optional) {
    if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
      throw new OrcaHubError('invalid-argument', 'bot-create ' + key + ' must be a non-empty string')
    }
  }
  const worktrees = input.worktree === undefined ? [] : Array.isArray(input.worktree) ? input.worktree : [input.worktree]
  if (worktrees.some((worktree) => typeof worktree !== 'string' || worktree.trim() === '')) {
    throw new OrcaHubError('invalid-argument', 'bot-create worktree entries must be non-empty strings')
  }
  const flags = ['--offer', '--name', input.name, '--purpose', input.purpose]
  for (const [key, value] of optional) if (value !== undefined) flags.push('--' + key, value)
  for (const worktree of worktrees) flags.push('--worktree', worktree)
  return flags
}
