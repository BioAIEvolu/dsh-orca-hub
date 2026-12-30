<div align="center">

# 🔗 dsh-orca-hub

**A DS Bot ⇄ Orca multi-agent orchestration hub for DeepSeek Harness**

[![GitHub stars](https://img.shields.io/github/stars/BioAIEvolu/dsh-orca-hub?style=social)](https://github.com/BioAIEvolu/dsh-orca-hub/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/BioAIEvolu/dsh-orca-hub?style=social)](https://github.com/BioAIEvolu/dsh-orca-hub/network/members)
[![Issues](https://img.shields.io/github/issues/BioAIEvolu/dsh-orca-hub?style=flat-square)](https://github.com/BioAIEvolu/dsh-orca-hub/issues)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![DSH](https://img.shields.io/badge/DeepSeek%20Harness-0.2.2--rc.5-blue)](https://github.com/deepseek-ai/deepseek-harness)
[![Release](https://img.shields.io/badge/release-0.2.9-blue)](https://github.com/BioAIEvolu/dsh-orca-hub/releases/tag/v0.2.9)
[![中文](https://img.shields.io/badge/docs-中文-red)](README.md)

![dsh-orca-hub](docs/images/en/banner.png)

<p align="center">
  <a href="https://github.com/BioAIEvolu/dsh-orca-hub/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/BioAIEvolu/dsh-orca-hub?style=for-the-badge&logo=github&label=Star&color=4B67B4&labelColor=2B3245"></a>&emsp;<a href="https://github.com/BioAIEvolu/dsh-orca-hub/fork"><img alt="Fork the repo" src="https://img.shields.io/badge/Fork-the%20repo-4B67B4?style=for-the-badge&logo=github&labelColor=2B3245"></a>&emsp;<a href="https://github.com/BioAIEvolu/dsh-orca-hub/issues"><img alt="Open an issue" src="https://img.shields.io/badge/Issues-Say%20hello-4B67B4?style=for-the-badge&logo=github&labelColor=2B3245"></a>&emsp;<a href="https://github.com/BioAIEvolu/dsh-orca-hub/pulls"><img alt="Open a pull request" src="https://img.shields.io/badge/PRs-Welcome-4B67B4?style=for-the-badge&logo=github&labelColor=2B3245"></a>
</p>

<sub>DS Bot thinks, Orca runs.</sub>

</div>

---

## What it does for you

Orchestrating agents in DS Bot is the easy half. The messy half is execution: where workers run, how branches stay isolated, what stage each one reached, and who signs off at risky moments. dsh-orca-hub wraps [Orca](https://github.com/stablyai/orca)'s execution layer into a single tool — `dsh_orca_hub`, 453 actions — so DS Bot can drive it directly.

### Split work across agents, each in a clean worktree

Create a run, break it into tasks, and give Codex, Claude Code, Kimi Code, or DSH its own worktree. Your main checkout stays clean. Check progress anytime; stop or release workers that go sideways.

![Architecture and isolated execution](docs/images/en/architecture.png)

### Humans call the shots at key gates — not the agent

Merging code or opening a PR is your call, not the model's. `gate-create` pauses at a decision point; after reviewing the diff and output, you use `gate-resolve` to approve or send it back. The plugin itself never touches GitHub writes: no pushes, no PRs opened, no PRs merged.

![Human decision gates](docs/images/en/decision-gate.png)

### One entry point for everything Orca can do

Orchestration is just the start. Terminals, agent sessions, repos and projects, Linear, Jira, Google (Gmail / Calendar / Drive / Docs / Sheets / Contacts), Slack, Android Emulator, the embedded browser, and desktop automation all go through the same `dsh_orca_hub` call — no separate bridge per service.

![Capability map](docs/images/en/capabilities.png)

### Fail closed instead of pretending success

It only uses ids that Orca actually returned via `--json`, never invented ones. Non-zero exit, empty stdout, invalid JSON, or `ok:false` all come back as structured errors. Destructive actions require an explicit `confirm:true`, and writes go into an audit ledger.

![Fail-closed branches](docs/images/en/fail-closed.png)

---

## Up and running in three minutes

**Prerequisites**: [Orca](https://github.com/stablyai/orca) installed and running (`orca` on PATH, or `ORCA_CLI_PATH` set); DSH `0.2.2-rc.5+`.

**Current version**: **v0.2.9** (coordinator terminal liveness fix: auto-sender adopts only a connected/live `DS Bot Orca Hub` terminal and reports an explicit error for multiple live terminals or only exited ones; with a hub-created Run, native Bot Home Chat replies return to DS Bot through the existing watcher; 453 `action`s).

**Install** (pick one):

| Method | Command / where |
|---|---|
| Plugin market | DSH Settings → Plugins → Market, search `dsh-orca-hub` |
| GitHub | `dsh plugin --profile desktop add github:BioAIEvolu/dsh-orca-hub` |
| npm | `dsh plugin --profile desktop add dsh-orca-hub` |

Restart DSH Desktop after installing and `dsh_orca_hub` is ready in your session.

**First calls**: hand it an objective, take the runId, split a task, and start a worker:

```json
{ "action": "run-create", "objective": "Complete the login page regression tests" }
```

```json
{ "action": "task-create", "runId": "<runId>", "title": "Add tests", "spec": "Cover failed-login and retry branches" }
```

```json
{ "action": "worker-start", "taskId": "<taskId>", "agent": "codex", "worktree": "new-top-level" }
```

Responses look like `{ "ok": true, "action": "run-create", "data": { … } }`, or `{ "ok": false, "error": { … } }` on failure.

![Typical run loop](docs/images/en/workflow.png)

---

## One tool, 453 actions

Pick the verb with `action`; everything else is parameters. The 453 actions fall into 14 groups:

| Group | Count | Representative actions |
|---|---:|---|
| Platform / system | 147 | `environment-add` · `automations-create` · `serve-service-install` · `plugin-install` · `skills-install` · `bot-tools-add` · `claude-teams` |
| Embedded browser | 65 | `browser-snapshot` · `browser-click` · `browser-type` · `browser-tab-*` · `eval` · `exec` |
| Google | 39 | `gmail-*` · `calendar-*` · `drive-*` · `docs-*` · `sheets-*` · `contacts-find` |
| Orchestration core | 35 | `run-create` · `task-create` · `worker-start` · `worker-wait` · `gate-create` · `gate-resolve` · `approve` |
| Linear | 34 | `linear-issue` · `linear-search` · `linear-create` · `linear-save-issue` · `linear-comment-*` |
| Jira | 21 | `jira-issue` · `jira-search` · `jira-create` · `jira-status-set` · `jira-comment-*` |
| Repo / project / file | 19 | `repo-list` · `repo-add` · `project-list` · `file-diff` · `workspace-cleanup-run` |
| Agent sessions | 13 | `agent-installed` · `agent-models` · `agent-launch` · `agent-list` · `agent-send` · `agent-wait` |
| Terminal | 13 | `terminal-list` · `terminal-create` · `terminal-send` · `terminal-wait` · `terminal-daemon-restart` |
| Android Emulator | 16 | `emulator-launch` · `emulator-ax` · `emulator-tap` · `emulator-type` · `emulator-logcat` |
| Desktop automation | 16 | `computer-click` · `computer-type` · `computer-key` · `computer-wait` · `computer-permissions` |
| Other | 15 | `return-pending` · `return-rebind` · `window-list` · `diagnostics-memory` · `mcp-list` · `ports` |
| Slack | 12 | `slack-post` · `slack-read` · `slack-find` · `slack-edit` · `slack-react` |
| Worktree | 8 | `worktree-list` · `worktree-create` · `worktree-rm` · `worktree-activate` · `worktree-current` |

> Group counts come from the actual `HUB_ACTIONS` list and sum to 453. Which parameter keys each action reads is defined in `src/tools-action-keys.ts`; passing a key an action doesn't read fails explicitly with `<action> does not read: …` rather than being silently dropped.

A few practical notes:

- **Collaboration verbs**: `send`, `reply`, `ask`, `check`, `deny`, and `dispatch` pass an explicit coordinator identity (`--from`). If none is set on this machine, `autoSender` (on by default) creates a coordinator terminal named `DS Bot Orca Hub` when none exists; before reuse it accepts only connected/live terminals and fails explicitly when matching terminals are all non-live or multiple are live — it never selects an exited terminal.
- **Selector resolution**: `gate-list`, `task-list`, and `inbox` resolve the workspace via `cwd` (or `ORCA_CWD`) when `runId` is omitted. If several workspaces match, they return `selector_ambiguous` instead of guessing.
- **T3D operations & plugin management**: scheduled automations (`automations-create`, requires `confirm:true`), plugin install/update (`plugin-install` · `plugin-update`), skill installs (`skills-install`), and bot tool management (`bot-tools-add`).
- **Wait limits**: `ask`, `check`, and `terminal-wait` block for at most ~10 minutes, and `worker-wait` up to 300 seconds (`timeoutMs` and `maxWaitMs` are aliases). Pass `timeoutMs` to shorten. When a worker asks a question during worker-wait, `attention: ["input"]` returns early (`wait.reason:"attention"`); read the question with `worker-read` and `reply`. Multiple worker-wait calls in one run_code can run concurrently with Promise.all (only worker-wait is marked isConcurrencySafe); multi-worker worker-result attribution uses payload.dispatchId and workers[runId] may be string[].

---

## How it works

Four layers, each with a single job:

1. **DS Bot**: makes orchestration decisions and calls `dsh_orca_hub` with structured arguments — it never builds Orca CLI commands by hand.
2. **dsh-orca-hub (this plugin)**: routes actions, enforces per-action parameter allowlists, checks `confirm:true`, records the ledger, and calls `orca --json` through one `OrcaAdapter` (`shell:false`).
3. **Orca**: does the real work — Run / Task / Dispatch / Gate / Worktree / Terminal / Agent sessions, plus browser, desktop, Linear, Slack, and other integrations.
4. **Workers**: Codex, Claude Code, Kimi Code, DSH, and other agents running in their own isolated worktrees.

**Single hub, on purpose**: the plugin never spins up a second set of Bots, memory, or schedulers, and it doesn't turn on Orca's native bot auto-dispatch. DS Bot decides what to do; Orca and its workers get it done.

---

## Message return and direct wake

When an Orca worker finishes, its delivery comes back to the session that started it **out of the box — no extra script, port, or manual `schedule_script` setup**.

- **Default flow (collect, record, wake in-process)**: the message-return watcher is on by default (`messageReturn.enabled` defaults to `true`), collecting worker deliveries into the `return-pending` ledger. The built-in deliverer is on by default as well (`messageReturn.wake` defaults to `true` when no explicit `onDelivery` is set): inside the plugin process it resolves the target session by run affinity and hands the delivery to the DSH host API `agent.followup` (falling back to `agent.send` / `inbox.enqueue`) to wake that session — in-process host APIs, with no extra subprocess or polling loop.
- **Config switches**:
  - `messageReturn.enabled: false`: turns message return off entirely (no ledger, no watcher, no wake).
  - `messageReturn.wake: false`: the watcher and ledger keep working, but deliveries are **only recorded, not woken** (ledger-only; reconcile them with the `return-pending` action).
  - **Explicit `onDelivery` wins**: if you provide a custom `messageReturn.onDelivery` function (programmatic config), it is used first and the built-in wake steps aside.
- **Session affinity (which session gets woken)**: only the session that successfully called `run-create` establishes the binding: when `run-create` returns a `runId`, the caller's `sessionId` from the execution context (`exec.agent`) becomes that run's wake target. **No other action (`run-show` / `run-list` / `status` reads or non-creating calls) writes affinity** — another session's `run-show` on the same `runId` cannot steal it and the original owner still receives.
  - **Creator only**: a `runId`'s wake target belongs only to the session that created it; later calls from other sessions or duplicate calls never overwrite it.
  - **No guessing without affinity**: there is no `lastCaller` fallback. Unknown `runId`, missing `runId`, or runs never seen in a tool call **only get recorded in the ledger, never woken** — deliveries never go to an unrelated session.
  - **Persistence and debounce**: affinity and wake-dedup state live in `return-affinity.json` next to `statePath` (memory-only when `statePath` is unset). Writes happen only when state changes, debounced by 300ms to coalesce bursts, with a fallback flush on normal process exit; a failed write keeps in-memory state intact and never clobbers the previous file on disk.
- **Failure handling and idempotency**:
  - **Wake failure stays pending**: if no session agent can be resolved or enqueueing (`followup`) throws, the ledger record stays `pending` (`markFailed`) so `return-pending` can list and reconcile it — deliveries are not lost.
  - **Idempotent retries (same requestId never wakes twice)**: first skips records already marked `delivered` in the ledger; then tracks a `woken` set keyed by ledger `requestId` (`runtimeId/runId/deliveryId`) — re-delivering the same delivery never enqueues a second `followup`, even if its ledger entry was reset to `pending`.
  - **Flush failure logs only, never re-wakes**: once a message is enqueued via `followup`, delivery counts as successful. If the subsequent host session `flush` returns `false` or throws, only a `return.wake.flush-false` log line is emitted while `woken` and ledger `delivered` are still recorded — it stays out of `pending` and is not retried into the inbox.
- **Known limits**:
  - Bounded caches: the `woken` dedup set is capped at **500** entries (FIFO eviction of oldest keys; a very old delivery evicted from both `woken` and the ledger could theoretically wake again); `runs` affinity is capped at 200 entries.
  - **Explicit rebind (`return-rebind`)**: the current owner may call the `dsh_orca_hub` action `return-rebind` (`runId`, `toSessionId`, `confirm:true`, optional `reason`) to transfer the run's wake target to another session; non-owners are refused with `policy`. Every successful transfer is recorded in the `rebinds` audit trail in `return-affinity.json` (`at` / `runId` / `from` / `to` / `actor` / `reason`); the new owner receives afterwards.
  - **Verification scope**: this flow has passed unit tests and independent verification against an isolated mock host matching kernel contracts, but has **not yet been run end-to-end with a real Orca watcher (`peek → deliver → consume`) in a live DSH host**.

---

## External event stream and worker session lookup

New in 0.2.5. If you run an external board such as Agent Office, or your own progress script, you usually just want three answers: did a worker start, did its result come back, and did it stop — plus which Orca worker session belongs to a given run. Pulling the entire team snapshot over and over is heavy. Reading one local JSONL event file is enough.

![External event stream and worker session lookup](docs/images/en/external-events.svg)

> Boundary in one line: both features are internal runtime additions. **They add no new `action` and change no parameter allowlists on the existing actions.** Events are written only to a local JSONL file; nothing is sent to any external endpoint.

### External event stream (`externalEvents`, off by default)

Nothing is written by default. A line is written only when `externalEvents.enabled` is explicitly `true` and a target file path resolves; otherwise no file or directory is created. By default the file is `external-events.jsonl` inside the directory of `statePath` (sitting next to the default `state.json`), and you can point `externalEvents.filePath` somewhere else. If you set `statePath` explicitly to `null` (memory-only mode), you must also provide `filePath` for the stream to turn on.

Enable it in the plugin `config`:

```yaml
externalEvents:
  enabled: true
  # Optional: custom output path; defaults to the statePath directory
  # filePath: /path/to/external-events.jsonl
```

The file is JSONL — one standalone JSON object per line, ready for `tail -f` or line-by-line reading. Four event types are emitted today:

| `type` | When it is written | When it is not / dedup rule |
|---|---|---|
| `worker-started` | After `worker-start` succeeds in Orca, carrying the real `dispatchId` | Never on a failed start; one `dispatchId` is written once (dedup key `worker-started:<dispatchId>`) |
| `worker-result` | When message return actually observes a real `worker_done` delivery | Independent of whether DS Bot wake succeeds — the observed result stands even if wake fails below; deduped by ledger `requestId` |
| `worker-stopped` | Only after `worker-stop` or `worker-release` **actually succeeds** (never reported optimistically) | `detail.action` is `stop` or `release` to tell them apart; deduped by `dispatchId + action` |
| `worker-failed` | When a `worker-start`, `worker-stop`, or `worker-release` call throws | `detail.phase` is `worker-start` / `worker-stop` / `worker-release` with `detail.errorCode`; not deduped like successes, so each failed attempt is recorded |

Each record stays small: `source` is always `orca-hub`, plus `type`, `at` (ISO-8601 timestamp), and optional `runId`, `dispatchId`, `workerSessionId`, `callerSessionId` (the DS Bot session that called the hub), `subject` (up to 160 characters), and `detail` (strings, numbers, and booleans only, with strings capped at 200 characters). Absent values are omitted from the JSON rather than written as `undefined`. Note that `worker-failed` omits `workerSessionId`, and a `worker-failed` at `worker-start` omits `dispatchId` because no worker dispatch was created.

Here is one `worker-started` line and one `worker-result` line (placeholder values, not real identifiers):

```json
{ "source": "orca-hub", "type": "worker-started", "at": "2026-12-25T02:30:00.000Z", "runId": "run_demo_01", "dispatchId": "dispatch_demo_01", "workerSessionId": "ws_demo_01", "callerSessionId": "caller_demo_01", "subject": "demo worker", "detail": { "agent": "codex", "state": "ready" } }
{ "source": "orca-hub", "type": "worker-result", "at": "2026-12-25T02:35:00.000Z", "runId": "run_demo_01", "dispatchId": "dispatch_demo_01", "workerSessionId": "ws_demo_01", "callerSessionId": "caller_demo_01", "subject": "task finished", "detail": { "deliveryType": "worker_done" } }
```

**Why this will not leak context or slow down runs**:

- **Metadata only, no task content**: worker prompts, task bodies, commands, local file paths, and credentials are never written. Records pass through `redactDeep`, so token-shaped strings inside `subject` are scrubbed too; a `workerSessionId` that looks like a `term_`, `terminal:`, `dispatch:`, or `run:` handle is dropped rather than treated as a session id.
- **Write failures never break orchestration**: `append` catches every internal error and never throws outward. A failed disk write returns `false` and **does not consume** the dedup key, so a later retry can still write it.
- **Bounded memory**: the in-memory dedup set holds at most **2000** keys; the `dispatchId ↔ runId` lookup maps hold at most **500** entries each, evicting oldest first.

### Worker session lookup (resolving the worker session id)

On recent Orca versions (such as 1.4.321), `worker-start` and `worker-show` responses often omit `orca_session_id`. The id shows up in `agent list` under `orcaSessionId`, while `terminal list` maps the `term_...` handle from a worker start result to a specific `tabId` and `leafId`.

0.2.5 resolves the session id in this order:

1. **Direct value first**: if the `worker-start` result already carries a valid session id (recognizing keys such as `orca_session_id` / `orcaSessionId`, while **refusing `term_` terminal handles**), it is used immediately and saved to affinity. This works even when `externalEvents` is off.
2. **Exact-match lookup (when `externalEvents.enabled` is `true`)**: if the result has no session id but has a valid `term_` handle, matching joins three exact keys: terminal handle → the `tabId:leafId` (`paneKey`) of its `terminal list` row → the `agent list` row with the same `paneKey` whose `kind` is `terminal`, checking that `worktreeId` and `agent` also agree. **Any missing row, duplicate match, or worktree/agent mismatch counts as unmatched** — the field is left out rather than guessed from a folder name or timing.
3. **One immediate check, then background retries**: start does one immediate lookup before returning. If that misses, retries continue in the background (default interval **3000 ms**, at most **120 attempts**). Every timer is `unref()`-ed, so **it never blocks `worker-start` on a human approval prompt and never keeps the process alive**. Timers are cancelled immediately when the worker is stopped or released.
4. **Persistence and linkage**: resolved `runId → workerSessionId` pairs are written into a new `workers` field in `return-affinity.json` (capped at **200** entries, debounce-flushed only on change, and reloaded on restart). Lookups check `dispatchId` first and fall back to `runId` affinity.

One detail worth knowing: if the background lookup has not finished yet at the moment the `worker-started` line is written, that line omits `workerSessionId` (**already-written JSONL lines are never rewritten**). Once resolved, subsequent events such as `worker-result` include it.

---

## Configuration

It works out of the box. To customize, pass options to `apply(ctx, config)` or set the matching environment variables:

<details>
<summary><b>Show all options (environment variables and defaults)</b></summary>

| Option | Env var | Default | Description |
|---|---|---|---|
| `binary` | `ORCA_CLI_PATH` | auto-resolved | Path to Orca CLI (source dir, PATH, or default Windows install) |
| `from` | `ORCA_TERMINAL_HANDLE` | auto | Coordinator terminal handle used as `--from` on sender actions |
| `autoSender` | — | `true` | When `from` is missing, reuse only a connected/live coordinator terminal titled `DS Bot Orca Hub`; create one only if no matching terminal exists; fail explicitly when matching terminals are all non-live or multiple are live; `false` fails with `no-sender` |
| `cwd` | `ORCA_CWD` | process cwd | Working directory for Orca CLI; selector actions without `runId` resolve workspaces from it |
| `agent` | — | — | Default agent id for `worker-start` |
| `setup` | — | — | `run` / `skip` / `inherit` |
| `timeoutMs` | — | `120000` | Per-call Orca CLI timeout in ms |
| `dryRun` | — | `false` | Record argv without spawning (debugging) |
| `statePath` | `ORCA_HUB_STATE_PATH` | `~/.dsh/orca-hub/state.json` | Run-binding persistence path; `null` keeps state in memory only |
| `journalMax` | — | `200` | Ledger ring-buffer size |
| `onEvent` / `onLedger` | — | — | Callbacks after successful Orca calls (event / ledger) |
| `messageReturn.enabled` | — | `true` | Message-return master switch; on by default (watcher records into the ledger + built-in direct wake, silently backs off when Orca is unavailable); set `false` to disable entirely |
| `messageReturn.wake` | — | `true` | Built-in in-process direct wake (`agent.followup`); applies when no explicit `onDelivery` is set; `false` falls back to record-only (ledger-only) |
| `messageReturn.onDelivery` | — | — | Custom delivery callback (programmatic config only; functions cannot be expressed in YAML); when set, takes precedence over built-in `wake` |
| `externalEvents.enabled` | — | `false` | External JSONL stream switch; off by default (no file, no directory), set `true` to write (see section above) |
| `externalEvents.filePath` | — | `external-events.jsonl` next to `statePath` | Custom output path; required when `statePath` is `null` |
| `workerSessionLookup.intervalMs` | — | `3000` | Background worker session lookup interval (ms); used only when `externalEvents` is on and start result omitted session id |
| `workerSessionLookup.maxAttempts` | — | `120` | Maximum background attempts for worker session lookup; stops automatically at the budget |

Other `messageReturn` fields (`runs`, `onReturnState`, `ledgerFilePath`, `watcher`, …) are documented in `src/index.ts`. See [Message return and direct wake](#message-return-and-direct-wake) for delivery behavior, affinity rules, failure handling, and known limits, and [External event stream and worker session lookup](#external-event-stream-and-worker-session-lookup) for the event stream and lookup rules.

</details>

---

## Security model

The scariest thing an automation plugin can do is act silently on your behalf. The rules here are strict:

- **Never invents ids**: only forwards ids returned by Orca `--json`; non-zero exit, empty stdout, non-JSON, or `ok:false` always produce structured errors.
- **Single exit point**: every Orca call goes through `OrcaAdapter` with `shell:false` (no shell string interpolation); sender `--from` is added only on verbs that need identity.
- **Destructive actions need confirmation**: `reset`, `worktree-rm --force`, `terminal-close --all`, `project-setup-delete --force`, `environment-rm`, and similar verbs require `confirm:true`; writes are ledgered.
- **No GitHub writes**: never pushes, creates, updates, or merges PRs. PRs are decided by humans.
- **Dialog actions need care**: `browser-dialog-accept` and desktop dialog responses confirm the current dialog for you. `confirm:true` only means "you are allowed to run this", not "this dialog is safe" — read it first.

---

## Embedded skill: dsh-orca-hub-verification

The package bundles `skills/dsh-orca-hub-verification/SKILL.md`, dsh-orca-hub's own worker end-to-end verification guide (15 numbered items: hot reload, workerSessionId backfill, isolated tests, cleanup and decision checks). It is registered as a bundled skill through the DSH skill registry when the host provides one (provider `dsh-orca-hub`, rank 600, name `dsh-orca-hub-verification`). The deterministic checker is `node --experimental-strip-types scripts/worker-e2e-verify.mjs <evidence.json>`; see `docs/embedded-skill.md`.

---

## Compatibility

- **DSH**: `0.2.2-rc.5` and above (`engines.dsh`: `>=0.2.2-rc.5 <0.3.0-0 || >=0.3.0-rc.2 <0.4.0-0`).
- **Node.js**: `>=22.19.0`.
- **Orca**: a working `orca` CLI with `--json`; exact action availability follows your local Orca CLI version.
- **OS**: Windows, macOS, and Linux. On Windows the adapter also probes default install paths such as `%LOCALAPPDATA%\Programs\orca\resources\bin\orca.exe`.

---

## Build and test from source

```sh
npm install
npm run typecheck
npm run build
npm test
npm run lint
```

- `typecheck`: TypeScript strict check.
- `build`: bundles `lib/index.mjs`.
- `test`: covers the adapter, JSON envelope parsing, sender rules, fail-closed, events and ledger, state machines, external event redaction/dedup, exact worker session matching and retry budgets, and bundle smoke tests. `test/live-*.test.ts` is skipped by default and only runs against an **isolated** Orca headless runtime when `ORCA_LIVE_TEST=1` and related env vars are set.
- `lint`: checks line endings, tabs, trailing spaces, line budgets, unknown verbs, and forbidden external-write patterns.

---

## Contributing

If it saves you time, leave a Star ⭐, and fork away. Bugs and ideas go to [Issues](https://github.com/BioAIEvolu/dsh-orca-hub/issues); ready code is welcome as a [PR](https://github.com/BioAIEvolu/dsh-orca-hub/pulls). Before you submit:

1. Make sure `npm run typecheck && npm test && npm run lint` all pass.
2. Explain what changed and the blast radius; new actions should update the parameter-key table and tests.
3. Never commit tokens, secrets, personal paths, or private session content.

---

## Community and feedback

- **Bugs and feature ideas**: [GitHub Issues](https://github.com/BioAIEvolu/dsh-orca-hub/issues)
- **Intro and discussion**: [Show & Tell post on the Orca repo](https://github.com/stablyai/orca/discussions/75211)

---

## Related projects

- Upstream & hosts: [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) · [DS Bot](https://github.com/Fei-Craft/DS-Bot) · [Orca](https://github.com/stablyai/orca)
- Community directory: [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)
- Sibling plugins: [dsh-md-studio](https://github.com/BioAIEvolu/dsh-md-studio) · [dsh-pane-find](https://github.com/BioAIEvolu/dsh-pane-find) · [dsh-superagent-ptc](https://github.com/BioAIEvolu/dsh-superagent-ptc)

---

## Disclaimer

- This plugin wraps the Orca CLI. The workers it starts, terminal commands it runs, browser/desktop/emulator operations it performs, and requests it sends to third-party services (Linear, Jira, Google, Slack, etc.) are **your responsibility as the caller**.
- `confirm:true` means an explicit confirmation is required, not that an action is risk-free. Check the arguments before confirming.
- Before using third-party services, verify their authorization scopes, billing, and data-compliance terms.
- Provided "as is" under the MIT license, without any express or implied warranty.

---

## Acknowledgements

- [DS Bot](https://github.com/Fei-Craft/DS-Bot) for the multi-Bot team environment and orchestration host scenario this plugin serves — where humans set the goal and bots split the work.
- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) for the plugin runtime, tool registration, and open ecosystem.
- [Orca](https://github.com/stablyai/orca) for multi-agent orchestration, worktree isolation, and execution infrastructure — the foundation this plugin builds on.
- Everyone who opens an issue, sends a PR, leaves a Star, or shares feedback.

---

## License

[MIT](LICENSE) © BioAIEvolu
