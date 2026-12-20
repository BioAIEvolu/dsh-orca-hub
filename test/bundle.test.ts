import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const bundle = resolve(process.cwd(), 'lib/index.mjs')
const enabled = existsSync(bundle)

test('built bundle exports apply/name/inject and registers dsh_orca_hub', { skip: !enabled }, async () => {
  const mod = await import(pathToFileURL(bundle).href)
  assert.equal(mod.name, 'dsh-orca-hub')
  assert.deepEqual(mod.inject, ['tools'])
  const registered: any[] = []
  const ctx = { tools: { register: (t: any) => { registered.push(t); return () => {} } } }
  const dispose = await mod.apply(ctx, { env: { PATH: '', ORCA_CLI_PATH: 'D:/fake/orca.exe' }, from: 'term_x', spawn: async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{"runId":"run_b"}}', stderr: '' }) })
  assert.equal(registered.length, 1)
  assert.equal(registered[0].name, 'dsh_orca_hub')
  const res = await registered[0].execute({ action: 'run-create', objective: 'g' })
  assert.equal(res.ok, true)
  assert.equal(res.data.runId, 'run_b')
  dispose()
})
