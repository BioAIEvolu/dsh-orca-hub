/**
 * Exhaustive finite-state check for the return-affinity ownership model.
 * Owner can only be set by the run creator; reads never change it; only the
 * current owner can rebind to another session (recorded in the audit trail).
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { ReturnAffinity } from '../src/return-affinity.ts'

type Owner = 'none' | 'A' | 'B' | 'C'
type Op =
  | { kind: 'create'; who: 'A' | 'B' | 'C' }
  | { kind: 'read'; who: 'A' | 'B' | 'C' }
  | { kind: 'rebind'; who: 'A' | 'B' | 'C'; to: 'A' | 'B' | 'C' }

const WHO = ['A', 'B', 'C'] as const
const OPS: Op[] = []
for (const who of WHO) OPS.push({ kind: 'create', who })
for (const who of WHO) OPS.push({ kind: 'read', who })
for (const who of WHO) for (const to of WHO) if (who !== to) OPS.push({ kind: 'rebind', who, to })

function step(s: Owner, op: Op): Owner {
  if (op.kind === 'create') return s === 'none' ? op.who : s
  if (op.kind === 'read') return s
  return s === op.who ? op.to : s
}

test('return-affinity state machine exhaustive: only creator/owner transitions can change the owner', () => {
  let checked = 0
  let steals = 0
  const seq: Op[] = []
  const walk = (d: number): void => {
    const a = new ReturnAffinity(null)
    let model: Owner = 'none'
    for (const op of seq) {
      const prevModel: Owner = model
      if (op.kind === 'create') a.note(op.who, 'run-state')
      else if (op.kind === 'rebind') {
        const r = a.rebind('run-state', op.to, { actor: op.who })
        assert.equal(r.ok, String(model) === op.who, 'rebind accepted iff caller is current owner')
        if (r.ok && r.changed) assert.equal(r.from, model, 'from equals current owner')
      }
      model = step(model, op)
      assert.equal(a.forRun('run-state'), model === 'none' ? undefined : model, 'actual owner matches model')
      if (op.kind === 'rebind' && prevModel !== op.who && model !== prevModel) steals++
    }
    checked++
    if (d === 0) return
    for (const op of OPS) { seq.push(op); walk(d - 1); seq.pop() }
  }
  walk(4)
  assert.ok(checked > 20_000, 'explored many sequences, got ' + checked)
  assert.equal(steals, 0, 'no non-owner rebind ever changed the owner')
})

test('return-affinity state machine invariants: no read or repeat create can change a bound owner', () => {
  // Exhaust all states x all read/create operations.
  for (const owner of ['A', 'B', 'C'] as const) {
    for (const op of OPS) {
      if (op.kind === 'read') {
        const a = new ReturnAffinity(null); a.note(owner, 'r'); assert.equal(a.forRun('r'), owner); assert.equal(a.rebind('r', op.who, { actor: op.who }).ok, op.who === owner)
      }
      if (op.kind === 'create' && op.who !== owner) {
        const a = new ReturnAffinity(null); a.note(owner, 'r'); assert.equal(a.note(op.who, 'r'), false); assert.equal(a.forRun('r'), owner)
      }
    }
  }
})
