# dsh-orca-hub

DS Bot 为唯一中枢、通过 DSH 插件协调与控制 Orca 的插件。DS Bot Chief 通过 `dsh_orca_hub` 工具创建一个 Orca Run、拆分任务、在独立 Worktree 上启动 Codex / Claude Code / Kimi Code / DSH Worker，并读取状态、输出、闸门（decision gate），全程不创建第二套 Bot/记忆/调度中枢。

## 架构

```
DS Bot Chief (唯一中枢)
  │  dsh_orca_hub 工具（DS Bot 原生插件）
  ▼
dsh-orca-hub (DSH 插件 + DS Bot 原生插件双入口)
  │  单一适配器 OrcaAdapter（仅此处 spawn）
  ▼
orca orchestration (run-create / task-create / worker-start / worker-show / worker-read / gate-*)
  │
  ▼
Orca Run / Task / Dispatch / Worktree / Event Log
  │
  ├─ codex
  ├─ claude
  ├─ kimi
  └─ dsh
```

- **不双中枢**：Orca 只保留执行/隔离/状态/闸门，不启用 Orca 原生 Bots 的自动分派与独立记忆。
- **单一出口**：所有真实 `orca.exe` 调用只经过 `src/orca-adapter.ts`；`shell:false`、每一步拼装 `--json`、发送者 `--from` 只加在需要身份的动词上，缺失即 `no-sender` 失败关闭。
- **不伪造**：只复制 Orca `--json` 返回的 id；非零退出、空 stdout、非 JSON、`ok:false` 一律抛结构化错误。
- **无 GitHub 写操作**：插件不 push、不创建/更新/合并 PR；停在人工 PR 闸。

## 双入口

1. **DSH 插件入口（唯一注册路径，W2319 起单一插件条目）**：导出 `name`、`inject = ['tools']`、`apply(ctx, config)`，无条件向 `ctx.tools.register` 注册 `dsh_orca_hub` 工具（DS Bot 会话同样可见；不再经 `dsBotPlugins` 注册 DS Bot 原生插件，插件页不再出现「Orca Hub」条目）。
2. **可选桥（不在 `apply` 内注册）**：`createDsBotPluginSpec()` / `registerDsBotPlugin(ctx)` / `createDsBotMount()` 保留为直接调用方可选桥（`toolPrefixes: ['dsh_orca_hub']`、`execution: 'trusted-worker'`），供需要 DS Bot 原生插件的宿主自取；原 DSBOT_SYSTEM_PROMPT 的编排约定（单一协调者、PR 须人批准等）已并入工具描述。

## 动作面（`dsh_orca_hub`；W2279 起统一为 dsh_orca_hub，历史记录中曾名 dsh_orca）

| action | 参数 | 说明 |
|---|---|---|
| `status` | — | Orca 运行时状态 |
| `run-create` | `objective` | 创建并绑定 Run |
| `run-show` / `run-list` / `run-use` | `runId` | 查看/列出/切绑 Run |
| `task-create` | `spec`, `title?`, `deps?`, `parent?`, `runId?` | 建任务 |
| `task-list` | `runId?`, `status?`, `ready?`, `brief?` | 列任务 |
| `task-update` | `taskId`, `status`, `result?`, `runId?` | 更新任务状态 |
| `worker-start` | `agent`, `taskId` 或 `spec`, `worktree?`, `name?`, `repo?`, `model?`, `effort?`, `setup?`, `keepOpen?` | 启动 Worker |
| `worker-show` / `worker-read` | `dispatchId`, `source?`, `cursor?`, `limit?` | 观测 Worker |
| `worker-stop` / `worker-release` | `dispatchId` | 停止/释放 Worker |
| `gate-create` | `taskId`, `question`, `options?` | 建决策闸 |
| `gate-resolve` | `gateId`, `resolution` | 处置决策闸 |
| `gate-list` / `inbox` | `runId?` | 查询 |
| `terminal-list` | `worktree?` | 列出 Orca 实时终端，取得 Chief 的 `--from` handle |
| `terminal-create` | `worktree?`, `title?`, `command?`, `keepOpen?` | 在 Orca 创建协调者终端并返回 handle |

### W2105 P1 扩充（2026-12-18，dsh_orca_hub 22 → 55 action；verbs 全部按 Orca 1.4.312 --help 实测）

