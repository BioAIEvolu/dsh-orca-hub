import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

export const EMBEDDED_SKILL_NAME = 'dsh-orca-hub-verification'
export const EMBEDDED_SKILL_PROVIDER = 'dsh-orca-hub'

/** Structural subset of the DSH skill registry we touch (kept dependency-free for tests). */
export interface SkillRegistryLike {
  registerProvider(create: () => unknown): unknown
}

export interface SkillHostLike {
  get?: (name: string) => unknown
}

function skillFilePath(): string {
  return fileURLToPath(new URL('../skills/' + EMBEDDED_SKILL_NAME + '/SKILL.md', import.meta.url))
}

function parseSkill(raw: string): { description: string; content: string } {
  const front = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw)
  if (!front) throw new Error('dsh-orca-hub embedded skill has no YAML frontmatter')
  const description = /^description:\s*(.+)$/m.exec(front[1] ?? '')?.[1]?.trim()
  if (!description) throw new Error('dsh-orca-hub embedded skill has no description')
  return { description, content: raw.slice(front[0].length).trim() }
}

/**
 * Register the bundled dsh-orca-hub-verification skill with the host's skills
 * registry when one is present. Uses the documented ctx.get('skills') accessor:
 * the plugin's static inject list stays ['tools'] so it still loads without a
 * skill registry (DS Bot-only hosts).
 */
export function registerEmbeddedSkill(host: SkillHostLike): (() => void) | undefined {
  const get = host.get
  if (typeof get !== 'function') return undefined
  let registry: unknown
  try { registry = get.call(host, 'skills') } catch { return undefined }
  if (!registry || typeof registry !== 'object') return undefined
  const registerProvider = (registry as SkillRegistryLike).registerProvider
  if (typeof registerProvider !== 'function') return undefined
  const file = skillFilePath()
  const parsed = parseSkill(readFileSync(file, 'utf8'))
  const candidate = {
    name: EMBEDDED_SKILL_NAME,
    description: parsed.description,
    invocation: { modelInvocable: true, userInvocable: true },
    provider: EMBEDDED_SKILL_PROVIDER,
    source: 'bundled',
    rank: 600,
    resourceBase: { kind: 'directory', path: dirname(file) },
    locator: file,
  }
  const provider = {
    name: EMBEDDED_SKILL_PROVIDER,
    list: () => Promise.resolve([candidate]),
    get: async (entry: Record<string, unknown>, options?: { signal?: AbortSignal }) => {
      const { rank: _rank, locator: _locator, ...summary } = entry
      const raw = await readFile(file, { encoding: 'utf8', signal: options?.signal })
      return { ...summary, content: parseSkill(raw).content }
    },
  }
  const dispose = registerProvider.call(registry, () => provider)
  return typeof dispose === 'function' ? (dispose as () => void) : () => {}
}

export function embeddedSkillFilePath(): string { return skillFilePath() }
