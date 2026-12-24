<div align="center">

# 🔗 dsh-orca-hub

**DS Bot ⇄ Orca 多 Agent 编排中枢 · DeepSeek Harness 插件**

[![GitHub stars](https://img.shields.io/github/stars/BioAIEvolu/dsh-orca-hub?style=social)](https://github.com/BioAIEvolu/dsh-orca-hub/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/BioAIEvolu/dsh-orca-hub?style=social)](https://github.com/BioAIEvolu/dsh-orca-hub/network/members)
[![Issues](https://img.shields.io/github/issues/BioAIEvolu/dsh-orca-hub?style=flat-square)](https://github.com/BioAIEvolu/dsh-orca-hub/issues)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![DSH](https://img.shields.io/badge/DeepSeek%20Harness-0.2.2--rc.5-blue)](https://github.com/deepseek-ai/deepseek-harness)
[![English](https://img.shields.io/badge/docs-English-green)](README.en.md)

![dsh-orca-hub](docs/images/zh/banner.png)

<p align="center">
  <a href="https://github.com/BioAIEvolu/dsh-orca-hub/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/BioAIEvolu/dsh-orca-hub?style=for-the-badge&logo=github&label=Star&color=4B67B4&labelColor=2B3245"></a>&emsp;<a href="https://github.com/BioAIEvolu/dsh-orca-hub/fork"><img alt="Fork the repo" src="https://img.shields.io/badge/Fork-建个分支-4B67B4?style=for-the-badge&logo=github&labelColor=2B3245"></a>&emsp;<a href="https://github.com/BioAIEvolu/dsh-orca-hub/issues"><img alt="Open an issue" src="https://img.shields.io/badge/Issues-提个问题-4B67B4?style=for-the-badge&logo=github&labelColor=2B3245"></a>&emsp;<a href="https://github.com/BioAIEvolu/dsh-orca-hub/pulls"><img alt="Open a pull request" src="https://img.shields.io/badge/PRs-欢迎提交-4B67B4?style=for-the-badge&logo=github&labelColor=2B3245"></a>
</p>

<sub>DS Bot 负责想，Orca 负责跑。</sub>

</div>

---

## 它能帮你做什么

用 DS Bot 编排多 Agent 干活，麻烦往往不在「想」，而在执行层：worker 跑在哪、分支怎么隔离、跑到哪一步、关键节点谁来拍板。dsh-orca-hub 把 [Orca](https://github.com/stablyai/orca) 的执行能力收进一个工具 `dsh_orca_hub`（452 个动作），让 DS Bot 直接调度。

### 把任务拆给多个 agent，各自在干净的 worktree 里跑

建一个 Run、拆成 Task，给 Codex / Claude Code / Kimi Code / DSH 各自开独立 worktree。主工作区干干净净，谁卡住了、谁写完了，随时查；不行的就停掉或释放。

![架构与隔离执行](docs/images/zh/architecture.png)

### 关键节点让人拍板，而不是让 agent 自己决定

合并代码、开 PR 这种事，不该由 agent 自己拍板。用 `gate-create` 在关键节点挂上决策闸，你审完 diff 和输出，再用 `gate-resolve` 放行或退回。插件本身也不碰 GitHub 写操作——不 push、不开 PR、不合并 PR。

![人工决策闸](docs/images/zh/decision-gate.png)

### 一个入口，用遍 Orca 的所有能力

除了多 Agent 编排，终端、Agent 会话、仓库与项目，以及 Linear、Jira、Google（Gmail / Calendar / Drive / Docs / Sheets / Contacts）、Slack、Android Emulator、内嵌浏览器、桌面自动化，都走同一个 `dsh_orca_hub` 调用，不用为每类能力再装一套桥。

![能力地图](docs/images/zh/capabilities.png)

### 出错时停下，而不是假装成功

只复制 Orca `--json` 真正返回的 id，不发明 id。非零退出、空输出、非 JSON、`ok:false` 一律转成结构化错误抛回给调用方。破坏性动作必须显式传 `confirm:true`，写动作记进账本，事后查得到。

![fail-closed 分支](docs/images/zh/fail-closed.png)

---

## 三分钟跑起来

**前置条件**：已安装并运行 [Orca](https://github.com/stablyai/orca)（`orca` CLI 在 PATH 里，或用 `ORCA_CLI_PATH` 指定）；DSH `0.2.2-rc.5+`。

**安装**（三选一）：

| 方式 | 命令 / 入口 |
|---|---|
| 插件市场 | DSH 设置 → 插件 → 市场，搜索 `dsh-orca-hub` |
| GitHub | `dsh plugin --profile desktop add github:BioAIEvolu/dsh-orca-hub` |
| npm | `dsh plugin --profile desktop add dsh-orca-hub` |

装完重启 DSH Desktop，会话里就能调用 `dsh_orca_hub`。

**第一次调用**：给它一个目标，拿到 runId 后拆任务、起 worker：

```json
{ "action": "run-create", "objective": "把登录页的回归测试补全" }
```

```json
{ "action": "task-create", "runId": "<runId>", "title": "补测试", "spec": "覆盖登录失败与重试分支" }
```

```json
{ "action": "worker-start", "taskId": "<taskId>", "agent": "codex", "worktree": "new-top-level" }
```

返回形如 `{ "ok": true, "action": "run-create", "data": { … } }`；失败则是 `{ "ok": false, "error": { … } }`。

![典型闭环](docs/images/zh/workflow.png)

---

## 一个工具，452 个动作

`dsh_orca_hub` 用 `action` 选动作，其余字段是参数。452 个动作按能力分 14 组：

| 组 | 数量 | 代表 action |
|---|---:|---|
| 平台 / 系统工具 | 147 | `environment-add` · `automations-create` · `serve-service-install` · `plugin-install` · `skills-install` · `bot-tools-add` · `claude-teams` |
| 内嵌浏览器自动化 | 65 | `browser-snapshot` · `browser-click` · `browser-type` · `browser-tab-*` · `eval` · `exec` |
| Google 系 | 39 | `gmail-*` · `calendar-*` · `drive-*` · `docs-*` · `sheets-*` · `contacts-find` |
| 编排核心 | 35 | `run-create` · `task-create` · `worker-start` · `worker-wait` · `gate-create` · `gate-resolve` · `approve` |
| Linear | 34 | `linear-issue` · `linear-search` · `linear-create` · `linear-save-issue` · `linear-comment-*` |
| Jira | 21 | `jira-issue` · `jira-search` · `jira-create` · `jira-status-set` · `jira-comment-*` |
| 仓库 / 项目 / 文件 | 19 | `repo-list` · `repo-add` · `project-list` · `file-diff` · `workspace-cleanup-run` |
| Agent 会话 | 13 | `agent-installed` · `agent-models` · `agent-launch` · `agent-list` · `agent-send` · `agent-wait` |
| Terminal | 13 | `terminal-list` · `terminal-create` · `terminal-send` · `terminal-wait` · `terminal-daemon-restart` |
| Android Emulator | 16 | `emulator-launch` · `emulator-ax` · `emulator-tap` · `emulator-type` · `emulator-logcat` |
| 桌面自动化 | 16 | `computer-click` · `computer-type` · `computer-key` · `computer-wait` · `computer-permissions` |
| 其它 | 14 | `return-pending` · `window-list` · `diagnostics-memory` · `mcp-list` · `ports` |
| Slack | 12 | `slack-post` · `slack-read` · `slack-find` · `slack-edit` · `slack-react` |
| Worktree | 8 | `worktree-list` · `worktree-create` · `worktree-rm` · `worktree-activate` · `worktree-current` |

> 每组数量来自 `HUB_ACTIONS` 实际清单，合计 452。每个动作允许读取哪些参数键定义在 `src/tools-action-keys.ts`；传了它不读的键会直接报 `<action> does not read: …`，不会悄悄忽略。

几个日常用得上的提醒：

- **协作动词**：`send` / `reply` / `ask` / `check` / `deny` / `dispatch` 这类协作动词会带上显式的协调者身份 `--from`；本机没指定协调终端时，`autoSender`（默认开）会自动建一个名为 `DS Bot Orca Hub` 的协调终端。
- **选择器解析**：`gate-list`、`task-list`、`inbox` 不带 `runId` 时靠 `cwd`（或 `ORCA_CWD`）定位工作区；解析出多个候选会返回 `selector_ambiguous` 提示你指定，不会乱选。
- **T3D 运维与插件管理**：定时自动化（`automations-create` 等，需 `confirm:true`）、插件安装/更新（`plugin-install` · `plugin-update`）、Skills 安装（`skills-install`）、Bot 工具扩展（`bot-tools-add`）。
- **等待上限**：`ask` / `check` / `terminal-wait` 最长等约 10 分钟，`worker-wait` 上限 300 秒；想短一点传 `timeoutMs` 就行。

---

## 它是怎么工作的

分四层，各管一段：

1. **DS Bot**：只做编排决策，向 `dsh_orca_hub` 发结构化调用，不直接拼 Orca 命令行。
2. **dsh-orca-hub（本插件）**：负责动作分发、参数键白名单校验、`confirm:true` 检查、账本记录，并通过唯一的 `OrcaAdapter`（`shell:false`）调用 `orca --json`。
3. **Orca**：真正干活的一层——Run / Task / Dispatch / Gate / Worktree / Terminal / Agent 会话，以及浏览器、桌面、Linear、Slack 等外部连接。
4. **Worker**：跑在各自隔离 worktree 里的 Codex、Claude Code、Kimi Code、DSH 等 agent。

**为什么强调「单一中枢」**：插件不会再造一套 Bot、记忆或任务调度器，也不打开 Orca 自带 Bots 的自动分派。想清楚怎么做的是 DS Bot，把活干完的是 Orca 和它的 worker。

---

## 配置

多数场景装完即用。需要定制时，通过插件的 `apply(ctx, config)`（或同名环境变量）调整：

<details>
<summary><b>展开查看完整配置项（含环境变量与默认值）</b></summary>

| 配置项 | 环境变量 | 默认 | 说明 |
|---|---|---|---|
| `binary` | `ORCA_CLI_PATH` | 自动解析 | Orca CLI 路径（源码目录 / PATH / Windows 默认安装目录） |
| `from` | `ORCA_TERMINAL_HANDLE` | 自动 | 协调者终端 handle，作为发送类动作的 `--from` |
| `autoSender` | — | `true` | 缺 `from` 时自动复用/创建标题为 `DS Bot Orca Hub` 的协调终端；设为 `false` 时缺失即报 `no-sender` |
| `cwd` | `ORCA_CWD` | 进程 cwd | 传给 Orca CLI 的工作目录；无 `runId` 的选择器动作靠它定位工作区 |
| `agent` | — | — | `worker-start` 未指定时的默认 agent id |
| `setup` | — | — | `run` / `skip` / `inherit` |
| `timeoutMs` | — | `120000` | 单次 Orca CLI 调用超时（毫秒） |
| `dryRun` | — | `false` | 只记录 argv 不真正 spawn，调试用 |
| `statePath` | `ORCA_HUB_STATE_PATH` | `~/.dsh/orca-hub/state.json` | Run 绑定持久化文件；设为 `null` 则只存内存 |
| `journalMax` | — | `200` | 账本环形缓冲保留条数 |
| `onEvent` / `onLedger` | — | — | Orca 调用成功后的回调（事件 / 账本） |
| `messageReturn.enabled` | — | `true`（W2689 开箱即用） | 消息回流 watcher 总开关；**默认开启**——Orca 可用即自动启动，不可用时静默退避不报错；显式设 `false` 关闭 |

messageReturn 的 runs、onDelivery、onReturnState、ledgerFilePath、watcher 等子项见 src/index.ts。

**开箱即用（W2689）**：装上插件、不写任何配置，消息回流即默认工作——watcher 自动启动（缺省通过协调终端 handle 拉起 Orca check --peek 轮询；本机没有 Orca CLI 时静默退避，不报错、不产生残留），worker 交付经 return-pending 账本入收件箱；投递回调（onDelivery）无需配置——账本 pending 记录由 return-pending 动作对账消费。想要旧行为（完全关闭），在 cordis.patch.yml 里写 messageReturn.enabled: false。

</details>

---

## 安全模型

写代码和跑自动化，最怕「悄悄帮你做了」。这个插件的边界定得很死：

- **不发明 id**：只透传 Orca `--json` 返回的标识；非零退出、空 stdout、非 JSON、`ok:false` 一律走结构化错误。
- **单一出口**：所有 Orca 调用只经过 `OrcaAdapter`，`shell:false`，避免 shell 拼接注入；发送者 `--from` 只加在确实需要身份的动词上。
- **破坏性动作要确认**：`reset`、`worktree-rm --force`、`terminal-close --all`、`project-setup-delete --force`、`environment-rm` 等必须传 `confirm:true`；写动作进账本。
- **不碰 GitHub 写操作**：不 push、不创建/更新/合并 PR。PR 必须人来拍板。
- **对话框动作想清楚再点**：`browser-dialog-accept` 或桌面弹窗应答类动作会替你确认当前弹窗。`confirm:true` 只表示「允许执行」，不代表弹窗内容安全——先看清弹窗写了什么。

---

## 兼容性

- **DSH**：`0.2.2-rc.5` 及以上（`engines.dsh`：`>=0.2.2-rc.5 <0.3.0-0 || >=0.3.0-rc.2 <0.4.0-0`）。
- **Node.js**：`>=22.19.0`。
- **Orca**：需可用的 `orca` CLI（支持 `--json`）；具体动作可用性随本机 Orca CLI 版本变化。
- **系统**：Windows / macOS / Linux。Windows 下会自动查找 `%LOCALAPPDATA%\Programs\orca\resources\bin\orca.exe` 等默认安装位置。

---

## 从源码构建与测试

```sh
npm install
npm run typecheck
npm run build
npm test
npm run lint
```

- `typecheck`：TypeScript strict 检查。
- `build`：产出打包文件 `lib/index.mjs`。
- `test`：覆盖适配器、JSON 信封解析、发送者规则、fail-closed、事件与账本、状态机、打包冒烟等；`test/live-*.test.ts` 默认跳过，只有设置 `ORCA_LIVE_TEST=1` 指向**隔离的** Orca headless 环境才会执行。
- `lint`：检查换行、制表符、尾随空格、行数预算、未知动词与禁止的外部写模式。

---

## 参与贡献

用着顺手就点个 Star ⭐，也欢迎 Fork 回去改。碰到 bug 或有想法，直接开 [Issue](https://github.com/BioAIEvolu/dsh-orca-hub/issues)；改好了提 [PR](https://github.com/BioAIEvolu/dsh-orca-hub/pulls)。提交前麻烦过一遍：

1. `npm run typecheck && npm test && npm run lint` 全绿；
2. PR 里写清改动目的和影响面；新增 action 同步更新参数键表与测试；
3. 别提交 token、密钥、本机私人路径或私人会话内容。

---

## 社区与反馈

- **Bug 与功能建议**：[GitHub Issues](https://github.com/BioAIEvolu/dsh-orca-hub/issues)
- **项目介绍与讨论**：[Orca 主仓 Show & Tell 帖](https://github.com/stablyai/orca/discussions/75211)

---

## 友情链接

- 上游与宿主：[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) · [DS Bot](https://github.com/Fei-Craft/DS-Bot) · [Orca](https://github.com/stablyai/orca)
- 社区目录：[awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)
- 同系列插件：[dsh-md-studio](https://github.com/BioAIEvolu/dsh-md-studio) · [dsh-pane-find](https://github.com/BioAIEvolu/dsh-pane-find) · [dsh-superagent-ptc](https://github.com/BioAIEvolu/dsh-superagent-ptc)

---

## 风险提示与免责声明

- 本插件封装 Orca CLI：它启动的 Worker、执行的终端命令、浏览器/桌面/模拟器操作，以及发往 Linear、Jira、Google、Slack 等第三方服务的请求，**其后果由调用方自行承担**。
- 标了 `confirm:true` 的动作只是「需要显式确认」，不代表绝对安全；确认前请看清参数。
- 接入第三方服务前，请自行确认授权范围、计费与数据合规要求。
- 本项目按 MIT 许可「按现状」提供，不附带任何明示或暗示担保。

---

## 致谢

- 感谢 [DS Bot](https://github.com/Fei-Craft/DS-Bot) 提供多 Bot 协作的团队环境与本插件服务的编排宿主场景，让「人管目标、Bot 分工」真正跑起来。
- 感谢 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 提供插件运行时、工具注册机制与开放生态。
- 感谢 [Orca](https://github.com/stablyai/orca) 提供多 Agent 编排、worktree 隔离与执行基础设施——本插件的能力底座来自 Orca。
- 感谢每一位提 Issue、发 PR、点 Star 或留下使用反馈的朋友。

---

## License

[MIT](LICENSE) © BioAIEvolu