| 组 | action | 关键参数 |
|---|---|---|
| orchestration 协作 | `send` / `reply` / `ask` / `check` | `subject`+`to` / `messageId`+`body` / `question`+`to` / `terminal`（身份句柄，check 会消费邮件） |
| orchestration 派工 | `dispatch` / `dispatch-show` / `brief` / `worker-list` / `worker-keep-open` / `worker-abandon` | `taskId`+`to` / `taskId` / `dispatchId` / `runId?`+`terminalState?` / `dispatchId` / `dispatchId` |
| 编排状态 | `run-current` / `request-show` / `reset` | `full?` / `requestId` / `scope`（任意 scope 都需 `confirm:true`，DESTRUCTIVE——CLI 无 run 级范围） |
| worktree | `worktree-list` / `worktree-create` / `worktree-show` / `worktree-rm` / `worktree-ps` | `repo?`+`limit?` / `name`+`repo\|project` / `worktree` / `worktree`+`force?`（需 `confirm:true`，DESTRUCTIVE） / `since?`+`agentWait?` |
| terminal | `terminal-read` / `terminal-send` / `terminal-wait` / `terminal-close` | `terminal`（全部必填）+`lineCursor?` / `terminal`+`text` / `terminal`+`waitFor` / `terminal\|worktree+all`（后者需 `confirm:true`，DESTRUCTIVE） |
| agent | `agent-installed` / `agent-models` / `agent-launch` / `agent-list` / `agent-show` / `agent-read` / `agent-send` / `agent-wait` | `worktree?` / `agent` / `agent`+`worktree`（必填） / `worktree?`+`state?` / `sessionId` / `sessionId`+`limit?` / `sessionId`+`text` / `requestId`+`timeoutSeconds?` |
| file / 探测 | `file-diff` / `agent-context` | `path`（开 UI 标签页，不返回 diff 内容）/ `query`+`detail?`（命令 schema 探测；detail 必须与 query 同用，只返回匹配条目） |
| W2125：编排收尾 | `approve` / `project-list` / `project-setups` / `project-setup-existing-folder` / `repo-add` / `repo-list` / `repo-show` | `dispatchId`+`approvalId`+`reason`+`confirm`（Orca "Let coordinators approve" 门控） / — / `project?`+`host?` / `project`+`host`+`path` / `path`+`kind?` / — / `repo` |
| W2127：terminal 余量 | `terminal-show` / `terminal-rename` / `terminal-set-pane-title` / `terminal-split` / `terminal-switch` | `terminal` 全部必填；split 带 `--command` 需 `confirm`（执行效果）；switch 仅用户要求时调用 |
| W2127：worktree 余量 | `worktree-activate` / `worktree-current` / `worktree-set` | `worktree` / — / `worktree`+`displayName/issue/pr/linearIssue/comment/workspaceStatus/unread/read`（"null" 清除） |
| W2127：agent hooks | `agent-hooks-on` / `agent-hooks-off` / `agent-hooks-prepare-codex` / `agent-hooks-status` | on/off 需 `confirm`（全局状态）；prepare-codex 无 --json |
| W2127：file / setup / repo | `file-open` / `file-open-changed` / `project-setup-clone/create/delete/update` / `repo-hide/unhide/search-refs/set-base-ref/set` | `path`+`line?/column?/focus?`（column 需 line）/ `mode?`+`worktree?`+`focus?` / 各必填见参数表；setup-delete `--force` 需 `confirm`；repo-set `visibility` 枚举 show\|hide\|inherit |

W2107 修正：agent-context 按真实形态（无信封裸 JSON 文档）解析；reply 的 `messageId`、terminal-read 的 `lineCursor` 等参数表与 handler 一致性闸已固化测试。协作类动作（send/reply/ask/deny/dispatch/run-current/dispatch-show）强制显式 `--from`；terminal-send/check 会记 ledger。

### W2110 加固（2026-12-18）

