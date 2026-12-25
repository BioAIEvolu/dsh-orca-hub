# Embedded skill: dsh-orca-hub-verification

`skills/dsh-orca-hub-verification/SKILL.md` is dsh-orca-hub's own bundled
verification guide (15 numbered items, aligned with the 0.2.5 worker-session lookup and
externalEvents implementation; its evaluator exposes 10 check ids).

The plugin registers it through the DSH skill registry when a skills service is
present: `src/embedded-skill.ts` calls `ctx.get('skills').registerProvider`
(source `bundled`, rank 600, provider `dsh-orca-hub`, skill name
`dsh-orca-hub-verification`). The plugin's static `inject` stays `['tools']`;
hosts without a skill registry still load the plugin unchanged.

## Evidence checker

`node --experimental-strip-types scripts/worker-e2e-verify.mjs <evidence.json>`
evaluates the scriptable checkpoints and exits 0 only when all pass. Feed it:

```json
{
  "expected": { "runId": "run_demo_01", "dispatchId": "ctx_demo_01", "workerSessionId": "uuid-demo-01" },
  "events": [ /* rows read from external-events.jsonl */ ],
  "agentListOrcaSessionId": "uuid-demo-01",
  "affinity": { "workers": { "run_demo_01": "uuid-demo-01" } },
  "liveExternalSessions": ["uuid-demo-01"],
  "cleanup": { "externalSessions": 0, "eventRows": 0, "worktreeExists": false, "branchExists": false, "terminalExists": false }
}
```

Checks: worker-result/worker-stopped carry a valid workerSessionId equal to the
independent agent list value; affinity.workers[runId] matches; an Agent Office
live external session exists and equals it; cleanup readings are back to 0
(externalSessions/eventRows, no worktree/branch/terminal leftovers); no
worker-failed; event order is worker-started -> worker-result -> worker-stopped.

The SKILL.md「实战补遗（2026-12-25）」section records the worker-wait timeoutMs/maxWaitMs alias and the attention:["input"] early-return behavior.
