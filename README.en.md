<div align="center">

# 🔗 dsh-orca-hub

**A DS Bot ⇄ Orca multi-agent orchestration hub for DeepSeek Harness**

One `dsh_orca_hub` tool call connects DS Bot to Orca's runs, tasks, workers, worktrees, decision gates, terminals, browser and desktop automation.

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

- [What is this](#what-is-this)
- [Features](#features)
- [Architecture](#architecture)
- [Capability map](#capability-map)
- [Install](#install)
- [Configuration](#configuration)
- [Usage](#usage)
- [Security model](#security-model)
- [Compatibility](#compatibility)
- [Build and test from source](#build-and-test-from-source)
- [Contributing](#contributing)
- [Community and feedback](#community-and-feedback)
- [Links](#links)
- [Disclaimer](#disclaimer)
- [Acknowledgements](#acknowledgements)
- [License](#license)

## What is this

**dsh-orca-hub** is a DeepSeek Harness (DSH) plugin. It registers one tool, `dsh_orca_hub`, that lets a DS Bot session (or any host that can call DSH tools) coordinate Orca multi-agent work through **one tool**:

- create and bind a **Run**, split **Tasks**, and start Codex / Claude Code / Kimi Code / DSH workers on isolated **worktrees**;
- inspect worker status and output, stop and release workers;
- create and resolve **decision gates** that wait for a human decision;
- read and write Orca terminals, agent sessions, repos and projects;
- use the same entry point for Orca's Linear, Jira, Google (Gmail / Calendar / Drive / Docs / Sheets / Contacts), Slack, Android Emulator, embedded browser and desktop automation capabilities.

**One orchestrator**: DS Bot plans and coordinates; Orca only executes, isolates, tracks state and gates. The plugin never creates a second bot, memory or scheduling brain, and never enables Orca's native bot auto-dispatch.

## Features

| Feature | Description |
|---|---|
| **One tool, 368 actions** | A single `dsh_orca_hub` entry covers orchestration, terminals, worktrees, agents, repos, Linear, Jira, Google, Slack, Emulator, browser and desktop automation |
| **Isolated execution** | Workers run on Orca-managed worktrees, keeping the main workspace clean |
| **Decision gates** | `gate-create` / `gate-resolve` let a human decide at key points; PRs always need human approval |
| **Fail-closed** | Only copies ids returned by Orca `--json`; non-zero exit, empty stdout, non-JSON or `ok:false` becomes a structured error |
| **Confirm gate and ledger** | Destructive actions require `confirm:true`; writes are recorded in a ledger for audit |
| **Single adapter** | All `orca` CLI calls go through one adapter: `shell:false`, `--json` on every call, `--from` only on sender verbs, `no-sender` fail-closed |
| **Message return (optional)** | `messageReturn` is off by default; when enabled, undelivered results stay in a ledger |
| **Native DSH** | Registered via `ctx.tools.register`, visible to DS Bot sessions and other DSH tool callers |

## Architecture

![Architecture](docs/images/architecture.svg)

- **DS Bot (single orchestrator)**: only issues `dsh_orca_hub` calls, never touches the Orca CLI directly.
- **dsh-orca-hub**: action routing, parameter validation, `confirm:true` gate, ledger, one `OrcaAdapter` (the only spawn point).
- **Orca execution surface**: Run / Task / Dispatch / Gate / Worktree / Terminal / Agent sessions / Event Log, plus Linear, Jira, Google, Slack, embedded browser and desktop automation.
- **Workers**: Codex / Claude Code / Kimi Code / DSH agents running on isolated worktrees.

## Capability map

![Capability map](docs/images/capabilities.svg)

| Group | Count | Representative actions |
|---|---:|---|
| Orchestration core | 35 | `status` · `run-create` · `task-create` · `task-list` · `worker-start` · `worker-show` · `worker-wait` · `gate-create` · `gate-resolve` · `send` · `check` · `dispatch` · `approve` |
| Worktree | 8 | `worktree-list` · `worktree-create` · `worktree-show` · `worktree-rm` · `worktree-ps` · `worktree-activate` · `worktree-current` · `worktree-set` |
| Terminal | 12 | `terminal-list` · `terminal-create` · `terminal-read` · `terminal-send` · `terminal-wait` · `terminal-close` · `terminal-split` · `terminal-rename` |
| Agent sessions | 13 | `agent-installed` · `agent-models` · `agent-launch` · `agent-list` · `agent-show` · `agent-read` · `agent-send` · `agent-wait` · `agent-hooks-*` |
| Repo / project / file | 18 | `repo-list` · `repo-show` · `repo-add` · `project-list` · `project-setup-*` · `file-diff` · `file-open` |
| Read-only / platform | 56 | `bot-*` · `automations-*` · `artifacts-list` · `account-list` · `auth-status` · `skills-*` · `vm-env-doctor` · `plugin-list` · `plugin-inspect` |
| Linear | 33 | `linear-issue` · `linear-list` · `linear-search` · `linear-create` · `linear-save-issue` · `linear-comment-*` · `linear-relation-*` |
| Jira | 21 | `jira-issue` · `jira-list` · `jira-search` · `jira-create` · `jira-status-set` · `jira-comment-*` |
| Google | 30 | `gmail-*` · `google-*` · `calendar-*` · `contacts-find` · `drive-*` · `docs-*` · `sheets-*` |
| Slack | 12 | `slack-post` · `slack-read` · `slack-find` · `slack-list` · `slack-edit` · `slack-react` · `slack-scheduled` |
| Android Emulator | 16 | `emulator-devices` · `emulator-launch` · `emulator-ax` · `emulator-tap` · `emulator-type` · `emulator-logcat` |
| Embedded browser | 63 | `browser-get` · `browser-snapshot` · `browser-screenshot` · `browser-click` · `browser-type` · `browser-tab-*` |
| Desktop automation | 15 | `computer-get` · `computer-click` · `computer-type` · `computer-key` · `computer-wait` |
| Other | 14 | `return-pending` · `window-list` · `diagnostics-memory` · `mcp-list` · `ports` · `host-list` · `serve-service-status` · `profile-state-exports` · `cookie-sources` |

> The complete parameter table is defined by `src/tools-action-keys.ts` and the tool description. Unknown parameters are explicitly rejected (`<action> does not read: …`), never silently dropped.

## Install

**Prerequisites**

- [Orca](https://github.com/BioAIEvolu/orca) is installed and running (`orca` CLI on PATH, or set `ORCA_CLI_PATH`);
- DeepSeek Harness `0.2.2-rc.5+` (verified on `0.2.2-rc.5`).

**Option 1 · Plugin marketplace (dshmarket)**

Open DSH Settings → Plugins → Marketplace and search for `dsh-orca-hub` (available after listing).

**Option 2 · CLI (GitHub)**

```sh
dsh plugin --profile desktop add github:BioAIEvolu/dsh-orca-hub
```

**Option 3 · CLI (npm, after release)**

```sh
dsh plugin --profile desktop add dsh-orca-hub
```

Restart DSH Desktop after installing. The `dsh_orca_hub` tool becomes available to your session; disable the plugin on the Plugins page to remove it.

## Configuration

Plugin config (also available through environment variables):

| Option | Env | Default | Description |
|---|---|---|---|
| `binary` | `ORCA_CLI_PATH` | auto | Orca CLI path (source dir / PATH / Windows default install) |
| `from` | `ORCA_TERMINAL_HANDLE` | auto | Coordinator terminal handle used as `--from` for sender verbs |
| `autoSender` | — | `true` | When `from` is missing, reuse or create a coordinator terminal titled `DS Bot Orca Hub` on the first sender verb; `false` rejects with `no-sender` |
| `cwd` | `ORCA_CWD` | process cwd | Working directory for the Orca CLI; selector verbs without `runId` resolve the workspace through it |
| `agent` | — | — | Default agent id for `worker-start` |
| `setup` | — | — | `run \| skip \| inherit` |
| `timeoutMs` | — | `120000` | Hard timeout for one Orca CLI call |
| `dryRun` | — | `false` | Record argv without spawning |
| `statePath` | `ORCA_HUB_STATE_PATH` | `~/.dsh/orca-hub/state.json` | Durable run-binding store; `null` = memory-only |
| `journalMax` | — | `200` | Ledger ring size |
| `onEvent` / `onLedger` | — | — | Callbacks fired after a successful Orca call (event / ledger) |
| `messageReturn.enabled` | — | `false` | Master switch for the message-return watcher (off by default, no child process) |

`messageReturn` also accepts `runs`, `onDelivery`, `onReturnState`, `ledgerFilePath` and `watcher`; see `src/index.ts`.

## Usage

Every capability is reached through the single `dsh_orca_hub` tool, with `action` selecting the operation:

```json
{ "action": "run-create", "objective": "Add regression tests for the login page" }
```

```json
{ "action": "task-create", "runId": "<runId>", "title": "Add tests", "spec": "…" }
```

```json
{ "action": "worker-start", "taskId": "<taskId>", "agent": "codex", "worktree": "new-top-level" }
```

```json
{ "action": "worker-show", "dispatchId": "<dispatchId>" }
```

Results are always `{ "ok": true, "action": "…", "data": { … } }` or `{ "ok": false, "error": { "code": "…", "message": "…" } }`.

![Typical loop](docs/images/workflow.svg)

**Common actions**

- Orchestration: `status` · `run-create` · `run-show` · `run-list` · `run-use` · `run-bindings` · `task-create` · `task-list` · `task-update`
- Workers: `worker-start` · `worker-show` · `worker-read` · `worker-wait` · `worker-stop` · `worker-release`
- Decisions: `gate-create` · `gate-resolve` · `gate-list` · `inbox` · `approve`
- Collaboration: `send` · `reply` · `ask` · `check` · `deny` · `dispatch` · `dispatch-show` · `brief`
- Terminals: `terminal-list` · `terminal-create` · `terminal-read` · `terminal-send` · `terminal-wait`
- Ledger: `run-bindings` · `ledger-list` · `return-pending`
- Probe: `status` · `agent-context` · `search`

**Waiting actions** (`ask` / `check` / `terminal-wait`) can block up to ~10.5 minutes; lower `timeoutMs` to get the turn back sooner.
**Selector actions** (`gate-list` / `task-list` / `inbox`, …) without `runId` resolve the workspace from `cwd` / `ORCA_CWD`; `selector_ambiguous` returns actionable guidance.

## Security model

- **Never invents ids**: copies ids returned by Orca `--json`; non-zero exit, empty stdout, non-JSON or `ok:false` becomes a structured error.
- **Single exit**: all `orca` calls go through one adapter with `shell:false`; `--from` is only added to verbs that need an identity.
- **Destructive actions need confirmation**: `reset`, `worktree-rm --force`, `terminal-close --all`, `project-setup-delete --force`, `slack-check --join` and others require `confirm:true`; writes are recorded in the ledger.
- **Waiting has caps**: `worker-wait` up to 300000 ms; `ask` / `check` / `terminal-wait` up to 600000 ms (spawn gets an extra 30 s grace).
- **No GitHub writes**: the plugin never pushes, creates/updates/merges PRs; PRs need human approval (human PR gate).
- **Dialog actions carry risk**: `browser-dialog-accept` / `computer` dialog-answer actions confirm the current dialog on the caller's behalf; `confirm:true` only prevents unauthorized action, it cannot judge whether the dialog should be confirmed — read the dialog first.
- **Message return is off by default**: when `messageReturn` is disabled, no child process is spawned and no ledger file is written.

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
- `test`: adapter, JSON envelope parsing, sender/verb rules, fail-closed, hub events, DSH apply, state machine, bundle smoke; `test/live-*.test.ts` is skipped by default and only runs with `ORCA_LIVE_TEST=1` and an **isolated** Orca headless runtime.
- `lint`: newline/tab/trailing-space/line-budget/unknown-verb/forbidden-write checks.

## Contributing

If this plugin helps you, a Star ⭐ is always appreciated; fork it to build your own changes, report bugs and ideas in [Issues](https://github.com/BioAIEvolu/dsh-orca-hub/issues), and pull requests are welcome via [PRs](https://github.com/BioAIEvolu/dsh-orca-hub/pulls). Before submitting:

1. Run `npm run typecheck && npm test && npm run lint`;
2. Describe the purpose and impact; new actions must update the parameter table and tests;
3. Never commit tokens, keys, personal paths or private session content.

## Community and feedback

- **Bugs and feature requests**: [GitHub Issues](https://github.com/BioAIEvolu/dsh-orca-hub/issues)
- **Questions and discussions**: [GitHub Discussions](https://github.com/BioAIEvolu/dsh-orca-hub/discussions)

## Links

- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)
- [dsh-md-studio](https://github.com/BioAIEvolu/dsh-md-studio) · [dsh-pane-find](https://github.com/BioAIEvolu/dsh-pane-find) · [dsh-superagent-ptc](https://github.com/BioAIEvolu/dsh-superagent-ptc)
- [awesome-dsh-plugin](https://github.com/BioAIEvolu/awesome-dsh-plugin)

## Disclaimer

- This plugin wraps the Orca CLI: workers, terminal commands, browser/desktop/emulator actions and third-party service calls (Linear, Jira, Google, Slack, …) are executed at the caller's responsibility.
- `confirm:true` does not make a destructive action safe; confirm only after you understand the parameters.
- Check the authorization scope, billing and data-compliance requirements of third-party services yourself.
- The project is provided "as is" under the MIT license, without warranties of any kind.

## Acknowledgements

- Thanks to [Orca](https://github.com/BioAIEvolu/orca) for multi-agent orchestration and isolated execution.
- Thanks to [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) for the plugin runtime and tool registration.
- Thanks to everyone who files issues, PRs and feedback.

## License

[MIT](LICENSE) © BioAIEvolu