- stdin 大载荷写入前挂 error handler（子进程提前退出不再崩调用进程）；argv 预检不再豁免 stdin 路径。
- terminal-wait 的钳制同步作用于 CLI flag 与 spawn 上限；reset 全部 scope、terminal-close --worktree+--all、worktree-rm --force 需要 `confirm:true`。
- run-current/dispatch-show（senderAuto:false）缺句柄时 fail fast，不隐式创建协调终端；check 默认带 hub 自身句柄（显式 terminal 可覆盖）。
- agent-context `detail` 必须与 `query` 同用（全文档 ~357K 字符不再单独放行）。
- 等待类动作（ask/check/terminal-wait）的 `timeoutMs` 已在参数表声明并写明阻塞上限（~10.5 分钟）。
- CLI 成功但缺 id 的编排动作也留 `failed` ledger 终态；lint 扫描扩展到全部 src 文件并支持带数字动词。

### W2129/W2131：Linear + Jira（85 → 118 → 139 action）

- W2129：Linear 33 条接入（13 读＋20 写；`linear connect` 凭据类跳过不接），写动作严格 `confirm:true`＋ledger；长 body 走 stdin；URL userinfo 脱敏覆盖全部收据。
- W2131：Jira 21 条接入（11 读＋10 写；`jira connection` 为只读连接状态探针），save-issue `--description` 同样走 stdin；label 参数 string/array 双形态；A1/A5 闸扩至四 tools 文件与三 hub 文件。

### W2135/W2137：Google 系 30 条（139 → 169 action）

- gmail 7（archive/draft/label/mark-read/read/search/send）、google 3（bot/default/status）、calendar 7（list/get/create/update/delete/respond/suggest-time）、contacts find、drive 6（search/list/read/mkdir/move/share）、docs 3（read/replace/comment）、sheets 3（read/write/upsert）。
- 凭据/OAuth 四条跳过：google connect、client export、client import、disconnect（token 路径留用户）。
- 写动作严格 `confirm:true`＋ledger；长正文/--values-file 走 stdin（仅实际发送才换 flag）；gmail-send 用独立 kind `gmail-sent`；gmail/drive read 的下载与读双形态按 help 区分；google-bot 支持 --on/--off。
- 两批的 34/21 条 CLI 全部从 W2123 存档 help 逐条取证；真实 Linear/Jira 授权未做，验收待用户授权。

### W2139/W2142：Slack + emulator 28 条（169 → 197 action）

- W2139：Slack 12（attach/canvas/check/delete/edit/find/list/pin/post/react/read/scheduled）＋ emulator 16（attach/ax/button/devices/exec/gesture/install/kill/launch/list/logcat/permissions/rotate/shutdown/tap/type），flags 全部从 W2123 存档 help 取证；写动作严格 `confirm:true`＋ledger（Slack 写以 bot 身份发消息、emulator 写驱动真机——授权边界待用户定）；长正文 `--text-file -`＋stdin（仅实际发送才换 flag）；slack-scheduled 双形态按 `cancel` 参数区分读写；slack-check `--join` 需 confirm（bot 加入频道是对外副作用）。
- W2142（W2140 阻断修复）：28 条补进 `HUB_ACTIONS`（此前只在工具描述里，宿主动作枚举全部拒绝），动作表闸建立（7 个 tools 文件 case 全集双向相等）＋真补 13 条测试。
- W2145 修正：emulator-tap 坐标按 help 归一化 0..1（help 原文「Tap at normalized 0..1 coords」，W2139 时「像素坐标无上限」的前提有误）；slack-read 的 `downloadId` 不带 `download:true` 直接拒绝（不再静默当普通读）。

### W2145：B3 只读组 15 条（197 → 212 action）

- bot 只读 5（asks/chats/connectors/list/tools）、automations 只读 4（list/runs/show/trigger-options）、artifacts list、account list、auth status、skills 只读 3（get/installed/list）；纯读不记 ledger。
- 跳过并记录理由：automations watch-pr（help 注明会创建一次性等待自动化——服务端副作用，非纯读，留待与写动作同批单独设计）、bot-connectors `--offer/--workspace`（`--offer` 在聊天里放 Connect 卡片，对话副作用）、artifacts `--api-url`（help 未标注取值形态，无法取证）、account/auth/skills 的写与凭据类（104 条不建议项，排最后单独设计）。
- 枚举校验：account `--agent` claude|codex|opencode|devin|antigravity、automations-trigger-options `--source` slack|github|linear；skills-get `--full`/`--reference` 互斥（help 形态 `[--full | --reference <name>]`）。

