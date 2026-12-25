import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { EMBEDDED_SKILL_NAME, EMBEDDED_SKILL_PROVIDER, embeddedSkillFilePath, registerEmbeddedSkill } from '../src/embedded-skill.ts'

test('embedded skill: SKILL.md is valid and contains the 15 numbered checks', () => {
  const file = embeddedSkillFilePath()
  const text = readFileSync(file, 'utf8')
  assert.match(text, /^---\nname: dsh-orca-hub-verification\ndescription: .+\n---\n/)
  assert.equal(EMBEDDED_SKILL_NAME, 'dsh-orca-hub-verification')
  const numbers = [...text.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]))
  assert.deepEqual(numbers, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
  assert.ok(text.includes('worker-result'))
  assert.ok(text.includes('workerSessionId'))
  assert.equal(/[A-Za-z]:\\/.test(text), false, 'no local drive path')
  assert.equal(/\bW\d{2,}\b/.test(text), false, 'no internal W id')
})

test('embedded skill: registerEmbeddedSkill registers a bundled candidate and loads content', async () => {
  let provider: any
  const registry = { registerProvider(create: () => unknown) { provider = create(); return () => {} } }
  const dispose = registerEmbeddedSkill({ get: (name) => name === 'skills' ? registry : undefined })
  assert.equal(typeof dispose, 'function')
  const list = await provider.list()
  assert.equal(list.length, 1)
  assert.equal(list[0].name, EMBEDDED_SKILL_NAME)
  assert.equal(list[0].provider, EMBEDDED_SKILL_PROVIDER)
  assert.equal(list[0].source, 'bundled')
  assert.equal(list[0].rank, 600)
  assert.equal(list[0].resourceBase.kind, 'directory')
  assert.equal(list[0].resourceBase.path, dirname(embeddedSkillFilePath()))
  const loaded = await provider.get(list[0], {})
  assert.ok(loaded.content.includes('worker-result'))
  assert.ok(!loaded.content.startsWith('---'))
  assert.equal(registerEmbeddedSkill({}), undefined)
  assert.equal(registerEmbeddedSkill({ get: () => undefined }), undefined)
})
