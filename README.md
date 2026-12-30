<div align="center">

# 🔗 dsh-orca-hub

**DS Bot ⇄ Orca 多 Agent 编排中枢 · DeepSeek Harness 插件**

[![GitHub stars](https://img.shields.io/github/stars/BioAIEvolu/dsh-orca-hub?style=social)](https://github.com/BioAIEvolu/dsh-orca-hub/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/BioAIEvolu/dsh-orca-hub?style=social)](https://github.com/BioAIEvolu/dsh-orca-hub/network/members)
[![Issues](https://img.shields.io/github/issues/BioAIEvolu/dsh-orca-hub?style=flat-square)](https://github.com/BioAIEvolu/dsh-orca-hub/issues)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![DSH](https://img.shields.io/badge/DeepSeek%20Harness-0.2.2--rc.5-blue)](https://github.com/deepseek-ai/deepseek-harness)
[![Release](https://img.shields.io/badge/release-0.2.9-blue)](https://github.com/BioAIEvolu/dsh-orca-hub/releases/tag/v0.2.9)
[![English](https://img.shields.io/badge/docs-English-green)](README.en.md)

![dsh-orca-hub](docs/images/zh/banner.png)

<p align="center">
  <a href="https://github.com/BioAIEvolu/dsh-orca-hub/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/BioAIEvolu/dsh-orca-hub?style=for-the-badge&logo=github&label=Star&color=4B67B4&labelColor=2B3245"></a>&emsp;<a href="https://github.com/BioAIEvolu/dsh-orca-hub/fork"><img alt="Fork the repo" src="https://img.shields.io/badge/Fork-建个分支-4B67B4?style=for-the-badge&logo=github&labelColor=2B3245"></a>&emsp;<a href="https://github.com/BioAIEvolu/dsh-orca-hub/issues"><img alt="Open an issue" src="https://img.shields.io/badge/Issues-提个问题-4B67B4?style=for-the-badge&logo=github&labelColor=2B3245"></a>&emsp;<a href="https://github.com/BioAIEvolu/dsh-orca-hub/pulls"><img alt="Open a pull request" src="https://img.shields.io/badge/PRs-欢迎提交-4B67B4?style=for-the-badge&logo=github&labelColor=2B3245"></a>
</p>

<sub>DS Bot 负责想，Orca 负责跑。</sub>

</div>

---

## 它能帮你做什么

用 DS Bot 编排多 Agent 干活，麻烦往往不在「想」，而在执行层：worker 跑在哪、分支怎么隔离、跑到哪一步、关键节点谁来拍板。dsh-orca-hub 把 [Orca](https://github.com/stablyai/orca) 的执行能力收进一个工具 `dsh_orca_hub`（453 个动作），让 DS Bot 直接调度。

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

**当前版本**：**v0.2.9**（协调终端活性修复：自动 sender 只采用 connected/live 的 `DS Bot Orca Hub` 终端，多个 live 或只剩已退出终端时明确报错；配合 hub 自建 Run，原生 Bot Home Chat 回复可经现有 watcher 自动回到 DS Bot；对外工具 453 个 `action`）。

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

## 一个工具，453 个动作

`dsh_orca_hub` 用 `action` 选动作，其余字段是参数。453 个动作按能力分 14 组：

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
| 其它 | 15 | `return-pending` · `return-rebind` · `window-list` · `diagnostics-memory` · `mcp-list` · `ports` |
| Slack | 12 | `slack-post` · `slack-read` · `slack-find` · `slack-edit` · `slack-react` |
| Worktree | 8 | `worktree-list` · `worktree-create` · `worktree-rm` · `worktree-activate` · `worktree-current` |

> 每组数量来自 `HUB_ACTIONS` 实际清单，合计 453。每个动作允许读取哪些参数键定义在 `src/tools-action-keys.ts`；传了它不读的键会直接报 `<action> does not read: …`，不会悄悄忽略。

几个日常用得上的提醒：

- **协作动词**：`send` / `reply` / `ask` / `check` / `deny` / `dispatch` 这类协作动词会带上显式的协调者身份 `--from`；本机没指定协调终端时，`autoSender`（默认开）会在没有同名终端时自动建一个名为 `DS Bot Orca Hub` 的协调终端；复用前只接受 `connected/live` 的终端，同名但非 live 或存在多个 live 时明确报错，不会选中已退出终端。
- **选择器解析**：`gate-list`、`task-list`、`inbox` 不带 `runId` 时靠 `cwd`（或 `ORCA_CWD`）定位工作区；解析出多个候选会返回 `selector_ambiguous` 提示你指定，不会乱选。
- **T3D 运维与插件管理**：定时自动化（`automations-create` 等，需 `confirm:true`）、插件安装/更新（`plugin-install` · `plugin-update`）、Skills 安装（`skills-install`）、Bot 工具扩展（`bot-tools-add`）。
- **等待上限**：`ask` / `check` / `terminal-wait` 最长等约 10 分钟，`worker-wait` 上限 300 秒（`timeoutMs` 与 `maxWaitMs` 同义）；想短一点传 `timeoutMs` 就行。worker-wait 阻塞期间 worker 发 question 时 `attention: ["input"]` 会提前返回（`wait.reason:"attention"`），用 `worker-read` 查看并 `reply`。 同 run_code 内多个 worker-wait 可 Promise.all 真并发（仅 worker-wait 标 isConcurrencySafe）；同 run 多 worker 的 worker-result 按 payload.dispatchId 归属，workers[runId] 支持 string[]。

---

## 它是怎么工作的

分四层，各管一段：

1. **DS Bot**：只做编排决策，向 `dsh_orca_hub` 发结构化调用，不直接拼 Orca 命令行。
2. **dsh-orca-hub（本插件）**：负责动作分发、参数键白名单校验、`confirm:true` 检查、账本记录，并通过唯一的 `OrcaAdapter`（`shell:false`）调用 `orca --json`。
3. **Orca**：真正干活的一层——Run / Task / Dispatch / Gate / Worktree / Terminal / Agent 会话，以及浏览器、桌面、Linear、Slack 等外部连接。
4. **Worker**：跑在各自隔离 worktree 里的 Codex、Claude Code、Kimi Code、DSH 等 agent。

**为什么强调「单一中枢」**：插件不会再造一套 Bot、记忆或任务调度器，也不打开 Orca 自带 Bots 的自动分派。想清楚怎么做的是 DS Bot，把活干完的是 Orca 和它的 worker。

---

## 消息回流与直投唤醒

Orca worker 跑完后，结果默认会直接送回到发起它的那个会话，**开箱即用：不需要额外脚本、端口或手工配置 `schedule_script`**。

- **默认链路（收信 + 入账 + 直投唤醒）**：消息回流 watcher 默认开启（`messageReturn.enabled` 默认 `true`），自动收集 worker 交付并记入 `return-pending` 账本；内建投递器 `messageReturn.wake` 默认 `true`（未显式配置 `onDelivery` 时），在插件进程内按会话亲缘找到目标会话，通过 DSH 宿主 API `agent.followup`（回退 `agent.send` / `inbox.enqueue`）把交付直接交给该会话唤醒——走宿主内部 API，不新开子进程、不额外轮询。
- **配置开关**：
  - `messageReturn.enabled: false`：整体关闭消息回流（不建账本、不起 watcher、不做唤醒）。
  - `messageReturn.wake: false`：watcher 与账本照常工作，但**只入账不唤醒**（退回 ledger-only，可用 `return-pending` 动作手动对账消费）。
  - **显式 `onDelivery` 优先**：如果通过代码配置了自定义 `messageReturn.onDelivery` 回调函数，优先用它投递，内建唤醒自动让位。
- **会话亲缘（唤醒到哪个会话）**：只有成功 `run-create` 的会话会建立绑定：`run-create` 成功返回 `runId` 时，用执行上下文（`exec.agent`）的调用方 `sessionId` 把这个 `runId` 的唤醒目标记为该会话。**其他任何动作（`run-show`/`run-list`/`status` 等读取或非发起调用）都不写 affinity**——别的会话拿同一个 `runId` 调 `run-show` 抢不走，原属主仍照常收到。
  - **创建者唯一**：`runId` 的唤醒目标只归成功创建它的会话；后续其他会话的任何调用、重复调用都不会覆盖。
  - **无亲缘不猜测**：没有 `lastCaller`（最后调用者）回退。遇到未知 `runId`、缺少 `runId` 或从未记录过亲缘的 run，**只入账、不唤醒**，不会错投到别的会话。
  - **落盘与防抖**：映射和唤醒去重状态保存在 `statePath` 同目录的 `return-affinity.json`（`statePath` 为空时只存内存）。只在状态变化时写入、按 300ms 防抖合并落盘，并在正常退出时兜底补写；单次写盘失败不影响内存数据，也不会破坏磁盘上的旧文件。
- **失败处理与幂等**：
  - **唤醒失败保留 pending**：找不到会话 Agent 或入队（`followup`）抛异常时，账本记录保持 `pending`（`markFailed`），随时可用 `return-pending` 动作列出并对账消费，不丢交付。
  - **幂等去重（同一 requestId 不二次唤醒）**：先查账本是否已 `delivered`（已交付直接跳过）；再按账本 `requestId`（由 `runtimeId/runId/deliveryId` 组成）记入 `woken` 集合——已唤醒过的投递即使重投（哪怕账本记录被重置回 `pending`）也不会再发一次 `followup`。
  - **flush 失败只记日志、不重复唤醒**：消息通过 `followup` 入队成功后即视为投递成功；若随后的宿主会话持久化 `flush` 返回 `false` 或抛异常，只记录一条 `return.wake.flush-false` 日志，仍会标记已唤醒和 `delivered`，不退回 `pending`、不重投唤醒。
- **已知边界**：
  - 容量上限：`woken` 去重集合上限 **500** 条（按先进先出 FIFO 淘汰最旧项，极老投递若账本记录也已清理，理论上可能被重唤醒）；`runs` 亲缘映射上限 200 条。
  - **显式改绑（`return-rebind`）**：当前属主可调用 `dsh_orca_hub` 的 `return-rebind` 动作（`runId`、`toSessionId`、`confirm:true`，可选 `reason`）把该 run 的唤醒目标转给另一个会话；非属主调用返回 `policy` 被拒。每次成功改绑写入 `return-affinity.json` 的 `rebinds` 审计记录（`at` / `runId` / `from` / `to` / `actor` / `reason`）；改绑后新属主收到。
  - **验证范围**：上述链路已通过单元测试与隔离桩宿主独立验证，**尚未在真实 DSH 宿主加载下与真实 Orca watcher 全链路（peek → deliver → consume）做端到端实跑**。

---

## 外部事件源与 worker 会话补取

0.2.5 新增。做 Agent Office 这类外部看板、或者自己写脚本盯进度时，通常只想知道三件事：worker 起来没有、活交回来没有、停了没有；顺带想知道某个 run 对应 Orca 里哪个 worker 会话。频繁把整个团队状态拉一遍太重，看这一份本地 JSONL 事件文件就够了。

![外部事件流与 worker 会话补取](docs/images/zh/external-events.svg)

> 一句话边界：这两项都是运行期的内部增强，**不新增 `action`、不改既有动作的参数白名单**；事件只写本机 JSONL 文件，不向任何外部地址发网络请求。

### 外部事件流（`externalEvents`，默认关闭）

默认完全不写：只有显式设了 `externalEvents.enabled: true`，而且解析得出目标文件路径时才会写；否则不创建文件、也不创建目录。文件位置默认在 `statePath` 所在目录下的 `external-events.jsonl`（默认与 `state.json` 放在同一目录），也可以用 `externalEvents.filePath` 指定。若你把 `statePath` 显式设成 `null`（纯内存模式），需要同时给出 `filePath` 才会启用。

在插件配置（`config`）里开启的写法：

```yaml
externalEvents:
  enabled: true
  # 可选：自定义输出路径；不写则跟随 statePath 目录
  # filePath: /path/to/external-events.jsonl
```

文件格式是 JSONL（每行一个独立 JSON 对象，方便 `tail -f` 或按行读取）。目前写四类事件：

| `type` | 什么时候写 | 什么时候不写 / 去重规则 |
|---|---|---|
| `worker-started` | `worker-start` 在 Orca 侧成功返回后，带上真实 `dispatchId` | 启动失败不写；同一 `dispatchId` 只写一次（去重键 `worker-started:<dispatchId>`） |
| `worker-result` | 消息回流实际观察到一条真实 `worker_done` 交付时 | 与 DS Bot 唤醒是否成功无关——哪怕后面唤醒失败，观察到的结果也已记下；按账本 `requestId` 去重，重复投递不重复写 |
| `worker-stopped` | `worker-stop` 或 `worker-release` **真正执行成功**之后（不会假报） | `detail.action` 为 `stop` 或 `release` 加以区分；按 `dispatchId + action` 去重 |
| `worker-failed` | `worker-start`、`worker-stop`、`worker-release` 调用失败抛错时 | `detail.phase` 分别为 `worker-start` / `worker-stop` / `worker-release`，`detail.errorCode` 记录错误码；不按成功键去重，每次失败如实记一条 |

每条记录的字段保持精简：`source` 固定为 `orca-hub`、`type`、`at`（ISO-8601 时间），以及按需出现的 `runId`、`dispatchId`、`workerSessionId`、`callerSessionId`（发起调用的 DS Bot 会话）、`subject`（最长 160 字符）和 `detail`（只收字符串/数字/布尔值，字符串截到 200 字符）。值缺失时该字段直接省略，不会写出破坏 JSON 的 `undefined`。注意 `worker-failed` 不带 `workerSessionId`，`worker-start` 阶段的 `worker-failed` 也不会带 `dispatchId`（因为还没启动成功）。

下面是一条 `worker-started` 和一条 `worker-result` 的示例（示例值为占位演示，非真实标识）：

```json
{ "source": "orca-hub", "type": "worker-started", "at": "2026-12-25T02:30:00.000Z", "runId": "run_demo_01", "dispatchId": "dispatch_demo_01", "workerSessionId": "ws_demo_01", "callerSessionId": "caller_demo_01", "subject": "demo worker", "detail": { "agent": "codex", "state": "ready" } }
{ "source": "orca-hub", "type": "worker-result", "at": "2026-12-25T02:35:00.000Z", "runId": "run_demo_01", "dispatchId": "dispatch_demo_01", "workerSessionId": "ws_demo_01", "callerSessionId": "caller_demo_01", "subject": "task finished", "detail": { "deliveryType": "worker_done" } }
```

**为什么它既不会乱写上下文，也不会拖慢主流程**：

- **只记元数据，不带任务内容**：不写 worker 的 prompt、任务正文、命令行、文件路径或凭据；整对象统一过 `redactDeep` 脱敏，`subject` 里如果出现像 token 的串也会被清掉；`workerSessionId` 若长得像 `term_`、`terminal:`、`dispatch:`、`run:` 句柄会直接丢弃，不冒充会话 id。
- **写失败不拖累编排**：`append` 内部兜底捕获所有异常，永不向外抛错；磁盘写失败时返回 `false` 并**不占用**去重键，下次还能再试。
- **容量有界**：内存去重集合上限 **2000** 条；`dispatchId ↔ runId` 关联映射各限 **500** 条，先进先出淘汰。

### worker 会话补取（拿到 worker 的真实会话 id）

Orca 较新版本（例如 1.4.321）的 `worker-start` / `worker-show` 响应里常常不带 `orca_session_id`；会话 id 实际上出现在 `agent list` 的 `orcaSessionId` 字段中，而 `terminal list` 可以把 worker 启动结果里的 `term_...` 终端句柄映射到具体的 `tabId` 和 `leafId`。

0.2.5 按下面的顺序把会话 id 补上：

1. **结果直给优先**：`worker-start` 结果里若已有合法会话 id（自动识别 `orca_session_id` / `orcaSessionId` 等常见键名，**拒绝把 `term_` 终端句柄当会话 id**），直接采用并记入亲缘文件，这一步不受 `externalEvents` 开关影响。
2. **精确匹配补取（需 `externalEvents.enabled: true`）**：结果里没带会话 id 但有合法 `term_` 句柄时，用三层精确键做关联：终端句柄 → `terminal list` 对应行的 `tabId:leafId`（即 `paneKey`）→ `agent list` 里同 `paneKey` 且 `kind` 为 `terminal` 的行，并核对 `worktreeId` 与 `agent` 是否一致。**任何一环缺失、出现多行歧义、工作树或 agent 对不上，都判为未匹配**——宁可不写 `workerSessionId`，也不按目录名或时间猜。
3. **先查一次，不中再后台重试**：启动返回前会先同步查一次；没查到就放到后台定时重试（默认间隔 **3000 ms**、最多 **120 次**）。后台定时器全部 `unref()`，**不会卡住 `worker-start` 等人工去点确认弹窗，也不阻止进程退出**；一旦该 worker 被 `stop` 或 `release`，对应的补取定时器立即取消。
4. **落盘与串联**：解析到的 `runId → workerSessionId` 会写进 `return-affinity.json` 新增的 `workers` 字段（上限 **200** 条，内容变了才触发防抖落盘，重启后还能读到）。查询时先按 `dispatchId` 查内存，再回退 `runId` 查亲缘文件。

有一个细节值得知道：如果 `worker-started` 写入 JSONL 的那一刻后台还没补到会话 id，那一行里的 `workerSessionId` 就会先省略（**已写入的历史行不会回头改写**）；补到之后，后续发出的 `worker-result` 等事件就会带上它。

---

## 配置

多数场景装完即用。需要定制时，通过插件的 `apply(ctx, config)`（或同名环境变量）调整：

<details>
<summary><b>展开查看完整配置项（含环境变量与默认值）</b></summary>

| 配置项 | 环境变量 | 默认 | 说明 |
|---|---|---|---|
| `binary` | `ORCA_CLI_PATH` | 自动解析 | Orca CLI 路径（源码目录 / PATH / Windows 默认安装目录） |
| `from` | `ORCA_TERMINAL_HANDLE` | 自动 | 协调者终端 handle，作为发送类动作的 `--from` |
| `autoSender` | — | `true` | 缺 `from` 时只复用 `connected/live` 的 `DS Bot Orca Hub` 协调终端；没有同名终端才新建；同名但无 live 或多个 live 会明确报错；设为 `false` 时缺失即报 `no-sender` |
| `cwd` | `ORCA_CWD` | 进程 cwd | 传给 Orca CLI 的工作目录；无 `runId` 的选择器动作靠它定位工作区 |
| `agent` | — | — | `worker-start` 未指定时的默认 agent id |
| `setup` | — | — | `run` / `skip` / `inherit` |
| `timeoutMs` | — | `120000` | 单次 Orca CLI 调用超时（毫秒） |
| `dryRun` | — | `false` | 只记录 argv 不真正 spawn，调试用 |
| `statePath` | `ORCA_HUB_STATE_PATH` | `~/.dsh/orca-hub/state.json` | Run 绑定持久化文件；设为 `null` 则只存内存 |
| `journalMax` | — | `200` | 账本环形缓冲保留条数 |
| `onEvent` / `onLedger` | — | — | Orca 调用成功后的回调（事件 / 账本） |
| `messageReturn.enabled` | — | `true` | 消息回流总开关；默认开启（watcher 收信入账 + 内建直投唤醒，Orca 不可用时静默退避）；设 `false` 整体关闭 |
| `messageReturn.wake` | — | `true` | 内建插件内直投唤醒（`agent.followup`）；未配置显式 `onDelivery` 时生效，设 `false` 退回只入账不唤醒（ledger-only） |
| `messageReturn.onDelivery` | — | — | 自定义投递回调函数（仅程序化配置可用，YAML 无法写函数）；显式配置时优先于内建 `wake` |
| `externalEvents.enabled` | — | `false` | 外部事件 JSONL 开关；默认完全关闭（不写文件、不建目录），设 `true` 才写（见上文外部事件源一节） |
| `externalEvents.filePath` | — | `statePath` 目录下 `external-events.jsonl` | 自定义事件文件路径；`statePath` 设为 `null` 时需显式指定此项才会写 |
| `workerSessionLookup.intervalMs` | — | `3000` | worker 会话补取后台重试间隔（毫秒）；仅在开启 `externalEvents` 且结果未带会话 id 时使用 |
| `workerSessionLookup.maxAttempts` | — | `120` | worker 会话补取后台最大尝试次数；达到上限自动停止并不再重试 |

其余 `messageReturn` 子项（`runs`、`onReturnState`、`ledgerFilePath`、`watcher` 等）见 `src/index.ts`。消息回流的默认投递方式、会话亲缘规则、失败处理与已知边界见上文 [消息回流与直投唤醒](#消息回流与直投唤醒)；事件流与补取规则见 [外部事件源与 worker 会话补取](#外部事件源与-worker-会话补取)。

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

## 内嵌 skill：dsh-orca-hub-verification

包内的 `skills/dsh-orca-hub-verification/SKILL.md` 是 dsh-orca-hub 自己的 worker 端到端验证手册（15 条：热重载、workerSessionId 补取、隔离测试、清理与判定题）。插件加载时通过 DSH skill registry 以 bundled skill 注册（provider `dsh-orca-hub`、rank 600、name `dsh-orca-hub-verification`）。配套判定脚本：`node --experimental-strip-types scripts/worker-e2e-verify.mjs <evidence.json>` 对导出的 evidence JSON 逐项判 pass/fail（worker-result 带 workerSessionId、live 实体 session、清理读数等），说明见 `docs/embedded-skill.md`。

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
- `test`：覆盖适配器、JSON 信封解析、发送者规则、fail-closed、事件与账本、状态机、外部事件流脱敏与去重、worker 会话精确匹配与补取重试、打包冒烟等；`test/live-*.test.ts` 默认跳过，只有设置 `ORCA_LIVE_TEST=1` 指向**隔离的** Orca headless 环境才会执行。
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