### W2147：B4 顶层浏览器自动化 43 条（197 → 212 → 255 action）

- 读 11 不记 ledger：get / is / snapshot / screenshot / full-screenshot / console / wait＋tab list/current/show/annotations。
- 写 32 严格 `confirm:true`＋ledger（作用于 Orca 内嵌浏览器实页）：元素操作 click/dblclick/check/uncheck/fill/clear/type/inserttext/keypress/hover/focus/highlight/select/select-all/drag/scroll/scrollintoview，导航 back/forward/goto，download/upload，viewport 与 set device/media/offline，capture start/stop，tab create/close/switch/move。写动作可带 `expectUrl`（先核对当前 URL 再动手，help 原生守卫）。
- fill 长值走 `--value-stdin`＋stdin（仅实际发送才换 flag，W2133 规则）；browser-type 无 stdin 形态，长文本留 argv 由 30K 预检兜底。
- **安全敏感未接（单列待单独设计）**：eval/exec（页面内任意 JS/命令）、cookie 读写（get/delete/import/refresh/set——cookie 即凭据）、storage 读写清（get 可读出 token 类数据，set/clear 破坏页面状态）、network 与 intercept（截获/篡改请求含认证头）、wait `--fn`（页面内执行 JS，与 eval 同类）。**第二批待排**：tab profile 组 ×7（profile delete 破坏会话数据）、mouse 坐标组 ×5（与元素级能力重叠）、find（语义定位+复合动作需单独设计）、dialog accept/dismiss（可能确认危险对话框）、geolocation/extension 等。
- flags 全部从 W2123 存档 help 逐条取证；新层 orca-adapter-browser / hub-browser / tools-browser（344/180/231 行），链扩至九节。

### W2150/W2152：浏览器参数类型修复 ＋ 第二批 20 条（255 → 275 action）

- W2150 阻断修复：17 个参数键类型声明改正确（12 boolean＋5 number）；新增「全部动作 MIN_ARGS 先过发布 schema 校验再进 handler」测试；goto/tab-create 导航 URL 协议白名单（只放行 http/https，大小写不敏感）。
- W2152 第二批 20 条：tab-profile ×7（list/show 读；create/clone/set/use-default/delete 写，profile 删除为 DESTRUCTIVE 写）、mouse ×5（click/down/move/up/wheel，坐标为 viewport CSS 像素，down/up 的 button 多两值 back/forward）、find（locator/action 无枚举按 help 透传）、dialog accept/dismiss、geolocation、extension list/reload（二选一：位置 id 或 --path，reload 永不安装）、browser identity get/set（clean|native）。
- **dialog-accept 风险明示（W2154 A4）**：browser-dialog-accept / computer 对话框应答类动作会替调用方确认当前弹窗——弹窗可能是删除、提交、授权等危险确认；confirm:true 闸只防「未授权就出手」，不能判断弹窗内容是否该确认。使用前必须先读对话框内容（snapshot/get-app-state）再决定，W2147 曾将此类列为需单独设计、W2152 按 help 形态接入时未加额外闸——调用方自担弹窗语义判断。
- 读 4 不记 ledger（profile-list/show、extension-list、identity-get），写 16 严格 `confirm:true`＋ledger。
- 参数表校验测试改为遍历 HUB_ACTIONS（含 22 个 legacy 编排动作，W2105_ACTIONS 只覆盖 233 的缺口补上），校验器补 array-items 与 required 检查（同源但不等价，宿主为准）。

## 配置（apply 的 config 或环境变量）

- `binary` / `ORCA_CLI_PATH`：Orca CLI 路径（缺省解析源码/Windows 默认安装/ PATH）。
- `from` / `ORCA_TERMINAL_HANDLE`：协调者终端 handle；发送类动词缺失时默认 `autoSender` 自动复用/创建标题为 `DS Bot Orca Hub` 的协调者终端（handle 从 Orca 返回中复制，不发明）；`autoSender: false` 时缺失即拒绝（`no-sender`）。无窗口/无 cwd 工作区的 headless 场景会先 `worktree ps` 取第一条 worktree selector 再建终端。
- DS Bot Chief 也可显式用 `terminal-list`（`hub.resolveSenderHandle()`）或 `terminal-create`（`hub.createSenderTerminal()`）拿 handle 后写入 `ORCA_TERMINAL_HANDLE`/config `from`。
- `agent`：`worker-start` 缺省 agent id。
- `setup`：`run|skip|inherit`。
- `timeoutMs`：单次 CLI 超时，默认 120000。
- `dryRun`：只记录 argv，不 spawn。
- `onEvent` / `onLedger`：仅在 Orca 调用成功后触发，供 DS Bot 任务板/长期记忆消费。

