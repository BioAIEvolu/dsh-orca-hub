import { OrcaHubError } from './errors.ts'

export type BotReplyInput = {
  text?: string
  textFile?: string
  note?: string | string[]
  file?: string | string[]
  choice?: string | string[]
  react?: string
  cardFile?: string
  leaveThread?: boolean
  pairingCode?: string
  environment?: string
}

export function botReplyArgs(input: BotReplyInput): string[] {
  for (const [key, value] of Object.entries({ text: input.text, textFile: input.textFile, react: input.react, cardFile: input.cardFile })) {
    if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) throw new OrcaHubError('invalid-argument', `bot-reply ${key} must be a non-empty string`)
  }
  for (const [key, value] of Object.entries({ note: input.note, file: input.file, choice: input.choice })) {
    const entries = value === undefined ? [] : Array.isArray(value) ? value : [value]
    if (entries.some((entry) => typeof entry !== 'string' || entry.trim() === '')) throw new OrcaHubError('invalid-argument', `bot-reply ${key} entries must be non-empty strings`)
  }
  if (input.leaveThread !== undefined && typeof input.leaveThread !== 'boolean') throw new OrcaHubError('invalid-argument', 'bot-reply leaveThread must be a boolean')
  const hasPayload = [input.text, input.textFile, input.cardFile, input.react, input.choice, input.file, input.note].some((value) => value !== undefined && (!Array.isArray(value) || value.length > 0)) || input.leaveThread === true
  if (!hasPayload) throw new OrcaHubError('invalid-argument', 'bot-reply requires at least one payload (text/text-file/card-file/react/choice/file/note/leave-thread)')
  const flags: string[] = []
  if (input.text !== undefined) flags.push('--text', input.text)
  if (input.textFile !== undefined) flags.push('--text-file', input.textFile)
  for (const [flag, value] of [['--note', input.note], ['--file', input.file], ['--choice', input.choice]] as const) {
    const entries = value === undefined ? [] : Array.isArray(value) ? value : [value]
    for (const entry of entries) flags.push(flag, entry)
  }
  if (input.react !== undefined) flags.push('--react', input.react)
  if (input.cardFile !== undefined) flags.push('--card-file', input.cardFile)
  if (input.leaveThread === true) flags.push('--leave-thread')
  return flags
}
