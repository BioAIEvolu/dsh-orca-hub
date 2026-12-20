import test from 'node:test'
import assert from 'node:assert/strict'
import { apply, attach } from '../src/index.ts'
import { createOrcaHub } from '../src/hub.ts'
import { registerDsBotPlugin, resolveDsBotPluginsService } from '../src/dsbot-plugin.ts'

const fakeSpawn = async () => ({ exitCode: 0, stdout: '{"ok":true,"result":{"runId":"run_live"}}', stderr: '' })
const base = { env: { PATH: '', ORCA_CLI_PATH: 'D:/fake/orca.exe' }, from: 'term_x', spawn: fakeSpawn }

test('apply registers dsh_orca_hub (bundle, unconditional single entry — W2319)', async () => {
  const registered: any[] = []
  const disposed: string[] = []
  const ctx = { tools: { register(tool: any) { registered.push(tool); return () => disposed.push(String(tool.name)) } } }
  const dispose = await apply(ctx, base as never)
  assert.equal(registered.length, 1)
  assert.equal(registered[0].name, 'dsh_orca_hub')
  const res = await registered[0].execute({ action: 'run-create', objective: 'goal' })
  assert.equal(res.ok, true)
  dispose()
  assert.deepEqual(disposed, ['dsh_orca_hub'])
})

test('W2319: a host that HAS the dsBotPlugins service still gets only the bundle tool (no plugin page entry)', async () => {
  const botPlugins: any[] = []
  const service = { defineBotPlugin: (s: any) => s, registerPlugin: (s: any) => { botPlugins.push(s); return () => {} } }
  const ctx = { tools: { register: () => () => {} }, get: (name: string) => (name === 'dsBotPlugins' ? service : undefined) }
  const { result } = await attach(ctx, { hub: createOrcaHub(base as never) } as never)
  assert.equal(result.dshTool, true)
  assert.equal('dsBotPlugin' in result, false, 'ApplyResult no longer carries dsBotPlugin (W2319 single entry)')
  assert.equal(botPlugins.length, 0, 'no plugin registered through dsBotPlugins')
})

test('W2319: a throwing dsBotPlugins property never breaks dsh_orca_hub registration', async () => {
  const registered: any[] = []
  const ctx = {
    get tools() { return { register: (tool: any) => { registered.push(tool); return () => {} } } },
    get dsBotPlugins() { throw new Error('service not injected') },
    get: (name: string) => undefined,
  }
  const { result } = await attach(ctx, { hub: createOrcaHub(base as never) } as never)
  assert.equal(registered.length, 1)
  assert.equal(registered[0]!.name, 'dsh_orca_hub')
  assert.equal(result.dshTool, true)
})

test('a host without ctx.get still registers dsh_orca_hub (bundle)', async () => {
  const registered: any[] = []
  const ctx = { tools: { register: (tool: any) => { registered.push(tool); return () => {} } } }
  const { result } = await attach(ctx, { hub: createOrcaHub(base as never) } as never)
  assert.equal(result.dshTool, true)
})

test('W2319: attach does NOT inject dsBotPlugins (single entry — no Cordis child fiber)', () => {
  let injected = false
  const host = { tools: { register: () => () => {} }, inject(_deps: string[], _cb: (s: any) => void) { injected = true } }
  const r = attach(host, { hub: createOrcaHub(base as never) } as never)
  void r
  assert.equal(injected, false, 'no dsBotPlugins injection after W2319')
})

test('apply throws when no tool registry is available', async () => {
  await assert.rejects(() => apply({} as never, {} as never), /ctx\.tools\.register/)
})

test('registerDsBotPlugin refuses a host without the plugin service (kept as optional bridge)', () => {
  assert.equal(resolveDsBotPluginsService({}), undefined)
  assert.throws(() => registerDsBotPlugin({}, {}), /unavailable/)
})

test('DS Bot mount registers dsh_orca_hub tool and single-hub prompt (optional bridge, not wired by apply)', async () => {
  const { createDsBotMount } = await import('../src/dsbot-plugin.ts')
  const tools: any[] = []
  const prompts: string[] = []
  const settle: Array<() => void> = []
  const host = { registerTool: (t: any) => { tools.push(t) }, addSystemPrompt: (p: string) => { prompts.push(p) }, onDispose: (fn: () => void) => { settle.push(fn) } }
  const handle = await createDsBotMount({ hubOptions: base as never })(host)
  assert.equal(tools.length, 1)
  assert.equal(tools[0].name, 'dsh_orca_hub')
  assert.equal(prompts.length, 1)
  assert.match(prompts[0], /single orchestrator/)
  assert.equal(settle.length, 1)
  const res = await tools[0].execute({ action: 'run-create', objective: 'g' })
  assert.equal(res.ok, true)
  assert.equal(typeof handle.dispose, 'function')
})

test('DS Bot mount requires host.registerTool', async () => {
  const { createDsBotMount } = await import('../src/dsbot-plugin.ts')
  await assert.rejects(() => createDsBotMount({ hubOptions: base as never })({}), /host\.registerTool/)
})
test('ctx.tools.register is invoked as a method so this.layers stays bound', async () => {
  const tools = {
    layers: ['x'],
    register(tool: any) { assert.equal(this, tools); return () => {} },
  }
  const { result } = await attach({ tools }, { hub: createOrcaHub(base as never) } as never)
  assert.equal(result.dshTool, true)
})

test('tool definitions use raw object JSON Schema with required action', async () => {
  const registered: any[] = []
  const ctx = { tools: { register: (tool: any) => { registered.push(tool); return () => {} } } }
  await attach(ctx, { hub: createOrcaHub(base as never) } as never)
  const tool = registered[0]
  assert.equal(tool.parameters.type, 'object')
  assert.equal(typeof tool.parameters.properties, 'object')
  assert.deepEqual(tool.parameters.required, ['action'])
  assert.equal(tool.output.schema.type, 'object')
  assert.equal(tool.output.schema.additionalProperties, undefined)
})

test('W2319: tool description carries the merged orchestration conventions', async () => {
  const registered: any[] = []
  const ctx = { tools: { register: (tool: any) => { registered.push(tool); return () => {} } } }
  await attach(ctx, { hub: createOrcaHub(base as never) } as never)
  const desc = String(registered[0].description)
  assert.match(desc, /single orchestrator/)
  assert.match(desc, /only after a human says yes/)
})
