#!/usr/bin/env node
// One-click isolated Orca live test runner (F5 in workspace/orca-hub-status.md).
//
// Usage:
//   node scripts/live-e2e.mjs                 contract suite only (live-orca.test.ts)
//   node scripts/live-e2e.mjs --e2e           contract + E2E (live-e2e.test.ts spawns ONE real worker)
//   node scripts/live-e2e.mjs --agent claude  worker agent for --e2e (default codex)
//   node scripts/live-e2e.mjs --keep          keep the isolated profile dir for debugging
//   node scripts/live-e2e.mjs --port 18000    fixed serve port (default: Orca picks one)
//
// Isolation contract: ORCA_USER_DATA_PATH points at a fresh temp profile, so the
// user's default Orca profile is never read or written. Cleanup waits for serve to
// exit, then deletes the temp profile unless --keep is given.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { OrcaAdapter, resolveOrcaBinary } from '../src/orca-adapter.ts'

const args = process.argv.slice(2)
const flag = (name) => args.includes('--' + name)
const value = (name, fallback) => {
  const i = args.indexOf('--' + name)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const runE2E = flag('e2e')
const keep = flag('keep')
const agent = value('agent', 'codex')
const port = value('port', undefined)
let binary = process.env.ORCA_CLI_PATH || undefined
try {
  binary = resolveOrcaBinary({ binary, env: process.env })
} catch (error) {
  console.error('[live] Orca CLI not found: ' + error.message)
  process.exit(2)
}

// Agent runners (this script) can inherit a stripped environment without APPDATA,
  // which the Orca runtime needs for its metadata path. Synthesize Windows defaults.
const fixedEnv = {
  ...process.env,
  APPDATA: process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'),
  LOCALAPPDATA: process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'),
  USERPROFILE: process.env.USERPROFILE || homedir(),
  SystemDrive: process.env.SystemDrive || 'C:',
  ProgramData: process.env.ProgramData || join('C:', 'ProgramData'),
}
let exitCode = 1
let profile = ''
let serve = null

async function main() {
  let exitCode = 1
  try {
    // --project-root gives the headless runtime one workspace, so a coordinator
    // terminal can be created (terminal-create needs a worktree in headless mode).
    const serveArgs = ['serve', '--bind', '127.0.0.1', '--no-pairing', '--json', '--project-root', repoRoot]
    if (port) serveArgs.push('--port', port)
    serve = spawn(binary ?? 'orca', serveArgs, {
      cwd: profile,
      env: { ...fixedEnv, ORCA_USER_DATA_PATH: profile },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    serve.stdout.setEncoding('utf8')
    serve.stderr.setEncoding('utf8')
    let serveLog = ''
    let serveFailed = ''
    serve.stdout.on('data', (chunk) => { serveLog += chunk })
    serve.stderr.on('data', (chunk) => { serveLog += chunk })
    serve.on('error', (error) => { serveFailed = error.message })

    const runtimeJson = join(profile, 'orca-runtime.json')
    const deadline = Date.now() + 60_000
    while (!existsSync(runtimeJson)) {
      if (serveFailed) throw new Error('orca serve failed to start: ' + serveFailed + '\n' + serveLog.slice(-1200))
      if (serve.exitCode !== null) throw new Error('orca serve exited early:\n' + serveLog.slice(-1200))
      if (Date.now() > deadline) throw new Error('orca serve did not produce orca-runtime.json within 60s:\n' + serveLog.slice(-1200))
      await new Promise((r) => setTimeout(r, 500))
    }
    console.log('[live] runtime ready: ' + runtimeJson)

    const adapter = new OrcaAdapter({
      binary,
      env: { ...process.env, ORCA_USER_DATA_PATH: profile },
      timeoutMs: 30_000,
    })
    let from
    try {
      from = await adapter.ensureSender()
    } catch (error) {
      // Known headless gap: a fresh isolated runtime has no registered project/workspace,
      // so terminal-create has nothing to attach to. Registering one is an Orca-side step
      // (desktop project import or setup-existing-folder with a matching project identity).
      console.error('[live] coordinator terminal bootstrap failed: ' + (error instanceof Error ? error.message : String(error)))
      console.error('[live] the tests below were NOT run. Bootstrap a test workspace once (desktop import or orca project setup-existing-folder with a matching project identity), then re-run this script.')
      process.exitCode = 3
      return
    }
    console.log('[live] coordinator handle: ' + from)

    const tests = ['test/live-orca.test.ts']
    if (runE2E) tests.push('test/live-e2e.test.ts')
    console.log('[live] node --test ' + tests.join(' '))
    const child = spawn(process.execPath, ['--test', ...tests], {
      cwd: repoRoot,
      env: {
        ...process.env,
        ORCA_LIVE_TEST: '1',
        ORCA_TEST_PROFILE: profile,
        ORCA_TEST_FROM: from,
        ORCA_CLI_PATH: binary ?? '',
        ORCA_TEST_AGENT: agent,
        ORCA_USER_DATA_PATH: profile,
      },
      stdio: 'inherit',
      windowsHide: true,
    })
    exitCode = await new Promise((resolveCode) => child.on('close', resolveCode))
    console.log('[live] test exit=' + exitCode)
  } finally {
    if (serve) {
      // Give serve a moment to exit so the temp profile dir is not locked (EPERM on Windows).
      await new Promise((done) => {
        const timer = setTimeout(done, 4000)
        try {
          serve.on('close', () => { clearTimeout(timer); done() })
          serve.kill()
        } catch { clearTimeout(timer); done() }
      })
    }
    if (keep) {
      console.log('[live] --keep: profile left at ' + profile)
    } else {
      try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
        console.log('[live] isolated profile removed')
      } catch (error) {
        console.warn('[live] profile cleanup failed (left in place): ' + profile + ' (' + error.message + ')')
      }
    }
  }
}

try {
  await main()
} catch (error) {
  console.error('[live] ' + (error instanceof Error ? error.message : String(error)))
  process.exitCode = 1
}
