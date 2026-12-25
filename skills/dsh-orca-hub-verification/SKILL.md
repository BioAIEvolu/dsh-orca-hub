---
name: dsh-orca-hub-verification
description: 对 dsh-orca-hub 做真实 Orca worker、workerSessionId 补取或宿主热重载后的链路验收时使用；涵盖精确身份匹配、隔离测试与清理。
---

# dsh-orca-hub worker 端到端验证

0.2.5 已内置 worker 会话补取与 `externalEvents`；以下 15 条按 0.2.5 实现校对。

## 验收流程

1. 先核对目标插件已加载的 bundle 哈希、宿主内 `dsh_orca_hub` 工具可用性和基线状态。热重载后的代码必须在宿主内用正式工具复验，不能只用独立进程通过代替。
2. `worker-start` 成功结果的顶层 `terminal` / `terminalHandle` 才是 `term_…` 句柄（不要看 `launch.outcome.handle`）；`terminal list` 的行给 `handle`、`tabId`、`leafId`、`worktreeId`，`agent list` 的 `agents[]` 行给 `orcaSessionId`、`paneKey`、`worktreeId`、`agent`、`kind`（只认 `kind === 'terminal'`）。用 `handle` → 该行 `tabId:leafId`（`paneKey`）→ `agent list` 同 `paneKey` 的 terminal 行做精确关联，并核对 `worktreeId` 与 `agent`。不按名称、路径或时间猜配；多行歧义或缺失就记 miss（可用 `workerSessionMissReason(dispatchId)` 查原因）。
3. 结果直给优先：`worker-start` 结果里已有合法会话 id（`orca_session_id` / `orcaSessionId` 等键，拒绝 `term_` 句柄）就直接采用；会话 ID 可能延迟上报，`externalEvents.enabled` 时先同步查一次，不中再按 `workerSessionLookup.intervalMs`（默认 3000 ms）/ `workerSessionLookup.maxAttempts`（默认 120）做有界后台补取。`externalEvents` 关闭时零额外 CLI 调用；`worker-stop` / `worker-release` 会取消该 dispatch 的轮询；lookup CLI 失败只记 miss，不阻断 `worker-start`。补到后写 `return-affinity.json` 的 `workers[runId]`（上限 200）并进后续 `worker-result`。已写出的 `worker-started` 历史行不会回改。
4. 隔离测试状态：独立 `statePath`、`return-pending.jsonl` / 账本和 runId，避免触发宿主 return watcher 或唤醒 Bot；记录测试前 `state.json`、`return-affinity.json`、`external-events.jsonl`、live external 计数与相关进程 PID/启动时间。若必须测宿主内工具，明确它会写宿主权威状态（`state.json` / `return-affinity.json`）并先接受这一点。
5. 最小 worker 只回复指定文本、不修改文件。遇到 hooks 信任屏选择 **Continue without trusting**，不授予 hooks 信任。
6. 严格按状态机收尾：先确认 worker 回复并补发协议 `worker_done`，等 settled 和 `worker-result` 写出后再 `worker-release`。对 active 未 settle worker 调 release 会失败，并可能写 `worker-failed` 事件。
7. 清理临时 worktree、分支、目录、测试事件和测试终端；清理前检查 `git status --porcelain`，只删确认属于本测试的副产物，绝不为清理强删用户改动。删完验证 live external 归 0。`activeRunId` 只能经公开宿主入口恢复；若原 run 已被 Orca 判为不存在或 inspect-only 导致恢复失败，不手改内存权威文件，标 partial/fail 并给原始回执。
8. 报告逐项给 pass/fail/unknown/partial、原始输出和精确状态 diff；迟到 hooks/idle 等回流提醒先核对终端、worktree 和事件是否已清理，再说明其属于已结束测试。

## 工具与脚本坑

9. `run_code` 子进程可能缺 `APPDATA` 等环境变量；必要时从完整进程环境补齐后仅传给子进程，不打印环境变量值。避免含大小写重复 `PATH`/`Path` 键的环境块，`.cmd` 优先用仓库解析出的可执行文件或绝对路径。
10. 工具回显可能对 hex 子串做掩码；标识符和报告 ID 一律由脚本从落盘 JSON 原字节读取，禁止肉眼转写或用回显字符串拼路径、匹配键。
11. 清理脚本硬编码或从刚落盘的 tracker 读取路径与 ID，不依赖易传错的 `process.argv`；每步检查子进程 status；返回对象组装错误后先做只读核验，避免盲目重跑删除或状态恢复。
12. 多行报告或含反引号、`${`、反斜杠的引文用占位令牌或分片落盘拼接，避免模板字符串和转义提前闭合。

## 判定题

13. `worker-result` 的 `workerSessionId` 必须非空，且等于独立 `agent list` 同 `paneKey` 行上的 `orcaSessionId`；`worker-stopped` 同理。
14. Agent Office `live.js` 的外部实体 `session` 必须非空并等于该 `orcaSessionId`（`title` 为 `Orca·<Agent>`、`phase` done）；清理后 live external 计数必须回 0。
15. 清理读数必须回 0：worktree、分支、目录已删，测试事件 0 行，external sessions 0。可把证据存成 JSON 后跑 `node --experimental-strip-types scripts/worker-e2e-verify.mjs <evidence.json>` 做逐项判定。

## 实战补遗（2026-12-25）

- worker-wait 的最大等待参数：`timeoutMs` 与 `maxWaitMs` 同义（通用名 timeoutMs，maxWaitMs 兼容；两个同传须一致，冲突会 invalid-argument）；`pollMs` 是轮询间隔（下限 250ms）。可传 `timeoutMs` 让 worker-wait 缩短等待。
- worker-wait 阻塞期间 worker 发 question 时，worker-show 会带 `attention: ["input"]`；waitWorker 遇非空 attention 提前返回（`wait.timedOut:false`、`wait.reason:"attention"`）。看到 attention 就立即 `worker-read` 看问题并 `reply`（或走 `inbox`），不要等超时——超时后 Orca 会告诉 worker「coordinator stopped without answering your question」，worker 会自决。
- 同 run 多 worker：worker-result 的 dispatchId 必须从 delivery.payload 的 JSON 字符串里 JSON.parse 取（真实 payload 是字符串不是对象），或按 delivery.fromHandle 的 terminal handle 精确映射；不要依赖 runId→最近 dispatch 的单值兜底（后启动的 worker 会覆盖前一个，worker-result 会串号）。
- return-affinity.workers[runId] 在单 worker 时为 string，同 run 多 worker 时为 string[]（workerSessionsFor(runId) 全取；workerSessionFor(runId) 只在唯一时返回）。同 run_code 里的多个 worker-wait 可 Promise.all 真并发（工具仅对 worker-wait 声明 isConcurrencySafe；其它 action 仍串行）。