## 校验

```sh
npm run typecheck
npm run build
npm test
npm run lint
```

- **类型检查**：TypeScript strict，0 错误。
- **单测**：适配器、JSON 信封解析、发送者/动词规则、fail-closed、Hub 事件、DSH apply、DS Bot mount、状态机、打包产物冒烟。
- **Lint**：`scripts/lint.mjs` 检查换行/制表/尾随空格/文件行数预算/未知动词/禁止外部写模式。
- **实机契约测试**（默认跳过）：设置 `ORCA_LIVE_TEST=1`、`ORCA_TEST_PROFILE`、`ORCA_TEST_FROM`、`ORCA_CLI_PATH` 指向**隔离的** Orca headless runtime 后运行 `test/live-orca.test.ts` 与 `test/live-e2e.test.ts`，不触碰用户默认 Orca profile。`live-e2e` 实际跑通 Run → Task → Worker Start（Codex，新顶层 Worktree）→ Task List（dispatched）→ Worker Show → Worker Stop → Worker Release，并接受 `worker-read` 在 Worker 进程已更替时返回 `worker_identity_changed` 的 fail-closed 行为。
- **有限形式化模型**：`src/state.ts` 定义 6 态任务迁移关系；`test/state.test.ts` 穷举 36 对迁移并验证 completed 终止态与所有状态可达。当前环境未安装 Lean/PLA+，未宣称完成 Lean 证明。


## 实测证据（2026-12-17）

| 校验 | 结果 |
|---|---|
| `tsc --noEmit` | exit 0（strict） |
| `node scripts/build.mjs` | `lib/index.mjs` 构建成功 |
| `node scripts/lint.mjs` | LINT PASS · 9 source files |
| `node --experimental-strip-types --test test/*.test.ts` | 36 tests · 34 pass · 0 fail · 2 skip（live 默认跳过） |
| 隔离 Orca headless live 契约 `test/live-orca.test.ts` | PASS（status / run-list / run-create / task-create / task-list / 错误路径 fail-closed） |
| 隔离 Orca headless live E2E `test/live-e2e.test.ts` | PASS（Run → Task → worker-start(codex, new-top-level) → task-list(dispatched) → worker-show → stop → release） |
| 真实 Cordis Context 上执行 apply（无 dsBotPlugins 服务） | 注册 `dsh_orca_hub` 成功，未抛异常（验证 `ctx.get`-only 访问不会触发未注入服务属性异常） |
| 真实 Cordis Context + `ctx.provide('dsBotPlugins')` | `dsh_orca_hub` 1 个 + DS Bot 插件 1 个均注册成功 |
| 有限形式化模型 | `src/state.ts` 6 态迁移关系 36 对穷举一致；completed 为终止态；全部状态从 pending 可达（Lean 未安装，未宣称 Lean 证明） |
| 真实 DSH web host（0.2.2-rc.5）加载插件 | 临时 DSH_HOME 的 web profile 装配 `dsh-orca-hub` 后启动无 activation warning，`dsh_orca_hub` 工具注册成功（修复了 raw JSON Schema 与 `this.layers` 方法绑定两处真实宿主问题） |
| 真实 Cordis `ctx.inject(['dsBotPlugins'])` 晚绑定 | 先挂插件、后 `ctx.provide('dsBotPlugins')` 时 `dsh_orca_hub` 在 DS Bot 服务可用后注册成功 |
| 本机默认 Orca profile（已安装 1.4.311，headless serve） | 通过插件 bundle 实跑 Run → Task → worker-start(codex, 新顶层 Worktree, repo=plugin 仓库) → worker-show(state=ready, liveness=live) → task-list(dispatched) → worker-stop(stopped) → worker-release(released) |
| 真实 DSH web host + ds-bot 0.4.13 | 临时 DSH_HOME 同时装配 ds-bot 与插件后启动，日志输出 `[dsh-orca-hub] DS Bot plugin dsh_orca_hub registered`，无 activation warning |
W2333 方案 A：`return-pending` 是结果回流账本的只读出口（纯账本动作，不 spawn CLI），返回未投递交付并标记已消费（幂等）。

