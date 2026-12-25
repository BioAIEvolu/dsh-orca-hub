#!/usr/bin/env node
// Deterministic dsh-orca-hub worker end-to-end evidence checker.
// Usage: node --experimental-strip-types scripts/worker-e2e-verify.mjs <evidence.json> [--json]
import { readFileSync } from 'node:fs'
import { evaluateWorkerE2e } from '../src/worker-e2e-verify.ts'

const args = process.argv.slice(2)
const json = args.includes('--json')
const file = args.find((a) => !a.startsWith('--'))
if (!file) {
  console.error('usage: node --experimental-strip-types scripts/worker-e2e-verify.mjs <evidence.json> [--json]')
  process.exit(2)
}
let snapshot
try { snapshot = JSON.parse(readFileSync(file, 'utf8')) }
catch (error) { console.error('cannot read evidence JSON: ' + (error instanceof Error ? error.message : String(error))); process.exit(2) }
const result = evaluateWorkerE2e(snapshot)
if (json) console.log(JSON.stringify(result, null, 2))
else for (const c of result.checks) console.log((c.ok ? 'PASS ' : 'FAIL ') + c.id + ' — ' + c.detail)
console.log(result.ok ? 'WORKER E2E VERIFY: PASS' : 'WORKER E2E VERIFY: FAIL')
process.exit(result.ok ? 0 : 1)
