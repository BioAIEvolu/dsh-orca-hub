<div align="center">

# 🔗 dsh-orca-hub

**DS Bot ⇄ Orca 多 Agent 编排中枢 · DeepSeek Harness 插件**

用一个 `dsh_orca_hub` 工具调用，把 Orca 的 Run / Task / Worker / Worktree / 决策闸 / 终端 / 浏览器 / 桌面自动化接到 DS Bot。

[![GitHub stars](https://img.shields.io/github/stars/BioAIEvolu/dsh-orca-hub?style=social)](https://github.com/BioAIEvolu/dsh-orca-hub/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/BioAIEvolu/dsh-orca-hub?style=social)](https://github.com/BioAIEvolu/dsh-orca-hub/network/members)
[![Issues](https://img.shields.io/github/issues/BioAIEvolu/dsh-orca-hub?style=flat-square)](https://github.com/BioAIEvolu/dsh-orca-hub/issues)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![DSH](https://img.shields.io/badge/DeepSeek%20Harness-0.2.2--rc.5-blue)](https://github.com/deepseek-ai/deepseek-harness)
[![English](https://img.shields.io/badge/docs-English-green)](README.en.md)

![dsh-orca-hub](docs/images/banner.svg)

<p align="center">
  <a href="https://github.com/BioAIEvolu/dsh-orca-hub/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/BioAIEvolu/dsh-orca-hub?style=for-the-badge&logo=github&label=Star&color=4B67B4&labelColor=2B3245"></a>&emsp;<a href="https://github.com/BioAIEvolu/dsh-orca-hub/fork"><img alt="Fork the repo" src="https://img.shields.io/badge/Fork-建个分支-4B67B4?style=for-the-badge&logo=github&labelColor=2B3245"></a>&emsp;<a href="https://github.com/BioAIEvolu/dsh-orca-hub/issues"><img alt="Open an issue" src="https://img.shields.io/badge/Issues-提个问题-4B67B4?style=for-the-badge&logo=github&labelColor=2B3245"></a>&emsp;<a href="https://github.com/BioAIEvolu/dsh-orca-hub/pulls"><img alt="Open a pull request" src="https://img.shields.io/badge/PRs-欢迎提交-4B67B4?style=for-the-badge&logo=github&labelColor=2B3245"></a>
</p>

</div>

---

## 目录

- [这是什么](#这是什么)
- [功能特性](#功能特性)
- [架构](#架构)
- [能力地图](#能力地图)
- [安装](#安装)
- [配置](#配置)
- [使用](#使用)
- [安全模型](#安全模型)
- [兼容性](#兼容性)
- [从源码构建与测试](#从源码构建与测试)
- [参与贡献](#参与贡献)
- [社区与反馈](#社区与反馈)
- [友情链接](#友情链接)
- [风险提示与免责声明](#风险提示与免责声明)
- [致谢](#致谢)
- [License](#license)

## 这是什么

**dsh-orca-hub** 是一个 DeepSeek Harness（DSH）插件。它向 DSH 注册一个工具 `dsh_orca_hub`，让 DS Bot 会话（或任何能调用 DSH 工具的宿主）通过**一个工具**协调 Orca 的多 Agent 编排：

- 创建并绑定 **Run**、拆分 **Task**、在独立 **Worktree** 上启动 Codex / Claude Code / Kimi Code / DSH Worker；
- 查看 Worker 的状态与输出、停止与释放 Worker；
- 创建和处置**决策闸（decision gate）**，等待人工拍板；
- 读写 Orca 的终端、Agent 会话、仓库与项目；
- 通过同一入口使用 Orca 已支持的 Linear、Jira、Google（Gmail / Calendar / Drive / Docs / Sheets / Contacts）、Slack、Android Emulator、内嵌浏览器与桌面自动化能力。

**单一中枢**：DS Bot 负责编排，Orca 只负责执行 / 隔离 / 状态 / 闸门。插件不会创建第二套 Bot、记忆或调度中枢，也不会启用 Orca 原生 Bots 的自动分派。

## 功能特性

| 能力 | 说明 |
|---|---|
| **一个工具，342 个 action** | `dsh_orca_hub` 一个入口覆盖编排、终端、Worktree、Agent、仓库、Linear、Jira、Google、Slack、Emulator、浏览器与桌面自动化 |
| **隔离执行** | Worker 在 Orca 管理的独立 Worktree 上运行，主工作区不被污染 |
| **决策闸** | `gate-create` / `gate-resolve` 让人工在关键节点拍板；PR 必须经人批准 |
| **Fail-closed** | 只复制 Orca `--json` 返回的 id，不发明 id；非零退出、空 stdout、非 JSON、`ok:false` 一律抛结构化错误 |
| **确认闸与账本** | 破坏性动作要求 `confirm:true`；写动作记 ledger，可审计 |
| **单一适配器** | 所有 `orca` CLI 调用只经过一个适配器：`shell:false`、每步 `--json`、发送者 `--from` 只加在需要身份的动词上，缺失即 `no-sender` 失败关闭 |
| **消息回流（可选）** | `messageReturn` 默认关闭；开启后按账本追踪未投递的交付，不丢消息 |
| **DSH 原生** | 通过 `ctx.tools.register` 注册，DS Bot 会话与其他 DSH 工具调用方同样可见 |

## 架构

![架构](docs/images/architecture.svg)

- **DS Bot（单一协调者）**：只发起 `dsh_orca_hub` 调用，不直接碰 Orca CLI。
- **dsh-orca-hub**：动作路由、参数校验、`confirm:true` 闸、ledger、单一 `OrcaAdapter`（唯一 spawn 出口）。
- **Orca 执行面**：Run / Task / Dispatch / Gate / Worktree / Terminal / Agent 会话 / Event Log，以及 Linear、Jira、Google、Slack、内嵌浏览器、桌面自动化等扩展能力。
- **Worker**：在隔离 Worktree 中运行的 Codex / Claude Code / Kimi Code / DSH 等 agent。

## 能力地图

![能力地图](docs/images/capabilities.svg)

| 组 | 数量 | 代表 action |
|---|---:|---|
| 编排核心 | 35 | `status` · `run-create` · `task-create` · `task-list` · `worker-start` · `worker-show` · `worker-wait` · `gate-create` · `gate-resolve` · `send` · `check` · `dispatch` · `approve` |
| Worktree | 8 | `worktree-list` · `worktree-create` · `worktree-show` · `worktree-rm` · `worktree-ps` · `worktree-activate` · `worktree-current` · `worktree-set` |
| Terminal | 12 | `terminal-list` · `terminal-create` · `terminal-read` · `terminal-send` · `terminal-wait` · `terminal-close` · `terminal-split` · `terminal-rename` |
| Agent 会话 | 13 | `agent-installed` · `agent-models` · `agent-launch` · `agent-list` · `agent-show` · `agent-read` · `agent-send` · `agent-wait` · `agent-hooks-*` |
| 仓库 / 项目 / 文件 | 18 | `repo-list` · `repo-show` · `repo-add` · `project-list` · `project-setup-*` · `file-diff` · `file-open` |
| 只读 / 平台工具 | 52 | `bot-*` · `automations-*` · `artifacts-list` · `account-list` · `auth-status` · `skills-*` · `vm-env-doctor` · `plugin-list` · `plugin-inspect` |
| Linear | 33 | `linear-issue` · `linear-list` · `linear-search` · `linear-create` · `linear-save-issue` · `linear-comment-*` · `linear-relation-*` |
| Jira | 21 | `jira-issue` · `jira-list` · `jira-search` · `jira-create` · `jira-status-set` · `jira-comment-*` |
| Google 系 | 30 | `gmail-*` · `google-*` · `calendar-*` · `contacts-find` · `drive-*` · `docs-*` · `sheets-*` |
| Slack | 12 | `slack-post` · `slack-read` · `slack-find` · `slack-list` · `slack-edit` · `slack-react` · `slack-scheduled` |
| Android Emulator | 16 | `emulator-devices` · `emulator-launch` · `emulator-ax` · `emulator-tap` · `emulator-type` · `emulator-logcat` |
| 内嵌浏览器自动化 | 63 | `browser-get` · `browser-snapshot` · `browser-screenshot` · `browser-click` · `browser-type` · `browser-tab-*` |
| 桌面自动化 | 15 | `computer-get` · `computer-click` · `computer-type` · `computer-key` · `computer-wait` |
| 其它 | 14 | `return-pending` · `window-list` · `diagnostics-memory` · `mcp-list` · `ports` · `host-list` · `serve-service-status` · `profile-state-exports` · `cookie-sources` |

> 完整参数表由 `src/tools-action-keys.ts` 与工具描述定义；未知参数会被显式拒绝（`<action> does not read: …`），不会静默丢弃。

## 安装

**前置条件**

- 已安装并运行 [Orca](https://github.com/BioAIEvolu/orca)（`orca` CLI 在 PATH 中，或通过 `ORCA_CLI_PATH` 指定）；
- DeepSeek Harness `0.2.2-rc.5+`（已在 `0.2.2-rc.5` 验证）。

**方式一 · 插件市场（dshmarket）**

在 DSH 设置 → 插件 → 市场中搜索 `dsh-orca-hub`（上架后可用）。

**方式二 · 命令行（GitHub）**

```sh
dsh plugin --profile desktop add github:BioAIEvolu/dsh-orca-hub
```

**方式三 · 命令行（npm，发布后可用）**

```sh
dsh plugin --profile desktop add dsh-orca-hub
```

安装后重启 DSH Desktop。会话里即可看到 `dsh_orca_hub` 工具；在插件页停用该插件即可移除工具。

## 配置

插件的 `apply(ctx, config)` 配置（也可用同名环境变量）：

| 配置项 | 环境变量 | 默认 | 说明 |
|---|---|---|---|
| `binary` | `ORCA_CLI_PATH` | 自动解析 | Orca CLI 路径（源码目录 / PATH / Windows 默认安装） |
| `from` | `ORCA_TERMINAL_HANDLE` | 自动 | 协调者终端 handle；发送类动作的 `--from` |
| `autoSender` | — | `true` | 缺 `from` 时，首次发送动作自动复用/创建标题为 `DS Bot Orca Hub` 的协调者终端；`false` 时缺失即 `no-sender` 拒绝 |
| `cwd` | `ORCA_CWD` | 进程 cwd | 传给 Orca CLI 的工作目录；无 `runId` 的选择器动作靠它解析工作区 |
| `agent` | — | — | `worker-start` 缺省 agent id |
| `setup` | — | — | `run \| skip \| inherit` |
| `timeoutMs` | — | `120000` | 单次 Orca CLI 调用超时 |
| `dryRun` | — | `false` | 只记录 argv，不 spawn |
| `statePath` | `ORCA_HUB_STATE_PATH` | `~/.dsh/orca-hub/state.json` | Run 绑定持久化路径；`null` 表示仅内存 |
| `journalMax` | — | `200` | 账本环形缓冲条数 |
| `onEvent` / `onLedger` | — | — | Orca 调用成功后的回调（事件 / 账本） |
| `messageReturn.enabled` | — | `false` | 消息回流 watcher 总开关（默认关闭、不产生子进程） |

`messageReturn` 还支持 `runs`、`onDelivery`、`onReturnState`、`ledgerFilePath`、`watcher` 等子项，详见 `src/index.ts`。

## 使用

所有能力都通过同一个工具 `dsh_orca_hub` 调用，参数用 `action` 选择：

```json
{ "action": "run-create", "objective": "把登录页的回归测试补全" }
```

```json
{ "action": "task-create", "runId": "<runId>", "title": "补测试", "spec": "…" }
```

```json
{ "action": "worker-start", "taskId": "<taskId>", "agent": "codex", "worktree": "new-top-level" }
```

```json
{ "action": "worker-show", "dispatchId": "<dispatchId>" }
```

返回统一为 `{ "ok": true, "action": "…", "data": { … } }` 或 `{ "ok": false, "error": { "code": "…", "message": "…" } }`。

![典型闭环](docs/images/workflow.svg)

**常见动作**

- 编排：`status` · `run-create` · `run-show` · `run-list` · `run-use` · `run-bindings` · `task-create` · `task-list` · `task-update`
- Worker：`worker-start` · `worker-show` · `worker-read` · `worker-wait` · `worker-stop` · `worker-release`
- 决策：`gate-create` · `gate-resolve` · `gate-list` · `inbox` · `approve`
- 协作：`send` · `reply` · `ask` · `check` · `deny` · `dispatch` · `dispatch-show` · `brief`
- 终端：`terminal-list` · `terminal-create` · `terminal-read` · `terminal-send` · `terminal-wait`
- 账本：`run-bindings` · `ledger-list` · `return-pending`
- 探测：`status` · `agent-context` · `search`

**等待类动作**（`ask` / `check` / `terminal-wait`）最长可阻塞约 10.5 分钟；用 `timeoutMs` 可以调小。
**选择器动作**（`gate-list` / `task-list` / `inbox` 等）缺 `runId` 时依赖 `cwd` / `ORCA_CWD` 解析工作区；`selector_ambiguous` 会返回可操作提示。

## 安全模型

- **不发明 id**：只复制 Orca `--json` 返回的 id；非零退出、空 stdout、非 JSON、`ok:false` 一律抛结构化错误。
- **单一出口**：所有 `orca` 调用只经过一个适配器，`shell:false`，发送者 `--from` 只加在需要身份的动词上。
- **破坏性动作要确认**：`reset`、`worktree-rm --force`、`terminal-close --all`、`project-setup-delete --force`、`slack-check --join` 等要求 `confirm:true`；写动作记 ledger。
- **等待类动作有上限**：`worker-wait` 上限 300000ms；`ask` / `check` / `terminal-wait` 上限 600000ms（spawn 另加 30s 宽限）。
- **不做 GitHub 写操作**：插件不 push、不创建/更新/合并 PR；PR 必须经人工批准（human PR gate）。
- **对话框动作的风险**：`browser-dialog-accept` / `computer` 对话框应答类动作会替调用方确认当前弹窗，`confirm:true` 只防未授权出手，不能判断弹窗内容是否该确认——使用前请先读对话框内容。
- **默认不启用消息回流**：`messageReturn` 关闭时不产生子进程、不写账本文件。

## 兼容性

- **DSH**：`0.2.2-rc.5` 及以上（`engines.dsh`：`>=0.2.2-rc.5 <0.3.0-0 || >=0.3.0-rc.2 <0.4.0-0`）。
- **Node.js**：`>=22.19.0`。
- **Orca**：需要可用的 `orca` CLI（`--json` 输出）；能力随 Orca CLI 版本变化。
- **平台**：Windows / macOS / Linux；Windows 下自动探测 `%LOCALAPPDATA%\Programs\orca\resources\bin\orca.exe` 与 `%USERPROFILE%\AppData\Local\Programs\orca\resources\bin\orca.exe`。

## 从源码构建与测试

```sh
npm install
npm run typecheck
npm run build
npm test
npm run lint
```

- `typecheck`：TypeScript strict。
- `build`：打包 `lib/index.mjs`。
- `test`：适配器、JSON 信封解析、发送者/动词规则、fail-closed、Hub 事件、DSH apply、状态机、打包产物冒烟；`test/live-*.test.ts` 默认跳过，设置 `ORCA_LIVE_TEST=1` 等变量指向**隔离的** Orca headless runtime 才运行。
- `lint`：换行/制表/尾随空格/行数预算/未知动词/禁止外部写模式。

## 参与贡献

如果这个插件帮到了你，欢迎点一个 Star ⭐；想改哪里就 Fork 一份动手，Bug 和功能建议直接开 [Issue](https://github.com/BioAIEvolu/dsh-orca-hub/issues)，改好欢迎提 [PR](https://github.com/BioAIEvolu/dsh-orca-hub/pulls)。提交前请：

1. 跑一遍 `npm run typecheck && npm test && npm run lint`；
2. 说明改动目的与影响面；新增 action 请同步参数表与测试；
3. 不要提交 token、密钥、个人路径或私人会话内容。

## 社区与反馈

- **Bug 与功能建议**：[GitHub Issues](https://github.com/BioAIEvolu/dsh-orca-hub/issues)
- **使用问题与讨论**：[GitHub Discussions](https://github.com/BioAIEvolu/dsh-orca-hub/discussions)

## 友情链接

- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)
- [dsh-md-studio](https://github.com/BioAIEvolu/dsh-md-studio) · [dsh-pane-find](https://github.com/BioAIEvolu/dsh-pane-find) · [dsh-superagent-ptc](https://github.com/BioAIEvolu/dsh-superagent-ptc)
- [awesome-dsh-plugin](https://github.com/BioAIEvolu/awesome-dsh-plugin)

## 风险提示与免责声明

- 本插件是 Orca CLI 的封装：它执行的 Worker、终端命令、浏览器/桌面/模拟器操作与第三方服务（Linear、Jira、Google、Slack 等）调用的**副作用由调用方负责**。
- 破坏性动作即使要求 `confirm:true`，也不代表它一定安全；请在理解参数含义后再确认。
- 使用第三方服务前请自行确认其授权范围、计费与数据合规要求。
- 本项目按 MIT 许可「按现状」提供，不附带任何明示或暗示的担保。

## 致谢

- 感谢 [Orca](https://github.com/BioAIEvolu/orca) 提供多 Agent 编排与隔离执行能力。
- 感谢 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 提供插件运行时与工具注册机制。
- 感谢所有提 Issue、PR 与反馈的使用者。

## License

[MIT](LICENSE) © BioAIEvolu
