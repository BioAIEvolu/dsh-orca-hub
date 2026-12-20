import { OrcaHubError } from './errors.ts'

export const PLUGIN_CREATE_TEMPLATES = ['theme', 'terminal-theme', 'icon-theme', 'syntax', 'language-pack', 'editor', 'panel', 'components', 'worker-panel', 'hook'] as const
export type PluginCreateTemplate = (typeof PLUGIN_CREATE_TEMPLATES)[number]
export type PluginCreateInput = { dir: string; template: PluginCreateTemplate; publisher?: string; id?: string; name?: string }

export function pluginCreateArgs(input: PluginCreateInput): string[] {
  if (typeof input.dir !== 'string' || input.dir.trim() === '') throw new OrcaHubError('invalid-argument', 'plugin-create requires a non-empty dir string')
  if (typeof input.template !== 'string' || !PLUGIN_CREATE_TEMPLATES.includes(input.template as PluginCreateTemplate)) {
    throw new OrcaHubError('invalid-argument', 'plugin-create template must be one of: ' + PLUGIN_CREATE_TEMPLATES.join(', '))
  }
  for (const [key, value] of Object.entries({ publisher: input.publisher, id: input.id, name: input.name })) {
    if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
      throw new OrcaHubError('invalid-argument', `plugin-create ${key} must be a non-empty string when supplied`)
    }
  }
  const flags = [input.dir, '--template', input.template]
  if (input.publisher !== undefined) flags.push('--publisher', input.publisher)
  if (input.id !== undefined) flags.push('--id', input.id)
  if (input.name !== undefined) flags.push('--name', input.name)
  return flags
}
