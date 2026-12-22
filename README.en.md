<div align="center">

# 🔗 dsh-orca-hub

**A DS Bot ⇄ Orca multi-agent orchestration hub for DeepSeek Harness**

One `dsh_orca_hub` tool, 399 actions: Orca's runs, tasks, workers, worktrees, decision gates, terminals, browser and desktop automation, inside DS Bot.

[![GitHub stars](https://img.shields.io/github/stars/BioAIEvolu/dsh-orca-hub?style=social)](https://github.com/BioAIEvolu/dsh-orca-hub/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/BioAIEvolu/dsh-orca-hub?style=social)](https://github.com/BioAIEvolu/dsh-orca-hub/network/members)
[![Issues](https://img.shields.io/github/issues/BioAIEvolu/dsh-orca-hub?style=flat-square)](https://github.com/BioAIEvolu/dsh-orca-hub/issues)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![DSH](https://img.shields.io/badge/DeepSeek%20Harness-0.2.2--rc.5-blue)](https://github.com/deepseek-ai/deepseek-harness)
[![中文](https://img.shields.io/badge/docs-中文-red)](README.md)

![dsh-orca-hub](docs/images/banner.svg)

<p align="center">
  <a href="https://github.com/BioAIEvolu/dsh-orca-hub/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/BioAIEvolu/dsh-orca-hub?style=for-the-badge&logo=github&label=Star&color=4B67B4&labelColor=2B3245"></a>&emsp;<a href="https://github.com/BioAIEvolu/dsh-orca-hub/fork"><img alt="Fork the repo" src="https://img.shields.io/badge/Fork-it-4B67B4?style=for-the-badge&logo=github&labelColor=2B3245"></a>&emsp;<a href="https://github.com/BioAIEvolu/dsh-orca-hub/issues"><img alt="Open an issue" src="https://img.shields.io/badge/Issues-Ask%20anything-4B67B4?style=for-the-badge&logo=github&labelColor=2B3245"></a>&emsp;<a href="https://github.com/BioAIEvolu/dsh-orca-hub/pulls"><img alt="Open a pull request" src="https://img.shields.io/badge/PRs-Welcome-4B67B4?style=for-the-badge&logo=github&labelColor=2B3245"></a>
</p>

</div>

---

## Table of Contents

- [What it does for you](#what-it-does-for-you)
- [Up and running in three minutes](#up-and-running-in-three-minutes)
- [One tool, 399 actions](#one-tool-399-actions)
- [How it works](#how-it-works)
- [Configuration](#configuration)
- [Security model](#security-model)
- [Compatibility](#compatibility)
- [Build and test from source](#build-and-test-from-source)
- [Contributing](#contributing)
- [Community and feedback](#community-and-feedback)
- [Links](#links)
- [Disclaimer](#disclaimer)
- [Acknowledgements](#acknowledgements)
- [License](#license)

## What it does for you

You orchestrate work in DS Bot, but worker execution, isolation, state, and gates live in different places. dsh-orca-hub brings them into one tool: **DS Bot thinks, Orca runs.**

### Split work across agents, each in a clean worktree

Create a Run, split it into Tasks, and start Codex / Claude Code / Kimi Code / DSH workers on isolated worktrees. Every worker works in its own worktree, so your main workspace stays clean. Check their status and output anytime, or stop and release them.

![Architecture](docs/images/architecture.svg)

### Let a human decide at key points, not the agent

Decision gates let you step in at key moments: a worker finished — merge it or not? Open this PR or not? `gate-create` creates a gate, `gate-resolve` settles it. PRs always need human approval — the plugin never writes to GitHub: no pushes, no PR creation or merging.

### One entry point for everything Orca can do

Beyond orchestration, the same `dsh_orca_hub` tool gives you Orca's terminals, agent sessions, repos and projects, plus Linear, Jira, Google (Gmail / Calendar / Drive / Docs / Sheets / Contacts), Slack, Android Emulator, the embedded browser, and desktop automation. 399 actions, one entry point.

![Capability map](docs/images/capabilities.svg)

### On failure it stops instead of pretending success

It only copies ids returned by Orca `--json` — never invents them. Non-zero exit, empty stdout, non-JSON output, or `ok:false` all raise a structured error. Destructive actions require `confirm:true`; write actions are recorded in a ledger you can audit. Message return is off by default: no child process, no ledger file when disabled.

## Up and running in three minutes

**Prerequisites**: [Orca](https://github.com/BioAIEvolu/orca) installed and running (`orca` CLI on PATH, or set `ORCA_CLI_PATH`); DSH `0.2.2-rc.5+`.

**Install** (pick one):

| Method | Command / where |
|---|---|
| Plugin market | DSH Settings → Plugins → Market, search `dsh-orca-hub` |
| GitHub | `dsh plugin --profile desktop add github:BioAIEvolu/dsh-orca-hub` |
| npm | `dsh plugin --profile desktop add dsh-orca-hub` |

Restart DSH Desktop after installing; the `dsh_orca_hub` tool appears in your session.

**First call**:

```json
{ "action": "run-create", "objective": "Complete the login page regression tests" }
```

It returns `{ "ok": true, "action": "run-create", "data": { … } }`. Take the runId, split a task, start a worker:

```json
{ "action": "task-create", "runId": "<runId>", "title": "Add tests", "spec": "…" }
```

```json
{ "action": "worker-start", "taskId": "<taskId>", "agent": "codex", "worktree": "new-top-level" }
```

![A typical loop](docs/images/workflow.svg)

## One tool, 399 actions

Everything goes through `dsh_orca_hub` with an `action` parameter. Responses are always `{ "ok": true, … }` or `{ "ok": false, "error": { … } }`.

| Group | Count | Representative actions |
|---|---:|---|
| Orchestration core | 35 | `status` · `run-create` · `task-create` · `worker-start` · `worker-show` · `worker-wait` · `gate-create` · `gate-resolve` · `send` · `check` · `dispatch` · `approve` |
| Worktree | 8 | `worktree-list` · `worktree-create` · `worktree-show` · `worktree-rm` · `worktree-activate` · `worktree-current` · `worktree-set` |
| Terminal | 12 | `terminal-list` · `terminal-create` · `terminal-read` · `terminal-send` · `terminal-wait` · `terminal-close` · `terminal-split` · `terminal-rename` |
| Agent sessions | 13 | `agent-installed` · `agent-models` · `agent-launch` · `agent-list` · `agent-show` · `agent-read` · `agent-send` · `agent-wait` · `agent-hooks-*` |
| Repo / project / file | 18 | `repo-list` · `repo-show` · `repo-add` · `project-list` · `project-setup-*` · `file-diff` · `file-open` |
| Platform / system tools | 99 | `bot-*` · `automations-*` · `artifacts-*` · `account-*` · `auth-*` · `skills-*` · `plugin-*` · `cookie-*` · `storage-*` |
| Linear | 34 | `linear-issue` · `linear-list` · `linear-search` · `linear-create` · `linear-save-issue` · `linear-comment-*` · `linear-relation-*` |
| Jira | 21 | `jira-issue` · `jira-list` · `jira-search` · `jira-create` · `jira-status-set` · `jira-comment-*` |
| Google | 39 | `gmail-*` · `google-*` · `calendar-*` · `contacts-find` · `drive-*` · `docs-*` · `sheets-*` |
| Slack | 12 | `slack-post` · `slack-read` · `slack-find` · `slack-list` · `slack-edit` · `slack-react` · `slack-scheduled` |
| Android Emulator | 16 | `emulator-devices` · `emulator-launch` · `emulator-ax` · `emulator-tap` · `emulator-type` · `emulator-logcat` |
| Embedded browser | 63 | `browser-get` · `browser-snapshot` · `browser-screenshot` · `browser-click` · `browser-type` · `browser-tab-*` |
| Desktop automation | 15 | `computer-get` · `computer-click` · `computer-type` · `computer-key` · `computer-wait` |
| Other | 14 | `return-pending` · `window-list` · `diagnostics-memory` · `mcp-list` · `ports` · `host-list` · `cookie-sources` |

> Full parameter tables live in `src/tools-action-keys.ts` and the tool description; unknown parameters are explicitly rejected (`<action> does not read: …`), never silently dropped.

**Common actions**

- Orchestration: `status` · `run-create` · `run-show` · `run-list` · `run-use` · `run-bindings` · `task-create` · `task-list` · `task-update`
- Workers: `worker-start` · `worker-show` · `worker-read` · `worker-wait` · `worker-stop` · `worker-release`
- Decisions: `gate-create` · `gate-resolve` · `gate-list` · `inbox` · `approve`
- Collaboration: `send` · `reply` · `ask` · `check` · `deny` · `dispatch` · `dispatch-show` · `brief`
- Terminals: `terminal-list` · `terminal-create` · `terminal-read` · `terminal-send` · `terminal-wait`
- Ledger: `run-bindings` · `ledger-list` · `return-pending`
- Probes: `status` · `agent-context` · `search`

**Waiting actions** (`ask` / `check` / `terminal-wait`) can block for up to ~10.5 minutes; lower `timeoutMs` to shorten.
**Selector actions** (`gate-list` / `task-list` / `inbox`, etc.) resolve the workspace via `cwd` / `ORCA_CWD` when `runId` is absent; `selector_ambiguous` returns actionable guidance.

## How it works

- **DS Bot (single orchestrator)**: only makes `dsh_orca_hub` calls, never touches the Orca CLI directly.
- **dsh-orca-hub**: action routing, parameter validation, `confirm:true` gate, ledger, single `OrcaAdapter` (the only spawn exit).
- **Orca execution surface**: Run / Task / Dispatch / Gate / Worktree / Terminal / Agent sessions / Event Log, plus Linear, Jira, Google, Slack, embedded browser, desktop automation, and more.
- **Workers**: Codex / Claude Code / Kimi Code / DSH agents running in isolated worktrees.

**Single hub**: DS Bot orchestrates; Orca only executes, isolates, tracks state, and gates. The plugin never creates a second set of Bots, memory, or scheduling hub, and never enables Orca's native bot auto-dispatch.

## Configuration

Plugin `apply(ctx, config)` options (also available as same-name environment variables):

| Option | Env var | Default | Description |
|---|---|---|---|
| `binary` | `ORCA_CLI_PATH` | auto-resolved | Orca CLI path (source dir / PATH / Windows default install) |
| `from` | `ORCA_TERMINAL_HANDLE` | auto | Coordinator terminal handle; `--from` for sender actions |
| `autoSender` | — | `true` | When `from` is missing, the first sender action reuses/creates a coordinator terminal titled `DS Bot Orca Hub`; `false` rejects with `no-sender` |
| `cwd` | `ORCA_CWD` | process cwd | Working directory passed to Orca CLI; selector actions without `runId` resolve the workspace from it |
| `agent` | — | — | Default agent id for `worker-start` |
| `setup` | — | — | `run \| skip \| inherit` |
| `timeoutMs` | — | `120000` | Per-call Orca CLI timeout |
| `dryRun` | — | `false` | Record argv only, no spawn |
| `statePath` | `ORCA_HUB_STATE_PATH` | `~/.dsh/orca-hub/state.json` | Run-binding persistence path; `null` means memory only |
| `journalMax` | — | `200` | Ledger ring-buffer size |
| `onEvent` / `onLedger` | — | — | Callbacks after successful Orca calls (event / ledger) |
| `messageReturn.enabled` | — | `false` | Message-return watcher switch (off by default, no child process) |

`messageReturn` also supports `runs`, `onDelivery`, `onReturnState`, `ledgerFilePath`, `watcher`, and more — see `src/index.ts`.

## Security model

- **Never invents ids**: only copies ids returned by Orca `--json`; non-zero exit, empty stdout, non-JSON, `ok:false` all raise structured errors.
- **Single exit**: every `orca` call goes through one adapter with `shell:false`; sender `--from` is added only on verbs that need identity.
- **Destructive actions need confirmation**: `reset`, `worktree-rm --force`, `terminal-close --all`, `project-setup-delete --force`, `slack-check --join`, etc. require `confirm:true`; write actions are ledgered.
- **Waiting actions are capped**: `worker-wait` up to 300000ms; `ask` / `check` / `terminal-wait` up to 600000ms (plus 30s spawn grace).
- **No GitHub writes**: the plugin never pushes, creates, updates, or merges PRs; PRs always need human approval.
- **Dialog actions carry risk**: `browser-dialog-accept` / `computer` dialog answers confirm the current dialog on your behalf — `confirm:true` only prevents unauthorized action, it cannot judge whether the dialog should be confirmed. Read the dialog content first.
- **Message return off by default**: no child process, no ledger file when disabled.

## Compatibility

- **DSH**: `0.2.2-rc.5` and above (`engines.dsh`: `>=0.2.2-rc.5 <0.3.0-0 || >=0.3.0-rc.2 <0.4.0-0`).
- **Node.js**: `>=22.19.0`.
- **Orca**: a working `orca` CLI (`--json` output); available actions follow the Orca CLI version.
- **Platforms**: Windows / macOS / Linux; on Windows the adapter probes `%LOCALAPPDATA%\Programs\orca\resources\bin\orca.exe` and `%USERPROFILE%\AppData\Local\Programs\orca\resources\bin\orca.exe`.

## Build and test from source

```sh
npm install
npm run typecheck
npm run build
npm test
npm run lint
```

- `typecheck`: TypeScript strict.
- `build`: bundles `lib/index.mjs`.
- `test`: adapter, JSON envelope parsing, sender/verb rules, fail-closed, Hub events, DSH apply, state machine, bundle smoke; `test/live-*.test.ts` is skipped by default and only runs against an **isolated** Orca headless runtime when `ORCA_LIVE_TEST=1` and friends are set.
- `lint`: line endings / tabs / trailing spaces / line budgets / unknown verbs / forbidden external-write patterns.

## Contributing

If this plugin helps you, a Star ⭐ is welcome. Fork it to change anything, open an [Issue](https://github.com/BioAIEvolu/dsh-orca-hub/issues) for bugs and feature ideas, and send a [PR](https://github.com/BioAIEvolu/dsh-orca-hub/pulls) when it's ready. Before submitting:

1. Run `npm run typecheck && npm test && npm run lint`;
2. Explain the goal and blast radius; new actions should come with parameter tables and tests;
3. Never commit tokens, secrets, personal paths, or private session content.

## Community and feedback

- **Bugs and feature ideas**: [GitHub Issues](https://github.com/BioAIEvolu/dsh-orca-hub/issues)
- **Intro and discussion**: [Show & Tell on the Orca repo](https://github.com/stablyai/orca/discussions/75211)

## Links

- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)
- [dsh-md-studio](https://github.com/BioAIEvolu/dsh-md-studio) · [dsh-pane-find](https://github.com/BioAIEvolu/dsh-pane-find) · [dsh-superagent-ptc](https://github.com/BioAIEvolu/dsh-superagent-ptc)
- [awesome-dsh-plugin](https://github.com/BioAIEvolu/awesome-dsh-plugin)

## Disclaimer

- This plugin wraps the Orca CLI: the side effects of the workers it runs, terminal commands, browser/desktop/emulator operations, and third-party services (Linear, Jira, Google, Slack, etc.) are **the caller's responsibility**.
- `confirm:true` on a destructive action does not make it safe; understand the parameters before confirming.
- Check the authorization scope, billing, and data-compliance requirements of third-party services before use.
- Provided "as is" under the MIT license, without any express or implied warranty.

## Acknowledgements

- [Orca](https://github.com/BioAIEvolu/orca) for multi-agent orchestration and isolated execution.
- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) for the plugin runtime and tool registration.
- Everyone who opened an issue, sent a PR, or shared feedback.

## License

[MIT](LICENSE) © BioAIEvolu
