import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
let failures = 0
function fail(message) { console.error('LINT FAIL: ' + message); failures++ }

const srcFiles = []
function walk(dir) {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    if (name.name === 'node_modules' || name.name === 'lib' || name.name === '.git') continue
    const p = join(dir, name.name)
    if (name.isDirectory()) walk(p)
    else if (name.name.endsWith('.ts') || name.name.endsWith('.mjs') || name.name.endsWith('.js')) srcFiles.push(p)
  }
}
walk(join(root, 'src'))
// scripts are tooling, not shipped runtime code; check only src/ for forbidden patterns.

for (const file of srcFiles) {
  const text = readFileSync(file, 'utf8')
  if (text.includes('\t')) fail(file + ' contains a tab character')
  if (/[ \t]+$/m.test(text)) fail(file + ' contains trailing whitespace')
  if (!text.endsWith('\n')) fail(file + ' should end with newline')
  // Simplicity budget: source modules stay below 800 lines.
  const lines = text.split('\n').length
  if (lines > 800) fail(file + ' has ' + lines + ' lines (>800)')
}

const index = readFileSync(join(root, 'src', 'index.ts'), 'utf8')
if (!index.includes("export const name = 'dsh-orca-hub'")) fail('index.ts missing name export')
if (!index.includes("export const inject = ['tools']")) fail('index.ts missing tools inject')

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
for (const field of ['name', 'version', 'type', 'main', 'dsh']) {
  if (!(field in pkg)) fail('package.json missing ' + field)
}
if (pkg.name !== 'dsh-orca-hub') fail('package.json name mismatch')

// W2110: locate the ORCA_VERBS declaration across all source files (the adapter
// was split once already; a third file must not blind this gate) and scan EVERY
// source file for call sites. Digits allowed — verbs may carry them.
const adapter = srcFiles.map((f) => readFileSync(f, 'utf8')).find((t) => t.includes('export const ORCA_VERBS'))
if (adapter === undefined) fail('no source file declares ORCA_VERBS')
// W2105: the verb whitelist is the ORCA_VERBS declaration itself — a second
// hand-copied list drifted the moment verbs were added (22 -> 55). Parse the
// declaration so the gate can never disagree with the code it gates.
const verbsBlock = adapter.match(/export const ORCA_VERBS = \{([\s\S]*?)\} as const/)
if (!verbsBlock) fail('orca-adapter.ts is missing the ORCA_VERBS declaration')
// Keys appear both quoted ('terminal-list':) and bare (status:) — match either.
// W2108: strip comments first and anchor keys to the two-space top-level
// indentation — otherwise a comment line like "// 'ghost-verb': {" or a nested
// object key could smuggle an undeclared verb past this gate (L6 attack sample).
const blockText = verbsBlock ? verbsBlock[1].replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '') : ''
const allowedVerbs = verbsBlock ? new Set([...blockText.matchAll(/^ {2}'?([a-z0-9-]+)'?\s*:/gm)].map((m) => m[1])) : new Set()
if (allowedVerbs.size === 0) fail('ORCA_VERBS declaration parsed to an empty verb set')
for (const file of srcFiles) {
  const text = readFileSync(file, 'utf8')
  for (const m of text.matchAll(/\.call\('([a-z0-9-]+)'/g)) {
    if (!allowedVerbs.has(m[1])) fail(file + ' calls unknown verb ' + m[1] + ' (declare it in ORCA_VERBS)')
  }
}

const forbidden = [/\bgh pr merge\b/, /\bgit push\b/, /merge queue/i]
for (const file of srcFiles) {
  const text = readFileSync(file, 'utf8')
  for (const re of forbidden) if (re.test(text)) fail(file + ' contains forbidden external write pattern ' + re)
}

if (failures === 0) console.log('LINT PASS: ' + srcFiles.length + ' source files checked')
process.exitCode = failures === 0 ? 0 : 1