| 桌面 profile 安装 | `dsh plugin --profile desktop add link:<本地 dsh-orca-hub 路径>` 已写入 `dependencies` 与 `dsh.profile.bundles`（`package.json`、`pnpm-lock.yaml` 已备份），桌面宿主已实测加载（dsh_orca_hub/dsh_orca_hub 可用） |

### W2366/W2372：B2 T1 只读余量 19 条（303 → 322 action）

- 外部/GUI 只读：vm env doctor（禁 --run-setup）、tab profile list/show、pair devices、search（--fresh 只重建本地索引；--index-status 未接，下批）、environment status、workspace cleanup preview/report（只读预览/报表；cleanup run 是写，未接）、reference find（--worktree/--repo 二选一，help 明示）/list、plugin list/inspect/validate、plugin catalog list、plugin release-entry（<dir> 必填位置参数；W2381 起不收 --environment/--pairing-code——CLI 对本地文件动作拒绝远端参数）、speech openai-key status、bot import sources/read（<file|folder|->）、bot google-setup show。
- W2370 阻断修正（W2372）：两段命令的 flags 不带子命令词、三段命令按 B1 口径（动词表前两段＋flags 第三段）；动作名与 CLI 子命令词的对应已由 19 条逐动作 argv 断言钉住（删 flag/改词/退回连字符组名必红）。

独立评审 3 轮（reviewer / reviewer2 / reviewer3）的发现均已落实：DS Bot 服务改 `ctx.get` 访问、DS Bot 接线错误不再静默、gate-create 无 id 时 fail-closed、Orca 错误码保留、补 terminal-list/terminal-create 取 Chief handle 路径、补测试与 lint 白名单。

## 已知边界

- 隔离 Orca 测试环境已装 Codex/Claude/Kimi/DSH/OpenCode/Copilot 的 CLI 检测项；`live-e2e` 只验证 Worker 启动到可观测/停止/释放，**没有**验证 Worker 实际完成编码任务并产出可审 Diff（需要真实模型轮次与人工 PR 闸）。
- 未自动写 DS Bot `coordination.sqlite`；当前通过 `onLedger` 回调把事件交给 DS Bot 任务板/记忆适配层，避免双账本。
- 未启用 Orca 原生 Bots 的自动分派与记忆。

## W2071 增量（closed-loop P0）

- New tool actions: `worker-wait`（poll worker-show until the state leaves the active set; `maxWaitMs` default 60000 capped at 300000, `pollMs` default 2000）、`run-bindings`（persisted run bindings + active run）、`ledger-list`（bounded journal, one entry per planned/done Orca operation）。
- Run binding persistence: the DS Bot `dsh_orca_hub` mount persists bindings to `~/.dsh/orca-hub/state.json` by default (override with `statePath` or `ORCA_HUB_STATE_PATH`; pass `statePath: null` for memory-only). run-create/run-use record and activate bindings automatically. The raw `dsh_orca_hub` DSH tool persists only when `statePath`/env is configured.
- R1 fix: the adapter accepts `cwd` (env `ORCA_CWD` fallback) so selector verbs without `--run` resolve the workspace deliberately; `selector_ambiguous` failures now carry a run hint and the active binding id.
- Live runner: `node scripts/live-e2e.mjs`（`--e2e` adds the worker E2E, `--keep`, `--port`, `--agent`）boots an isolated headless Orca (`ORCA_USER_DATA_PATH` temp profile), acquires a coordinator handle, runs the gated live suites, and cleans up. Known limitation (2026-12-17): this machine's orcad artifact cache entry is unavailable/corrupted (`AppData\Roaming\orca\orcad-artifacts\win32-x64\0.1.0+63487e1dc08d`), so serve falls back to the Electron path and refuses while the desktop app runs (pid 8644 at probe time); a fresh headless profile also needs a registered project/workspace before terminal-create can attach. The script fails gracefully (exit 3 guidance) and cleans up either way.
