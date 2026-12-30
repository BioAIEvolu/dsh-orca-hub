// src/errors.ts
var OrcaHubError = class extends Error {
  code;
  detail;
  constructor(code, message, detail) {
    super(message);
    this.name = "OrcaHubError";
    this.code = code;
    this.detail = detail;
  }
};
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function redactUrlUserInfo(text) {
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/\s@]+:[^/\s@]+@/gi, "$1***@");
}
function redactDeep(value) {
  return redactSecretKeys(value, void 0, /* @__PURE__ */ new Set());
}
var PAGINATION_KEY_RE = /^(nextpagetoken|nextcursor|continuationtoken)$/i;
var PASSTHROUGH_KEY_RE = /^(run[-_]?id|dispatch[-_]?id|terminal[-_]?handle|orcasession[-_]?id|agent[-_]?session[-_]?id|task[-_]?id|gate[-_]?id|request[-_]?id|message[-_]?id|item[-_]?id|handle|runid|dispatchid|terminalhandle|orcasessionid)$/i;
var COUNTER_KEY_RE = /(?:count|total|changed|number|length|size)$/i;
var SECRET_KEY_RE = /token$|token(?=[-_:.\s])|authorization|cookie|api[-_]?key|secret|credential|creds(?:$|[-_])|pass(?:wo?rd|phrase)|private[-_]?key|access[-_]?key$|signing[-_]?key$|jwt(?:$|[-_])|csrf(?:$|[-_])|(?<![a-z])bearer(?![a-z])/i;
var SECRET_STRING_RE = /(--(?:token|api-key|secret|passwo?rd)[=\s])(?:"[^"]*"|\S+)/gi;
var SECRET_VALUE_SHAPES = [
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, "[REDACTED]"],
  // W2312 item 1（阻断修复）：sk- ≥20 位、含至少一个数字且至少一个大写字母、允许连字符——
  // sk-ant-…/sk-proj-… 等带连字符真密钥被抹；sk-outline-2026-budget-review-final.md（全小写文件名）放行。
  [/\bsk-(?=[A-Za-z0-9_-]{20,})(?=[A-Za-z0-9_-]*[0-9])(?=[A-Za-z0-9_-]*[A-Z])[A-Za-z0-9_-]+\b/g, "[REDACTED]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED]"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED]"],
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, "[REDACTED:private-key]"],
  [/\b(Bearer)\s+(?=[A-Za-z0-9._~+/=-]{20,})(?=[A-Za-z0-9._~+/=-]*[0-9])[A-Za-z0-9._~+/=-]+/gi, "$1 [REDACTED]"],
  // W2286 建议3: must contain a digit
  [/\b(orca:\/\/pair\?)\S+/gi, "$1[REDACTED]"],
  // W2312 item 8（四缺口剩余）：Slack 令牌 / GitHub fine-grained PAT / Cookie 认证头 / token= 查询参数 / -p 长值
  [/\bxox[bpars]-[A-Za-z0-9-]{10,}\b/g, "[REDACTED]"],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, "[REDACTED]"],
  // W2315 item 5：Cookie: 收窄——仅键=值形态（含 =）才抹，抹到第一个分号或行尾；散文句（无 =）原样。
  [/\b((?:Set-)?Cookie:)\s*[A-Za-z0-9._-]+=[^;\"\n]{4,}/gi, "$1 [REDACTED]"],
  [/\b(token=)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[REDACTED]"],
  // W2315 阻断修复：-p 限定数据库客户端命令（mysql/mysqldump/psql）且 -p<值> 紧贴无空格（带空格时 mysql 把下一个词当库名，不是密码）；mkdir -p 等路径用法不在名单、原样。
  [/\b((?:mysql|mysqldump|psql)\b[^"'\n]{0,120}?\s-p)([A-Za-z0-9+/_=-]{8,})/gi, "$1[REDACTED]"]
];
function redactSecretShapes(text) {
  let out = text;
  for (const [re, replacement] of SECRET_VALUE_SHAPES) out = out.replace(re, replacement);
  return out;
}
function redactSecretKeys(value, key, seen) {
  const paginated = key !== void 0 && PAGINATION_KEY_RE.test(key);
  const passthrough = key !== void 0 && PASSTHROUGH_KEY_RE.test(key);
  const isCounter = key !== void 0 && COUNTER_KEY_RE.test(key);
  const secretKey = !paginated && !passthrough && !isCounter && key !== void 0 && SECRET_KEY_RE.test(key);
  if (typeof value === "string") {
    if (secretKey) return "[REDACTED]";
    let out = redactUrlUserInfo(value);
    out = redactSecretShapes(out);
    out = out.replace(SECRET_STRING_RE, "$1[REDACTED]");
    return out;
  }
  if (Array.isArray(value)) {
    if (secretKey) return "[REDACTED]";
    if (seen.has(value)) return "[REDACTED:cycle]";
    seen.add(value);
    const out = value.map((item) => redactSecretKeys(item, key, seen));
    seen.delete(value);
    return out;
  }
  if (typeof value === "object" && value !== null) {
    if (secretKey) return "[REDACTED]";
    if (seen.has(value)) return "[REDACTED:cycle]";
    seen.add(value);
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactSecretKeys(v, k, seen);
    seen.delete(value);
    return out;
  }
  return secretKey ? "[REDACTED]" : value;
}

// src/orca-adapter-core.ts
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";

// src/parse.ts
function losslessValue(value) {
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    if (Object.is(value, -0)) return 0;
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) return String(value);
    return value;
  }
  if (Array.isArray(value)) return Array.from(value, (item) => item === void 0 ? null : losslessValue(item));
  if (isRecord(value)) {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (item === void 0 || typeof item === "function" || typeof item === "symbol") continue;
      out[key] = losslessValue(item);
    }
    return out;
  }
  return value;
}
function parseOrcaJson(stdout) {
  const text = String(stdout ?? "").trim();
  if (!text) throw new OrcaHubError("unparseable", "Orca CLI returned empty stdout");
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error2) {
    throw new OrcaHubError("unparseable", `Orca CLI did not return JSON: ${error2 instanceof Error ? error2.message : String(error2)}`);
  }
  if (!isRecord(raw)) throw new OrcaHubError("unparseable", "Orca CLI JSON envelope must be an object");
  const ok = raw.ok === true;
  const result = isRecord(raw.result) ? raw.result : void 0;
  if (ok && result === void 0) throw new OrcaHubError("unparseable", "Orca CLI returned ok:true without an object result");
  if (!ok && !isRecord(raw.error)) throw new OrcaHubError("unparseable", "Orca CLI returned ok:false without an error object");
  const rawError = isRecord(raw.error) ? {
    code: typeof raw.error.code === "string" ? raw.error.code : void 0,
    message: typeof raw.error.message === "string" ? raw.error.message : void 0,
    ...isRecord(raw.error.data) ? { data: losslessValue(raw.error.data) } : {}
  } : void 0;
  const error = rawError === void 0 ? void 0 : Object.fromEntries(Object.entries(rawError).filter(([, v]) => v !== void 0));
  return { ok, result: result === void 0 ? void 0 : losslessValue(result), error, raw: losslessValue(raw) };
}
function stringField(record, ...keys) {
  if (!record) return void 0;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim() !== "") return value;
  }
  return void 0;
}
function nestedRecord(record, ...keys) {
  if (!record) return void 0;
  for (const key of keys) {
    const value = record[key];
    if (isRecord(value)) return value;
  }
  return void 0;
}
function arrayField(record, ...keys) {
  if (!record) return void 0;
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) return value;
  }
  return void 0;
}
function normalizeRun(raw) {
  if (!isRecord(raw)) return void 0;
  const run = nestedRecord(raw, "run") ?? raw;
  const id = stringField(raw, "id", "runId", "run_id") ?? stringField(run, "id", "runId", "run_id");
  if (!id) return void 0;
  const objective = stringField(raw, "objective") ?? stringField(run, "objective");
  const legacy = raw.legacy === true || run.legacy === true ? true : void 0;
  return {
    id,
    ...objective !== void 0 ? { objective } : {},
    ...legacy !== void 0 ? { legacy } : {},
    raw
  };
}
function normalizeTask(raw) {
  if (!isRecord(raw)) return void 0;
  const task = nestedRecord(raw, "task") ?? raw;
  const id = stringField(raw, "id", "taskId", "task_id") ?? stringField(task, "id", "taskId", "task_id");
  if (!id) return void 0;
  const status = stringField(raw, "status") ?? stringField(task, "status") ?? "unknown";
  const title = stringField(raw, "title", "task_title", "taskTitle", "display_name") ?? stringField(task, "title", "task_title", "taskTitle", "display_name");
  const displayName = stringField(raw, "display_name", "displayName") ?? stringField(task, "display_name", "displayName");
  const assignee = stringField(raw, "assignee_handle", "assigneeHandle") ?? stringField(task, "assignee_handle", "assigneeHandle");
  const spec = stringField(raw, "spec") ?? stringField(task, "spec");
  return {
    id,
    status,
    ...title !== void 0 ? { title } : {},
    ...displayName !== void 0 ? { displayName } : {},
    ...assignee !== void 0 ? { assignee } : {},
    ...spec !== void 0 ? { spec } : {},
    raw
  };
}
function normalizeWorker(raw) {
  if (!isRecord(raw)) return void 0;
  const dispatch = nestedRecord(raw, "dispatch");
  const worker = nestedRecord(raw, "worker");
  const dispatchId = stringField(raw, "dispatchId", "dispatch_id") ?? stringField(dispatch, "dispatchId", "dispatch_id", "id") ?? stringField(worker, "dispatchId", "dispatch_id", "id") ?? stringField(raw, "id");
  if (!dispatchId) return void 0;
  const run = nestedRecord(raw, "run");
  const taskId = stringField(raw, "taskId", "task_id") ?? stringField(dispatch, "taskId", "task_id") ?? stringField(worker, "taskId", "task_id");
  const runId = stringField(raw, "runId", "run_id") ?? stringField(dispatch, "runId", "run_id") ?? stringField(worker, "runId", "run_id") ?? stringField(run, "id");
  const state = stringField(raw, "state", "status") ?? stringField(worker, "state", "status") ?? stringField(dispatch, "state", "status");
  const stage = stringField(raw, "stage") ?? stringField(worker, "stage");
  const liveness = stringField(raw, "liveness");
  const activity = stringField(raw, "activity");
  const agent = stringField(raw, "agent") ?? stringField(worker, "agent");
  const mode = stringField(raw, "mode", "modeDetail") ?? stringField(worker, "mode");
  const terminal = stringField(raw, "terminal", "assignee_handle", "terminalHandle") ?? stringField(worker, "terminal", "assignee_handle", "terminalHandle") ?? stringField(dispatch, "assignee_handle", "assigneeHandle");
  const workspace = stringField(raw, "workspace", "worktree") ?? stringField(worker, "workspace", "worktree");
  return {
    dispatchId,
    ...taskId !== void 0 ? { taskId } : {},
    ...runId !== void 0 ? { runId } : {},
    ...state !== void 0 ? { state } : {},
    ...stage !== void 0 ? { stage } : {},
    ...liveness !== void 0 ? { liveness } : {},
    ...activity !== void 0 ? { activity } : {},
    ...agent !== void 0 ? { agent } : {},
    ...mode !== void 0 ? { mode } : {},
    ...terminal !== void 0 ? { terminal } : {},
    ...workspace !== void 0 ? { workspace } : {},
    raw
  };
}

// src/orca-verbs.ts
var ORCA_VERBS = {
  status: { group: null, direct: true },
  network: { group: null, direct: true },
  open: { group: null, direct: true },
  "open-url": { group: null, direct: true },
  pdf: { group: null, direct: true },
  reload: { group: null, direct: true },
  eval: { group: null, direct: true },
  "terminal-list": { group: "terminal", verb: "list" },
  "terminal-create": { group: "terminal", verb: "create" },
  "terminal-read": { group: "terminal", verb: "read" },
  "terminal-send": { group: "terminal", verb: "send" },
  "terminal-wait": { group: "terminal", verb: "wait" },
  "terminal-close": { group: "terminal", verb: "close" },
  "worktree-ps": { group: "worktree", verb: "ps" },
  "worktree-list": { group: "worktree", verb: "list" },
  "worktree-create": { group: "worktree", verb: "create" },
  "worktree-show": { group: "worktree", verb: "show" },
  "worktree-rm": { group: "worktree", verb: "rm" },
  "run-create": { group: "orchestration", sender: true },
  "run-use": { group: "orchestration", sender: true },
  "run-show": { group: "orchestration" },
  "run-list": { group: "orchestration" },
  // W2108: without --from the CLI resolves "the current chat session or
  // ORCA_TERMINAL_HANDLE" — for a headless chief that degrades to
  // selector_ambiguous with no actionable hint, so force the hub handle.
  "run-current": { group: "orchestration", sender: true, senderAuto: false },
  // W2105 P1: collaboration verbs force an explicit coordinator handle (--from) —
  // the DS Bot chief has no chat session identity of its own, so the CLI default
  // (current chat session) would be wrong or absent for us.
  "send": { group: "orchestration", sender: true },
  "check": { group: "orchestration" },
  "ask": { group: "orchestration", sender: true },
  "reply": { group: "orchestration", sender: true },
  "deny": { group: "orchestration", sender: true },
  "dispatch": { group: "orchestration", sender: true },
  // W2108: --preamble previews name the coordinator handle from "this chat or
  // terminal"; always pass the hub handle (the flag is legal on every call).
  "dispatch-show": { group: "orchestration", sender: true, senderAuto: false },
  "brief": { group: "orchestration" },
  "worker-list": { group: "orchestration" },
  "worker-keep-open": { group: "orchestration" },
  "worker-abandon": { group: "orchestration" },
  "reset": { group: "orchestration" },
  "request-show": { group: "orchestration" },
  // W2125 P1: allow a worker's permission prompt — fail closed when Orca's
  // "Let coordinators approve" gate is off (the gate refusal is surfaced as-is;
  // the user's Allow/Deny answer always wins at the Orca side).
  "approve": { group: "orchestration", sender: true },
  "project-list": { group: "project", verb: "list" },
  "project-setups": { group: "project", verb: "setups" },
  "project-setup-existing-folder": { group: "project", verb: "setup-existing-folder" },
  "repo-add": { group: "repo", verb: "add" },
  "repo-list": { group: "repo", verb: "list" },
  "repo-show": { group: "repo", verb: "show" },
  // W2127 B2: remaining terminal/worktree/agent-hooks/file/project-setup/repo verbs
  "terminal-show": { group: "terminal", verb: "show" },
  "terminal-rename": { group: "terminal", verb: "rename" },
  "chat-rename": { group: "chat", verb: "rename" },
  "terminal-set-pane-title": { group: "terminal", verb: "set-pane-title" },
  "terminal-split": { group: "terminal", verb: "split" },
  "terminal-switch": { group: "terminal", verb: "switch" },
  "worktree-activate": { group: "worktree", verb: "activate" },
  "worktree-current": { group: "worktree", verb: "current" },
  "worktree-set": { group: "worktree", verb: "set" },
  "agent-hooks-on": { group: "agent", verb: "hooks" },
  "agent-hooks-off": { group: "agent", verb: "hooks" },
  "agent-hooks-prepare-codex": { group: "agent", verb: "hooks", noJson: true },
  "agent-hooks-status": { group: "agent", verb: "hooks" },
  "file-open": { group: "file", verb: "open" },
  "file-open-changed": { group: "file", verb: "open-changed" },
  "project-setup-clone": { group: "project", verb: "setup-clone" },
  "project-setup-create": { group: "project", verb: "setup-create" },
  "project-setup-delete": { group: "project", verb: "setup-delete" },
  "project-setup-update": { group: "project", verb: "setup-update" },
  "repo-hide": { group: "repo", verb: "hide" },
  "repo-unhide": { group: "repo", verb: "unhide" },
  "repo-search-refs": { group: "repo", verb: "search-refs" },
  "repo-set-base-ref": { group: "repo", verb: "set-base-ref" },
  "repo-set": { group: "repo", verb: "set" },
  // W2129 B3: Linear integration (34 CLI commands; connect skipped — credentials).
  // Third command segments (clear/set/add/...) ride the flags head.
  "linear-issue": { group: "linear", verb: "issue" },
  "linear-list": { group: "linear", verb: "list" },
  "linear-list-issues": { group: "linear", verb: "list-issues" },
  "linear-search": { group: "linear", verb: "search" },
  "linear-project-list": { group: "linear", verb: "project" },
  "linear-team-list": { group: "linear", verb: "team" },
  "linear-team-labels": { group: "linear", verb: "team" },
  "linear-team-members": { group: "linear", verb: "team" },
  "linear-team-states": { group: "linear", verb: "team" },
  "linear-view-list": { group: "linear", verb: "view" },
  "linear-view-issues": { group: "linear", verb: "view" },
  "linear-view-projects": { group: "linear", verb: "view" },
  "linear-view-show": { group: "linear", verb: "view" },
  "linear-create": { group: "linear", verb: "create" },
  "linear-save-issue": { group: "linear", verb: "save-issue" },
  "linear-status-set": { group: "linear", verb: "status" },
  "linear-priority-set": { group: "linear", verb: "priority" },
  "linear-priority-clear": { group: "linear", verb: "priority" },
  "linear-assignee-set": { group: "linear", verb: "assignee" },
  "linear-assignee-clear": { group: "linear", verb: "assignee" },
  "linear-label-set": { group: "linear", verb: "label" },
  "linear-label-add": { group: "linear", verb: "label" },
  "linear-label-remove": { group: "linear", verb: "label" },
  "linear-due-date-set": { group: "linear", verb: "due-date" },
  "linear-due-date-clear": { group: "linear", verb: "due-date" },
  "linear-estimate-set": { group: "linear", verb: "estimate" },
  "linear-estimate-clear": { group: "linear", verb: "estimate" },
  "linear-attach": { group: "linear", verb: "attach" },
  "linear-comment-add": { group: "linear", verb: "comment" },
  "linear-comment-edit": { group: "linear", verb: "comment" },
  "linear-comment-delete": { group: "linear", verb: "comment" },
  "linear-relation-add": { group: "linear", verb: "relation" },
  "linear-relation-remove": { group: "linear", verb: "relation" },
  "linear-connect": { group: "linear", verb: "connect" },
  // W2131 C: Jira integration (21 CLI commands; jira connection is a read-only
  // connection-status probe, not a credential input).
  "jira-issue": { group: "jira", verb: "issue" },
  "jira-comment-list": { group: "jira", verb: "comment" },
  "jira-comment-add": { group: "jira", verb: "comment" },
  "jira-assignee-list": { group: "jira", verb: "assignee" },
  "jira-assignee-set": { group: "jira", verb: "assignee" },
  "jira-assignee-clear": { group: "jira", verb: "assignee" },
  "jira-list": { group: "jira", verb: "list" },
  "jira-connection": { group: "jira", verb: "connection" },
  "jira-create": { group: "jira", verb: "create" },
  "jira-label-add": { group: "jira", verb: "label" },
  "jira-label-rm": { group: "jira", verb: "label" },
  "jira-label-set": { group: "jira", verb: "label" },
  "jira-priority-clear": { group: "jira", verb: "priority" },
  "jira-priority-list": { group: "jira", verb: "priority" },
  "jira-priority-set": { group: "jira", verb: "priority" },
  "jira-project-fields": { group: "jira", verb: "project" },
  "jira-project-list": { group: "jira", verb: "project" },
  "jira-project-types": { group: "jira", verb: "project" },
  "jira-search": { group: "jira", verb: "search" },
  "jira-status-list": { group: "jira", verb: "status" },
  "jira-status-set": { group: "jira", verb: "status" },
  // W2135 B3: Google family (34 CLI commands; google connect/client-export/
  // client-import/disconnect skipped — credential/OAuth paths).
  "gmail-archive": { group: "gmail", verb: "archive" },
  "gmail-draft": { group: "gmail", verb: "draft" },
  "gmail-label": { group: "gmail", verb: "label" },
  "gmail-mark-read": { group: "gmail", verb: "mark-read" },
  "gmail-read": { group: "gmail", verb: "read" },
  "gmail-search": { group: "gmail", verb: "search" },
  "gmail-send": { group: "gmail", verb: "send" },
  "google-bot": { group: "google", verb: "bot" },
  "google-default": { group: "google", verb: "default" },
  "google-status": { group: "google", verb: "status" },
  "google-connect": { group: "google", verb: "connect" },
  "google-disconnect": { group: "google", verb: "disconnect" },
  "google-client-export": { group: "google", verb: "client" },
  "google-client-import": { group: "google", verb: "client" },
  "calendar-list": { group: "calendar", verb: "list" },
  "calendar-get": { group: "calendar", verb: "get" },
  "calendar-create": { group: "calendar", verb: "create" },
  "calendar-update": { group: "calendar", verb: "update" },
  "calendar-delete": { group: "calendar", verb: "delete" },
  "calendar-respond": { group: "calendar", verb: "respond" },
  "calendar-suggest-time": { group: "calendar", verb: "suggest-time" },
  "contacts-find": { group: "contacts", verb: "find" },
  "drive-search": { group: "drive", verb: "search" },
  "drive-list": { group: "drive", verb: "list" },
  "drive-read": { group: "drive", verb: "read" },
  "drive-mkdir": { group: "drive", verb: "mkdir" },
  "drive-move": { group: "drive", verb: "move" },
  "drive-share": { group: "drive", verb: "share" },
  "drive-upload": { group: "drive", verb: "upload" },
  "docs-read": { group: "docs", verb: "read" },
  "docs-create": { group: "docs", verb: "create" },
  "docs-append": { group: "docs", verb: "append" },
  "docs-replace": { group: "docs", verb: "replace" },
  "docs-comment": { group: "docs", verb: "comment" },
  "sheets-read": { group: "sheets", verb: "read" },
  "sheets-write": { group: "sheets", verb: "write" },
  "sheets-upsert": { group: "sheets", verb: "upsert" },
  "sheets-create": { group: "sheets", verb: "create" },
  "sheets-append": { group: "sheets", verb: "append" },
  // W2139 B3: Slack (12 commands) — writes are external side effects on a shared
  // workspace; long text rides stdin via --text-file -.
  "slack-attach": { group: "slack", verb: "attach" },
  "slack-canvas": { group: "slack", verb: "canvas" },
  "slack-check": { group: "slack", verb: "check" },
  "slack-delete": { group: "slack", verb: "delete" },
  "slack-edit": { group: "slack", verb: "edit" },
  "slack-find": { group: "slack", verb: "find" },
  "slack-list": { group: "slack", verb: "list" },
  "slack-pin": { group: "slack", verb: "pin" },
  "slack-post": { group: "slack", verb: "post" },
  "slack-react": { group: "slack", verb: "react" },
  "slack-read": { group: "slack", verb: "read" },
  "slack-scheduled": { group: "slack", verb: "scheduled" },
  // W2139 B3: emulator (16 commands) — writes drive a real Android device.
  "emulator-attach": { group: "emulator", verb: "attach" },
  "emulator-ax": { group: "emulator", verb: "ax" },
  "emulator-button": { group: "emulator", verb: "button" },
  "emulator-devices": { group: "emulator", verb: "devices" },
  "emulator-exec": { group: "emulator", verb: "exec" },
  "emulator-gesture": { group: "emulator", verb: "gesture" },
  "emulator-install": { group: "emulator", verb: "install" },
  "emulator-kill": { group: "emulator", verb: "kill" },
  "emulator-launch": { group: "emulator", verb: "launch" },
  "emulator-list": { group: "emulator", verb: "list" },
  "emulator-logcat": { group: "emulator", verb: "logcat" },
  "emulator-permissions": { group: "emulator", verb: "permissions" },
  "emulator-rotate": { group: "emulator", verb: "rotate" },
  "emulator-shutdown": { group: "emulator", verb: "shutdown" },
  "emulator-tap": { group: "emulator", verb: "tap" },
  "emulator-type": { group: "emulator", verb: "type" },
  // W2145 B3: read-only surface (15 commands, flags verified against archived help).
  "account-list": { group: "account", verb: "list" },
  "account-add": { group: "account", verb: "add" },
  "account-rm": { group: "account", verb: "rm" },
  "account-select": { group: "account", verb: "select" },
  "auth-login": { group: "auth", verb: "login" },
  "auth-status": { group: "auth", verb: "status" },
  "auth-logout": { group: "auth", verb: "logout" },
  "artifacts-list": { group: "artifacts", verb: "list" },
  "artifacts-share": { group: "artifacts", verb: "share" },
  "artifacts-update": { group: "artifacts", verb: "update" },
  "artifacts-delete": { group: "artifacts", verb: "delete" },
  "artifacts-unshare": { group: "artifacts", verb: "unshare" },
  "automations-list": { group: "automations", verb: "list" },
  "automations-runs": { group: "automations", verb: "runs" },
  "automations-show": { group: "automations", verb: "show" },
  "automations-trigger-options": { group: "automations", verb: "trigger-options" },
  "automations-watch-pr": { group: "automations", verb: "watch-pr" },
  "bot-asks": { group: "bot", verb: "asks" },
  "bot-chats": { group: "bot", verb: "chats" },
  "bot-chats-open": { group: "bot", verb: "chats" },
  "bot-connectors": { group: "bot", verb: "connectors" },
  "bot-list": { group: "bot", verb: "list" },
  "bot-tools": { group: "bot", verb: "tools" },
  "skills-get": { group: "skills", verb: "get" },
  "skills-installed": { group: "skills", verb: "installed" },
  "skills-install": { group: "skills", verb: "install" },
  "skills-update": { group: "skills", verb: "update" },
  "skills-list": { group: "skills", verb: "list" },
  "skills-share": { group: "skills", verb: "share" },
  // W2147 B4: top-level browser automation (43 commands, flags verified against
  // the archived 1.4.312 help). eval/exec/storage-read-write-clear/network-intercept
  // and wait --fn stay unwired; cookie get/set use dedicated confirmation gates.
  "browser-get": { group: null, verb: "get" },
  "browser-is": { group: null, verb: "is" },
  "browser-snapshot": { group: null, verb: "snapshot" },
  "browser-screenshot": { group: null, verb: "screenshot" },
  "browser-full-screenshot": { group: null, verb: "full-screenshot" },
  "browser-console": { group: null, verb: "console" },
  "browser-wait": { group: null, verb: "wait" },
  "browser-tab-list": { group: "tab", verb: "list" },
  "browser-tab-current": { group: "tab", verb: "current" },
  "browser-tab-show": { group: "tab", verb: "show" },
  "browser-tab-annotations": { group: "tab", verb: "annotations" },
  "browser-click": { group: null, verb: "click" },
  "browser-dblclick": { group: null, verb: "dblclick" },
  "browser-check": { group: null, verb: "check" },
  "browser-uncheck": { group: null, verb: "uncheck" },
  "browser-fill": { group: null, verb: "fill" },
  "browser-clear": { group: null, verb: "clear" },
  "browser-type": { group: null, verb: "type" },
  "browser-inserttext": { group: null, verb: "inserttext" },
  "browser-keypress": { group: null, verb: "keypress" },
  "browser-hover": { group: null, verb: "hover" },
  "browser-focus": { group: null, verb: "focus" },
  "browser-highlight": { group: null, verb: "highlight" },
  "browser-select": { group: null, verb: "select" },
  "browser-select-all": { group: null, verb: "select-all" },
  "browser-drag": { group: null, verb: "drag" },
  "browser-scroll": { group: null, verb: "scroll" },
  "browser-scrollintoview": { group: null, verb: "scrollintoview" },
  "browser-back": { group: null, verb: "back" },
  "browser-forward": { group: null, verb: "forward" },
  "browser-goto": { group: null, verb: "goto" },
  "browser-download": { group: null, verb: "download" },
  "browser-upload": { group: null, verb: "upload" },
  "browser-viewport": { group: null, verb: "viewport" },
  "browser-set-device": { group: "set", verb: "device" },
  "browser-set-media": { group: "set", verb: "media" },
  "browser-set-offline": { group: "set", verb: "offline" },
  "set-headers": { group: "set", verb: "headers" },
  "browser-capture-start": { group: "capture", verb: "start" },
  "browser-capture-stop": { group: "capture", verb: "stop" },
  "browser-tab-create": { group: "tab", verb: "create" },
  "browser-tab-close": { group: "tab", verb: "close" },
  "browser-tab-switch": { group: "tab", verb: "switch" },
  "browser-tab-move": { group: "tab", verb: "move" },
  // W2152 B4-2: browser second batch (20 commands — tab-profile 7, mouse 5, find,
  // dialog 2, geolocation, extension 2, identity 2; flags verified against the
  // archived 1.4.312 help). Security-sensitive paths stay unwired.
  "browser-tab-profile-clone": { group: "tab", verb: "profile" },
  "browser-tab-profile-delete": { group: "tab", verb: "profile" },
  "browser-mouse-click": { group: "mouse", verb: "click" },
  "browser-mouse-down": { group: "mouse", verb: "down" },
  "browser-mouse-move": { group: "mouse", verb: "move" },
  "browser-mouse-up": { group: "mouse", verb: "up" },
  "browser-mouse-wheel": { group: "mouse", verb: "wheel" },
  "browser-find": { group: null, verb: "find" },
  "browser-dialog-accept": { group: "dialog", verb: "accept" },
  "browser-dialog-dismiss": { group: "dialog", verb: "dismiss" },
  "browser-geolocation": { group: null, verb: "geolocation" },
  "browser-extension-list": { group: "extension", verb: "list" },
  "browser-extension-reload": { group: "extension", verb: "reload" },
  "browser-identity-get": { group: "browser", verb: "identity" },
  "browser-identity-set": { group: "browser", verb: "identity" },
  "intercept-enable": { group: "intercept", verb: "enable" },
  "intercept-disable": { group: "intercept", verb: "disable" },
  "intercept-list": { group: "intercept", verb: "list" },
  // W2154 B4-3: computer automation (15 of 16 commands — permissions is a user
  // settings action, single-listed unwired; flags verified against archived help).
  "computer-capabilities": { group: "computer", verb: "capabilities" },
  "computer-list-apps": { group: "computer", verb: "list-apps" },
  "computer-list-windows": { group: "computer", verb: "list-windows" },
  "computer-get-app-state": { group: "computer", verb: "get-app-state" },
  "computer-wait": { group: "computer", verb: "wait" },
  "computer-launch-app": { group: "computer", verb: "launch-app" },
  "computer-click": { group: "computer", verb: "click" },
  "computer-type-text": { group: "computer", verb: "type-text" },
  "computer-paste-text": { group: "computer", verb: "paste-text" },
  "computer-hotkey": { group: "computer", verb: "hotkey" },
  "computer-press-key": { group: "computer", verb: "press-key" },
  "computer-set-value": { group: "computer", verb: "set-value" },
  "computer-perform-secondary-action": { group: "computer", verb: "perform-secondary-action" },
  "computer-drag": { group: "computer", verb: "drag" },
  "computer-scroll": { group: "computer", verb: "scroll" },
  "computer-permissions": { group: "computer", verb: "permissions" },
  "task-create": { group: "orchestration", sender: true },
  "task-list": { group: "orchestration", sender: true, senderWhen: (args) => !args.includes("--run") },
  "task-update": { group: "orchestration", sender: true },
  "worker-start": { group: "orchestration", sender: true },
  "worker-show": { group: "orchestration" },
  "worker-read": { group: "orchestration" },
  "worker-stop": { group: "orchestration" },
  "worker-release": { group: "orchestration" },
  "gate-create": { group: "orchestration", sender: true },
  "gate-resolve": { group: "orchestration", sender: true },
  "gate-list": { group: "orchestration" },
  "inbox": { group: "orchestration" },
  // W2105 P1: agent surface, file surface and the local command-schema probe.
  "agent-installed": { group: "agent", verb: "installed" },
  "agent-models": { group: "agent", verb: "models" },
  "agent-launch": { group: "agent", verb: "launch" },
  "agent-list": { group: "agent", verb: "list" },
  "agent-show": { group: "agent", verb: "show" },
  "agent-read": { group: "agent", verb: "read" },
  "agent-send": { group: "agent", verb: "send" },
  "agent-wait": { group: "agent", verb: "wait" },
  "file-diff": { group: "file", verb: "diff" },
  "agent-context": { group: null, verb: "agent-context" },
  // W2260 B1: local pure reads (12; verified against the archived 1.4.312 help in
  // w2124-orca-full-cli). Three-segment commands (vm recipe doctor / serve service
  // status / profile state exports) emit group+verb with the third segment as the
  // adapter's first flag. 'terminal-daemon' is the CLI's own hyphenated group word.
  "window-list": { group: "window", verb: "list" },
  "window-focus": { group: "window", verb: "focus" },
  "diagnostics-memory": { group: "diagnostics", verb: "memory" },
  "mcp-list": { group: "mcp", verb: "list" },
  "vm-recipe-doctor": { group: "vm", verb: "recipe" },
  "terminal-daemon-status": { group: "terminal-daemon", verb: "status" },
  "terminal-daemon-restart": { group: "terminal-daemon", verb: "restart" },
  "cookie-sources": { group: "cookie", verb: "sources" },
  "cookie-get": { group: "cookie", verb: "get" },
  "cookie-set": { group: "cookie", verb: "set" },
  "cookie-delete": { group: "cookie", verb: "delete" },
  "cookie-import": { group: "cookie", verb: "import" },
  "cookie-refresh": { group: "cookie", verb: "refresh" },
  "storage-local-get": { group: "storage", verb: "local" },
  "storage-session-get": { group: "storage", verb: "session" },
  "storage-session-set": { group: "storage", verb: "session" },
  "storage-local-set": { group: "storage", verb: "local" },
  "storage-local-clear": { group: "storage", verb: "local" },
  "storage-session-clear": { group: "storage", verb: "session" },
  "ports": { group: null, verb: "ports" },
  "host-list": { group: "host", verb: "list" },
  "host-rm": { group: "host", verb: "rm" },
  "host-name": { group: "host", verb: "name" },
  serve: { group: null, direct: true },
  "serve-service-status": { group: "serve", verb: "service" },
  "serve-service-install": { group: "serve", verb: "service" },
  "serve-service-uninstall": { group: "serve", verb: "service" },
  "serve-reset-identity": { group: "serve", verb: "reset-identity" },
  "serve-restore-resume": { group: "serve", verb: "restore" },
  "environment-list": { group: "environment", verb: "list" },
  "environment-show": { group: "environment", verb: "show" },
  "profile-state-exports": { group: "profile", verb: "state" },
  "profile-state-rollback": { group: "profile", verb: "state" },
  // W2335 B2 T1 余量（19 条外部/GUI 只读）。W2372 修正：多词命令按 B1 口径拆写——
  // 三段命令（vm env doctor / tab profile show / workspace cleanup preview / plugin catalog list /
  // speech openai-key status / bot import sources / bot import read / bot google-setup show）动词表
  // 放前两段、第三段由适配器 flags 携带（同 vm-recipe-doctor/serve-service-status/profile-state-exports）；
  // 两段命令（pair devices / environment status / reference find|list / plugin list|inspect|validate /
  // plugin release-entry）flags 不再重复子命令词（call() 已按动词表拼接 [group, verb, ...flags]）。
  "vm-env-doctor": { group: "vm", verb: "env" },
  "tab-profile-list": { group: "tab", verb: "profile" },
  "tab-profile-show": { group: "tab", verb: "profile" },
  "tab-profile-create": { group: "tab", verb: "profile" },
  "tab-profile-set": { group: "tab", verb: "profile" },
  "tab-profile-set-default": { group: "tab", verb: "profile" },
  "tab-profile-use-default": { group: "tab", verb: "profile" },
  "pair-devices": { group: "pair", verb: "devices" },
  "pair-mobile": { group: "pair", verb: "mobile" },
  "pair-revoke": { group: "pair", verb: "revoke" },
  "pair": { group: null, direct: true },
  "search": { group: null, direct: true },
  "environment-status": { group: "environment", verb: "status" },
  "environment-add": { group: "environment", verb: "add" },
  "environment-rm": { group: "environment", verb: "rm" },
  "environment-forget": { group: "environment", verb: "forget" },
  "environment-rollback": { group: "environment", verb: "rollback" },
  "environment-stop": { group: "environment", verb: "stop" },
  "environment-cancel-stop": { group: "environment", verb: "cancel-stop" },
  "environment-update": { group: "environment", verb: "update" },
  "environment-recover": { group: "environment", verb: "recover" },
  "workspace-cleanup-preview": { group: "workspace", verb: "cleanup" },
  "workspace-cleanup-report": { group: "workspace", verb: "cleanup" },
  "workspace-cleanup-run": { group: "workspace", verb: "cleanup" },
  "automations-create": { group: "automations", verb: "create" },
  "automations-edit": { group: "automations", verb: "edit" },
  "automations-remove": { group: "automations", verb: "remove" },
  "automations-run": { group: "automations", verb: "run" },
  "automations-cancel-run": { group: "automations", verb: "cancel-run" },
  "bot-set": { group: "bot", verb: "set" },
  "reference-find": { group: "reference", verb: "find" },
  "reference-list": { group: "reference", verb: "list" },
  "reference-add": { group: "reference", verb: "add" },
  "reference-remove": { group: "reference", verb: "remove" },
  "clipboard-write": { group: "clipboard", verb: "write" },
  "clipboard-read": { group: "clipboard", verb: "read" },
  "plugin-list": { group: "plugin", verb: "list" },
  "plugin-logs": { group: "plugin", verb: "logs" },
  "plugin-restart": { group: "plugin", verb: "restart" },
  "plugin-inspect": { group: "plugin", verb: "inspect" },
  "plugin-validate": { group: "plugin", verb: "validate" },
  "plugin-catalog-list": { group: "plugin", verb: "catalog" },
  "plugin-catalog-add": { group: "plugin", verb: "catalog" },
  "plugin-catalog-rm": { group: "plugin", verb: "catalog" },
  "plugin-check": { group: "plugin", verb: "check" },
  "plugin-test": { group: "plugin", verb: "test" },
  "plugin-release-entry": { group: "plugin", verb: "release-entry" },
  "plugin-types": { group: "plugin", verb: "types" },
  "plugin-dev-inspect": { group: "plugin", verb: "dev" },
  "plugin-dev-emit": { group: "plugin", verb: "dev" },
  "plugin-dev-hook": { group: "plugin", verb: "dev" },
  "plugin-dev-load": { group: "plugin", verb: "dev" },
  "plugin-dev-reload": { group: "plugin", verb: "dev" },
  "plugin-dev-request": { group: "plugin", verb: "dev" },
  "plugin-dev-unload": { group: "plugin", verb: "dev" },
  "plugin-dev-watch": { group: "plugin", verb: "dev" },
  "plugin-open": { group: "plugin", verb: "open" },
  "plugin-shot": { group: "plugin", verb: "shot" },
  "plugin-create": { group: "plugin", verb: "create" },
  "plugin-disable": { group: "plugin", verb: "disable" },
  "plugin-enable": { group: "plugin", verb: "enable" },
  "plugin-install": { group: "plugin", verb: "install" },
  "plugin-uninstall": { group: "plugin", verb: "uninstall" },
  "plugin-update": { group: "plugin", verb: "update" },
  "plugin-system-on": { group: "plugin", verb: "system" },
  "plugin-system-off": { group: "plugin", verb: "system" },
  "speech-openai-key-status": { group: "speech", verb: "openai-key" },
  "speech-openai-key-set": { group: "speech", verb: "openai-key" },
  "speech-openai-key-clear": { group: "speech", verb: "openai-key" },
  "set-credentials": { group: "set", verb: "credentials" },
  "bot-import-sources": { group: "bot", verb: "import" },
  "bot-import-read": { group: "bot", verb: "import" },
  "bot-import-plan": { group: "bot", verb: "import" },
  "bot-import-done": { group: "bot", verb: "import" },
  "bot-google-setup-step": { group: "bot", verb: "google-setup" },
  "bot-google-setup-set": { group: "bot", verb: "google-setup" },
  "bot-google-setup-answer": { group: "bot", verb: "google-setup" },
  "bot-google-setup-done": { group: "bot", verb: "google-setup" },
  "bot-google-setup-fail": { group: "bot", verb: "google-setup" },
  "bot-google-setup-start": { group: "bot", verb: "google-setup" },
  "bot-google-setup-show": { group: "bot", verb: "google-setup" },
  "bot-google-setup-need-user": { group: "bot", verb: "google-setup" },
  "bot-composio-setup": { group: "bot", verb: "composio" },
  "bot-composio-events": { group: "bot", verb: "composio" },
  "bot-tools-connect": { group: "bot", verb: "tools" },
  "bot-tools-add": { group: "bot", verb: "tools" },
  "bot-tools-rm": { group: "bot", verb: "tools" },
  "bot-create": { group: "bot", verb: "create" },
  "bot-post": { group: "bot", verb: "post" },
  "bot-reply": { group: "bot", verb: "reply" },
  "claude-teams": { group: null, direct: true, noJson: true },
  "exec": { group: null, direct: true }
};

// src/orca-adapter-core.ts
function resolveOrcaBinary(options = {}, platform = process.platform) {
  const candidates = [];
  const explicit = options.binary?.trim();
  if (explicit) candidates.push(explicit);
  const envBinary = (options.env?.ORCA_CLI_PATH ?? process.env.ORCA_CLI_PATH)?.trim();
  if (envBinary) candidates.push(envBinary);
  if (platform === "win32") {
    if (process.env.LOCALAPPDATA) candidates.push(join(process.env.LOCALAPPDATA, "Programs", "orca", "resources", "bin", "orca.exe"));
    if (process.env.USERPROFILE) candidates.push(join(process.env.USERPROFILE, "AppData", "Local", "Programs", "orca", "resources", "bin", "orca.exe"));
    candidates.push("orca.exe");
  } else if (platform === "linux") {
    candidates.push("orca", "orca-ide");
  } else {
    candidates.push("orca");
  }
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (isAbsolute(candidate) || candidate.includes("\\") || candidate.includes("/")) {
      if (existsSync(candidate)) return candidate;
    } else {
      return candidate;
    }
  }
  throw new OrcaHubError("not-configured", "Orca CLI not found: set ORCA_CLI_PATH or install Orca");
}
function orcaFailure(verb, error, extra = {}) {
  const code = error?.code === "no_active_sender_terminal" ? "no-sender" : "runtime-error";
  const orcaCode = error?.code;
  let message = error?.message ?? `Orca ${verb} failed`;
  message = redactUrlUserInfo(message);
  const redactedExtra = redactDeep(extra);
  if (error && isRecord(error.data)) {
    error = { ...error, data: redactDeep(error.data) };
  }
  if (orcaCode === "selector_ambiguous") {
    message += " \u2014 pass runId, or configure the adapter cwd option / ORCA_CWD so the workspace resolves unambiguously";
  }
  return new OrcaHubError(code, orcaCode ? `${orcaCode}: ${message}` : message, {
    verb,
    ...redactedExtra,
    // W2102: omit orcaCode entirely when the CLI error carries no code — an
    // explicit undefined member fails the host's lossless gate.
    ...orcaCode !== void 0 ? { orcaCode } : {},
    // W2095: omit data entirely when the CLI error carries none — an explicit
    // undefined member fails the host's lossless gate.
    ...error?.data !== void 0 ? { data: error.data } : {}
  });
}
function defaultSpawn(input) {
  return new Promise((resolve, reject) => {
    const child = spawn(input.args[0], input.args.slice(1), {
      cwd: input.cwd,
      env: input.env ?? process.env,
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"]
    });
    child.stdin?.on("error", () => {
    });
    if (input.stdin !== void 0) {
      child.stdin?.end(input.stdin, "utf8");
    } else {
      child.stdin?.end();
    }
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
      }
      reject(new OrcaHubError("spawn-failed", `Orca CLI timed out after ${input.timeoutMs ?? 0}ms`));
    }, input.timeoutMs ?? 12e4);
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr?.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(new OrcaHubError("spawn-failed", `Failed to spawn Orca CLI: ${error.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ exitCode: code, stdout, stderr });
    });
  });
}
var OrcaAdapterCore = class {
  options;
  autoFrom;
  /** W2401: last time the cached autoFrom was probed for liveness (Date.now ms). */
  autoFromCheckedAt = 0;
  /** W2401: where the --from of the LAST built argv came from — 'auto' (the
   * autoFrom cache) vs 'explicit' (config/env). The stale-handle retry only
   * fires for 'auto': an explicitly configured identity is never silently swapped. */
  lastFromSource = null;
  /** W2401: coalesce concurrent ensureAutoSender runs (attach's fire-and-forget
   * ensureSender races the watcher provider's async re-resolution) — one
   * discovery/creation round-trip, all callers share the result. */
  ensureInFlight;
  constructor(options = {}) {
    this.options = options;
  }
  timeoutMs() {
    return this.options.timeoutMs ?? 12e4;
  }
  /** True when the spawn cwd is explicitly configured (option or ORCA_CWD env). */
  get cwdConfigured() {
    return this.options.cwd !== void 0 || (this.options.env?.ORCA_CWD?.trim() ?? process.env.ORCA_CWD?.trim() ?? "") !== "";
  }
  /** Resolve (or create) the coordinator terminal handle; public for isolated live runners. */
  async ensureSender() {
    await this.ensureAutoSender();
    if (!this.autoFrom) throw new OrcaHubError("no-sender", "No coordinator terminal handle could be resolved");
    return this.autoFrom;
  }
  /** W2110: the hub's own coordinator handle, for verbs that identify by terminal. */
  get senderHandle() {
    return this.sender();
  }
  sender() {
    const from = this.options.from?.trim() || this.autoFrom || this.options.env?.ORCA_TERMINAL_HANDLE?.trim() || process.env.ORCA_TERMINAL_HANDLE?.trim();
    return from || void 0;
  }
  senderNeeded(verb, out) {
    const meta = ORCA_VERBS[verb];
    if (!meta.sender) return false;
    return !meta.senderWhen || meta.senderWhen(out);
  }
  /**
   * DS Bot chief has no Orca terminal handle by default. When a sender verb needs one
   * and none is configured, create one dedicated Orca coordinator terminal and reuse it.
   */
  async ensureAutoSender() {
    if (this.options.autoSender === false) return;
    if (this.ensureInFlight) return await this.ensureInFlight;
    const run = this.ensureAutoSenderInner();
    this.ensureInFlight = run;
    const clear = () => {
      if (this.ensureInFlight === run) this.ensureInFlight = void 0;
    };
    run.then(clear, clear);
    return await run;
  }
  async ensureAutoSenderInner() {
    if (this.autoFrom) {
      await this.verifyAutoSender();
      if (this.autoFrom) return;
    }
    let listed;
    try {
      listed = await this.call("terminal-list");
    } catch {
    }
    if (listed) {
      const rows = Array.isArray(listed.result.terminals) ? listed.result.terminals : [];
      const named = rows.filter((row) => row.title === "DS Bot Orca Hub" && typeof row.handle === "string" && row.handle.trim() !== "");
      const live = named.filter((row) => this.isLiveSenderTerminal(row));
      if (live.length > 1) {
        throw new OrcaHubError("runtime-error", `Multiple live "DS Bot Orca Hub" terminals found (${live.map((row) => String(row.handle)).join(", ")}); hub auto-sender will not pick one \u2014 close extras or set an explicit coordinator handle.`);
      }
      if (live.length === 1) {
        this.autoFrom = String(live[0].handle);
        return;
      }
      if (named.length > 0) {
        throw new OrcaHubError("no-sender", `Found "DS Bot Orca Hub" terminal(s) but none is live/connected (${named.map((row) => `${String(row.handle)}:connected=${String(row.connected ?? "unknown")},verdict=${String(row.verdict ?? "unknown")}`).join("; ")}); refusing to reuse a non-live coordinator terminal. Create/resume a live terminal or set an explicit coordinator handle.`);
      }
    }
    let created;
    try {
      created = await this.call("terminal-create", ["--title", "DS Bot Orca Hub", "--keep-open"]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const ambiguous = /selector_ambiguous/i.test(message);
      if (!ambiguous && !/No workspace was given/i.test(message)) throw error;
      if (ambiguous) {
        const detail = error instanceof OrcaHubError ? error.detail : void 0;
        const data = detail && isRecord(detail.data) ? detail.data : void 0;
        const wsList = data && Array.isArray(data.workspaces) ? data.workspaces : [];
        const selectors = wsList.map((row) => isRecord(row) ? row.selector : void 0).filter((s) => typeof s === "string" && s.trim() !== "");
        if (selectors.length === 1) {
          created = await this.call("terminal-create", ["--title", "DS Bot Orca Hub", "--worktree", selectors[0], "--keep-open"]);
        } else {
          throw new OrcaHubError("runtime-error", selectors.length > 0 ? `terminal-create matched multiple Orca workspaces for the cwd (${selectors.join(", ")}); hub auto-sender will not pick one \u2014 create the coordinator terminal with an explicit worktree (terminal-create worktree:<selector>) or configure cwd (adapter cwd option / ORCA_CWD)` : `terminal-create failed with selector_ambiguous and the CLI error offered no candidate workspaces; create the coordinator terminal with an explicit worktree (terminal-create worktree:<selector>) or configure cwd (adapter cwd option / ORCA_CWD)`);
        }
      } else {
        const ps = await this.call("worktree-ps");
        const rows = Array.isArray(ps.result.worktrees) ? ps.result.worktrees : [];
        const wid = rows.length > 0 && typeof rows[0].worktreeId === "string" ? String(rows[0].worktreeId) : void 0;
        if (!wid) throw error;
        created = await this.call("terminal-create", ["--title", "DS Bot Orca Hub", "--worktree", `id:${wid}`, "--keep-open"]);
      }
    }
    const record = created.result;
    const terminal = record.terminal && typeof record.terminal === "object" ? record.terminal : void 0;
    const handle = stringField(record, "handle") ?? stringField(terminal, "handle");
    if (!handle) {
      throw new OrcaHubError("no-sender", "Live sender verb needs a coordinator terminal handle; Orca terminal-create returned no handle");
    }
    this.autoFrom = handle;
  }
  /** A coordinator terminal is reusable only when Orca reports it as
   * actively connected and live. Missing/unknown liveness is not good enough. */
  isLiveSenderTerminal(row) {
    if (row.connected !== true) return false;
    if (row.orphaned === true) return false;
    if (typeof row.verdict === "string" && row.verdict !== "live") return false;
    return true;
  }
  /** W2401: is the handle still backed by a live terminal? Probe failure counts
   * as dead (dispatch rule). A listed row counts as alive only when it is
   * connected and not orphaned (verifies the connected/live state). */
  async senderAlive(handle) {
    try {
      const listed = await this.call("terminal-list");
      const rows = Array.isArray(listed.result.terminals) ? listed.result.terminals : [];
      const row = rows.find((r) => typeof r.handle === "string" && r.handle === handle);
      if (!row) return false;
      return this.isLiveSenderTerminal(row);
    } catch {
      return false;
    }
  }
  /** W2401: validate the CACHED autoFrom at most once per throttle window; clears
   * it when dead so the caller falls through to W2383 discovery/creation. */
  async verifyAutoSender() {
    if (!this.autoFrom) return;
    const throttle = Number(this.options.senderVerifyThrottleMs ?? 3e4);
    const nowMs = Date.now();
    if (throttle > 0 && nowMs - this.autoFromCheckedAt < throttle) return;
    this.autoFromCheckedAt = nowMs;
    const alive = await this.senderAlive(this.autoFrom);
    if (!alive) this.autoFrom = void 0;
  }
  /** W2401: drop the cached coordinator handle (stale terminal). The next sender
   * verb re-resolves per the W2383 rules; explicit config/env identities are
   * untouched. Public so the hub/watcher wiring can react to stable_pane_required. */
  invalidateSender() {
    this.autoFrom = void 0;
    this.autoFromCheckedAt = 0;
  }
  /** W2428 (W2426 P1-1): the live branch of a REGISTERED repo's main checkout,
   * straight from Orca's worktree registry (rows carry repoId/path/branch —
   * verified on 1.4.315: "refs/heads/main"). Resolution:
   *   id:<id>   → that repo's main worktree row
   *   name:<n>  → repo-list row by displayName, then its main worktree row
   *   path:<p>  → repo-list row by path, then its main worktree row
   *   bare path/anything else → undefined (caller falls back to the cwd probe)
   * The branch is stripped of refs/heads/; empty branch fields are skipped. */
  async resolveRepoBaseBranch(repoSelector) {
    if (!repoSelector || typeof repoSelector !== "string") return void 0;
    try {
      const selector = repoSelector.trim();
      let repoId;
      let repoPath;
      if (/^id:/i.test(selector)) {
        repoId = selector.slice(3).trim();
      } else {
        const listed2 = await this.call("repo-list");
        const repos = Array.isArray(listed2.result.repos) ? listed2.result.repos : [];
        const wanted = selector.replace(/^(name|path):/i, "").trim().toLowerCase();
        const row = repos.find((r) => {
          const p = typeof r.path === "string" ? r.path.toLowerCase().replace(/[\/]+$/, "") : "";
          const n = typeof r.displayName === "string" ? r.displayName.toLowerCase() : "";
          return p === wanted.toLowerCase() || n === wanted;
        });
        if (!row || typeof row.id !== "string") return void 0;
        repoId = row.id;
        repoPath = typeof row.path === "string" ? row.path : void 0;
      }
      if (!repoId) return void 0;
      const listed = await this.call("worktree-list");
      const rows = Array.isArray(listed.result.worktrees) ? listed.result.worktrees : [];
      const mine = rows.filter((r) => r.repoId === repoId);
      const main = mine.find((r) => r.isMainWorktree === true) ?? mine[0];
      const raw = main ? main.branch : void 0;
      if (typeof raw !== "string" || raw.trim() === "") return void 0;
      const branch = raw.trim().replace(/^refs\/heads\//i, "");
      if (branch === "" || branch === "HEAD" || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch)) return void 0;
      const path3 = typeof main?.path === "string" ? main.path : void 0;
      const probePath = repoPath ?? path3;
      if (probePath) {
        try {
          if (!existsSync(probePath)) return void 0;
        } catch {
          return void 0;
        }
      }
      return branch;
    } catch {
      return void 0;
    }
  }
  /** W2420 (W2402 finding 1): the CURRENT branch of the git checkout at the cwd —
   * used to default worker-start --base-branch for new worktrees. Best-effort:
   * any failure (no git, not a checkout, timeout) returns undefined and the CLI
   * default applies. Runs through defaultSpawn (a REAL git subprocess — it probes
   * the machine, not the Orca fake), only when a new worktree is requested and
   * workerBaseBranchAuto is not disabled. */
  async currentGitBranch() {
    if (this.options.workerBaseBranchAuto === false) return void 0;
    const cwd = this.options.cwd ?? (this.options.env?.ORCA_CWD?.trim() || process.cwd());
    const env = { ...process.env, ...this.options.env };
    const git = this.options.gitBinary?.trim() || "git";
    try {
      const output = await defaultSpawn({ args: [git, "-C", cwd, "rev-parse", "--abbrev-ref", "HEAD"], cwd, env, timeoutMs: 5e3 });
      if (output.exitCode !== 0) return void 0;
      const branch = output.stdout.trim();
      if (branch === "" || branch === "HEAD" || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch)) return void 0;
      return branch;
    } catch {
      return void 0;
    }
  }
  /** W2401: does this error mean the coordinator handle lost its terminal? */
  isStaleSenderFailure(error) {
    const message = error instanceof Error ? error.message : String(error ?? "");
    return /stable_pane_required/i.test(message);
  }
  buildArgs(verb, flags) {
    const meta = ORCA_VERBS[verb];
    const head = meta.verb ?? verb;
    const args = meta.group ? [meta.group, head] : [head];
    const out = [...args, ...flags];
    if (meta.noJson === true) return out;
    if (this.options.dryRun === true) {
      out.push("--json");
      return out;
    }
    if (this.senderNeeded(verb, out)) {
      const from = this.sender();
      if (!from) {
        throw new OrcaHubError("no-sender", `Live ${verb} needs a coordinator terminal handle; set ORCA_TERMINAL_HANDLE or pass from`);
      }
      this.lastFromSource = this.autoFrom !== void 0 && from === this.autoFrom ? "auto" : "explicit";
      out.push("--from", from);
    }
    out.push("--json");
    return out;
  }
  /**
   * Call an Orca CLI verb. Every call is fail-closed: non-zero exit, unparsable output,
   * or an ok:false envelope throws; ids are copied only from Orca output.
   */
  async call(verb, flags = [], opts = {}) {
    if (this.options.dryRun !== true && verb !== "terminal-create" && !this.sender()) {
      const meta = ORCA_VERBS[verb];
      const head = meta.verb ?? verb;
      const base = meta.group ? [meta.group, head, ...flags] : [head, ...flags];
      if (meta.sender && meta.senderAuto !== false && (!meta.senderWhen || meta.senderWhen(base))) {
        await this.ensureAutoSender();
      }
    }
    try {
      return await this.spawnCall(verb, flags, opts);
    } catch (error) {
      if (!this.isStaleSenderFailure(error) || this.lastFromSource !== "auto" || this.options.autoSender === false) throw error;
      this.invalidateSender();
      this.lastFromSource = null;
      await this.ensureAutoSender();
      return await this.spawnCall(verb, flags, opts);
    }
  }
  /** W2401: build args and run one CLI round-trip (the stale-sender retry calls
   * this a second time with a freshly resolved handle). */
  async spawnCall(verb, flags, opts) {
    this.lastFromSource = null;
    const args = this.buildArgs(verb, flags);
    if (this.options.dryRun === true) {
      return { verb, args, result: { dryRun: true } };
    }
    const binary = resolveOrcaBinary(this.options);
    const env = { ...process.env, ...this.options.env };
    const runner = this.options.spawn ?? defaultSpawn;
    const cwd = this.options.cwd ?? (this.options.env?.ORCA_CWD?.trim() || process.cwd());
    const argvLength = args.join(" ").length;
    if (argvLength > 3e4) {
      throw new OrcaHubError("invalid-argument", `Orca ${verb} argv is ${argvLength} chars (> 30000) \u2014 use the verb's file/stdin-based input flag if it has one, or shorten the payload`);
    }
    const output = await runner({ args: [binary, ...args], cwd, env, timeoutMs: opts.timeoutMs ?? this.timeoutMs(), stdin: opts.stdin });
    if (output.exitCode !== 0) {
      let parsedError;
      try {
        parsedError = parseOrcaJson(output.stdout).error;
      } catch {
      }
      throw orcaFailure(verb, parsedError, {
        exitCode: output.exitCode,
        stdout: output.stdout,
        stderr: output.stderr
      });
    }
    const parsed = parseOrcaJson(output.stdout);
    if (!parsed.ok) throw orcaFailure(verb, parsed.error, { exitCode: 0, stdout: output.stdout });
    return { verb, args, result: parsed.result, raw: parsed.raw };
  }
  // ---- typed surface ----
  /** W2260/W2283: remote-target flags (--pairing-code/--environment), shared by the
   * readonly batch and (W2283 Batch 1) every orchestration verb whose 1.4.312 help
   * lists them. Kept on the base class so every subclass inherits one definition. */
  remoteTargetFlags(remote) {
    const flags = [];
    if (remote?.pairingCode) flags.push("--pairing-code", remote.pairingCode);
    if (remote?.environment) flags.push("--environment", remote.environment);
    return flags;
  }
  async status(remote) {
    return this.call("status", [...this.remoteTargetFlags(remote ?? {})]);
  }
  /**
   * List live Orca terminals. This is how a host that has no ORCA_TERMINAL_HANDLE
   * (a DS Bot chief outside an Orca pane) finds a handle to pass as --from.
   */
  async terminalList(worktree) {
    const flags = worktree ? ["--worktree", worktree] : [];
    return this.call("terminal-list", flags);
  }
  /** Create a dedicated coordinator terminal in an Orca worktree and return its handle. */
  async terminalCreate(input = {}) {
    const flags = [];
    if (input.worktree) flags.push("--worktree", input.worktree);
    if (input.title) flags.push("--title", input.title);
    if (input.command) flags.push("--command", input.command);
    if (input.keepOpen) flags.push("--keep-open");
    return this.call("terminal-create", flags);
  }
  async runCreate(objective, remote) {
    if (!objective || objective.trim() === "") throw new OrcaHubError("invalid-argument", "run-create requires --objective");
    return this.call("run-create", ["--objective", objective, ...this.remoteTargetFlags(remote)]);
  }
  async runShow(runId, remote) {
    if (!runId) throw new OrcaHubError("invalid-argument", "run-show requires run id");
    return this.call("run-show", ["--id", runId, ...this.remoteTargetFlags(remote)]);
  }
  async runList(remote) {
    return this.call("run-list", this.remoteTargetFlags(remote));
  }
  async runUse(runId, remote) {
    if (!runId) throw new OrcaHubError("invalid-argument", "run-use requires run id");
    return this.call("run-use", ["--id", runId, ...this.remoteTargetFlags(remote)]);
  }
  async taskCreate(input) {
    if (!input.spec || input.spec.trim() === "") throw new OrcaHubError("invalid-argument", "task-create requires spec");
    const stdin = input.spec.length > 8e3 ? input.spec : void 0;
    const flags = stdin !== void 0 ? ["--spec-file", "-"] : ["--spec", input.spec];
    if (input.taskTitle) flags.push("--task-title", input.taskTitle);
    if (input.displayName) flags.push("--display-name", input.displayName);
    if (input.deps) flags.push("--deps", input.deps);
    if (input.parent) flags.push("--parent", input.parent);
    if (input.run) flags.push("--run", input.run);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("task-create", flags, stdin !== void 0 ? { stdin } : {});
  }
  async taskList(input = {}) {
    const flags = [];
    if (input.run) flags.push("--run", input.run);
    if (input.status) flags.push("--status", input.status);
    if (input.ready) flags.push("--ready");
    if (input.brief) flags.push("--brief");
    flags.push(...this.remoteTargetFlags(input));
    return this.call("task-list", flags);
  }
  async taskUpdate(input) {
    if (input.note !== void 0) {
      if (input.status !== void 0 || input.result !== void 0) throw new OrcaHubError("invalid-argument", "task-update --note cannot be combined with --status/--result (help: --note <text> | --status <status> [--result])");
      if (input.id !== void 0) throw new OrcaHubError("invalid-argument", "task-update --note must omit --id (help Notes: active workers only)");
      if (input.note.length > 500) throw new OrcaHubError("invalid-argument", "task-update --note is limited to 500 characters (got " + input.note.length + ")");
      const noteFlags = ["--note", input.note];
      if (input.run) noteFlags.push("--run", input.run);
      noteFlags.push(...this.remoteTargetFlags(input));
      return this.call("task-update", noteFlags);
    }
    if (!input.id) throw new OrcaHubError("invalid-argument", "task-update requires --id (or --note for the passive-progress form)");
    if (!input.status) throw new OrcaHubError("invalid-argument", "task-update requires --status");
    const flags = ["--id", input.id, "--status", input.status];
    if (input.result) flags.push("--result", input.result);
    if (input.run) flags.push("--run", input.run);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("task-update", flags);
  }
  async workerStart(input) {
    const agent = (input.agent ?? this.options.agent ?? "").trim();
    if (!agent) throw new OrcaHubError("no-agent", "worker-start requires --agent (<id> such as claude, codex, kimi, dsh)");
    if (!input.task && !input.spec) throw new OrcaHubError("invalid-argument", "worker-start requires --task or --spec");
    if (typeof input.on === "boolean") throw new OrcaHubError("invalid-argument", "worker-start --on must be a string server selector, not a boolean (help: --on <saved-environment>)");
    if (input.item !== void 0 && (!Number.isInteger(input.item) || input.item < 1)) throw new OrcaHubError("invalid-argument", "worker-start --item must be an integer \u2265 1 (got " + input.item + ")");
    if (input.item !== void 0 && input.on !== void 0) throw new OrcaHubError("invalid-argument", "worker-start --item cannot be combined with --on (help Notes)");
    if (input.retryOf !== void 0 && !input.task) throw new OrcaHubError("invalid-argument", "worker-start --retry-of needs --task naming the failed Task (help Notes: --spec creates a new one)");
    const createsWorktree = input.worktree === "new-child" || input.worktree === "new-top-level";
    let baseBranch = input.baseBranch;
    if (createsWorktree && !baseBranch && this.options.workerBaseBranchAuto !== false) {
      baseBranch = await this.resolveRepoBaseBranch(input.repo);
      if (!baseBranch) baseBranch = await this.currentGitBranch();
    }
    const flags = [];
    if (input.task) flags.push("--task", input.task);
    if (input.spec) flags.push("--spec", input.spec);
    if (input.run) flags.push("--run", input.run);
    if (input.agent) flags.push("--agent", agent);
    if (input.model) flags.push("--model", input.model);
    if (input.effort) flags.push("--effort", input.effort);
    if (input.worktree) flags.push("--worktree", input.worktree);
    if (input.name) flags.push("--name", input.name);
    if (input.repo) flags.push("--repo", input.repo);
    if (baseBranch) flags.push("--base-branch", baseBranch);
    if (input.displayName) flags.push("--display-name", input.displayName);
    if (input.taskTitle) flags.push("--task-title", input.taskTitle);
    if (input.deps) flags.push("--deps", input.deps);
    if (input.parent) flags.push("--parent", input.parent);
    const setup = input.setup ?? this.options.setup;
    if (setup) flags.push("--setup", setup);
    if (input.keepOpen) flags.push("--keep-open");
    if (input.timeoutMs !== void 0) flags.push("--timeout-ms", String(input.timeoutMs));
    if (input.item !== void 0) flags.push("--item", String(input.item));
    if (input.on) flags.push("--on", input.on);
    if (input.retryOf) flags.push("--retry-of", input.retryOf);
    if (input.for) flags.push("--for", input.for);
    if (input.comment) flags.push("--comment", input.comment);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("worker-start", flags);
  }
  async workerShow(dispatchId, remote) {
    if (!dispatchId) throw new OrcaHubError("invalid-argument", "worker-show requires dispatch id");
    return this.call("worker-show", ["--dispatch", dispatchId, ...this.remoteTargetFlags(remote)]);
  }
  async workerRead(dispatchId, source, cursor, limit, remote) {
    if (!dispatchId) throw new OrcaHubError("invalid-argument", "worker-read requires dispatch id");
    const flags = ["--dispatch", dispatchId];
    if (source) flags.push("--source", source);
    if (cursor) flags.push("--cursor", cursor);
    if (limit !== void 0) flags.push("--limit", String(limit));
    flags.push(...this.remoteTargetFlags(remote));
    return this.call("worker-read", flags);
  }
  async workerStop(dispatchId, remote) {
    if (!dispatchId) throw new OrcaHubError("invalid-argument", "worker-stop requires dispatch id");
    return this.call("worker-stop", ["--dispatch", dispatchId, ...this.remoteTargetFlags(remote)]);
  }
  async workerRelease(dispatchId, remote) {
    if (!dispatchId) throw new OrcaHubError("invalid-argument", "worker-release requires dispatch id");
    return this.call("worker-release", ["--dispatch", dispatchId, ...this.remoteTargetFlags(remote)]);
  }
  async gateCreate(input) {
    if (!input.task) throw new OrcaHubError("invalid-argument", "gate-create requires --task");
    if (!input.question) throw new OrcaHubError("invalid-argument", "gate-create requires --question");
    const flags = ["--task", input.task, "--question", input.question];
    if (input.options) flags.push("--options", input.options);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("gate-create", flags);
  }
  async gateResolve(gateId, resolution, remote) {
    if (!gateId) throw new OrcaHubError("invalid-argument", "gate-resolve requires gate id");
    if (!resolution) throw new OrcaHubError("invalid-argument", "gate-resolve requires resolution");
    return this.call("gate-resolve", ["--id", gateId, "--resolution", resolution, ...this.remoteTargetFlags(remote)]);
  }
  async gateList(run, remote) {
    const flags = run ? ["--run", run] : [];
    flags.push(...this.remoteTargetFlags(remote));
    return this.call("gate-list", flags);
  }
  async inbox(run, remote, full) {
    const flags = run ? ["--run", run] : [];
    if (full === true) flags.push("--full");
    flags.push(...this.remoteTargetFlags(remote));
    return this.call("inbox", flags);
  }
};

// src/plugin-create-input.ts
var PLUGIN_CREATE_TEMPLATES = ["theme", "terminal-theme", "icon-theme", "syntax", "language-pack", "editor", "panel", "components", "worker-panel", "hook"];
function pluginCreateArgs(input) {
  if (typeof input.dir !== "string" || input.dir.trim() === "") throw new OrcaHubError("invalid-argument", "plugin-create requires a non-empty dir string");
  if (typeof input.template !== "string" || !PLUGIN_CREATE_TEMPLATES.includes(input.template)) {
    throw new OrcaHubError("invalid-argument", "plugin-create template must be one of: " + PLUGIN_CREATE_TEMPLATES.join(", "));
  }
  for (const [key, value] of Object.entries({ publisher: input.publisher, id: input.id, name: input.name })) {
    if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
      throw new OrcaHubError("invalid-argument", `plugin-create ${key} must be a non-empty string when supplied`);
    }
  }
  const flags = [input.dir, "--template", input.template];
  if (input.publisher !== void 0) flags.push("--publisher", input.publisher);
  if (input.id !== void 0) flags.push("--id", input.id);
  if (input.name !== void 0) flags.push("--name", input.name);
  return flags;
}

// src/bot-create-input.ts
function botCreateArgs(input) {
  if (!input || typeof input !== "object") throw new OrcaHubError("invalid-argument", "bot-create requires name and purpose");
  for (const key of ["name", "purpose"]) {
    const value = input[key];
    if (typeof value !== "string" || value.trim() === "") throw new OrcaHubError("invalid-argument", "bot-create requires a non-empty " + key + " string");
  }
  const optional = [
    ["on", input.on],
    ["template", input.template],
    ["agent", input.agent],
    ["model", input.model],
    ["effort", input.effort],
    ["watches", input.watches],
    ["does", input.does],
    ["reports", input.reports]
  ];
  for (const [key, value] of optional) {
    if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
      throw new OrcaHubError("invalid-argument", "bot-create " + key + " must be a non-empty string");
    }
  }
  const worktrees = input.worktree === void 0 ? [] : Array.isArray(input.worktree) ? input.worktree : [input.worktree];
  if (worktrees.some((worktree) => typeof worktree !== "string" || worktree.trim() === "")) {
    throw new OrcaHubError("invalid-argument", "bot-create worktree entries must be non-empty strings");
  }
  const flags = ["--offer", "--name", input.name, "--purpose", input.purpose];
  for (const [key, value] of optional) if (value !== void 0) flags.push("--" + key, value);
  for (const worktree of worktrees) flags.push("--worktree", worktree);
  return flags;
}

// src/automations-watch-pr-input.ts
function automationsWatchPrArgs(input) {
  if (typeof input.pr !== "string" || input.pr.trim() === "") throw new OrcaHubError("invalid-argument", "automations-watch-pr requires a non-empty PR string");
  if (typeof input.bot !== "string" || input.bot.trim() === "") throw new OrcaHubError("invalid-argument", "automations-watch-pr requires a non-empty bot string");
  if (input.by !== void 0 && input.for !== void 0) throw new OrcaHubError("invalid-argument", "automations-watch-pr --by and --for are mutually exclusive");
  for (const [key, value] of Object.entries({ by: input.by, for: input.for, prompt: input.prompt, name: input.name, agent: input.agent, model: input.model, effort: input.effort, runsIn: input.runsIn, resultsTo: input.resultsTo, pairingCode: input.pairingCode, environment: input.environment })) {
    if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) throw new OrcaHubError("invalid-argument", `automations-watch-pr ${key} must be a non-empty string`);
  }
  const options = [
    ["--by", input.by],
    ["--for", input.for],
    ["--prompt", input.prompt],
    ["--name", input.name],
    ["--agent", input.agent],
    ["--model", input.model],
    ["--effort", input.effort],
    ["--runs-in", input.runsIn],
    ["--results-to", input.resultsTo]
  ];
  const flags = [input.pr, "--bot", input.bot];
  for (const [flag, value] of options) if (value !== void 0) flags.push(flag, value);
  return flags;
}

// src/bot-reply-input.ts
function botReplyArgs(input) {
  for (const [key, value] of Object.entries({ text: input.text, textFile: input.textFile, react: input.react, cardFile: input.cardFile })) {
    if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) throw new OrcaHubError("invalid-argument", `bot-reply ${key} must be a non-empty string`);
  }
  for (const [key, value] of Object.entries({ note: input.note, file: input.file, choice: input.choice })) {
    const entries = value === void 0 ? [] : Array.isArray(value) ? value : [value];
    if (entries.some((entry) => typeof entry !== "string" || entry.trim() === "")) throw new OrcaHubError("invalid-argument", `bot-reply ${key} entries must be non-empty strings`);
  }
  if (input.leaveThread !== void 0 && typeof input.leaveThread !== "boolean") throw new OrcaHubError("invalid-argument", "bot-reply leaveThread must be a boolean");
  const hasPayload = [input.text, input.textFile, input.cardFile, input.react, input.choice, input.file, input.note].some((value) => value !== void 0 && (!Array.isArray(value) || value.length > 0)) || input.leaveThread === true;
  if (!hasPayload) throw new OrcaHubError("invalid-argument", "bot-reply requires at least one payload (text/text-file/card-file/react/choice/file/note/leave-thread)");
  const flags = [];
  if (input.text !== void 0) flags.push("--text", input.text);
  if (input.textFile !== void 0) flags.push("--text-file", input.textFile);
  for (const [flag, value] of [["--note", input.note], ["--file", input.file], ["--choice", input.choice]]) {
    const entries = value === void 0 ? [] : Array.isArray(value) ? value : [value];
    for (const entry of entries) flags.push(flag, entry);
  }
  if (input.react !== void 0) flags.push("--react", input.react);
  if (input.cardFile !== void 0) flags.push("--card-file", input.cardFile);
  if (input.leaveThread === true) flags.push("--leave-thread");
  return flags;
}

// src/orca-adapter-p1.ts
var OrcaAdapter = class extends OrcaAdapterCore {
  // ---- W2105 P1 typed surface (each flag verified against 1.4.312 --help) ----
  async runCurrent(full, remote) {
    return this.call("run-current", [...full === true ? ["--full"] : [], ...this.remoteTargetFlags(remote)]);
  }
  async sendMail(input) {
    if (!input.subject || input.subject.trim() === "") throw new OrcaHubError("invalid-argument", "send requires --subject");
    if (input.chat !== void 0 && !input.to?.startsWith("bot:")) throw new OrcaHubError("invalid-argument", "send --chat requires --to bot:<name> (help: With --to bot:<name>)");
    if (input.chat === "new" && input.type !== "handoff" && input.type !== "question") throw new OrcaHubError("invalid-argument", "send --chat new needs --type handoff or --type question (help)");
    if (input.item !== void 0 && input.chat !== void 0) throw new OrcaHubError("invalid-argument", "send --chat and --item are mutually exclusive (help Usage: [--chat <id|new> | --item <n>])");
    if (input.item !== void 0 && (!Number.isInteger(input.item) || input.item < 1)) throw new OrcaHubError("invalid-argument", "send --item must be an integer \u2265 1 (got " + input.item + ")");
    if (input.item !== void 0 && !input.to?.startsWith("bot:") && !input.to?.startsWith("dispatch:")) throw new OrcaHubError("invalid-argument", "send --item requires --to bot:<name> or dispatch:<id> (help)");
    if (typeof input.on === "boolean") throw new OrcaHubError("invalid-argument", "send --on must be a string server selector, not a boolean (help: --on <server>)");
    if (input.on !== void 0 && input.onClient !== void 0) throw new OrcaHubError("invalid-argument", "send --on and --on-client are mutually exclusive (Usage: [--on <server> | --on-client <computer>])");
    if (input.for !== void 0 && !input.to?.startsWith("dispatch:")) throw new OrcaHubError("invalid-argument", "send --for requires --to dispatch:<id> (help)");
    if (input.for !== void 0 && (input.on !== void 0 || input.onClient !== void 0)) throw new OrcaHubError("invalid-argument", "send --for refuses --on/--on-client (help)");
    const flags = ["--subject", input.subject];
    if (input.to) flags.push("--to", input.to);
    const stdin = input.body !== void 0 && input.body.length > 8e3 ? input.body : void 0;
    if (input.body !== void 0) flags.push(...stdin !== void 0 ? ["--body-file", "-"] : ["--body", input.body]);
    if (input.run) flags.push("--run", input.run);
    if (input.type) flags.push("--type", input.type);
    if (input.priority) flags.push("--priority", input.priority);
    if (input.threadId) flags.push("--thread-id", input.threadId);
    if (input.payload) flags.push("--payload", input.payload);
    if (input.taskId) flags.push("--task-id", input.taskId);
    if (input.dispatchId) flags.push("--dispatch-id", input.dispatchId);
    if (input.outcome) flags.push("--outcome", input.outcome);
    if (input.filesModified) flags.push("--files-modified", input.filesModified);
    if (input.reportPath) flags.push("--report-path", input.reportPath);
    if (input.chat) flags.push("--chat", input.chat);
    if (input.item !== void 0) flags.push("--item", String(input.item));
    if (input.on) flags.push("--on", input.on);
    if (input.onClient) flags.push("--on-client", input.onClient);
    if (input.for) flags.push("--for", input.for);
    if (input.on !== void 0 && (input.environment !== void 0 || input.pairingCode !== void 0)) throw new OrcaHubError("invalid-argument", "send --on cannot be combined with --environment/--pairing-code (help Notes: do not use --environment)");
    flags.push(...this.remoteTargetFlags(input));
    return this.call("send", flags, stdin !== void 0 ? { stdin } : {});
  }
  async checkMail(input = {}) {
    if (!input.terminal || input.terminal.trim() === "") throw new OrcaHubError("invalid-argument", "check requires --terminal (the coordinator handle whose mailbox is being consumed; the CLI would otherwise use the caller's own identity)");
    const flags = ["--terminal", input.terminal];
    if (input.run) flags.push("--run", input.run);
    if (input.ack) flags.push("--ack", input.ack);
    if (input.unread === true) flags.push("--unread");
    if (input.peek === true) flags.push("--peek");
    if (input.all === true) flags.push("--all");
    if (input.types) flags.push("--types", input.types);
    if (input.wait === true) flags.push("--wait");
    if (input.timeoutMs !== void 0) flags.push("--timeout-ms", String(input.timeoutMs));
    if (input.retryRequest) flags.push("--retry-request", input.retryRequest);
    flags.push(...this.remoteTargetFlags(input));
    const spawnTimeoutMs = input.wait === true ? (input.timeoutMs ?? 3e5) + 3e4 : void 0;
    return this.call("check", flags, spawnTimeoutMs === void 0 ? {} : { timeoutMs: spawnTimeoutMs });
  }
  async askCoordinator(input) {
    if (!input.question && !input.resume) throw new OrcaHubError("invalid-argument", "ask requires question or resume");
    const flags = [];
    if (input.question) flags.push("--question", input.question);
    if (input.resume) flags.push("--resume", input.resume);
    if (input.to) flags.push("--to", input.to);
    if (input.run) flags.push("--run", input.run);
    if (input.options) flags.push("--options", input.options);
    if (input.wait === true) flags.push("--wait");
    if (input.timeoutMs !== void 0) flags.push("--timeout-ms", String(input.timeoutMs));
    flags.push(...this.remoteTargetFlags(input));
    const spawnTimeoutMs = input.wait === true ? (input.timeoutMs ?? 6e5) + 3e4 : void 0;
    return this.call("ask", flags, spawnTimeoutMs === void 0 ? {} : { timeoutMs: spawnTimeoutMs });
  }
  async replyMail(input) {
    if (!input.id) throw new OrcaHubError("invalid-argument", "reply requires --id");
    if (input.body === void 0 || input.body === "") throw new OrcaHubError("invalid-argument", "reply requires --body");
    const stdin = input.body.length > 8e3 ? input.body : void 0;
    const flags = ["--id", input.id, ...stdin !== void 0 ? ["--body-file", "-"] : ["--body", input.body]];
    if (input.run) flags.push("--run", input.run);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("reply", flags, stdin !== void 0 ? { stdin } : {});
  }
  async dispatchTask(input) {
    if (!input.taskId) throw new OrcaHubError("invalid-argument", "dispatch requires --task");
    if (!input.to) throw new OrcaHubError("invalid-argument", "dispatch requires --to");
    const flags = ["--task", input.taskId, "--to", input.to];
    if (input.run) flags.push("--run", input.run);
    if (input.inject === true) flags.push("--inject");
    if (input.dryRun === true) flags.push("--dry-run");
    if (input.returnPreamble === true) flags.push("--return-preamble");
    flags.push(...this.remoteTargetFlags(input));
    return this.call("dispatch", flags);
  }
  async dispatchShow(input) {
    if (!input.taskId) throw new OrcaHubError("invalid-argument", "dispatch-show requires --task");
    const flags = ["--task", input.taskId];
    if (input.preamble === true) flags.push("--preamble");
    flags.push(...this.remoteTargetFlags(input));
    return this.call("dispatch-show", flags);
  }
  async brief(dispatchId, remote) {
    if (!dispatchId) throw new OrcaHubError("invalid-argument", "brief requires --dispatch");
    return this.call("brief", ["--dispatch", dispatchId, ...this.remoteTargetFlags(remote)]);
  }
  async workerList(input = {}) {
    const flags = [];
    if (input.run) flags.push("--run", input.run);
    if (input.terminalState) flags.push("--terminal-state", input.terminalState);
    if (input.includeRemote === true) flags.push("--include-remote");
    if (input.cursor) flags.push("--cursor", input.cursor);
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    flags.push(...this.remoteTargetFlags(input));
    return this.call("worker-list", flags);
  }
  async workerKeepOpen(dispatchId, remote) {
    if (!dispatchId) throw new OrcaHubError("invalid-argument", "worker-keep-open requires --dispatch");
    return this.call("worker-keep-open", ["--dispatch", dispatchId, ...this.remoteTargetFlags(remote)]);
  }
  async workerAbandon(dispatchId, remote) {
    if (!dispatchId) throw new OrcaHubError("invalid-argument", "worker-abandon requires --dispatch");
    return this.call("worker-abandon", ["--dispatch", dispatchId, ...this.remoteTargetFlags(remote)]);
  }
  async requestShow(requestId, remote) {
    if (!requestId) throw new OrcaHubError("invalid-argument", "request-show requires --request");
    return this.call("request-show", ["--request", requestId, ...this.remoteTargetFlags(remote)]);
  }
  async denyPrompt(input) {
    if (!input.dispatchId) throw new OrcaHubError("invalid-argument", "deny requires --dispatch");
    if (!input.approvalId) throw new OrcaHubError("invalid-argument", "deny requires --prompt (the approval id from the escalation)");
    if (!input.reason) throw new OrcaHubError("invalid-argument", "deny requires --reason");
    return this.call("deny", ["--dispatch", input.dispatchId, "--prompt", input.approvalId, "--reason", input.reason, ...this.remoteTargetFlags(input)]);
  }
  async resetScope(scope, remote) {
    const flags = scope === "all" ? ["--all"] : scope === "tasks" ? ["--tasks"] : scope === "messages" ? ["--messages"] : [];
    if (flags.length === 0) throw new OrcaHubError("invalid-argument", "reset scope must be one of: all | tasks | messages");
    flags.push(...this.remoteTargetFlags(remote));
    return this.call("reset", flags);
  }
  async worktreeList(input = {}) {
    const flags = [];
    if (input.repo) flags.push("--repo", input.repo);
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    return this.call("worktree-list", flags);
  }
  async worktreeCreate(input) {
    if (!input.name || input.name.trim() === "") throw new OrcaHubError("invalid-argument", "worktree-create requires --name");
    if (!input.repo && !input.project) throw new OrcaHubError("invalid-argument", "worktree-create requires --repo or --project");
    if (input.noParent === true && input.parentWorktree !== void 0) throw new OrcaHubError("invalid-argument", "worktree-create: --no-parent and --parent-worktree are mutually exclusive \u2014 pick one lineage explicitly");
    if (input.parentWorktree !== void 0 && (typeof input.parentWorktree !== "string" || input.parentWorktree.trim() === "")) throw new OrcaHubError("invalid-argument", "worktree-create parent-worktree must be a non-empty string");
    const flags = ["--name", input.name, ...input.repo ? ["--repo", input.repo] : [], ...input.project ? ["--project", input.project] : [], ...input.agent ? ["--agent", input.agent] : [], ...input.prompt ? ["--prompt", input.prompt] : [], ...input.model ? ["--model", input.model] : [], ...input.effort ? ["--effort", input.effort] : [], ...input.surface ? ["--surface", input.surface] : [], ...input.setup ? ["--setup", input.setup] : [], ...input.baseBranch ? ["--base-branch", input.baseBranch] : [], ...input.activate === true ? ["--activate"] : [], ...input.noParent === true ? ["--no-parent"] : [], ...input.parentWorktree ? ["--parent-worktree", input.parentWorktree] : []];
    return this.call("worktree-create", flags);
  }
  async worktreeShow(worktree) {
    if (!worktree) throw new OrcaHubError("invalid-argument", "worktree-show requires --worktree");
    return this.call("worktree-show", ["--worktree", worktree]);
  }
  async worktreeRm(input) {
    if (!input.worktree) throw new OrcaHubError("invalid-argument", "worktree-rm requires --worktree");
    const flags = ["--worktree", input.worktree];
    if (input.force === true) flags.push("--force");
    if (input.deleteBranch === true) flags.push("--delete-branch");
    if (input.runHooks === true) flags.push("--run-hooks");
    return this.call("worktree-rm", flags);
  }
  async worktreePs(input = {}) {
    const flags = [];
    if (input.since) flags.push("--since", input.since);
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    if (input.agentWait === true) flags.push("--agent-wait");
    return this.call("worktree-ps", flags);
  }
  async terminalRead(input = {}) {
    if (!input.terminal || input.terminal.trim() === "") throw new OrcaHubError("invalid-argument", "terminal-read requires --terminal (the CLI would otherwise read the current worktree's active terminal)");
    const flags = ["--terminal", input.terminal];
    if (input.cursor !== void 0) flags.push("--cursor", String(input.cursor));
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    if (input.screen === true) flags.push("--screen");
    return this.call("terminal-read", flags);
  }
  async terminalSendText(input) {
    if (!input.terminal || input.terminal.trim() === "") throw new OrcaHubError("invalid-argument", "terminal-send requires --terminal (the CLI would otherwise type into the current worktree's active terminal)");
    const flags = ["--terminal", input.terminal];
    if (input.text !== void 0) flags.push("--text", input.text);
    if (input.enter === true) flags.push("--enter");
    if (input.interrupt === true) flags.push("--interrupt");
    if (input.waitSubmit !== void 0) flags.push("--wait-submit", String(input.waitSubmit));
    return this.call("terminal-send", flags);
  }
  async terminalWaitFor(input) {
    if (input.waitFor !== "exit" && input.waitFor !== "tui-idle") throw new OrcaHubError("invalid-argument", "terminal-wait --for must be exit or tui-idle");
    if (!input.terminal || input.terminal.trim() === "") throw new OrcaHubError("invalid-argument", "terminal-wait requires --terminal (the CLI would otherwise watch the current worktree's active terminal)");
    const cliTimeoutMs = Math.min(input.timeoutMs ?? 6e4, 6e5);
    const flags = ["--for", input.waitFor];
    if (input.terminal) flags.push("--terminal", input.terminal);
    if (input.timeoutMs !== void 0) flags.push("--timeout-ms", String(cliTimeoutMs));
    const spawnTimeoutMs = cliTimeoutMs + 3e4;
    return this.call("terminal-wait", flags, { timeoutMs: spawnTimeoutMs });
  }
  async terminalCloseTarget(input) {
    if (!input.terminal && !input.worktree) throw new OrcaHubError("invalid-argument", "terminal-close requires --terminal or --worktree (with --all)");
    if (input.worktree && input.all !== true) throw new OrcaHubError("invalid-argument", "terminal-close with --worktree requires --all");
    const flags = [];
    if (input.terminal) flags.push("--terminal", input.terminal);
    if (input.tab === true) flags.push("--tab");
    if (input.worktree) flags.push("--worktree", input.worktree);
    if (input.all === true) flags.push("--all");
    return this.call("terminal-close", flags);
  }
  async agentInstalled(input = {}) {
    const flags = [];
    if (input.worktree) flags.push("--worktree", input.worktree);
    return this.call("agent-installed", flags);
  }
  async agentModels(input) {
    if (!input.agent) throw new OrcaHubError("invalid-argument", "agent-models requires --agent");
    const flags = ["--agent", input.agent];
    if (input.worktree) flags.push("--worktree", input.worktree);
    return this.call("agent-models", flags);
  }
  async agentLaunch(input) {
    if (!input.agent) throw new OrcaHubError("invalid-argument", "agent-launch requires --agent");
    if (!input.worktree || input.worktree.trim() === "") throw new OrcaHubError("invalid-argument", "agent-launch requires --worktree (the CLI default lands in the workspace containing the current directory, which is not a choice the chief made)");
    const flags = ["--agent", input.agent];
    if (input.worktree) flags.push("--worktree", input.worktree);
    if (input.prompt) flags.push("--prompt", input.prompt);
    if (input.model) flags.push("--model", input.model);
    if (input.effort) flags.push("--effort", input.effort);
    if (input.surface) flags.push("--surface", input.surface);
    return this.call("agent-launch", flags);
  }
  async agentList(input = {}) {
    const flags = [];
    if (input.worktree) flags.push("--worktree", input.worktree);
    if (input.state) flags.push("--state", input.state);
    return this.call("agent-list", flags);
  }
  async agentShow(sessionId) {
    if (!sessionId) throw new OrcaHubError("invalid-argument", "agent-show requires the orca_session_id");
    return this.call("agent-show", ["--id", sessionId]);
  }
  async agentRead(sessionId, limit) {
    if (!sessionId) throw new OrcaHubError("invalid-argument", "agent-read requires the orca_session_id");
    const flags = ["--id", sessionId];
    if (limit !== void 0) flags.push("--limit", String(limit));
    return this.call("agent-read", flags);
  }
  async agentSendText(input) {
    if (!input.sessionId) throw new OrcaHubError("invalid-argument", "agent-send requires the orca_session_id");
    if (input.text === void 0 || input.text === "") throw new OrcaHubError("invalid-argument", "agent-send requires --text");
    const flags = ["--id", input.sessionId, "--text", input.text];
    if (input.now === true) flags.push("--now");
    return this.call("agent-send", flags);
  }
  async agentWaitTurn(input) {
    if (!input.requestId) throw new OrcaHubError("invalid-argument", "agent-wait requires --request-id (from agent-send)");
    const flags = ["--request-id", input.requestId];
    if (input.timeoutSeconds !== void 0) flags.push("--timeout", String(input.timeoutSeconds));
    const spawnTimeoutMs = (input.timeoutSeconds ?? 60) * 1e3 + 3e4;
    return this.call("agent-wait", flags, { timeoutMs: spawnTimeoutMs });
  }
  async fileDiff(input) {
    if (!input.path) throw new OrcaHubError("invalid-argument", "file-diff requires --path");
    const flags = ["--path", input.path];
    if (input.staged === true) flags.push("--staged");
    if (input.worktree) flags.push("--worktree", input.worktree);
    return this.call("file-diff", flags);
  }
  async approvePrompt(input) {
    if (!input.dispatchId) throw new OrcaHubError("invalid-argument", "approve requires --dispatch");
    if (!input.approvalId) throw new OrcaHubError("invalid-argument", "approve requires --prompt (the approval id from the escalation)");
    if (!input.reason) throw new OrcaHubError("invalid-argument", "approve requires --reason");
    return this.call("approve", ["--dispatch", input.dispatchId, "--prompt", input.approvalId, "--reason", input.reason, ...this.remoteTargetFlags(input)]);
  }
  async projectList() {
    return this.call("project-list");
  }
  async projectSetups(input = {}) {
    const flags = [];
    if (input.project) flags.push("--project", input.project);
    if (input.host) flags.push("--host", input.host);
    return this.call("project-setups", flags);
  }
  async projectSetupExistingFolder(input) {
    if (!input.project) throw new OrcaHubError("invalid-argument", "project-setup-existing-folder requires --project");
    if (!input.host) throw new OrcaHubError("invalid-argument", "project-setup-existing-folder requires --host");
    if (!input.path) throw new OrcaHubError("invalid-argument", "project-setup-existing-folder requires --path");
    const flags = ["--project", input.project, "--host", input.host, "--path", input.path];
    if (input.kind) flags.push("--kind", input.kind);
    if (input.displayName) flags.push("--display-name", input.displayName);
    return this.call("project-setup-existing-folder", flags);
  }
  async repoAdd(input) {
    if (!input.path) throw new OrcaHubError("invalid-argument", "repo-add requires --path");
    const flags = ["--path", input.path];
    if (input.kind) flags.push("--kind", input.kind);
    return this.call("repo-add", flags);
  }
  async repoList() {
    return this.call("repo-list");
  }
  async repoShow(repoSelector) {
    if (!repoSelector) throw new OrcaHubError("invalid-argument", "repo-show requires --repo");
    return this.call("repo-show", ["--repo", repoSelector]);
  }
  async referenceAdd(input) {
    const urls = Array.isArray(input.urls) ? input.urls : [input.urls];
    if (urls.length === 0 || urls.some((url) => typeof url !== "string" || url.trim() === "")) {
      throw new OrcaHubError("invalid-argument", "reference-add requires at least one non-empty URL or Jira key");
    }
    if (!input.worktree || input.worktree.trim() === "") {
      throw new OrcaHubError("invalid-argument", "reference-add requires --worktree");
    }
    const flags = [...urls, "--worktree", input.worktree];
    if (input.referenceSite) flags.push("--reference-site", input.referenceSite);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("reference-add", flags);
  }
  async referenceRemove(input) {
    const urls = input.urls === void 0 ? [] : Array.isArray(input.urls) ? input.urls : [input.urls];
    const keys = input.keys === void 0 ? [] : Array.isArray(input.keys) ? input.keys : [input.keys];
    if (urls.some((url) => typeof url !== "string" || url.trim() === "")) {
      throw new OrcaHubError("invalid-argument", "reference-remove urls must contain non-empty strings");
    }
    if (keys.some((key) => typeof key !== "string" || key.trim() === "")) {
      throw new OrcaHubError("invalid-argument", "reference-remove keys must contain non-empty strings");
    }
    if (urls.length === 0 && keys.length === 0) {
      throw new OrcaHubError("invalid-argument", "reference-remove requires at least one URL or Jira key");
    }
    if (!input.worktree || input.worktree.trim() === "") {
      throw new OrcaHubError("invalid-argument", "reference-remove requires --worktree");
    }
    const flags = [...urls, ...keys.flatMap((key) => ["--key", key]), "--worktree", input.worktree];
    flags.push(...this.remoteTargetFlags(input));
    return this.call("reference-remove", flags);
  }
  async artifactsShare(input) {
    if (typeof input.file !== "string" || input.file.trim() === "") throw new OrcaHubError("invalid-argument", "artifacts-share requires a non-empty file string");
    if (input.apiUrl !== void 0 && (typeof input.apiUrl !== "string" || input.apiUrl.trim() === "")) throw new OrcaHubError("invalid-argument", "artifacts-share apiUrl must be a non-empty string");
    return this.call("artifacts-share", [input.file, ...input.apiUrl ? ["--api-url", input.apiUrl] : []]);
  }
  async artifactsUpdate(input) {
    if (typeof input.file !== "string" || input.file.trim() === "") throw new OrcaHubError("invalid-argument", "artifacts-update requires a non-empty file string");
    if (input.apiUrl !== void 0 && (typeof input.apiUrl !== "string" || input.apiUrl.trim() === "")) throw new OrcaHubError("invalid-argument", "artifacts-update apiUrl must be a non-empty string");
    return this.call("artifacts-update", [input.file, ...input.apiUrl ? ["--api-url", input.apiUrl] : []]);
  }
  async artifactsDelete(input) {
    if (typeof input.id !== "string" || input.id.trim() === "") throw new OrcaHubError("invalid-argument", "artifacts-delete requires a non-empty id string");
    if (input.apiUrl !== void 0 && (typeof input.apiUrl !== "string" || input.apiUrl.trim() === "")) throw new OrcaHubError("invalid-argument", "artifacts-delete apiUrl must be a non-empty string");
    return this.call("artifacts-delete", [input.id, ...input.apiUrl ? ["--api-url", input.apiUrl] : []]);
  }
  async artifactsUnshare(input) {
    if (typeof input.file !== "string" || input.file.trim() === "") throw new OrcaHubError("invalid-argument", "artifacts-unshare requires a non-empty file string");
    if (input.apiUrl !== void 0 && (typeof input.apiUrl !== "string" || input.apiUrl.trim() === "")) throw new OrcaHubError("invalid-argument", "artifacts-unshare apiUrl must be a non-empty string");
    return this.call("artifacts-unshare", [input.file, ...input.apiUrl ? ["--api-url", input.apiUrl] : []]);
  }
  async clipboardWrite(input) {
    if (typeof input.text !== "string" || input.text.trim() === "") throw new OrcaHubError("invalid-argument", "clipboard-write requires a non-empty text string");
    for (const [key, value] of Object.entries({ worktree: input.worktree, page: input.page })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `clipboard-write ${key} must be a non-empty string`);
      }
    }
    const flags = ["--text", input.text];
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    if (input.page !== void 0) flags.push("--page", input.page);
    return this.call("clipboard-write", flags);
  }
  async open(input) {
    if (input.newWindow !== void 0 && typeof input.newWindow !== "boolean") {
      throw new OrcaHubError("invalid-argument", "open newWindow must be a boolean");
    }
    for (const [key, value] of Object.entries({ target: input.target, project: input.project, worktree: input.worktree, bot: input.bot, host: input.host })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `open ${key} must be a non-empty string`);
      }
    }
    if (input.newWindow !== true && [input.target, input.project, input.worktree, input.bot].some((value) => value !== void 0)) {
      throw new OrcaHubError("invalid-argument", "open target, project, worktree, and bot require newWindow:true");
    }
    const flags = [];
    if (input.newWindow === true) {
      flags.push("--new-window");
      if (input.target !== void 0) flags.push(input.target);
    }
    if (input.project !== void 0) flags.push("--project", input.project);
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    if (input.bot !== void 0) flags.push("--bot", input.bot);
    if (input.host !== void 0) flags.push("--host", input.host);
    return this.call("open", flags);
  }
  async openUrl(input) {
    if (typeof input.url !== "string" || !/^https?:\/\//i.test(input.url)) {
      throw new OrcaHubError("invalid-argument", "open-url url must start with http:// or https://");
    }
    if (input.worktree !== void 0 && (typeof input.worktree !== "string" || input.worktree.trim() === "")) {
      throw new OrcaHubError("invalid-argument", "open-url worktree must be a non-empty string");
    }
    const flags = ["--url", input.url];
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    return this.call("open-url", flags);
  }
  async pdf(input) {
    for (const [key, value] of Object.entries({ worktree: input.worktree, page: input.page })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `pdf ${key} must be a non-empty string`);
      }
    }
    const flags = [];
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    if (input.page !== void 0) flags.push("--page", input.page);
    return this.call("pdf", flags);
  }
  async reload(input) {
    for (const [key, value] of Object.entries({ worktree: input.worktree, expectUrl: input.expectUrl, page: input.page })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "reload " + key + " must be a non-empty string");
      }
    }
    if (input.expectUrl !== void 0) {
      let validUrl = false;
      try {
        const url = new URL(input.expectUrl);
        validUrl = /^https?:\/\/[^/?#]+(?:[/?#]|$)/i.test(input.expectUrl) && (url.protocol === "http:" || url.protocol === "https:") && url.hostname !== "";
      } catch {
      }
      if (!validUrl) throw new OrcaHubError("invalid-argument", "reload expectUrl must be an absolute http(s) URL");
    }
    const flags = [];
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    if (input.expectUrl !== void 0) flags.push("--expect-url", input.expectUrl);
    if (input.page !== void 0) flags.push("--page", input.page);
    return this.call("reload", flags);
  }
  async windowFocus(input) {
    if (typeof input.window !== "string" || input.window.trim() === "") {
      throw new OrcaHubError("invalid-argument", "window-focus requires a non-empty window string");
    }
    return this.call("window-focus", [input.window]);
  }
  async pluginTypes(input) {
    if (typeof input.dir !== "string" || input.dir.trim() === "") throw new OrcaHubError("invalid-argument", "plugin-types requires <dir>");
    return this.call("plugin-types", [input.dir]);
  }
  async pluginDevInspect(input) {
    if (typeof input.plugin !== "string" || input.plugin.trim() === "") throw new OrcaHubError("invalid-argument", "plugin-dev-inspect requires <plugin-key>");
    return this.call("plugin-dev-inspect", ["inspect", input.plugin]);
  }
  async pluginOpen(input) {
    if (typeof input.plugin !== "string" || input.plugin.trim() === "" || input.panel !== void 0 && (typeof input.panel !== "string" || input.panel.trim() === "") || input.editor !== void 0 && (typeof input.editor !== "string" || input.editor.trim() === "")) throw new OrcaHubError("invalid-argument", "plugin-open requires a non-empty plugin and optional non-empty selector");
    if (input.panel !== void 0 && input.editor !== void 0) throw new OrcaHubError("invalid-argument", "plugin-open accepts only one of panel or editor");
    return this.call("plugin-open", [input.plugin, ...input.panel !== void 0 ? ["--panel", input.panel] : [], ...input.editor !== void 0 ? ["--editor", input.editor] : []]);
  }
  async pluginCreate(input) {
    return this.call("plugin-create", pluginCreateArgs(input));
  }
  async pluginShot(input) {
    if (typeof input.plugin !== "string" || input.plugin.trim() === "") throw new OrcaHubError("invalid-argument", "plugin-shot requires <plugin-key|dir>");
    for (const [key, value] of Object.entries({ panel: input.panel, editor: input.editor, scenario: input.scenario, out: input.out })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) throw new OrcaHubError("invalid-argument", `plugin-shot ${key} must be a non-empty string`);
    }
    const selectorCount = [input.panel !== void 0, input.editor !== void 0, input.statusBar === true, input.window === true].filter(Boolean).length;
    if (selectorCount > 1) throw new OrcaHubError("invalid-argument", "plugin-shot accepts only one of panel, editor, statusBar, or window");
    if (input.theme !== void 0 && input.theme !== "light" && input.theme !== "dark") throw new OrcaHubError("invalid-argument", "plugin-shot theme must be light or dark");
    for (const [key, value] of Object.entries({ width: input.width, height: input.height })) {
      if (value !== void 0 && (!Number.isInteger(value) || value <= 0)) throw new OrcaHubError("invalid-argument", `plugin-shot ${key} must be a positive integer`);
    }
    if (input.act !== void 0) {
      if (typeof input.act !== "string" || input.act.trim() === "") throw new OrcaHubError("invalid-argument", "plugin-shot act must be a non-empty JSON string");
      try {
        JSON.parse(input.act);
      } catch {
        throw new OrcaHubError("invalid-argument", "plugin-shot act must be valid JSON");
      }
    }
    if (input.act !== void 0 && input.scenario !== void 0) throw new OrcaHubError("invalid-argument", "plugin-shot act and scenario are mutually exclusive");
    if (input.inPlace === true && input.act === void 0) throw new OrcaHubError("invalid-argument", "plugin-shot inPlace requires act");
    const flags = [input.plugin];
    if (input.panel !== void 0) flags.push("--panel", input.panel);
    if (input.editor !== void 0) flags.push("--editor", input.editor);
    if (input.statusBar === true) flags.push("--status-bar");
    if (input.window === true) flags.push("--window");
    if (input.theme !== void 0) flags.push("--theme", input.theme);
    if (input.width !== void 0) flags.push("--width", String(input.width));
    if (input.height !== void 0) flags.push("--height", String(input.height));
    if (input.act !== void 0) flags.push("--act", input.act);
    if (input.inPlace === true) flags.push("--in-place");
    if (input.scenario !== void 0) flags.push("--scenario", input.scenario);
    if (input.out !== void 0) flags.push("--out", input.out);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("plugin-shot", flags);
  }
  // ---- W2127 B2 typed surface (flags verified against the archived 1.4.312 help) ----
  async terminalShow(input = {}) {
    if (!input.terminal || input.terminal.trim() === "") throw new OrcaHubError("invalid-argument", "terminal-show requires --terminal (the CLI would otherwise show the current worktree's active terminal)");
    return this.call("terminal-show", ["--terminal", input.terminal]);
  }
  async terminalRename(input) {
    if (!input.terminal || input.terminal.trim() === "") throw new OrcaHubError("invalid-argument", "terminal-rename requires --terminal");
    const flags = ["--terminal", input.terminal];
    if (input.title !== void 0) flags.push("--title", input.title);
    return this.call("terminal-rename", flags);
  }
  async chatRename(input) {
    if (!input.name || input.name.trim() === "") throw new OrcaHubError("invalid-argument", "chat-rename requires --name");
    if (input.sessionId !== void 0 && input.sessionId.trim() === "") throw new OrcaHubError("invalid-argument", "chat-rename --session must be a non-empty session id");
    if (input.environment !== void 0 && input.sessionId === void 0) throw new OrcaHubError("invalid-argument", "chat-rename requires --session with --environment");
    const flags = ["--name", input.name];
    if (input.sessionId !== void 0) flags.push("--session", input.sessionId);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("chat-rename", flags);
  }
  async hostName(input = {}) {
    if (input.name !== void 0 && typeof input.name !== "string") throw new OrcaHubError("invalid-argument", "host-name name must be a string");
    const flags = [];
    if (input.name !== void 0) flags.push("--name", input.name);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("host-name", flags);
  }
  async botChatsOpen(input) {
    if (typeof input.chat !== "string" || input.chat.trim() === "") throw new OrcaHubError("invalid-argument", "bot-chats-open requires a non-empty chat id string");
    if (input.bot !== void 0 && (typeof input.bot !== "string" || input.bot.trim() === "")) throw new OrcaHubError("invalid-argument", "bot-chats-open bot must be a non-empty string");
    if (input.focus !== void 0 && typeof input.focus !== "boolean") throw new OrcaHubError("invalid-argument", "bot-chats-open focus must be a boolean");
    const flags = ["open", input.chat];
    if (input.bot !== void 0) flags.push("--bot", input.bot);
    if (input.focus === true) flags.push("--focus");
    return this.call("bot-chats-open", flags);
  }
  async botCreate(input) {
    return this.call("bot-create", [...botCreateArgs(input), ...this.remoteTargetFlags(input)]);
  }
  async botImportPlan(input) {
    if (typeof input.file !== "string" || input.file.trim() === "") throw new OrcaHubError("invalid-argument", "bot-import-plan requires a non-empty file string");
    return this.call("bot-import-plan", ["plan", "--file", input.file, ...this.remoteTargetFlags(input)]);
  }
  async botImportDone(input) {
    if (typeof input.file !== "string" || input.file.trim() === "") throw new OrcaHubError("invalid-argument", "bot-import-done requires a non-empty file string");
    return this.call("bot-import-done", ["done", "--file", input.file, ...this.remoteTargetFlags(input)]);
  }
  async botGoogleSetupNeedUser(input) {
    if (typeof input.step !== "string" || input.step.trim() === "") throw new OrcaHubError("invalid-argument", "bot-google-setup-need-user requires a non-empty step string");
    if (typeof input.note !== "string" || input.note.trim() === "") throw new OrcaHubError("invalid-argument", "bot-google-setup-need-user requires a non-empty note string");
    return this.call("bot-google-setup-need-user", ["need-user", input.step, "--note", input.note]);
  }
  async botGoogleSetupStart(input) {
    if (input.mode !== void 0 && input.mode !== "do-it-for-me" && input.mode !== "guide-here" && input.mode !== "guide-browser") throw new OrcaHubError("invalid-argument", "bot-google-setup-start mode must be do-it-for-me, guide-here, or guide-browser");
    if (input.page !== void 0 && (typeof input.page !== "string" || input.page.trim() === "")) throw new OrcaHubError("invalid-argument", "bot-google-setup-start page must be a non-empty string");
    if (input.newApp !== void 0 && typeof input.newApp !== "boolean") throw new OrcaHubError("invalid-argument", "bot-google-setup-start newApp must be a boolean");
    return this.call("bot-google-setup-start", ["start", ...input.mode ? ["--mode", input.mode] : [], ...input.page ? ["--page", input.page] : [], ...input.newApp === true ? ["--new-app"] : [], ...this.remoteTargetFlags(input)]);
  }
  async botGoogleSetupStep(input) {
    const steps = ["account", "project", "apis", "branding", "links", "publish", "client", "connect"], statuses = ["active", "done", "skipped", "failed", "pending"];
    if (typeof input.step !== "string" || !steps.includes(input.step)) throw new OrcaHubError("invalid-argument", "bot-google-setup-step step must be account, project, apis, branding, links, publish, client, or connect");
    if (typeof input.status !== "string" || !statuses.includes(input.status)) throw new OrcaHubError("invalid-argument", "bot-google-setup-step status must be active, done, skipped, failed, or pending");
    if (input.note !== void 0 && (typeof input.note !== "string" || input.note.trim() === "")) throw new OrcaHubError("invalid-argument", "bot-google-setup-step note must be a non-empty string");
    const flags = ["step", input.step, "--status", input.status, ...input.note !== void 0 ? ["--note", input.note] : [], ...this.remoteTargetFlags(input)];
    return this.call("bot-google-setup-step", flags);
  }
  async botGoogleSetupDone(input) {
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) if (value !== void 0 && typeof value !== "string") throw new OrcaHubError("invalid-argument", `bot-google-setup-done ${key} must be a string`);
    return this.call("bot-google-setup-done", ["done", ...this.remoteTargetFlags(input)]);
  }
  async tabProfileCreate(input) {
    if (typeof input.label !== "string" || input.label.trim() === "") {
      throw new OrcaHubError("invalid-argument", "tab-profile-create requires a non-empty label string");
    }
    if (input.scope !== void 0 && input.scope !== "isolated" && input.scope !== "imported") {
      throw new OrcaHubError("invalid-argument", "tab-profile-create scope must be isolated or imported");
    }
    const flags = ["create", "--label", input.label];
    if (input.scope !== void 0) flags.push("--scope", input.scope);
    return this.call("tab-profile-create", flags);
  }
  async botComposioSetup(input) {
    for (const [key, value] of Object.entries({ app: input.app, name: input.name })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) throw new OrcaHubError("invalid-argument", `bot-composio-setup ${key} must be a non-empty string`);
    }
    return this.call("bot-composio-setup", ["setup", ...input.app ? ["--app", input.app] : [], ...input.name ? ["--name", input.name] : [], ...this.remoteTargetFlags(input)]);
  }
  async botComposioEvents(input) {
    for (const [key, value] of Object.entries({ hook: input.hook, trigger: input.trigger })) {
      if (typeof value !== "string" || value.trim() === "") throw new OrcaHubError("invalid-argument", `bot-composio-events requires a non-empty ${key} string`);
    }
    if (input.config !== void 0) {
      if (typeof input.config !== "string") throw new OrcaHubError("invalid-argument", "bot-composio-events config must be valid JSON");
      try {
        JSON.parse(input.config);
      } catch {
        throw new OrcaHubError("invalid-argument", "bot-composio-events config must be valid JSON");
      }
    }
    return this.call("bot-composio-events", ["events", "--hook", input.hook, "--trigger", input.trigger, ...input.config ? ["--config", input.config] : [], ...this.remoteTargetFlags(input)]);
  }
  async botToolsConnect(input) {
    if (typeof input.name !== "string" || input.name.trim() === "") throw new OrcaHubError("invalid-argument", "bot-tools-connect requires a non-empty name string");
    for (const [key, value] of Object.entries({ finish: input.finish, bot: input.bot })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) throw new OrcaHubError("invalid-argument", `bot-tools-connect ${key} must be a non-empty string`);
    }
    return this.call("bot-tools-connect", ["connect", input.name, ...input.finish !== void 0 ? ["--finish", input.finish] : [], ...input.bot !== void 0 ? ["--bot", input.bot] : [], ...this.remoteTargetFlags(input)]);
  }
  async botPost(input) {
    const hasText = input.text !== void 0;
    const hasTextFile = input.textFile !== void 0;
    if (hasText === hasTextFile) throw new OrcaHubError("invalid-argument", "bot-post requires exactly one of text or textFile");
    if (hasText && (typeof input.text !== "string" || input.text.trim() === "")) throw new OrcaHubError("invalid-argument", "bot-post text must be a non-empty string");
    if (hasTextFile && (typeof input.textFile !== "string" || input.textFile.trim() === "")) throw new OrcaHubError("invalid-argument", "bot-post textFile must be a non-empty string");
    if (input.bot !== void 0 && (typeof input.bot !== "string" || input.bot.trim() === "")) throw new OrcaHubError("invalid-argument", "bot-post bot must be a non-empty string");
    const flags = ["--to", "owner", ...hasText ? ["--text", input.text] : ["--text-file", input.textFile], ...input.bot !== void 0 ? ["--bot", input.bot] : [], ...this.remoteTargetFlags(input)];
    return this.call("bot-post", flags);
  }
  async botReply(input) {
    return this.call("bot-reply", [...botReplyArgs(input), ...this.remoteTargetFlags(input)]);
  }
  async botGoogleSetupAnswer(input) {
    for (const [key, value] of Object.entries({ path: input.path, values: input.values })) {
      if (typeof value !== "string" || value.trim() === "") throw new OrcaHubError("invalid-argument", "bot-google-setup-answer " + key + " must be a non-empty string");
    }
    if (input.card !== void 0 && (typeof input.card !== "string" || input.card.trim() === "")) throw new OrcaHubError("invalid-argument", "bot-google-setup-answer card must be a non-empty string");
    return this.call("bot-google-setup-answer", ["answer", input.path, "--values", input.values, ...input.card ? ["--card", input.card] : [], ...this.remoteTargetFlags(input)]);
  }
  async automationsWatchPr(input) {
    return this.call("automations-watch-pr", [...automationsWatchPrArgs(input), ...this.remoteTargetFlags(input)]);
  }
  async docsAppend(input) {
    if (typeof input.doc !== "string" || input.doc.trim() === "") throw new OrcaHubError("invalid-argument", "docs-append requires a non-empty doc string");
    const hasBody = input.body !== void 0, hasBodyFile = input.bodyFile !== void 0;
    if (hasBody === hasBodyFile) throw new OrcaHubError("invalid-argument", "docs-append requires exactly one of body or bodyFile");
    for (const [key, value] of Object.entries({ body: input.body, bodyFile: input.bodyFile, account: input.account })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) throw new OrcaHubError("invalid-argument", `docs-append ${key} must be a non-empty string`);
    }
    return this.call("docs-append", [input.doc, ...hasBody ? ["--body", input.body] : ["--body-file", input.bodyFile], ...input.account ? ["--account", input.account] : [], ...this.remoteTargetFlags(input)]);
  }
  async sheetsCreate(input) {
    if (typeof input.title !== "string" || input.title.trim() === "") throw new OrcaHubError("invalid-argument", "sheets-create requires a non-empty title string");
    if (input.account !== void 0 && (typeof input.account !== "string" || input.account.trim() === "")) throw new OrcaHubError("invalid-argument", "sheets-create account must be a non-empty string");
    return this.call("sheets-create", [input.title, ...input.account ? ["--account", input.account] : [], ...this.remoteTargetFlags(input)]);
  }
  async sheetsAppend(input) {
    if (typeof input.sheet !== "string" || input.sheet.trim() === "") throw new OrcaHubError("invalid-argument", "sheets-append requires a non-empty sheet string");
    const hasValues = input.values !== void 0, hasValuesFile = input.valuesFile !== void 0;
    if (hasValues === hasValuesFile) throw new OrcaHubError("invalid-argument", "sheets-append requires exactly one of values or valuesFile");
    for (const [key, value] of Object.entries({ tab: input.tab, valuesFile: input.valuesFile, account: input.account })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) throw new OrcaHubError("invalid-argument", `sheets-append ${key} must be a non-empty string`);
    }
    if (hasValues) {
      if (typeof input.values !== "string") throw new OrcaHubError("invalid-argument", "sheets-append values must be a JSON string");
      try {
        JSON.parse(input.values);
      } catch {
        throw new OrcaHubError("invalid-argument", "sheets-append values must be valid JSON");
      }
    }
    return this.call("sheets-append", [input.sheet, ...input.tab ? ["--tab", input.tab] : [], ...hasValues ? ["--values", input.values] : ["--values-file", input.valuesFile], ...input.formulas === true ? ["--formulas"] : [], ...input.account ? ["--account", input.account] : [], ...this.remoteTargetFlags(input)]);
  }
  async driveUpload(input) {
    if (typeof input.path !== "string" || input.path.trim() === "") throw new OrcaHubError("invalid-argument", "drive-upload requires a non-empty path string");
    for (const [key, value] of Object.entries({ folder: input.folder, account: input.account })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) throw new OrcaHubError("invalid-argument", `drive-upload ${key} must be a non-empty string`);
    }
    if (input.convert !== void 0 && typeof input.convert !== "boolean") throw new OrcaHubError("invalid-argument", "drive-upload convert must be a boolean");
    return this.call("drive-upload", [input.path, ...input.folder ? ["--folder", input.folder] : [], ...input.convert === true ? ["--convert"] : [], ...input.account ? ["--account", input.account] : [], ...this.remoteTargetFlags(input)]);
  }
  async skillsShare(input) {
    const rawSkills = input.skill;
    const skills = Array.isArray(rawSkills) ? rawSkills : rawSkills === void 0 ? [] : [rawSkills];
    if (skills.length === 0 || skills.some((skill) => typeof skill !== "string" || skill.trim() === "")) throw new OrcaHubError("invalid-argument", "skills-share requires one or more non-empty skill selectors");
    if (typeof input.bundleName !== "string" || input.bundleName.trim() === "") throw new OrcaHubError("invalid-argument", "skills-share requires a non-empty bundleName string");
    if (input.releaseNotes !== void 0 && (typeof input.releaseNotes !== "string" || input.releaseNotes.trim() === "")) throw new OrcaHubError("invalid-argument", "skills-share releaseNotes must be a non-empty string");
    const flags = [];
    for (const skill of skills) flags.push("--skill", skill);
    flags.push("--bundle-name", input.bundleName);
    if (input.releaseNotes !== void 0) flags.push("--release-notes", input.releaseNotes);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("skills-share", flags);
  }
  async botGoogleSetupFail(input) {
    if (typeof input.error !== "string" || input.error.trim() === "") throw new OrcaHubError("invalid-argument", "bot-google-setup-fail requires a non-empty error string");
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) if (value !== void 0 && typeof value !== "string") throw new OrcaHubError("invalid-argument", `bot-google-setup-fail ${key} must be a string`);
    return this.call("bot-google-setup-fail", ["fail", "--error", input.error, ...this.remoteTargetFlags(input)]);
  }
  async tabProfileSet(input) {
    const hasPage = input.page !== void 0;
    const hasWorktree = input.worktree !== void 0;
    if (hasPage === hasWorktree) throw new OrcaHubError("invalid-argument", "tab-profile-set requires exactly one of --page or --worktree");
    if (hasPage && (typeof input.page !== "string" || input.page.trim() === "")) throw new OrcaHubError("invalid-argument", "tab-profile-set --page must be a non-empty string");
    if (hasWorktree && (typeof input.worktree !== "string" || input.worktree.trim() === "")) throw new OrcaHubError("invalid-argument", "tab-profile-set --worktree must be a non-empty string");
    if (typeof input.profile !== "string" || input.profile.trim() === "") throw new OrcaHubError("invalid-argument", "tab-profile-set requires a non-empty profile string");
    const flags = ["set", ...hasPage ? ["--page", input.page] : [], ...hasWorktree ? ["--worktree", input.worktree] : [], "--profile", input.profile];
    return this.call("tab-profile-set", flags);
  }
  async tabProfileSetDefault(input) {
    if (typeof input.profile !== "string" || input.profile.trim() === "") throw new OrcaHubError("invalid-argument", "tab-profile-set-default requires a non-empty profile string");
    return this.call("tab-profile-set-default", ["set-default", "--profile", input.profile]);
  }
  async tabProfileUseDefault(input) {
    if (typeof input.page !== "string" || input.page.trim() === "") throw new OrcaHubError("invalid-argument", "tab-profile-use-default --page must be a non-empty string");
    if (input.worktree !== void 0 && (typeof input.worktree !== "string" || input.worktree.trim() === "")) throw new OrcaHubError("invalid-argument", "tab-profile-use-default --worktree must be a non-empty string");
    return this.call("tab-profile-use-default", ["use-default", "--page", input.page, ...input.worktree !== void 0 ? ["--worktree", input.worktree] : []]);
  }
  async terminalSetPaneTitle(input) {
    if (!input.terminal || input.terminal.trim() === "") throw new OrcaHubError("invalid-argument", "terminal-set-pane-title requires --terminal");
    if (input.title === void 0 || input.title === "") throw new OrcaHubError("invalid-argument", "terminal-set-pane-title requires --title");
    return this.call("terminal-set-pane-title", ["--terminal", input.terminal, "--title", input.title]);
  }
  async terminalSplit(input = {}) {
    if (!input.terminal || input.terminal.trim() === "") throw new OrcaHubError("invalid-argument", "terminal-split requires --terminal");
    if (input.direction !== void 0 && input.direction !== "horizontal" && input.direction !== "vertical") throw new OrcaHubError("invalid-argument", "terminal-split --direction must be horizontal or vertical");
    const flags = ["--terminal", input.terminal];
    if (input.direction) flags.push("--direction", input.direction);
    if (input.command) flags.push("--command", input.command);
    if (input.keepOpen === true) flags.push("--keep-open");
    return this.call("terminal-split", flags);
  }
  async terminalSwitch(input = {}) {
    if (!input.terminal || input.terminal.trim() === "") throw new OrcaHubError("invalid-argument", "terminal-switch requires --terminal");
    return this.call("terminal-switch", ["--terminal", input.terminal]);
  }
  async worktreeActivate(worktree) {
    if (!worktree) throw new OrcaHubError("invalid-argument", "worktree-activate requires --worktree");
    return this.call("worktree-activate", ["--worktree", worktree]);
  }
  async worktreeCurrent() {
    return this.call("worktree-current");
  }
  async worktreeSet(input) {
    if (!input.worktree) throw new OrcaHubError("invalid-argument", "worktree-set requires --worktree");
    const flags = ["--worktree", input.worktree];
    if (input.displayName) flags.push("--display-name", input.displayName);
    if (input.issue) flags.push("--issue", input.issue);
    if (input.pr) flags.push("--pr", input.pr);
    if (input.linearIssue) flags.push("--linear-issue", input.linearIssue);
    if (input.comment) flags.push("--comment", input.comment);
    if (input.workspaceStatus) flags.push("--workspace-status", input.workspaceStatus);
    if (input.unread === true) flags.push("--unread");
    if (input.read === true) flags.push("--read");
    return this.call("worktree-set", flags);
  }
  async agentHooksOn() {
    return this.call("agent-hooks-on", ["on"]);
  }
  async agentHooksOff() {
    return this.call("agent-hooks-off", ["off"]);
  }
  async agentHooksPrepareCodex() {
    return this.call("agent-hooks-prepare-codex", ["prepare-codex"]);
  }
  async agentHooksStatus() {
    return this.call("agent-hooks-status", ["status"]);
  }
  async fileOpen(input) {
    if (!input.path) throw new OrcaHubError("invalid-argument", "file-open requires a path");
    if (input.column !== void 0 && input.line === void 0) throw new OrcaHubError("invalid-argument", "file-open --column requires --line (pass line together with column, or omit column)");
    const flags = [input.path];
    if (input.line !== void 0) {
      flags.push("--line", String(input.line));
      if (input.column !== void 0) flags.push("--column", String(input.column));
    }
    if (input.worktree) flags.push("--worktree", input.worktree);
    if (input.focus === true) flags.push("--focus");
    return this.call("file-open", flags);
  }
  async fileOpenChanged(input = {}) {
    if (input.mode !== void 0 && input.mode !== "edit" && input.mode !== "diff" && input.mode !== "both") throw new OrcaHubError("invalid-argument", "file-open-changed --mode must be edit, diff or both");
    const flags = [];
    if (input.mode) flags.push("--mode", input.mode);
    if (input.worktree) flags.push("--worktree", input.worktree);
    if (input.focus === true) flags.push("--focus");
    return this.call("file-open-changed", flags);
  }
  async projectSetupClone(input) {
    if (!input.project) throw new OrcaHubError("invalid-argument", "project-setup-clone requires --project");
    if (!input.host) throw new OrcaHubError("invalid-argument", "project-setup-clone requires --host");
    if (!input.url) throw new OrcaHubError("invalid-argument", "project-setup-clone requires --url");
    if (!input.destination) throw new OrcaHubError("invalid-argument", "project-setup-clone requires --destination");
    const flags = ["--project", input.project, "--host", input.host, "--url", input.url, "--destination", input.destination];
    if (input.folderName) flags.push("--folder-name", input.folderName);
    if (input.displayName) flags.push("--display-name", input.displayName);
    return this.call("project-setup-clone", flags);
  }
  async projectSetupCreate(input) {
    if (!input.project) throw new OrcaHubError("invalid-argument", "project-setup-create requires --project");
    if (!input.host) throw new OrcaHubError("invalid-argument", "project-setup-create requires --host");
    const flags = ["--project", input.project, "--host", input.host];
    if (input.setupId) flags.push("--setup-id", input.setupId);
    if (input.path) flags.push("--path", input.path);
    if (input.kind) flags.push("--kind", input.kind);
    if (input.displayName) flags.push("--display-name", input.displayName);
    if (input.worktreeBasePath) flags.push("--worktree-base-path", input.worktreeBasePath);
    if (input.gitUsername) flags.push("--git-username", input.gitUsername);
    if (input.state) flags.push("--state", input.state);
    if (input.method) flags.push("--method", input.method);
    return this.call("project-setup-create", flags);
  }
  async projectSetupDelete(input) {
    if (!input.setupId) throw new OrcaHubError("invalid-argument", "project-setup-delete requires --setup");
    const flags = ["--setup", input.setupId];
    if (input.host) flags.push("--host", input.host);
    if (input.force === true) flags.push("--force");
    return this.call("project-setup-delete", flags);
  }
  async projectSetupUpdate(input) {
    if (!input.setupId) throw new OrcaHubError("invalid-argument", "project-setup-update requires --setup");
    const flags = ["--setup", input.setupId];
    if (input.host) flags.push("--host", input.host);
    if (input.displayName) flags.push("--display-name", input.displayName);
    if (input.path) flags.push("--path", input.path);
    if (input.worktreeBasePath) flags.push("--worktree-base-path", input.worktreeBasePath);
    if (input.gitUsername) flags.push("--git-username", input.gitUsername);
    if (input.kind) flags.push("--kind", input.kind);
    if (input.state) flags.push("--state", input.state);
    if (input.method) flags.push("--method", input.method);
    return this.call("project-setup-update", flags);
  }
  async repoHide(input) {
    if (!input.repo) throw new OrcaHubError("invalid-argument", "repo-hide requires --repo");
    const flags = ["--repo", input.repo];
    if (input.host) flags.push("--host", input.host);
    return this.call("repo-hide", flags);
  }
  async repoUnhide(input) {
    if (!input.repo) throw new OrcaHubError("invalid-argument", "repo-unhide requires --repo");
    const flags = ["--repo", input.repo];
    if (input.host) flags.push("--host", input.host);
    return this.call("repo-unhide", flags);
  }
  async repoSearchRefs(input) {
    if (!input.repo) throw new OrcaHubError("invalid-argument", "repo-search-refs requires --repo");
    if (!input.query) throw new OrcaHubError("invalid-argument", "repo-search-refs requires --query");
    const flags = ["--repo", input.repo, "--query", input.query];
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    return this.call("repo-search-refs", flags);
  }
  async repoSetBaseRef(input) {
    if (!input.repo) throw new OrcaHubError("invalid-argument", "repo-set-base-ref requires --repo");
    if (!input.ref) throw new OrcaHubError("invalid-argument", "repo-set-base-ref requires --ref");
    return this.call("repo-set-base-ref", ["--repo", input.repo, "--ref", input.ref]);
  }
  async repoSet(input) {
    if (!input.repo) throw new OrcaHubError("invalid-argument", "repo-set requires --repo");
    if (input.externalWorktreeVisibility !== void 0 && input.externalWorktreeVisibility !== "show" && input.externalWorktreeVisibility !== "hide" && input.externalWorktreeVisibility !== "inherit") throw new OrcaHubError("invalid-argument", "repo-set --external-worktree-visibility must be show, hide or inherit");
    const flags = ["--repo", input.repo];
    if (input.externalWorktreeVisibility) flags.push("--external-worktree-visibility", input.externalWorktreeVisibility);
    if (input.browserProfile) flags.push("--browser-profile", input.browserProfile);
    return this.call("repo-set", flags);
  }
  /**
   * W2107: agent-context output is NOT the ok/result envelope — it is a bare
   * { schemaVersion, commandCount, commands[] } JSON document (~462KB, 440 commands
   * in 1.4.312). Parsing it through the envelope gate would always fail with
   * "unparseable", so this verb uses a dedicated no-envelope path.
   */
  async agentContext() {
    const args = this.buildArgs("agent-context", []);
    if (this.options.dryRun === true) return { verb: "agent-context", args, result: { dryRun: true } };
    const binary = resolveOrcaBinary(this.options);
    const env = { ...process.env, ...this.options.env };
    const runner = this.options.spawn ?? defaultSpawn;
    const cwd = this.options.cwd ?? (this.options.env?.ORCA_CWD?.trim() || process.cwd());
    const output = await runner({ args: [binary, ...args], cwd, env, timeoutMs: this.timeoutMs() });
    if (output.exitCode !== 0) throw orcaFailure("agent-context", void 0, { exitCode: output.exitCode, stderr: output.stderr });
    let parsed;
    try {
      parsed = JSON.parse(output.stdout);
    } catch (error) {
      throw new OrcaHubError("unparseable", `agent-context did not return JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new OrcaHubError("unparseable", "agent-context JSON must be an object with schemaVersion/commandCount/commands");
    }
    return { verb: "agent-context", args, result: parsed };
  }
  async botGoogleSetupSet(input) {
    for (const [key, value] of Object.entries({ account: input.account, accounts: input.accounts, project: input.project, services: input.services, page: input.page })) if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) throw new OrcaHubError("invalid-argument", `bot-google-setup-set ${key} must be a non-empty string`);
    if (input.kind !== void 0 && input.kind !== "work" && input.kind !== "personal") throw new OrcaHubError("invalid-argument", "bot-google-setup-set kind must be work or personal");
    return this.call("bot-google-setup-set", ["set", ...input.account ? ["--account", input.account] : [], ...input.accounts ? ["--accounts", input.accounts] : [], ...input.kind ? ["--kind", input.kind] : [], ...input.project ? ["--project", input.project] : [], ...input.services ? ["--services", input.services] : [], ...input.page ? ["--page", input.page] : [], ...this.remoteTargetFlags(input)]);
  }
};

// src/orca-adapter-linear.ts
var OrcaAdapterLinear = class extends OrcaAdapter {
  async linearConnect(input) {
    if (typeof input.key !== "string" || input.key.trim() === "") {
      throw new OrcaHubError("invalid-argument", "linear-connect requires a non-empty key");
    }
    for (const [name2, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `linear-connect ${name2} must be a non-empty string`);
      }
    }
    try {
      const call = await this.call("linear-connect", [...this.remoteTargetFlags(input)], { stdin: input.key });
      return { verb: call.verb, args: call.args, result: { connected: true } };
    } catch {
      throw new OrcaHubError("runtime-error", "linear-connect failed");
    }
  }
  targetFlags(input) {
    const flags = [];
    if (input.issueId) flags.push(input.issueId);
    if (input.current === true) flags.push("--current");
    return flags;
  }
  // ---- reads ----
  async linearIssue(input) {
    if (!input.issueId && input.current !== true) throw new OrcaHubError("invalid-argument", "linear-issue needs an issue id (or current:true for the worktree-linked issue)");
    const flags = this.targetFlags(input);
    if (input.comments === true) flags.push("--comments");
    if (input.children === true) flags.push("--children");
    if (input.depth !== void 0) flags.push("--depth", String(input.depth));
    if (input.attachments === true) flags.push("--attachments");
    if (input.relations === true) flags.push("--relations");
    if (input.activity === true) flags.push("--activity");
    if (input.full === true) flags.push("--full");
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.call("linear-issue", flags);
  }
  async linearList(input = {}) {
    const flags = [];
    if (input.filter) flags.push("--filter", input.filter);
    if (input.team) flags.push("--team", input.team);
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.call("linear-list", flags);
  }
  async linearListIssues(input) {
    const flags = [];
    const strFlags = [
      ["--team", input.team],
      ["--cycle", input.cycle],
      ["--label", input.label],
      ["--query", input.query],
      ["--state", input.state],
      ["--cursor", input.cursor],
      ["--order-by", input.orderBy],
      ["--project", input.project],
      ["--release", input.release],
      ["--assignee", input.assignee],
      ["--delegate", input.delegate],
      ["--parent-id", input.parentId],
      ["--priority", input.priority],
      ["--created-at", input.createdAt],
      ["--updated-at", input.updatedAt],
      ["--workspace", input.workspace]
    ];
    for (const [flag, value] of strFlags) if (typeof value === "string" && value !== "") flags.push(flag, value);
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    if (input.includeArchived === true) flags.push("--include-archived");
    return this.call("linear-list-issues", flags);
  }
  async linearProjectList(input = {}) {
    const flags = [];
    if (input.query) flags.push("--query", input.query);
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.call("linear-project-list", ["list", ...flags]);
  }
  async linearSearch(input) {
    if (!input.query) throw new OrcaHubError("invalid-argument", "linear-search requires a query");
    const flags = [input.query];
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.call("linear-search", flags);
  }
  async linearTeamList(input = {}) {
    const flags = [];
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.call("linear-team-list", ["list", ...flags]);
  }
  async linearTeamSub(sub, input) {
    if (!input.team) throw new OrcaHubError(`invalid-argument`, `linear-team-${sub} requires --team`);
    const flags = ["--team", input.team];
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.call(`linear-team-${sub}`, [sub, ...flags]);
  }
  async linearViewList(input = {}) {
    const flags = [];
    if (input.model) flags.push("--model", input.model);
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.call("linear-view-list", ["list", ...flags]);
  }
  async linearViewTarget(sub, input) {
    if (!input.target) throw new OrcaHubError(`invalid-argument`, `linear-view-${sub} requires an id or url`);
    const flags = [input.target];
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    if (input.model) flags.push("--model", input.model);
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.call(`linear-view-${sub}`, [sub, ...flags]);
  }
  // ---- writes (confirm-gated at the tools layer; ledgered by the hub) ----
  async linearWrite(verb, sub, flags, body, bodyFlag = "--body") {
    if (sub !== void 0) flags.unshift(sub);
    const stdin = body !== void 0 && body.length > 8e3 ? body : void 0;
    if (stdin !== void 0) {
      const idx = flags.indexOf(bodyFlag);
      if (idx >= 0) flags.splice(idx, 2, "--body-file", "-");
    }
    return this.call(verb, flags, stdin !== void 0 ? { stdin } : {});
  }
  async linearCreate(input) {
    if (!input.title) throw new OrcaHubError("invalid-argument", "linear-create requires --title");
    const flags = ["--title", input.title];
    if (input.body !== void 0) flags.push("--body", input.body);
    if (input.team) flags.push("--team", input.team);
    if (input.project) flags.push("--project", input.project);
    if (input.state) flags.push("--state", input.state);
    if (input.assignee) flags.push("--assignee", input.assignee);
    if (input.priority) flags.push("--priority", input.priority);
    if (input.estimate) flags.push("--estimate", input.estimate);
    if (input.dueDate) flags.push("--due-date", input.dueDate);
    for (const label of input.labels ?? []) flags.push("--label", label);
    if (input.parent) flags.push("--parent", input.parent);
    if (input.parentCurrent === true) flags.push("--parent-current");
    if (input.writeId) flags.push("--write-id", input.writeId);
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite("linear-create", void 0, flags, input.body);
  }
  async linearSaveIssue(input) {
    const flags = this.targetFlags(input);
    if (input.team) flags.push("--team", input.team);
    if (input.title) flags.push("--title", input.title);
    if (input.description !== void 0) flags.push("--description", input.description);
    if (input.state) flags.push("--state", input.state);
    if (input.assignee) flags.push("--assignee", input.assignee);
    if (input.priority) flags.push("--priority", input.priority);
    if (input.estimate) flags.push("--estimate", input.estimate);
    if (input.dueDate) flags.push("--due-date", input.dueDate);
    for (const label of input.labels ?? []) flags.push("--label", label);
    if (input.project) flags.push("--project", input.project);
    if (input.parentId) flags.push("--parent-id", input.parentId);
    if (input.writeId) flags.push("--write-id", input.writeId);
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite("linear-save-issue", void 0, flags, input.description, "--description");
  }
  async linearStatusSet(input) {
    if (!input.to) throw new OrcaHubError("invalid-argument", "linear-status-set requires --to");
    const flags = this.targetFlags(input);
    flags.push("--to", input.to);
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite("linear-status-set", "set", flags);
  }
  async linearPrioritySet(input) {
    if (!input.to) throw new OrcaHubError("invalid-argument", "linear-priority-set requires --to");
    const flags = this.targetFlags(input);
    flags.push("--to", input.to);
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite("linear-priority-set", "set", flags);
  }
  async linearPriorityClear(input) {
    const flags = this.targetFlags(input);
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite("linear-priority-clear", "clear", flags);
  }
  async linearAssigneeSet(input) {
    if (input.me !== true && !input.toId) throw new OrcaHubError("invalid-argument", "linear-assignee-set needs --me or --to-id");
    const flags = this.targetFlags(input);
    if (input.me === true) flags.push("--me");
    if (input.toId) flags.push("--to-id", input.toId);
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite("linear-assignee-set", "set", flags);
  }
  async linearAssigneeClear(input) {
    const flags = this.targetFlags(input);
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite("linear-assignee-clear", "clear", flags);
  }
  async linearLabelOp(op, input) {
    if (!input.labels || input.labels.length === 0) throw new OrcaHubError(`invalid-argument`, `linear-label-${op} requires --label (repeatable)`);
    const flags = this.targetFlags(input);
    for (const label of input.labels) flags.push("--label", label);
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite(`linear-label-${op}`, op, flags);
  }
  async linearDueDateSet(input) {
    if (!input.to) throw new OrcaHubError("invalid-argument", "linear-due-date-set requires --to");
    const flags = this.targetFlags(input);
    flags.push("--to", input.to);
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite("linear-due-date-set", "set", flags);
  }
  async linearDueDateClear(input) {
    const flags = this.targetFlags(input);
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite("linear-due-date-clear", "clear", flags);
  }
  async linearEstimateSet(input) {
    if (!input.to) throw new OrcaHubError("invalid-argument", "linear-estimate-set requires --to");
    const flags = this.targetFlags(input);
    flags.push("--to", input.to);
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite("linear-estimate-set", "set", flags);
  }
  async linearEstimateClear(input) {
    const flags = this.targetFlags(input);
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite("linear-estimate-clear", "clear", flags);
  }
  async linearAttach(input) {
    if (!input.url) throw new OrcaHubError("invalid-argument", "linear-attach requires --url");
    const flags = this.targetFlags(input);
    flags.push("--url", input.url);
    if (input.title) flags.push("--title", input.title);
    if (input.writeId) flags.push("--write-id", input.writeId);
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite("linear-attach", void 0, flags);
  }
  async linearCommentAdd(input) {
    if (!input.body) throw new OrcaHubError("invalid-argument", "linear-comment-add requires --body");
    const flags = this.targetFlags(input);
    flags.push("--body", input.body);
    if (input.replyTo) flags.push("--reply-to", input.replyTo);
    if (input.writeId) flags.push("--write-id", input.writeId);
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite("linear-comment-add", "add", flags, input.body);
  }
  async linearCommentEdit(input) {
    if (!input.commentId) throw new OrcaHubError("invalid-argument", "linear-comment-edit requires a comment id");
    if (!input.body) throw new OrcaHubError("invalid-argument", "linear-comment-edit requires --body");
    const flags = [input.commentId, "--body", input.body];
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite("linear-comment-edit", "edit", flags, input.body);
  }
  async linearCommentDelete(input) {
    if (!input.commentId) throw new OrcaHubError("invalid-argument", "linear-comment-delete requires a comment id");
    const flags = [input.commentId];
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite("linear-comment-delete", void 0, flags);
  }
  async linearRelationOp(op, input) {
    if (!input.related) throw new OrcaHubError(`invalid-argument`, `linear-relation-${op} requires --related`);
    if (!input.type) throw new OrcaHubError(`invalid-argument`, `linear-relation-${op} requires --type`);
    const flags = this.targetFlags(input);
    flags.push("--related", input.related, "--type", input.type);
    if (input.workspace) flags.push("--workspace", input.workspace);
    return this.linearWrite(`linear-relation-${op}`, op, flags);
  }
};

// src/orca-adapter-jira.ts
var OrcaAdapterJira = class extends OrcaAdapterLinear {
  siteFlags(site) {
    return site ? ["--site", site] : [];
  }
  // ---- reads ----
  async jiraIssue(key, site) {
    if (!key) throw new OrcaHubError("invalid-argument", "jira-issue requires an issue key");
    return this.call("jira-issue", [key, ...this.siteFlags(site)]);
  }
  async jiraCommentList(key, site) {
    if (!key) throw new OrcaHubError("invalid-argument", "jira-comment-list requires an issue key");
    return this.call("jira-comment-list", ["list", key, ...this.siteFlags(site)]);
  }
  async jiraAssigneeList(key, query, site) {
    if (!key) throw new OrcaHubError("invalid-argument", "jira-assignee-list requires an issue key");
    const flags = ["list", key];
    if (query) flags.push("--query", query);
    return this.call("jira-assignee-list", [...flags, ...this.siteFlags(site)]);
  }
  async jiraList(input = {}) {
    const flags = [];
    if (input.filter) flags.push("--filter", input.filter);
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    return this.call("jira-list", [...flags, ...this.siteFlags(input.site)]);
  }
  async jiraPriorityList(site) {
    return this.call("jira-priority-list", ["list", ...this.siteFlags(site)]);
  }
  async jiraProjectFields(project, type, site) {
    if (!project) throw new OrcaHubError("invalid-argument", "jira-project-fields requires --project");
    if (!type) throw new OrcaHubError("invalid-argument", "jira-project-fields requires --type");
    return this.call("jira-project-fields", ["fields", "--project", project, "--type", type, ...this.siteFlags(site)]);
  }
  async jiraProjectList(site) {
    return this.call("jira-project-list", ["list", ...this.siteFlags(site)]);
  }
  async jiraProjectTypes(project, site) {
    if (!project) throw new OrcaHubError("invalid-argument", "jira-project-types requires --project");
    return this.call("jira-project-types", ["types", "--project", project, ...this.siteFlags(site)]);
  }
  async jiraSearch(jql, limit, site) {
    if (!jql) throw new OrcaHubError("invalid-argument", "jira-search requires a JQL query");
    const flags = [jql];
    if (limit !== void 0) flags.push("--limit", String(limit));
    return this.call("jira-search", [...flags, ...this.siteFlags(site)]);
  }
  async jiraStatusList(key, site) {
    if (!key) throw new OrcaHubError("invalid-argument", "jira-status-list requires an issue key");
    return this.call("jira-status-list", ["list", key, ...this.siteFlags(site)]);
  }
  async jiraConnection() {
    return this.call("jira-connection");
  }
  // ---- writes (confirm-gated at the tools layer; ledgered by the hub) ----
  async jiraWrite(verb, sub, flags, body) {
    if (sub !== void 0) flags.unshift(sub);
    const stdin = body !== void 0 && body.length > 8e3 ? body : void 0;
    if (stdin !== void 0) {
      const idx = flags.indexOf("--body");
      if (idx >= 0) flags.splice(idx, 2, "--body-file", "-");
    }
    return this.call(verb, flags, stdin !== void 0 ? { stdin } : {});
  }
  async jiraAssigneeClear(key, site) {
    if (!key) throw new OrcaHubError("invalid-argument", "jira-assignee-clear requires an issue key");
    return this.jiraWrite("jira-assignee-clear", "clear", [key, ...this.siteFlags(site)]);
  }
  async jiraAssigneeSet(key, toId, site) {
    if (!key) throw new OrcaHubError("invalid-argument", "jira-assignee-set requires an issue key");
    if (!toId) throw new OrcaHubError("invalid-argument", "jira-assignee-set requires --to-id");
    return this.jiraWrite("jira-assignee-set", "set", [key, "--to-id", toId, ...this.siteFlags(site)]);
  }
  async jiraCommentAdd(key, body, site) {
    if (!key) throw new OrcaHubError("invalid-argument", "jira-comment-add requires an issue key");
    if (!body) throw new OrcaHubError("invalid-argument", "jira-comment-add requires --body");
    return this.jiraWrite("jira-comment-add", "add", [key, "--body", body, ...this.siteFlags(site)], body);
  }
  async jiraCreate(input) {
    if (!input.project) throw new OrcaHubError("invalid-argument", "jira-create requires --project");
    if (!input.type) throw new OrcaHubError("invalid-argument", "jira-create requires --type");
    if (!input.title) throw new OrcaHubError("invalid-argument", "jira-create requires --title");
    const flags = ["--project", input.project, "--type", input.type, "--title", input.title];
    if (input.body !== void 0) flags.push("--body", input.body);
    if (input.fieldsJson) flags.push("--fields-json", input.fieldsJson);
    for (const uf of input.userFields ?? []) flags.push("--user-field", uf);
    return this.jiraWrite("jira-create", void 0, [...flags, ...this.siteFlags(input.site)], input.body);
  }
  async jiraLabelAdd(key, labels, site) {
    if (!key) throw new OrcaHubError("invalid-argument", "jira-label-add requires an issue key");
    if (!labels || labels.length === 0) throw new OrcaHubError("invalid-argument", "jira-label-add requires --label (repeatable)");
    const flags = ["add", key];
    for (const label of labels) flags.push("--label", label);
    return this.jiraWrite("jira-label-add", void 0, [...flags, ...this.siteFlags(site)]);
  }
  async jiraLabelRm(key, labels, site) {
    if (!key) throw new OrcaHubError("invalid-argument", "jira-label-rm requires an issue key");
    if (!labels || labels.length === 0) throw new OrcaHubError("invalid-argument", "jira-label-rm requires --label (repeatable)");
    const flags = ["rm", key];
    for (const label of labels) flags.push("--label", label);
    return this.jiraWrite("jira-label-rm", void 0, [...flags, ...this.siteFlags(site)]);
  }
  async jiraLabelSet(key, labels, site) {
    if (!key) throw new OrcaHubError("invalid-argument", "jira-label-set requires an issue key");
    if (!labels || labels.length === 0) throw new OrcaHubError("invalid-argument", "jira-label-set requires --label");
    const flags = ["set", key];
    for (const label of labels) flags.push("--label", label);
    return this.jiraWrite("jira-label-set", void 0, [...flags, ...this.siteFlags(site)]);
  }
  async jiraPriorityClear(key, site) {
    if (!key) throw new OrcaHubError("invalid-argument", "jira-priority-clear requires an issue key");
    return this.jiraWrite("jira-priority-clear", "clear", [key, ...this.siteFlags(site)]);
  }
  async jiraPrioritySet(key, toId, site) {
    if (!key) throw new OrcaHubError("invalid-argument", "jira-priority-set requires an issue key");
    if (!toId) throw new OrcaHubError("invalid-argument", "jira-priority-set requires --to-id");
    return this.jiraWrite("jira-priority-set", "set", [key, "--to-id", toId, ...this.siteFlags(site)]);
  }
  async jiraStatusSet(input) {
    if (!input.key) throw new OrcaHubError("invalid-argument", "jira-status-set requires an issue key");
    if (!input.to && !input.toId) throw new OrcaHubError("invalid-argument", "jira-status-set needs --to <name> or --to-id <transitionId>");
    const flags = ["set", input.key];
    if (input.to) flags.push("--to", input.to);
    if (input.toId) flags.push("--to-id", input.toId);
    return this.jiraWrite("jira-status-set", void 0, [...flags, ...this.siteFlags(input.site)]);
  }
};

// src/orca-adapter-google.ts
var OrcaAdapterGoogle = class extends OrcaAdapterJira {
  acct(site, account) {
    return account ? ["--account", account] : [];
  }
  async gmailArchive(input) {
    if (!input.targets || input.targets.length === 0) throw new OrcaHubError("invalid-argument", "gmail-archive requires at least one thread/msg id or Gmail link");
    return this.call("gmail-archive", [...input.targets, ...this.acct(void 0, input.account)]);
  }
  async gmailLabel(input) {
    if (!input.targets || input.targets.length === 0) throw new OrcaHubError("invalid-argument", "gmail-label requires at least one thread/msg id or Gmail link");
    const flags = [...input.targets];
    for (const l of input.addLabels ?? []) flags.push("--add", l);
    for (const l of input.removeLabels ?? []) flags.push("--remove", l);
    return this.call("gmail-label", [...flags, ...this.acct(void 0, input.account)]);
  }
  async gmailMarkRead(input) {
    if (!input.targets || input.targets.length === 0) throw new OrcaHubError("invalid-argument", "gmail-mark-read requires at least one thread/msg id or Gmail link");
    return this.call("gmail-mark-read", [...input.targets, ...this.acct(void 0, input.account)]);
  }
  // W2137 建议1：按 help 修正两形态——下载是「--download <附件引用> [--out <路径>]」
  //（无位置参数），读是「<gmail:thread|msg 引用> [--offset]」。
  async gmailRead(input) {
    const flags = [];
    if (input.download === true) {
      if (!input.target) throw new OrcaHubError("invalid-argument", "gmail-read --download requires an attachment reference (gmail:att:\u2026)");
      flags.push("--download", input.target);
      if (input.out) flags.push("--out", input.out);
    } else {
      if (!input.target) throw new OrcaHubError("invalid-argument", "gmail-read requires a thread/msg id or Gmail link");
      flags.push(input.target);
      if (input.offset !== void 0) flags.push("--offset", String(input.offset));
    }
    return this.call("gmail-read", [...flags, ...this.acct(void 0, input.account)]);
  }
  async gmailSearch(input) {
    if (!input.query) throw new OrcaHubError("invalid-argument", "gmail-search requires a query");
    const flags = [input.query];
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    if (input.pageToken) flags.push("--page", input.pageToken);
    return this.call("gmail-search", [...flags, ...this.acct(void 0, input.account)]);
  }
  async gmailDraft(input) {
    if (!input.subject) throw new OrcaHubError("invalid-argument", "gmail-draft requires --subject");
    const flags = [];
    if (input.to) flags.push("--to", input.to);
    flags.push("--subject", input.subject);
    const stdin = input.body !== void 0 && input.body.length > 8e3 ? input.body : void 0;
    if (input.body !== void 0) flags.push(...stdin !== void 0 ? ["--body-file", "-"] : ["--body", input.body]);
    if (input.replyTo) flags.push("--reply-to", input.replyTo);
    if (input.replyAll === true) flags.push("--reply-all");
    if (input.forward) flags.push("--forward", input.forward);
    if (input.draft) flags.push("--draft", input.draft);
    if (input.cc) flags.push("--cc", input.cc);
    if (input.bcc) flags.push("--bcc", input.bcc);
    for (const a of input.attachments ?? []) flags.push("--attach", a);
    if (input.account) flags.push("--account", input.account);
    return this.call("gmail-draft", flags, stdin !== void 0 ? { stdin } : {});
  }
  async gmailSend(input) {
    if (!input.draft) throw new OrcaHubError("invalid-argument", "gmail-send requires the gmail:draft id to send");
    return this.call("gmail-send", [input.draft, ...this.acct(void 0, input.account)]);
  }
  // W2137 建议3：help 是 --on|--off|--accounts——on:false 时发 --off，可以关闭。
  async googleBot(input) {
    if (!input.bot) throw new OrcaHubError("invalid-argument", "google-bot requires the bot name");
    const flags = [input.bot];
    if (input.on === true) flags.push("--on");
    if (input.on === false) flags.push("--off");
    if (input.accounts) flags.push("--accounts", input.accounts);
    return this.call("google-bot", flags);
  }
  async googleDefault(input) {
    const flags = [];
    if (input.email) flags.push(input.email);
    return this.call("google-default", flags);
  }
  async googleStatus(input = {}) {
    const flags = [];
    if (input.check === true) flags.push("--check");
    return this.call("google-status", flags);
  }
  async googleConnect(input) {
    for (const [key, value] of Object.entries({ services: input.services, account: input.account })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `google-connect ${key} must be a non-empty string`);
      }
    }
    const flags = [
      ...input.services !== void 0 ? ["--services", input.services] : [],
      ...input.account !== void 0 ? ["--account", input.account] : []
    ];
    return this.call("google-connect", flags);
  }
  async googleDisconnect(input) {
    for (const [key, value] of Object.entries({ account: input.account, revoke: input.revoke })) {
      if (key === "revoke") {
        if (value !== void 0 && typeof value !== "boolean") {
          throw new OrcaHubError("invalid-argument", "google-disconnect revoke must be a boolean");
        }
      } else if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `google-disconnect ${key} must be a non-empty string`);
      }
    }
    const flags = [
      ...input.account !== void 0 ? ["--account", input.account] : [],
      ...input.revoke === true ? ["--revoke"] : []
    ];
    return this.call("google-disconnect", flags);
  }
  async googleClientExport(input) {
    if (typeof input.out !== "string" || input.out.trim() === "") throw new OrcaHubError("invalid-argument", "google client export requires a non-empty out path");
    try {
      const call = await this.call("google-client-export", ["export", "--out", input.out]);
      return { ...call, result: { exported: true } };
    } catch (error) {
      const code = error instanceof OrcaHubError && error.code === "invalid-argument" ? "invalid-argument" : "runtime-error";
      const message = code === "invalid-argument" ? "google client export arguments are invalid" : "google client export failed; credential details were withheld";
      throw new OrcaHubError(code, message);
    }
  }
  async googleClientImport(input) {
    if (typeof input.file !== "string" || input.file.trim() === "") throw new OrcaHubError("invalid-argument", "google client import requires a non-empty file path");
    try {
      const call = await this.call("google-client-import", ["import", input.file]);
      return { ...call, result: { imported: true } };
    } catch (error) {
      const code = error instanceof OrcaHubError && error.code === "invalid-argument" ? "invalid-argument" : "runtime-error";
      const message = code === "invalid-argument" ? "google client import arguments are invalid" : "google client import failed; credential details were withheld";
      throw new OrcaHubError(code, message);
    }
  }
  calAcct(input) {
    const flags = [];
    if (input.calendarId) flags.push("--calendar", input.calendarId);
    return [...flags, ...input.account ? ["--account", input.account] : []];
  }
  async calendarList(input) {
    const flags = [];
    if (input.from) flags.push("--from", input.from);
    if (input.to) flags.push("--to", input.to);
    if (input.pageToken) flags.push("--page", input.pageToken);
    if (input.calendars === true) flags.push("--calendars");
    return this.call("calendar-list", [...flags, ...this.calAcct(input)]);
  }
  async calendarGet(input) {
    if (!input.target) throw new OrcaHubError("invalid-argument", "calendar-get requires an event id or URL");
    return this.call("calendar-get", [input.target, ...this.calAcct(input)]);
  }
  async calendarCreate(input) {
    if (!input.title) throw new OrcaHubError("invalid-argument", "calendar-create requires --title");
    if (!input.start) throw new OrcaHubError("invalid-argument", "calendar-create requires --start");
    const flags = ["--title", input.title, "--start", input.start];
    if (input.end) flags.push("--end", input.end);
    if (input.duration) flags.push("--duration", input.duration);
    if (input.allDay === true) flags.push("--all-day");
    if (input.tz) flags.push("--tz", input.tz);
    if (input.with) flags.push("--with", input.with);
    if (input.where) flags.push("--where", input.where);
    const stdin = input.body !== void 0 && input.body.length > 8e3 ? input.body : void 0;
    if (input.body !== void 0) flags.push(...stdin !== void 0 ? ["--body-file", "-"] : ["--body", input.body]);
    if (input.repeat) flags.push("--repeat", input.repeat);
    if (input.meet === true) flags.push("--meet");
    if (input.noNotify === true) flags.push("--no-notify");
    return this.call("calendar-create", [...flags, ...this.calAcct(input)], stdin !== void 0 ? { stdin } : {});
  }
  async calendarUpdate(input) {
    if (!input.target) throw new OrcaHubError("invalid-argument", "calendar-update requires an event id or URL");
    const flags = [input.target];
    if (input.title) flags.push("--title", input.title);
    if (input.start) flags.push("--start", input.start);
    if (input.end) flags.push("--end", input.end);
    if (input.duration) flags.push("--duration", input.duration);
    if (input.allDay === true) flags.push("--all-day");
    if (input.tz) flags.push("--tz", input.tz);
    if (input.where) flags.push("--where", input.where);
    const stdin = input.body !== void 0 && input.body.length > 8e3 ? input.body : void 0;
    if (input.body !== void 0) flags.push(...stdin !== void 0 ? ["--body-file", "-"] : ["--body", input.body]);
    if (input.with) flags.push("--with", input.with);
    if (input.without) flags.push("--without", input.without);
    if (input.meet === true) flags.push("--meet");
    if (input.series === true) flags.push("--series");
    if (input.noNotify === true) flags.push("--no-notify");
    return this.call("calendar-update", [...flags, ...this.calAcct(input)], stdin !== void 0 ? { stdin } : {});
  }
  async calendarDelete(input) {
    if (!input.target) throw new OrcaHubError("invalid-argument", "calendar-delete requires an event id or URL");
    const flags = [input.target];
    if (input.series === true) flags.push("--series");
    if (input.noNotify === true) flags.push("--no-notify");
    return this.call("calendar-delete", [...flags, ...this.acct(void 0, input.account)]);
  }
  async calendarRespond(input) {
    if (!input.target) throw new OrcaHubError("invalid-argument", "calendar-respond requires an event id or URL");
    if (!input.response) throw new OrcaHubError("invalid-argument", "calendar-respond requires a response: accept, decline or maybe");
    return this.call("calendar-respond", [input.target, input.response, ...input.series === true ? ["--series"] : [], ...this.acct(void 0, input.account)]);
  }
  async calendarSuggestTime(input) {
    if (!input.with) throw new OrcaHubError("invalid-argument", "calendar-suggest-time requires --with");
    if (!input.duration) throw new OrcaHubError("invalid-argument", "calendar-suggest-time requires --duration");
    const flags = ["--with", input.with, "--duration", input.duration];
    if (input.hours) flags.push("--hours", input.hours);
    if (input.from) flags.push("--from", input.from);
    if (input.to) flags.push("--to", input.to);
    return this.call("calendar-suggest-time", [...flags, ...this.acct(void 0, input.account)]);
  }
  async contactsFind(input) {
    if (!input.name) throw new OrcaHubError("invalid-argument", "contacts-find requires a name");
    return this.call("contacts-find", [input.name, ...this.acct(void 0, input.account)]);
  }
  async driveSearch(input = {}) {
    const flags = [];
    if (input.query) flags.push(input.query);
    if (input.in) flags.push("--in", input.in);
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    if (input.pageToken) flags.push("--page", input.pageToken);
    return this.call("drive-search", [...flags, ...this.acct(void 0, input.account)]);
  }
  async driveList(input) {
    if (!input.folder) throw new OrcaHubError("invalid-argument", "drive-list requires a folder");
    const flags = [input.folder];
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    if (input.pageToken) flags.push("--page", input.pageToken);
    return this.call("drive-list", [...flags, ...this.acct(void 0, input.account)]);
  }
  // W2137 建议2：按 help 修正两形态——下载是「--download <file> [--out <路径>]」，
  // 读是「<file> [--offset]」；两个形态都不带多余位置参数。
  async driveRead(input) {
    const flags = [];
    if (input.download === true) {
      if (!input.file) throw new OrcaHubError("invalid-argument", "drive-read --download requires a file");
      flags.push("--download", input.file);
      if (input.out) flags.push("--out", input.out);
    } else {
      if (!input.file) throw new OrcaHubError("invalid-argument", "drive-read requires a file");
      flags.push(input.file);
      if (input.offset !== void 0) flags.push("--offset", String(input.offset));
    }
    return this.call("drive-read", [...flags, ...this.acct(void 0, input.account)]);
  }
  async driveMkdir(input) {
    if (!input.name) throw new OrcaHubError("invalid-argument", "drive-mkdir requires a folder name");
    const flags = [input.name];
    if (input.in) flags.push("--in", input.in);
    return this.call("drive-mkdir", [...flags, ...this.acct(void 0, input.account)]);
  }
  async driveMove(input) {
    if (!input.file) throw new OrcaHubError("invalid-argument", "drive-move requires a file");
    if (!input.folder) throw new OrcaHubError("invalid-argument", "drive-move requires a target folder");
    return this.call("drive-move", [input.file, input.folder, ...this.acct(void 0, input.account)]);
  }
  async driveShare(input) {
    if (!input.file) throw new OrcaHubError("invalid-argument", "drive-share requires a file");
    if (!input.with) throw new OrcaHubError("invalid-argument", "drive-share requires --with emails");
    if (input.role !== void 0 && input.role !== "reader" && input.role !== "commenter" && input.role !== "writer") throw new OrcaHubError("invalid-argument", "drive-share --role must be reader, commenter or writer");
    const flags = [input.file, "--with", input.with];
    if (input.role) flags.push("--role", input.role);
    if (input.noNotify === true) flags.push("--no-notify");
    return this.call("drive-share", [...flags, ...this.acct(void 0, input.account)]);
  }
  async docsRead(input) {
    if (!input.doc) throw new OrcaHubError("invalid-argument", "docs-read requires a doc id or URL");
    const flags = [input.doc];
    if (input.offset !== void 0) flags.push("--offset", String(input.offset));
    return this.call("docs-read", [...flags, ...this.acct(void 0, input.account)]);
  }
  async docsCreate(input) {
    if (typeof input.title !== "string" || input.title.trim() === "") throw new OrcaHubError("invalid-argument", "docs-create requires a non-empty title string");
    const hasBody = input.body !== void 0;
    const hasBodyFile = input.bodyFile !== void 0;
    if (hasBody === hasBodyFile) throw new OrcaHubError("invalid-argument", "docs-create requires exactly one of body or bodyFile");
    if (hasBody && (typeof input.body !== "string" || input.body.trim() === "")) throw new OrcaHubError("invalid-argument", "docs-create body must be a non-empty string");
    if (hasBodyFile && (typeof input.bodyFile !== "string" || input.bodyFile.trim() === "")) throw new OrcaHubError("invalid-argument", "docs-create bodyFile must be a non-empty string");
    for (const [key, value] of Object.entries({ folder: input.folder, account: input.account })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) throw new OrcaHubError("invalid-argument", `docs-create ${key} must be a non-empty string`);
    }
    return this.call("docs-create", [input.title, ...hasBody ? ["--body", input.body] : ["--body-file", input.bodyFile], ...input.folder ? ["--folder", input.folder] : [], ...input.account ? ["--account", input.account] : [], ...this.remoteTargetFlags(input)]);
  }
  async docsReplace(input) {
    if (!input.doc) throw new OrcaHubError("invalid-argument", "docs-replace requires a doc id or URL");
    const flags = [input.doc];
    if (input.pairs !== void 0) {
      flags.push("--pairs-file", input.pairs);
      if (input.suggest === true) flags.push("--suggest");
      return this.call("docs-replace", [...flags, ...this.acct(void 0, input.account)]);
    }
    if (!input.oldText || !input.newText) throw new OrcaHubError("invalid-argument", "docs-replace requires old and new text (or pairs)");
    flags.push(input.oldText, input.newText);
    if (input.suggest === true) flags.push("--suggest");
    if (input.all === true) flags.push("--all");
    if (input.matchCase === true) flags.push("--match-case");
    return this.call("docs-replace", [...flags, ...this.acct(void 0, input.account)]);
  }
  async docsComment(input) {
    if (!input.doc) throw new OrcaHubError("invalid-argument", "docs-comment requires a doc id or URL");
    if (!input.body) throw new OrcaHubError("invalid-argument", "docs-comment requires --body");
    const flags = [input.doc, "--body", input.body];
    if (input.on) flags.push("--on", input.on);
    return this.call("docs-comment", [...flags, ...this.acct(void 0, input.account)]);
  }
  async sheetsRead(input) {
    if (!input.sheet) throw new OrcaHubError("invalid-argument", "sheets-read requires a sheet id or URL");
    const flags = [input.sheet];
    if (input.tab) flags.push("--tab", input.tab);
    if (input.range) flags.push("--range", input.range);
    return this.call("sheets-read", [...flags, ...this.acct(void 0, input.account)]);
  }
  sheetValuesFlags(input) {
    const flags = [];
    const stdin = input.values !== void 0 && input.values.length > 8e3 ? input.values : void 0;
    if (input.values !== void 0) flags.push(...stdin !== void 0 ? ["--values-file", "-"] : ["--values", input.values]);
    if (input.formulas === true) flags.push("--formulas");
    return { flags, stdin };
  }
  async sheetsWrite(input) {
    if (!input.sheet) throw new OrcaHubError("invalid-argument", "sheets-write requires a sheet id or URL");
    if (!input.range) throw new OrcaHubError("invalid-argument", "sheets-write requires --range");
    const { flags, stdin } = this.sheetValuesFlags(input);
    if (input.tab) flags.push("--tab", input.tab);
    flags.push("--range", input.range);
    return this.call("sheets-write", [input.sheet, ...flags, ...this.acct(void 0, input.account)], stdin !== void 0 ? { stdin } : {});
  }
  async sheetsUpsert(input) {
    if (!input.sheet) throw new OrcaHubError("invalid-argument", "sheets-upsert requires a sheet id or URL");
    if (!input.key) throw new OrcaHubError("invalid-argument", "sheets-upsert requires --key column");
    const { flags, stdin } = this.sheetValuesFlags(input);
    if (input.tab) flags.push("--tab", input.tab);
    flags.push("--key", input.key);
    return this.call("sheets-upsert", [input.sheet, ...flags, ...this.acct(void 0, input.account)], stdin !== void 0 ? { stdin } : {});
  }
};

// src/orca-adapter-slack.ts
var OrcaAdapterSlack = class extends OrcaAdapterGoogle {
  textFlags(text) {
    const stdin = text.length > 8e3 ? text : void 0;
    return { flags: stdin !== void 0 ? ["--text-file", "-"] : [text], stdin };
  }
  // W2141 建议1：短评论用 --text <text> flag（textFlags 的位置参数形态只适用于
  // post/edit 的正文位置参数；attach 的评论是 --text flag）。
  async slackAttach(input) {
    if (!input.place) throw new OrcaHubError("invalid-argument", "slack-attach requires a place or @person");
    if (!input.attachFile) throw new OrcaHubError("invalid-argument", "slack-attach requires --file");
    const flags = [input.place, "--file", input.attachFile];
    let stdin;
    if (input.text !== void 0) {
      if (input.text.length > 8e3) {
        stdin = input.text;
        flags.push("--text-file", "-");
      } else flags.push("--text", input.text);
    }
    return this.call("slack-attach", flags, stdin !== void 0 ? { stdin } : {});
  }
  async slackCanvas(input) {
    if (!input.place) throw new OrcaHubError("invalid-argument", "slack-canvas requires a place");
    if (!input.canvasTitle) throw new OrcaHubError("invalid-argument", "slack-canvas requires --title");
    if (!input.markdown) throw new OrcaHubError("invalid-argument", "slack-canvas requires markdown content");
    const { flags, stdin } = this.textFlags(input.markdown);
    return this.call("slack-canvas", [input.place, "--title", input.canvasTitle, ...flags], stdin !== void 0 ? { stdin } : {});
  }
  async slackCheck(input) {
    if (!input.place) throw new OrcaHubError("invalid-argument", "slack-check requires a place");
    const flags = [input.place];
    if (input.join === true) flags.push("--join");
    return this.call("slack-check", flags);
  }
  async slackDelete(input) {
    if (!input.message) throw new OrcaHubError("invalid-argument", "slack-delete requires a message ref");
    return this.call("slack-delete", [input.message]);
  }
  async slackEdit(input) {
    if (!input.message) throw new OrcaHubError("invalid-argument", "slack-edit requires a message ref");
    if (!input.text) throw new OrcaHubError("invalid-argument", "slack-edit requires text");
    const { flags, stdin } = this.textFlags(input.text);
    return this.call("slack-edit", [input.message, ...flags], stdin !== void 0 ? { stdin } : {});
  }
  async slackFind(input) {
    const flags = [];
    if (input.search) flags.push("--search", input.search);
    else if (input.name) flags.push(input.name);
    else throw new OrcaHubError("invalid-argument", "slack-find requires a name/link/@person or --search");
    if (input.workspace) flags.push("--workspace", input.workspace);
    if (input.search && input.limit !== void 0) flags.push("--limit", String(input.limit));
    return this.call("slack-find", flags);
  }
  async slackList(input) {
    if (!input.place) throw new OrcaHubError("invalid-argument", "slack-list requires a place");
    if (!input.canvasTitle) throw new OrcaHubError("invalid-argument", "slack-list requires --title");
    if (!input.items || input.items.length === 0) throw new OrcaHubError("invalid-argument", "slack-list requires --item (repeatable)");
    const flags = [input.place, "--title", input.canvasTitle];
    for (const item of input.items) flags.push("--item", item);
    return this.call("slack-list", flags);
  }
  async slackPin(input) {
    if (!input.message) throw new OrcaHubError("invalid-argument", "slack-pin requires a message ref");
    const flags = [input.message];
    if (input.remove === true) flags.push("--remove");
    return this.call("slack-pin", flags);
  }
  async slackPost(input) {
    if (!input.place) throw new OrcaHubError("invalid-argument", "slack-post requires a place or @person");
    if (!input.text) throw new OrcaHubError("invalid-argument", "slack-post requires text");
    const { flags, stdin } = this.textFlags(input.text);
    if (input.at) flags.push("--at", input.at);
    return this.call("slack-post", [input.place, ...flags], stdin !== void 0 ? { stdin } : {});
  }
  async slackReact(input) {
    if (!input.message) throw new OrcaHubError("invalid-argument", "slack-react requires a message ref");
    if (!input.emoji) throw new OrcaHubError("invalid-argument", "slack-react requires an emoji");
    const flags = [input.message, input.emoji];
    if (input.remove === true) flags.push("--remove");
    return this.call("slack-react", flags);
  }
  // W2141 建议2：下载形态与 gmail/drive 同款修正——--download <文件id>，--out 可省略。
  async slackRead(input) {
    if (!input.place) throw new OrcaHubError("invalid-argument", "slack-read requires a place");
    const flags = [input.place];
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    if (input.before) flags.push("--before", input.before);
    if (input.downloadId !== void 0 && input.download !== true) {
      throw new OrcaHubError("invalid-argument", "slack-read downloadId only applies to the download form \u2014 pass download:true (or omit downloadId for a plain read)");
    }
    if (input.download === true) {
      if (!input.downloadId) throw new OrcaHubError("invalid-argument", "slack-read --download requires a file id (gmail/drive style)");
      flags.push("--download", input.downloadId);
      if (input.out) flags.push("--out", input.out);
    }
    return this.call("slack-read", flags);
  }
  async slackScheduled(input) {
    if (!input.place) throw new OrcaHubError("invalid-argument", "slack-scheduled requires a place");
    const flags = [input.place];
    if (input.cancel) flags.push("--cancel", input.cancel);
    return this.call("slack-scheduled", flags);
  }
};

// src/orca-adapter-emulator.ts
var OrcaAdapterEmulator = class extends OrcaAdapterSlack {
  devFlags(input) {
    const flags = [];
    if (input.device) flags.push("--device", input.device);
    if (input.worktreeSel) flags.push("--worktree", input.worktreeSel);
    return flags;
  }
  async emulatorAttach(input) {
    const flags = this.devFlags(input);
    if (input.focus === true) flags.push("--focus");
    return this.call("emulator-attach", flags);
  }
  async emulatorAx(input = {}) {
    return this.call("emulator-ax", this.devFlags(input));
  }
  async emulatorButton(input) {
    if (!input.name) throw new OrcaHubError("invalid-argument", "emulator-button requires a button name");
    return this.call("emulator-button", [input.name, ...this.devFlags(input)]);
  }
  async emulatorDevices(input = {}) {
    return this.call("emulator-devices", this.devFlags(input));
  }
  async emulatorExec(input) {
    if (!input.command) throw new OrcaHubError("invalid-argument", "emulator-exec requires --command");
    return this.call("emulator-exec", ["--command", input.command, ...this.devFlags(input)]);
  }
  async emulatorGesture(input) {
    if (!input.gestureJson) throw new OrcaHubError("invalid-argument", "emulator-gesture requires gesture JSON");
    return this.call("emulator-gesture", [input.gestureJson, ...this.devFlags(input)]);
  }
  async emulatorInstall(input) {
    if (!input.apkPath) throw new OrcaHubError("invalid-argument", "emulator-install requires an APK path");
    const flags = [input.apkPath];
    if (input.reinstall === true) flags.push("--reinstall");
    if (input.device) flags.push("--device", input.device);
    return this.call("emulator-install", flags);
  }
  async emulatorKill(input = {}) {
    return this.call("emulator-kill", this.devFlags(input));
  }
  async emulatorLaunch(input) {
    if (!input.packageName) throw new OrcaHubError("invalid-argument", "emulator-launch requires a package name");
    const flags = [input.packageName];
    if (input.activity) flags.push("--activity", input.activity);
    if (input.device) flags.push("--device", input.device);
    return this.call("emulator-launch", flags);
  }
  async emulatorList(input = {}) {
    return this.call("emulator-list", this.devFlags(input));
  }
  async emulatorLogcat(input = {}) {
    const flags = this.devFlags(input);
    if (input.lines !== void 0) flags.push("--lines", String(input.lines));
    return this.call("emulator-logcat", flags);
  }
  async emulatorPermissions(input) {
    if (input.permissionOp !== "grant" && input.permissionOp !== "revoke") throw new OrcaHubError("invalid-argument", "emulator-permissions op must be grant or revoke");
    if (!input.packageName) throw new OrcaHubError("invalid-argument", "emulator-permissions requires a package name");
    if (!input.permission) throw new OrcaHubError("invalid-argument", "emulator-permissions requires a permission name");
    return this.call("emulator-permissions", [input.permissionOp, input.packageName, input.permission, ...input.device ? ["--device", input.device] : []]);
  }
  async emulatorRotate(input) {
    if (!input.orientation) throw new OrcaHubError("invalid-argument", "emulator-rotate requires an orientation");
    return this.call("emulator-rotate", [input.orientation, ...this.devFlags(input)]);
  }
  async emulatorShutdown(input = {}) {
    const flags = this.devFlags(input);
    if (input.emulator) flags.push("--emulator", input.emulator);
    return this.call("emulator-shutdown", flags);
  }
  async emulatorTap(input) {
    if (input.tapX === void 0 || input.tapY === void 0) throw new OrcaHubError("invalid-argument", "emulator-tap requires x and y coordinates");
    if (!Number.isFinite(input.tapX) || !Number.isFinite(input.tapY) || input.tapX < 0 || input.tapX > 1 || input.tapY < 0 || input.tapY > 1) {
      throw new OrcaHubError("invalid-argument", 'emulator-tap coordinates must be normalized 0..1 (per CLI help: "Tap at normalized 0..1 coords")');
    }
    return this.call("emulator-tap", [String(input.tapX), String(input.tapY), ...this.devFlags(input)]);
  }
  async emulatorType(input) {
    if (!input.typeText) throw new OrcaHubError("invalid-argument", "emulator-type requires text");
    return this.call("emulator-type", [input.typeText, ...this.devFlags(input)]);
  }
};

// src/orca-adapter-readonly.ts
import { spawn as nodeSpawn } from "node:child_process";
var ACCOUNT_AGENTS = ["claude", "codex", "opencode", "devin", "antigravity"];
var ACCOUNT_ADD_AGENTS = ["claude", "codex", "opencode", "devin"];
var TRIGGER_SOURCES = ["slack", "github", "linear"];
function redactAccountAddOutput(value, answers) {
  const sensitiveValues = answers.flatMap((answer) => {
    const equals = answer.indexOf("=");
    return equals > 0 && equals < answer.length - 1 ? [answer, answer.slice(equals + 1)] : [answer];
  }).sort((a, b) => b.length - a.length);
  if (typeof value === "string") {
    return sensitiveValues.reduce((result, sensitive) => result.split(sensitive).join("[REDACTED]"), value);
  }
  if (Array.isArray(value)) return value.map((item) => redactAccountAddOutput(item, sensitiveValues));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key,
      /^(answers?|credentials?)$/i.test(key) ? "[REDACTED]" : redactAccountAddOutput(item, sensitiveValues)
    ]));
  }
  return value;
}
function redactPairingCodeOutput(value, pairingCode) {
  if (typeof value === "string") return value.split(pairingCode).join("[REDACTED:pairing-code]");
  if (Array.isArray(value)) return value.map((item) => redactPairingCodeOutput(item, pairingCode));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key.split(pairingCode).join("[REDACTED:pairing-code]"),
      redactPairingCodeOutput(item, pairingCode)
    ]));
  }
  return value;
}
var OrcaAdapterReadonly = class extends OrcaAdapterEmulator {
  async accountAdd(input) {
    const flags = [];
    if (input.agent !== void 0) {
      if (typeof input.agent !== "string" || !ACCOUNT_ADD_AGENTS.includes(input.agent)) {
        throw new OrcaHubError("invalid-argument", "account-add --agent must be one of claude|codex|opencode|devin");
      }
      flags.push("--agent", input.agent);
    }
    for (const [flag, value] of [["--label", input.label], ["--integration", input.integration], ["--method", input.method]]) {
      if (value !== void 0) {
        if (typeof value !== "string" || value.trim() === "") {
          throw new OrcaHubError("invalid-argument", `account-add ${flag} must be a non-empty string`);
        }
        flags.push(flag, value);
      }
    }
    const answers = input.answer === void 0 ? [] : typeof input.answer === "string" ? [input.answer] : Array.isArray(input.answer) ? input.answer : null;
    if (answers === null || answers.some((answer) => typeof answer !== "string" || answer.trim() === "")) {
      throw new OrcaHubError("invalid-argument", "account-add --answer entries must be non-empty strings");
    }
    for (const answer of answers) flags.push("--answer", answer);
    try {
      const call = await this.call("account-add", flags);
      return { verb: call.verb, args: call.args, result: redactAccountAddOutput(redactDeep(call.result), answers) };
    } catch (error) {
      const code = error instanceof OrcaHubError ? error.code : "runtime-error";
      throw new OrcaHubError(code, "Orca account add failed; command details were omitted because answers may contain credentials");
    }
  }
  async accountRm(input) {
    if (typeof input.agent !== "string" || !ACCOUNT_AGENTS.includes(input.agent)) {
      throw new OrcaHubError("invalid-argument", "account-rm --agent must be one of claude|codex|opencode|devin|antigravity");
    }
    if (typeof input.account !== "string" || input.account.trim() === "") {
      throw new OrcaHubError("invalid-argument", "account-rm requires a non-empty --account selector");
    }
    return this.call("account-rm", ["--agent", input.agent, "--account", input.account]);
  }
  async accountSelect(input) {
    if (typeof input.agent !== "string" || !ACCOUNT_AGENTS.includes(input.agent)) {
      throw new OrcaHubError("invalid-argument", "account-select --agent must be one of claude|codex|opencode|devin|antigravity");
    }
    if (typeof input.account !== "string" || input.account.trim() === "") {
      throw new OrcaHubError("invalid-argument", "account-select requires a non-empty --account selector");
    }
    return this.call("account-select", ["--agent", input.agent, "--account", input.account]);
  }
  async accountList(input = {}) {
    const flags = [];
    if (input.agent !== void 0) {
      if (!ACCOUNT_AGENTS.includes(input.agent)) {
        throw new OrcaHubError("invalid-argument", "account-list --agent must be one of claude|codex|opencode|devin|antigravity");
      }
      flags.push("--agent", input.agent);
    }
    return this.call("account-list", flags);
  }
  async authLogin(input) {
    if (input.org !== void 0 && (typeof input.org !== "string" || input.org.trim() === "")) {
      throw new OrcaHubError("invalid-argument", "auth-login org must be a non-empty string");
    }
    if (input.switch !== void 0 && typeof input.switch !== "boolean") {
      throw new OrcaHubError("invalid-argument", "auth-login switch must be a boolean");
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "auth-login " + key + " must be a non-empty string");
      }
    }
    const flags = [];
    if (input.org !== void 0) flags.push("--org", input.org);
    if (input.switch === true) flags.push("--switch");
    flags.push(...this.remoteTargetFlags(input));
    return this.call("auth-login", flags);
  }
  async authLogout(input) {
    return this.call("auth-logout", this.remoteTargetFlags(input));
  }
  async authStatus() {
    return this.call("auth-status");
  }
  async artifactsList(input = {}) {
    const flags = [];
    if (input.cursor) flags.push("--cursor", input.cursor);
    return this.call("artifacts-list", flags);
  }
  async automationsList() {
    return this.call("automations-list");
  }
  async automationsRuns(input = {}) {
    const flags = [];
    if (input.automationId) flags.push("--id", input.automationId);
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    if (input.cursor) flags.push("--cursor", input.cursor);
    return this.call("automations-runs", flags);
  }
  async automationsShow(input) {
    if (!input.automationId) throw new OrcaHubError("invalid-argument", "automations-show requires an automation id");
    return this.call("automations-show", [input.automationId]);
  }
  async automationsTriggerOptions(input = {}) {
    const flags = [];
    if (input.bot) flags.push("--bot", input.bot);
    if (input.source !== void 0) {
      if (!TRIGGER_SOURCES.includes(input.source)) {
        throw new OrcaHubError("invalid-argument", "automations-trigger-options --source must be one of slack|github|linear");
      }
      flags.push("--source", input.source);
    }
    return this.call("automations-trigger-options", flags);
  }
  async botAsks() {
    return this.call("bot-asks");
  }
  async botChats(input = {}) {
    const flags = [];
    if (input.bot) flags.push("--bot", input.bot);
    if (input.all === true) flags.push("--all");
    return this.call("bot-chats", flags);
  }
  async botConnectors() {
    return this.call("bot-connectors");
  }
  async botList() {
    return this.call("bot-list");
  }
  async botTools(input = {}) {
    const flags = [];
    if (input.bot) flags.push("--bot", input.bot);
    return this.call("bot-tools", flags);
  }
  async skillsGet(input) {
    if (!input.topic) throw new OrcaHubError("invalid-argument", "skills-get requires a topic");
    if (input.full === true && input.reference !== void 0) {
      throw new OrcaHubError("invalid-argument", "skills-get --full and --reference are exclusive (help: [--full | --reference <name>])");
    }
    const flags = [input.topic];
    if (input.full === true) flags.push("--full");
    else if (input.reference !== void 0) flags.push("--reference", input.reference);
    if (input.references === true) flags.push("--references");
    return this.call("skills-get", flags);
  }
  async skillsInstalled() {
    return this.call("skills-installed");
  }
  async skillsList() {
    return this.call("skills-list");
  }
  // ---- W2260 B1: local pure reads (12; verified against the archived 1.4.312
  // help in w2124-orca-full-cli). No confirm, no secrets, no ledger. Remote
  // targeting flags (--pairing-code/--environment) ride the diagnostics/mcp/
  // terminal-daemon/cookie commands; vm-recipe-doctor NEVER offers
  // --provision/--connect (trimmed, plan §B1); environment-list's own CLI
  // rejects --environment/--pairing-code ("there is no other host that could
  // answer") so we simply never forward them.
  async windowList() {
    return this.call("window-list");
  }
  async diagnosticsMemory(input = {}) {
    return this.call("diagnostics-memory", this.remoteTargetFlags(input));
  }
  async mcpList(input = {}) {
    return this.call("mcp-list", this.remoteTargetFlags(input));
  }
  async vmRecipeDoctor(input) {
    if (!input.recipeId) throw new OrcaHubError("invalid-argument", "vm-recipe-doctor requires <recipe-id>");
    const flags = ["doctor", input.recipeId];
    if (input.repoPath) flags.push("--repo-path", input.repoPath);
    return this.call("vm-recipe-doctor", flags);
  }
  async terminalDaemonStatus(input = {}) {
    return this.call("terminal-daemon-status", this.remoteTargetFlags(input));
  }
  async terminalDaemonRestart(input = {}) {
    return this.call("terminal-daemon-restart", ["--yes", ...this.remoteTargetFlags(input)]);
  }
  async cookieSources(input = {}) {
    return this.call("cookie-sources", this.remoteTargetFlags(input));
  }
  async ports(input = {}) {
    const flags = this.remoteTargetFlags(input);
    if (input.worktree) flags.push("--worktree", input.worktree);
    if (input.all === true) flags.push("--all");
    return this.call("ports", flags);
  }
  async hostList(input = {}) {
    const flags = [];
    if (input.includeWsl === true) flags.push("--include-wsl");
    return this.call("host-list", flags);
  }
  async hostRm(input) {
    if (typeof input.host !== "string" || input.host.trim() === "" || !input.host.startsWith("ssh:") || input.host.slice(4).trim() === "") {
      throw new OrcaHubError("invalid-argument", "host-rm requires --host ssh:<target-id>");
    }
    return this.call("host-rm", ["--host", input.host]);
  }
  async serveServiceStatus() {
    return this.call("serve-service-status", ["status"]);
  }
  async serveResetIdentity() {
    return this.call("serve-reset-identity", ["--yes"]);
  }
  async serveRestoreResume() {
    return this.call("serve-restore-resume", ["resume"]);
  }
  async serveServiceInstall(input = {}) {
    const prefix = "serve service install";
    if (input.port !== void 0 && (typeof input.port !== "number" || !Number.isInteger(input.port) || input.port < 1 || input.port > 65535)) {
      throw new OrcaHubError("invalid-argument", `${prefix} --port must be an integer from 1 to 65535`);
    }
    for (const [key, value] of Object.entries({ bind: input.bind, pairingAddress: input.pairingAddress, command: input.command })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `${prefix} ${key} must be a non-empty string`);
      }
    }
    for (const [key, value] of Object.entries({
      allowPublic: input.allowPublic,
      refusePublic: input.refusePublic,
      dryRun: input.dryRun
    })) {
      if (value !== void 0 && typeof value !== "boolean") {
        throw new OrcaHubError("invalid-argument", `${prefix} ${key} must be a boolean`);
      }
    }
    if (input.allowPublic === true && input.refusePublic === true) {
      throw new OrcaHubError("invalid-argument", `${prefix} allowPublic and refusePublic are mutually exclusive`);
    }
    const flags = ["install"];
    if (input.port !== void 0) flags.push("--port", String(input.port));
    if (input.bind !== void 0) flags.push("--bind", input.bind);
    if (input.pairingAddress !== void 0) flags.push("--pairing-address", input.pairingAddress);
    if (input.allowPublic === true) flags.push("--allow-public");
    if (input.refusePublic === true) flags.push("--refuse-public");
    if (input.command !== void 0) flags.push("--command", input.command);
    if (input.dryRun === true) flags.push("--dry-run");
    return this.call("serve-service-install", flags);
  }
  async serveServiceUninstall() {
    return this.call("serve-service-uninstall", ["uninstall"]);
  }
  async serve(input = {}) {
    if (input.port !== void 0 && (typeof input.port !== "number" || !Number.isInteger(input.port) || input.port < 1 || input.port > 65535)) {
      throw new OrcaHubError("invalid-argument", "serve --port must be an integer from 1 to 65535");
    }
    for (const [key, value] of Object.entries({
      bind: input.bind,
      pairingAddress: input.pairingAddress,
      projectRoot: input.projectRoot,
      dataRoot: input.dataRoot
    })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `serve ${key} must be a non-empty string`);
      }
    }
    for (const [key, value] of Object.entries({
      allowPublic: input.allowPublic,
      refusePublic: input.refusePublic,
      mobilePairing: input.mobilePairing,
      noPairing: input.noPairing,
      grantDesktopControl: input.grantDesktopControl,
      recipeJson: input.recipeJson,
      supervise: input.supervise,
      force: input.force,
      reclaimStaleLock: input.reclaimStaleLock,
      yes: input.yes
    })) {
      if (value !== void 0 && typeof value !== "boolean") {
        throw new OrcaHubError("invalid-argument", `serve ${key} must be a boolean`);
      }
    }
    if (input.allowPublic === true && input.refusePublic === true) {
      throw new OrcaHubError("invalid-argument", "serve allowPublic and refusePublic are mutually exclusive");
    }
    const flags = [];
    if (input.port !== void 0) flags.push("--port", String(input.port));
    if (input.bind !== void 0) flags.push("--bind", input.bind);
    if (input.pairingAddress !== void 0) flags.push("--pairing-address", input.pairingAddress);
    if (input.allowPublic === true) flags.push("--allow-public");
    if (input.refusePublic === true) flags.push("--refuse-public");
    if (input.mobilePairing === true) flags.push("--mobile-pairing");
    if (input.noPairing === true) flags.push("--no-pairing");
    if (input.grantDesktopControl === true) flags.push("--grant-desktop-control");
    if (input.projectRoot !== void 0) flags.push("--project-root", input.projectRoot);
    if (input.recipeJson === true) flags.push("--recipe-json");
    if (input.supervise === true) flags.push("--supervise");
    if (input.force === true) flags.push("--force");
    if (input.reclaimStaleLock === true) flags.push("--reclaim-stale-lock");
    if (input.dataRoot !== void 0) flags.push("--data-root", input.dataRoot);
    if (input.yes === true) flags.push("--yes");
    const args = ["serve", ...flags, "--json"];
    if (this.options.dryRun === true) return { verb: "serve", args, result: { dryRun: true } };
    const binary = resolveOrcaBinary(this.options);
    const env = { ...process.env, ...this.options.env };
    const cwd = this.options.cwd ?? (this.options.env?.ORCA_CWD?.trim() || process.cwd());
    const runner = this.options.detachedSpawn ?? nodeSpawn;
    return new Promise((resolve, reject) => {
      let child;
      try {
        child = runner(binary, args.slice(1), { detached: true, stdio: "ignore", windowsHide: true, cwd, env });
      } catch (error) {
        reject(new OrcaHubError("spawn-failed", `Orca serve failed to start: ${error instanceof Error ? error.message : String(error)}`));
        return;
      }
      child.once("error", (error) => {
        reject(new OrcaHubError("spawn-failed", `Orca serve failed to start: ${error.message}`));
      });
      child.once("spawn", () => {
        try {
          child.unref();
          resolve({ verb: "serve", args, result: { started: true, pid: child.pid ?? null } });
        } catch (error) {
          reject(new OrcaHubError("spawn-failed", `Orca serve failed to detach: ${error instanceof Error ? error.message : String(error)}`));
        }
      });
    });
  }
  async environmentList() {
    return this.call("environment-list");
  }
  async environmentShow(input) {
    if (!input.environment) throw new OrcaHubError("invalid-argument", "environment-show requires --environment <selector>");
    return this.call("environment-show", ["--environment", input.environment]);
  }
  async environmentAdd(input) {
    if (typeof input.name !== "string" || input.name.trim() === "") {
      throw new OrcaHubError("invalid-argument", "environment-add --name must be a non-empty string");
    }
    if (typeof input.pairingCode !== "string" || input.pairingCode.trim() === "") {
      throw new OrcaHubError("invalid-argument", "environment-add --pairing-code must be a non-empty string");
    }
    try {
      const call = await this.call("environment-add", ["--name", input.name, "--pairing-code", input.pairingCode]);
      return {
        verb: call.verb,
        args: call.args,
        result: redactPairingCodeOutput(redactDeep(call.result), input.pairingCode)
      };
    } catch (error) {
      const code = error instanceof OrcaHubError ? error.code : "runtime-error";
      throw new OrcaHubError(code, "Orca environment add failed; pairing code omitted from command details");
    }
  }
  async environmentRm(input) {
    if (typeof input.environment !== "string" || input.environment.trim() === "") {
      throw new OrcaHubError("invalid-argument", "environment-rm --environment must be a non-empty string");
    }
    return this.call("environment-rm", ["--environment", input.environment]);
  }
  async environmentForget(input) {
    if (typeof input.environment !== "string" || input.environment.trim() === "") {
      throw new OrcaHubError("invalid-argument", "environment-forget --environment must be a non-empty string");
    }
    return this.call("environment-forget", ["--environment", input.environment, "--yes"]);
  }
  async environmentRollback(input) {
    if (typeof input.environment !== "string" || input.environment.trim() === "") {
      throw new OrcaHubError("invalid-argument", "environment-rollback --environment must be a non-empty string");
    }
    return this.call("environment-rollback", ["--environment", input.environment]);
  }
  async environmentStop(input) {
    if (typeof input.environment !== "string" || input.environment.trim() === "") {
      throw new OrcaHubError("invalid-argument", "environment-stop --environment must be a non-empty string");
    }
    return this.call("environment-stop", ["--environment", input.environment, "--yes"]);
  }
  async environmentCancelStop(input) {
    if (typeof input.environment !== "string" || input.environment.trim() === "") {
      throw new OrcaHubError("invalid-argument", "environment-cancel-stop --environment must be a non-empty string");
    }
    return this.call("environment-cancel-stop", ["--environment", input.environment]);
  }
  async environmentUpdate(input) {
    if (typeof input.environment !== "string" || input.environment.trim() === "") {
      throw new OrcaHubError("invalid-argument", "environment-update --environment must be a non-empty string");
    }
    if (input.force !== void 0 && typeof input.force !== "boolean") {
      throw new OrcaHubError("invalid-argument", "environment-update --force must be a boolean");
    }
    if (input.yes !== void 0 && typeof input.yes !== "boolean") {
      throw new OrcaHubError("invalid-argument", "environment-update --yes must be a boolean");
    }
    if (input.yes === true && input.force !== true) {
      throw new OrcaHubError("invalid-argument", "environment-update --yes requires --force");
    }
    const flags = [
      "--environment",
      input.environment,
      ...input.force === true ? ["--force"] : [],
      ...input.yes === true ? ["--yes"] : []
    ];
    return this.call("environment-update", flags);
  }
  async environmentRecover(input) {
    if (typeof input.environment !== "string" || input.environment.trim() === "") {
      throw new OrcaHubError("invalid-argument", "environment-recover --environment must be a non-empty string");
    }
    if (input.acceptChangedState !== void 0 && typeof input.acceptChangedState !== "boolean") {
      throw new OrcaHubError("invalid-argument", "environment-recover --accept-changed-state must be a boolean");
    }
    if (input.yes !== void 0 && typeof input.yes !== "boolean") {
      throw new OrcaHubError("invalid-argument", "environment-recover --yes must be a boolean");
    }
    if (input.yes === true && input.acceptChangedState !== true) {
      throw new OrcaHubError("invalid-argument", "environment-recover --yes requires --accept-changed-state");
    }
    const flags = [
      "--environment",
      input.environment,
      ...input.acceptChangedState === true ? ["--accept-changed-state"] : [],
      ...input.yes === true ? ["--yes"] : []
    ];
    return this.call("environment-recover", flags);
  }
  async profileStateExports(input = {}) {
    const flags = ["exports"];
    if (input.profileId) flags.push("--profile-id", input.profileId);
    return this.call("profile-state-exports", flags);
  }
  async profileStateRollback(input) {
    const booleans = [["repair", input.repair], ["currentJson", input.currentJson], ["currentSqlite", input.currentSqlite], ["latestJson", input.latestJson]];
    for (const [name2, value] of booleans) if (value !== void 0 && typeof value !== "boolean") throw new OrcaHubError("invalid-argument", `profile-state-rollback ${name2} must be a boolean`);
    const strings = [["backup", input.backup], ["revision", input.revision], ["profileId", input.profileId]];
    for (const [name2, value] of strings) if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) throw new OrcaHubError("invalid-argument", `profile-state-rollback ${name2} must be a non-empty string`);
    const selectedModes = Number(input.repair === true) + Number(input.backup !== void 0) + Number(input.revision !== void 0) + Number(input.currentJson === true) + Number(input.currentSqlite === true) + Number(input.latestJson === true);
    if (selectedModes !== 1) throw new OrcaHubError("invalid-argument", "profile-state-rollback requires exactly one mode: repair, backup, revision, currentJson, currentSqlite, or latestJson");
    const flags = ["rollback"];
    for (const [selected, flag] of [[input.repair === true, "--repair"], [input.currentJson === true, "--current-json"], [input.currentSqlite === true, "--current-sqlite"], [input.latestJson === true, "--latest-json"]]) if (selected) flags.push(flag);
    if (input.backup !== void 0) flags.push("--backup", input.backup);
    if (input.revision !== void 0) flags.push("--revision", input.revision);
    if (input.profileId !== void 0) flags.push("--profile-id", input.profileId);
    return this.call("profile-state-rollback", flags);
  }
  // W2335 B2 T1 余量（19 条外部/GUI 只读）。W2372：两段命令的 flags 不带子命令词、
  // 三段命令的 flags 只带第三段（B1 口径）；plugin-release-entry 补必填 <dir> 位置参数、
  // reference-find 的 --worktree/--repo 二选一（help 明示 either-or）。。W2372：两段命令的 flags 不带子命令词、
  // 三段命令的 flags 只带第三段（B1 口径）；plugin-release-entry 补必填 <dir> 位置参数、
  // reference-find 的 --worktree/--repo 二选一（help 明示 either-or）。
  async vmEnvDoctor(input = {}) {
    const args = this.buildArgs("vm-env-doctor", ["doctor", ...input.path ? ["--path", input.path] : []]);
    if (this.options.dryRun === true) return { verb: "vm-env-doctor", args, result: { dryRun: true } };
    const binary = resolveOrcaBinary(this.options);
    const env = { ...process.env, ...this.options.env };
    const runner = this.options.spawn ?? defaultSpawn;
    const cwd = this.options.cwd ?? (this.options.env?.ORCA_CWD?.trim() || process.cwd());
    const output = await runner({ args: [binary, ...args], cwd, env, timeoutMs: this.timeoutMs() });
    let parsed;
    try {
      parsed = JSON.parse(output.stdout);
    } catch (error) {
      throw new OrcaHubError("unparseable", `vm-env-doctor did not return JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new OrcaHubError("unparseable", "vm-env-doctor JSON must be an object with worktreePath/ok/checks");
    }
    const doc = parsed;
    if (Array.isArray(doc.checks) === false) {
      const err = doc.error && typeof doc.error === "object" && !Array.isArray(doc.error) ? doc.error : void 0;
      if (err) {
        const code = typeof err.code === "string" ? err.code : "runtime-error";
        const message = typeof err.message === "string" ? err.message : "vm-env-doctor failed";
        throw new OrcaHubError("runtime-error", `${code}: ${message}`, { verb: "vm-env-doctor", exitCode: output.exitCode });
      }
      throw new OrcaHubError("unparseable", "vm-env-doctor JSON must be an object with worktreePath/ok/checks");
    }
    return { verb: "vm-env-doctor", args, result: doc };
  }
  async tabProfileList(input = {}) {
    const flags = ["list"];
    flags.push(...this.remoteTargetFlags(input));
    return this.call("tab-profile-list", flags);
  }
  async tabProfileShow(input) {
    if (typeof input.page !== "string" || input.page.trim() === "") throw new OrcaHubError("invalid-argument", "tab-profile-show --page must be a non-empty string");
    const flags = ["show", "--page", input.page];
    if (input.worktree) flags.push("--worktree", input.worktree);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("tab-profile-show", flags);
  }
  async pairDevices(input = {}) {
    return this.call("pair-devices", this.remoteTargetFlags(input));
  }
  async pairMobile(input = {}) {
    if (input.targetHost !== void 0 && (typeof input.targetHost !== "string" || input.targetHost.trim() === "")) {
      throw new OrcaHubError("invalid-argument", "pair-mobile targetHost must be a non-empty string");
    }
    const flags = input.targetHost === void 0 ? [] : [input.targetHost];
    flags.push(...this.remoteTargetFlags(input));
    return this.call("pair-mobile", flags);
  }
  async pairRevoke(input) {
    if (typeof input.id !== "string" || input.id.trim() === "") {
      throw new OrcaHubError("invalid-argument", "pair-revoke requires a non-empty id");
    }
    for (const [name2, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "pair-revoke " + name2 + " must be a non-empty string");
      }
    }
    return this.call("pair-revoke", [input.id, ...this.remoteTargetFlags(input)]);
  }
  async pair(input) {
    for (const [name2, value] of Object.entries({
      mobile: input.mobile,
      relay: input.relay,
      grantDesktopControl: input.grantDesktopControl,
      rotate: input.rotate
    })) {
      if (value !== void 0 && typeof value !== "boolean") {
        throw new OrcaHubError("invalid-argument", `pair ${name2} must be a boolean`);
      }
    }
    if (input.relay === true && input.mobile !== true) {
      throw new OrcaHubError("invalid-argument", "--relay is part of --mobile");
    }
    if (input.address !== void 0 && (typeof input.address !== "string" || input.address.trim() === "")) {
      throw new OrcaHubError("invalid-argument", "pair address must be a non-empty string");
    }
    for (const [name2, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `pair ${name2} must be a non-empty string`);
      }
    }
    const flags = [];
    if (input.mobile === true) flags.push("--mobile");
    if (input.relay === true) flags.push("--relay");
    if (input.address !== void 0) flags.push("--address", input.address);
    if (input.grantDesktopControl === true) flags.push("--grant-desktop-control");
    if (input.rotate === true) flags.push("--rotate");
    flags.push(...this.remoteTargetFlags(input));
    return this.call("pair", flags);
  }
  async search(input) {
    const flags = [input.query];
    if (input.scope) flags.push("--scope", input.scope);
    if (input.fresh === true) flags.push("--fresh");
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    if (input.cursor) flags.push("--cursor", input.cursor);
    if (input.agent) flags.push("--agent", input.agent);
    if (input.path) flags.push("--path", input.path);
    if (input.since) flags.push("--since", input.since);
    if (input.sort) flags.push("--sort", input.sort);
    if (input.debug === true) flags.push("--debug");
    flags.push(...this.remoteTargetFlags(input));
    return this.call("search", flags);
  }
  async environmentStatus(input) {
    if (!input.environment) throw new OrcaHubError("invalid-argument", "environment-status requires --environment");
    return this.call("environment-status", ["--environment", input.environment]);
  }
  async workspaceCleanupPreview(input = {}) {
    return this.call("workspace-cleanup-preview", ["preview", ...this.remoteTargetFlags(input)]);
  }
  async workspaceCleanupReport(input = {}) {
    return this.call("workspace-cleanup-report", ["report", ...this.remoteTargetFlags(input)]);
  }
  async workspaceCleanupRun(input = {}) {
    return this.call("workspace-cleanup-run", ["run", ...this.remoteTargetFlags(input)]);
  }
  async referenceFind(input) {
    if (input.worktree && input.repo) {
      throw new OrcaHubError("invalid-argument", "reference-find takes --worktree or --repo (either-or per help); pass one");
    }
    const flags = [input.query];
    if (input.worktree) flags.push("--worktree", input.worktree);
    if (input.repo) flags.push("--repo", input.repo);
    if (input.includeArchived === true) flags.push("--include-archived");
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    flags.push(...this.remoteTargetFlags(input));
    return this.call("reference-find", flags);
  }
  async referenceList(input) {
    if (!input.worktree) throw new OrcaHubError("invalid-argument", "reference-list requires --worktree");
    const flags = ["--worktree", input.worktree];
    flags.push(...this.remoteTargetFlags(input));
    return this.call("reference-list", flags);
  }
  pluginArgs(action, input) {
    if (typeof input.plugin !== "string" || input.plugin.trim() === "") throw new OrcaHubError("invalid-argument", action + " requires <plugin-key>");
    for (const [name2, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value === void 0 || typeof value === "string" && value.trim() !== "") continue;
      throw new OrcaHubError("invalid-argument", action + " " + name2 + " must be a non-empty string");
    }
    return [input.plugin, ...this.remoteTargetFlags(input)];
  }
  async pluginList(input = {}) {
    return this.call("plugin-list", this.remoteTargetFlags(input));
  }
  async pluginLogs(input) {
    const flags = this.pluginArgs("plugin-logs", input);
    try {
      return await this.call("plugin-logs", flags);
    } catch {
      throw new OrcaHubError("runtime-error", "plugin-logs failed");
    }
  }
  async pluginRestart(input) {
    return this.call("plugin-restart", this.pluginArgs("plugin-restart", input));
  }
  async pluginInspect(input) {
    return this.call("plugin-inspect", [input.path]);
  }
  async pluginValidate(input) {
    return this.call("plugin-validate", [input.path]);
  }
  async pluginCatalogList(input = {}) {
    const flags = ["list"];
    flags.push(...this.remoteTargetFlags(input));
    return this.call("plugin-catalog-list", flags);
  }
  async pluginReleaseEntry(input) {
    if (!input.dir || !input.dir.trim()) throw new OrcaHubError("invalid-argument", "plugin-release-entry requires <dir>");
    return this.call("plugin-release-entry", [input.dir]);
  }
  async speechOpenaiKeyStatus(input = {}) {
    const flags = ["status"];
    flags.push(...this.remoteTargetFlags(input));
    return this.call("speech-openai-key-status", flags);
  }
  async speechOpenaiKeySet(input) {
    if (typeof input.key !== "string" || input.key.trim() === "") {
      throw new OrcaHubError("invalid-argument", "speech-openai-key-set requires a non-empty key");
    }
    for (const [name2, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `speech-openai-key-set ${name2} must be a non-empty string`);
      }
    }
    const flags = ["set", ...this.remoteTargetFlags(input)];
    try {
      const call = await this.call("speech-openai-key-set", flags, { stdin: input.key });
      return { verb: call.verb, args: call.args, result: { stored: true } };
    } catch {
      throw new OrcaHubError("runtime-error", "speech-openai-key-set failed");
    }
  }
  async speechOpenaiKeyClear(input = {}) {
    const flags = ["clear", ...this.remoteTargetFlags(input)];
    return this.call("speech-openai-key-clear", flags);
  }
  async botImportSources(input = {}) {
    const flags = ["sources"];
    flags.push(...this.remoteTargetFlags(input));
    return this.call("bot-import-sources", flags);
  }
  async botImportRead(input) {
    const flags = ["read", input.path];
    flags.push(...this.remoteTargetFlags(input));
    return this.call("bot-import-read", flags);
  }
  async botGoogleSetupShow(input = {}) {
    const flags = ["show"];
    flags.push(...this.remoteTargetFlags(input));
    return this.call("bot-google-setup-show", flags);
  }
};

// src/orca-adapter-browser.ts
var SCREENSHOT_FORMATS = ["png", "jpeg"];
var WAIT_STATES = ["hidden", "visible"];
var WAIT_LOADS = ["load", "domcontentloaded", "networkidle"];
var SCROLL_DIRECTIONS = ["up", "down", "left", "right"];
var COLOR_SCHEMES = ["dark", "light"];
var REDUCED_MOTION = ["reduce", "no-preference"];
var TAB_SPLITS = ["right", "left", "down", "up"];
var OFFLINE_STATES = ["on", "off"];
function redactInterceptListResult(value) {
  const redacted = redactDeep(value);
  if (Array.isArray(redacted)) return redacted.map(redactInterceptListResult);
  if (redacted !== null && typeof redacted === "object") return Object.fromEntries(Object.entries(redacted).map(([key, child]) => [key, /header|authorization|cookie|token|api[-_]?key|pass(word)?|secret|body|payload|post[-_]?data|request[-_]?data|response[-_]?data/i.test(key) ? "[REDACTED]" : redactInterceptListResult(child)]));
  return redacted;
}
function enumReject(field, value, allowed) {
  if (!allowed.includes(value)) {
    throw new OrcaHubError("invalid-argument", field + " must be one of " + allowed.join("|"));
  }
}
function requireHttpUrl(field, url) {
  if (!/^https?:\/\//i.test(url)) {
    throw new OrcaHubError("invalid-argument", field + " only accepts http:// or https:// URLs (javascript:/data:/file: etc. are refused)");
  }
}
var OrcaAdapterBrowser = class extends OrcaAdapterReadonly {
  ctx(input) {
    const flags = [];
    if (input.worktreeSel) flags.push("--worktree", input.worktreeSel);
    if (input.pageId) flags.push("--page", input.pageId);
    return flags;
  }
  expectUrl(input) {
    return input.expectUrl ? ["--expect-url", input.expectUrl] : [];
  }
  /** (--element <ref|selector> | --selector <css|xpath>) — exclusive, per help. */
  elem(input, required) {
    const el = input.element !== void 0 && input.element !== "";
    const sel = input.selector !== void 0 && input.selector !== "";
    if (required && !el && !sel) {
      throw new OrcaHubError("invalid-argument", "browser action requires --element <ref|selector> or --selector <css|xpath>");
    }
    if (el && sel) {
      throw new OrcaHubError("invalid-argument", "pass --element or --selector, not both (help: (--element <ref|selector> | --selector <css|xpath>))");
    }
    return el ? ["--element", input.element] : sel ? ["--selector", input.selector] : [];
  }
  // ---- reads (11) ----
  async browserGet(input) {
    if (!input.what) throw new OrcaHubError("invalid-argument", "browser-get requires --what <property>");
    return this.call("browser-get", ["--what", input.what, ...this.elem(input, false), ...this.ctx(input)]);
  }
  async browserIs(input) {
    if (!input.what) throw new OrcaHubError("invalid-argument", "browser-is requires --what <state>");
    return this.call("browser-is", ["--what", input.what, ...this.elem(input, true), ...this.ctx(input)]);
  }
  async browserSnapshot(input) {
    if (input.delta === true && input.full === true) {
      throw new OrcaHubError("invalid-argument", "browser-snapshot --delta and --full are exclusive (help: [--delta | --full])");
    }
    const flags = [];
    if (input.interactive === true) flags.push("--interactive");
    if (input.compact === true) flags.push("--compact");
    if (input.depth !== void 0) flags.push("--depth", String(input.depth));
    if (input.selector) flags.push("--selector", input.selector);
    if (input.urls === true) flags.push("--urls");
    if (input.delta === true) flags.push("--delta");
    if (input.full === true) flags.push("--full");
    return this.call("browser-snapshot", [...flags, ...this.ctx(input)]);
  }
  screenshotFormat(format) {
    if (format === void 0) return [];
    enumReject("browser screenshot --format", format, SCREENSHOT_FORMATS);
    return ["--format", format];
  }
  async browserScreenshot(input) {
    const flags = [...this.screenshotFormat(input.format)];
    if (input.ifChanged === true) flags.push("--if-changed");
    if (input.annotate === true) flags.push("--annotate");
    return this.call("browser-screenshot", [...flags, ...this.ctx(input)]);
  }
  async browserFullScreenshot(input) {
    return this.call("browser-full-screenshot", [...this.screenshotFormat(input.format), ...this.ctx(input)]);
  }
  async browserConsole(input) {
    const flags = [];
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    return this.call("browser-console", [...flags, ...this.ctx(input)]);
  }
  async browserWait(input) {
    const flags = [];
    if (input.selector) flags.push("--selector", input.selector);
    if (input.timeoutMs !== void 0) flags.push("--timeout", String(input.timeoutMs));
    if (input.text) flags.push("--text", input.text);
    if (input.url) flags.push("--url", input.url);
    if (input.load !== void 0) {
      enumReject("browser-wait --load", input.load, WAIT_LOADS);
      flags.push("--load", input.load);
    }
    if (input.state !== void 0) {
      enumReject("browser-wait --state", input.state, WAIT_STATES);
      flags.push("--state", input.state);
    }
    return this.call("browser-wait", [...flags, ...this.ctx(input)]);
  }
  async browserTabList(input = {}) {
    const flags = [];
    if (input.showProfile === true) flags.push("--show-profile");
    if (input.worktreeSel) flags.push("--worktree", input.worktreeSel);
    return this.call("browser-tab-list", flags);
  }
  async browserTabCurrent(input = {}) {
    return this.call("browser-tab-current", input.worktreeSel ? ["--worktree", input.worktreeSel] : []);
  }
  async browserTabShow(input) {
    if (!input.pageId) throw new OrcaHubError("invalid-argument", "browser-tab-show requires --page <id>");
    return this.call("browser-tab-show", ["--page", input.pageId, ...input.worktreeSel ? ["--worktree", input.worktreeSel] : []]);
  }
  async browserTabAnnotations(input = {}) {
    const flags = [];
    if (input.pageId) flags.push("--page", input.pageId);
    if (input.worktreeSel) flags.push("--worktree", input.worktreeSel);
    return this.call("browser-tab-annotations", flags);
  }
  // ---- writes (32) — confirm-gated at the tools layer, ledgered in the hub ----
  navTarget(target, flags) {
    return this.call(target, flags);
  }
  async browserClick(input) {
    return this.navTarget("browser-click", [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserDblclick(input) {
    return this.navTarget("browser-dblclick", [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserCheck(input) {
    return this.navTarget("browser-check", [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserUncheck(input) {
    return this.navTarget("browser-uncheck", [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserFill(input) {
    if (input.value === void 0 || input.value === "") throw new OrcaHubError("invalid-argument", "browser-fill requires --value <text>");
    if (input.value.length > 8e3) {
      return this.call("browser-fill", [...this.elem(input, true), "--value-stdin", ...this.expectUrl(input), ...this.ctx(input)], { stdin: input.value });
    }
    return this.navTarget("browser-fill", [...this.elem(input, true), "--value", input.value, ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserClear(input) {
    return this.navTarget("browser-clear", [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserType(input) {
    if (!input.input) throw new OrcaHubError("invalid-argument", "browser-type requires --input <text>");
    return this.navTarget("browser-type", ["--input", input.input, ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserInsertText(input) {
    if (!input.text) throw new OrcaHubError("invalid-argument", "browser-inserttext requires --text <text>");
    return this.navTarget("browser-inserttext", ["--text", input.text, ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserKeypress(input) {
    if (!input.key) throw new OrcaHubError("invalid-argument", "browser-keypress requires --key <name>");
    return this.navTarget("browser-keypress", ["--key", input.key, ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserHover(input) {
    return this.navTarget("browser-hover", [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserFocus(input) {
    return this.navTarget("browser-focus", [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserHighlight(input) {
    if (!input.selector) throw new OrcaHubError("invalid-argument", "browser-highlight requires --selector <ref|css>");
    return this.navTarget("browser-highlight", ["--selector", input.selector, ...this.ctx(input)]);
  }
  async browserSelect(input) {
    if (input.value === void 0 || input.value === "") throw new OrcaHubError("invalid-argument", "browser-select requires --value <value>");
    return this.navTarget("browser-select", [...this.elem(input, true), "--value", input.value, ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserSelectAll(input) {
    return this.navTarget("browser-select-all", [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserDrag(input) {
    if (!input.from || !input.to) throw new OrcaHubError("invalid-argument", "browser-drag requires --from and --to");
    return this.navTarget("browser-drag", ["--from", input.from, "--to", input.to, ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserScroll(input) {
    if (!input.direction) throw new OrcaHubError("invalid-argument", "browser-scroll requires --direction <up|down>");
    enumReject("browser-scroll --direction", input.direction, SCROLL_DIRECTIONS);
    const flags = ["--direction", input.direction];
    if (input.amount !== void 0) flags.push("--amount", String(input.amount));
    return this.navTarget("browser-scroll", [...flags, ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserScrollIntoView(input) {
    return this.navTarget("browser-scrollintoview", [...this.elem(input, true), ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserBack(input = {}) {
    return this.navTarget("browser-back", [...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserForward(input = {}) {
    return this.navTarget("browser-forward", [...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserGoto(input) {
    if (!input.url) throw new OrcaHubError("invalid-argument", "browser-goto requires --url <url>");
    requireHttpUrl("browser-goto --url", input.url);
    return this.navTarget("browser-goto", ["--url", input.url, ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserDownload(input) {
    if (!input.selector) throw new OrcaHubError("invalid-argument", "browser-download requires --selector <ref>");
    if (!input.path) throw new OrcaHubError("invalid-argument", "browser-download requires --path <path>");
    return this.navTarget("browser-download", ["--selector", input.selector, "--path", input.path, ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserUpload(input) {
    if (!input.files) throw new OrcaHubError("invalid-argument", "browser-upload requires --files <path,...>");
    return this.navTarget("browser-upload", [...this.elem(input, true), "--files", input.files, ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserViewport(input) {
    const flags = [];
    if (input.reset === true) {
      if (input.width !== void 0 || input.height !== void 0) {
        throw new OrcaHubError("invalid-argument", "browser-viewport --reset excludes --width/--height (help: (--width <w> --height <h> ... | --reset))");
      }
      flags.push("--reset");
    } else {
      if (input.width === void 0 || input.height === void 0) {
        throw new OrcaHubError("invalid-argument", "browser-viewport requires --width and --height, or reset:true (help: (--width <w> --height <h> | --reset))");
      }
      flags.push("--width", String(input.width), "--height", String(input.height));
      if (input.scale !== void 0) flags.push("--scale", String(input.scale));
      if (input.mobile === true) flags.push("--mobile");
    }
    return this.navTarget("browser-viewport", [...flags, ...this.ctx(input)]);
  }
  async browserSetDevice(input) {
    if (!input.name) throw new OrcaHubError("invalid-argument", "browser-set-device requires --name <device>");
    return this.call("browser-set-device", ["--name", input.name, ...this.ctx(input)]);
  }
  async browserSetMedia(input) {
    const flags = [];
    if (input.colorScheme !== void 0) {
      enumReject("browser-set-media --color-scheme", input.colorScheme, COLOR_SCHEMES);
      flags.push("--color-scheme", input.colorScheme);
    }
    if (input.reducedMotion !== void 0) {
      enumReject("browser-set-media --reduced-motion", input.reducedMotion, REDUCED_MOTION);
      flags.push("--reduced-motion", input.reducedMotion);
    }
    return this.call("browser-set-media", [...flags, ...this.ctx(input)]);
  }
  async browserSetOffline(input) {
    const flags = [];
    if (input.state !== void 0) {
      enumReject("browser-set-offline --state", input.state, OFFLINE_STATES);
      flags.push("--state", input.state);
    }
    return this.call("browser-set-offline", [...flags, ...this.ctx(input)]);
  }
  async browserCaptureStart(input = {}) {
    return this.call("browser-capture-start", input.worktreeSel ? ["--worktree", input.worktreeSel] : []);
  }
  async browserCaptureStop(input = {}) {
    return this.call("browser-capture-stop", input.worktreeSel ? ["--worktree", input.worktreeSel] : []);
  }
  async browserTabCreate(input = {}) {
    const flags = [];
    if (input.url !== void 0) {
      requireHttpUrl("browser-tab-create --url", input.url);
      flags.push("--url", input.url);
    }
    if (input.browserProfile) flags.push("--profile", input.browserProfile);
    if (input.split !== void 0) {
      enumReject("browser-tab-create --split", input.split, TAB_SPLITS);
      flags.push("--split", input.split);
    }
    if (input.headless === true) flags.push("--headless");
    if (input.focus === true) flags.push("--focus");
    if (input.worktreeSel) flags.push("--worktree", input.worktreeSel);
    return this.call("browser-tab-create", flags);
  }
  async browserTabClose(input = {}) {
    const flags = [];
    if (input.index !== void 0) flags.push("--index", String(input.index));
    if (input.worktreeSel) flags.push("--worktree", input.worktreeSel);
    return this.call("browser-tab-close", flags);
  }
  async browserTabSwitch(input = {}) {
    const hasIndex = input.index !== void 0;
    const hasPage = input.pageId !== void 0 && input.pageId !== "";
    if (hasIndex === hasPage) {
      throw new OrcaHubError("invalid-argument", "browser-tab-switch requires exactly one of --index <n> or --page <id> (help: (--index <n> | --page <id>))");
    }
    const flags = hasIndex ? ["--index", String(input.index)] : ["--page", input.pageId];
    if (input.focus === true) flags.push("--focus");
    if (input.worktreeSel) flags.push("--worktree", input.worktreeSel);
    return this.call("browser-tab-switch", flags);
  }
  async browserTabMove(input) {
    if (!input.tabId) throw new OrcaHubError("invalid-argument", "browser-tab-move requires --tab <id>");
    const targetCount = (input.newWindow === true ? 1 : 0) + (input.window !== void 0 ? 1 : 0) + (input.back === true ? 1 : 0);
    if (targetCount !== 1) {
      throw new OrcaHubError("invalid-argument", "browser-tab-move requires exactly one of --new-window | --window <window> | --back");
    }
    const targets = input.newWindow === true ? ["--new-window"] : input.window ? ["--window", input.window] : ["--back"];
    const flags = ["--tab", input.tabId, ...targets];
    if (input.focus === true) flags.push("--focus");
    return this.call("browser-tab-move", flags);
  }
  // ---- W2152 B4-2: second batch (20 commands) ----
  mouseButton(button, allowed) {
    if (button === void 0) return [];
    enumReject("browser mouse --button", button, allowed);
    return ["--button", button];
  }
  async browserTabProfileClone(input) {
    if (!input.browserProfile) throw new OrcaHubError("invalid-argument", "browser-tab-profile-clone requires --profile <id>");
    return this.call("browser-tab-profile-clone", ["clone", "--profile", input.browserProfile, ...input.pageId ? ["--page", input.pageId] : [], ...input.worktreeSel ? ["--worktree", input.worktreeSel] : []]);
  }
  async browserTabProfileDelete(input) {
    if (!input.browserProfile) throw new OrcaHubError("invalid-argument", "browser-tab-profile-delete requires --profile <id>");
    return this.call("browser-tab-profile-delete", ["delete", "--profile", input.browserProfile]);
  }
  async browserMouseClick(input) {
    if (input.x === void 0 || input.y === void 0) throw new OrcaHubError("invalid-argument", "browser-mouse-click requires --x and --y (viewport CSS pixels)");
    return this.call("browser-mouse-click", ["--x", String(input.x), "--y", String(input.y), ...this.mouseButton(input.button, ["left", "right", "middle"]), ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserMouseDown(input) {
    const flags = [];
    if (input.x !== void 0 && input.y !== void 0) flags.push("--x", String(input.x), "--y", String(input.y));
    else if (input.x !== void 0 || input.y !== void 0) throw new OrcaHubError("invalid-argument", "browser-mouse-down takes --x and --y together (or neither)");
    return this.call("browser-mouse-down", [...flags, ...this.mouseButton(input.button, ["left", "right", "middle", "back", "forward"]), ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserMouseMove(input) {
    if (input.x === void 0 || input.y === void 0) throw new OrcaHubError("invalid-argument", "browser-mouse-move requires --x and --y");
    return this.call("browser-mouse-move", ["--x", String(input.x), "--y", String(input.y), ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserMouseUp(input) {
    const flags = [];
    if (input.x !== void 0 && input.y !== void 0) flags.push("--x", String(input.x), "--y", String(input.y));
    else if (input.x !== void 0 || input.y !== void 0) throw new OrcaHubError("invalid-argument", "browser-mouse-up takes --x and --y together (or neither)");
    return this.call("browser-mouse-up", [...flags, ...this.mouseButton(input.button, ["left", "right", "middle", "back", "forward"]), ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserMouseWheel(input) {
    if (input.dy === void 0) throw new OrcaHubError("invalid-argument", "browser-mouse-wheel requires --dy <n>");
    const flags = ["--dy", String(input.dy)];
    if (input.dx !== void 0) flags.push("--dx", String(input.dx));
    return this.call("browser-mouse-wheel", [...flags, ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserFind(input) {
    if (!input.locator) throw new OrcaHubError("invalid-argument", "browser-find requires --locator <type>");
    if (!input.value) throw new OrcaHubError("invalid-argument", "browser-find requires --value <text>");
    if (!input.findAction) throw new OrcaHubError("invalid-argument", "browser-find requires --action <action>");
    return this.call("browser-find", ["--locator", input.locator, "--value", input.value, "--action", input.findAction, ...input.text ? ["--text", input.text] : [], ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserDialogAccept(input) {
    const flags = [];
    if (input.text) flags.push("--text", input.text);
    return this.call("browser-dialog-accept", [...flags, ...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserDialogDismiss(input) {
    return this.call("browser-dialog-dismiss", [...this.expectUrl(input), ...this.ctx(input)]);
  }
  async browserGeolocation(input) {
    if (input.latitude === void 0 || input.longitude === void 0) throw new OrcaHubError("invalid-argument", "browser-geolocation requires --latitude and --longitude");
    const flags = ["--latitude", String(input.latitude), "--longitude", String(input.longitude)];
    if (input.accuracy !== void 0) flags.push("--accuracy", String(input.accuracy));
    return this.call("browser-geolocation", [...flags, ...this.ctx(input)]);
  }
  async browserExtensionList(input = {}) {
    return this.call("browser-extension-list", input.browserProfile ? ["--profile", input.browserProfile] : []);
  }
  async browserExtensionReload(input) {
    const hasId = input.extensionId !== void 0 && input.extensionId !== "";
    const hasPath = input.path !== void 0 && input.path !== "";
    if (hasId === hasPath) throw new OrcaHubError("invalid-argument", "browser-extension-reload requires exactly one of <extension-id> (positional) or --path <folder>");
    return this.call("browser-extension-reload", hasId ? [input.extensionId] : ["--path", input.path]);
  }
  async browserIdentityGet() {
    return this.call("browser-identity-get", ["get"]);
  }
  async clipboardRead(input) {
    for (const [name2, value] of Object.entries({ worktree: input.worktree, pairingCode: input.pairingCode, environment: input.environment })) if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) throw new OrcaHubError("invalid-argument", "clipboard-read " + name2 + " must be a non-empty string");
    const flags = [...input.worktree === void 0 ? [] : ["--worktree", input.worktree], ...this.remoteTargetFlags(input)];
    try {
      return await this.call("clipboard-read", flags);
    } catch {
      throw new OrcaHubError("runtime-error", "clipboard-read failed");
    }
  }
  async storageLocalGet(input) {
    for (const [name2, value] of Object.entries({
      key: input.key,
      worktree: input.worktree,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if (name2 === "key" && value === void 0 || value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "storage-local-get " + name2 + " must be a non-empty string");
      }
    }
    const flags = ["get", "--key", input.key, ...input.worktree === void 0 ? [] : ["--worktree", input.worktree], ...this.remoteTargetFlags(input)];
    try {
      const call = await this.call("storage-local-get", flags);
      return { verb: call.verb, args: call.args, result: { read: true } };
    } catch {
      throw new OrcaHubError("runtime-error", "storage-local-get failed");
    }
  }
  async storageSessionGet(input) {
    for (const [name2, value] of Object.entries({
      key: input.key,
      worktree: input.worktree,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if (name2 === "key" && value === void 0 || value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "storage-session-get " + name2 + " must be a non-empty string");
      }
    }
    const flags = ["get", "--key", input.key, ...input.worktree === void 0 ? [] : ["--worktree", input.worktree], ...this.remoteTargetFlags(input)];
    try {
      const call = await this.call("storage-session-get", flags);
      return { verb: call.verb, args: call.args, result: { read: true } };
    } catch {
      throw new OrcaHubError("runtime-error", "storage-session-get failed");
    }
  }
  async storageSessionSet(input) {
    for (const [name2, value] of Object.entries({
      key: input.key,
      value: input.value,
      worktree: input.worktree,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if ((name2 === "key" || name2 === "value") && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "storage-session-set " + name2 + " must be a non-empty string");
      }
      if (name2 !== "key" && name2 !== "value" && value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "storage-session-set " + name2 + " must be a non-empty string");
      }
    }
    const flags = [
      "set",
      "--key",
      input.key,
      "--value",
      input.value,
      ...input.worktree === void 0 ? [] : ["--worktree", input.worktree],
      ...this.remoteTargetFlags(input)
    ];
    try {
      const call = await this.call("storage-session-set", flags);
      return { verb: call.verb, args: call.args, result: { written: true } };
    } catch {
      throw new OrcaHubError("runtime-error", "storage-session-set failed");
    }
  }
  async storageLocalSet(input) {
    for (const [name2, value] of Object.entries({
      key: input.key,
      value: input.value,
      worktree: input.worktree,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if ((name2 === "key" || name2 === "value") && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "storage-local-set " + name2 + " must be a non-empty string");
      }
      if (name2 !== "key" && name2 !== "value" && value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "storage-local-set " + name2 + " must be a non-empty string");
      }
    }
    const flags = [
      "set",
      "--key",
      input.key,
      "--value",
      input.value,
      ...input.worktree === void 0 ? [] : ["--worktree", input.worktree],
      ...this.remoteTargetFlags(input)
    ];
    try {
      const call = await this.call("storage-local-set", flags);
      return { verb: call.verb, args: call.args, result: { written: true } };
    } catch {
      throw new OrcaHubError("runtime-error", "storage-local-set failed");
    }
  }
  async storageLocalClear(input) {
    for (const [name2, value] of Object.entries(input)) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "storage-local-clear " + name2 + " must be a non-empty string");
      }
    }
    const flags = ["clear", ...input.worktree === void 0 ? [] : ["--worktree", input.worktree], ...this.remoteTargetFlags(input)];
    try {
      const call = await this.call("storage-local-clear", flags);
      return { verb: call.verb, args: call.args, result: { cleared: true } };
    } catch {
      throw new OrcaHubError("runtime-error", "storage-local-clear failed");
    }
  }
  async storageSessionClear(input) {
    for (const [name2, value] of Object.entries(input)) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "storage-session-clear " + name2 + " must be a non-empty string");
      }
    }
    const flags = ["clear", ...input.worktree === void 0 ? [] : ["--worktree", input.worktree], ...this.remoteTargetFlags(input)];
    try {
      const call = await this.call("storage-session-clear", flags);
      return { verb: call.verb, args: call.args, result: { cleared: true } };
    } catch {
      throw new OrcaHubError("runtime-error", "storage-session-clear failed");
    }
  }
  async cookieGet(input) {
    for (const [name2, value] of Object.entries(input)) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "cookie-get " + name2 + " must be a non-empty string");
      }
    }
    const flags = [];
    if (input.url !== void 0) flags.push("--url", input.url);
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    flags.push(...this.remoteTargetFlags(input));
    try {
      return await this.call("cookie-get", flags);
    } catch {
      throw new OrcaHubError("runtime-error", "cookie-get failed");
    }
  }
  async cookieSet(input) {
    for (const [name2, value] of Object.entries({
      name: input.name,
      value: input.value,
      domain: input.domain,
      path: input.path,
      sameSite: input.sameSite,
      worktree: input.worktree,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if ((name2 === "name" || name2 === "value") && value === void 0 || value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "cookie-set " + name2 + " must be a non-empty string");
      }
    }
    for (const name2 of ["secure", "httpOnly"]) {
      if (input[name2] !== void 0 && typeof input[name2] !== "boolean") {
        throw new OrcaHubError("invalid-argument", "cookie-set " + name2 + " must be a boolean");
      }
    }
    if (input.expires !== void 0 && (typeof input.expires !== "number" || !Number.isFinite(input.expires))) {
      throw new OrcaHubError("invalid-argument", "cookie-set expires must be a finite number");
    }
    const flags = ["--name", input.name, "--value", input.value];
    if (input.domain !== void 0) flags.push("--domain", input.domain);
    if (input.path !== void 0) flags.push("--path", input.path);
    if (input.secure === true) flags.push("--secure");
    if (input.httpOnly === true) flags.push("--httpOnly");
    if (input.sameSite !== void 0) flags.push("--sameSite", input.sameSite);
    if (input.expires !== void 0) flags.push("--expires", String(input.expires));
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    flags.push(...this.remoteTargetFlags(input));
    try {
      const call = await this.call("cookie-set", flags);
      return { verb: call.verb, args: call.args, result: { stored: true } };
    } catch {
      throw new OrcaHubError("runtime-error", "cookie-set failed");
    }
  }
  async cookieDelete(input) {
    for (const [name2, value] of Object.entries({
      name: input.name,
      domain: input.domain,
      url: input.url,
      worktree: input.worktree,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if (name2 === "name" && value === void 0 || value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "cookie-delete " + name2 + " must be a non-empty string");
      }
    }
    const flags = ["--name", input.name];
    if (input.domain !== void 0) flags.push("--domain", input.domain);
    if (input.url !== void 0) flags.push("--url", input.url);
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    flags.push(...this.remoteTargetFlags(input));
    try {
      const call = await this.call("cookie-delete", flags);
      return { verb: call.verb, args: call.args, result: { deleted: true } };
    } catch {
      throw new OrcaHubError("runtime-error", "cookie-delete failed");
    }
  }
  async cookieImport(input) {
    if (typeof input.from !== "string" || input.from.trim() === "") {
      throw new OrcaHubError("invalid-argument", "cookie-import from must be a non-empty string");
    }
    const domains = typeof input.domain === "string" ? [input.domain] : input.domain;
    if (!Array.isArray(domains) || domains.length === 0 || domains.some((domain) => typeof domain !== "string" || domain.trim() === "")) {
      throw new OrcaHubError("invalid-argument", "cookie-import requires one or more non-empty domain strings");
    }
    for (const [name2, value] of Object.entries({
      browserProfile: input.browserProfile,
      page: input.page,
      profile: input.profile,
      worktree: input.worktree,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "cookie-import " + name2 + " must be a non-empty string");
      }
    }
    if (input.page !== void 0 && input.profile !== void 0) {
      throw new OrcaHubError("invalid-argument", "cookie-import --page and --profile are mutually exclusive");
    }
    const flags = ["--from", input.from];
    if (input.browserProfile !== void 0) flags.push("--browser-profile", input.browserProfile);
    for (const domain of domains) flags.push("--domain", domain);
    if (input.page !== void 0) flags.push("--page", input.page);
    if (input.profile !== void 0) flags.push("--profile", input.profile);
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    flags.push(...this.remoteTargetFlags(input));
    try {
      const call = await this.call("cookie-import", flags);
      return { verb: call.verb, args: call.args, result: { imported: true } };
    } catch {
      throw new OrcaHubError("runtime-error", "cookie-import failed");
    }
  }
  async cookieRefresh(input) {
    for (const [name2, value] of Object.entries({
      page: input.page,
      profile: input.profile,
      worktree: input.worktree,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "cookie-refresh " + name2 + " must be a non-empty string");
      }
    }
    if (input.page !== void 0 && input.profile !== void 0) {
      throw new OrcaHubError("invalid-argument", "cookie-refresh --page and --profile are mutually exclusive");
    }
    if (input.includeChanged !== void 0 && typeof input.includeChanged !== "boolean") {
      throw new OrcaHubError("invalid-argument", "cookie-refresh includeChanged must be a boolean");
    }
    const flags = [];
    if (input.page !== void 0) flags.push("--page", input.page);
    if (input.profile !== void 0) flags.push("--profile", input.profile);
    if (input.includeChanged === true) flags.push("--include-changed");
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    flags.push(...this.remoteTargetFlags(input));
    try {
      const call = await this.call("cookie-refresh", flags);
      return { verb: call.verb, args: call.args, result: { refreshed: true } };
    } catch {
      throw new OrcaHubError("runtime-error", "cookie-refresh failed");
    }
  }
  async browserIdentitySet(input) {
    if (!input.mode) throw new OrcaHubError("invalid-argument", "browser-identity-set requires --mode <clean|native>");
    enumReject("browser-identity-set --mode", input.mode, ["clean", "native"]);
    return this.call("browser-identity-set", ["set", "--mode", input.mode, ...input.reset === true ? ["--reset"] : []]);
  }
  async interceptEnable(input) {
    for (const [name2, value] of Object.entries(input)) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "intercept-enable " + name2 + " must be a non-empty string");
      }
    }
    const flags = [];
    if (input.patterns !== void 0) flags.push("--patterns", input.patterns);
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    flags.push(...this.remoteTargetFlags(input));
    try {
      return await this.call("intercept-enable", flags);
    } catch {
      throw new OrcaHubError("runtime-error", "intercept-enable failed");
    }
  }
  async interceptDisable(input) {
    for (const [name2, value] of Object.entries(input)) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "intercept-disable " + name2 + " must be a non-empty string");
      }
    }
    const flags = [];
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    flags.push(...this.remoteTargetFlags(input));
    try {
      return await this.call("intercept-disable", flags);
    } catch {
      throw new OrcaHubError("runtime-error", "intercept-disable failed");
    }
  }
  async interceptList(input) {
    for (const [name2, value] of Object.entries(input)) if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) throw new OrcaHubError("invalid-argument", "intercept-list " + name2 + " must be a non-empty string");
    const flags = input.worktree === void 0 ? [] : ["--worktree", input.worktree];
    flags.push(...this.remoteTargetFlags(input));
    try {
      const call = await this.call("intercept-list", flags);
      return { ...call, result: redactInterceptListResult(call.result) };
    } catch {
      throw new OrcaHubError("runtime-error", "intercept-list failed");
    }
  }
  async network(input) {
    if (input.limit !== void 0 && (typeof input.limit !== "number" || !Number.isInteger(input.limit) || input.limit <= 0)) throw new OrcaHubError("invalid-argument", "network limit must be a positive integer");
    for (const [name2, value] of Object.entries({ worktree: input.worktree, pairingCode: input.pairingCode, environment: input.environment })) if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) throw new OrcaHubError("invalid-argument", "network " + name2 + " must be a non-empty string");
    const flags = [];
    if (input.limit !== void 0) flags.push("--limit", String(input.limit));
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    flags.push(...this.remoteTargetFlags(input));
    try {
      const call = await this.call("network", flags);
      return { ...call, result: redactInterceptListResult(call.result) };
    } catch {
      throw new OrcaHubError("runtime-error", "network failed");
    }
  }
  async setHeaders(input) {
    if (typeof input.headers !== "string" || input.headers.trim() === "") throw new OrcaHubError("invalid-argument", "set-headers headers must be a non-empty string");
    try {
      JSON.parse(input.headers);
    } catch {
      throw new OrcaHubError("invalid-argument", "set-headers headers must be valid JSON");
    }
    for (const [name2, value] of Object.entries({ worktree: input.worktree, pairingCode: input.pairingCode, environment: input.environment })) if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) throw new OrcaHubError("invalid-argument", "set-headers " + name2 + " must be a non-empty string");
    const flags = ["--headers", input.headers];
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    flags.push(...this.remoteTargetFlags(input));
    try {
      const call = await this.call("set-headers", flags);
      return { verb: call.verb, args: call.args, result: { set: true } };
    } catch {
      throw new OrcaHubError("runtime-error", "set-headers failed");
    }
  }
  async setCredentials(input) {
    for (const [name2, value] of Object.entries({ user: input.user, pass: input.pass, worktree: input.worktree, pairingCode: input.pairingCode, environment: input.environment })) {
      if ((name2 === "user" || name2 === "pass") && value === void 0 || value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "set-credentials " + name2 + " must be a non-empty string");
      }
    }
    const flags = ["--user", input.user, "--pass", input.pass];
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    flags.push(...this.remoteTargetFlags(input));
    try {
      const call = await this.call("set-credentials", flags);
      return { verb: call.verb, args: call.args, result: { stored: true } };
    } catch {
      throw new OrcaHubError("runtime-error", "set-credentials failed");
    }
  }
};

// src/orca-adapter-computer.ts
var SCREENSHOT_FORMATS2 = ["png", "jpeg"];
var SCROLL_DIRECTIONS2 = ["up", "down", "left", "right"];
function enumReject2(field, value, allowed) {
  if (!allowed.includes(value)) {
    throw new OrcaHubError("invalid-argument", field + " must be one of " + allowed.join("|"));
  }
}
function winFlags(input) {
  const hasId = input.windowId !== void 0 && input.windowId !== "";
  const hasIdx = input.windowIndex !== void 0;
  if (hasId && hasIdx) throw new OrcaHubError("invalid-argument", "pass --window-id or --window-index, not both (help: [--window-id <id> | --window-index <n>])");
  if (hasId) return ["--window-id", input.windowId];
  if (hasIdx) return ["--window-index", String(input.windowIndex)];
  return [];
}
function scopeFlags(input) {
  const hasWt = input.worktreeSel !== void 0 && input.worktreeSel !== "";
  const hasSession = input.session !== void 0 && input.session !== "";
  if (hasWt && hasSession) throw new OrcaHubError("invalid-argument", "pass --worktree or --session, not both (help: [--worktree <selector> | --session <id>])");
  if (hasWt) return ["--worktree", input.worktreeSel];
  if (hasSession) return ["--session", input.session];
  return [];
}
function requireApp(app) {
  if (!app) throw new OrcaHubError("invalid-argument", "computer action requires --app <name|bundle|pid:N>");
  return app;
}
function shotFlags(input) {
  const flags = [];
  if (input.restoreWindow === true) flags.push("--restore-window");
  if (input.noScreenshot === true) flags.push("--no-screenshot");
  if (input.screenshotFormat !== void 0) {
    enumReject2("computer --screenshot-format", input.screenshotFormat, SCREENSHOT_FORMATS2);
    flags.push("--screenshot-format", input.screenshotFormat);
  }
  if (input.screenshotScale !== void 0) flags.push("--screenshot-scale", String(input.screenshotScale));
  if (input.screenshotMaxEdge !== void 0) flags.push("--screenshot-max-edge", String(input.screenshotMaxEdge));
  return flags;
}
var OrcaAdapterComputer = class extends OrcaAdapterBrowser {
  // ---- reads (5, no ledger) ----
  async computerCapabilities() {
    return this.call("computer-capabilities", []);
  }
  async computerListApps() {
    return this.call("computer-list-apps", []);
  }
  async computerListWindows(input) {
    return this.call("computer-list-windows", ["--app", requireApp(input.app)]);
  }
  async computerGetAppState(input) {
    const flags = ["--app", requireApp(input.app), ...winFlags(input), ...scopeFlags(input)];
    if (input.elementIndex !== void 0) flags.push("--element-index", String(input.elementIndex));
    if (input.query) flags.push("--query", input.query);
    if (input.maxElements !== void 0) flags.push("--max-elements", String(input.maxElements));
    return this.call("computer-get-app-state", [...flags, ...shotFlags(input)]);
  }
  async computerWait(input) {
    const conditions = [input.text, input.enabled, input.windowTitle].filter((c) => c !== void 0 && c !== "");
    if (conditions.length !== 1) {
      throw new OrcaHubError("invalid-argument", "computer-wait requires exactly one of --text <text> | --enabled <text> | --window-title <text>");
    }
    const flags = ["--app", requireApp(input.app)];
    if (input.text) flags.push("--text", input.text);
    else if (input.enabled) flags.push("--enabled", input.enabled);
    else flags.push("--window-title", input.windowTitle);
    if (input.timeoutMs !== void 0) flags.push("--timeout", String(input.timeoutMs));
    return this.call("computer-wait", [...flags, ...winFlags(input), ...scopeFlags(input)]);
  }
  // ---- writes (10, confirm-gated at tools, ledgered in hub) ----
  async computerLaunchApp(input) {
    const raw = requireApp(input.app);
    if (!/^[\p{L}\p{N} .\-_+&]+$/u.test(raw)) {
      throw new OrcaHubError("invalid-argument", "computer-launch-app accepts app names made of letters, digits, spaces and .-_+& only \u2014 control/format/invisible characters and path syntax (slashes, drive prefixes, ADS like cmd.exe::$DATA) are refused; launch by name or bundle id instead");
    }
    if (/[\u115F\u1160-\u11FF\uD7B0-\uD7FF\u3164\uFFA0]/.test(raw)) {
      throw new OrcaHubError("invalid-argument", "computer-launch-app refuses values containing Hangul filler/jamo characters (U+115F/U+1160-11FF/U+D7B0-D7FF/U+3164/U+FFA0) \u2014 launch an app by name or bundle id instead");
    }
    const app = raw.trim();
    if (app.endsWith(".")) {
      throw new OrcaHubError("invalid-argument", 'computer-launch-app refuses values ending with "." (cmd.exe. style evasion) \u2014 launch an app by name or bundle id instead');
    }
    if (/\.(exe|bat|cmd|com|ps1|psm1|scr|vbs|msi|hta|cpl|msc|wsf|jar|lnk|py|pyw|js|jse|sct|reg|msp)$/i.test(app)) {
      throw new OrcaHubError("invalid-argument", "computer-launch-app refuses bare executable file names (cmd.exe, powershell.exe, evil.lnk, script.py, ...) \u2014 launch an app by name or bundle id instead");
    }
    const flags = [app];
    if (input.activate === true) flags.push("--activate");
    return this.call("computer-launch-app", flags);
  }
  /** (--element-index <n> | --x <x> --y <y>) — exclusive, per help. */
  clickTarget(input) {
    const hasEl = input.elementIndex !== void 0;
    const hasXY = input.x !== void 0 && input.y !== void 0;
    if (hasEl === hasXY) {
      throw new OrcaHubError("invalid-argument", "computer click/scroll requires exactly one of --element-index <n> or --x <x> --y <y>");
    }
    if (input.x !== void 0 && input.y === void 0) throw new OrcaHubError("invalid-argument", "coordinates need --x and --y together");
    return hasEl ? ["--element-index", String(input.elementIndex)] : ["--x", String(input.x), "--y", String(input.y)];
  }
  async computerClick(input) {
    const flags = ["--app", requireApp(input.app), ...this.clickTarget(input)];
    if (input.clickCount !== void 0) flags.push("--click-count", String(input.clickCount));
    if (input.button !== void 0) {
      enumReject2("computer click --mouse-button", input.button, ["left", "right", "middle"]);
      flags.push("--mouse-button", input.button);
    }
    if (input.modifiers) flags.push("--modifiers", input.modifiers);
    if (input.fullTree === true) flags.push("--full-tree");
    return this.call("computer-click", [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)]);
  }
  /** (--text <text> | --text-stdin) — W2133 rule: only swap the flag when stdin is actually sent. */
  computerTextFlags(text, field) {
    if (!text) throw new OrcaHubError("invalid-argument", field + " requires --text <text>");
    if (text.length > 8e3) return { flags: ["--text-stdin"], stdin: text };
    return { flags: ["--text", text] };
  }
  valueFlags(value) {
    if (!value) throw new OrcaHubError("invalid-argument", "computer-set-value requires --value <text>");
    if (value.length > 8e3) return { flags: ["--value-stdin"], stdin: value };
    return { flags: ["--value", value] };
  }
  async computerTypeText(input) {
    const { flags: tf, stdin } = this.computerTextFlags(input.text, "computer-type-text");
    const flags = ["--app", requireApp(input.app), ...tf];
    if (input.elementIndex !== void 0) flags.push("--element-index", String(input.elementIndex));
    if (input.fullTree === true) flags.push("--full-tree");
    return this.call("computer-type-text", [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)], stdin !== void 0 ? { stdin } : {});
  }
  async computerPasteText(input) {
    const { flags: tf, stdin } = this.computerTextFlags(input.text, "computer-paste-text");
    const flags = ["--app", requireApp(input.app), ...tf];
    if (input.fullTree === true) flags.push("--full-tree");
    return this.call("computer-paste-text", [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)], stdin !== void 0 ? { stdin } : {});
  }
  async computerHotkey(input) {
    if (!input.key) throw new OrcaHubError("invalid-argument", "computer-hotkey requires --key <key-combo>");
    const flags = ["--app", requireApp(input.app), "--key", input.key];
    if (input.fullTree === true) flags.push("--full-tree");
    return this.call("computer-hotkey", [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)]);
  }
  async computerPressKey(input) {
    if (!input.key) throw new OrcaHubError("invalid-argument", "computer-press-key requires --key <key>");
    const flags = ["--app", requireApp(input.app), "--key", input.key];
    if (input.fullTree === true) flags.push("--full-tree");
    return this.call("computer-press-key", [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)]);
  }
  async computerSetValue(input) {
    if (input.elementIndex === void 0) throw new OrcaHubError("invalid-argument", "computer-set-value requires --element-index <n>");
    const { flags: vf, stdin } = this.valueFlags(input.value);
    const flags = ["--app", requireApp(input.app), "--element-index", String(input.elementIndex), ...vf];
    if (input.fullTree === true) flags.push("--full-tree");
    return this.call("computer-set-value", [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)], stdin !== void 0 ? { stdin } : {});
  }
  async computerPerformSecondaryAction(input) {
    if (input.elementIndex === void 0) throw new OrcaHubError("invalid-argument", "computer-perform-secondary-action requires --element-index <n>");
    if (!input.action) throw new OrcaHubError("invalid-argument", "computer-perform-secondary-action requires --action <name>");
    const flags = ["--app", requireApp(input.app), "--element-index", String(input.elementIndex), "--action", input.action];
    if (input.fullTree === true) flags.push("--full-tree");
    return this.call("computer-perform-secondary-action", [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)]);
  }
  /** (--from-element-index <n> --to-element-index <n> | --from-x --from-y --to-x --to-y) — exclusive forms. */
  dragFlags(input) {
    const hasEl = input.fromElementIndex !== void 0 || input.toElementIndex !== void 0;
    const hasXY = input.fromX !== void 0 || input.fromY !== void 0 || input.toX !== void 0 || input.toY !== void 0;
    if (hasEl && hasXY) throw new OrcaHubError("invalid-argument", "computer-drag takes element indices or coordinates, not both");
    if (hasEl) {
      if (input.fromElementIndex === void 0 || input.toElementIndex === void 0) {
        throw new OrcaHubError("invalid-argument", "computer-drag element form needs --from-element-index and --to-element-index together");
      }
      return ["--from-element-index", String(input.fromElementIndex), "--to-element-index", String(input.toElementIndex)];
    }
    if (input.fromX === void 0 || input.fromY === void 0 || input.toX === void 0 || input.toY === void 0) {
      throw new OrcaHubError("invalid-argument", "computer-drag coordinate form needs --from-x --from-y --to-x --to-y together");
    }
    return ["--from-x", String(input.fromX), "--from-y", String(input.fromY), "--to-x", String(input.toX), "--to-y", String(input.toY)];
  }
  async computerDrag(input) {
    const flags = ["--app", requireApp(input.app), ...this.dragFlags(input)];
    if (input.fullTree === true) flags.push("--full-tree");
    return this.call("computer-drag", [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)]);
  }
  async computerScroll(input) {
    if (!input.direction) throw new OrcaHubError("invalid-argument", "computer-scroll requires --direction <up|down|left|right>");
    enumReject2("computer-scroll --direction", input.direction, SCROLL_DIRECTIONS2);
    const flags = ["--app", requireApp(input.app), ...this.clickTarget(input), "--direction", input.direction];
    if (input.pages !== void 0) flags.push("--pages", String(input.pages));
    if (input.fullTree === true) flags.push("--full-tree");
    return this.call("computer-scroll", [...flags, ...winFlags(input), ...scopeFlags(input), ...shotFlags(input)]);
  }
  async computerPermissions(input) {
    if (input.id !== void 0 && input.id !== "accessibility" && input.id !== "screenshots") {
      throw new OrcaHubError("invalid-argument", "computer-permissions id must be accessibility or screenshots");
    }
    const flags = input.id === void 0 ? [] : ["--id", input.id];
    flags.push(...this.remoteTargetFlags(input));
    return this.call("computer-permissions", flags);
  }
};

// src/orca-adapter-t3d-plugin.ts
import { spawn as nodeSpawn2 } from "node:child_process";
var OrcaAdapterT3dPlugin = class extends OrcaAdapterComputer {
  async pluginInstall(input) {
    if (typeof input.source !== "string" || input.source.trim() === "") {
      throw new OrcaHubError("invalid-argument", "plugin-install source must be a non-empty string");
    }
    for (const [key, value] of Object.entries({
      ref: input.ref,
      catalog: input.catalog,
      approve: input.approve,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `plugin-install ${key} must be a non-empty string`);
      }
    }
    const flags = [input.source];
    if (input.ref !== void 0) flags.push("--ref", input.ref);
    if (input.catalog !== void 0) flags.push("--catalog", input.catalog);
    if (input.approve !== void 0) flags.push("--approve", input.approve);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("plugin-install", flags);
  }
  async pluginEnable(input) {
    if (typeof input.plugin !== "string" || input.plugin.trim() === "") {
      throw new OrcaHubError("invalid-argument", "plugin-enable plugin must be a non-empty string");
    }
    for (const [key, value] of Object.entries({
      approve: input.approve,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `plugin-enable ${key} must be a non-empty string`);
      }
    }
    const flags = [input.plugin];
    if (input.approve !== void 0) flags.push("--approve", input.approve);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("plugin-enable", flags);
  }
  async pluginDisable(input) {
    if (typeof input.plugin !== "string" || input.plugin.trim() === "") {
      throw new OrcaHubError("invalid-argument", "plugin-disable plugin must be a non-empty string");
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `plugin-disable ${key} must be a non-empty string`);
      }
    }
    const flags = [input.plugin, ...this.remoteTargetFlags(input)];
    return this.call("plugin-disable", flags);
  }
  async pluginUninstall(input) {
    if (typeof input.plugin !== "string" || input.plugin.trim() === "") {
      throw new OrcaHubError("invalid-argument", "plugin-uninstall plugin must be a non-empty string");
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `plugin-uninstall ${key} must be a non-empty string`);
      }
    }
    const flags = [input.plugin, ...this.remoteTargetFlags(input)];
    return this.call("plugin-uninstall", flags);
  }
  async pluginUpdate(input) {
    if (input.all !== void 0 && typeof input.all !== "boolean") {
      throw new OrcaHubError("invalid-argument", "plugin-update all must be a boolean");
    }
    if (input.plugin !== void 0 && (typeof input.plugin !== "string" || input.plugin.trim() === "")) {
      throw new OrcaHubError("invalid-argument", "plugin-update plugin must be a non-empty string");
    }
    if (input.plugin !== void 0 && input.all !== void 0) {
      throw new OrcaHubError("invalid-argument", "plugin-update accepts exactly one of plugin or all:true");
    }
    if (input.plugin === void 0 && input.all !== true) {
      throw new OrcaHubError("invalid-argument", "plugin-update requires exactly one of plugin or all:true");
    }
    for (const [key, value] of Object.entries({
      approve: input.approve,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `plugin-update ${key} must be a non-empty string`);
      }
    }
    const flags = [input.plugin !== void 0 ? input.plugin : "--all"];
    if (input.approve !== void 0) flags.push("--approve", input.approve);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("plugin-update", flags);
  }
  async pluginSystemOn(input) {
    if (input === null || typeof input !== "object" || Array.isArray(input)) {
      throw new OrcaHubError("invalid-argument", "plugin-system-on requires an object of remote selectors");
    }
    for (const key of Object.keys(input)) {
      if (key !== "pairingCode" && key !== "environment") {
        throw new OrcaHubError("invalid-argument", `plugin-system-on does not accept ${key}`);
      }
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `plugin-system-on ${key} must be a non-empty string`);
      }
    }
    return this.call("plugin-system-on", ["on", ...this.remoteTargetFlags(input)]);
  }
  async pluginSystemOff(input) {
    if (input === null || typeof input !== "object" || Array.isArray(input)) {
      throw new OrcaHubError("invalid-argument", "plugin-system-off requires an object of remote selectors");
    }
    for (const key of Object.keys(input)) {
      if (key !== "pairingCode" && key !== "environment") {
        throw new OrcaHubError("invalid-argument", "plugin-system-off does not accept " + key);
      }
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "plugin-system-off " + key + " must be a non-empty string");
      }
    }
    return this.call("plugin-system-off", ["off", ...this.remoteTargetFlags(input)]);
  }
  async pluginCatalogAdd(input) {
    if (typeof input.source !== "string" || input.source.trim() === "") {
      throw new OrcaHubError("invalid-argument", "plugin-catalog-add source must be a non-empty string");
    }
    const strings = {
      ref: input.ref,
      approve: input.approve,
      pairingCode: input.pairingCode,
      environment: input.environment
    };
    for (const [key, value] of Object.entries(strings)) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `plugin-catalog-add ${key} must be a non-empty string`);
      }
    }
    const flags = ["add", input.source];
    if (input.ref !== void 0) flags.push("--ref", input.ref);
    if (input.approve !== void 0) flags.push("--approve", input.approve);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("plugin-catalog-add", flags);
  }
  async pluginCatalogRm(input) {
    if (typeof input.catalog !== "string" || input.catalog.trim() === "") {
      throw new OrcaHubError("invalid-argument", "plugin-catalog-rm catalog must be a non-empty string");
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `plugin-catalog-rm ${key} must be a non-empty string`);
      }
    }
    const flags = ["rm", input.catalog, ...this.remoteTargetFlags(input)];
    return this.call("plugin-catalog-rm", flags);
  }
  async pluginCheck(input) {
    if (input.dir !== void 0 && (typeof input.dir !== "string" || input.dir.trim() === "")) {
      throw new OrcaHubError("invalid-argument", "plugin-check dir must be a non-empty string when provided");
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `plugin-check ${key} must be a non-empty string`);
      }
    }
    const flags = [...input.dir !== void 0 ? [input.dir] : [], ...this.remoteTargetFlags(input)];
    return this.call("plugin-check", flags);
  }
  async pluginTest(input) {
    if (input.dir !== void 0 && (typeof input.dir !== "string" || input.dir.trim() === "")) {
      throw new OrcaHubError("invalid-argument", "plugin-test dir must be a non-empty string when provided");
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `plugin-test ${key} must be a non-empty string`);
      }
    }
    const flags = [...input.dir !== void 0 ? [input.dir] : [], ...this.remoteTargetFlags(input)];
    return this.call("plugin-test", flags);
  }
  async pluginDevEmit(input) {
    for (const [key, value] of Object.entries({ target: input.target, event: input.event })) {
      if (typeof value !== "string" || value.trim() === "") {
        throw new OrcaHubError("invalid-argument", `plugin-dev-emit ${key} must be a non-empty string`);
      }
    }
    if (input.data !== void 0) {
      if (typeof input.data !== "string") {
        throw new OrcaHubError("invalid-argument", "plugin-dev-emit data must be a valid JSON string");
      }
      try {
        JSON.parse(input.data);
      } catch {
        throw new OrcaHubError("invalid-argument", "plugin-dev-emit data must be a valid JSON string");
      }
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `plugin-dev-emit ${key} must be a non-empty string`);
      }
    }
    const flags = ["emit", input.target, input.event];
    if (input.data !== void 0) flags.push("--data", input.data);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("plugin-dev-emit", flags);
  }
  async pluginDevHook(input) {
    for (const [key, value] of Object.entries({ target: input.target, hook: input.hook })) {
      if (typeof value !== "string" || value.trim() === "") {
        throw new OrcaHubError("invalid-argument", "plugin-dev-hook target and hook must be non-empty strings");
      }
    }
    if (typeof input.data !== "string") {
      throw new OrcaHubError("invalid-argument", "plugin-dev-hook data must be a valid JSON string");
    }
    try {
      JSON.parse(input.data);
    } catch {
      throw new OrcaHubError("invalid-argument", "plugin-dev-hook data must be a valid JSON string");
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "plugin-dev-hook remote selectors must be non-empty strings");
      }
    }
    const flags = ["hook", input.target, input.hook, "--data", input.data, ...this.remoteTargetFlags(input)];
    return this.call("plugin-dev-hook", flags);
  }
  async pluginDevLoad(input) {
    if (typeof input.dir !== "string" || input.dir.trim() === "") {
      throw new OrcaHubError("invalid-argument", "plugin-dev-load dir must be a non-empty string");
    }
    for (const [key, value] of Object.entries({ approve: input.approve })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `plugin-dev-load ${key} must be a non-empty string`);
      }
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `plugin-dev-load ${key} must be a non-empty string`);
      }
    }
    const flags = ["load", input.dir];
    if (input.approve !== void 0) flags.push("--approve", input.approve);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("plugin-dev-load", flags);
  }
  async pluginDevReload(input) {
    for (const [key, value] of Object.entries({
      dir: input.dir,
      approve: input.approve,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `plugin-dev-reload ${key} must be a non-empty string when provided`);
      }
    }
    const flags = ["reload", ...input.dir !== void 0 ? [input.dir] : []];
    if (input.approve !== void 0) flags.push("--approve", input.approve);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("plugin-dev-reload", flags);
  }
  async pluginDevRequest(input) {
    for (const [key, value] of Object.entries({ target: input.target, name: input.name })) {
      if (typeof value !== "string" || value.trim() === "") {
        throw new OrcaHubError("invalid-argument", `plugin-dev-request ${key} must be a non-empty string`);
      }
    }
    for (const [key, value] of Object.entries({
      panel: input.panel,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `plugin-dev-request ${key} must be a non-empty string`);
      }
    }
    if (input.data !== void 0) {
      if (typeof input.data !== "string") {
        throw new OrcaHubError("invalid-argument", "plugin-dev-request data must be a valid JSON string");
      }
      try {
        JSON.parse(input.data);
      } catch {
        throw new OrcaHubError("invalid-argument", "plugin-dev-request data must be a valid JSON string");
      }
    }
    if (input.timeoutMs !== void 0 && (!Number.isInteger(input.timeoutMs) || input.timeoutMs < 1 || input.timeoutMs > 12e4)) {
      throw new OrcaHubError("invalid-argument", "plugin-dev-request timeoutMs must be an integer from 1 to 120000");
    }
    const flags = ["request", input.target, input.name];
    if (input.data !== void 0) flags.push("--data", input.data);
    if (input.panel !== void 0) flags.push("--panel", input.panel);
    if (input.timeoutMs !== void 0) flags.push("--timeout-ms", String(input.timeoutMs));
    flags.push(...this.remoteTargetFlags(input));
    return this.call("plugin-dev-request", flags);
  }
  async pluginDevUnload(input) {
    if (typeof input.target !== "string" || input.target.trim() === "") {
      throw new OrcaHubError("invalid-argument", "plugin-dev-unload target must be a non-empty string");
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `plugin-dev-unload ${key} must be a non-empty string`);
      }
    }
    const flags = ["unload", input.target, ...this.remoteTargetFlags(input)];
    return this.call("plugin-dev-unload", flags);
  }
  async pluginDevWatch(input) {
    if (typeof input.dir !== "string" || input.dir.trim() === "") {
      throw new OrcaHubError("invalid-argument", "plugin-dev-watch dir must be a non-empty string");
    }
    for (const [key, value] of Object.entries({
      approve: input.approve,
      shot: input.shot,
      shotPanel: input.shotPanel,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "plugin-dev-watch " + key + " must be a non-empty string");
      }
    }
    if (input.check !== void 0 && typeof input.check !== "boolean") {
      throw new OrcaHubError("invalid-argument", "plugin-dev-watch check must be a boolean");
    }
    const flags = ["watch", input.dir];
    if (input.approve !== void 0) flags.push("--approve", input.approve);
    if (input.check === true) flags.push("--check");
    if (input.shot !== void 0) flags.push("--shot", input.shot);
    if (input.shotPanel !== void 0) flags.push("--shot-panel", input.shotPanel);
    flags.push(...this.remoteTargetFlags(input));
    const args = this.buildArgs("plugin-dev-watch", flags);
    if (this.options.dryRun === true) return { verb: "plugin-dev-watch", args, result: { dryRun: true } };
    const binary = resolveOrcaBinary(this.options);
    const env = { ...process.env, ...this.options.env };
    const cwd = this.options.cwd ?? (this.options.env?.ORCA_CWD?.trim() || process.cwd());
    const runner = this.options.detachedSpawn ?? nodeSpawn2;
    return new Promise((resolve, reject) => {
      let child;
      try {
        child = runner(binary, args.slice(1), { detached: true, stdio: "ignore", windowsHide: true, cwd, env });
      } catch (error) {
        reject(new OrcaHubError("spawn-failed", "Orca plugin dev watch failed to start: " + (error instanceof Error ? error.message : String(error))));
        return;
      }
      child.once("error", (error) => {
        reject(new OrcaHubError("spawn-failed", "Orca plugin dev watch failed to start: " + error.message));
      });
      child.once("spawn", () => {
        try {
          child.unref();
          resolve({ verb: "plugin-dev-watch", args, result: { started: true, pid: child.pid ?? null } });
        } catch (error) {
          reject(new OrcaHubError("spawn-failed", "Orca plugin dev watch failed to detach: " + (error instanceof Error ? error.message : String(error))));
        }
      });
    });
  }
};

// src/orca-adapter-t3d.ts
var OrcaAdapterT3d = class extends OrcaAdapterT3dPlugin {
  async skillsUpdate(input) {
    const skills = input.skill === void 0 ? [] : typeof input.skill === "string" ? [input.skill] : input.skill;
    if (!Array.isArray(skills) || ![...skills].every((skill) => typeof skill === "string" && skill.trim() !== "")) {
      throw new OrcaHubError("invalid-argument", "skills-update skill must be a non-empty string or an array of non-empty strings");
    }
    for (const [key, value] of Object.entries({ agent: input.agent, pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "skills-update " + key + " must be a non-empty string");
      }
    }
    for (const [key, value] of Object.entries({ all: input.all, local: input.local, force: input.force, dryRun: input.dryRun })) {
      if (value !== void 0 && typeof value !== "boolean") {
        throw new OrcaHubError("invalid-argument", "skills-update " + key + " must be a boolean");
      }
    }
    const flags = [];
    for (const skill of skills) flags.push("--skill", skill);
    if (input.all === true) flags.push("--all");
    if (input.agent !== void 0) flags.push("--agent", input.agent);
    if (input.local === true) flags.push("--local");
    if (input.force === true) flags.push("--force");
    if (input.dryRun === true) flags.push("--dry-run");
    flags.push(...this.remoteTargetFlags(input));
    return this.call("skills-update", flags);
  }
  async skillsInstall(input) {
    const skills = input.skill === void 0 ? [] : typeof input.skill === "string" ? [input.skill] : input.skill;
    if (!Array.isArray(skills) || ![...skills].every((skill) => typeof skill === "string" && skill.trim() !== "")) {
      throw new OrcaHubError("invalid-argument", "skills-install skill must be a non-empty string or an array of non-empty strings");
    }
    for (const [key, value] of Object.entries({ agent: input.agent, pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `skills-install ${key} must be a non-empty string`);
      }
    }
    for (const [key, value] of Object.entries({ all: input.all, local: input.local, force: input.force, dryRun: input.dryRun })) {
      if (value !== void 0 && typeof value !== "boolean") {
        throw new OrcaHubError("invalid-argument", `skills-install ${key} must be a boolean`);
      }
    }
    const flags = [];
    for (const skill of skills) flags.push("--skill", skill);
    if (input.all === true) flags.push("--all");
    if (input.agent !== void 0) flags.push("--agent", input.agent);
    if (input.local === true) flags.push("--local");
    if (input.force === true) flags.push("--force");
    if (input.dryRun === true) flags.push("--dry-run");
    flags.push(...this.remoteTargetFlags(input));
    return this.call("skills-install", flags);
  }
  async automationsCreate(input) {
    const required = { name: input.name, prompt: input.prompt };
    for (const [key, value] of Object.entries(required)) {
      if (typeof value !== "string" || value.trim() === "") {
        throw new OrcaHubError("invalid-argument", `automations-create ${key} must be a non-empty string`);
      }
    }
    const strings = {
      trigger: input.trigger,
      schedule: input.schedule,
      time: input.time,
      timezone: input.timezone,
      by: input.by,
      provider: input.provider,
      bot: input.bot,
      agent: input.agent,
      model: input.model,
      effort: input.effort,
      runsIn: input.runsIn,
      resultsTo: input.resultsTo,
      precheck: input.precheck,
      repo: input.repo,
      workspace: input.workspace,
      project: input.project,
      host: input.host,
      projectHostSetup: input.projectHostSetup,
      sourceContext: input.sourceContext,
      workspaceMode: input.workspaceMode,
      baseBranch: input.baseBranch,
      setup: input.setup,
      pairingCode: input.pairingCode,
      environment: input.environment
    };
    for (const [key, value] of Object.entries(strings)) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `automations-create ${key} must be a non-empty string`);
      }
    }
    if (input.extraAgentArgs !== void 0 && typeof input.extraAgentArgs !== "string") {
      throw new OrcaHubError("invalid-argument", "automations-create extraAgentArgs must be a string");
    }
    if (input.provider === void 0 && input.bot === void 0) {
      throw new OrcaHubError("invalid-argument", "automations-create requires provider or bot");
    }
    const eventValues = input.events === void 0 ? [] : typeof input.events === "string" ? [input.events] : input.events;
    if (input.events !== void 0 && (!Array.isArray(eventValues) || eventValues.length === 0 || eventValues.some((event) => typeof event !== "string" || event.trim() === ""))) {
      throw new OrcaHubError("invalid-argument", "automations-create events must be a string or a non-empty array of non-empty strings");
    }
    const numbers = { day: input.day, item: input.item, precheckTimeout: input.precheckTimeout, missedRunGraceMinutes: input.missedRunGraceMinutes };
    for (const [key, value] of Object.entries(numbers)) {
      if (value !== void 0 && (typeof value !== "number" || !Number.isInteger(value))) {
        throw new OrcaHubError("invalid-argument", `automations-create ${key} must be an integer`);
      }
    }
    if (input.day !== void 0 && (input.day < 0 || input.day > 6)) throw new OrcaHubError("invalid-argument", "automations-create day must be an integer from 0 to 6");
    if (input.item !== void 0 && input.item < 1) throw new OrcaHubError("invalid-argument", "automations-create item must be an integer >= 1");
    if (input.precheckTimeout !== void 0 && input.precheckTimeout < 1) throw new OrcaHubError("invalid-argument", "automations-create precheckTimeout must be an integer >= 1");
    if (input.missedRunGraceMinutes !== void 0 && input.missedRunGraceMinutes < 0) throw new OrcaHubError("invalid-argument", "automations-create missedRunGraceMinutes must be an integer >= 0");
    for (const [key, value] of Object.entries({ once: input.once, enable: input.enable, disable: input.disable, reuseSession: input.reuseSession, freshSession: input.freshSession })) {
      if (value !== void 0 && typeof value !== "boolean") throw new OrcaHubError("invalid-argument", `automations-create ${key} must be a boolean`);
    }
    if (input.workspaceMode !== void 0 && input.workspaceMode !== "existing" && input.workspaceMode !== "new-per-run") {
      throw new OrcaHubError("invalid-argument", "automations-create workspaceMode must be existing or new-per-run");
    }
    if (input.setup !== void 0 && input.setup !== "run" && input.setup !== "skip" && input.setup !== "inherit") {
      throw new OrcaHubError("invalid-argument", "automations-create setup must be run, skip, or inherit");
    }
    if (input.trigger === void 0 && input.schedule === void 0 && eventValues.length === 0 && input.once !== true) {
      throw new OrcaHubError("invalid-argument", "automations-create requires trigger, schedule, events, or once");
    }
    const flags = ["--name", input.name, "--prompt", input.prompt];
    if (input.trigger !== void 0) flags.push("--trigger", input.trigger);
    if (input.schedule !== void 0) flags.push("--schedule", input.schedule);
    if (input.time !== void 0) flags.push("--time", input.time);
    if (input.day !== void 0) flags.push("--day", String(input.day));
    if (input.timezone !== void 0) flags.push("--timezone", input.timezone);
    for (const event of eventValues) flags.push("--on", event);
    if (input.once === true) flags.push("--once");
    if (input.by !== void 0) flags.push("--by", input.by);
    if (input.provider !== void 0) flags.push("--provider", input.provider);
    if (input.extraAgentArgs !== void 0) flags.push("--extra-agent-args=" + input.extraAgentArgs);
    if (input.bot !== void 0) flags.push("--bot", input.bot);
    if (input.agent !== void 0) flags.push("--agent", input.agent);
    if (input.model !== void 0) flags.push("--model", input.model);
    if (input.effort !== void 0) flags.push("--effort", input.effort);
    if (input.runsIn !== void 0) flags.push("--runs-in", input.runsIn);
    if (input.resultsTo !== void 0) flags.push("--results-to", input.resultsTo);
    if (input.item !== void 0) flags.push("--item", String(input.item));
    if (input.precheck !== void 0) flags.push("--precheck", input.precheck);
    if (input.precheckTimeout !== void 0) flags.push("--precheck-timeout", String(input.precheckTimeout));
    if (input.repo !== void 0) flags.push("--repo", input.repo);
    if (input.workspace !== void 0) flags.push("--workspace", input.workspace);
    if (input.project !== void 0) flags.push("--project", input.project);
    if (input.host !== void 0) flags.push("--host", input.host);
    if (input.projectHostSetup !== void 0) flags.push("--project-host-setup", input.projectHostSetup);
    if (input.sourceContext !== void 0) flags.push("--source-context", input.sourceContext);
    if (input.workspaceMode !== void 0) flags.push("--workspace-mode", input.workspaceMode);
    if (input.baseBranch !== void 0) flags.push("--base-branch", input.baseBranch);
    if (input.setup !== void 0) flags.push("--setup", input.setup);
    if (input.enable === true) flags.push("--enabled");
    if (input.disable === true) flags.push("--disabled");
    if (input.reuseSession === true) flags.push("--reuse-session");
    if (input.freshSession === true) flags.push("--fresh-session");
    if (input.missedRunGraceMinutes !== void 0) flags.push("--missed-run-grace-minutes", String(input.missedRunGraceMinutes));
    flags.push(...this.remoteTargetFlags(input));
    return this.call("automations-create", flags);
  }
  async automationsEdit(input) {
    if (typeof input.automationId !== "string" || input.automationId.trim() === "") {
      throw new OrcaHubError("invalid-argument", "automations-edit automationId must be a non-empty string");
    }
    const strings = {
      name: input.name,
      prompt: input.prompt,
      trigger: input.trigger,
      schedule: input.schedule,
      time: input.time,
      timezone: input.timezone,
      by: input.by,
      provider: input.provider,
      agent: input.agent,
      model: input.model,
      effort: input.effort,
      runsIn: input.runsIn,
      resultsTo: input.resultsTo,
      precheck: input.precheck,
      repo: input.repo,
      workspace: input.workspace,
      project: input.project,
      host: input.host,
      projectHostSetup: input.projectHostSetup,
      sourceContext: input.sourceContext,
      workspaceMode: input.workspaceMode,
      baseBranch: input.baseBranch,
      setup: input.setup,
      pairingCode: input.pairingCode,
      environment: input.environment
    };
    for (const [key, value] of Object.entries(strings)) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `automations-edit ${key} must be a non-empty string`);
      }
    }
    if (input.extraAgentArgs !== void 0 && typeof input.extraAgentArgs !== "string") {
      throw new OrcaHubError("invalid-argument", "automations-edit extraAgentArgs must be a string");
    }
    if (input.trigger !== void 0 && input.trigger !== "none" && input.trigger.trim() === "") {
      throw new OrcaHubError("invalid-argument", "automations-edit trigger must be a non-empty string or none");
    }
    const eventValues = input.events === void 0 ? [] : typeof input.events === "string" ? [input.events] : input.events;
    if (input.events !== void 0 && (!Array.isArray(eventValues) || eventValues.some((event) => typeof event !== "string" || event.trim() === ""))) {
      throw new OrcaHubError("invalid-argument", "automations-edit events must be a string or an array of non-empty strings");
    }
    const numbers = { day: input.day, item: input.item, precheckTimeout: input.precheckTimeout, missedRunGraceMinutes: input.missedRunGraceMinutes };
    for (const [key, value] of Object.entries(numbers)) {
      if (value !== void 0 && (typeof value !== "number" || !Number.isInteger(value))) {
        throw new OrcaHubError("invalid-argument", `automations-edit ${key} must be an integer`);
      }
    }
    if (input.day !== void 0 && (input.day < 0 || input.day > 6)) throw new OrcaHubError("invalid-argument", "automations-edit day must be an integer from 0 to 6");
    if (input.item !== void 0 && input.item < 1) throw new OrcaHubError("invalid-argument", "automations-edit item must be an integer >= 1");
    if (input.precheckTimeout !== void 0 && input.precheckTimeout < 1) throw new OrcaHubError("invalid-argument", "automations-edit precheckTimeout must be an integer >= 1");
    if (input.missedRunGraceMinutes !== void 0 && input.missedRunGraceMinutes < 0) throw new OrcaHubError("invalid-argument", "automations-edit missedRunGraceMinutes must be an integer >= 0");
    for (const [key, value] of Object.entries({ once: input.once, enable: input.enable, disable: input.disable, reuseSession: input.reuseSession, freshSession: input.freshSession })) {
      if (value !== void 0 && typeof value !== "boolean") throw new OrcaHubError("invalid-argument", `automations-edit ${key} must be a boolean`);
    }
    if (input.workspaceMode !== void 0 && input.workspaceMode !== "existing" && input.workspaceMode !== "new-per-run") {
      throw new OrcaHubError("invalid-argument", "automations-edit workspaceMode must be existing or new-per-run");
    }
    if (input.setup !== void 0 && input.setup !== "run" && input.setup !== "skip" && input.setup !== "inherit") {
      throw new OrcaHubError("invalid-argument", "automations-edit setup must be run, skip, or inherit");
    }
    const flags = [input.automationId];
    if (input.name !== void 0) flags.push("--name", input.name);
    if (input.prompt !== void 0) flags.push("--prompt", input.prompt);
    if (input.provider !== void 0) flags.push("--provider", input.provider);
    if (input.extraAgentArgs !== void 0) flags.push("--extra-agent-args=" + input.extraAgentArgs);
    for (const event of eventValues) flags.push("--on", event);
    if (input.agent !== void 0) flags.push("--agent", input.agent);
    if (input.model !== void 0) flags.push("--model", input.model);
    if (input.effort !== void 0) flags.push("--effort", input.effort);
    if (input.runsIn !== void 0) flags.push("--runs-in", input.runsIn);
    if (input.resultsTo !== void 0) flags.push("--results-to", input.resultsTo);
    if (input.once === true) flags.push("--once");
    if (input.by !== void 0) flags.push("--by", input.by);
    if (input.precheck !== void 0) flags.push("--precheck", input.precheck);
    if (input.precheckTimeout !== void 0) flags.push("--precheck-timeout", String(input.precheckTimeout));
    if (input.repo !== void 0) flags.push("--repo", input.repo);
    if (input.workspace !== void 0) flags.push("--workspace", input.workspace);
    if (input.project !== void 0) flags.push("--project", input.project);
    if (input.host !== void 0) flags.push("--host", input.host);
    if (input.projectHostSetup !== void 0) flags.push("--project-host-setup", input.projectHostSetup);
    if (input.sourceContext !== void 0) flags.push("--source-context", input.sourceContext);
    if (input.workspaceMode !== void 0) flags.push("--workspace-mode", input.workspaceMode);
    if (input.baseBranch !== void 0) flags.push("--base-branch", input.baseBranch);
    if (input.setup !== void 0) flags.push("--setup", input.setup);
    if (input.trigger !== void 0) flags.push("--trigger", input.trigger);
    if (input.schedule !== void 0) flags.push("--schedule", input.schedule);
    if (input.time !== void 0) flags.push("--time", input.time);
    if (input.day !== void 0) flags.push("--day", String(input.day));
    if (input.timezone !== void 0) flags.push("--timezone", input.timezone);
    if (input.enable === true) flags.push("--enabled");
    if (input.disable === true) flags.push("--disabled");
    if (input.reuseSession === true) flags.push("--reuse-session");
    if (input.freshSession === true) flags.push("--fresh-session");
    if (input.missedRunGraceMinutes !== void 0) flags.push("--missed-run-grace-minutes", String(input.missedRunGraceMinutes));
    flags.push(...this.remoteTargetFlags(input));
    return this.call("automations-edit", flags);
  }
  async automationsRemove(input) {
    if (typeof input.automationId !== "string" || input.automationId.trim() === "") {
      throw new OrcaHubError("invalid-argument", "automations-remove automationId must be a non-empty string");
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `automations-remove ${key} must be a non-empty string`);
      }
    }
    const flags = [input.automationId, ...this.remoteTargetFlags(input)];
    return this.call("automations-remove", flags);
  }
  async automationsRun(input) {
    if (typeof input.automationId !== "string" || input.automationId.trim() === "") {
      throw new OrcaHubError("invalid-argument", "automations-run automationId must be a non-empty string");
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `automations-run ${key} must be a non-empty string`);
      }
    }
    const flags = [input.automationId, ...this.remoteTargetFlags(input)];
    return this.call("automations-run", flags);
  }
  async automationsCancelRun(input) {
    for (const [key, value] of Object.entries({ automationId: input.automationId, run: input.run })) {
      if (typeof value !== "string" || value.trim() === "") {
        throw new OrcaHubError("invalid-argument", "automations-cancel-run " + key + " must be a non-empty string");
      }
    }
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "automations-cancel-run " + key + " must be a non-empty string");
      }
    }
    const flags = [input.automationId, "--run", input.run, ...this.remoteTargetFlags(input)];
    return this.call("automations-cancel-run", flags);
  }
  async botSet(input) {
    const strings = {
      bot: input.bot,
      agent: input.agent,
      model: input.model,
      effort: input.effort,
      pairingCode: input.pairingCode,
      environment: input.environment
    };
    for (const [key, value] of Object.entries(strings)) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `bot-set ${key} must be a non-empty string`);
      }
    }
    if (input.agent === void 0 && input.model === void 0 && input.effort === void 0) {
      throw new OrcaHubError("invalid-argument", "bot-set requires at least one of agent, model, or effort");
    }
    const flags = ["--bot", input.bot];
    if (input.agent !== void 0) flags.push("--agent", input.agent);
    if (input.model !== void 0) flags.push("--model", input.model);
    if (input.effort !== void 0) flags.push("--effort", input.effort);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("bot-set", flags);
  }
  async botToolsAdd(input) {
    if (typeof input.source !== "string" || input.source.trim() === "") {
      throw new OrcaHubError("invalid-argument", "bot-tools-add source must be a non-empty string");
    }
    for (const [key, value] of Object.entries({
      name: input.name,
      bot: input.bot,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `bot-tools-add ${key} must be a non-empty string`);
      }
    }
    const flags = ["add", input.source];
    if (input.name !== void 0) flags.push("--name", input.name);
    if (input.bot !== void 0) flags.push("--bot", input.bot);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("bot-tools-add", flags);
  }
  async botToolsRm(input) {
    if (typeof input.name !== "string" || input.name.trim() === "") {
      throw new OrcaHubError("invalid-argument", "bot-tools-rm name must be a non-empty string");
    }
    for (const [key, value] of Object.entries({
      bot: input.bot,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `bot-tools-rm ${key} must be a non-empty string`);
      }
    }
    const flags = ["rm", input.name];
    if (input.bot !== void 0) flags.push("--bot", input.bot);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("bot-tools-rm", flags);
  }
  async claudeTeams(input) {
    for (const [key, value] of Object.entries({ pairingCode: input.pairingCode, environment: input.environment })) {
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", `claude-teams ${key} must be a non-empty string`);
      }
    }
    let flags;
    if (input.claudeArgs === void 0) {
      flags = [];
    } else if (typeof input.claudeArgs === "string") {
      if (input.claudeArgs.trim() === "") throw new OrcaHubError("invalid-argument", "claude-teams claudeArgs must be a non-empty string");
      flags = [input.claudeArgs];
    } else if (Array.isArray(input.claudeArgs) && [...input.claudeArgs].every((value) => typeof value === "string" && value.trim() !== "")) {
      flags = [...input.claudeArgs];
    } else {
      throw new OrcaHubError("invalid-argument", "claude-teams claudeArgs must be a string or an array of non-empty strings");
    }
    return this.call("claude-teams", flags);
  }
  async evalPage(input) {
    for (const [key, value] of Object.entries({
      expression: input.expression,
      worktree: input.worktree,
      expectUrl: input.expectUrl,
      page: input.page,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if ((key === "expression" || value !== void 0) && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "eval " + key + " must be a non-empty string");
      }
    }
    const flags = ["--expression", input.expression];
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    if (input.expectUrl !== void 0) flags.push("--expect-url", input.expectUrl);
    if (input.page !== void 0) flags.push("--page", input.page);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("eval", flags);
  }
  async execBrowser(input) {
    for (const [key, value] of Object.entries({
      command: input.command,
      worktree: input.worktree,
      page: input.page,
      pairingCode: input.pairingCode,
      environment: input.environment
    })) {
      if ((key === "command" || value !== void 0) && (typeof value !== "string" || value.trim() === "")) {
        throw new OrcaHubError("invalid-argument", "exec " + key + " must be a non-empty string");
      }
    }
    const flags = ["--command", input.command];
    if (input.worktree !== void 0) flags.push("--worktree", input.worktree);
    if (input.page !== void 0) flags.push("--page", input.page);
    flags.push(...this.remoteTargetFlags(input));
    return this.call("exec", flags);
  }
};

// src/orca-adapter.ts
function createOrcaAdapter(options = {}) {
  return new OrcaAdapterT3d(options);
}

// src/journal.ts
var OrcaJournal = class {
  entries = [];
  max;
  constructor(max = 200) {
    this.max = Math.max(1, max);
  }
  append(entry) {
    this.entries.push(entry);
    if (this.entries.length > this.max) {
      this.entries.splice(0, this.entries.length - this.max);
    }
  }
  size() {
    return this.entries.length;
  }
  list(filter = {}) {
    let rows = this.entries;
    if (filter.kind) rows = rows.filter((entry) => entry.kind === filter.kind);
    if (filter.runId) rows = rows.filter((entry) => entry.runId === filter.runId);
    const limit = typeof filter.limit === "number" && filter.limit > 0 ? filter.limit : 50;
    return rows.slice(-limit).reverse();
  }
};

// src/bindings.ts
import { existsSync as existsSync2, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join as join2 } from "node:path";
import { homedir } from "node:os";
function defaultStatePath() {
  return join2(homedir(), ".dsh", "orca-hub", "state.json");
}
function resolveStatePath(explicit, env = process.env) {
  if (explicit === null) return void 0;
  if (typeof explicit === "string" && explicit.trim() !== "") return explicit;
  const fromEnv = env.ORCA_HUB_STATE_PATH?.trim();
  return fromEnv !== void 0 && fromEnv !== "" ? fromEnv : defaultStatePath();
}
var OrcaRunBindings = class {
  snapshot = { bindings: {} };
  loaded = false;
  path;
  lastError;
  constructor(statePath) {
    this.path = typeof statePath === "string" && statePath.trim() !== "" ? statePath : void 0;
  }
  load() {
    if (this.loaded || !this.path) return;
    this.loaded = true;
    if (!existsSync2(this.path)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.path, "utf8"));
      if (isRecord(parsed) && isRecord(parsed.bindings)) {
        this.snapshot = {
          activeRunId: typeof parsed.activeRunId === "string" ? parsed.activeRunId : void 0,
          bindings: parsed.bindings
        };
      }
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      try {
        renameSync(this.path, this.path + ".broken-" + Date.now());
      } catch {
      }
    }
  }
  save() {
    if (!this.path) return;
    try {
      mkdirSync(dirname(this.path), { recursive: true });
      const tmp = this.path + ".tmp-" + process.pid;
      writeFileSync(tmp, JSON.stringify(this.snapshot, null, 2) + "\n", "utf8");
      renameSync(tmp, this.path);
      this.lastError = void 0;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
    }
  }
  /** Record a run (creating or refreshing its row) and make it the active binding. */
  bind(runId, meta = {}) {
    this.load();
    const now = Date.now();
    const previous = this.snapshot.bindings[runId];
    const binding = {
      runId,
      objective: meta.objective ?? previous?.objective,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now
    };
    this.snapshot.bindings[runId] = binding;
    this.snapshot.activeRunId = runId;
    this.save();
    return binding;
  }
  /** Switch the active binding without creating a row. False when unknown. */
  setActive(runId) {
    this.load();
    if (this.snapshot.bindings[runId] === void 0) return false;
    this.snapshot.activeRunId = runId;
    this.save();
    return true;
  }
  active() {
    this.load();
    return this.snapshot.activeRunId;
  }
  /** W2095: clear a stale active binding (run no longer in Orca). Returns the cleared id. */
  clearActive() {
    this.load();
    const stale = this.snapshot.activeRunId;
    if (stale === void 0) return void 0;
    this.snapshot.activeRunId = void 0;
    this.save();
    return stale;
  }
  get(runId) {
    this.load();
    return this.snapshot.bindings[runId];
  }
  /** Newest-first snapshot. */
  list() {
    this.load();
    return Object.values(this.snapshot.bindings).sort((a, b) => b.updatedAt - a.updatedAt);
  }
};

// src/return-affinity.ts
import fs from "node:fs";
import path from "node:path";
var RUN_CAP = 200;
var WOKEN_CAP = 500;
var PERSIST_DEBOUNCE_MS = 300;
function affinityPathFor(statePath) {
  if (typeof statePath !== "string" || statePath === "") return null;
  return path.join(path.dirname(statePath), "return-affinity.json");
}
var ReturnAffinity = class {
  data = { runs: {} };
  filePath;
  dirty = false;
  timer = null;
  lastPersistAt = 0;
  writes = 0;
  constructor(filePath) {
    this.filePath = filePath;
    if (!filePath) return;
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (raw && typeof raw === "object" && raw.runs && typeof raw.runs === "object") {
        const runs = {};
        for (const [k, v] of Object.entries(raw.runs)) if (typeof v === "string" && v !== "") runs[k] = v;
        const woken = {};
        if (raw.woken && typeof raw.woken === "object") {
          for (const [k, v] of Object.entries(raw.woken)) if (v === true) woken[k] = true;
        }
        const workers = {};
        if (raw.workers && typeof raw.workers === "object") for (const [k, v] of Object.entries(raw.workers)) {
          if (typeof v === "string" && v !== "") workers[k] = v;
          else if (Array.isArray(v)) {
            const a = v.filter((x) => typeof x === "string" && x !== "");
            if (a.length === 1) workers[k] = a[0];
            else if (a.length > 1) workers[k] = a;
          }
        }
        const rebinds = [];
        if (Array.isArray(raw.rebinds)) for (const v of raw.rebinds) {
          if (v && typeof v === "object" && typeof v.at === "string" && typeof v.runId === "string" && typeof v.from === "string" && typeof v.to === "string" && typeof v.actor === "string") rebinds.push({ at: v.at, runId: v.runId, from: v.from, to: v.to, actor: v.actor, ...typeof v.reason === "string" ? { reason: v.reason } : {} });
        }
        this.data = {
          runs,
          ...Object.keys(woken).length > 0 ? { woken } : {},
          ...Object.keys(workers).length > 0 ? { workers } : {},
          ...rebinds.length > 0 ? { rebinds } : {}
        };
      }
    } catch {
    }
    registerFlush(this);
  }
  /** Record a run's creator session (successful run-create path only). Change-only: returns true when a new mapping was added. */
  note(sessionId, runId) {
    if (typeof sessionId !== "string" || sessionId === "") return false;
    if (typeof runId !== "string" || runId === "") return false;
    if (Object.prototype.hasOwnProperty.call(this.data.runs, runId)) return false;
    this.data.runs[runId] = sessionId;
    const keys = Object.keys(this.data.runs);
    if (keys.length > RUN_CAP) for (const k of keys.slice(0, keys.length - RUN_CAP)) delete this.data.runs[k];
    this.touch();
    return true;
  }
  /**
   * Explicit, auditable ownership transfer: only the current owner may hand a run to another session.
   * Returns ok=false and changes nothing on any rejection (no-binding / missing-actor / not-owner).
   */
  rebind(runId, toSessionId, meta = {}) {
    if (typeof runId !== "string" || runId === "") return { ok: false, changed: false, error: "invalid-run-id" };
    if (typeof toSessionId !== "string" || toSessionId === "") return { ok: false, changed: false, error: "invalid-session-id" };
    const from = this.data.runs[runId];
    if (from === void 0) return { ok: false, changed: false, error: "no-binding" };
    if (typeof meta.actor !== "string" || meta.actor === "") return { ok: false, changed: false, error: "missing-actor" };
    if (meta.actor !== from) return { ok: false, changed: false, from, to: toSessionId, error: "not-owner" };
    if (from === toSessionId) return { ok: true, changed: false, from, to: toSessionId };
    this.data.runs[runId] = toSessionId;
    const reason = typeof meta.reason === "string" && meta.reason.trim() !== "" ? meta.reason.trim().slice(0, 200) : void 0;
    const rec = { at: (/* @__PURE__ */ new Date()).toISOString(), runId, from, to: toSessionId, actor: meta.actor, ...reason !== void 0 ? { reason } : {} };
    if (!this.data.rebinds) this.data.rebinds = [];
    this.data.rebinds.push(rec);
    if (this.data.rebinds.length > 200) this.data.rebinds.splice(0, this.data.rebinds.length - 200);
    this.touch();
    return { ok: true, changed: true, from, to: toSessionId };
  }
  /** Read the explicit rebind audit trail (all runs, or one). */
  rebindsFor(runId) {
    const all = this.data.rebinds ?? [];
    return runId === void 0 ? all.map((r) => ({ ...r })) : all.filter((r) => r.runId === runId).map((r) => ({ ...r }));
  }
  forRun(runId) {
    return typeof runId === "string" && this.data.runs[runId] ? this.data.runs[runId] : void 0;
  }
  /** Whether this delivery key already had its followup enqueued (idempotent retry guard). */
  hasWoken(deliveryKey) {
    return typeof deliveryKey === "string" && this.data.woken?.[deliveryKey] === true;
  }
  /** Remember that this delivery key was enqueued. Change-only; returns true when newly recorded. */
  markWoken(deliveryKey) {
    if (typeof deliveryKey !== "string" || deliveryKey === "") return false;
    if (!this.data.woken) this.data.woken = {};
    if (this.data.woken[deliveryKey] === true) return false;
    this.data.woken[deliveryKey] = true;
    const keys = Object.keys(this.data.woken);
    if (keys.length > WOKEN_CAP) for (const k of keys.slice(0, keys.length - WOKEN_CAP)) delete this.data.woken[k];
    this.touch();
    return true;
  }
  /** Completed disk writes (diagnostics/tests). */
  get persistCount() {
    return this.writes;
  }
  touch() {
    this.dirty = true;
    if (!this.filePath) return;
    if (this.timer) return;
    const wait = Math.max(0, PERSIST_DEBOUNCE_MS - (Date.now() - this.lastPersistAt));
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, wait);
    this.timer.unref?.();
  }
  /** Persist the latest in-memory state now (no-op when nothing changed). */
  flush() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.dirty) return true;
    if (!this.filePath) {
      this.dirty = false;
      return true;
    }
    try {
      const tmp = this.filePath + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), "utf8");
      fs.renameSync(tmp, this.filePath);
      this.dirty = false;
      this.lastPersistAt = Date.now();
      this.writes += 1;
      return true;
    } catch {
      return false;
    }
  }
  /** Record a run's Orca worker session id (change-only debounced persist; true when changed). */
  noteWorkerSession(runId, workerSessionId) {
    if (typeof runId !== "string" || runId.trim() === "") return false;
    if (typeof workerSessionId !== "string" || workerSessionId.trim() === "") return false;
    const rk = runId.trim(), ws = workerSessionId.trim();
    if (!this.data.workers) this.data.workers = {};
    const cur = this.data.workers[rk];
    if (cur === ws || Array.isArray(cur) && cur.includes(ws)) return false;
    if (cur === void 0) this.data.workers[rk] = ws;
    else if (Array.isArray(cur)) cur.push(ws);
    else this.data.workers[rk] = [cur, ws];
    const keys = Object.keys(this.data.workers);
    if (keys.length > RUN_CAP) for (const k of keys.slice(0, keys.length - RUN_CAP)) delete this.data.workers[k];
    this.touch();
    return true;
  }
  /** Persisted Orca worker session id for a run (orca_session_id), when known AND unambiguous. */
  workerSessionFor(runId) {
    if (typeof runId !== "string" || !this.data.workers) return void 0;
    const v = this.data.workers[runId];
    return typeof v === "string" ? v : void 0;
  }
  /** all persisted worker session ids for a run (multi-worker runs keep every one). */
  workerSessionsFor(runId) {
    if (typeof runId !== "string" || !this.data.workers) return [];
    const v = this.data.workers[runId];
    return typeof v === "string" ? [v] : Array.isArray(v) ? [...v] : [];
  }
};
var pendingFlush = /* @__PURE__ */ new Set();
var exitHooked = false;
function registerFlush(affinity) {
  pendingFlush.add(affinity);
  if (exitHooked) return;
  exitHooked = true;
  try {
    process.once("exit", () => {
      for (const item of pendingFlush) {
        try {
          item.flush();
        } catch {
        }
      }
    });
  } catch {
  }
}

// src/external-events.ts
import fs2 from "node:fs";
import path2 from "node:path";
var MAX_SEEN = 2e3;
var MAX_SUBJECT_CHARS = 160;
function defaultExternalEventsPath(statePath) {
  if (typeof statePath !== "string" || statePath === "") return null;
  return path2.join(path2.dirname(statePath), "external-events.jsonl");
}
var NON_SESSION_HANDLE_RE = /^(?:term_|terminal:|dispatch:|run:)/i;
var SESSION_ID_KEYS = [
  "orca_session_id",
  "orcaSessionId",
  "assignee_orca_session_id",
  "assigneeOrcaSessionId",
  "agent_session_id",
  "agentSessionId",
  "session_id",
  "sessionId"
];
function sessionIdFromContainer(container) {
  if (!container) return void 0;
  for (const key of SESSION_ID_KEYS) {
    const v = container[key];
    if (typeof v !== "string") continue;
    const s = v.trim();
    if (s === "" || s.length > 128 || NON_SESSION_HANDLE_RE.test(s)) continue;
    return s;
  }
  return void 0;
}
function extractWorkerSessionId(result) {
  if (!isRecord(result)) return void 0;
  const launch = isRecord(result.launch) ? result.launch : void 0;
  const outcome = launch && isRecord(launch.outcome) ? launch.outcome : void 0;
  const raw = isRecord(result.raw) ? result.raw : void 0;
  const containers = [
    result,
    isRecord(result.worker) ? result.worker : void 0,
    launch,
    outcome,
    isRecord(result.session) ? result.session : void 0,
    raw,
    raw && isRecord(raw.launch) ? raw.launch : void 0
  ];
  for (const c of containers) {
    const id = sessionIdFromContainer(c);
    if (id !== void 0) return id;
  }
  return void 0;
}
function cleanOptString(v, maxChars = 200) {
  if (typeof v !== "string") return void 0;
  const s = v.trim();
  if (s === "") return void 0;
  return s.length > maxChars ? s.slice(0, maxChars) : s;
}
function sanitizeExternalEvent(event) {
  const clean = { source: "orca-hub", type: event.type, at: String(event.at || (/* @__PURE__ */ new Date()).toISOString()) };
  const runId = cleanOptString(event.runId);
  const dispatchId = cleanOptString(event.dispatchId);
  const workerSessionId = cleanOptString(event.workerSessionId, 128);
  const callerSessionId2 = cleanOptString(event.callerSessionId);
  const subject = cleanOptString(event.subject, MAX_SUBJECT_CHARS);
  if (runId !== void 0) clean.runId = runId;
  if (dispatchId !== void 0) clean.dispatchId = dispatchId;
  if (workerSessionId !== void 0 && !NON_SESSION_HANDLE_RE.test(workerSessionId)) clean.workerSessionId = workerSessionId;
  if (callerSessionId2 !== void 0) clean.callerSessionId = callerSessionId2;
  if (subject !== void 0) clean.subject = subject;
  if (isRecord(event.detail)) {
    const detail = {};
    for (const [k, v] of Object.entries(event.detail)) {
      if (v === void 0 || v === null || typeof v === "function" || typeof v === "symbol") continue;
      if (typeof v === "string") detail[k] = v.slice(0, 200);
      else if (typeof v === "number" || typeof v === "boolean") detail[k] = v;
    }
    if (Object.keys(detail).length > 0) clean.detail = detail;
  }
  return redactDeep(clean);
}
var ExternalEventWriter = class {
  seen = /* @__PURE__ */ new Set();
  filePath;
  constructor(filePath) {
    this.filePath = typeof filePath === "string" && filePath !== "" ? filePath : null;
  }
  get enabled() {
    return typeof this.filePath === "string" && this.filePath !== "";
  }
  remember(key) {
    this.seen.add(key);
    if (this.seen.size > MAX_SEEN) {
      const oldest = this.seen.values().next().value;
      if (typeof oldest === "string") this.seen.delete(oldest);
    }
  }
  /**
   * Append one sanitized JSONL event; NEVER throws — visualization must not break hub flows.
   * Returns true only when a line was actually written; false when disabled, duplicate or on
   * write failure. A failed write does NOT consume the dedupe key.
   */
  append(event, dedupeKey) {
    if (!this.enabled || typeof this.filePath !== "string") return false;
    const key = typeof dedupeKey === "string" && dedupeKey !== "" ? dedupeKey : void 0;
    if (key !== void 0 && this.seen.has(key)) return false;
    try {
      const line = JSON.stringify(sanitizeExternalEvent(event)) + "\n";
      fs2.mkdirSync(path2.dirname(this.filePath), { recursive: true });
      fs2.appendFileSync(this.filePath, line, "utf8");
      if (key !== void 0) this.remember(key);
      return true;
    } catch {
      return false;
    }
  }
};

// src/worker-session-lookup.ts
var TERMINAL_HANDLE_RE = /^term_[A-Za-z0-9-]{1,80}$/;
function strOrUndef(v) {
  if (typeof v !== "string") return void 0;
  const s = v.trim();
  return s === "" ? void 0 : s;
}
function arrayFieldOf(value, keys) {
  if (Array.isArray(value)) return value;
  if (!isRecord(value)) return void 0;
  for (const k of keys) if (Array.isArray(value[k])) return value[k];
  return void 0;
}
function extractWorkerTerminalHandle(result) {
  if (!isRecord(result)) return void 0;
  for (const key of ["terminal", "terminalHandle"]) {
    const s = strOrUndef(result[key]);
    if (s && TERMINAL_HANDLE_RE.test(s)) return s;
  }
  return void 0;
}
function normalizeWorktreeId(value) {
  const s = strOrUndef(value);
  if (!s) return void 0;
  const unified = s.replace(/\\/g, "/");
  const fixDrive = (p) => /^[A-Za-z]:/.test(p) ? p[0].toUpperCase() + p.slice(1) : p;
  const sep = unified.indexOf("::");
  return sep >= 0 ? unified.slice(0, sep + 2) + fixDrive(unified.slice(sep + 2)) : fixDrive(unified);
}
function paneKeyOfTermRow(row) {
  const tabId = strOrUndef(row.tabId);
  const leafId = strOrUndef(row.leafId);
  if (!tabId || !leafId || tabId.includes(":") || leafId.includes(":")) return void 0;
  return tabId + ":" + leafId;
}
function matchWorkerSessionInLists(input) {
  const termHandle = strOrUndef(input.terminalHandle);
  if (!termHandle || !TERMINAL_HANDLE_RE.test(termHandle)) return { ok: false, reason: "no-terminal-handle" };
  const terminals = arrayFieldOf(input.terminals, ["terminals"]);
  const agents = arrayFieldOf(input.agents, ["agents"]);
  if (!terminals || !agents) return { ok: false, reason: "bad-list-shape" };
  const termRows = terminals.filter((r) => isRecord(r) && r.handle === termHandle);
  if (termRows.length === 0) return { ok: false, reason: "terminal-not-found" };
  if (termRows.length > 1) return { ok: false, reason: "terminal-ambiguous" };
  const tRow = termRows[0];
  const paneKey = paneKeyOfTermRow(tRow);
  if (!paneKey) return { ok: false, reason: "terminal-pane-missing" };
  const wTerm = normalizeWorktreeId(tRow.worktreeId);
  const wStart = normalizeWorktreeId(input.workspace);
  if (wTerm && wStart && wTerm !== wStart) return { ok: false, reason: "worktree-mismatch" };
  const samePane = agents.filter((r) => isRecord(r) && r.paneKey === paneKey);
  if (samePane.length === 0) return { ok: false, reason: "agent-not-found" };
  const termCands = samePane.filter((r) => r.kind === "terminal");
  if (termCands.length !== samePane.length || termCands.length === 0) return { ok: false, reason: "kind-mismatch" };
  if (termCands.length > 1) return { ok: false, reason: "agent-ambiguous" };
  const aRow = termCands[0];
  const wAgent = normalizeWorktreeId(aRow.worktreeId);
  if (wTerm && wAgent && wTerm !== wAgent) return { ok: false, reason: "worktree-mismatch" };
  const expAgent = strOrUndef(input.expectedAgent);
  const gotAgent = strOrUndef(aRow.agent);
  if (expAgent && gotAgent && expAgent.toLowerCase() !== gotAgent.toLowerCase()) return { ok: false, reason: "agent-mismatch" };
  const sid = extractWorkerSessionId({ orcaSessionId: aRow.orcaSessionId });
  if (!sid) return { ok: false, reason: "session-id-missing-or-invalid" };
  return { ok: true, sessionId: sid, paneKey };
}
var WorkerSessionRegistry = class {
  affinity;
  opts;
  byDispatch = /* @__PURE__ */ new Map();
  pending = /* @__PURE__ */ new Map();
  lastMiss = /* @__PURE__ */ new Map();
  constructor(affinity, opts) {
    this.affinity = affinity;
    this.opts = opts;
  }
  defaultSetTimer(fn, ms) {
    const t = setTimeout(fn, ms);
    t.unref?.();
    return t;
  }
  defaultClearTimer(h) {
    clearTimeout(h);
  }
  schedule(key, spec, nextAttempt) {
    const interval = this.opts.intervalMs !== void 0 && this.opts.intervalMs > 0 ? this.opts.intervalMs : 3e3;
    const setT = this.opts.setTimer ?? ((fn, ms) => this.defaultSetTimer(fn, ms));
    const timer = setT(() => {
      if (this.pending.has(key)) void this.tick(key, nextAttempt);
    }, interval);
    this.pending.set(key, { timer, spec });
  }
  async lookupOnce(spec) {
    try {
      const [termRes, agentRes] = await Promise.all([this.opts.listTerminals(), this.opts.listAgents()]);
      return matchWorkerSessionInLists({
        terminalHandle: spec.terminalHandle,
        ...spec.workspace !== void 0 ? { workspace: spec.workspace } : {},
        ...spec.expectedAgent !== void 0 ? { expectedAgent: spec.expectedAgent } : {},
        terminals: termRes,
        agents: agentRes
      });
    } catch {
      return { ok: false, reason: "lookup-cli-error" };
    }
  }
  record(dispatchId, runId, sessionId, flushNow) {
    this.byDispatch.set(dispatchId, sessionId);
    if (runId !== void 0) {
      this.affinity.noteWorkerSession(runId, sessionId);
      if (flushNow) {
        try {
          this.affinity.flush();
        } catch {
        }
      }
    }
  }
  async tick(key, attempt) {
    const entry = this.pending.get(key);
    if (!entry) return;
    const maxAttempts = this.opts.maxAttempts !== void 0 && this.opts.maxAttempts > 0 ? this.opts.maxAttempts : 120;
    const res = await this.lookupOnce(entry.spec);
    if (!this.pending.has(key)) return;
    if (res.ok) {
      this.cancel(key);
      this.record(key, entry.spec.runId, res.sessionId, true);
      return;
    }
    this.lastMiss.set(key, res.reason);
    if (attempt >= maxAttempts) {
      this.cancel(key);
      return;
    }
    this.schedule(key, entry.spec, attempt + 1);
  }
  /** Called inside startWorker for each successful worker-start. */
  async onStart(input) {
    const direct = extractWorkerSessionId(input.result);
    if (direct !== void 0) {
      this.record(input.dispatchId, input.runId, direct, false);
      return direct;
    }
    if (!input.externalEnabled) return void 0;
    const termHandle = extractWorkerTerminalHandle(input.result);
    if (!termHandle) return void 0;
    const ws = strOrUndef(input.result.workspace) ?? strOrUndef(input.result.worktreeId);
    const ag = strOrUndef(input.agent) ?? strOrUndef(input.result.agent);
    const spec = {
      terminalHandle: termHandle,
      ...input.runId !== void 0 ? { runId: input.runId } : {},
      ...ws !== void 0 ? { workspace: ws } : {},
      ...ag !== void 0 ? { expectedAgent: ag } : {}
    };
    const first = await this.lookupOnce(spec);
    if (first.ok) {
      this.record(input.dispatchId, input.runId, first.sessionId, false);
      return first.sessionId;
    }
    this.lastMiss.set(input.dispatchId, first.reason);
    if (!this.pending.has(input.dispatchId)) this.schedule(input.dispatchId, spec, 1);
    return void 0;
  }
  forDispatch(dispatchId, runId) {
    if (typeof dispatchId === "string" && this.byDispatch.has(dispatchId)) return this.byDispatch.get(dispatchId);
    return runId !== void 0 ? this.affinity.workerSessionFor(runId) : void 0;
  }
  cancel(dispatchId) {
    const entry = this.pending.get(dispatchId);
    if (!entry) return;
    if (entry.timer !== void 0) (this.opts.clearTimer ?? ((h) => this.defaultClearTimer(h)))(entry.timer);
    this.pending.delete(dispatchId);
  }
  cancelAll() {
    for (const key of [...this.pending.keys()]) this.cancel(key);
  }
  missReason(dispatchId) {
    return this.lastMiss.get(dispatchId);
  }
};

// src/message-return-watcher.ts
import { spawn as nodeSpawn3 } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
var WATCHER_STATES = {
  RUNNING: "running",
  BACKOFF: "backoff",
  RECONCILED_REQUIRED: "reconciled-required",
  STOPPED: "stopped",
  OVERFLOW: "overflow",
  EXITED: "exited"
};
var DEFAULTS = {
  maxOutputBytes: 10 * 1024 * 1024,
  maxBufferedDeliveries: 200,
  waitWindowMs: 24e4,
  backoffBaseMs: 1e3,
  backoffMaxMs: 6e4
};
function requestIdOf(d) {
  return [d?.runtimeId ?? "-", d?.runId ?? "-", d?.deliveryId ?? d?.messageId ?? "-"].join("/");
}
function normalizeMessage(msg, runId) {
  const m = msg;
  if (!m || typeof m !== "object" || Array.isArray(m)) return { delivery: null, reason: "not-object" };
  const id = typeof m.id === "string" ? m.id : typeof m.deliveryId === "string" ? m.deliveryId : null;
  if (id === null || id === "") return { delivery: null, reason: "no-message-id" };
  return {
    delivery: {
      runtimeId: typeof m.runtimeId === "string" ? m.runtimeId : null,
      runId: typeof m.run_id === "string" ? m.run_id : typeof m.runId === "string" ? m.runId : runId,
      mailbox: null,
      deliveryId: id,
      type: typeof m.type === "string" ? m.type : "unknown",
      fromHandle: typeof m.from_handle === "string" ? m.from_handle : null,
      subject: typeof m.subject === "string" ? m.subject : null,
      body: typeof m.body === "string" ? m.body : null,
      payload: m.payload ?? null,
      observedAt: Date.now()
    }
  };
}
function parseCheckDocument(text, runId) {
  const out = [];
  let envelopeOk = null;
  let error;
  let unrecognized = 0;
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    return { deliveries: out, envelopeOk, unrecognized: text.trim() === "" ? 0 : 1 };
  }
  envelopeOk = doc.ok === true ? true : doc.ok === false ? false : null;
  if (doc.ok === false && doc.error && typeof doc.error === "object") error = doc.error;
  const result = doc.result;
  const messages = result && typeof result === "object" && !Array.isArray(result) && Array.isArray(result.messages) ? result.messages : Array.isArray(result) ? result : [];
  for (const msg of messages) {
    const { delivery, reason } = normalizeMessage(msg, runId);
    if (delivery === null) {
      unrecognized += 1;
      continue;
    }
    out.push(delivery);
  }
  return { deliveries: out, envelopeOk, error, unrecognized };
}
function createMessageReturnWatcher(options = {}) {
  const {
    spawnFn = (binary2, args) => nodeSpawn3(binary2, args, { windowsHide: true }),
    now = () => Date.now(),
    schedule = (fn, delayMs) => {
      const t = setTimeout(fn, delayMs);
      if (typeof t?.unref === "function") t.unref();
      return t;
    },
    log = () => {
    },
    config = {},
    onDelivery = () => {
    },
    onState = () => {
    },
    terminalHandleProvider: topLevelTerminalHandleProvider
  } = options;
  const terminalHandleProvider = typeof topLevelTerminalHandleProvider === "function" ? topLevelTerminalHandleProvider : typeof config.terminalHandleProvider === "function" ? config.terminalHandleProvider : void 0;
  const maxOutputBytes = Number(config.maxOutputBytes) > 0 ? Number(config.maxOutputBytes) : DEFAULTS.maxOutputBytes;
  const maxBufferedDeliveries = Number(config.maxBufferedDeliveries) > 0 ? Number(config.maxBufferedDeliveries) : DEFAULTS.maxBufferedDeliveries;
  const waitWindowMs = Number(config.waitWindowMs) > 0 ? Number(config.waitWindowMs) : DEFAULTS.waitWindowMs;
  const backoffBaseMs = Number(config.backoffBaseMs) > 0 ? Number(config.backoffBaseMs) : DEFAULTS.backoffBaseMs;
  const backoffMaxMs = Number(config.backoffMaxMs) > 0 ? Number(config.backoffMaxMs) : DEFAULTS.backoffMaxMs;
  const minReopenMs = config.minReopenMs !== void 0 ? Math.max(0, Number(config.minReopenMs)) : 500;
  const consumeFn = typeof config.consumeFn === "function" ? config.consumeFn : typeof options.consumeFn === "function" ? options.consumeFn : null;
  const onTerminalInvalid = typeof config.onTerminalInvalid === "function" ? config.onTerminalInvalid : typeof options.onTerminalInvalid === "function" ? options.onTerminalInvalid : null;
  const binary = typeof config.binary === "string" && config.binary !== "" ? config.binary : resolveOrcaBinary({ env: process.env });
  const children = /* @__PURE__ */ new Map();
  const delivered = /* @__PURE__ */ new Set();
  const buffered = [];
  let bufferDropped = 0;
  let seq = 0;
  function emitState(watcherId, state, detail) {
    onState({ watcherId, state, ...detail });
  }
  function stopChild(record, reason) {
    if (record.killed) return;
    record.killed = true;
    try {
      record.child?.kill?.();
    } catch {
    }
    log("watcher.child.stopped", { watcherId: record.watcherId, reason });
  }
  function start(spec) {
    const runId = typeof spec?.runId === "string" ? spec.runId : "";
    if (runId === "") throw new Error("watcher start requires runId");
    if (children.has(runId)) return { watcherId: children.get(runId).watcherId };
    const watcherId = "watch-" + ++seq;
    const record = {
      watcherId,
      runId,
      runtimeId: spec?.runtimeId ?? null,
      observedRuntimeId: null,
      child: null,
      killed: false,
      stopped: false,
      backoffAttempt: 0,
      stdoutBytes: 0,
      stderrBytes: 0,
      stdoutText: "",
      deliveries: 0,
      keepalives: 0,
      unrecognized: 0,
      overflow: false,
      spawnErrored: false,
      launchedAt: 0,
      lastDeliveryIds: null,
      reopenStreak: 0,
      terminalHandle: null,
      terminalInvalidNotified: false
    };
    children.set(runId, record);
    launch(record);
    return { watcherId };
  }
  function argvFor(record) {
    const head = record.terminalHandle ? ["orchestration", "check", "--terminal", record.terminalHandle] : ["orchestration", "check"];
    return [...head, "--run", record.runId, "--peek", "--full", "--json", "--wait", "--timeout-ms", String(waitWindowMs)];
  }
  function launch(record) {
    let resolvedHandle;
    try {
      resolvedHandle = typeof terminalHandleProvider === "function" ? terminalHandleProvider() : void 0;
    } catch {
      resolvedHandle = void 0;
    }
    if (resolvedHandle !== null && resolvedHandle !== void 0 && typeof resolvedHandle.then === "function") {
      void Promise.resolve(resolvedHandle).then((h) => {
        if (record.stopped || record.killed || !children.has(record.runId)) return;
        launchWithHandle(record, typeof h === "string" && h.trim() !== "" ? h : null);
      }).catch(() => {
        if (record.stopped || record.killed || !children.has(record.runId)) return;
        launchWithHandle(record, null);
      });
      return;
    }
    launchWithHandle(record, typeof resolvedHandle === "string" && resolvedHandle.trim() !== "" ? resolvedHandle : null);
  }
  function launchWithHandle(record, handle) {
    record.terminalHandle = handle;
    if (record.terminalHandle === null) {
      record.backoffAttempt += 1;
      const delay = Math.min(backoffBaseMs * 2 ** (record.backoffAttempt - 1), backoffMaxMs);
      log("watcher.no-terminal-handle", { watcherId: record.watcherId, runId: record.runId, attempt: record.backoffAttempt });
      emitState(record.watcherId, WATCHER_STATES.BACKOFF, { runId: record.runId, reason: "no-terminal-handle", attempt: record.backoffAttempt, delayMs: delay });
      schedule(() => {
        if (record.stopped || record.killed) return;
        if (!children.has(record.runId)) return;
        launch(record);
      }, delay);
      return;
    }
    record.terminalInvalidNotified = false;
    record.spawnErrored = false;
    record.stdoutBytes = 0;
    record.stderrBytes = 0;
    record.stdoutText = "";
    record.launchedAt = now();
    const decoder = new StringDecoder("utf-8");
    const child = spawnFn(binary, argvFor(record), { runId: record.runId, watcherId: record.watcherId });
    record.child = child;
    emitState(record.watcherId, WATCHER_STATES.RUNNING, { runId: record.runId, pid: child.pid ?? null });
    child.stdout?.on?.("data", (chunk) => {
      if (record.stopped || record.killed) return;
      record.stdoutBytes += chunk.length;
      if (record.stdoutBytes > maxOutputBytes) {
        record.overflow = true;
        emitState(record.watcherId, WATCHER_STATES.OVERFLOW, { runId: record.runId, stdoutBytes: record.stdoutBytes });
        stopChild(record, "output-cap");
        return;
      }
      record.stdoutText += decoder.write(chunk);
      if (/_keepalive|_heartbeat/.test(chunk.toString("utf8"))) record.keepalives += 1;
    });
    child.stderr?.on?.("data", (chunk) => {
      if (record.stopped || record.killed) return;
      record.stderrBytes += chunk.length;
      if (record.stderrBytes + record.stdoutBytes > maxOutputBytes) {
        emitState(record.watcherId, WATCHER_STATES.OVERFLOW, { runId: record.runId });
        stopChild(record, "output-cap");
        return;
      }
      if (/_keepalive|_heartbeat/.test(chunk.toString("utf8"))) record.keepalives += 1;
    });
    const onExit = (code) => {
      if (record.stopped) return;
      const normalExit = code === 0 || code === void 0;
      const text = record.stdoutText.slice(0, maxOutputBytes);
      record.stdoutText = "";
      const parsed = parseCheckDocument(text, record.runId);
      record.unrecognized += parsed.unrecognized;
      for (const delivery of parsed.deliveries) handleDelivery(record, delivery);
      emitState(record.watcherId, WATCHER_STATES.EXITED, { runId: record.runId, code: code ?? null, envelopeOk: parsed.envelopeOk, deliveries: parsed.deliveries.length, error: parsed.error });
      if (record.stopped || record.killed) return;
      if (record.overflow) return;
      if (record.killed) return;
      if (normalExit && parsed.envelopeOk !== false) {
        if (parsed.deliveries.length === 0) {
          record.lastDeliveryIds = null;
          record.reopenStreak = 0;
        }
        record.backoffAttempt = 0;
        const batchIds = parsed.deliveries.map((d) => String(d.deliveryId)).sort().join(",");
        if (batchIds === record.lastDeliveryIds) record.reopenStreak += 1;
        else record.reopenStreak = 0;
        if (parsed.deliveries.length > 0) record.lastDeliveryIds = batchIds;
        if (parsed.deliveries.length > 0 && consumeFn !== null) {
          try {
            consumeFn({ runId: record.runId });
          } catch {
          }
        }
        const elapsed = now() - record.launchedAt;
        let reopenDelay = Math.max(0, minReopenMs - elapsed);
        if (record.reopenStreak > 0) {
          const backoff = Math.min(backoffBaseMs * 2 ** (record.reopenStreak - 1), backoffMaxMs);
          if (backoff > reopenDelay) reopenDelay = backoff;
          emitState(record.watcherId, WATCHER_STATES.BACKOFF, { runId: record.runId, reason: "same-batch-unread", streak: record.reopenStreak, delayMs: backoff });
        }
        if (reopenDelay > 0) {
          schedule(() => {
            if (record.stopped || record.killed) return;
            if (!children.has(record.runId)) return;
            launch(record);
          }, reopenDelay);
        } else {
          launch(record);
        }
        return;
      }
      if (typeof onTerminalInvalid === "function" && !record.terminalInvalidNotified && (text || "").includes("stable_pane_required")) {
        record.terminalInvalidNotified = true;
        try {
          onTerminalInvalid();
        } catch {
        }
      }
      record.backoffAttempt += 1;
      const delay = Math.min(backoffBaseMs * 2 ** (record.backoffAttempt - 1), backoffMaxMs);
      emitState(record.watcherId, WATCHER_STATES.BACKOFF, { runId: record.runId, attempt: record.backoffAttempt, delayMs: delay });
      schedule(() => {
        if (record.stopped || record.killed) return;
        if (!children.has(record.runId)) return;
        launch(record);
      }, delay);
    };
    child.on?.("exit", onExit);
    child.on?.("error", (err) => {
      if (record.stopped || record.killed || record.spawnErrored) return;
      record.spawnErrored = true;
      const msg = err instanceof Error ? err.message : String(err ?? "unknown");
      log("watcher.child.spawn-error", { watcherId: record.watcherId, runId: record.runId, message: msg.slice(0, 120) });
      onExit(1);
    });
    if (typeof child.exited?.then === "function") child.exited.then(onExit, onExit);
  }
  function handleDelivery(record, delivery) {
    if (record.observedRuntimeId === null && delivery.runtimeId !== null) record.observedRuntimeId = delivery.runtimeId;
    if (record.runtimeId !== null && delivery.runtimeId !== null && delivery.runtimeId !== record.runtimeId) {
      log("watcher.runtime.changed", { watcherId: record.watcherId, from: record.runtimeId, to: delivery.runtimeId });
      emitState(record.watcherId, WATCHER_STATES.RECONCILED_REQUIRED, { runId: record.runId, expectedRuntimeId: record.runtimeId, seenRuntimeId: delivery.runtimeId });
      record.stopped = true;
      stopChild(record, "runtime-changed");
      return;
    }
    if (record.observedRuntimeId !== null && delivery.runtimeId !== null && delivery.runtimeId !== record.observedRuntimeId) {
      emitState(record.watcherId, WATCHER_STATES.RECONCILED_REQUIRED, { runId: record.runId, expectedRuntimeId: record.observedRuntimeId, seenRuntimeId: delivery.runtimeId });
      record.stopped = true;
      stopChild(record, "runtime-changed");
      return;
    }
    const reqId = requestIdOf(delivery);
    if (delivered.has(reqId)) {
      record.deliveries += 1;
      return;
    }
    delivered.add(reqId);
    record.deliveries += 1;
    try {
      onDelivery(delivery);
    } catch {
      if (buffered.length >= maxBufferedDeliveries) {
        buffered.shift();
        bufferDropped += 1;
      }
      buffered.push(delivery);
    }
  }
  function stop(runId) {
    for (const [key, record] of [...children.entries()]) {
      if (runId !== void 0 && key !== runId) continue;
      record.stopped = true;
      stopChild(record, "stop-called");
      emitState(record.watcherId, WATCHER_STATES.STOPPED, { runId: key });
      children.delete(key);
    }
  }
  function dispose() {
    stop();
    delivered.clear();
    buffered.length = 0;
  }
  function snapshot() {
    return {
      runs: [...children.entries()].map(([runId, r]) => ({
        runId,
        watcherId: r.watcherId,
        killed: r.killed,
        stopped: r.stopped,
        deliveries: r.deliveries,
        keepalives: r.keepalives,
        unrecognized: r.unrecognized,
        stdoutBytes: r.stdoutBytes,
        stderrBytes: r.stderrBytes,
        overflow: r.overflow,
        backoffAttempt: r.backoffAttempt,
        observedRuntimeId: r.observedRuntimeId,
        reopenStreak: r.reopenStreak,
        terminalHandle: r.terminalHandle
      })),
      deliveredCount: delivered.size,
      bufferedCount: buffered.length,
      bufferDropped
    };
  }
  function drainBuffered() {
    return buffered.splice(0, buffered.length);
  }
  return { start, stop, dispose, snapshot, drainBuffered, argvFor };
}

// src/hub-core.ts
function clampWorkerWait(maxWaitMs, pollMs) {
  return {
    maxWaitMs: Math.min(Math.max(maxWaitMs ?? 6e4, 0), 3e5),
    pollMs: Math.max(pollMs ?? 2e3, 250)
  };
}
var OrcaHubCore = class _OrcaHubCore {
  adapter;
  /** Durable run bindings (memory-only when statePath is undefined or null). */
  bindings;
  /** W2696: session affinity for return-wake (last caller + per-run mapping). */
  returnAffinity;
  /** External event writer (inert unless enabled + path resolvable). */
  externalEvents;
  /** Small in-memory correlation maps (bounded) linking dispatchId ↔ runId for events. */
  externalDispatchToRun = /* @__PURE__ */ new Map();
  externalRunToDispatch = /* @__PURE__ */ new Map();
  externalTerminalToDispatch = /* @__PURE__ */ new Map();
  workerSessions;
  journal;
  options;
  constructor(options = {}) {
    this.options = options;
    this.adapter = createOrcaAdapter(options);
    this.bindings = new OrcaRunBindings(options.statePath);
    this.returnAffinity = new ReturnAffinity(affinityPathFor(options.statePath));
    const extCfg = options.externalEvents ?? {};
    const explicitExtPath = typeof extCfg.filePath === "string" && extCfg.filePath.trim() !== "" ? extCfg.filePath : void 0;
    this.externalEvents = new ExternalEventWriter(extCfg.enabled === true ? explicitExtPath ?? defaultExternalEventsPath(options.statePath) : null);
    this.workerSessions = new WorkerSessionRegistry(this.returnAffinity, { listTerminals: async () => (await this.adapter.terminalList()).result, listAgents: async () => (await this.adapter.agentList()).result, ...options.workerSessionLookup ?? {} });
    this.journal = new OrcaJournal(options.journalMax);
  }
  /** Record the creator of a run (only the successful run-create path in tools.ts calls this). */
  noteRunCreator(sessionId, runId) {
    return this.returnAffinity.note(sessionId, runId);
  }
  /** W2698/W2701/W2703: wake target for a delivery — run affinity only. Unknown or missing
   *  runId returns undefined (ledger-only); there is intentionally NO last-caller guess. */
  wakeTargetSessionFor(runId) {
    return this.returnAffinity.forRun(runId);
  }
  emit(kind, input, call) {
    const event = { kind, op: call.verb, input, result: call.result, at: Date.now() };
    this.options.onEvent?.(event);
    this.options.onLedger?.({ ...event, phase: "done" });
    const runId = typeof input.runId === "string" ? input.runId : isRecord(call.result) && typeof call.result.runId === "string" ? call.result.runId : void 0;
    const taskId = typeof input.taskId === "string" ? input.taskId : isRecord(call.result) && typeof call.result.taskId === "string" ? call.result.taskId : void 0;
    const dispatchId = typeof input.dispatchId === "string" ? input.dispatchId : isRecord(call.result) && typeof call.result.dispatchId === "string" ? call.result.dispatchId : void 0;
    const gateId = typeof input.gateId === "string" ? input.gateId : isRecord(call.result) && typeof call.result.gateId === "string" ? call.result.gateId : void 0;
    this.journal.append({
      at: event.at,
      kind,
      phase: "done",
      op: call.verb,
      ...runId !== void 0 ? { runId } : {},
      ...taskId !== void 0 ? { taskId } : {},
      ...dispatchId !== void 0 ? { dispatchId } : {},
      ...gateId !== void 0 ? { gateId } : {}
    });
  }
  emitPlan(kind, input) {
    this.options.onLedger?.({ kind, phase: "planned", input, at: Date.now() });
    const plannedRunId = typeof input.runId === "string" ? input.runId : void 0;
    const plannedTaskId = typeof input.taskId === "string" ? input.taskId : void 0;
    this.journal.append({
      at: Date.now(),
      kind,
      phase: "planned",
      ...plannedRunId !== void 0 ? { runId: plannedRunId } : {},
      ...plannedTaskId !== void 0 ? { taskId: plannedTaskId } : {}
    });
  }
  async status(remote) {
    return this.adapter.status(remote);
  }
  /**
   * Resolve a sender terminal handle when the host was not given ORCA_TERMINAL_HANDLE.
   * Lists live terminals and picks the first usable handle; never invents one.
   */
  async resolveSenderHandle(worktree) {
    const call = await this.adapter.terminalList(worktree);
    const rows = arrayField(call.result, "terminals", "items") ?? [];
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const record = row;
      const handle = stringField(record, "handle");
      if (handle) return handle;
    }
    return void 0;
  }
  /** Create a dedicated Orca coordinator terminal (ledgered) and return its handle. */
  async createSenderTerminal(input = {}) {
    const result = await this.mutating("terminal-created", { ...input }, () => this.adapter.terminalCreate(input));
    const record = result;
    const terminal = record.terminal && typeof record.terminal === "object" ? record.terminal : void 0;
    const handle = stringField(record, "handle") ?? stringField(terminal, "handle");
    if (!handle) throw new OrcaHubError("unparseable", "Orca terminal-create returned no terminal handle", { verb: "terminal-create", result });
    return handle;
  }
  async createRun(objective, remote) {
    if (!objective || objective.trim() === "") throw new OrcaHubError("invalid-argument", "createRun requires a non-empty objective");
    this.emitPlan("run-created", { objective });
    let call;
    let run;
    let runId;
    try {
      call = await this.adapter.runCreate(objective, remote);
      run = normalizeRun(call.result);
      runId = stringField(call.result, "runId", "run_id") ?? (run ? stringField(run, "id") : void 0);
      if (!runId) throw new OrcaHubError("unparseable", "Orca run-create returned no run id", { verb: "run-create", result: call.result });
    } catch (error) {
      this.failJournal("run-created", error);
      throw error;
    }
    const result = { ...call.result, ...run, runId };
    this.bindings.bind(runId, { objective });
    if (this.returnWatcher) {
      try {
        this.returnWatcher.start({ runId });
      } catch (error) {
      }
    }
    this.emit("run-created", { objective }, { ...call, result });
    return result;
  }
  async runShow(runId, remote) {
    const call = await this.adapter.runShow(runId, remote);
    return call.result;
  }
  async listRuns(remote) {
    const call = await this.adapter.runList(remote);
    const raw = arrayField(call.result, "runs", "items");
    if (raw === void 0) {
      throw new OrcaHubError("unparseable", "Orca run-list returned no runs/items array \u2014 cannot verify bindings", { verb: "run-list", result: call.result });
    }
    return raw.map((item) => normalizeRun(item)).filter((v) => v !== void 0);
  }
  async bindRun(runId, remote) {
    const result = await this.mutating("run-bound", { runId }, () => this.adapter.runUse(runId, remote));
    this.bindings.bind(runId);
    return result;
  }
  /** W2428 (W2426 P1-2): the worker shell inherits the coordinator's env —
   * ORCA_TERMINAL_HANDLE in the worker made unrelated sender tests fail (W2402
   * T2-2/T2-4). The hygiene line is appended to BOTH task content (task-based
   * starts read it from the task) and direct specs (W2420 defect 3). Idempotent:
   * skipped when the text already mentions the variable. */
  static WORKER_ENV_HYGIENE_SUFFIX = "\n\n[\u73AF\u5883\u536B\u751F\uFF08\u56FA\u5B9A\u8FFD\u52A0\uFF09] \u8FD0\u884C\u4EFB\u4F55\u6D4B\u8BD5\u6216\u811A\u672C\u524D\u5148\u6267\u884C\uFF1Aunset ORCA_TERMINAL_HANDLE\uFF08PowerShell\uFF1ARemove-Item Env:ORCA_TERMINAL_HANDLE -ErrorAction SilentlyContinue\uFF09\u3002worker \u58F3\u4F1A\u7EE7\u627F\u534F\u8C03\u8005\u7684\u8BE5\u53D8\u91CF\uFF0C\u4E0D\u6E05\u7A7A\u4F1A\u8BA9\u4E0E\u60A8\u65E0\u5173\u7684 sender \u6D4B\u8BD5\u5931\u8D25\u3002";
  static withWorkerEnvHygiene(text) {
    if (typeof text !== "string" || text.trim() === "") return text;
    if (text.includes("ORCA_TERMINAL_HANDLE")) return text;
    return text + _OrcaHubCore.WORKER_ENV_HYGIENE_SUFFIX;
  }
  async createTask(input) {
    if (!input.spec || input.spec.trim() === "") throw new OrcaHubError("invalid-argument", "createTask requires spec");
    const specWithHygiene = _OrcaHubCore.withWorkerEnvHygiene(input.spec);
    const deps = Array.isArray(input.deps) ? JSON.stringify(input.deps) : input.deps;
    this.emitPlan("task-created", { runId: input.runId, title: input.title, deps });
    let call;
    let task;
    let taskId;
    try {
      call = await this.adapter.taskCreate({ spec: specWithHygiene, taskTitle: input.title, displayName: input.displayName, deps, parent: input.parent, run: input.runId, pairingCode: input.pairingCode, environment: input.environment });
      task = normalizeTask(call.result);
      taskId = stringField(call.result, "taskId", "id", "task_id") ?? (task ? stringField(task, "id") : void 0);
      if (!taskId) throw new OrcaHubError("unparseable", "Orca task-create returned no task id", { verb: "task-create", result: call.result });
    } catch (error) {
      this.failJournal("task-created", error);
      throw error;
    }
    const result = { ...call.result, ...task, taskId };
    this.emit("task-created", { runId: input.runId, title: input.title }, { ...call, result });
    return result;
  }
  async listTasks(input = {}) {
    const call = await this.adapter.taskList({ run: input.runId, status: input.status, ready: input.ready, brief: input.brief, pairingCode: input.pairingCode, environment: input.environment });
    const raw = arrayField(call.result, "tasks", "items") ?? [];
    return raw.map((item) => normalizeTask(item)).filter((v) => v !== void 0);
  }
  async updateTask(input) {
    if (input.note === void 0 && (!input.taskId || !input.status)) throw new OrcaHubError("invalid-argument", "updateTask requires taskId and status (or note for the passive-progress form)");
    this.emitPlan("task-updated", { taskId: input.taskId, status: input.status, note: input.note, runId: input.runId });
    let call;
    try {
      call = await this.adapter.taskUpdate({ id: input.taskId, status: input.status, result: input.result, note: input.note, run: input.runId, pairingCode: input.pairingCode, environment: input.environment });
    } catch (error) {
      this.failJournal("task-updated", error);
      throw error;
    }
    this.emit("task-updated", { taskId: input.taskId, status: input.status, note: input.note }, call);
    return call.result;
  }
  async startWorker(input) {
    const defaults = this.options.workerDefaults ?? {};
    const agent = (input.agent ?? defaults.agent ?? "").trim();
    if (!agent) throw new OrcaHubError("no-agent", "startWorker requires agent (no config default set)");
    if (!input.taskId && !input.spec) throw new OrcaHubError("invalid-argument", "startWorker requires taskId or spec");
    const spec = _OrcaHubCore.withWorkerEnvHygiene(input.spec);
    const deps = Array.isArray(input.deps) ? JSON.stringify(input.deps) : input.deps;
    this.emitPlan("worker-started", { runId: input.runId, taskId: input.taskId, agent, name: input.name });
    let call;
    let dispatchId;
    let worker;
    try {
      call = await this.adapter.workerStart({
        run: input.runId,
        task: input.taskId,
        spec,
        agent,
        model: input.model ?? defaults.model,
        effort: input.effort ?? defaults.effort,
        worktree: input.worktree,
        name: input.name,
        repo: input.repo,
        baseBranch: input.baseBranch,
        setup: input.setup,
        taskTitle: input.title,
        displayName: input.displayName,
        deps,
        parent: input.parent,
        keepOpen: input.keepOpen,
        timeoutMs: input.timeoutMs,
        item: input.item,
        on: input.on,
        retryOf: input.retryOf,
        for: input.for,
        comment: input.comment,
        pairingCode: input.pairingCode,
        environment: input.environment
      });
      const worker2 = normalizeWorker(call.result);
      dispatchId = stringField(call.result, "dispatchId", "id", "dispatch_id") ?? (worker2 ? stringField(worker2, "dispatchId") : void 0);
      if (!dispatchId) throw new OrcaHubError("unparseable", "Orca worker-start returned no dispatch id", { verb: "worker-start", result: call.result });
    } catch (error) {
      const runId = typeof input.runId === "string" && input.runId !== "" ? input.runId : void 0;
      this.emitExternal({
        source: "orca-hub",
        type: "worker-failed",
        at: (/* @__PURE__ */ new Date()).toISOString(),
        ...runId !== void 0 ? { runId } : {},
        ...runId !== void 0 && this.returnAffinity.forRun(runId) !== void 0 ? { callerSessionId: this.returnAffinity.forRun(runId) } : {},
        detail: { phase: "worker-start", agent, errorCode: error instanceof OrcaHubError ? error.code : "runtime-error" }
      });
      this.failJournal("worker-started", error);
      throw error;
    }
    const result = {
      ...call.result,
      ...worker,
      dispatchId,
      agent: stringField(call.result, "agent") ?? agent
    };
    this.emit("worker-started", { runId: input.runId, taskId: input.taskId, agent }, { ...call, result });
    try {
      const runId = typeof input.runId === "string" && input.runId !== "" ? input.runId : stringField(result, "runId", "run_id");
      const workerSessionId = await this.workerSessions.onStart({ dispatchId, runId, result, agent, externalEnabled: this.externalEvents.enabled });
      if (runId !== void 0) this.trackExternalDispatch(runId, dispatchId, stringField(result, "terminal"));
      const stateValue = stringField(result, "state");
      this.emitExternal({
        source: "orca-hub",
        type: "worker-started",
        at: (/* @__PURE__ */ new Date()).toISOString(),
        ...runId !== void 0 ? { runId } : {},
        dispatchId,
        ...workerSessionId !== void 0 ? { workerSessionId } : {},
        ...runId !== void 0 && this.returnAffinity.forRun(runId) !== void 0 ? { callerSessionId: this.returnAffinity.forRun(runId) } : {},
        ...typeof input.name === "string" && input.name !== "" ? { subject: input.name } : {},
        detail: { agent, ...stateValue !== void 0 ? { state: stateValue } : {} }
      }, "worker-started:" + dispatchId);
    } catch {
    }
    return result;
  }
  async showWorker(dispatchId, remote) {
    const call = await this.adapter.workerShow(dispatchId, remote);
    const worker = normalizeWorker(call.result);
    return worker ? { ...call.result, ...worker, dispatchId: stringField(worker, "dispatchId") ?? dispatchId } : call.result;
  }
  async readWorker(dispatchId, input = {}) {
    const call = await this.adapter.workerRead(dispatchId, input.source, input.cursor, input.limit, { pairingCode: input.pairingCode, environment: input.environment });
    return call.result;
  }
  async stopWorker(dispatchId, remote) {
    try {
      const result = await this.mutating("worker-stopped", { dispatchId }, () => this.adapter.workerStop(dispatchId, remote));
      this.emitExternalWorkerEnd("stop", dispatchId, "stop");
      return result;
    } catch (error) {
      this.emitExternalWorkerFailure("worker-stop", dispatchId, error);
      throw error;
    }
  }
  async releaseWorker(dispatchId, remote) {
    try {
      const result = await this.mutating("worker-released", { dispatchId }, () => this.adapter.workerRelease(dispatchId, remote));
      this.emitExternalWorkerEnd("release", dispatchId, "release");
      return result;
    } catch (error) {
      this.emitExternalWorkerFailure("worker-release", dispatchId, error);
      throw error;
    }
  }
  emitExternal(event, dedupeKey) {
    try {
      this.externalEvents.append(event, dedupeKey);
    } catch {
    }
  }
  trackExternalDispatch(runId, dispatchId, terminal) {
    this.externalDispatchToRun.set(dispatchId, runId);
    const prev = this.externalRunToDispatch.get(runId);
    if (prev === void 0) this.externalRunToDispatch.set(runId, [dispatchId]);
    else if (!prev.includes(dispatchId)) prev.push(dispatchId);
    if (terminal !== void 0) this.externalTerminalToDispatch.set(terminal, dispatchId);
    while (this.externalDispatchToRun.size > 500) {
      const oldest = this.externalDispatchToRun.keys().next().value;
      if (typeof oldest !== "string") break;
      this.externalDispatchToRun.delete(oldest);
    }
    while (this.externalRunToDispatch.size > 500) {
      const oldest = this.externalRunToDispatch.keys().next().value;
      if (typeof oldest !== "string") break;
      this.externalRunToDispatch.delete(oldest);
    }
  }
  /** Worker session id by dispatch first (exact worker), falling back to run affinity. */
  workerSessionForExternal(dispatchId, runId) {
    return this.workerSessions.forDispatch(dispatchId, runId);
  }
  workerSessionMissReason(dispatchId) {
    return this.workerSessions.missReason(dispatchId);
  }
  /** dispatchId associated with a run's hub-started external worker when unique (undefined when ambiguous for multi-worker runs). */
  externalDispatchIdForRun(runId) {
    const list = typeof runId === "string" && runId !== "" ? this.externalRunToDispatch.get(runId) : void 0;
    return list !== void 0 && list.length === 1 ? list[0] : void 0;
  }
  /** dispatchId for a worker terminal handle (delivery.fromHandle) — exact, no run-level guess. */
  externalDispatchIdForHandle(handle) {
    return typeof handle === "string" && handle !== "" ? this.externalTerminalToDispatch.get(handle) : void 0;
  }
  emitExternalWorkerEnd(phase, dispatchId, action) {
    this.workerSessions.cancel(dispatchId);
    const runId = this.externalDispatchToRun.get(dispatchId);
    const workerSessionId = this.workerSessions.forDispatch(dispatchId, runId);
    const callerSessionId2 = runId !== void 0 ? this.returnAffinity.forRun(runId) : void 0;
    this.emitExternal({
      source: "orca-hub",
      type: "worker-stopped",
      at: (/* @__PURE__ */ new Date()).toISOString(),
      dispatchId,
      ...runId !== void 0 ? { runId } : {},
      ...workerSessionId !== void 0 ? { workerSessionId } : {},
      ...callerSessionId2 !== void 0 ? { callerSessionId: callerSessionId2 } : {},
      detail: { phase, action }
    }, "worker-stopped:" + dispatchId + ":" + action);
  }
  emitExternalWorkerFailure(phase, dispatchId, error) {
    const runId = this.externalDispatchToRun.get(dispatchId);
    const callerSessionId2 = runId !== void 0 ? this.returnAffinity.forRun(runId) : void 0;
    this.emitExternal({
      source: "orca-hub",
      type: "worker-failed",
      at: (/* @__PURE__ */ new Date()).toISOString(),
      dispatchId,
      ...runId !== void 0 ? { runId } : {},
      ...callerSessionId2 !== void 0 ? { callerSessionId: callerSessionId2 } : {},
      detail: { phase, errorCode: error instanceof OrcaHubError ? error.code : "runtime-error" }
    });
  }
  async createGate(input) {
    const options = Array.isArray(input.options) ? JSON.stringify(input.options) : input.options;
    this.emitPlan("gate-created", { taskId: input.taskId, question: input.question });
    let call;
    let gateId;
    try {
      call = await this.adapter.gateCreate({ task: input.taskId, question: input.question, options, pairingCode: input.pairingCode, environment: input.environment });
      gateId = stringField(call.result, "gateId", "id", "gate_id");
      if (!gateId) throw new OrcaHubError("unparseable", "Orca gate-create returned no gate id", { verb: "gate-create", result: call.result });
    } catch (error) {
      this.failJournal("gate-created", error);
      throw error;
    }
    const result = { ...call.result, gateId };
    this.emit("gate-created", { taskId: input.taskId }, { ...call, result });
    return result;
  }
  async resolveGate(gateId, resolution, remote) {
    this.emitPlan("gate-resolved", { gateId });
    let call;
    try {
      call = await this.adapter.gateResolve(gateId, resolution, remote);
    } catch (error) {
      this.failJournal("gate-resolved", error);
      throw error;
    }
    this.emit("gate-resolved", { gateId }, call);
    return call.result;
  }
  /** Selector verbs resolve the Orca workspace from cwd when --run is absent (R1). */
  async withRunHint(runId, call) {
    try {
      return await call();
    } catch (error) {
      if (error instanceof OrcaHubError && error.detail?.orcaCode === "run_not_found") {
        const stale = runId ?? this.bindings.active();
        const known = stale === void 0 ? [] : this.bindings.list().map((b) => b.runId);
        throw new OrcaHubError(error.code, `Orca has no run ${JSON.stringify(runId ?? "")} (run_not_found) \u2014 the binding is stale; run-bindings reports stale bindings and clears the stale active pointer on its next call`, {
          ...error.detail,
          staleRunId: stale,
          knownRunIds: known,
          activeRunIdCleared: stale ?? false
        });
      }
      if (error instanceof OrcaHubError && error.detail?.orcaCode === "selector_ambiguous") {
        const active = this.bindings.active();
        const hint = active ? ` \u2014 pass runId (active binding: ${active}) or configure cwd` : " \u2014 pass runId or configure cwd (adapter cwd option / ORCA_CWD)";
        throw new OrcaHubError(error.code, error.message + hint, { ...error.detail, activeRunId: active });
      }
      throw error;
    }
  }
  async listGates(runId, remote) {
    return this.withRunHint(runId, async () => {
      const call = await this.adapter.gateList(runId, remote);
      return arrayField(call.result, "gates", "items") ?? [];
    });
  }
  /** Poll worker-show until the state leaves the active set, an error surfaces, attention appears (e.g. ["input"]), or the deadline passes. */
  async waitWorker(dispatchId, input = {}) {
    const { maxWaitMs: cap, pollMs } = clampWorkerWait(input.maxWaitMs, input.pollMs);
    const activeStates = input.untilStates ?? ["starting", "starting_agent", "ready", "dispatched", "running", "queued", "live"];
    const started = Date.now();
    const deadline = started + cap;
    let polls = 0;
    for (; ; ) {
      let shown;
      try {
        shown = await this.showWorker(dispatchId);
      } catch (error) {
        if (error instanceof OrcaHubError) {
          return { dispatchId, state: "error", orcaCode: error.detail?.orcaCode, message: error.message, wait: { polls, elapsedMs: Date.now() - started, timedOut: false } };
        }
        throw error;
      }
      polls += 1;
      const state = stringField(shown, "state") ?? stringField(shown.worker, "state");
      if (state === void 0 || !activeStates.includes(state)) {
        return { ...shown, wait: { polls, elapsedMs: Date.now() - started, timedOut: false } };
      }
      const attention = arrayField(shown, "attention") ?? arrayField(shown.raw, "attention");
      if (attention !== void 0 && attention.length > 0) return { ...shown, wait: { polls, elapsedMs: Date.now() - started, timedOut: false, reason: "attention" } };
      if (Date.now() >= deadline) {
        return { ...shown, wait: { polls, elapsedMs: Date.now() - started, timedOut: true } };
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(pollMs, deadline - Date.now())));
    }
  }
  /** W2401: validated coordinator handle for async consumers (the watcher's
   * terminalHandleProvider) — verifies the cached autoFrom (throttled) and
   * re-resolves per the W2383 rules when dead; undefined when nothing resolves
   * (fail-closed). */
  async ensureSenderHandle() {
    try {
      await this.adapter.ensureSender();
    } catch {
    }
    return this.senderHandle;
  }
  /** W2401: drop the cached coordinator handle (stale terminal) — the next sender
   * verb re-resolves per the W2383 rules. Explicit config/env identities untouched. */
  invalidateSender() {
    this.adapter.invalidateSender();
  }
  /** Selector verbs need an explicit run when the cwd is not deliberately configured. */
  cwdConfigured() {
    return this.adapter.cwdConfigured;
  }
  /** W2110: the hub's own coordinator handle (check identifies its mailbox by it). */
  get senderHandle() {
    return this.adapter.senderHandle;
  }
  /** W2443: the configured worker-start agent default (for the tool layer's
   * optionality check); undefined when unset. */
  get workerAgentDefault() {
    return this.options.workerDefaults?.agent;
  }
  listBindings() {
    return this.bindings.list();
  }
  activeRunId() {
    return this.bindings.active();
  }
  setActiveRun(runId) {
    return this.bindings.setActive(runId);
  }
  /** W2095: clear the active binding when it no longer exists in Orca. Returns the cleared id. */
  clearActiveRun() {
    return this.bindings.clearActive();
  }
  ledger(filter = {}) {
    return this.journal.list(filter);
  }
  /** W2330: message-return wiring (phase 3) — null unless attach enabled it. */
  returnLedger = null;
  returnWatcher = null;
  onReturnDelivery = null;
  /**
   * Reconcile one Run mailbox after a restart (W2323 §4.1.5): consuming
   * `inbox --run <id> --full` sweep, de-duplicated through the ledger, each
   * message delivered through the same onDelivery chain as the watcher.
   * @param {string} runId - the Run whose mailbox is being swept.
   */
  async reconcileRunMailbox(runId) {
    if (!this.returnLedger) throw new OrcaHubError("policy", "message return is not enabled (config.messageReturn.enabled)");
    const call = await this.adapter.inbox(runId, void 0, true);
    const result = call.result;
    const containers = [];
    if (Array.isArray(result)) containers.push(...result);
    else if (isRecord(result)) {
      for (const key of ["messages", "items", "deliveries", "results"]) {
        const v = result[key];
        if (Array.isArray(v)) containers.push(...v);
      }
    }
    let delivered = 0;
    let scanned = 0;
    for (const item of containers) {
      const { delivery } = normalizeMessage(item, runId);
      if (delivery === null) continue;
      scanned += 1;
      const rec = this.returnLedger.recordPending(delivery);
      if (rec.status === "delivered") continue;
      const ok = this.onReturnDelivery ? await this.onReturnDelivery(delivery) : false;
      if (ok) {
        this.returnLedger.markDelivered(rec.requestId);
        delivered += 1;
      } else this.returnLedger.markFailed(rec.requestId, "deliverer absent or failed");
    }
    return { scanned, delivered, pending: this.returnLedger.listPending(runId).length };
  }
  /** Runtime status of the message-return wiring (ids/timings only — never bodies). */
  runtimeReturnStatus() {
    return {
      watcher: this.returnWatcher?.snapshot() ?? null,
      ledger: this.returnLedger?.snapshot() ?? null,
      pending: this.returnLedger?.listPending() ?? []
    };
  }
  /**
   * W2333: record the message ids a Bot consumed through its own check/inbox
   * read into the ledger (as delivered), so the return pipeline never
   * re-delivers them. Best-effort: ledger absent or shape unknown → no-op.
   */
  recordConsumedMessages(result, runId) {
    if (!this.returnLedger) return 0;
    let count = 0;
    const containers = [];
    if (Array.isArray(result)) containers.push(...result);
    else if (isRecord(result)) {
      for (const key of ["messages", "items", "deliveries", "results"]) {
        const v = result[key];
        if (Array.isArray(v)) containers.push(...v);
      }
    }
    for (const item of containers) {
      const { delivery } = normalizeMessage(item, runId ?? "");
      if (delivery === null) continue;
      if (!delivery.runId) continue;
      this.returnLedger.markSeen(delivery);
      count += 1;
    }
    return count;
  }
  /**
   * W2333 方案 A：结果回流账本的只读出口——列出未投递交付（可按 runId 过滤），
   * 返回即视为已消费（幂等：同 id 二次调用不再出现）。纯账本动作，不 spawn CLI。
   */
  returnPendingList(runId) {
    if (!this.returnLedger) throw new OrcaHubError("policy", "message return is not enabled (config.messageReturn.enabled)");
    const pending = this.returnLedger.listPending(runId);
    const deliveries = [];
    for (const rec of pending) {
      deliveries.push({
        deliveryId: rec.deliveryId,
        type: rec.type,
        runtimeId: rec.runtimeId,
        runId: rec.runId,
        fromHandle: rec.fromHandle ?? null,
        subject: rec.subject ?? null,
        body: rec.body ?? null,
        payload: rec.payload ?? null,
        observedAt: rec.observedAt
      });
      this.returnLedger.markDelivered(String(rec.requestId));
    }
    return { ...runId ? { runId } : {}, count: deliveries.length, deliveries };
  }
  async inbox(runId, remote, full) {
    const call = await this.adapter.inbox(runId, remote, full);
    try {
      this.recordConsumedMessages(call.result, runId);
    } catch {
    }
    return call.result;
  }
  async mutating(kind, input, call) {
    this.emitPlan(kind, input);
    try {
      const result = await call();
      this.emit(kind, input, result);
      return result.result;
    } catch (error) {
      this.journal.append({
        at: Date.now(),
        kind,
        phase: "failed",
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }
  /** W2108: legacy emit sites (createRun etc.) record the same terminal failure. */
  failJournal(kind, error) {
    this.journal.append({
      at: Date.now(),
      kind,
      phase: "failed",
      error: error instanceof Error ? error.message : String(error)
    });
  }
};

// src/hub-p1.ts
var OrcaHubP1 = class extends OrcaHubCore {
  async runCurrent(full, remote) {
    return (await this.adapter.runCurrent(full, remote)).result;
  }
  async sendMail(input) {
    return this.mutating("mail-sent", { ...input }, () => this.adapter.sendMail(input));
  }
  async checkMail(input) {
    const call = await this.adapter.checkMail(input);
    try {
      this.recordConsumedMessages?.(call.result, typeof input?.run === "string" ? input.run : void 0);
    } catch {
    }
    return await this.mutating("mail-checked", { ...input }, async () => call);
  }
  /**
   * W2339 (W2338 blocker): the message-return watcher's own consume step.
   * A default-mode check CONSUMES the batch in Orca (marks it read) — but it
   * must NOT go through checkMail's "the Bot consumed it" ledger path: that
   * flipped the pending records the watcher had just written into delivered
   * (same dedup key after W2337), and return-pending came back empty. No
   * ledger recording, no journal row — this is an internal mechanism, not an
   * external effect of a Bot turn.
   */
  async consumeMailForReturn(input) {
    const call = await this.adapter.checkMail(input);
    return call.result;
  }
  async askCoordinator(input) {
    return this.mutating("asked", { ...input }, () => this.adapter.askCoordinator(input));
  }
  async replyMail(input) {
    return this.mutating("mail-replied", { ...input }, () => this.adapter.replyMail(input));
  }
  async dispatchTask(input) {
    return this.mutating("dispatched", { ...input }, () => this.adapter.dispatchTask(input));
  }
  async dispatchShow(input) {
    return (await this.adapter.dispatchShow(input)).result;
  }
  async brief(dispatchId, remote) {
    return (await this.adapter.brief(dispatchId, remote)).result;
  }
  async workerList(input = {}) {
    return (await this.adapter.workerList(input)).result;
  }
  async workerKeepOpen(dispatchId, remote) {
    return this.mutating("worker-kept-open", { dispatchId }, () => this.adapter.workerKeepOpen(dispatchId, remote));
  }
  async workerAbandon(dispatchId, remote) {
    return this.mutating("worker-abandoned", { dispatchId }, () => this.adapter.workerAbandon(dispatchId, remote));
  }
  async requestShow(requestId, remote) {
    return (await this.adapter.requestShow(requestId, remote)).result;
  }
  async denyPrompt(input) {
    return this.mutating("prompt-denied", { ...input }, () => this.adapter.denyPrompt(input));
  }
  async resetScope(scope, remote) {
    return this.mutating("orchestration-reset", { scope }, () => this.adapter.resetScope(scope, remote));
  }
  async worktreeList(input = {}) {
    return (await this.adapter.worktreeList(input)).result;
  }
  async worktreeCreate(input) {
    return this.mutating("worktree-created", { ...input }, () => this.adapter.worktreeCreate(input));
  }
  async worktreeShow(worktree) {
    return (await this.adapter.worktreeShow(worktree)).result;
  }
  async worktreeRm(input) {
    return this.mutating("worktree-removed", { ...input }, () => this.adapter.worktreeRm(input));
  }
  async worktreePs(input = {}) {
    return (await this.adapter.worktreePs(input)).result;
  }
  async terminalRead(input = {}) {
    return (await this.adapter.terminalRead(input)).result;
  }
  async terminalSendText(input) {
    return this.mutating("terminal-input", { ...input }, () => this.adapter.terminalSendText(input));
  }
  async terminalWaitFor(input) {
    return (await this.adapter.terminalWaitFor(input)).result;
  }
  async terminalCloseTarget(input) {
    return this.mutating("terminal-closed", { ...input }, () => this.adapter.terminalCloseTarget(input));
  }
  async agentInstalled(input = {}) {
    return (await this.adapter.agentInstalled(input)).result;
  }
  async agentModels(input) {
    return (await this.adapter.agentModels(input)).result;
  }
  async agentLaunch(input) {
    return this.mutating("agent-launched", { ...input }, () => this.adapter.agentLaunch(input));
  }
  async agentList(input = {}) {
    return (await this.adapter.agentList(input)).result;
  }
  async agentShow(sessionId) {
    return (await this.adapter.agentShow(sessionId)).result;
  }
  async agentRead(sessionId, limit) {
    return (await this.adapter.agentRead(sessionId, limit)).result;
  }
  async agentSendText(input) {
    return this.mutating("agent-messaged", { ...input }, () => this.adapter.agentSendText(input));
  }
  async agentWaitTurn(input) {
    return (await this.adapter.agentWaitTurn(input)).result;
  }
  async fileDiff(input) {
    return this.mutating("file-diff-opened", { ...input }, () => this.adapter.fileDiff(input));
  }
  /**
   * W2107: shape the 462KB agent-context document into caller-sized views.
   * Default: command names only. query: matching entries with full fields.
   * detail: the whole document (large receipt — description warns).
   */
  /** W2125: allow a worker's prompt — Orca's own gate refusal surfaces fail-closed. */
  async approvePrompt(input) {
    return this.mutating("prompt-approved", { ...input }, () => this.adapter.approvePrompt(input));
  }
  async projectList() {
    return (await this.adapter.projectList()).result;
  }
  async projectSetups(input = {}) {
    return (await this.adapter.projectSetups(input)).result;
  }
  async projectSetupExistingFolder(input) {
    return this.mutating("project-imported", { ...input }, () => this.adapter.projectSetupExistingFolder(input));
  }
  async repoAdd(input) {
    return this.mutating("repo-added", { ...input }, () => this.adapter.repoAdd(input));
  }
  async repoList() {
    return (await this.adapter.repoList()).result;
  }
  async repoShow(repoSelector) {
    return (await this.adapter.repoShow(repoSelector)).result;
  }
  async referenceAdd(input) {
    return this.mutating("reference-added", { ...input }, () => this.adapter.referenceAdd(input));
  }
  async referenceRemove(input) {
    return this.mutating("reference-removed", { ...input }, () => this.adapter.referenceRemove(input));
  }
  async artifactsShare(input) {
    return this.mutating("artifact-shared", { ...input }, () => this.adapter.artifactsShare(input));
  }
  async artifactsUpdate(input) {
    return this.mutating("artifact-updated", { ...input }, () => this.adapter.artifactsUpdate(input));
  }
  async artifactsDelete(input) {
    return this.mutating("artifact-deleted", { ...input }, () => this.adapter.artifactsDelete(input));
  }
  async artifactsUnshare(input) {
    return this.mutating("artifact-unshared", { ...input }, () => this.adapter.artifactsUnshare(input));
  }
  async clipboardWrite(input) {
    return this.mutating("clipboard-written", { ...input }, () => this.adapter.clipboardWrite(input));
  }
  async open(input) {
    return this.mutating("opened", { ...input }, () => this.adapter.open(input));
  }
  async openUrl(input) {
    return this.mutating("url-opened", { ...input }, () => this.adapter.openUrl(input));
  }
  async pdf(input) {
    return this.mutating("pdf-saved", { ...input }, () => this.adapter.pdf(input));
  }
  async reload(input) {
    return this.mutating("page-reloaded", { ...input }, () => this.adapter.reload(input));
  }
  async windowFocus(input) {
    return this.mutating("window-focused", { ...input }, () => this.adapter.windowFocus(input));
  }
  async pluginTypes(input) {
    return this.mutating("plugin-types-generated", { ...input }, () => this.adapter.pluginTypes(input));
  }
  async pluginDevInspect(input) {
    return this.mutating("plugin-dev-inspected", { ...input }, () => this.adapter.pluginDevInspect(input));
  }
  async pluginOpen(input) {
    return this.mutating("plugin-opened", { ...input }, () => this.adapter.pluginOpen(input));
  }
  async pluginCreate(input) {
    return this.mutating("plugin-created", { ...input }, () => this.adapter.pluginCreate(input));
  }
  async pluginShot(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("plugin-shot-captured", { ...ledgerInput }, () => this.adapter.pluginShot(input));
  }
  async terminalShow(input = {}) {
    return (await this.adapter.terminalShow(input)).result;
  }
  async terminalRename(input) {
    return this.mutating("terminal-renamed", { ...input }, () => this.adapter.terminalRename(input));
  }
  async chatRename(input) {
    const ledgerInput = { name: input.name, ...input.sessionId !== void 0 ? { sessionId: input.sessionId } : {} };
    return this.mutating("chat-renamed", ledgerInput, () => this.adapter.chatRename(input));
  }
  async hostName(input = {}) {
    if (input.name === void 0) return (await this.adapter.hostName(input)).result;
    return this.mutating("host-name-set", { name: input.name }, () => this.adapter.hostName(input));
  }
  async botChatsOpen(input) {
    const ledgerInput = { chat: input.chat, ...input.bot !== void 0 ? { bot: input.bot } : {}, ...input.focus !== void 0 ? { focus: input.focus } : {} };
    return this.mutating("bot-chat-opened", ledgerInput, () => this.adapter.botChatsOpen(input));
  }
  async botCreate(input) {
    return this.mutating("bot-create-offer", { ...input }, () => this.adapter.botCreate(input));
  }
  async botComposioSetup(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("bot-composio-setup", ledgerInput, () => this.adapter.botComposioSetup(input));
  }
  async botComposioEvents(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("bot-composio-events", ledgerInput, () => this.adapter.botComposioEvents(input));
  }
  async botToolsConnect(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("bot-tools-connected", ledgerInput, () => this.adapter.botToolsConnect(input));
  }
  async botPost(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("bot-posted", ledgerInput, () => this.adapter.botPost(input));
  }
  async botReply(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("bot-replied", ledgerInput, () => this.adapter.botReply(input));
  }
  async botImportPlan(input) {
    return this.mutating("bot-import-plan-card", { ...input }, () => this.adapter.botImportPlan(input));
  }
  async botImportDone(input) {
    return this.mutating("bot-import-done-card", { ...input }, () => this.adapter.botImportDone(input));
  }
  async botGoogleSetupStart(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("bot-google-setup-started", ledgerInput, () => this.adapter.botGoogleSetupStart(input));
  }
  async botGoogleSetupStep(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("bot-google-setup-step", ledgerInput, () => this.adapter.botGoogleSetupStep(input));
  }
  async botGoogleSetupSet(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("bot-google-setup-set", ledgerInput, () => this.adapter.botGoogleSetupSet(input));
  }
  async botGoogleSetupAnswer(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("bot-google-setup-answered", ledgerInput, () => this.adapter.botGoogleSetupAnswer(input));
  }
  async botGoogleSetupDone(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("bot-google-setup-done", ledgerInput, () => this.adapter.botGoogleSetupDone(input));
  }
  async botGoogleSetupFail(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("bot-google-setup-failed", ledgerInput, () => this.adapter.botGoogleSetupFail(input));
  }
  async automationsWatchPr(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("automation-watch-pr-created", ledgerInput, () => this.adapter.automationsWatchPr(input));
  }
  async docsAppend(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("doc-appended", ledgerInput, () => this.adapter.docsAppend(input));
  }
  async sheetsCreate(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("sheet-created", ledgerInput, () => this.adapter.sheetsCreate(input));
  }
  async sheetsAppend(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("sheet-appended", ledgerInput, () => this.adapter.sheetsAppend(input));
  }
  async driveUpload(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("drive-uploaded", ledgerInput, () => this.adapter.driveUpload(input));
  }
  async skillsShare(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("skill-shared", ledgerInput, () => this.adapter.skillsShare(input));
  }
  async botGoogleSetupNeedUser(input) {
    const ledgerInput = { step: input.step, note: input.note };
    return this.mutating("bot-google-setup-need-user", ledgerInput, () => this.adapter.botGoogleSetupNeedUser(input));
  }
  async tabProfileCreate(input) {
    return this.mutating("tab-profile-created", { ...input }, () => this.adapter.tabProfileCreate(input));
  }
  async tabProfileSet(input) {
    return this.mutating("tab-profile-set", { ...input }, () => this.adapter.tabProfileSet(input));
  }
  async tabProfileSetDefault(input) {
    return this.mutating("tab-profile-default-set", { ...input }, () => this.adapter.tabProfileSetDefault(input));
  }
  async tabProfileUseDefault(input) {
    return this.mutating("tab-profile-default", { ...input }, () => this.adapter.tabProfileUseDefault(input));
  }
  async terminalSetPaneTitle(input) {
    return this.mutating("pane-renamed", { ...input }, () => this.adapter.terminalSetPaneTitle(input));
  }
  async terminalSplit(input) {
    return this.mutating("terminal-split", { ...input }, () => this.adapter.terminalSplit(input));
  }
  async terminalSwitch(input) {
    return this.mutating("terminal-switched", { ...input }, () => this.adapter.terminalSwitch(input));
  }
  async worktreeActivate(worktree) {
    return this.mutating("worktree-activated", { worktree }, () => this.adapter.worktreeActivate(worktree));
  }
  async worktreeCurrent() {
    return (await this.adapter.worktreeCurrent()).result;
  }
  async worktreeSet(input) {
    return this.mutating("worktree-metadata-set", { ...input }, () => this.adapter.worktreeSet(input));
  }
  async agentHooksOn() {
    return this.mutating("agent-hooks-enabled", {}, () => this.adapter.agentHooksOn());
  }
  async agentHooksOff() {
    return this.mutating("agent-hooks-disabled", {}, () => this.adapter.agentHooksOff());
  }
  async agentHooksPrepareCodex() {
    return (await this.adapter.agentHooksPrepareCodex()).result;
  }
  async agentHooksStatus() {
    return (await this.adapter.agentHooksStatus()).result;
  }
  async fileOpen(input) {
    return this.mutating("file-opened", { ...input }, () => this.adapter.fileOpen(input));
  }
  async fileOpenChanged(input = {}) {
    return this.mutating("file-changed-opened", { ...input }, () => this.adapter.fileOpenChanged(input));
  }
  async projectSetupClone(input) {
    return this.mutating("project-setup-cloned", { ...input }, () => this.adapter.projectSetupClone(input));
  }
  async projectSetupCreate(input) {
    return this.mutating("project-setup-created", { ...input }, () => this.adapter.projectSetupCreate(input));
  }
  async projectSetupDelete(input) {
    return this.mutating("project-setup-deleted", { ...input }, () => this.adapter.projectSetupDelete(input));
  }
  async projectSetupUpdate(input) {
    return this.mutating("project-setup-updated", { ...input }, () => this.adapter.projectSetupUpdate(input));
  }
  async repoHide(input) {
    return this.mutating("repo-hidden", { ...input }, () => this.adapter.repoHide(input));
  }
  async repoUnhide(input) {
    return this.mutating("repo-unhidden", { ...input }, () => this.adapter.repoUnhide(input));
  }
  async repoSearchRefs(input) {
    return (await this.adapter.repoSearchRefs(input)).result;
  }
  async repoSetBaseRef(input) {
    return this.mutating("repo-base-ref-set", { ...input }, () => this.adapter.repoSetBaseRef(input));
  }
  async repoSet(input) {
    return this.mutating("repo-visibility-set", { ...input }, () => this.adapter.repoSet(input));
  }
  async agentContext(input = {}) {
    if (input.detail === true && (input.query === void 0 || input.query.trim() === "")) {
      throw new OrcaHubError("invalid-argument", "agent-context detail requires query \u2014 the full schema document is ~357K chars; use query to select entries, or omit detail for the command-name list");
    }
    const doc = (await this.adapter.agentContext()).result;
    const schemaVersion = typeof doc.schemaVersion === "number" ? doc.schemaVersion : void 0;
    const commandCount = typeof doc.commandCount === "number" ? doc.commandCount : void 0;
    const all = Array.isArray(doc.commands) ? doc.commands : [];
    if (input.query !== void 0 && input.query.trim() !== "") {
      const q = input.query.trim().toLowerCase();
      const hits = all.filter((entry) => {
        const hay = [entry.command, entry.summary, entry.usage].filter((v) => typeof v === "string").join(" ").toLowerCase();
        return hay.includes(q);
      });
      return { schemaVersion, commandCount, matchedCount: hits.length, query: input.query, commands: hits };
    }
    if (input.detail === true) return { schemaVersion, commandCount, commands: all };
    return { schemaVersion, commandCount, commands: all.map((entry) => entry.command).filter((v) => typeof v === "string") };
  }
};

// src/hub-linear.ts
var OrcaHubLinear = class extends OrcaHubP1 {
  async linearConnect(input) {
    const ledgerInput = input.environment === void 0 ? {} : { environment: input.environment };
    return this.mutating("linear-connected", ledgerInput, () => this.adapter.linearConnect(input));
  }
  async linearIssue(input = {}) {
    return (await this.adapter.linearIssue(input)).result;
  }
  async linearList(input = {}) {
    return (await this.adapter.linearList(input)).result;
  }
  async linearListIssues(input = {}) {
    return (await this.adapter.linearListIssues(input)).result;
  }
  async linearSearch(input) {
    return (await this.adapter.linearSearch(input)).result;
  }
  async linearProjectList(input = {}) {
    return (await this.adapter.linearProjectList(input)).result;
  }
  async linearTeamList(input = {}) {
    return (await this.adapter.linearTeamList(input)).result;
  }
  async linearTeamLabels(input) {
    return (await this.adapter.linearTeamSub("labels", input)).result;
  }
  async linearTeamMembers(input) {
    return (await this.adapter.linearTeamSub("members", input)).result;
  }
  async linearTeamStates(input) {
    return (await this.adapter.linearTeamSub("states", input)).result;
  }
  async linearViewList(input = {}) {
    return (await this.adapter.linearViewList(input)).result;
  }
  async linearViewIssues(input) {
    return (await this.adapter.linearViewTarget("issues", input)).result;
  }
  async linearViewProjects(input) {
    return (await this.adapter.linearViewTarget("projects", input)).result;
  }
  async linearViewShow(input) {
    return (await this.adapter.linearViewTarget("show", input)).result;
  }
  async linearCreate(input) {
    return this.mutating("linear-issue-created", { ...input }, () => this.adapter.linearCreate(input));
  }
  async linearSaveIssue(input) {
    return this.mutating("linear-issue-saved", { ...input }, () => this.adapter.linearSaveIssue(input));
  }
  async linearStatusSet(input) {
    return this.mutating("linear-status-set", { ...input }, () => this.adapter.linearStatusSet(input));
  }
  async linearPrioritySet(input) {
    return this.mutating("linear-priority-set", { ...input }, () => this.adapter.linearPrioritySet(input));
  }
  async linearPriorityClear(input) {
    return this.mutating("linear-priority-cleared", { ...input }, () => this.adapter.linearPriorityClear(input));
  }
  async linearAssigneeSet(input) {
    return this.mutating("linear-assignee-set", { ...input }, () => this.adapter.linearAssigneeSet(input));
  }
  async linearAssigneeClear(input) {
    return this.mutating("linear-assignee-cleared", { ...input }, () => this.adapter.linearAssigneeClear(input));
  }
  async linearLabelSet(input) {
    return this.mutating("linear-label-set", { ...input }, () => this.adapter.linearLabelOp("set", input));
  }
  async linearLabelAdd(input) {
    return this.mutating("linear-label-added", { ...input }, () => this.adapter.linearLabelOp("add", input));
  }
  async linearLabelRemove(input) {
    return this.mutating("linear-label-removed", { ...input }, () => this.adapter.linearLabelOp("remove", input));
  }
  async linearDueDateSet(input) {
    return this.mutating("linear-due-date-set", { ...input }, () => this.adapter.linearDueDateSet(input));
  }
  async linearDueDateClear(input) {
    return this.mutating("linear-due-date-cleared", { ...input }, () => this.adapter.linearDueDateClear(input));
  }
  async linearEstimateSet(input) {
    return this.mutating("linear-estimate-set", { ...input }, () => this.adapter.linearEstimateSet(input));
  }
  async linearEstimateClear(input) {
    return this.mutating("linear-estimate-cleared", { ...input }, () => this.adapter.linearEstimateClear(input));
  }
  async linearAttach(input) {
    return this.mutating("linear-attached", { ...input }, () => this.adapter.linearAttach(input));
  }
  async linearCommentAdd(input) {
    return this.mutating("linear-comment-added", { ...input }, () => this.adapter.linearCommentAdd(input));
  }
  async linearCommentEdit(input) {
    return this.mutating("linear-comment-edited", { ...input }, () => this.adapter.linearCommentEdit(input));
  }
  async linearCommentDelete(input) {
    return this.mutating("linear-comment-deleted", { ...input }, () => this.adapter.linearCommentDelete(input));
  }
  async linearRelationAdd(input) {
    return this.mutating("linear-relation-added", { ...input }, () => this.adapter.linearRelationOp("add", input));
  }
  async linearRelationRemove(input) {
    return this.mutating("linear-relation-removed", { ...input }, () => this.adapter.linearRelationOp("remove", input));
  }
};

// src/hub-jira.ts
var OrcaHubJira = class extends OrcaHubLinear {
  // ---- reads ----
  async jiraIssue(input) {
    return (await this.adapter.jiraIssue(input.key, input.site)).result;
  }
  async jiraCommentList(input) {
    return (await this.adapter.jiraCommentList(input.key, input.site)).result;
  }
  async jiraAssigneeList(input) {
    return (await this.adapter.jiraAssigneeList(input.key, input.query, input.site)).result;
  }
  async jiraList(input = {}) {
    return (await this.adapter.jiraList(input)).result;
  }
  async jiraPriorityList(input = {}) {
    return (await this.adapter.jiraPriorityList(input.site)).result;
  }
  async jiraProjectFields(input) {
    return (await this.adapter.jiraProjectFields(input.project, input.type, input.site)).result;
  }
  async jiraProjectList(input = {}) {
    return (await this.adapter.jiraProjectList(input.site)).result;
  }
  async jiraProjectTypes(input) {
    return (await this.adapter.jiraProjectTypes(input.project, input.site)).result;
  }
  async jiraSearch(input) {
    return (await this.adapter.jiraSearch(input.jql, input.limit, input.site)).result;
  }
  async jiraStatusList(input) {
    return (await this.adapter.jiraStatusList(input.key, input.site)).result;
  }
  async jiraConnection() {
    return (await this.adapter.jiraConnection()).result;
  }
  // ---- writes (confirm-gated at the tools layer; ledgered) ----
  async jiraAssigneeClear(input) {
    return this.mutating("jira-assignee-cleared", { ...input }, () => this.adapter.jiraAssigneeClear(input.key, input.site));
  }
  async jiraAssigneeSet(input) {
    return this.mutating("jira-assignee-set", { ...input }, () => this.adapter.jiraAssigneeSet(input.key, input.toId, input.site));
  }
  async jiraCommentAdd(input) {
    return this.mutating("jira-comment-added", { ...input }, () => this.adapter.jiraCommentAdd(input.key, input.body, input.site));
  }
  async jiraCreate(input) {
    return this.mutating("jira-issue-created", { ...input }, () => this.adapter.jiraCreate(input));
  }
  async jiraLabelAdd(input) {
    return this.mutating("jira-label-added", { ...input }, () => this.adapter.jiraLabelAdd(input.key, input.labels, input.site));
  }
  async jiraLabelRm(input) {
    return this.mutating("jira-label-removed", { ...input }, () => this.adapter.jiraLabelRm(input.key, input.labels, input.site));
  }
  async jiraLabelSet(input) {
    return this.mutating("jira-label-set", { ...input }, () => this.adapter.jiraLabelSet(input.key, input.labels, input.site));
  }
  async jiraPriorityClear(input) {
    return this.mutating("jira-priority-cleared", { ...input }, () => this.adapter.jiraPriorityClear(input.key, input.site));
  }
  async jiraPrioritySet(input) {
    return this.mutating("jira-priority-set", { ...input }, () => this.adapter.jiraPrioritySet(input.key, input.toId, input.site));
  }
  async jiraStatusSet(input) {
    return this.mutating("jira-status-set", { ...input }, () => this.adapter.jiraStatusSet(input));
  }
};

// src/hub-google.ts
var OrcaHubGoogle = class extends OrcaHubJira {
  async gmailArchive(input) {
    return this.mutating("mail-archived", { ...input }, () => this.adapter.gmailArchive(input));
  }
  async gmailLabel(input) {
    return this.mutating("mail-labeled", { ...input }, () => this.adapter.gmailLabel(input));
  }
  async gmailMarkRead(input) {
    return this.mutating("mail-marked-read", { ...input }, () => this.adapter.gmailMarkRead(input));
  }
  async gmailRead(input) {
    return (await this.adapter.gmailRead(input)).result;
  }
  async gmailSearch(input) {
    return (await this.adapter.gmailSearch(input)).result;
  }
  async gmailDraft(input) {
    return this.mutating("mail-drafted", { ...input }, () => this.adapter.gmailDraft(input));
  }
  async gmailSend(input) {
    return this.mutating("gmail-sent", { ...input }, () => this.adapter.gmailSend(input));
  }
  async googleBot(input) {
    return this.mutating("google-bot-set", { ...input }, () => this.adapter.googleBot(input));
  }
  async googleDefault(input) {
    return this.mutating("google-default-set", { ...input }, () => this.adapter.googleDefault(input));
  }
  async googleStatus(input = {}) {
    return (await this.adapter.googleStatus(input)).result;
  }
  async googleConnect(input) {
    const ledgerInput = { ...input };
    return this.mutating("google-connected", ledgerInput, () => this.adapter.googleConnect(input));
  }
  async googleDisconnect(input) {
    const ledgerInput = { ...input };
    return this.mutating("google-disconnected", ledgerInput, () => this.adapter.googleDisconnect(input));
  }
  async googleClientExport(input) {
    const ledgerInput = {};
    return this.mutating("google-client-exported", ledgerInput, () => this.adapter.googleClientExport(input));
  }
  async googleClientImport(input) {
    const ledgerInput = {};
    return this.mutating("google-client-imported", ledgerInput, () => this.adapter.googleClientImport(input));
  }
  async calendarList(input) {
    return (await this.adapter.calendarList(input)).result;
  }
  async calendarGet(input) {
    return (await this.adapter.calendarGet(input)).result;
  }
  async calendarCreate(input) {
    return this.mutating("calendar-event-created", { ...input }, () => this.adapter.calendarCreate(input));
  }
  async calendarUpdate(input) {
    return this.mutating("calendar-event-updated", { ...input }, () => this.adapter.calendarUpdate(input));
  }
  async calendarDelete(input) {
    return this.mutating("calendar-event-deleted", { ...input }, () => this.adapter.calendarDelete(input));
  }
  async calendarRespond(input) {
    return this.mutating("calendar-invite-responded", { ...input }, () => this.adapter.calendarRespond(input));
  }
  async calendarSuggestTime(input) {
    return (await this.adapter.calendarSuggestTime(input)).result;
  }
  async contactsFind(input) {
    return (await this.adapter.contactsFind(input)).result;
  }
  async driveSearch(input) {
    return (await this.adapter.driveSearch(input)).result;
  }
  async driveList(input) {
    return (await this.adapter.driveList(input)).result;
  }
  async driveRead(input) {
    return (await this.adapter.driveRead(input)).result;
  }
  async driveMkdir(input) {
    return this.mutating("drive-folder-created", { ...input }, () => this.adapter.driveMkdir(input));
  }
  async driveMove(input) {
    return this.mutating("drive-file-moved", { ...input }, () => this.adapter.driveMove(input));
  }
  async driveShare(input) {
    return this.mutating("drive-file-shared", { ...input }, () => this.adapter.driveShare(input));
  }
  async docsRead(input) {
    return (await this.adapter.docsRead(input)).result;
  }
  async docsCreate(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("doc-created", ledgerInput, () => this.adapter.docsCreate(input));
  }
  async docsReplace(input) {
    return this.mutating("doc-replaced", { ...input }, () => this.adapter.docsReplace(input));
  }
  async docsComment(input) {
    return this.mutating("doc-commented", { ...input }, () => this.adapter.docsComment(input));
  }
  async sheetsRead(input) {
    return (await this.adapter.sheetsRead(input)).result;
  }
  async sheetsWrite(input) {
    return this.mutating("sheet-written", { ...input }, () => this.adapter.sheetsWrite(input));
  }
  async sheetsUpsert(input) {
    return this.mutating("sheet-upserted", { ...input }, () => this.adapter.sheetsUpsert(input));
  }
};

// src/hub-slack.ts
var OrcaHubSlack = class extends OrcaHubGoogle {
  async slackAttach(input) {
    return this.mutating("slack-attached", { ...input }, () => this.adapter.slackAttach(input));
  }
  async slackCanvas(input) {
    return this.mutating("slack-canvas-created", { ...input }, () => this.adapter.slackCanvas(input));
  }
  async slackCheck(input) {
    return (await this.adapter.slackCheck(input)).result;
  }
  async slackCheckJoin(input) {
    return this.mutating("slack-channel-joined", { ...input }, () => this.adapter.slackCheck({ ...input, join: true }));
  }
  async slackDelete(input) {
    return this.mutating("slack-message-deleted", { ...input }, () => this.adapter.slackDelete(input));
  }
  async slackEdit(input) {
    return this.mutating("slack-message-edited", { ...input }, () => this.adapter.slackEdit(input));
  }
  async slackFind(input) {
    return (await this.adapter.slackFind(input)).result;
  }
  async slackList(input) {
    return this.mutating("slack-list-created", { ...input }, () => this.adapter.slackList(input));
  }
  async slackPin(input) {
    return this.mutating("slack-pin-toggled", { ...input }, () => this.adapter.slackPin(input));
  }
  async slackPost(input) {
    return this.mutating("slack-posted", { ...input }, () => this.adapter.slackPost(input));
  }
  async slackReact(input) {
    return this.mutating("slack-react-toggled", { ...input }, () => this.adapter.slackReact(input));
  }
  async slackRead(input) {
    return (await this.adapter.slackRead(input)).result;
  }
  async slackScheduledRead(input) {
    return (await this.adapter.slackScheduled(input)).result;
  }
  async slackScheduledCancel(input) {
    return this.mutating("slack-schedule-cancelled", { ...input }, () => this.adapter.slackScheduled(input));
  }
};

// src/hub-emulator.ts
var OrcaHubEmulator = class extends OrcaHubSlack {
  async emulatorAttach(input) {
    return this.mutating("emulator-attached", { ...input }, () => this.adapter.emulatorAttach(input));
  }
  async emulatorAx(input = {}) {
    return (await this.adapter.emulatorAx(input)).result;
  }
  async emulatorButton(input) {
    return this.mutating("emulator-button-pressed", { ...input }, () => this.adapter.emulatorButton(input));
  }
  async emulatorDevices(input = {}) {
    return (await this.adapter.emulatorDevices(input)).result;
  }
  async emulatorExec(input) {
    return this.mutating("emulator-command-executed", { ...input }, () => this.adapter.emulatorExec(input));
  }
  async emulatorGesture(input) {
    return this.mutating("emulator-gesture-performed", { ...input }, () => this.adapter.emulatorGesture(input));
  }
  async emulatorInstall(input) {
    return this.mutating("emulator-apk-installed", { ...input }, () => this.adapter.emulatorInstall(input));
  }
  async emulatorKill(input) {
    return this.mutating("emulator-killed", { ...input }, () => this.adapter.emulatorKill(input));
  }
  async emulatorLaunch(input) {
    return this.mutating("emulator-app-launched", { ...input }, () => this.adapter.emulatorLaunch(input));
  }
  async emulatorList(input = {}) {
    return (await this.adapter.emulatorList(input)).result;
  }
  async emulatorLogcat(input = {}) {
    return (await this.adapter.emulatorLogcat(input)).result;
  }
  async emulatorPermissions(input) {
    return this.mutating("emulator-permission-set", { ...input }, () => this.adapter.emulatorPermissions(input));
  }
  async emulatorRotate(input) {
    return this.mutating("emulator-rotated", { ...input }, () => this.adapter.emulatorRotate(input));
  }
  async emulatorShutdown(input) {
    return this.mutating("emulator-shutdown", { ...input }, () => this.adapter.emulatorShutdown(input));
  }
  async emulatorTap(input) {
    return this.mutating("emulator-tapped", { ...input }, () => this.adapter.emulatorTap(input));
  }
  async emulatorType(input) {
    return this.mutating("emulator-text-typed", { ...input }, () => this.adapter.emulatorType(input));
  }
};

// src/hub-readonly.ts
var OrcaHubReadonly = class extends OrcaHubEmulator {
  /** W2511 T3C: confirmed-write exception in the account/read-only family. */
  async accountAdd(input) {
    const ledgerInput = { agent: input.agent, label: input.label, integration: input.integration, method: input.method };
    return this.mutating("account-added", ledgerInput, () => this.adapter.accountAdd(input));
  }
  async accountRm(input) {
    const ledgerInput = { agent: input.agent, account: input.account };
    return this.mutating("account-removed", ledgerInput, () => this.adapter.accountRm(input));
  }
  async accountSelect(input) {
    const ledgerInput = { agent: input.agent, account: input.account };
    return this.mutating("account-selected", ledgerInput, () => this.adapter.accountSelect(input));
  }
  async accountList(input = {}) {
    return (await this.adapter.accountList(input)).result;
  }
  async authLogin(input) {
    const { pairingCode: _pairingCode, environment: _environment, ...ledgerInput } = input;
    return this.mutating("auth-logged-in", ledgerInput, () => this.adapter.authLogin(input));
  }
  async authLogout(input) {
    const { pairingCode: _pairingCode, environment: _environment, ...ledgerInput } = input;
    return this.mutating("auth-logged-out", ledgerInput, () => this.adapter.authLogout(input));
  }
  async authStatus() {
    return (await this.adapter.authStatus()).result;
  }
  async artifactsList(input = {}) {
    return (await this.adapter.artifactsList(input)).result;
  }
  async automationsList() {
    return (await this.adapter.automationsList()).result;
  }
  async automationsRuns(input = {}) {
    return (await this.adapter.automationsRuns(input)).result;
  }
  async automationsShow(input) {
    return (await this.adapter.automationsShow(input)).result;
  }
  async automationsTriggerOptions(input = {}) {
    return (await this.adapter.automationsTriggerOptions(input)).result;
  }
  async botAsks() {
    return (await this.adapter.botAsks()).result;
  }
  async botChats(input = {}) {
    return (await this.adapter.botChats(input)).result;
  }
  async botConnectors() {
    return (await this.adapter.botConnectors()).result;
  }
  async botList() {
    return (await this.adapter.botList()).result;
  }
  async botTools(input = {}) {
    return (await this.adapter.botTools(input)).result;
  }
  async skillsGet(input) {
    return (await this.adapter.skillsGet(input)).result;
  }
  async skillsInstalled() {
    return (await this.adapter.skillsInstalled()).result;
  }
  async skillsList() {
    return (await this.adapter.skillsList()).result;
  }
  // ---- W2260 B1: local pure reads (12) — plain reads, no ledger entries.
  async windowList() {
    return (await this.adapter.windowList()).result;
  }
  async diagnosticsMemory(input = {}) {
    return (await this.adapter.diagnosticsMemory(input)).result;
  }
  async mcpList(input = {}) {
    return (await this.adapter.mcpList(input)).result;
  }
  async vmRecipeDoctor(input) {
    return (await this.adapter.vmRecipeDoctor(input)).result;
  }
  async terminalDaemonStatus(input = {}) {
    return (await this.adapter.terminalDaemonStatus(input)).result;
  }
  async terminalDaemonRestart(input = {}) {
    return this.mutating("terminal-daemon-restarted", {}, () => this.adapter.terminalDaemonRestart(input));
  }
  async cookieSources(input = {}) {
    return (await this.adapter.cookieSources(input)).result;
  }
  async ports(input = {}) {
    return (await this.adapter.ports(input)).result;
  }
  async hostList(input = {}) {
    return (await this.adapter.hostList(input)).result;
  }
  async hostRm(input) {
    return this.mutating("host-removed", { host: input.host }, () => this.adapter.hostRm(input));
  }
  async serveServiceStatus() {
    return (await this.adapter.serveServiceStatus()).result;
  }
  async serveResetIdentity() {
    return this.mutating("serve-identity-reset", {}, () => this.adapter.serveResetIdentity());
  }
  async serveRestoreResume() {
    return this.mutating("serve-restore-resumed", {}, () => this.adapter.serveRestoreResume());
  }
  async serveServiceInstall(input = {}) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== void 0));
    return this.mutating("serve-service-installed", ledgerInput, () => this.adapter.serveServiceInstall(input));
  }
  async serveServiceUninstall() {
    return this.mutating("serve-service-uninstalled", {}, () => this.adapter.serveServiceUninstall());
  }
  async serve(input = {}) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== void 0));
    return this.mutating("serve-started", ledgerInput, () => this.adapter.serve(input));
  }
  async environmentList() {
    return (await this.adapter.environmentList()).result;
  }
  async environmentShow(input) {
    return (await this.adapter.environmentShow(input)).result;
  }
  async environmentAdd(input) {
    return this.mutating("environment-added", { name: input.name }, () => this.adapter.environmentAdd(input));
  }
  async environmentRm(input) {
    return this.mutating("environment-removed", { environment: input.environment }, () => this.adapter.environmentRm(input));
  }
  async environmentForget(input) {
    return this.mutating("environment-forgotten", { environment: input.environment }, () => this.adapter.environmentForget(input));
  }
  async environmentRollback(input) {
    return this.mutating("environment-rolled-back", { environment: input.environment }, () => this.adapter.environmentRollback(input));
  }
  async environmentStop(input) {
    return this.mutating("environment-stopped", { environment: input.environment }, () => this.adapter.environmentStop(input));
  }
  async environmentCancelStop(input) {
    return this.mutating("environment-stop-cancelled", { environment: input.environment }, () => this.adapter.environmentCancelStop(input));
  }
  async environmentUpdate(input) {
    const ledgerInput = {
      environment: input.environment,
      ...input.force === void 0 ? {} : { force: input.force },
      ...input.yes === void 0 ? {} : { yes: input.yes }
    };
    return this.mutating("environment-updated", ledgerInput, () => this.adapter.environmentUpdate(input));
  }
  async environmentRecover(input) {
    const ledgerInput = {
      environment: input.environment,
      ...input.acceptChangedState === void 0 ? {} : { acceptChangedState: input.acceptChangedState },
      ...input.yes === void 0 ? {} : { yes: input.yes }
    };
    return this.mutating("environment-recovered", ledgerInput, () => this.adapter.environmentRecover(input));
  }
  async profileStateExports(input = {}) {
    return (await this.adapter.profileStateExports(input)).result;
  }
  async profileStateRollback(input) {
    const ledgerInput = {
      ...input.repair === true ? { repair: true } : {},
      ...input.backup === void 0 ? {} : { backup: input.backup },
      ...input.revision === void 0 ? {} : { revision: input.revision },
      ...input.currentJson === true ? { currentJson: true } : {},
      ...input.currentSqlite === true ? { currentSqlite: true } : {},
      ...input.latestJson === true ? { latestJson: true } : {},
      ...input.profileId === void 0 ? {} : { profileId: input.profileId }
    };
    return this.mutating("profile-state-rolled-back", ledgerInput, () => this.adapter.profileStateRollback(input));
  }
  // W2335 B2 T1 余量（19 条外部/GUI 只读）
  async vmEnvDoctor(input = {}) {
    return (await this.adapter.vmEnvDoctor(input)).result;
  }
  async tabProfileList(input = {}) {
    return (await this.adapter.tabProfileList(input)).result;
  }
  async tabProfileShow(input) {
    return (await this.adapter.tabProfileShow(input)).result;
  }
  async pairDevices(input = {}) {
    return (await this.adapter.pairDevices(input)).result;
  }
  async pairMobile(input = {}) {
    const ledgerInput = {
      ...input.targetHost === void 0 ? {} : { targetHost: input.targetHost },
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    return this.mutating("pairing-offer-created", ledgerInput, () => this.adapter.pairMobile(input));
  }
  async pairRevoke(input) {
    const ledgerInput = {
      id: input.id,
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    return this.mutating("pairing-access-revoked", ledgerInput, () => this.adapter.pairRevoke(input));
  }
  async pair(input) {
    const { pairingCode: _pairingCode, ...ledgerInput } = input;
    return this.mutating("pairing-offer-created", ledgerInput, () => this.adapter.pair(input));
  }
  async search(input) {
    return (await this.adapter.search(input)).result;
  }
  async environmentStatus(input) {
    return (await this.adapter.environmentStatus(input)).result;
  }
  async workspaceCleanupPreview(input = {}) {
    return (await this.adapter.workspaceCleanupPreview(input)).result;
  }
  async workspaceCleanupReport(input = {}) {
    return (await this.adapter.workspaceCleanupReport(input)).result;
  }
  async workspaceCleanupRun(input = {}) {
    return this.mutating("workspaces-cleaned", {}, () => this.adapter.workspaceCleanupRun(input));
  }
  async referenceFind(input) {
    return (await this.adapter.referenceFind(input)).result;
  }
  async referenceList(input) {
    return (await this.adapter.referenceList(input)).result;
  }
  async pluginList(input = {}) {
    return (await this.adapter.pluginList(input)).result;
  }
  async pluginRestart(input) {
    const ledgerInput = {
      plugin: input.plugin,
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    return this.mutating("plugin-restarted", ledgerInput, () => this.adapter.pluginRestart(input));
  }
  async pluginLogs(input) {
    const kind = "plugin-logs-read";
    const ledgerInput = {
      plugin: input.plugin,
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    this.emitPlan(kind, ledgerInput);
    try {
      const call = await this.adapter.pluginLogs(input);
      const at = Date.now();
      const safeEvent = { kind, op: call.verb, input: ledgerInput, result: { read: true }, at };
      this.options.onEvent?.(safeEvent);
      this.options.onLedger?.({ ...safeEvent, phase: "done" });
      this.journal.append({ at, kind, phase: "done", op: call.verb });
      return call.result;
    } catch (error) {
      const safeError = error instanceof OrcaHubError && error.code === "invalid-argument" ? error : new OrcaHubError("runtime-error", "plugin-logs failed");
      this.journal.append({ at: Date.now(), kind, phase: "failed", error: safeError.message });
      throw safeError;
    }
  }
  async pluginInspect(input) {
    return (await this.adapter.pluginInspect(input)).result;
  }
  async pluginValidate(input) {
    return (await this.adapter.pluginValidate(input)).result;
  }
  async pluginCatalogList(input = {}) {
    return (await this.adapter.pluginCatalogList(input)).result;
  }
  async pluginReleaseEntry(input) {
    return (await this.adapter.pluginReleaseEntry(input)).result;
  }
  async speechOpenaiKeyStatus(input = {}) {
    return (await this.adapter.speechOpenaiKeyStatus(input)).result;
  }
  async speechOpenaiKeySet(input) {
    const ledgerInput = input.environment === void 0 ? {} : { environment: input.environment };
    return this.mutating("speech-openai-key-set", ledgerInput, () => this.adapter.speechOpenaiKeySet(input));
  }
  async speechOpenaiKeyClear(input = {}) {
    const ledgerInput = input.environment === void 0 ? {} : { environment: input.environment };
    return this.mutating("speech-openai-key-cleared", ledgerInput, () => this.adapter.speechOpenaiKeyClear(input));
  }
  async botImportSources(input = {}) {
    return (await this.adapter.botImportSources(input)).result;
  }
  async botImportRead(input) {
    return (await this.adapter.botImportRead(input)).result;
  }
  async botGoogleSetupShow(input = {}) {
    return (await this.adapter.botGoogleSetupShow(input)).result;
  }
};

// src/hub-browser.ts
var OrcaHubBrowser = class extends OrcaHubReadonly {
  async browserGet(input) {
    return (await this.adapter.browserGet(input)).result;
  }
  async browserIs(input) {
    return (await this.adapter.browserIs(input)).result;
  }
  async browserSnapshot(input) {
    return (await this.adapter.browserSnapshot(input)).result;
  }
  async browserScreenshot(input) {
    return (await this.adapter.browserScreenshot(input)).result;
  }
  async browserFullScreenshot(input) {
    return (await this.adapter.browserFullScreenshot(input)).result;
  }
  async browserConsole(input) {
    return (await this.adapter.browserConsole(input)).result;
  }
  async browserWait(input) {
    return (await this.adapter.browserWait(input)).result;
  }
  async browserTabList(input) {
    return (await this.adapter.browserTabList(input)).result;
  }
  async browserTabCurrent(input) {
    return (await this.adapter.browserTabCurrent(input)).result;
  }
  async browserTabShow(input) {
    return (await this.adapter.browserTabShow(input)).result;
  }
  async browserTabAnnotations(input) {
    return (await this.adapter.browserTabAnnotations(input)).result;
  }
  async browserClick(input) {
    return this.mutating("browser-clicked", { ...input }, () => this.adapter.browserClick(input));
  }
  async browserDblclick(input) {
    return this.mutating("browser-dblclicked", { ...input }, () => this.adapter.browserDblclick(input));
  }
  async browserCheck(input) {
    return this.mutating("browser-checked", { ...input }, () => this.adapter.browserCheck(input));
  }
  async browserUncheck(input) {
    return this.mutating("browser-unchecked", { ...input }, () => this.adapter.browserUncheck(input));
  }
  async browserFill(input) {
    return this.mutating("browser-filled", { ...input }, () => this.adapter.browserFill(input));
  }
  async browserClear(input) {
    return this.mutating("browser-cleared", { ...input }, () => this.adapter.browserClear(input));
  }
  async browserType(input) {
    return this.mutating("browser-text-typed", { ...input }, () => this.adapter.browserType(input));
  }
  async browserInsertText(input) {
    return this.mutating("browser-text-inserted", { ...input }, () => this.adapter.browserInsertText(input));
  }
  async browserKeypress(input) {
    return this.mutating("browser-key-pressed", { ...input }, () => this.adapter.browserKeypress(input));
  }
  async browserHover(input) {
    return this.mutating("browser-hovered", { ...input }, () => this.adapter.browserHover(input));
  }
  async browserFocus(input) {
    return this.mutating("browser-focused", { ...input }, () => this.adapter.browserFocus(input));
  }
  async browserHighlight(input) {
    return this.mutating("browser-highlighted", { ...input }, () => this.adapter.browserHighlight(input));
  }
  async browserSelect(input) {
    return this.mutating("browser-option-selected", { ...input }, () => this.adapter.browserSelect(input));
  }
  async browserSelectAll(input) {
    return this.mutating("browser-select-all", { ...input }, () => this.adapter.browserSelectAll(input));
  }
  async browserDrag(input) {
    return this.mutating("browser-dragged", { ...input }, () => this.adapter.browserDrag(input));
  }
  async browserScroll(input) {
    return this.mutating("browser-scrolled", { ...input }, () => this.adapter.browserScroll(input));
  }
  async browserScrollIntoView(input) {
    return this.mutating("browser-scrolled-into-view", { ...input }, () => this.adapter.browserScrollIntoView(input));
  }
  async browserBack(input) {
    return this.mutating("browser-navigated-back", { ...input }, () => this.adapter.browserBack(input));
  }
  async browserForward(input) {
    return this.mutating("browser-navigated-forward", { ...input }, () => this.adapter.browserForward(input));
  }
  async browserGoto(input) {
    return this.mutating("browser-navigated", { ...input }, () => this.adapter.browserGoto(input));
  }
  async browserDownload(input) {
    return this.mutating("browser-file-downloaded", { ...input }, () => this.adapter.browserDownload(input));
  }
  async browserUpload(input) {
    return this.mutating("browser-files-uploaded", { ...input }, () => this.adapter.browserUpload(input));
  }
  async browserViewport(input) {
    return this.mutating("browser-viewport-set", { ...input }, () => this.adapter.browserViewport(input));
  }
  async browserSetDevice(input) {
    return this.mutating("browser-device-set", { ...input }, () => this.adapter.browserSetDevice(input));
  }
  async browserSetMedia(input) {
    return this.mutating("browser-media-set", { ...input }, () => this.adapter.browserSetMedia(input));
  }
  async browserSetOffline(input) {
    return this.mutating("browser-offline-set", { ...input }, () => this.adapter.browserSetOffline(input));
  }
  async browserCaptureStart(input) {
    return this.mutating("browser-capture-started", { ...input }, () => this.adapter.browserCaptureStart(input));
  }
  async browserCaptureStop(input) {
    return this.mutating("browser-capture-stopped", { ...input }, () => this.adapter.browserCaptureStop(input));
  }
  async browserTabCreate(input) {
    return this.mutating("browser-tab-created", { ...input }, () => this.adapter.browserTabCreate(input));
  }
  async browserTabClose(input) {
    return this.mutating("browser-tab-closed", { ...input }, () => this.adapter.browserTabClose(input));
  }
  async browserTabSwitch(input) {
    return this.mutating("browser-tab-switched", { ...input }, () => this.adapter.browserTabSwitch(input));
  }
  async browserTabMove(input) {
    return this.mutating("browser-tab-moved", { ...input }, () => this.adapter.browserTabMove(input));
  }
  // ---- W2152 B4-2: second batch (4 reads plain + 16 writes ledgered) ----
  async browserTabProfileClone(input) {
    return this.mutating("browser-profile-cloned", { ...input }, () => this.adapter.browserTabProfileClone(input));
  }
  async browserTabProfileDelete(input) {
    return this.mutating("browser-profile-deleted", { ...input }, () => this.adapter.browserTabProfileDelete(input));
  }
  async browserMouseClick(input) {
    return this.mutating("browser-mouse-clicked", { ...input }, () => this.adapter.browserMouseClick(input));
  }
  async browserMouseDown(input) {
    return this.mutating("browser-mouse-pressed", { ...input }, () => this.adapter.browserMouseDown(input));
  }
  async browserMouseMove(input) {
    return this.mutating("browser-mouse-moved", { ...input }, () => this.adapter.browserMouseMove(input));
  }
  async browserMouseUp(input) {
    return this.mutating("browser-mouse-released", { ...input }, () => this.adapter.browserMouseUp(input));
  }
  async browserMouseWheel(input) {
    return this.mutating("browser-mouse-wheeled", { ...input }, () => this.adapter.browserMouseWheel(input));
  }
  async browserFind(input) {
    return this.mutating("browser-found-and-acted", { ...input }, () => this.adapter.browserFind(input));
  }
  async browserDialogAccept(input) {
    return this.mutating("browser-dialog-accepted", { ...input }, () => this.adapter.browserDialogAccept(input));
  }
  async browserDialogDismiss(input) {
    return this.mutating("browser-dialog-dismissed", { ...input }, () => this.adapter.browserDialogDismiss(input));
  }
  async browserGeolocation(input) {
    return this.mutating("browser-geolocation-set", { ...input }, () => this.adapter.browserGeolocation(input));
  }
  async browserExtensionList(input) {
    return (await this.adapter.browserExtensionList(input)).result;
  }
  async browserExtensionReload(input) {
    return this.mutating("browser-extension-reloaded", { ...input }, () => this.adapter.browserExtensionReload(input));
  }
  async browserIdentityGet() {
    return (await this.adapter.browserIdentityGet()).result;
  }
  async clipboardRead(input) {
    const kind = "clipboard-read";
    const ledgerInput = {
      ...input.worktree === void 0 ? {} : { worktree: input.worktree },
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    this.emitPlan(kind, ledgerInput);
    try {
      const call = await this.adapter.clipboardRead(input);
      const at = Date.now();
      const safeEvent = { kind, op: call.verb, input: ledgerInput, result: { read: true }, at };
      this.options.onEvent?.(safeEvent);
      this.options.onLedger?.({ ...safeEvent, phase: "done" });
      this.journal.append({ at, kind, phase: "done", op: call.verb });
      return call.result;
    } catch (error) {
      const safeError = error instanceof OrcaHubError && error.code === "invalid-argument" ? error : new OrcaHubError("runtime-error", "clipboard-read failed");
      this.journal.append({ at: Date.now(), kind, phase: "failed", error: safeError.message });
      throw safeError;
    }
  }
  async storageLocalGet(input) {
    const ledgerInput = {
      ...input.worktree === void 0 ? {} : { worktree: input.worktree },
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    return this.mutating("storage-local-read", ledgerInput, () => this.adapter.storageLocalGet(input));
  }
  async storageSessionGet(input) {
    const ledgerInput = {
      ...input.worktree === void 0 ? {} : { worktree: input.worktree },
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    return this.mutating("storage-session-read", ledgerInput, () => this.adapter.storageSessionGet(input));
  }
  async storageSessionSet(input) {
    const ledgerInput = {
      ...input.worktree === void 0 ? {} : { worktree: input.worktree },
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    return this.mutating("storage-session-write", ledgerInput, () => this.adapter.storageSessionSet(input));
  }
  async storageLocalSet(input) {
    const ledgerInput = {
      ...input.worktree === void 0 ? {} : { worktree: input.worktree },
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    return this.mutating("storage-local-write", ledgerInput, () => this.adapter.storageLocalSet(input));
  }
  async storageLocalClear(input) {
    const ledgerInput = {
      ...input.worktree === void 0 ? {} : { worktree: input.worktree },
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    return this.mutating("storage-local-cleared", ledgerInput, () => this.adapter.storageLocalClear(input));
  }
  async storageSessionClear(input) {
    const ledgerInput = {
      ...input.worktree === void 0 ? {} : { worktree: input.worktree },
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    return this.mutating("storage-session-cleared", ledgerInput, () => this.adapter.storageSessionClear(input));
  }
  async cookieGet(input) {
    const kind = "cookies-read";
    const ledgerInput = {
      ...input.url === void 0 ? {} : { url: input.url },
      ...input.worktree === void 0 ? {} : { worktree: input.worktree }
    };
    this.emitPlan(kind, ledgerInput);
    try {
      const call = await this.adapter.cookieGet(input);
      const at = Date.now();
      const safeEvent = { kind, op: call.verb, input: ledgerInput, result: { read: true }, at };
      this.options.onEvent?.(safeEvent);
      this.options.onLedger?.({ ...safeEvent, phase: "done" });
      this.journal.append({ at, kind, phase: "done", op: call.verb });
      return call.result;
    } catch (error) {
      const safeError = error instanceof OrcaHubError && error.code === "invalid-argument" ? error : new OrcaHubError("runtime-error", "cookie-get failed");
      this.journal.append({ at: Date.now(), kind, phase: "failed", error: safeError.message });
      throw safeError;
    }
  }
  async cookieSet(input) {
    const ledgerInput = {
      name: input.name,
      ...input.domain === void 0 ? {} : { domain: input.domain },
      ...input.path === void 0 ? {} : { path: input.path },
      ...input.worktree === void 0 ? {} : { worktree: input.worktree }
    };
    return this.mutating("cookies-set", ledgerInput, () => this.adapter.cookieSet(input));
  }
  async cookieDelete(input) {
    const ledgerInput = {
      name: input.name,
      ...input.domain === void 0 ? {} : { domain: input.domain },
      ...input.url === void 0 ? {} : { url: input.url },
      ...input.worktree === void 0 ? {} : { worktree: input.worktree }
    };
    return this.mutating("cookies-deleted", ledgerInput, () => this.adapter.cookieDelete(input));
  }
  async cookieImport(input) {
    const ledgerInput = {
      from: input.from,
      domain: input.domain,
      ...input.browserProfile === void 0 ? {} : { browserProfile: input.browserProfile },
      ...input.page === void 0 ? {} : { page: input.page },
      ...input.profile === void 0 ? {} : { profile: input.profile },
      ...input.worktree === void 0 ? {} : { worktree: input.worktree }
    };
    return this.mutating("cookies-imported", ledgerInput, () => this.adapter.cookieImport(input));
  }
  async cookieRefresh(input) {
    const ledgerInput = {
      ...input.page === void 0 ? {} : { page: input.page },
      ...input.profile === void 0 ? {} : { profile: input.profile },
      ...input.includeChanged === void 0 ? {} : { includeChanged: input.includeChanged },
      ...input.worktree === void 0 ? {} : { worktree: input.worktree }
    };
    return this.mutating("cookies-refreshed", ledgerInput, () => this.adapter.cookieRefresh(input));
  }
  async browserIdentitySet(input) {
    return this.mutating("browser-identity-set", { ...input }, () => this.adapter.browserIdentitySet(input));
  }
  async interceptEnable(input) {
    const ledgerInput = {
      ...input.patterns === void 0 ? {} : { patterns: input.patterns },
      ...input.worktree === void 0 ? {} : { worktree: input.worktree },
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    return this.mutating("intercept-enabled", ledgerInput, () => this.adapter.interceptEnable(input));
  }
  async interceptDisable(input) {
    const ledgerInput = {
      ...input.worktree === void 0 ? {} : { worktree: input.worktree },
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    return this.mutating("intercept-disabled", ledgerInput, () => this.adapter.interceptDisable(input));
  }
  async interceptList(input) {
    const ledgerInput = {
      ...input.worktree === void 0 ? {} : { worktree: input.worktree },
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    return this.mutating("intercept-listed", ledgerInput, () => this.adapter.interceptList(input));
  }
  async network(input) {
    const ledgerInput = {
      ...input.limit === void 0 ? {} : { limit: input.limit },
      ...input.worktree === void 0 ? {} : { worktree: input.worktree },
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    return this.mutating("network-read", ledgerInput, () => this.adapter.network(input));
  }
  async setHeaders(input) {
    const ledgerInput = {
      hasHeaders: true,
      ...input.worktree === void 0 ? {} : { worktree: input.worktree },
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    return this.mutating("browser-headers-set", ledgerInput, () => this.adapter.setHeaders(input));
  }
  async setCredentials(input) {
    const ledgerInput = { user: input.user, ...input.worktree === void 0 ? {} : { worktree: input.worktree } };
    return this.mutating("credentials-set", ledgerInput, () => this.adapter.setCredentials(input));
  }
};

// src/hub-computer.ts
var OrcaHubComputer = class extends OrcaHubBrowser {
  async computerCapabilities() {
    return (await this.adapter.computerCapabilities()).result;
  }
  async computerListApps() {
    return (await this.adapter.computerListApps()).result;
  }
  async computerListWindows(input) {
    return (await this.adapter.computerListWindows(input)).result;
  }
  async computerGetAppState(input) {
    return (await this.adapter.computerGetAppState(input)).result;
  }
  async computerWait(input) {
    return (await this.adapter.computerWait(input)).result;
  }
  async computerLaunchApp(input) {
    return this.mutating("computer-app-launched", { ...input }, () => this.adapter.computerLaunchApp(input));
  }
  async computerClick(input) {
    return this.mutating("computer-clicked", { ...input }, () => this.adapter.computerClick(input));
  }
  async computerTypeText(input) {
    return this.mutating("computer-text-typed", { ...input }, () => this.adapter.computerTypeText(input));
  }
  async computerPasteText(input) {
    return this.mutating("computer-text-pasted", { ...input }, () => this.adapter.computerPasteText(input));
  }
  async computerHotkey(input) {
    return this.mutating("computer-hotkey-sent", { ...input }, () => this.adapter.computerHotkey(input));
  }
  async computerPressKey(input) {
    return this.mutating("computer-key-pressed", { ...input }, () => this.adapter.computerPressKey(input));
  }
  async computerSetValue(input) {
    return this.mutating("computer-value-set", { ...input }, () => this.adapter.computerSetValue(input));
  }
  async computerPerformSecondaryAction(input) {
    return this.mutating("computer-secondary-action-performed", { ...input }, () => this.adapter.computerPerformSecondaryAction(input));
  }
  async computerDrag(input) {
    return this.mutating("computer-dragged", { ...input }, () => this.adapter.computerDrag(input));
  }
  async computerScroll(input) {
    return this.mutating("computer-scrolled", { ...input }, () => this.adapter.computerScroll(input));
  }
  async computerPermissions(input) {
    const ledgerInput = {
      ...input.id === void 0 ? {} : { id: input.id },
      ...input.environment === void 0 ? {} : { environment: input.environment }
    };
    return this.mutating("computer-permission-set", ledgerInput, () => this.adapter.computerPermissions(input));
  }
};

// src/hub-t3d.ts
var OrcaHubT3d = class extends OrcaHubComputer {
  async skillsInstall(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("skills-installed", ledgerInput, () => this.adapter.skillsInstall(input));
  }
  async skillsUpdate(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("skills-updated", ledgerInput, () => this.adapter.skillsUpdate(input));
  }
  async automationsCreate(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("automation-created", ledgerInput, () => this.adapter.automationsCreate(input));
  }
  async automationsEdit(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("automation-edited", ledgerInput, () => this.adapter.automationsEdit(input));
  }
  async automationsRemove(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("automation-removed", ledgerInput, () => this.adapter.automationsRemove(input));
  }
  async automationsRun(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("automation-run-started", ledgerInput, () => this.adapter.automationsRun(input));
  }
  async automationsCancelRun(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("automation-run-cancelled", ledgerInput, () => this.adapter.automationsCancelRun(input));
  }
  async botSet(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("bot-set", ledgerInput, () => this.adapter.botSet(input));
  }
  async botToolsAdd(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("bot-tool-added", ledgerInput, () => this.adapter.botToolsAdd(input));
  }
  async botToolsRm(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("bot-tool-removed", ledgerInput, () => this.adapter.botToolsRm(input));
  }
  async claudeTeams(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("claude-teams-started", ledgerInput, () => this.adapter.claudeTeams(input));
  }
  async pageEval(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("page-evaluated", ledgerInput, () => this.adapter.evalPage(input));
  }
  async pageExec(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("browser-command-executed", ledgerInput, () => this.adapter.execBrowser(input));
  }
  async pluginDisable(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-disabled", ledgerInput, () => this.adapter.pluginDisable(input));
  }
  async pluginEnable(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-enabled", ledgerInput, () => this.adapter.pluginEnable(input));
  }
  async pluginInstall(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-installed", ledgerInput, () => this.adapter.pluginInstall(input));
  }
  async pluginUninstall(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-uninstalled", ledgerInput, () => this.adapter.pluginUninstall(input));
  }
  async pluginUpdate(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-updated", ledgerInput, () => this.adapter.pluginUpdate(input));
  }
  async pluginSystemOn(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-system-enabled", ledgerInput, () => this.adapter.pluginSystemOn(input));
  }
  async pluginSystemOff(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-system-disabled", ledgerInput, () => this.adapter.pluginSystemOff(input));
  }
  async pluginCatalogAdd(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-catalog-added", ledgerInput, () => this.adapter.pluginCatalogAdd(input));
  }
  async pluginCatalogRm(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-catalog-removed", ledgerInput, () => this.adapter.pluginCatalogRm(input));
  }
  async pluginCheck(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-checked", ledgerInput, () => this.adapter.pluginCheck(input));
  }
  async pluginTest(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-tested", ledgerInput, () => this.adapter.pluginTest(input));
  }
  async pluginDevEmit(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-dev-event-emitted", ledgerInput, () => this.adapter.pluginDevEmit(input));
  }
  async pluginDevHook(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-dev-hook-run", ledgerInput, () => this.adapter.pluginDevHook(input));
  }
  async pluginDevLoad(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-dev-loaded", ledgerInput, () => this.adapter.pluginDevLoad(input));
  }
  async pluginDevReload(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-dev-reloaded", ledgerInput, () => this.adapter.pluginDevReload(input));
  }
  async pluginDevRequest(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-dev-request-handled", ledgerInput, () => this.adapter.pluginDevRequest(input));
  }
  async pluginDevUnload(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-dev-unloaded", ledgerInput, () => this.adapter.pluginDevUnload(input));
  }
  async pluginDevWatch(input) {
    const ledgerInput = Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "pairingCode" && value !== void 0));
    return this.mutating("plugin-dev-watch-started", ledgerInput, () => this.adapter.pluginDevWatch(input));
  }
};

// src/hub.ts
function createOrcaHub(options = {}) {
  return new OrcaHubT3d(options);
}

// src/embedded-skill.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname as dirname2 } from "node:path";
import { fileURLToPath } from "node:url";
var EMBEDDED_SKILL_NAME = "dsh-orca-hub-verification";
var EMBEDDED_SKILL_PROVIDER = "dsh-orca-hub";
function skillFilePath() {
  return fileURLToPath(new URL("../skills/" + EMBEDDED_SKILL_NAME + "/SKILL.md", import.meta.url));
}
function parseSkill(raw) {
  const front = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw);
  if (!front) throw new Error("dsh-orca-hub embedded skill has no YAML frontmatter");
  const description = /^description:\s*(.+)$/m.exec(front[1] ?? "")?.[1]?.trim();
  if (!description) throw new Error("dsh-orca-hub embedded skill has no description");
  return { description, content: raw.slice(front[0].length).trim() };
}
function registerEmbeddedSkill(host) {
  const get = host.get;
  if (typeof get !== "function") return void 0;
  let registry;
  try {
    registry = get.call(host, "skills");
  } catch {
    return void 0;
  }
  if (!registry || typeof registry !== "object") return void 0;
  const registerProvider = registry.registerProvider;
  if (typeof registerProvider !== "function") return void 0;
  const file = skillFilePath();
  const parsed = parseSkill(readFileSync2(file, "utf8"));
  const candidate = {
    name: EMBEDDED_SKILL_NAME,
    description: parsed.description,
    invocation: { modelInvocable: true, userInvocable: true },
    provider: EMBEDDED_SKILL_PROVIDER,
    source: "bundled",
    rank: 600,
    resourceBase: { kind: "directory", path: dirname2(file) },
    locator: file
  };
  const provider = {
    name: EMBEDDED_SKILL_PROVIDER,
    list: () => Promise.resolve([candidate]),
    get: async (entry, options) => {
      const { rank: _rank, locator: _locator, ...summary } = entry;
      const raw = await readFile(file, { encoding: "utf8", signal: options?.signal });
      return { ...summary, content: parseSkill(raw).content };
    }
  };
  const dispose = registerProvider.call(registry, () => provider);
  return typeof dispose === "function" ? dispose : () => {
  };
}

// src/tools-shared.ts
function fail(code, message, detail) {
  return { ok: false, error: { code, message, ...detail === void 0 ? {} : { detail } } };
}
function requiredString(args, key) {
  const value = args[key];
  if (typeof value !== "string" || value.trim() === "") {
    throw new OrcaHubError("invalid-argument", `action requires ${key}`);
  }
  return value;
}
function typedArg(args, key, expect, action) {
  const value = args[key];
  if (value === void 0) return void 0;
  if (typeof value !== expect) {
    throw new OrcaHubError("invalid-argument", `${action} ${key} must be ${expect === "string" ? "a string" : "a boolean"} (got ${typeof value})`);
  }
  if (expect === "string" && value.trim() === "") {
    throw new OrcaHubError("invalid-argument", `${action} ${key} must be a non-empty string (got an empty/whitespace string)`);
  }
  return value;
}
function optionalJsonConfig(args, action) {
  const value = typedArg(args, "config", "string", action);
  if (value === void 0) return void 0;
  try {
    JSON.parse(value);
  } catch {
    throw new OrcaHubError("invalid-argument", `${action} config must be valid JSON`);
  }
  return value;
}
function remoteOf(args) {
  return {
    pairingCode: typeof args.pairingCode === "string" ? args.pairingCode : void 0,
    environment: typeof args.environment === "string" ? args.environment : void 0
  };
}
function automationsWatchPrInput(args, action) {
  const pr = requiredString(args, "pr");
  const bot = requiredString(args, "bot");
  const by = typedArg(args, "by", "string", action);
  const forValue = typedArg(args, "for", "string", action);
  if (by !== void 0 && forValue !== void 0) throw new OrcaHubError("invalid-argument", "automations-watch-pr --by and --for are mutually exclusive");
  const prompt = typedArg(args, "prompt", "string", action);
  const name2 = typedArg(args, "name", "string", action);
  const agent = typedArg(args, "agent", "string", action);
  const model = typedArg(args, "model", "string", action);
  const effort = typedArg(args, "effort", "string", action);
  const runsIn = typedArg(args, "runsIn", "string", action);
  const resultsTo = typedArg(args, "resultsTo", "string", action);
  typedArg(args, "pairingCode", "string", action);
  typedArg(args, "environment", "string", action);
  return { pr, bot, by, for: forValue, prompt, name: name2, agent, model, effort, runsIn, resultsTo };
}
function botReplyInput(args, action) {
  for (const key of ["note", "file", "choice"]) {
    const value = args[key];
    const entries = value === void 0 ? [] : Array.isArray(value) ? value : [value];
    if (entries.some((entry) => typeof entry !== "string" || entry.trim() === "")) throw new OrcaHubError("invalid-argument", `${action} ${key} entries must be non-empty strings`);
  }
  if (["text", "textFile", "react", "cardFile", "choice", "file", "note"].every((key) => args[key] === void 0 || Array.isArray(args[key]) && args[key].length === 0) && args.leaveThread !== true) throw new OrcaHubError("invalid-argument", "bot-reply requires at least one payload (text/text-file/card-file/react/choice/file/note/leave-thread)");
  return { note: args.note, file: args.file };
}

// src/tools-p1.ts
import { isAbsolute as pathIsAbsolute, relative as pathRelative, resolve as pathResolve, join as pathJoin, dirname as pathDirname } from "node:path";
import { homedir as osHomedir, tmpdir as osTmpdir } from "node:os";
import { realpathSync as fsRealpathSync } from "node:fs";
function isAllowedWriteRoot(candidate) {
  const real = (p) => {
    try {
      return fsRealpathSync(p);
    } catch {
      let cur = pathResolve(p);
      for (; ; ) {
        const parent = pathDirname(cur);
        if (parent === cur) return null;
        cur = parent;
        let rp;
        try {
          rp = fsRealpathSync(cur);
        } catch {
          continue;
        }
        const tail = pathRelative(cur, pathResolve(p));
        return pathJoin(rp, tail);
      }
    }
  };
  const normalizedRaw = pathIsAbsolute(candidate) ? candidate : pathResolve(candidate);
  const normalized = real(normalizedRaw) ?? normalizedRaw;
  const roots = [];
  const pushReal = (r) => {
    const rr = real(r);
    if (rr) roots.push(rr);
  };
  pushReal(process.cwd());
  pushReal(pathJoin(osHomedir(), "orca", "workspaces"));
  if (process.env.ORCA_WORKSPACES_ROOT) pushReal(process.env.ORCA_WORKSPACES_ROOT);
  pushReal(osTmpdir());
  const extraRoots = [];
  for (const part of (process.env.ORCA_ALLOWED_OUTPUT_ROOTS ?? "").split(";")) {
    const segs = part.split(":").map((x) => x.trim()).filter(Boolean);
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      if (seg.length === 1 && i + 1 < segs.length && /^[\\/]/.test(segs[i + 1] ?? "")) {
        extraRoots.push(seg + ":" + segs[i + 1]);
        i += 1;
      } else {
        extraRoots.push(seg);
      }
    }
  }
  for (const extra of extraRoots.map((x) => x.trim()).filter(Boolean)) pushReal(extra);
  for (const root of roots) {
    const rel = pathRelative(root, normalized);
    if (rel === "" || !rel.startsWith("..") && !pathIsAbsolute(rel)) return true;
  }
  return false;
}
async function p1Switch(action, args, deps) {
  switch (action) {
    case "run-current":
      return { ok: true, action, data: await deps.hub.runCurrent(args.full === true, remoteOf(args)) };
    case "send":
      if (args.on !== void 0 && typeof args.on !== "string") return fail("invalid-argument", "send --on must be a string server selector (help: --on <server>), not a boolean");
      return { ok: true, action, data: await deps.hub.sendMail({
        subject: requiredString(args, "subject"),
        // W2107: recipient is mandatory — the CLI default for an omitted --to
        // (worker→coordinator) is meaningless or self-directed for the chief.
        to: requiredString(args, "to"),
        body: typeof args.body === "string" ? args.body : void 0,
        run: typeof args.runId === "string" ? args.runId : void 0,
        type: typeof args.type === "string" ? args.type : void 0,
        priority: typeof args.priority === "string" ? args.priority : void 0,
        threadId: typeof args.threadId === "string" ? args.threadId : void 0,
        payload: typeof args.payload === "string" ? args.payload : void 0,
        taskId: typeof args.taskId === "string" ? args.taskId : void 0,
        dispatchId: typeof args.dispatchId === "string" ? args.dispatchId : void 0,
        outcome: typeof args.outcome === "string" ? args.outcome : void 0,
        filesModified: typeof args.filesModified === "string" ? args.filesModified : void 0,
        reportPath: typeof args.reportPath === "string" ? args.reportPath : void 0,
        chat: typeof args.chat === "string" ? args.chat : void 0,
        item: typeof args.item === "number" ? args.item : void 0,
        on: typeof args.on === "string" ? args.on : void 0,
        onClient: typeof args.onClient === "string" ? args.onClient : void 0,
        for: typeof args.for === "string" ? args.for : void 0,
        ...remoteOf(args)
      }) };
    case "check":
      return { ok: true, action, data: await deps.hub.checkMail({
        // W2110: default to the hub's own coordinator handle; explicit
        // terminal still wins. Refuses only when neither exists.
        terminal: typeof args.terminal === "string" && args.terminal.trim() !== "" ? args.terminal : deps.hub.senderHandle,
        run: typeof args.runId === "string" ? args.runId : void 0,
        ack: typeof args.ack === "string" ? args.ack : void 0,
        unread: args.unread === true,
        peek: args.peek === true,
        all: args.all === true,
        types: typeof args.types === "string" ? args.types : void 0,
        wait: args.wait === true,
        timeoutMs: typeof args.timeoutMs === "number" ? args.timeoutMs : void 0,
        retryRequest: typeof args.retryRequest === "string" ? args.retryRequest : void 0,
        ...remoteOf(args)
      }) };
    case "ask":
      return { ok: true, action, data: await deps.hub.askCoordinator({
        question: typeof args.question === "string" ? args.question : void 0,
        resume: typeof args.resume === "string" ? args.resume : void 0,
        // W2107: mandatory target — omitting it would ask our own coordinator (ourselves).
        to: requiredString(args, "to"),
        run: typeof args.runId === "string" ? args.runId : void 0,
        options: typeof args.options === "string" ? args.options : Array.isArray(args.options) ? args.options.map(String).join(",") : void 0,
        wait: args.wait === true,
        timeoutMs: typeof args.timeoutMs === "number" ? args.timeoutMs : void 0,
        ...remoteOf(args)
      }) };
    case "reply":
      return { ok: true, action, data: await deps.hub.replyMail({
        id: requiredString(args, "messageId"),
        body: requiredString(args, "body"),
        run: typeof args.runId === "string" ? args.runId : void 0,
        ...remoteOf(args)
      }) };
    case "deny":
      return { ok: true, action, data: await deps.hub.denyPrompt({
        dispatchId: requiredString(args, "dispatchId"),
        approvalId: requiredString(args, "approvalId"),
        reason: requiredString(args, "reason"),
        ...remoteOf(args)
      }) };
    case "dispatch":
      return { ok: true, action, data: await deps.hub.dispatchTask({
        taskId: requiredString(args, "taskId"),
        to: requiredString(args, "to"),
        run: typeof args.runId === "string" ? args.runId : void 0,
        inject: args.inject === true,
        dryRun: args.dryRun === true,
        returnPreamble: args.returnPreamble === true,
        ...remoteOf(args)
      }) };
    case "dispatch-show":
      return { ok: true, action, data: await deps.hub.dispatchShow({
        taskId: requiredString(args, "taskId"),
        preamble: args.preamble === true,
        ...remoteOf(args)
      }) };
    case "brief":
      return { ok: true, action, data: await deps.hub.brief(requiredString(args, "dispatchId"), remoteOf(args)) };
    case "worker-list":
      return { ok: true, action, data: await deps.hub.workerList({
        run: typeof args.runId === "string" ? args.runId : void 0,
        terminalState: typeof args.terminalState === "string" ? args.terminalState : void 0,
        includeRemote: args.includeRemote === true,
        cursor: typeof args.cursor === "string" ? args.cursor : void 0,
        limit: typeof args.limit === "number" ? args.limit : void 0,
        ...remoteOf(args)
      }) };
    case "worker-keep-open":
      return { ok: true, action, data: await deps.hub.workerKeepOpen(requiredString(args, "dispatchId"), remoteOf(args)) };
    case "worker-abandon":
      return { ok: true, action, data: await deps.hub.workerAbandon(requiredString(args, "dispatchId"), remoteOf(args)) };
    case "request-show":
      return { ok: true, action, data: await deps.hub.requestShow(requiredString(args, "requestId"), remoteOf(args)) };
    case "reset": {
      const scope = requiredString(args, "scope");
      if (args.confirm !== true) {
        return fail("invalid-argument", `reset scope=${scope} wipes Orca orchestration state for that scope globally (the CLI has no run-level scoping) \u2014 pass confirm:true to proceed`);
      }
      return { ok: true, action, data: await deps.hub.resetScope(scope, remoteOf(args)) };
    }
    case "worktree-list":
      return { ok: true, action, data: await deps.hub.worktreeList({
        repo: typeof args.repo === "string" ? args.repo : void 0,
        limit: typeof args.limit === "number" ? args.limit : void 0
      }) };
    case "worktree-create":
      if (args.noParent !== void 0 && typeof args.noParent !== "boolean") return fail("invalid-argument", "worktree-create noParent must be a boolean, got " + typeof args.noParent);
      if (args.parentWorktree !== void 0 && typeof args.parentWorktree !== "string") return fail("invalid-argument", "worktree-create parentWorktree must be a string, got " + typeof args.parentWorktree);
      return { ok: true, action, data: await deps.hub.worktreeCreate({
        name: requiredString(args, "name"),
        repo: typeof args.repo === "string" ? args.repo : void 0,
        project: typeof args.project === "string" ? args.project : void 0,
        agent: typeof args.agent === "string" ? args.agent : void 0,
        prompt: typeof args.prompt === "string" ? args.prompt : void 0,
        model: typeof args.model === "string" ? args.model : void 0,
        effort: typeof args.effort === "string" ? args.effort : void 0,
        surface: typeof args.surface === "string" ? args.surface : void 0,
        setup: typeof args.setup === "string" ? args.setup : void 0,
        baseBranch: typeof args.baseBranch === "string" ? args.baseBranch : void 0,
        activate: args.activate === true,
        noParent: args.noParent === true,
        parentWorktree: typeof args.parentWorktree === "string" ? args.parentWorktree : void 0
      }) };
    case "worktree-show":
      return { ok: true, action, data: await deps.hub.worktreeShow(requiredString(args, "worktree")) };
    case "worktree-rm":
      if (args.force === true && args.confirm !== true) {
        return fail("invalid-argument", "worktree-rm --force discards uncommitted and untracked work (DESTRUCTIVE) \u2014 pass confirm:true to proceed, or commit/stash first");
      }
      return { ok: true, action, data: await deps.hub.worktreeRm({
        worktree: requiredString(args, "worktree"),
        force: args.force === true,
        deleteBranch: args.deleteBranch === true,
        runHooks: args.runHooks === true
      }) };
    case "worktree-ps":
      return { ok: true, action, data: await deps.hub.worktreePs({
        since: typeof args.since === "string" ? args.since : void 0,
        limit: typeof args.limit === "number" ? args.limit : void 0,
        agentWait: args.agentWait === true
      }) };
    case "terminal-read":
      return { ok: true, action, data: await deps.hub.terminalRead({
        // W2108 B5: explicit target required (CLI default reads the active terminal).
        terminal: requiredString(args, "terminal"),
        // W2107: the CLI --cursor here is a line number — a dedicated number-typed
        // parameter (lineCursor) replaces the silently-dropped string cursor.
        cursor: typeof args.lineCursor === "number" ? args.lineCursor : void 0,
        limit: typeof args.limit === "number" ? args.limit : void 0,
        screen: args.screen === true
      }) };
    case "terminal-send":
      return { ok: true, action, data: await deps.hub.terminalSendText({
        // W2107: mandatory handle — the CLI default (active terminal in the current
        // worktree) is an unsafe implicit target for a headless chief.
        terminal: requiredString(args, "terminal"),
        text: typeof args.text === "string" ? args.text : void 0,
        enter: args.enter === true,
        interrupt: args.interrupt === true,
        waitSubmit: typeof args.waitSubmit === "number" ? args.waitSubmit : void 0
      }) };
    case "terminal-wait":
      return { ok: true, action, data: await deps.hub.terminalWaitFor({
        // W2108 B5: explicit target required.
        terminal: requiredString(args, "terminal"),
        waitFor: requiredString(args, "waitFor"),
        timeoutMs: typeof args.timeoutMs === "number" ? args.timeoutMs : void 0
      }) };
    case "terminal-close":
      if (typeof args.worktree === "string" && args.all === true && args.confirm !== true) {
        return fail("invalid-argument", "terminal-close with --worktree + --all closes EVERY terminal in that worktree (DESTRUCTIVE) \u2014 pass confirm:true to proceed, or close terminals one by one");
      }
      return { ok: true, action, data: await deps.hub.terminalCloseTarget({
        terminal: typeof args.terminal === "string" ? args.terminal : void 0,
        // W2187 建议3：tab 在本动作只收布尔——字符串分支（sheets 的标签名）显式拒绝
        tab: typedArg(args, "tab", "boolean", action) === true,
        worktree: typeof args.worktree === "string" ? args.worktree : void 0,
        all: args.all === true
      }) };
    case "agent-installed":
      return { ok: true, action, data: await deps.hub.agentInstalled({
        worktree: typeof args.worktree === "string" ? args.worktree : void 0
      }) };
    case "agent-models":
      return { ok: true, action, data: await deps.hub.agentModels({
        agent: requiredString(args, "agent"),
        worktree: typeof args.worktree === "string" ? args.worktree : void 0
      }) };
    case "agent-launch":
      return { ok: true, action, data: await deps.hub.agentLaunch({
        agent: requiredString(args, "agent"),
        // W2108 B5: red-team ruling — the CLI default lands where the chief did not choose.
        worktree: requiredString(args, "worktree"),
        prompt: typeof args.prompt === "string" ? args.prompt : void 0,
        model: typeof args.model === "string" ? args.model : void 0,
        effort: typeof args.effort === "string" ? args.effort : void 0,
        surface: typeof args.surface === "string" ? args.surface : void 0
      }) };
    case "agent-list":
      return { ok: true, action, data: await deps.hub.agentList({
        worktree: typeof args.worktree === "string" ? args.worktree : void 0,
        state: typeof args.state === "string" ? args.state : void 0
      }) };
    case "agent-show":
      return { ok: true, action, data: await deps.hub.agentShow(requiredString(args, "sessionId")) };
    case "agent-read":
      return { ok: true, action, data: await deps.hub.agentRead(requiredString(args, "sessionId"), typeof args.limit === "number" ? args.limit : void 0) };
    case "agent-send":
      return { ok: true, action, data: await deps.hub.agentSendText({
        sessionId: requiredString(args, "sessionId"),
        text: requiredString(args, "text"),
        now: args.now === true
      }) };
    case "agent-wait":
      return { ok: true, action, data: await deps.hub.agentWaitTurn({
        requestId: requiredString(args, "requestId"),
        timeoutSeconds: typeof args.timeoutSeconds === "number" ? args.timeoutSeconds : void 0
      }) };
    case "file-diff":
      return { ok: true, action, data: await deps.hub.fileDiff({
        path: requiredString(args, "path"),
        staged: args.staged === true,
        worktree: typeof args.worktree === "string" ? args.worktree : void 0
      }) };
    case "agent-context":
      return { ok: true, action, data: await deps.hub.agentContext({
        query: typeof args.query === "string" ? args.query : void 0,
        detail: args.detail === true
      }) };
    // ---- W2125 P1 branches ----
    case "approve":
      if (args.confirm !== true) {
        return fail("invalid-argument", 'approve allows a worker permission prompt (write) \u2014 pass confirm:true to proceed; note Orca refuses unless "Let coordinators approve worker permission prompts" is enabled, and the user still sees Allow/Deny (first answer wins)');
      }
      return { ok: true, action, data: await deps.hub.approvePrompt({
        dispatchId: requiredString(args, "dispatchId"),
        approvalId: requiredString(args, "approvalId"),
        reason: requiredString(args, "reason"),
        ...remoteOf(args)
      }) };
    case "project-list":
      return { ok: true, action, data: await deps.hub.projectList() };
    case "project-setups":
      return { ok: true, action, data: await deps.hub.projectSetups({
        project: typeof args.project === "string" ? args.project : void 0,
        host: typeof args.host === "string" ? args.host : void 0
      }) };
    case "project-setup-existing-folder":
      return { ok: true, action, data: await deps.hub.projectSetupExistingFolder({
        project: requiredString(args, "project"),
        host: requiredString(args, "host"),
        path: requiredString(args, "path"),
        kind: typeof args.kind === "string" ? args.kind : void 0,
        displayName: typeof args.displayName === "string" ? args.displayName : void 0
      }) };
    case "repo-add":
      return { ok: true, action, data: await deps.hub.repoAdd({
        path: requiredString(args, "path"),
        kind: typeof args.kind === "string" ? args.kind : void 0
      }) };
    case "repo-list":
      return { ok: true, action, data: await deps.hub.repoList() };
    case "repo-show":
      return { ok: true, action, data: await deps.hub.repoShow(requiredString(args, "repo")) };
    case "reference-add": {
      if (args.confirm !== true) return fail("invalid-argument", "reference-add ... \u2014 pass confirm:true to proceed");
      const rawUrls = args.urls;
      const urls = typeof rawUrls === "string" ? rawUrls.trim() === "" ? void 0 : rawUrls : Array.isArray(rawUrls) && rawUrls.length > 0 && rawUrls.every((url) => typeof url === "string" && url.trim() !== "") ? rawUrls : void 0;
      if (urls === void 0) return fail("invalid-argument", "reference-add requires urls (a non-empty string or string array)");
      return { ok: true, action, data: await deps.hub.referenceAdd({
        urls,
        worktree: requiredString(args, "worktree"),
        referenceSite: typedArg(args, "referenceSite", "string", action),
        ...remoteOf(args)
      }) };
    }
    case "reference-remove": {
      if (args.confirm !== true) return fail("invalid-argument", "reference-remove removes references from a worktree (reversible write) - pass confirm:true to proceed");
      const rawUrls = args.urls;
      const urls = rawUrls === void 0 ? void 0 : typeof rawUrls === "string" && rawUrls.trim() !== "" ? rawUrls : Array.isArray(rawUrls) && rawUrls.length > 0 && rawUrls.every((url) => typeof url === "string" && url.trim() !== "") ? rawUrls : null;
      if (urls === null) return fail("invalid-argument", "reference-remove urls must be a non-empty string or string array");
      const rawKeys = args.keys;
      const keys = rawKeys === void 0 ? void 0 : typeof rawKeys === "string" && rawKeys.trim() !== "" ? rawKeys : Array.isArray(rawKeys) && rawKeys.length > 0 && rawKeys.every((key) => typeof key === "string" && key.trim() !== "") ? rawKeys : null;
      if (keys === null) return fail("invalid-argument", "reference-remove keys must be a non-empty string or string array");
      if (urls === void 0 && keys === void 0) return fail("invalid-argument", "reference-remove requires at least one URL or Jira key");
      return { ok: true, action, data: await deps.hub.referenceRemove({
        ...urls !== void 0 ? { urls } : {},
        ...keys !== void 0 ? { keys } : {},
        worktree: requiredString(args, "worktree"),
        ...remoteOf(args)
      }) };
    }
    case "clipboard-write": {
      if (args.confirm !== true) return fail("invalid-argument", "clipboard-write overwrites the local clipboard (reversible write) \u2014 pass confirm:true to proceed");
      const text = typedArg(args, "text", "string", action);
      if (text === void 0) return fail("invalid-argument", "clipboard-write requires a non-empty text string");
      const worktree = typedArg(args, "worktree", "string", action);
      const page = typedArg(args, "page", "string", action);
      return { ok: true, action, data: await deps.hub.clipboardWrite({ text, worktree, page }) };
    }
    case "open": {
      if (args.confirm !== true) return fail("invalid-argument", "open launches Orca or opens a new window (GUI state change) \u2014 pass confirm:true to proceed");
      const newWindow = args.newWindow;
      if (newWindow !== void 0 && typeof newWindow !== "boolean") return fail("invalid-argument", "open newWindow must be a boolean");
      const values = { target: args.target, project: args.project, worktree: args.worktree, bot: args.bot, host: args.host };
      for (const [key, value] of Object.entries(values)) {
        if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) return fail("invalid-argument", `open ${key} must be a non-empty string`);
      }
      if (newWindow !== true && [args.target, args.project, args.worktree, args.bot].some((value) => value !== void 0)) {
        return fail("invalid-argument", "open target, project, worktree, and bot require newWindow:true");
      }
      return { ok: true, action, data: await deps.hub.open({
        newWindow,
        target: args.target,
        project: args.project,
        worktree: args.worktree,
        bot: args.bot,
        host: args.host
      }) };
    }
    case "open-url": {
      if (args.confirm !== true) return fail("invalid-argument", "open-url opens a URL in the paired client (http/https only) \u2014 pass confirm:true to proceed");
      const url = args.url;
      if (typeof url !== "string" || !/^https?:\/\//i.test(url)) {
        return fail("invalid-argument", "open-url url must start with http:// or https://");
      }
      const worktree = args.worktree;
      if (worktree !== void 0 && (typeof worktree !== "string" || worktree.trim() === "")) {
        return fail("invalid-argument", "open-url worktree must be a non-empty string");
      }
      return { ok: true, action, data: await deps.hub.openUrl({ url, worktree }) };
    }
    case "pdf": {
      if (args.confirm !== true) return fail("invalid-argument", "pdf saves the active browser tab as a PDF file (write) \u2014 pass confirm:true to proceed");
      const worktree = args.worktree;
      const page = args.page;
      if (worktree !== void 0 && (typeof worktree !== "string" || worktree.trim() === "")) return fail("invalid-argument", "pdf worktree must be a non-empty string");
      if (page !== void 0 && (typeof page !== "string" || page.trim() === "")) return fail("invalid-argument", "pdf page must be a non-empty string");
      return { ok: true, action, data: await deps.hub.pdf({ worktree, page }) };
    }
    case "plugin-types": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin-types ... \u2014 pass confirm:true to proceed");
      if (typeof args.dir !== "string" || args.dir.trim() === "") return fail("invalid-argument", "plugin-types requires a non-empty dir string");
      if (!isAllowedWriteRoot(args.dir)) return fail("policy-denied", "plugin-types dir must be inside an authorized workspace root (Orca workspaces, the current workspace, the temp dir, or ORCA_ALLOWED_OUTPUT_ROOTS); got " + args.dir);
      return { ok: true, action, data: await deps.hub.pluginTypes({ dir: args.dir }) };
    }
    case "plugin-dev-inspect": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin-dev-inspect opens a DevTools window for a plugin (GUI state change) \u2014 pass confirm:true to proceed");
      if (typeof args.plugin !== "string" || args.plugin.trim() === "") return fail("invalid-argument", "plugin-dev-inspect requires a non-empty plugin string");
      return { ok: true, action, data: await deps.hub.pluginDevInspect({ plugin: args.plugin }) };
    }
    case "plugin-create": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin-create scaffolds a new plugin directory (writes files into a new or empty folder) \u2014 pass confirm:true to proceed");
      const dir = args.dir;
      if (typeof dir !== "string" || dir.trim() === "") return fail("invalid-argument", "plugin-create requires a non-empty dir string");
      if (!isAllowedWriteRoot(dir)) return fail("policy-denied", "plugin-create dir must be inside an authorized workspace root (Orca workspaces, the current workspace, the temp dir, or ORCA_ALLOWED_OUTPUT_ROOTS); got " + dir);
      if (typeof args.template !== "string" || !PLUGIN_CREATE_TEMPLATES.includes(args.template)) {
        return fail("invalid-argument", "plugin-create template must be one of: " + PLUGIN_CREATE_TEMPLATES.join(", "));
      }
      for (const key of ["publisher", "id", "name"]) {
        const value = args[key];
        if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) {
          return fail("invalid-argument", `plugin-create ${key} must be a non-empty string when supplied`);
        }
      }
      return { ok: true, action, data: await deps.hub.pluginCreate({
        dir,
        template: args.template,
        publisher: args.publisher,
        id: args.id,
        name: args.name
      }) };
    }
    case "tab-profile-create": {
      if (args.confirm !== true) return fail("invalid-argument", "tab-profile-create creates a browser session profile (write) \u2014 pass confirm:true to proceed");
      if (typeof args.label !== "string" || args.label.trim() === "") return fail("invalid-argument", "tab-profile-create requires a non-empty label string");
      if (args.scope !== void 0 && args.scope !== "isolated" && args.scope !== "imported") return fail("invalid-argument", "tab-profile-create scope must be isolated or imported");
      return { ok: true, action, data: await deps.hub.tabProfileCreate({ label: args.label, scope: args.scope }) };
    }
    case "tab-profile-set": {
      if (args.confirm !== true) return fail("invalid-argument", "tab-profile-set switches a browser tab to another profile (reversible) \u2014 pass confirm:true to proceed");
      const page = args.page;
      const worktree = args.worktree;
      const profile = args.profile;
      const hasPage = page !== void 0;
      const hasWorktree = worktree !== void 0;
      if (hasPage === hasWorktree) return fail("invalid-argument", "tab-profile-set requires exactly one of page or worktree");
      if (typeof profile !== "string" || profile.trim() === "") return fail("invalid-argument", "tab-profile-set requires a non-empty profile string");
      if (hasPage && (typeof page !== "string" || page.trim() === "")) return fail("invalid-argument", "tab-profile-set page must be a non-empty string");
      if (hasWorktree && (typeof worktree !== "string" || worktree.trim() === "")) return fail("invalid-argument", "tab-profile-set worktree must be a non-empty string");
      return { ok: true, action, data: await deps.hub.tabProfileSet({ page, worktree, profile }) };
    }
    case "tab-profile-set-default": {
      if (args.confirm !== true) return fail("invalid-argument", "tab-profile-set-default sets the default browser profile for new tabs (reversible write) \u2014 pass confirm:true to proceed");
      const profile = args.profile;
      if (typeof profile !== "string" || profile.trim() === "") return fail("invalid-argument", "tab-profile-set-default requires a non-empty profile string");
      return { ok: true, action, data: await deps.hub.tabProfileSetDefault({ profile }) };
    }
    case "tab-profile-use-default": {
      if (args.confirm !== true) return fail("invalid-argument", "tab-profile-use-default switches a browser tab back to the default profile \u2014 pass confirm:true to proceed");
      const page = args.page;
      const worktree = args.worktree;
      if (typeof page !== "string" || page.trim() === "") return fail("invalid-argument", "tab-profile-use-default page must be a non-empty string");
      if (worktree !== void 0 && (typeof worktree !== "string" || worktree.trim() === "")) return fail("invalid-argument", "tab-profile-use-default worktree must be a non-empty string");
      return { ok: true, action, data: await deps.hub.tabProfileUseDefault({ page, worktree }) };
    }
    case "reload": {
      if (args.confirm !== true) return fail("invalid-argument", "reload refreshes the active browser tab (may replay page scripts/requests) \u2014 pass confirm:true to proceed");
      const worktree = args.worktree;
      const expectUrl = args.expectUrl;
      const page = args.page;
      for (const [key, value] of Object.entries({ worktree, expectUrl, page })) {
        if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) return fail("invalid-argument", "reload " + key + " must be a non-empty string");
      }
      if (expectUrl !== void 0) {
        let validUrl = false;
        try {
          const url = new URL(expectUrl);
          validUrl = /^https?:\/\/[^/?#]+(?:[/?#]|$)/i.test(expectUrl) && (url.protocol === "http:" || url.protocol === "https:") && url.hostname !== "";
        } catch {
        }
        if (!validUrl) return fail("invalid-argument", "reload expectUrl must be an absolute http(s) URL");
      }
      return { ok: true, action, data: await deps.hub.reload({
        worktree,
        expectUrl,
        page
      }) };
    }
    case "window-focus": {
      if (args.confirm !== true) return fail("invalid-argument", "window-focus activates an Orca desktop window (may interrupt the user) \u2014 pass confirm:true to proceed");
      const window = args.window;
      if (typeof window !== "string" || window.trim() === "") return fail("invalid-argument", "window-focus requires a non-empty window string");
      return { ok: true, action, data: await deps.hub.windowFocus({ window }) };
    }
    case "plugin-open": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin-open shows a plugin panel or opens a file in its editor (GUI state change) \u2014 pass confirm:true to proceed");
      const plugin = args.plugin;
      const panel = args.panel;
      const editor = args.editor;
      if (typeof plugin !== "string" || plugin.trim() === "") return fail("invalid-argument", "plugin-open requires a non-empty plugin string");
      if (panel !== void 0 && (typeof panel !== "string" || panel.trim() === "")) return fail("invalid-argument", "plugin-open panel must be a non-empty string");
      if (editor !== void 0 && (typeof editor !== "string" || editor.trim() === "")) return fail("invalid-argument", "plugin-open editor must be a non-empty string");
      if (panel !== void 0 && editor !== void 0) return fail("invalid-argument", "plugin-open accepts only one of panel or editor");
      return { ok: true, action, data: await deps.hub.pluginOpen({ plugin, panel, editor }) };
    }
    case "plugin-shot": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin-shot ... \u2014 pass confirm:true to proceed");
      const plugin = requiredString(args, "plugin");
      const panel = typedArg(args, "panel", "string", action);
      const editor = typedArg(args, "editor", "string", action);
      const statusBar = typedArg(args, "statusBar", "boolean", action);
      const window = typedArg(args, "window", "boolean", action);
      const theme = typedArg(args, "theme", "string", action);
      const act = typedArg(args, "act", "string", action);
      const inPlace = typedArg(args, "inPlace", "boolean", action);
      const scenario = typedArg(args, "scenario", "string", action);
      const out = typedArg(args, "out", "string", action);
      const width = args.width;
      const height = args.height;
      for (const [key, value] of Object.entries({ width, height })) {
        if (value !== void 0 && (typeof value !== "number" || !Number.isInteger(value) || value <= 0)) {
          return fail("invalid-argument", `plugin-shot ${key} must be a positive integer`);
        }
      }
      if (theme !== void 0 && theme !== "light" && theme !== "dark") return fail("invalid-argument", "plugin-shot theme must be light or dark");
      const selectorCount = [panel !== void 0, editor !== void 0, statusBar === true, window === true].filter(Boolean).length;
      if (selectorCount > 1) return fail("invalid-argument", "plugin-shot accepts only one of panel, editor, statusBar, or window");
      if (act !== void 0 && scenario !== void 0) return fail("invalid-argument", "plugin-shot act and scenario are mutually exclusive");
      if (inPlace === true && act === void 0) return fail("invalid-argument", "plugin-shot inPlace requires act");
      if (act !== void 0) {
        try {
          JSON.parse(act);
        } catch {
          return fail("invalid-argument", "plugin-shot act must be valid JSON");
        }
      }
      if (out !== void 0 && !isAllowedWriteRoot(out)) return fail("policy-denied", "plugin-shot --out must be inside an authorized output root (Orca workspaces, the current workspace, the temp dir, or ORCA_ALLOWED_OUTPUT_ROOTS); got " + out);
      return { ok: true, action, data: await deps.hub.pluginShot({ plugin, panel, editor, statusBar, window, theme, width, height, act, inPlace, scenario, out, ...remoteOf(args) }) };
    }
    // ---- W2127 B2 branches ----
    case "terminal-show":
      return { ok: true, action, data: await deps.hub.terminalShow({ terminal: requiredString(args, "terminal") }) };
    case "terminal-rename":
      return { ok: true, action, data: await deps.hub.terminalRename({
        terminal: requiredString(args, "terminal"),
        title: typeof args.title === "string" ? args.title : void 0
      }) };
    case "chat-rename":
      if (args.confirm !== true) return fail("invalid-argument", "chat-rename renames a chat tab (reversible write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.chatRename({
        name: requiredString(args, "name"),
        sessionId: typedArg(args, "sessionId", "string", action),
        ...remoteOf(args)
      }) };
    case "host-name": {
      const hasName = args.name !== void 0;
      if (hasName && typeof args.name !== "string") return fail("invalid-argument", "host-name name must be a string (got " + typeof args.name + ")");
      if (hasName && args.confirm !== true) return fail("invalid-argument", "host-name changes the host name (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.hostName({
        name: hasName ? args.name : void 0,
        ...remoteOf(args)
      }) };
    }
    case "bot-google-setup-need-user": {
      if (args.confirm !== true) return fail("invalid-argument", "bot-google-setup need-user hands a setup step to the user (writes setup state) \u2014 pass confirm:true to proceed");
      const step = requiredString(args, "step"), note = requiredString(args, "note");
      return { ok: true, action, data: await deps.hub.botGoogleSetupNeedUser({ step, note }) };
    }
    case "bot-google-setup-start": {
      if (args.confirm !== true) return fail("invalid-argument", "bot google-setup start starts the Google connection setup flow (external auth write) \u2014 pass confirm:true to proceed");
      const mode = typedArg(args, "mode", "string", action), page = typedArg(args, "page", "string", action), newApp = typedArg(args, "newApp", "boolean", action);
      if (mode !== void 0 && mode !== "do-it-for-me" && mode !== "guide-here" && mode !== "guide-browser") return fail("invalid-argument", "bot-google-setup-start mode must be do-it-for-me, guide-here, or guide-browser");
      if (page !== void 0 && page.trim() === "") return fail("invalid-argument", "bot-google-setup-start page must be a non-empty string");
      return { ok: true, action, data: await deps.hub.botGoogleSetupStart({ mode, page, newApp, ...remoteOf(args) }) };
    }
    case "bot-google-setup-step": {
      if (args.confirm !== true) return fail("invalid-argument", "bot google-setup step records a Google setup step status (external auth write) \u2014 pass confirm:true to proceed");
      const step = requiredString(args, "step"), status = requiredString(args, "status"), note = typedArg(args, "note", "string", action);
      if (!["account", "project", "apis", "branding", "links", "publish", "client", "connect"].includes(step)) return fail("invalid-argument", "bot-google-setup-step step must be account, project, apis, branding, links, publish, client, or connect");
      if (!["active", "done", "skipped", "failed", "pending"].includes(status)) return fail("invalid-argument", "bot-google-setup-step status must be active, done, skipped, failed, or pending");
      if (note !== void 0 && note.trim() === "") return fail("invalid-argument", "bot-google-setup-step note must be a non-empty string");
      return { ok: true, action, data: await deps.hub.botGoogleSetupStep({ step, status, note, ...remoteOf(args) }) };
    }
    case "bot-google-setup-set": {
      if (args.confirm !== true) return fail("invalid-argument", "bot google-setup set writes Google setup answers (account/project/services) (external auth write) \u2014 pass confirm:true to proceed");
      const account = typedArg(args, "account", "string", action), accounts = typedArg(args, "accounts", "string", action), kind = typedArg(args, "kind", "string", action), project = typedArg(args, "project", "string", action), services = typedArg(args, "services", "string", action), page = typedArg(args, "page", "string", action);
      for (const [key, value] of Object.entries({ account, accounts, project, services, page })) if (value !== void 0 && value.trim() === "") return fail("invalid-argument", `bot-google-setup-set ${key} must be a non-empty string`);
      if (kind !== void 0 && kind !== "work" && kind !== "personal") return fail("invalid-argument", "bot-google-setup-set kind must be work or personal");
      return { ok: true, action, data: await deps.hub.botGoogleSetupSet({ account, accounts, kind, project, services, page, ...remoteOf(args) }) };
    }
    case "bot-google-setup-answer": {
      if (args.confirm !== true) return fail("invalid-argument", "bot google-setup answer records the owner typed answer to a setup card (external auth write) \u2014 pass confirm:true to proceed");
      const path3 = requiredString(args, "path"), values = requiredString(args, "values"), card = typedArg(args, "card", "string", action);
      if (card !== void 0 && card.trim() === "") return fail("invalid-argument", "bot-google-setup-answer card must be a non-empty string");
      return { ok: true, action, data: await deps.hub.botGoogleSetupAnswer({ path: path3, values, card, ...remoteOf(args) }) };
    }
    case "bot-google-setup-done": {
      if (args.confirm !== true) return fail("invalid-argument", "bot google-setup done completes the Google connection (external auth write) \u2014 pass confirm:true to proceed");
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.botGoogleSetupDone({ ...remoteOf(args) }) };
    }
    case "bot-google-setup-fail": {
      if (args.confirm !== true) return fail("invalid-argument", "bot google-setup fail ends the Google setup with a failure (external auth write) \u2014 pass confirm:true to proceed");
      const error = requiredString(args, "error");
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.botGoogleSetupFail({ error, ...remoteOf(args) }) };
    }
    case "bot-create": {
      const name2 = requiredString(args, "name"), purpose = requiredString(args, "purpose");
      const on = typedArg(args, "on", "string", action);
      const template = typedArg(args, "template", "string", action);
      const agent = typedArg(args, "agent", "string", action);
      const model = typedArg(args, "model", "string", action);
      const effort = typedArg(args, "effort", "string", action);
      const watches = typedArg(args, "watches", "string", action);
      const does = typedArg(args, "does", "string", action);
      const reports = typedArg(args, "reports", "string", action);
      const rawWorktree = args.worktree;
      if (rawWorktree !== void 0) {
        const worktrees = Array.isArray(rawWorktree) ? rawWorktree : [rawWorktree];
        if (worktrees.some((worktree) => typeof worktree !== "string" || worktree.trim() === "")) return fail("invalid-argument", "bot-create worktree entries must be non-empty strings");
      }
      return { ok: true, action, data: await deps.hub.botCreate({
        name: name2,
        purpose,
        on,
        template,
        agent,
        model,
        effort,
        watches,
        does,
        reports,
        worktree: rawWorktree,
        ...remoteOf(args)
      }) };
    }
    case "bot-import-plan": {
      const file = requiredString(args, "file");
      return { ok: true, action, data: await deps.hub.botImportPlan({ file, ...remoteOf(args) }) };
    }
    case "bot-import-done": {
      const file = requiredString(args, "file");
      return { ok: true, action, data: await deps.hub.botImportDone({ file, ...remoteOf(args) }) };
    }
    case "bot-composio-setup":
      if (args.confirm !== true) return fail("invalid-argument", "bot composio setup configures a Composio app connection for the bot (external integration write) \u2014 pass confirm:true to proceed");
      {
        const app = typedArg(args, "app", "string", action), name2 = typedArg(args, "name", "string", action);
        return { ok: true, action, data: await deps.hub.botComposioSetup({ app, name: name2, ...remoteOf(args) }) };
      }
    case "bot-composio-events":
      if (args.confirm !== true) return fail("invalid-argument", "bot composio events enables a Composio trigger and stores its signing secret (external integration write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.botComposioEvents({ hook: requiredString(args, "hook"), trigger: requiredString(args, "trigger"), config: args.config === void 0 ? void 0 : optionalJsonConfig(args, action), ...remoteOf(args) }) };
    case "bot-tools-connect":
      if (args.confirm !== true) return fail("invalid-argument", "bot tools connect starts the login/connection flow for a bot MCP tool (external auth write) \u2014 pass confirm:true to proceed");
      {
        const name2 = requiredString(args, "name"), finish = typedArg(args, "finish", "string", action), bot = typedArg(args, "bot", "string", action);
        return { ok: true, action, data: await deps.hub.botToolsConnect({ name: name2, finish, bot, ...remoteOf(args) }) };
      }
    case "bot-post": {
      if (args.confirm !== true) return fail("invalid-argument", "bot-post sends a message to the bot owner in their paired chat (external send) \u2014 pass confirm:true to proceed");
      const text = typedArg(args, "text", "string", action), textFile = typedArg(args, "textFile", "string", action), bot = typedArg(args, "bot", "string", action);
      if (text !== void 0 === (textFile !== void 0)) return fail("invalid-argument", "bot-post requires exactly one of text or textFile");
      return { ok: true, action, data: await deps.hub.botPost({ text, textFile, bot, ...remoteOf(args) }) };
    }
    case "bot-reply": {
      if (args.confirm !== true) return fail("invalid-argument", "bot-reply posts a reply to the external thread that woke the bot (external send) \u2014 pass confirm:true to proceed");
      const text = typedArg(args, "text", "string", action), textFile = typedArg(args, "textFile", "string", action), react = typedArg(args, "react", "string", action), cardFile = typedArg(args, "cardFile", "string", action), leaveThread = typedArg(args, "leaveThread", "boolean", action);
      return { ok: true, action, data: await deps.hub.botReply({ text, textFile, react, cardFile, leaveThread, choice: args.choice, ...botReplyInput(args, action), ...remoteOf(args) }) };
    }
    case "docs-create":
      if (args.confirm !== true) return fail("invalid-argument", "docs-create creates a new Google Doc (external write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.docsCreate({ title: requiredString(args, "title"), body: typedArg(args, "body", "string", action), bodyFile: typedArg(args, "bodyFile", "string", action), folder: typedArg(args, "folder", "string", action), account: typedArg(args, "account", "string", action), ...remoteOf(args) }) };
    case "docs-append":
      if (args.confirm !== true) return fail("invalid-argument", "docs-append appends markdown to an existing Google Doc (external write) \u2014 pass confirm:true to proceed");
      {
        const doc = requiredString(args, "doc"), body = typedArg(args, "body", "string", action), bodyFile = typedArg(args, "bodyFile", "string", action), account = typedArg(args, "account", "string", action);
        if (body !== void 0 === (bodyFile !== void 0)) return fail("invalid-argument", "docs-append requires exactly one of body or bodyFile");
        return { ok: true, action, data: await deps.hub.docsAppend({ doc, body, bodyFile, account, ...remoteOf(args) }) };
      }
    case "sheets-create":
      if (args.confirm !== true) return fail("invalid-argument", "sheets-create creates a new Google Sheet (external write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.sheetsCreate({ title: requiredString(args, "title"), account: typedArg(args, "account", "string", action), ...remoteOf(args) }) };
    case "sheets-append":
      if (args.confirm !== true) return fail("invalid-argument", "sheets-append appends rows to a Google Sheet (external write) \u2014 pass confirm:true to proceed");
      {
        const sheet = requiredString(args, "sheet"), tab = typedArg(args, "tab", "string", action), values = typedArg(args, "values", "string", action), valuesFile = typedArg(args, "valuesFile", "string", action), formulas = typedArg(args, "formulas", "boolean", action), account = typedArg(args, "account", "string", action);
        if (values !== void 0 === (valuesFile !== void 0)) return fail("invalid-argument", "sheets-append requires exactly one of values or valuesFile");
        try {
          if (values !== void 0) JSON.parse(values);
        } catch {
          return fail("invalid-argument", "sheets-append values must be valid JSON");
        }
        return { ok: true, action, data: await deps.hub.sheetsAppend({ sheet, tab, values, valuesFile, formulas, account, ...remoteOf(args) }) };
      }
    case "drive-upload":
      if (args.confirm !== true) return fail("invalid-argument", "drive-upload uploads a local file to Google Drive (external write) \u2014 pass confirm:true to proceed");
      {
        const path3 = requiredString(args, "path"), folder = typedArg(args, "folder", "string", action), convert = typedArg(args, "convert", "boolean", action), account = typedArg(args, "account", "string", action);
        return { ok: true, action, data: await deps.hub.driveUpload({ path: path3, folder, convert, account, ...remoteOf(args) }) };
      }
    case "skills-share":
      if (args.confirm !== true) return fail("invalid-argument", "skills-share publishes a skill bundle as an unlisted share link (external publish) \u2014 pass confirm:true to proceed");
      {
        const rawSkills = args.skill;
        const skills = rawSkills === void 0 ? [] : Array.isArray(rawSkills) ? rawSkills : [rawSkills];
        if (skills.length === 0 || skills.some((skill) => typeof skill !== "string" || skill.trim() === "")) return fail("invalid-argument", "skills-share requires one or more non-empty skill selectors");
        const bundleName = requiredString(args, "bundleName");
        const releaseNotes = typedArg(args, "releaseNotes", "string", action);
        return { ok: true, action, data: await deps.hub.skillsShare({ skill: skills, bundleName, releaseNotes, ...remoteOf(args) }) };
      }
    case "automations-watch-pr":
      if (args.confirm !== true) return fail("invalid-argument", "automations-watch-pr creates a one-shot watcher automation on a GitHub PR (persistent side effect) \u2014 pass confirm:true to proceed");
      typedArg(args, "by", "string", action);
      typedArg(args, "runsIn", "string", action);
      typedArg(args, "resultsTo", "string", action);
      return { ok: true, action, data: await deps.hub.automationsWatchPr({ ...automationsWatchPrInput(args, action), ...remoteOf(args) }) };
    case "artifacts-share": {
      if (args.confirm !== true) return fail("invalid-argument", "artifacts-share uploads and shares an HTML/Markdown artifact (external publish) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.artifactsShare({ file: requiredString(args, "file"), apiUrl: typedArg(args, "apiUrl", "string", action) }) };
    }
    case "artifacts-update": {
      if (args.confirm !== true) return fail("invalid-argument", "artifacts-update overwrites an already-shared artifact (external write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.artifactsUpdate({ file: requiredString(args, "file"), apiUrl: typedArg(args, "apiUrl", "string", action) }) };
    }
    case "artifacts-delete": {
      if (args.confirm !== true) return fail("invalid-argument", "artifacts-delete deletes a shared artifact (DESTRUCTIVE external write) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "artifacts-delete is destructive: pass confirmDestructive:true as well (second confirmation)");
      return { ok: true, action, data: await deps.hub.artifactsDelete({ id: requiredString(args, "id"), apiUrl: typedArg(args, "apiUrl", "string", action) }) };
    }
    case "artifacts-unshare": {
      if (args.confirm !== true) return fail("invalid-argument", "artifacts-unshare removes the share link of an artifact (DESTRUCTIVE external write) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "artifacts-unshare is destructive: pass confirmDestructive:true as well (second confirmation)");
      return { ok: true, action, data: await deps.hub.artifactsUnshare({ file: requiredString(args, "file"), apiUrl: typedArg(args, "apiUrl", "string", action) }) };
    }
    case "bot-chats-open": {
      if (args.confirm !== true) return fail("invalid-argument", "bot-chats-open opens a bot chat tab in its tab bar (GUI state change) \u2014 pass confirm:true to proceed");
      const chat = args.chat, bot = args.bot, focus = args.focus;
      if (typeof chat !== "string" || chat.trim() === "") return fail("invalid-argument", "bot-chats-open requires a non-empty chat id string");
      if (bot !== void 0 && (typeof bot !== "string" || bot.trim() === "")) return fail("invalid-argument", "bot-chats-open bot must be a non-empty string");
      if (focus !== void 0 && typeof focus !== "boolean") return fail("invalid-argument", "bot-chats-open focus must be a boolean");
      return { ok: true, action, data: await deps.hub.botChatsOpen({ chat, bot, focus }) };
    }
    case "terminal-set-pane-title":
      return { ok: true, action, data: await deps.hub.terminalSetPaneTitle({ terminal: requiredString(args, "terminal"), title: requiredString(args, "title") }) };
    case "terminal-split":
      if (typeof args.command === "string" && args.command.trim() !== "" && args.confirm !== true) {
        return fail("invalid-argument", "terminal-split --command executes the command in a new pane (execution effect) \u2014 pass confirm:true (boolean) to proceed, or split without --command");
      }
      return { ok: true, action, data: await deps.hub.terminalSplit({
        terminal: requiredString(args, "terminal"),
        direction: typeof args.direction === "string" ? args.direction : void 0,
        command: typeof args.command === "string" ? args.command : void 0,
        keepOpen: args.keepOpen === true
      }) };
    case "terminal-switch":
      return { ok: true, action, data: await deps.hub.terminalSwitch({ terminal: requiredString(args, "terminal") }) };
    case "worktree-activate":
      return { ok: true, action, data: await deps.hub.worktreeActivate(requiredString(args, "worktree")) };
    case "worktree-current":
      return { ok: true, action, data: await deps.hub.worktreeCurrent() };
    case "worktree-set":
      return { ok: true, action, data: await deps.hub.worktreeSet({
        worktree: requiredString(args, "worktree"),
        displayName: typeof args.displayName === "string" ? args.displayName : void 0,
        issue: typeof args.issue === "string" ? args.issue : void 0,
        pr: typeof args.pr === "string" ? args.pr : void 0,
        linearIssue: typeof args.linearIssue === "string" ? args.linearIssue : void 0,
        comment: typeof args.comment === "string" ? args.comment : void 0,
        workspaceStatus: typeof args.workspaceStatus === "string" ? args.workspaceStatus : void 0,
        unread: args.unread === true,
        read: args.read === true
      }) };
    case "agent-hooks-on":
      if (args.confirm !== true) {
        return fail("invalid-argument", "agent-hooks-on changes global agent hooks state (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.agentHooksOn() };
    case "agent-hooks-off":
      if (args.confirm !== true) {
        return fail("invalid-argument", "agent-hooks-off changes global agent hooks state (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.agentHooksOff() };
    case "agent-hooks-prepare-codex":
      return { ok: true, action, data: await deps.hub.agentHooksPrepareCodex() };
    case "agent-hooks-status":
      return { ok: true, action, data: await deps.hub.agentHooksStatus() };
    case "file-open":
      return { ok: true, action, data: await deps.hub.fileOpen({
        path: requiredString(args, "path"),
        line: typeof args.line === "number" ? args.line : void 0,
        column: typeof args.column === "number" ? args.column : void 0,
        worktree: typeof args.worktree === "string" ? args.worktree : void 0,
        focus: args.focus === true
      }) };
    case "file-open-changed":
      return { ok: true, action, data: await deps.hub.fileOpenChanged({
        mode: typeof args.mode === "string" ? args.mode : void 0,
        worktree: typeof args.worktree === "string" ? args.worktree : void 0,
        focus: args.focus === true
      }) };
    case "project-setup-clone":
      if (args.confirm !== true) {
        return fail("invalid-argument", "project-setup-clone clones a repository to the host path (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.projectSetupClone({
        project: requiredString(args, "project"),
        host: requiredString(args, "host"),
        url: requiredString(args, "url"),
        destination: requiredString(args, "destination"),
        folderName: typeof args.folderName === "string" ? args.folderName : void 0,
        displayName: typeof args.displayName === "string" ? args.displayName : void 0
      }) };
    case "project-setup-create":
      return { ok: true, action, data: await deps.hub.projectSetupCreate({
        project: requiredString(args, "project"),
        host: requiredString(args, "host"),
        setupId: typeof args.setupId === "string" ? args.setupId : void 0,
        path: typeof args.path === "string" ? args.path : void 0,
        kind: typeof args.kind === "string" ? args.kind : void 0,
        displayName: typeof args.displayName === "string" ? args.displayName : void 0,
        worktreeBasePath: typeof args.worktreeBasePath === "string" ? args.worktreeBasePath : void 0,
        gitUsername: typeof args.gitUsername === "string" ? args.gitUsername : void 0,
        state: typeof args.state === "string" ? args.state : void 0,
        method: typeof args.method === "string" ? args.method : void 0
      }) };
    case "project-setup-delete":
      if (args.force === true && args.confirm !== true) {
        return fail("invalid-argument", "project-setup-delete --force discards the setup record (DESTRUCTIVE) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.projectSetupDelete({
        setupId: requiredString(args, "setupId"),
        host: typeof args.host === "string" ? args.host : void 0,
        force: args.force === true
      }) };
    case "project-setup-update":
      return { ok: true, action, data: await deps.hub.projectSetupUpdate({
        setupId: requiredString(args, "setupId"),
        host: typeof args.host === "string" ? args.host : void 0,
        displayName: typeof args.displayName === "string" ? args.displayName : void 0,
        path: typeof args.path === "string" ? args.path : void 0,
        worktreeBasePath: typeof args.worktreeBasePath === "string" ? args.worktreeBasePath : void 0,
        gitUsername: typeof args.gitUsername === "string" ? args.gitUsername : void 0,
        kind: typeof args.kind === "string" ? args.kind : void 0,
        state: typeof args.state === "string" ? args.state : void 0,
        method: typeof args.method === "string" ? args.method : void 0
      }) };
    case "repo-hide":
      return { ok: true, action, data: await deps.hub.repoHide({
        repo: requiredString(args, "repo"),
        host: typeof args.host === "string" ? args.host : void 0
      }) };
    case "repo-unhide":
      return { ok: true, action, data: await deps.hub.repoUnhide({
        repo: requiredString(args, "repo"),
        host: typeof args.host === "string" ? args.host : void 0
      }) };
    case "repo-search-refs":
      return { ok: true, action, data: await deps.hub.repoSearchRefs({
        repo: requiredString(args, "repo"),
        query: requiredString(args, "query"),
        limit: typeof args.limit === "number" ? args.limit : void 0
      }) };
    case "repo-set-base-ref":
      return { ok: true, action, data: await deps.hub.repoSetBaseRef({
        repo: requiredString(args, "repo"),
        ref: requiredString(args, "ref")
      }) };
    case "repo-set":
      return { ok: true, action, data: await deps.hub.repoSet({
        repo: requiredString(args, "repo"),
        externalWorktreeVisibility: typeof args.externalWorktreeVisibility === "string" ? args.externalWorktreeVisibility : void 0,
        browserProfile: typeof args.browserProfile === "string" ? args.browserProfile : void 0
      }) };
    default:
      return void 0;
  }
}

// src/tools-linear.ts
async function linearSwitch(action, args, deps) {
  switch (action) {
    case "linear-connect":
      if (args.confirm !== true) return fail("invalid-argument", "linear connect stores a Linear API key on this Orca host (credential write, key via stdin) \u2014 pass confirm:true to proceed");
      {
        const key = requiredString(args, "key");
        typedArg(args, "pairingCode", "string", action);
        typedArg(args, "environment", "string", action);
        return { ok: true, action, data: await deps.hub.linearConnect({ key, ...remoteOf(args) }) };
      }
    case "linear-issue":
      return { ok: true, action, data: await deps.hub.linearIssue({
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        comments: args.comments === true,
        children: args.children === true,
        depth: typeof args.depth === "number" ? args.depth : void 0,
        attachments: args.attachments === true,
        relations: args.relations === true,
        // W2233 建议2：activity 在本动作只收布尔——字符串分支（emulator-launch 的
        // activity 名）显式拒绝，照 tab/on 的 typedArg 做法。
        activity: typedArg(args, "activity", "boolean", action) === true,
        full: args.full === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-list":
      return { ok: true, action, data: await deps.hub.linearList({
        filter: typeof args.filter === "string" ? args.filter : void 0,
        team: typeof args.team === "string" ? args.team : void 0,
        limit: typeof args.limit === "number" ? args.limit : void 0,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-list-issues":
      return { ok: true, action, data: await deps.hub.linearListIssues({
        team: typeof args.team === "string" ? args.team : void 0,
        cycle: typeof args.cycle === "string" ? args.cycle : void 0,
        label: typeof args.label === "string" ? args.label : void 0,
        limit: typeof args.limit === "number" ? args.limit : void 0,
        query: typeof args.query === "string" ? args.query : void 0,
        state: typeof args.state === "string" ? args.state : void 0,
        cursor: typeof args.cursor === "string" ? args.cursor : void 0,
        orderBy: typeof args.order === "string" ? args.order : void 0,
        project: typeof args.project === "string" ? args.project : void 0,
        release: typeof args.release === "string" ? args.release : void 0,
        assignee: typeof args.assignee === "string" ? args.assignee : void 0,
        delegate: typeof args.delegate === "string" ? args.delegate : void 0,
        parentId: typeof args.parentId === "string" ? args.parentId : void 0,
        priority: typeof args.priority === "string" ? args.priority : void 0,
        createdAt: typeof args.createdAt === "string" ? args.createdAt : void 0,
        updatedAt: typeof args.updatedAt === "string" ? args.updatedAt : void 0,
        includeArchived: args.includeArchived === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-search":
      return { ok: true, action, data: await deps.hub.linearSearch({
        query: requiredString(args, "query"),
        limit: typeof args.limit === "number" ? args.limit : void 0,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-project-list":
      return { ok: true, action, data: await deps.hub.linearProjectList({
        query: typeof args.query === "string" ? args.query : void 0,
        limit: typeof args.limit === "number" ? args.limit : void 0,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-team-list":
      return { ok: true, action, data: await deps.hub.linearTeamList({
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-team-labels":
      return { ok: true, action, data: await deps.hub.linearTeamLabels({
        team: requiredString(args, "team"),
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-team-members":
      return { ok: true, action, data: await deps.hub.linearTeamMembers({
        team: requiredString(args, "team"),
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-team-states":
      return { ok: true, action, data: await deps.hub.linearTeamStates({
        team: requiredString(args, "team"),
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-view-list":
      return { ok: true, action, data: await deps.hub.linearViewList({
        model: typeof args.model === "string" ? args.model : void 0,
        limit: typeof args.limit === "number" ? args.limit : void 0,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-view-issues":
      return { ok: true, action, data: await deps.hub.linearViewIssues({
        target: requiredString(args, "target"),
        limit: typeof args.limit === "number" ? args.limit : void 0,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-view-projects":
      return { ok: true, action, data: await deps.hub.linearViewProjects({
        target: requiredString(args, "target"),
        limit: typeof args.limit === "number" ? args.limit : void 0,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-view-show":
      return { ok: true, action, data: await deps.hub.linearViewShow({
        target: requiredString(args, "target"),
        model: typeof args.model === "string" ? args.model : void 0,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-create":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear create mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearCreate({
        title: requiredString(args, "title"),
        body: typeof args.body === "string" ? args.body : void 0,
        team: typeof args.team === "string" ? args.team : void 0,
        project: typeof args.project === "string" ? args.project : void 0,
        state: typeof args.state === "string" ? args.state : void 0,
        assignee: typeof args.assignee === "string" ? args.assignee : void 0,
        priority: typeof args.priority === "string" ? args.priority : void 0,
        estimate: typeof args.estimate === "string" ? args.estimate : void 0,
        dueDate: typeof args.dueDate === "string" ? args.dueDate : void 0,
        labels: typeof args.label === "string" ? [args.label] : Array.isArray(args.label) ? args.label.map(String) : void 0,
        parent: typeof args.parent === "string" ? args.parent : void 0,
        parentCurrent: args.parentCurrent === true,
        writeId: typeof args.writeId === "string" ? args.writeId : void 0,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-save-issue":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear save-issue mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearSaveIssue({
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        team: typeof args.team === "string" ? args.team : void 0,
        title: typeof args.title === "string" ? args.title : void 0,
        description: typeof args.body === "string" ? args.body : void 0,
        state: typeof args.state === "string" ? args.state : void 0,
        assignee: typeof args.assignee === "string" ? args.assignee : void 0,
        priority: typeof args.priority === "string" ? args.priority : void 0,
        estimate: typeof args.estimate === "string" ? args.estimate : void 0,
        dueDate: typeof args.dueDate === "string" ? args.dueDate : void 0,
        labels: typeof args.label === "string" ? [args.label] : Array.isArray(args.label) ? args.label.map(String) : void 0,
        project: typeof args.project === "string" ? args.project : void 0,
        parentId: typeof args.parentId === "string" ? args.parentId : void 0,
        writeId: typeof args.writeId === "string" ? args.writeId : void 0,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-status-set":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear status-set mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearStatusSet({
        to: requiredString(args, "to"),
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-priority-set":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear priority-set mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearPrioritySet({
        to: requiredString(args, "to"),
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-priority-clear":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear priority-clear mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearPriorityClear({
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-assignee-set":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear assignee-set mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearAssigneeSet({
        me: args.me === true,
        toId: typeof args.toId === "string" ? args.toId : void 0,
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-assignee-clear":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear assignee-clear mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearAssigneeClear({
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-label-set":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear label-set mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearLabelSet({
        labels: typeof args.label === "string" ? [args.label] : Array.isArray(args.label) ? args.label.map(String) : void 0,
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-label-add":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear label-add mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearLabelAdd({
        labels: typeof args.label === "string" ? [args.label] : Array.isArray(args.label) ? args.label.map(String) : void 0,
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-label-remove":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear label-remove mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearLabelRemove({
        labels: typeof args.label === "string" ? [args.label] : Array.isArray(args.label) ? args.label.map(String) : void 0,
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-due-date-set":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear due-date-set mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearDueDateSet({
        to: requiredString(args, "to"),
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-due-date-clear":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear due-date-clear mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearDueDateClear({
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-estimate-set":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear estimate-set mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearEstimateSet({
        to: requiredString(args, "to"),
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-estimate-clear":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear estimate-clear mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearEstimateClear({
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-attach":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear attach mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearAttach({
        url: requiredString(args, "url"),
        title: typeof args.title === "string" ? args.title : void 0,
        writeId: typeof args.writeId === "string" ? args.writeId : void 0,
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-comment-add":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear comment-add mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearCommentAdd({
        body: requiredString(args, "body"),
        replyTo: typeof args.replyTo === "string" ? args.replyTo : void 0,
        writeId: typeof args.writeId === "string" ? args.writeId : void 0,
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-comment-edit":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear comment-edit mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearCommentEdit({
        commentId: requiredString(args, "commentId"),
        body: requiredString(args, "body"),
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-comment-delete":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear comment-delete mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearCommentDelete({
        commentId: requiredString(args, "commentId"),
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-relation-add":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear relation-add mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearRelationAdd({
        related: requiredString(args, "related"),
        type: requiredString(args, "type"),
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    case "linear-relation-remove":
      if (args.confirm !== true) {
        return fail("invalid-argument", "linear relation-remove mutates the external Linear workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.linearRelationRemove({
        related: requiredString(args, "related"),
        type: requiredString(args, "type"),
        issueId: typeof args.issueId === "string" ? args.issueId : void 0,
        current: args.current === true,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0
      }) };
    default:
      return void 0;
  }
}

// src/tools-jira.ts
async function jiraSwitch(action, args, deps) {
  switch (action) {
    case "jira-issue":
      return { ok: true, action, data: await deps.hub.jiraIssue({ key: requiredString(args, "key"), site: typeof args.site === "string" ? args.site : void 0 }) };
    case "jira-comment-list":
      return { ok: true, action, data: await deps.hub.jiraCommentList({ key: requiredString(args, "key"), site: typeof args.site === "string" ? args.site : void 0 }) };
    case "jira-comment-add":
      if (args.confirm !== true) {
        return fail("invalid-argument", "jira comment-add mutates the external Jira site (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.jiraCommentAdd({ key: requiredString(args, "key"), site: typeof args.site === "string" ? args.site : void 0, body: requiredString(args, "body") }) };
    case "jira-assignee-list":
      return { ok: true, action, data: await deps.hub.jiraAssigneeList({ key: requiredString(args, "key"), site: typeof args.site === "string" ? args.site : void 0, query: typeof args.query === "string" ? args.query : void 0 }) };
    case "jira-assignee-set":
      if (args.confirm !== true) {
        return fail("invalid-argument", "jira assignee-set mutates the external Jira site (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.jiraAssigneeSet({ key: requiredString(args, "key"), site: typeof args.site === "string" ? args.site : void 0, toId: requiredString(args, "toId") }) };
    case "jira-assignee-clear":
      if (args.confirm !== true) {
        return fail("invalid-argument", "jira assignee-clear mutates the external Jira site (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.jiraAssigneeClear({ key: requiredString(args, "key"), site: typeof args.site === "string" ? args.site : void 0 }) };
    case "jira-list":
      return { ok: true, action, data: await deps.hub.jiraList({
        filter: typeof args.filter === "string" ? args.filter : void 0,
        limit: typeof args.limit === "number" ? args.limit : void 0,
        site: typeof args.site === "string" ? args.site : void 0
      }) };
    case "jira-connection":
      return { ok: true, action, data: await deps.hub.jiraConnection() };
    case "jira-create":
      if (args.confirm !== true) {
        return fail("invalid-argument", "jira create mutates the external Jira site (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.jiraCreate({
        project: requiredString(args, "project"),
        type: requiredString(args, "type"),
        title: requiredString(args, "title"),
        body: typeof args.body === "string" ? args.body : void 0,
        fieldsJson: typeof args.fieldsJson === "string" ? args.fieldsJson : void 0,
        userFields: typeof args.userField === "string" ? [args.userField] : Array.isArray(args.userField) ? args.userField.map(String) : void 0,
        site: typeof args.site === "string" ? args.site : void 0
      }) };
    case "jira-label-add":
      if (args.confirm !== true) {
        return fail("invalid-argument", "jira label-add mutates the external Jira site (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.jiraLabelAdd({
        key: requiredString(args, "key"),
        labels: (typeof args.label === "string" ? [args.label] : Array.isArray(args.label) ? args.label.map(String) : void 0) ?? [],
        site: typeof args.site === "string" ? args.site : void 0
      }) };
    case "jira-label-rm":
      if (args.confirm !== true) {
        return fail("invalid-argument", "jira label-rm mutates the external Jira site (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.jiraLabelRm({
        key: requiredString(args, "key"),
        labels: (typeof args.label === "string" ? [args.label] : Array.isArray(args.label) ? args.label.map(String) : void 0) ?? [],
        site: typeof args.site === "string" ? args.site : void 0
      }) };
    case "jira-label-set":
      if (args.confirm !== true) {
        return fail("invalid-argument", "jira label-set mutates the external Jira site (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.jiraLabelSet({
        key: requiredString(args, "key"),
        labels: (typeof args.label === "string" ? [args.label] : Array.isArray(args.label) ? args.label.map(String) : void 0) ?? [],
        site: typeof args.site === "string" ? args.site : void 0
      }) };
    case "jira-priority-clear":
      if (args.confirm !== true) {
        return fail("invalid-argument", "jira priority-clear mutates the external Jira site (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.jiraPriorityClear({ key: requiredString(args, "key"), site: typeof args.site === "string" ? args.site : void 0 }) };
    case "jira-priority-list":
      return { ok: true, action, data: await deps.hub.jiraPriorityList({ site: typeof args.site === "string" ? args.site : void 0 }) };
    case "jira-priority-set":
      if (args.confirm !== true) {
        return fail("invalid-argument", "jira priority-set mutates the external Jira site (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.jiraPrioritySet({ key: requiredString(args, "key"), site: typeof args.site === "string" ? args.site : void 0, toId: requiredString(args, "toId") }) };
    case "jira-project-fields":
      return { ok: true, action, data: await deps.hub.jiraProjectFields({
        project: requiredString(args, "project"),
        type: requiredString(args, "type"),
        site: typeof args.site === "string" ? args.site : void 0
      }) };
    case "jira-project-list":
      return { ok: true, action, data: await deps.hub.jiraProjectList({ site: typeof args.site === "string" ? args.site : void 0 }) };
    case "jira-project-types":
      return { ok: true, action, data: await deps.hub.jiraProjectTypes({
        project: requiredString(args, "project"),
        site: typeof args.site === "string" ? args.site : void 0
      }) };
    case "jira-search":
      return { ok: true, action, data: await deps.hub.jiraSearch({
        jql: requiredString(args, "jql"),
        limit: typeof args.limit === "number" ? args.limit : void 0,
        site: typeof args.site === "string" ? args.site : void 0
      }) };
    case "jira-status-list":
      return { ok: true, action, data: await deps.hub.jiraStatusList({ key: requiredString(args, "key"), site: typeof args.site === "string" ? args.site : void 0 }) };
    case "jira-status-set":
      if (args.confirm !== true) {
        return fail("invalid-argument", "jira status-set mutates the external Jira site (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.jiraStatusSet({
        key: requiredString(args, "key"),
        to: typeof args.to === "string" ? args.to : void 0,
        toId: typeof args.toId === "string" ? args.toId : void 0,
        site: typeof args.site === "string" ? args.site : void 0
      }) };
    default:
      return void 0;
  }
}

// src/tools-google.ts
async function googleSwitch(action, args, deps) {
  switch (action) {
    case "gmail-archive":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google archive is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.gmailArchive({
        targets: (typeof args.target === "string" ? [args.target] : Array.isArray(args.target) ? args.target.map(String) : void 0) ?? [],
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "gmail-label":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google label is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.gmailLabel({
        targets: (typeof args.target === "string" ? [args.target] : Array.isArray(args.target) ? args.target.map(String) : void 0) ?? [],
        addLabels: typeof args.addLabel === "string" ? [args.addLabel] : Array.isArray(args.addLabel) ? args.addLabel.map(String) : void 0,
        removeLabels: typeof args.removeLabel === "string" ? [args.removeLabel] : Array.isArray(args.removeLabel) ? args.removeLabel.map(String) : void 0,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "gmail-mark-read":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google mark-read is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.gmailMarkRead({
        targets: (typeof args.target === "string" ? [args.target] : Array.isArray(args.target) ? args.target.map(String) : void 0) ?? [],
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "gmail-read":
      return { ok: true, action, data: await deps.hub.gmailRead({
        target: requiredString(args, "target"),
        offset: typeof args.offset === "number" ? args.offset : void 0,
        download: args.download === true,
        out: typeof args.out === "string" ? args.out : void 0,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "gmail-search":
      return { ok: true, action, data: await deps.hub.gmailSearch({
        query: requiredString(args, "query"),
        limit: typeof args.limit === "number" ? args.limit : void 0,
        pageToken: typeof args.pageToken === "string" ? args.pageToken : void 0,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "gmail-draft":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google draft is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.gmailDraft({
        to: typeof args.to === "string" ? args.to : void 0,
        subject: requiredString(args, "subject"),
        body: requiredString(args, "body"),
        replyTo: typeof args.replyTo === "string" ? args.replyTo : void 0,
        replyAll: args.replyAll === true,
        forward: typeof args.forward === "string" ? args.forward : void 0,
        draft: typeof args.draft === "string" ? args.draft : void 0,
        cc: typeof args.cc === "string" ? args.cc : void 0,
        bcc: typeof args.bcc === "string" ? args.bcc : void 0,
        attachments: typeof args.attachment === "string" ? [args.attachment] : Array.isArray(args.attachment) ? args.attachment.map(String) : void 0,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "gmail-send":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google send is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.gmailSend({
        draft: requiredString(args, "draft"),
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "google-bot":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google google-bot is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.googleBot({
        bot: requiredString(args, "bot"),
        // W2139 A1: 三态透传——true 发 --on、false 发 --off、不传都不发（不传 ≠ 关）。
        // W2187 建议3：on 在本动作只收布尔——字符串分支（docs-comment 的锚点）显式拒绝。
        on: typedArg(args, "on", "boolean", action),
        accounts: typeof args.accounts === "string" ? args.accounts : void 0
      }) };
    case "google-default":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google google-default is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.googleDefault({
        email: typeof args.to === "string" ? args.to : void 0
      }) };
    case "google-status":
      return { ok: true, action, data: await deps.hub.googleStatus({ check: args.check === true }) };
    case "google-connect":
      if (args.confirm !== true) return fail("invalid-argument", "google connect signs a Google account in on this computer (external auth write) \u2014 pass confirm:true to proceed");
      {
        const services = typedArg(args, "services", "string", action), account = typedArg(args, "account", "string", action);
        return { ok: true, action, data: await deps.hub.googleConnect({ services, account }) };
      }
    case "google-disconnect":
      if (args.confirm !== true) return fail("invalid-argument", "google disconnect removes a Google sign-in from this computer (destructive auth write) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "google-disconnect is destructive: pass confirmDestructive:true as well (second confirmation)");
      {
        const account = typedArg(args, "account", "string", action), revoke = typedArg(args, "revoke", "boolean", action);
        return { ok: true, action, data: await deps.hub.googleDisconnect({ account, revoke }) };
      }
    case "google-client-export":
      if (args.confirm !== true) return fail("invalid-argument", "google client export writes the Google OAuth client config to a file (credential-adjacent write) \u2014 pass confirm:true to proceed");
      const out = requiredString(args, "out");
      return { ok: true, action, data: await deps.hub.googleClientExport({ out }) };
    case "google-client-import":
      if (args.confirm !== true) return fail("invalid-argument", "google client import loads a Google OAuth client config file (credential write) \u2014 pass confirm:true to proceed");
      const file = requiredString(args, "file");
      return { ok: true, action, data: await deps.hub.googleClientImport({ file }) };
    case "calendar-list":
      return { ok: true, action, data: await deps.hub.calendarList({
        from: typeof args.from === "string" ? args.from : void 0,
        to: typeof args.to === "string" ? args.to : void 0,
        calendarId: typeof args.calendarId === "string" ? args.calendarId : void 0,
        pageToken: typeof args.pageToken === "string" ? args.pageToken : void 0,
        calendars: args.calendars === true,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "calendar-get":
      return { ok: true, action, data: await deps.hub.calendarGet({
        target: requiredString(args, "target"),
        calendarId: typeof args.calendarId === "string" ? args.calendarId : void 0,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "calendar-create":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google calendar-create is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.calendarCreate({
        title: requiredString(args, "title"),
        start: requiredString(args, "start"),
        calendarId: typeof args.calendarId === "string" ? args.calendarId : void 0,
        end: typeof args.end === "string" ? args.end : void 0,
        duration: typeof args.duration === "string" ? args.duration : void 0,
        allDay: args.allDay === true,
        tz: typeof args.tz === "string" ? args.tz : void 0,
        with: typeof args.with === "string" ? args.with : void 0,
        where: typeof args.where === "string" ? args.where : void 0,
        body: typeof args.body === "string" ? args.body : void 0,
        repeat: typeof args.repeat === "string" ? args.repeat : void 0,
        meet: args.meet === true,
        noNotify: args.noNotify === true,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "calendar-update":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google calendar-update is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.calendarUpdate({
        target: requiredString(args, "target"),
        calendarId: typeof args.calendarId === "string" ? args.calendarId : void 0,
        title: typeof args.title === "string" ? args.title : void 0,
        start: typeof args.start === "string" ? args.start : void 0,
        end: typeof args.end === "string" ? args.end : void 0,
        duration: typeof args.duration === "string" ? args.duration : void 0,
        allDay: args.allDay === true,
        tz: typeof args.tz === "string" ? args.tz : void 0,
        where: typeof args.where === "string" ? args.where : void 0,
        body: typeof args.body === "string" ? args.body : void 0,
        with: typeof args.with === "string" ? args.with : void 0,
        without: typeof args.without === "string" ? args.without : void 0,
        meet: args.meet === true,
        series: args.series === true,
        noNotify: args.noNotify === true,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "calendar-delete":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google calendar-delete is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.calendarDelete({
        target: requiredString(args, "target"),
        series: args.series === true,
        noNotify: args.noNotify === true,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "calendar-respond":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google calendar-respond is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.calendarRespond({
        target: requiredString(args, "target"),
        response: requiredString(args, "response"),
        series: args.series === true,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "calendar-suggest-time":
      return { ok: true, action, data: await deps.hub.calendarSuggestTime({
        with: requiredString(args, "with"),
        duration: requiredString(args, "duration"),
        hours: typeof args.hours === "string" ? args.hours : void 0,
        from: typeof args.from === "string" ? args.from : void 0,
        to: typeof args.to === "string" ? args.to : void 0,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "contacts-find":
      return { ok: true, action, data: await deps.hub.contactsFind({
        name: requiredString(args, "name"),
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "drive-search":
      return { ok: true, action, data: await deps.hub.driveSearch({
        query: typeof args.query === "string" ? args.query : void 0,
        in: typeof args.in === "string" ? args.in : void 0,
        limit: typeof args.limit === "number" ? args.limit : void 0,
        pageToken: typeof args.pageToken === "string" ? args.pageToken : void 0,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "drive-list":
      return { ok: true, action, data: await deps.hub.driveList({
        folder: requiredString(args, "folder"),
        limit: typeof args.limit === "number" ? args.limit : void 0,
        pageToken: typeof args.pageToken === "string" ? args.pageToken : void 0,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "drive-read":
      return { ok: true, action, data: await deps.hub.driveRead({
        file: requiredString(args, "file"),
        offset: typeof args.offset === "number" ? args.offset : void 0,
        download: args.download === true,
        out: typeof args.out === "string" ? args.out : void 0,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "drive-mkdir":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google drive-mkdir is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.driveMkdir({
        name: requiredString(args, "name"),
        in: typeof args.in === "string" ? args.in : void 0,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "drive-move":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google drive-move is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.driveMove({
        file: requiredString(args, "file"),
        folder: requiredString(args, "folder"),
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "drive-share":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google drive-share is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.driveShare({
        file: requiredString(args, "file"),
        with: requiredString(args, "with"),
        role: typeof args.role === "string" ? args.role : void 0,
        noNotify: args.noNotify === true,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "docs-read":
      return { ok: true, action, data: await deps.hub.docsRead({
        doc: requiredString(args, "doc"),
        offset: typeof args.offset === "number" ? args.offset : void 0,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "docs-replace":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google docs-replace is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.docsReplace({
        doc: requiredString(args, "doc"),
        pairs: typeof args.pairs === "string" ? args.pairs : void 0,
        oldText: typeof args.oldText === "string" ? args.oldText : void 0,
        newText: typeof args.newText === "string" ? args.newText : void 0,
        suggest: args.suggest === true,
        all: args.all === true,
        matchCase: args.matchCase === true,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "docs-comment":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google docs-comment is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.docsComment({
        doc: requiredString(args, "doc"),
        body: requiredString(args, "body"),
        // W2187 建议3：on 在本动作只收字符串（--on "<exact quote>" 锚点）——布尔分支显式拒绝。
        on: typedArg(args, "on", "string", action),
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "sheets-read":
      return { ok: true, action, data: await deps.hub.sheetsRead({
        sheet: requiredString(args, "sheet"),
        // W2187 建议3：tab 在 sheets 只收字符串（--tab <name> 标签名）——布尔分支（terminal-close）显式拒绝。
        tab: typedArg(args, "tab", "string", action),
        range: typeof args.range === "string" ? args.range : void 0,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "sheets-write":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google sheets-write is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.sheetsWrite({
        sheet: requiredString(args, "sheet"),
        // W2187 建议3：tab 在 sheets 只收字符串（--tab <name> 标签名）——布尔分支（terminal-close）显式拒绝。
        tab: typedArg(args, "tab", "string", action),
        range: requiredString(args, "range"),
        values: requiredString(args, "values"),
        formulas: args.formulas === true,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    case "sheets-upsert":
      if (args.confirm !== true) {
        return fail("invalid-argument", "google sheets-upsert is an external side effect (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.sheetsUpsert({
        sheet: requiredString(args, "sheet"),
        key: requiredString(args, "key"),
        // W2187 建议3：tab 在 sheets 只收字符串（--tab <name> 标签名）——布尔分支（terminal-close）显式拒绝。
        tab: typedArg(args, "tab", "string", action),
        values: requiredString(args, "values"),
        formulas: args.formulas === true,
        account: typeof args.account === "string" ? args.account : void 0
      }) };
    default:
      return void 0;
  }
}

// src/tools-slack.ts
async function slackSwitch(action, args, deps) {
  switch (action) {
    case "slack-attach":
      if (args.confirm !== true) {
        return fail("invalid-argument", "slack attach posts to a shared workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.slackAttach({
        place: requiredString(args, "place"),
        attachFile: requiredString(args, "attachFile"),
        text: typeof args.text === "string" ? args.text : void 0
      }) };
    case "slack-canvas":
      if (args.confirm !== true) {
        return fail("invalid-argument", "slack canvas posts to a shared workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.slackCanvas({
        place: requiredString(args, "place"),
        canvasTitle: requiredString(args, "canvasTitle"),
        markdown: typeof args.markdown === "string" ? args.markdown : void 0
      }) };
    case "slack-check":
      if (args.join === true && args.confirm !== true) {
        return fail("invalid-argument", "slack-check --join adds the bot to the channel (write) \u2014 pass confirm:true to proceed, or omit join for a read-only check");
      }
      if (args.join === true) {
        return { ok: true, action, data: await deps.hub.slackCheckJoin({ place: requiredString(args, "place") }) };
      }
      return { ok: true, action, data: await deps.hub.slackCheck({ place: requiredString(args, "place") }) };
    case "slack-delete":
      if (args.confirm !== true) {
        return fail("invalid-argument", "slack delete posts to a shared workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.slackDelete({ message: requiredString(args, "message") }) };
    case "slack-edit":
      if (args.confirm !== true) {
        return fail("invalid-argument", "slack edit posts to a shared workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.slackEdit({
        message: requiredString(args, "message"),
        text: requiredString(args, "text")
      }) };
    case "slack-find":
      return { ok: true, action, data: await deps.hub.slackFind({
        name: typeof args.name === "string" ? args.name : void 0,
        search: typeof args.search === "string" ? args.search : void 0,
        workspace: typeof args.workspace === "string" ? args.workspace : void 0,
        limit: typeof args.limit === "number" ? args.limit : void 0
      }) };
    case "slack-list":
      if (args.confirm !== true) {
        return fail("invalid-argument", "slack list posts to a shared workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.slackList({
        place: requiredString(args, "place"),
        canvasTitle: requiredString(args, "canvasTitle"),
        items: (typeof args.items === "string" ? [args.items] : Array.isArray(args.items) ? args.items.map(String) : void 0) ?? []
      }) };
    case "slack-pin":
      if (args.confirm !== true) {
        return fail("invalid-argument", "slack pin posts to a shared workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.slackPin({
        message: requiredString(args, "message"),
        remove: args.remove === true
      }) };
    case "slack-post":
      if (args.confirm !== true) {
        return fail("invalid-argument", "slack post posts to a shared workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.slackPost({
        place: requiredString(args, "place"),
        text: requiredString(args, "text"),
        at: typeof args.at === "string" ? args.at : void 0
      }) };
    case "slack-react":
      if (args.confirm !== true) {
        return fail("invalid-argument", "slack react posts to a shared workspace (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.slackReact({
        message: requiredString(args, "message"),
        emoji: requiredString(args, "emoji"),
        remove: args.remove === true
      }) };
    case "slack-read":
      return { ok: true, action, data: await deps.hub.slackRead({
        place: requiredString(args, "place"),
        limit: typeof args.limit === "number" ? args.limit : void 0,
        before: typeof args.before === "string" ? args.before : void 0,
        download: args.download === true,
        downloadId: typeof args.downloadId === "string" ? args.downloadId : void 0,
        out: typeof args.out === "string" ? args.out : void 0
      }) };
    case "slack-scheduled":
      if (typeof args.cancel === "string" && args.cancel.trim() !== "" && args.confirm !== true) {
        return fail("invalid-argument", "slack-scheduled --cancel withdraws a scheduled message (write) \u2014 pass confirm:true to proceed");
      }
      if (typeof args.cancel === "string" && args.cancel.trim() !== "") {
        return { ok: true, action, data: await deps.hub.slackScheduledCancel({ place: requiredString(args, "place"), cancel: args.cancel }) };
      }
      return { ok: true, action, data: await deps.hub.slackScheduledRead({ place: requiredString(args, "place") }) };
    default:
      return void 0;
  }
}

// src/tools-emulator.ts
async function emulatorSwitch(action, args, deps) {
  switch (action) {
    case "emulator-attach":
      if (args.confirm !== true) {
        return fail("invalid-argument", "emulator attach drives a real Android device (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.emulatorAttach({
        device: typeof args.device === "string" ? args.device : void 0,
        worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0,
        focus: args.focus === true
      }) };
    case "emulator-ax":
      return { ok: true, action, data: await deps.hub.emulatorAx({
        device: typeof args.device === "string" ? args.device : void 0,
        worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0
      }) };
    case "emulator-button":
      if (args.confirm !== true) {
        return fail("invalid-argument", "emulator button drives a real Android device (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.emulatorButton({
        name: requiredString(args, "name"),
        device: typeof args.device === "string" ? args.device : void 0,
        worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0
      }) };
    case "emulator-devices":
      return { ok: true, action, data: await deps.hub.emulatorDevices({ worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0 }) };
    case "emulator-exec":
      if (args.confirm !== true) {
        return fail("invalid-argument", "emulator exec drives a real Android device (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.emulatorExec({
        command: requiredString(args, "command"),
        device: typeof args.device === "string" ? args.device : void 0,
        worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0
      }) };
    case "emulator-gesture":
      if (args.confirm !== true) {
        return fail("invalid-argument", "emulator gesture drives a real Android device (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.emulatorGesture({
        gestureJson: requiredString(args, "gestureJson"),
        device: typeof args.device === "string" ? args.device : void 0,
        worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0
      }) };
    case "emulator-install":
      if (args.confirm !== true) {
        return fail("invalid-argument", "emulator install drives a real Android device (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.emulatorInstall({
        apkPath: requiredString(args, "apkPath"),
        reinstall: args.reinstall === true,
        device: typeof args.device === "string" ? args.device : void 0
      }) };
    case "emulator-kill":
      if (args.confirm !== true) {
        return fail("invalid-argument", "emulator kill drives a real Android device (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.emulatorKill({
        device: typeof args.device === "string" ? args.device : void 0,
        worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0
      }) };
    case "emulator-launch":
      if (args.confirm !== true) {
        return fail("invalid-argument", "emulator launch drives a real Android device (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.emulatorLaunch({
        packageName: requiredString(args, "packageName"),
        // W2233 建议2：activity 在本动作只收字符串（--activity <name>）——布尔分支
        // （linear-issue 的 activity feed）显式拒绝，照 tab/on 的 typedArg 做法。
        activity: typedArg(args, "activity", "string", action),
        device: typeof args.device === "string" ? args.device : void 0
      }) };
    case "emulator-list":
      return { ok: true, action, data: await deps.hub.emulatorList({ worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0 }) };
    case "emulator-logcat":
      return { ok: true, action, data: await deps.hub.emulatorLogcat({
        lines: typeof args.lines === "number" ? args.lines : void 0,
        device: typeof args.device === "string" ? args.device : void 0,
        worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0
      }) };
    case "emulator-permissions":
      if (args.confirm !== true) {
        return fail("invalid-argument", "emulator permissions drives a real Android device (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.emulatorPermissions({
        permissionOp: requiredString(args, "permissionOp"),
        packageName: requiredString(args, "packageName"),
        permission: requiredString(args, "permission"),
        device: typeof args.device === "string" ? args.device : void 0
      }) };
    case "emulator-rotate":
      if (args.confirm !== true) {
        return fail("invalid-argument", "emulator rotate drives a real Android device (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.emulatorRotate({
        orientation: requiredString(args, "orientation"),
        device: typeof args.device === "string" ? args.device : void 0,
        worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0
      }) };
    case "emulator-shutdown":
      if (args.confirm !== true) {
        return fail("invalid-argument", "emulator shutdown drives a real Android device (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.emulatorShutdown({
        device: typeof args.device === "string" ? args.device : void 0,
        worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0,
        emulator: typeof args.emulator === "string" ? args.emulator : void 0
      }) };
    case "emulator-tap":
      if (args.confirm !== true) {
        return fail("invalid-argument", "emulator tap drives a real Android device (write) \u2014 pass confirm:true to proceed");
      }
      if (typeof args.tapX !== "number" || typeof args.tapY !== "number") {
        return fail("invalid-argument", "emulator-tap requires numeric tapX and tapY");
      }
      return { ok: true, action, data: await deps.hub.emulatorTap({
        tapX: args.tapX,
        tapY: args.tapY,
        device: typeof args.device === "string" ? args.device : void 0,
        worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0
      }) };
    case "emulator-type":
      if (args.confirm !== true) {
        return fail("invalid-argument", "emulator type drives a real Android device (write) \u2014 pass confirm:true to proceed");
      }
      return { ok: true, action, data: await deps.hub.emulatorType({
        typeText: requiredString(args, "typeText"),
        device: typeof args.device === "string" ? args.device : void 0,
        worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0
      }) };
    default:
      return void 0;
  }
}

// src/tools-readonly.ts
async function readonlySwitch(action, args, deps) {
  switch (action) {
    case "account-add":
      if (args.confirm !== true) return fail("invalid-argument", "account add starts an Orca agent account sign-in (credential write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.accountAdd({
        agent: args.agent,
        label: args.label,
        integration: args.integration,
        method: args.method,
        answer: args.answer
      }) };
    case "account-rm":
      if (args.confirm !== true) return fail("invalid-argument", "account rm removes an Orca agent account (destructive credential write) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "account-rm is destructive: pass confirmDestructive:true as well (second confirmation)");
      return { ok: true, action, data: await deps.hub.accountRm({
        agent: args.agent,
        account: args.account
      }) };
    case "account-select":
      if (args.confirm !== true) return fail("invalid-argument", "account select switches the active Orca agent account (changes the identity of later calls) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.accountSelect({
        agent: args.agent,
        account: args.account
      }) };
    case "account-list":
      return { ok: true, action, data: await deps.hub.accountList({ agent: typeof args.agent === "string" ? args.agent : void 0 }) };
    case "auth-login":
      if (args.confirm !== true) return fail("invalid-argument", "auth login signs this Orca host in to the Orca account (prints a sign-in link and code) \u2014 pass confirm:true to proceed");
      {
        const org = typedArg(args, "org", "string", action), useSwitch = typedArg(args, "switch", "boolean", action);
        typedArg(args, "pairingCode", "string", action);
        typedArg(args, "environment", "string", action);
        return { ok: true, action, data: await deps.hub.authLogin({ org, switch: useSwitch, ...remoteOf(args) }) };
      }
    case "auth-logout":
      if (args.confirm !== true) return fail("invalid-argument", "auth logout signs this Orca host out of the Orca account (destructive auth write) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "auth-logout is destructive: pass confirmDestructive:true as well (second confirmation)");
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.authLogout({ ...remoteOf(args) }) };
    case "auth-status":
      return { ok: true, action, data: await deps.hub.authStatus() };
    case "artifacts-list":
      return { ok: true, action, data: await deps.hub.artifactsList({ cursor: typeof args.cursor === "string" ? args.cursor : void 0 }) };
    case "automations-list":
      return { ok: true, action, data: await deps.hub.automationsList() };
    case "automations-runs":
      return { ok: true, action, data: await deps.hub.automationsRuns({
        automationId: typeof args.automationId === "string" ? args.automationId : void 0,
        limit: typeof args.limit === "number" ? args.limit : void 0,
        cursor: typeof args.cursor === "string" ? args.cursor : void 0
      }) };
    case "automations-show":
      return { ok: true, action, data: await deps.hub.automationsShow({
        automationId: typeof args.automationId === "string" ? args.automationId : ""
      }) };
    case "automations-trigger-options":
      return { ok: true, action, data: await deps.hub.automationsTriggerOptions({
        bot: typeof args.bot === "string" ? args.bot : void 0,
        source: typeof args.source === "string" ? args.source : void 0
      }) };
    case "bot-asks":
      return { ok: true, action, data: await deps.hub.botAsks() };
    case "bot-chats":
      return { ok: true, action, data: await deps.hub.botChats({
        bot: typeof args.bot === "string" ? args.bot : void 0,
        all: args.all === true
      }) };
    case "bot-connectors":
      return { ok: true, action, data: await deps.hub.botConnectors() };
    case "bot-list":
      return { ok: true, action, data: await deps.hub.botList() };
    case "bot-tools":
      return { ok: true, action, data: await deps.hub.botTools({ bot: typeof args.bot === "string" ? args.bot : void 0 }) };
    case "skills-get":
      return { ok: true, action, data: await deps.hub.skillsGet({
        topic: typeof args.topic === "string" ? args.topic : "",
        full: args.full === true,
        reference: typeof args.reference === "string" ? args.reference : void 0,
        references: args.references === true
      }) };
    case "skills-installed":
      return { ok: true, action, data: await deps.hub.skillsInstalled() };
    case "skills-list":
      return { ok: true, action, data: await deps.hub.skillsList() };
    // ---- W2260 B1: local pure reads (12) — plain reads, no confirm, no ledger.
    case "window-list":
      return { ok: true, action, data: await deps.hub.windowList() };
    case "diagnostics-memory":
      return { ok: true, action, data: await deps.hub.diagnosticsMemory({
        pairingCode: typeof args.pairingCode === "string" ? args.pairingCode : void 0,
        environment: typeof args.environment === "string" ? args.environment : void 0
      }) };
    case "mcp-list":
      return { ok: true, action, data: await deps.hub.mcpList({
        pairingCode: typeof args.pairingCode === "string" ? args.pairingCode : void 0,
        environment: typeof args.environment === "string" ? args.environment : void 0
      }) };
    case "vm-recipe-doctor":
      return { ok: true, action, data: await deps.hub.vmRecipeDoctor({
        recipeId: requiredString(args, "recipeId"),
        repoPath: typeof args.repoPath === "string" ? args.repoPath : void 0
      }) };
    case "terminal-daemon-status":
      return { ok: true, action, data: await deps.hub.terminalDaemonStatus({
        pairingCode: typeof args.pairingCode === "string" ? args.pairingCode : void 0,
        environment: typeof args.environment === "string" ? args.environment : void 0
      }) };
    case "terminal-daemon-restart":
      if (args.confirm !== true) return fail("invalid-argument", "terminal-daemon restart restarts the terminal daemon (destructive: ENDS every process running in its terminals) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "terminal-daemon-restart is destructive: pass confirmDestructive:true as well (second confirmation)");
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.terminalDaemonRestart({ ...remoteOf(args) }) };
    case "cookie-sources":
      return { ok: true, action, data: await deps.hub.cookieSources({
        pairingCode: typeof args.pairingCode === "string" ? args.pairingCode : void 0,
        environment: typeof args.environment === "string" ? args.environment : void 0
      }) };
    case "ports":
      return { ok: true, action, data: await deps.hub.ports({
        worktree: typeof args.worktree === "string" ? args.worktree : void 0,
        all: args.all === true,
        pairingCode: typeof args.pairingCode === "string" ? args.pairingCode : void 0,
        environment: typeof args.environment === "string" ? args.environment : void 0
      }) };
    case "host-list":
      return { ok: true, action, data: await deps.hub.hostList({
        includeWsl: args.includeWsl === true
      }) };
    case "host-rm":
      if (args.confirm !== true) return fail("invalid-argument", "host rm removes a saved SSH target from this Orca host (destructive write) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "host-rm is destructive: pass confirmDestructive:true as well (second confirmation)");
      return { ok: true, action, data: await deps.hub.hostRm({
        host: requiredString(args, "host")
      }) };
    case "serve-service-status":
      return { ok: true, action, data: await deps.hub.serveServiceStatus() };
    case "serve-reset-identity":
      if (args.confirm !== true) return fail("invalid-argument", "serve reset-identity replaces the pairing key and removes every paired device (destructive) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "serve-reset-identity is destructive: pass confirmDestructive:true as well (second confirmation)");
      return { ok: true, action, data: await deps.hub.serveResetIdentity() };
    case "serve-restore-resume":
      if (args.confirm !== true) return fail("invalid-argument", "serve restore resume clears the paused automatic session restore of the running Orca (starts resumed sessions) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.serveRestoreResume() };
    case "serve-service-install":
      if (args.confirm !== true) return fail("invalid-argument", "serve service install installs an Orca runtime service (persistent system change; not available on Windows yet) \u2014 pass confirm:true to proceed");
      {
        const port = args.port;
        const bind = typedArg(args, "bind", "string", action);
        const pairingAddress = typedArg(args, "pairingAddress", "string", action);
        const allowPublic = typedArg(args, "allowPublic", "boolean", action);
        const refusePublic = typedArg(args, "refusePublic", "boolean", action);
        const command = typedArg(args, "command", "string", action);
        const dryRun = typedArg(args, "dryRun", "boolean", action);
        return { ok: true, action, data: await deps.hub.serveServiceInstall({ port, bind, pairingAddress, allowPublic, refusePublic, command, dryRun }) };
      }
    case "serve-service-uninstall":
      if (args.confirm !== true) return fail("invalid-argument", "serve service uninstall stops and removes the Orca runtime service (destructive) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "serve-service-uninstall is destructive: pass confirmDestructive:true as well (second confirmation)");
      return { ok: true, action, data: await deps.hub.serveServiceUninstall() };
    case "serve":
      if (args.confirm !== true) return fail("invalid-argument", "serve starts a long-running Orca runtime server on this machine (new listening endpoint) \u2014 pass confirm:true to proceed");
      if (args.pairingCode !== void 0 || args.environment !== void 0) return fail("invalid-argument", "serve is local and does not accept remote target selectors");
      {
        const port = args.port;
        const bind = typedArg(args, "bind", "string", action);
        const pairingAddress = typedArg(args, "pairingAddress", "string", action);
        const allowPublic = typedArg(args, "allowPublic", "boolean", action);
        const refusePublic = typedArg(args, "refusePublic", "boolean", action);
        const mobilePairing = typedArg(args, "mobilePairing", "boolean", action);
        const noPairing = typedArg(args, "noPairing", "boolean", action);
        const grantDesktopControl = typedArg(args, "grantDesktopControl", "boolean", action);
        const projectRoot = typedArg(args, "projectRoot", "string", action);
        const recipeJson = typedArg(args, "recipeJson", "boolean", action);
        const supervise = typedArg(args, "supervise", "boolean", action);
        const force = typedArg(args, "force", "boolean", action);
        const reclaimStaleLock = typedArg(args, "reclaimStaleLock", "boolean", action);
        const dataRoot = typedArg(args, "dataRoot", "string", action);
        const yes = typedArg(args, "yes", "boolean", action);
        return { ok: true, action, data: await deps.hub.serve({
          port,
          bind,
          pairingAddress,
          allowPublic,
          refusePublic,
          mobilePairing,
          noPairing,
          grantDesktopControl,
          projectRoot,
          recipeJson,
          supervise,
          force,
          reclaimStaleLock,
          dataRoot,
          yes
        }) };
      }
    case "environment-list":
      return { ok: true, action, data: await deps.hub.environmentList() };
    case "environment-show":
      return { ok: true, action, data: await deps.hub.environmentShow({
        environment: requiredString(args, "environment")
      }) };
    case "environment-add":
      if (args.confirm !== true) return fail("invalid-argument", "environment add saves a remote Orca runtime environment from a pairing code (credential-adjacent write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.environmentAdd({
        name: requiredString(args, "name"),
        pairingCode: requiredString(args, "pairingCode")
      }) };
    case "environment-rm":
      if (args.confirm !== true) return fail("invalid-argument", "environment rm removes a saved Orca runtime environment (destructive write) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "environment-rm is destructive: pass confirmDestructive:true as well (second confirmation)");
      return { ok: true, action, data: await deps.hub.environmentRm({
        environment: requiredString(args, "environment")
      }) };
    case "environment-forget":
      if (args.confirm !== true) return fail("invalid-argument", "environment forget removes a saved Orca environment without contacting its host (destructive write) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "environment-forget is destructive: pass confirmDestructive:true as well (second confirmation)");
      return { ok: true, action, data: await deps.hub.environmentForget({
        environment: requiredString(args, "environment")
      }) };
    case "environment-rollback":
      if (args.confirm !== true) return fail("invalid-argument", "environment rollback rolls a managed Orca server back to its previous version (destructive write) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "environment-rollback is destructive: pass confirmDestructive:true as well (second confirmation)");
      return { ok: true, action, data: await deps.hub.environmentRollback({
        environment: requiredString(args, "environment")
      }) };
    case "environment-stop":
      if (args.confirm !== true) return fail("invalid-argument", "environment stop stops a managed Orca server and removes it from this machine (destructive: its terminals end) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "environment-stop is destructive: pass confirmDestructive:true as well (second confirmation)");
      return { ok: true, action, data: await deps.hub.environmentStop({
        environment: requiredString(args, "environment")
      }) };
    case "environment-cancel-stop":
      if (args.confirm !== true) return fail("invalid-argument", "environment cancel-stop withdraws a pending managed Orca server stop \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.environmentCancelStop({
        environment: requiredString(args, "environment")
      }) };
    case "environment-update":
      if (args.confirm !== true) return fail("invalid-argument", "environment update updates a managed Orca server version (may restart over running terminals with force) \u2014 pass confirm:true to proceed");
      {
        const environment = requiredString(args, "environment");
        const force = typedArg(args, "force", "boolean", action);
        const yes = typedArg(args, "yes", "boolean", action);
        if (yes === true && force !== true) return fail("invalid-argument", "environment-update --yes requires force:true");
        return { ok: true, action, data: await deps.hub.environmentUpdate({ environment, force, yes }) };
      }
    case "environment-recover":
      if (args.confirm !== true) return fail("invalid-argument", "environment recover restores a managed Orca server to its pre-launch snapshot (may discard changed state with acceptChangedState) \u2014 pass confirm:true to proceed");
      {
        const environment = requiredString(args, "environment");
        const acceptChangedState = typedArg(args, "acceptChangedState", "boolean", action);
        const yes = typedArg(args, "yes", "boolean", action);
        if (yes === true && acceptChangedState !== true) return fail("invalid-argument", "environment-recover --yes requires acceptChangedState:true");
        return { ok: true, action, data: await deps.hub.environmentRecover({ environment, acceptChangedState, yes }) };
      }
    case "profile-state-exports":
      return { ok: true, action, data: await deps.hub.profileStateExports({
        profileId: typeof args.profileId === "string" ? args.profileId : void 0
      }) };
    case "profile-state-rollback":
      if (args.confirm !== true) return fail("invalid-argument", "profile state rollback replaces profile state from a backup/revision or repair (destructive: archives and replaces state) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "profile-state-rollback is destructive: pass confirmDestructive:true as well (second confirmation)");
      {
        const repair = typedArg(args, "repair", "boolean", action);
        const backup = typedArg(args, "backup", "string", action);
        const revision = typedArg(args, "revision", "string", action);
        const currentJson = typedArg(args, "currentJson", "boolean", action);
        const currentSqlite = typedArg(args, "currentSqlite", "boolean", action);
        const latestJson = typedArg(args, "latestJson", "boolean", action);
        const profileId = typedArg(args, "profileId", "string", action);
        const selectedModes = Number(repair === true) + Number(backup !== void 0) + Number(revision !== void 0) + Number(currentJson === true) + Number(currentSqlite === true) + Number(latestJson === true);
        if (selectedModes !== 1) return fail("invalid-argument", "profile-state-rollback requires exactly one mode: repair, backup, revision, currentJson, currentSqlite, or latestJson");
        return { ok: true, action, data: await deps.hub.profileStateRollback({ repair, backup, revision, currentJson, currentSqlite, latestJson, profileId }) };
      }
    // W2335 B2 T1 余量（19 条外部/GUI 只读）
    case "vm-env-doctor":
      return { ok: true, action, data: await deps.hub.vmEnvDoctor({ path: typeof args.path === "string" ? args.path : void 0 }) };
    case "tab-profile-list":
      return { ok: true, action, data: await deps.hub.tabProfileList(remoteOf(args)) };
    case "tab-profile-show":
      return { ok: true, action, data: await deps.hub.tabProfileShow({
        page: requiredString(args, "page"),
        worktree: typeof args.worktree === "string" ? args.worktree : void 0,
        ...remoteOf(args)
      }) };
    case "pair-devices":
      return { ok: true, action, data: await deps.hub.pairDevices(remoteOf(args)) };
    case "pair-mobile":
      if (args.confirm !== true) return fail("invalid-argument", "pair mobile asks the Orca desktop app to show the mobile pairing QR for a host \u2014 pass confirm:true to proceed");
      {
        const targetHost = typedArg(args, "targetHost", "string", action);
        typedArg(args, "pairingCode", "string", action);
        typedArg(args, "environment", "string", action);
        return { ok: true, action, data: await deps.hub.pairMobile({ targetHost, ...remoteOf(args) }) };
      }
    case "pair-revoke":
      if (args.confirm !== true) return fail("invalid-argument", "pair revoke revokes access for a device or access link by ID (destructive: immediately disconnects it) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "pair-revoke is destructive: pass confirmDestructive:true as well (second confirmation)");
      {
        const id = requiredString(args, "id");
        typedArg(args, "pairingCode", "string", action);
        typedArg(args, "environment", "string", action);
        return { ok: true, action, data: await deps.hub.pairRevoke({ id, ...remoteOf(args) }) };
      }
    case "pair":
      if (args.confirm !== true) return fail("invalid-argument", "pair issues a pairing offer/link for this Orca host (may grant desktop control or rotate the offer) \u2014 pass confirm:true to proceed");
      {
        const mobile = typedArg(args, "mobile", "boolean", action);
        const relay = typedArg(args, "relay", "boolean", action);
        const address = typedArg(args, "address", "string", action);
        const grantDesktopControl = typedArg(args, "grantDesktopControl", "boolean", action);
        const rotate = typedArg(args, "rotate", "boolean", action);
        typedArg(args, "pairingCode", "string", action);
        typedArg(args, "environment", "string", action);
        if (relay === true && mobile !== true) return fail("invalid-argument", "--relay is part of --mobile");
        return { ok: true, action, data: await deps.hub.pair({ mobile, relay, address, grantDesktopControl, rotate, ...remoteOf(args) }) };
      }
    case "search":
      return { ok: true, action, data: await deps.hub.search({
        query: requiredString(args, "query"),
        scope: typeof args.scope === "string" ? args.scope : void 0,
        fresh: args.fresh === true,
        limit: typeof args.limit === "number" ? args.limit : void 0,
        cursor: typeof args.cursor === "string" ? args.cursor : void 0,
        agent: typeof args.agent === "string" ? args.agent : void 0,
        path: typeof args.path === "string" ? args.path : void 0,
        since: typeof args.since === "string" ? args.since : void 0,
        sort: typeof args.sort === "string" ? args.sort : void 0,
        debug: args.debug === true,
        ...remoteOf(args)
      }) };
    case "environment-status":
      return { ok: true, action, data: await deps.hub.environmentStatus({ environment: requiredString(args, "environment") }) };
    case "workspace-cleanup-preview":
      return { ok: true, action, data: await deps.hub.workspaceCleanupPreview(remoteOf(args)) };
    case "workspace-cleanup-report":
      return { ok: true, action, data: await deps.hub.workspaceCleanupReport(remoteOf(args)) };
    case "workspace-cleanup-run":
      if (args.confirm !== true) return fail("invalid-argument", "workspace cleanup run removes workspaces matched by the cleanup rules (destructive) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "workspace-cleanup-run is destructive: pass confirmDestructive:true as well (second confirmation)");
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.workspaceCleanupRun({ ...remoteOf(args) }) };
    case "reference-find":
      return { ok: true, action, data: await deps.hub.referenceFind({
        query: requiredString(args, "query"),
        worktree: typeof args.worktree === "string" ? args.worktree : void 0,
        repo: typeof args.repo === "string" ? args.repo : void 0,
        includeArchived: args.includeArchived === true,
        limit: typeof args.limit === "number" ? args.limit : void 0,
        ...remoteOf(args)
      }) };
    case "reference-list":
      return { ok: true, action, data: await deps.hub.referenceList({
        worktree: requiredString(args, "worktree"),
        ...remoteOf(args)
      }) };
    case "plugin-list":
      return { ok: true, action, data: await deps.hub.pluginList(remoteOf(args)) };
    case "plugin-logs":
      if (args.confirm !== true) return fail("invalid-argument", "plugin logs reads a plugin's recent log lines (sensitive read \u2014 may contain secrets) \u2014 pass confirm:true to proceed");
      {
        const plugin = requiredString(args, "plugin");
        typedArg(args, "pairingCode", "string", action);
        typedArg(args, "environment", "string", action);
        return { ok: true, action, data: await deps.hub.pluginLogs({ plugin, ...remoteOf(args) }) };
      }
    case "plugin-restart":
      if (args.confirm !== true) return fail("invalid-argument", "plugin restart restarts a plugin worker (runtime state change) \u2014 pass confirm:true to proceed");
      {
        const plugin = requiredString(args, "plugin");
        typedArg(args, "pairingCode", "string", action);
        typedArg(args, "environment", "string", action);
        return { ok: true, action, data: await deps.hub.pluginRestart({ plugin, ...remoteOf(args) }) };
      }
    case "plugin-inspect":
      return { ok: true, action, data: await deps.hub.pluginInspect({ path: requiredString(args, "path") }) };
    case "plugin-validate":
      return { ok: true, action, data: await deps.hub.pluginValidate({ path: requiredString(args, "path") }) };
    case "plugin-catalog-list":
      return { ok: true, action, data: await deps.hub.pluginCatalogList(remoteOf(args)) };
    case "plugin-release-entry":
      return { ok: true, action, data: await deps.hub.pluginReleaseEntry({ dir: requiredString(args, "dir") }) };
    case "speech-openai-key-status":
      return { ok: true, action, data: await deps.hub.speechOpenaiKeyStatus(remoteOf(args)) };
    case "speech-openai-key-set":
      if (args.confirm !== true) return fail("invalid-argument", "speech openai-key set stores the OpenAI key for cloud voice dictation (credential write, key via stdin) \u2014 pass confirm:true to proceed");
      {
        const key = requiredString(args, "key");
        typedArg(args, "pairingCode", "string", action);
        typedArg(args, "environment", "string", action);
        return { ok: true, action, data: await deps.hub.speechOpenaiKeySet({ key, ...remoteOf(args) }) };
      }
    case "speech-openai-key-clear":
      if (args.confirm !== true) return fail("invalid-argument", "speech openai-key clear removes the stored OpenAI dictation key (destructive credential write) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "speech-openai-key-clear is destructive: pass confirmDestructive:true as well (second confirmation)");
      return { ok: true, action, data: await deps.hub.speechOpenaiKeyClear({ ...remoteOf(args) }) };
    case "bot-import-sources":
      return { ok: true, action, data: await deps.hub.botImportSources(remoteOf(args)) };
    case "bot-import-read":
      return { ok: true, action, data: await deps.hub.botImportRead({
        path: requiredString(args, "path"),
        ...remoteOf(args)
      }) };
    case "bot-google-setup-show":
      return { ok: true, action, data: await deps.hub.botGoogleSetupShow(remoteOf(args)) };
    default:
      return void 0;
  }
}

// src/tools-browser.ts
function browserCtx(args) {
  return {
    worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0,
    pageId: typeof args.page === "string" ? args.page : void 0,
    expectUrl: typeof args.expectUrl === "string" ? args.expectUrl : void 0
  };
}
function browserElem(args) {
  return {
    element: typeof args.element === "string" ? args.element : void 0,
    selector: typeof args.selector === "string" ? args.selector : void 0
  };
}
async function browserSwitch(action, args, deps) {
  switch (action) {
    // ---- reads (11) ----
    case "browser-get":
      return { ok: true, action, data: await deps.hub.browserGet({ what: requiredString(args, "what"), ...browserElem(args), ...browserCtx(args) }) };
    case "browser-is":
      return { ok: true, action, data: await deps.hub.browserIs({ what: requiredString(args, "what"), ...browserElem(args), ...browserCtx(args) }) };
    case "browser-snapshot":
      return { ok: true, action, data: await deps.hub.browserSnapshot({
        interactive: args.interactive === true,
        compact: args.compact === true,
        depth: typeof args.depth === "number" ? args.depth : void 0,
        selector: typeof args.selector === "string" ? args.selector : void 0,
        urls: args.urls === true,
        delta: args.delta === true,
        full: args.full === true,
        ...browserCtx(args)
      }) };
    case "browser-screenshot":
      return { ok: true, action, data: await deps.hub.browserScreenshot({
        format: typeof args.format === "string" ? args.format : void 0,
        ifChanged: args.ifChanged === true,
        annotate: args.annotate === true,
        ...browserCtx(args)
      }) };
    case "browser-full-screenshot":
      return { ok: true, action, data: await deps.hub.browserFullScreenshot({ format: typeof args.format === "string" ? args.format : void 0, ...browserCtx(args) }) };
    case "browser-console":
      return { ok: true, action, data: await deps.hub.browserConsole({ limit: typeof args.limit === "number" ? args.limit : void 0, ...browserCtx(args) }) };
    case "browser-wait":
      return { ok: true, action, data: await deps.hub.browserWait({
        selector: typeof args.selector === "string" ? args.selector : void 0,
        timeoutMs: typeof args.timeoutMs === "number" ? args.timeoutMs : void 0,
        text: typeof args.text === "string" ? args.text : void 0,
        url: typeof args.url === "string" ? args.url : void 0,
        load: typeof args.load === "string" ? args.load : void 0,
        state: typeof args.state === "string" ? args.state : void 0,
        ...browserCtx(args)
      }) };
    case "browser-tab-list":
      return { ok: true, action, data: await deps.hub.browserTabList({ showProfile: args.showProfile === true, worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0 }) };
    case "browser-tab-current":
      return { ok: true, action, data: await deps.hub.browserTabCurrent({ worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0 }) };
    case "browser-tab-show":
      return { ok: true, action, data: await deps.hub.browserTabShow({ pageId: typeof args.page === "string" ? args.page : "", worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0 }) };
    case "browser-tab-annotations":
      return { ok: true, action, data: await deps.hub.browserTabAnnotations({ pageId: typeof args.page === "string" ? args.page : void 0, worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0 }) };
    // ---- writes (32): confirm strict gate, then the hub mutating path ----
    case "browser-click": {
      if (args.confirm !== true) return fail("invalid-argument", "browser click acts on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserClick({ ...browserElem(args), ...browserCtx(args) }) };
    }
    case "browser-dblclick": {
      if (args.confirm !== true) return fail("invalid-argument", "browser dblclick acts on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserDblclick({ ...browserElem(args), ...browserCtx(args) }) };
    }
    case "browser-check": {
      if (args.confirm !== true) return fail("invalid-argument", "browser check acts on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserCheck({ ...browserElem(args), ...browserCtx(args) }) };
    }
    case "browser-uncheck": {
      if (args.confirm !== true) return fail("invalid-argument", "browser uncheck acts on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserUncheck({ ...browserElem(args), ...browserCtx(args) }) };
    }
    case "browser-clear": {
      if (args.confirm !== true) return fail("invalid-argument", "browser clear acts on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserClear({ ...browserElem(args), ...browserCtx(args) }) };
    }
    case "browser-hover": {
      if (args.confirm !== true) return fail("invalid-argument", "browser hover acts on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserHover({ ...browserElem(args), ...browserCtx(args) }) };
    }
    case "browser-focus": {
      if (args.confirm !== true) return fail("invalid-argument", "browser focus acts on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserFocus({ ...browserElem(args), ...browserCtx(args) }) };
    }
    case "browser-select-all": {
      if (args.confirm !== true) return fail("invalid-argument", "browser select-all acts on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserSelectAll({ ...browserElem(args), ...browserCtx(args) }) };
    }
    case "browser-scrollintoview": {
      if (args.confirm !== true) return fail("invalid-argument", "browser scrollintoview acts on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserScrollIntoView({ ...browserElem(args), ...browserCtx(args) }) };
    }
    case "browser-fill": {
      if (args.confirm !== true) return fail("invalid-argument", "browser fill types into the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserFill({ ...browserElem(args), value: requiredString(args, "value"), ...browserCtx(args) }) };
    }
    case "browser-select": {
      if (args.confirm !== true) return fail("invalid-argument", "browser select acts on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserSelect({ ...browserElem(args), value: requiredString(args, "value"), ...browserCtx(args) }) };
    }
    case "browser-type": {
      if (args.confirm !== true) return fail("invalid-argument", "browser type types into the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserType({ input: requiredString(args, "input"), ...browserCtx(args) }) };
    }
    case "browser-inserttext": {
      if (args.confirm !== true) return fail("invalid-argument", "browser inserttext types into the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserInsertText({ text: requiredString(args, "text"), ...browserCtx(args) }) };
    }
    case "browser-keypress": {
      if (args.confirm !== true) return fail("invalid-argument", "browser keypress presses a key in the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserKeypress({ key: requiredString(args, "key"), ...browserCtx(args) }) };
    }
    case "browser-highlight": {
      if (args.confirm !== true) return fail("invalid-argument", "browser highlight overlays the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserHighlight({ selector: requiredString(args, "selector"), ...browserCtx(args) }) };
    }
    case "browser-drag": {
      if (args.confirm !== true) return fail("invalid-argument", "browser drag acts on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserDrag({ from: requiredString(args, "from"), to: requiredString(args, "to"), ...browserCtx(args) }) };
    }
    case "browser-scroll": {
      if (args.confirm !== true) return fail("invalid-argument", "browser scroll moves the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserScroll({ direction: requiredString(args, "direction"), amount: typeof args.amount === "number" ? args.amount : void 0, ...browserCtx(args) }) };
    }
    case "browser-back": {
      if (args.confirm !== true) return fail("invalid-argument", "browser back navigates the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserBack({ ...browserCtx(args) }) };
    }
    case "browser-forward": {
      if (args.confirm !== true) return fail("invalid-argument", "browser forward navigates the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserForward({ ...browserCtx(args) }) };
    }
    case "browser-goto": {
      if (args.confirm !== true) return fail("invalid-argument", "browser goto navigates the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserGoto({ url: requiredString(args, "url"), ...browserCtx(args) }) };
    }
    case "browser-download": {
      if (args.confirm !== true) return fail("invalid-argument", "browser download clicks and saves a file (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserDownload({ selector: requiredString(args, "selector"), path: requiredString(args, "path"), ...browserCtx(args) }) };
    }
    case "browser-upload": {
      if (args.confirm !== true) return fail("invalid-argument", "browser upload feeds files into the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserUpload({ ...browserElem(args), files: requiredString(args, "files"), ...browserCtx(args) }) };
    }
    case "browser-viewport": {
      if (args.confirm !== true) return fail("invalid-argument", "browser viewport changes the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserViewport({
        width: typeof args.width === "number" ? args.width : void 0,
        height: typeof args.height === "number" ? args.height : void 0,
        scale: typeof args.scale === "number" ? args.scale : void 0,
        mobile: args.mobile === true,
        reset: args.reset === true,
        ...browserCtx(args)
      }) };
    }
    case "browser-set-device": {
      if (args.confirm !== true) return fail("invalid-argument", "browser set device changes the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserSetDevice({ name: requiredString(args, "name"), ...browserCtx(args) }) };
    }
    case "browser-set-media": {
      if (args.confirm !== true) return fail("invalid-argument", "browser set media changes the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserSetMedia({
        colorScheme: typeof args.colorScheme === "string" ? args.colorScheme : void 0,
        reducedMotion: typeof args.reducedMotion === "string" ? args.reducedMotion : void 0,
        ...browserCtx(args)
      }) };
    }
    case "browser-set-offline": {
      if (args.confirm !== true) return fail("invalid-argument", "browser set offline changes the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserSetOffline({ state: typeof args.state === "string" ? args.state : void 0, ...browserCtx(args) }) };
    }
    case "browser-capture-start": {
      if (args.confirm !== true) return fail("invalid-argument", "browser capture start toggles event recording (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserCaptureStart({ worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0 }) };
    }
    case "browser-capture-stop": {
      if (args.confirm !== true) return fail("invalid-argument", "browser capture stop toggles event recording (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserCaptureStop({ worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0 }) };
    }
    case "browser-tab-create": {
      if (args.confirm !== true) return fail("invalid-argument", "browser tab create opens a page in the live Orca browser (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserTabCreate({
        url: typeof args.url === "string" ? args.url : void 0,
        browserProfile: typeof args.browserProfile === "string" ? args.browserProfile : void 0,
        split: typeof args.split === "string" ? args.split : void 0,
        headless: args.headless === true,
        focus: args.focus === true,
        worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0
      }) };
    }
    case "browser-tab-close": {
      if (args.confirm !== true) return fail("invalid-argument", "browser tab close closes a live browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserTabClose({ index: typeof args.index === "number" ? args.index : void 0, worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0 }) };
    }
    case "browser-tab-switch": {
      if (args.confirm !== true) return fail("invalid-argument", "browser tab switch changes the active live browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserTabSwitch({
        index: typeof args.index === "number" ? args.index : void 0,
        pageId: typeof args.page === "string" ? args.page : void 0,
        focus: args.focus === true,
        worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0
      }) };
    }
    case "browser-tab-move": {
      if (args.confirm !== true) return fail("invalid-argument", "browser tab move rearranges workspace tabs (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserTabMove({
        tabId: typeof args.tabId === "string" ? args.tabId : "",
        newWindow: args.newWindow === true,
        window: typeof args.window === "string" ? args.window : void 0,
        back: args.back === true,
        focus: args.focus === true
      }) };
    }
    // ---- W2152 B4-2: second batch (4 reads plain + 16 writes confirm-gated) ----
    case "browser-tab-profile-list":
      return { ok: true, action, data: await deps.hub.tabProfileList({}) };
    case "browser-tab-profile-show":
      return { ok: true, action, data: await deps.hub.tabProfileShow({ page: typeof args.page === "string" ? args.page : "", worktree: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0 }) };
    case "browser-tab-profile-create": {
      if (args.confirm !== true) return fail("invalid-argument", "browser tab profile create changes browser session profiles (write) \u2014 pass confirm:true to proceed");
      if (args.profileScope !== void 0 && args.profileScope !== "isolated" && args.profileScope !== "imported") return fail("invalid-argument", "browser-tab-profile-create --scope must be one of isolated|imported");
      return { ok: true, action, data: await deps.hub.tabProfileCreate({ label: requiredString(args, "profileLabel"), scope: args.profileScope }) };
    }
    case "browser-tab-profile-clone": {
      if (args.confirm !== true) return fail("invalid-argument", "browser tab profile clone changes browser session profiles (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserTabProfileClone({ browserProfile: requiredString(args, "browserProfile"), pageId: typeof args.page === "string" ? args.page : void 0, worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0 }) };
    }
    case "browser-tab-profile-set": {
      if (args.confirm !== true) return fail("invalid-argument", "browser tab profile set switches the live browser session profile (write) \u2014 pass confirm:true to proceed");
      const page = typeof args.page === "string" && args.page !== "" ? args.page : void 0;
      const worktree = typeof args.worktreeSel === "string" && args.worktreeSel !== "" ? args.worktreeSel : void 0;
      if (page === void 0 === (worktree === void 0)) return fail("invalid-argument", "browser-tab-profile-set requires exactly one of --page <id> or --worktree <selector>");
      return { ok: true, action, data: await deps.hub.tabProfileSet({ page, worktree, profile: requiredString(args, "browserProfile") }) };
    }
    case "browser-tab-profile-use-default": {
      if (args.confirm !== true) return fail("invalid-argument", "browser tab profile use-default switches the live browser session profile (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.tabProfileUseDefault({ page: typeof args.page === "string" ? args.page : "", worktree: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0 }) };
    }
    case "browser-tab-profile-delete": {
      if (args.confirm !== true) return fail("invalid-argument", "browser tab profile delete destroys a browser session profile (DESTRUCTIVE write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserTabProfileDelete({ browserProfile: requiredString(args, "browserProfile") }) };
    }
    case "browser-mouse-click": {
      if (args.confirm !== true) return fail("invalid-argument", "browser mouse click acts on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserMouseClick({
        x: typeof args.x === "number" ? args.x : void 0,
        y: typeof args.y === "number" ? args.y : void 0,
        button: typeof args.button === "string" ? args.button : void 0,
        ...browserCtx(args)
      }) };
    }
    case "browser-mouse-down": {
      if (args.confirm !== true) return fail("invalid-argument", "browser mouse down acts on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserMouseDown({
        x: typeof args.x === "number" ? args.x : void 0,
        y: typeof args.y === "number" ? args.y : void 0,
        button: typeof args.button === "string" ? args.button : void 0,
        ...browserCtx(args)
      }) };
    }
    case "browser-mouse-move": {
      if (args.confirm !== true) return fail("invalid-argument", "browser mouse move acts on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserMouseMove({
        x: typeof args.x === "number" ? args.x : void 0,
        y: typeof args.y === "number" ? args.y : void 0,
        ...browserCtx(args)
      }) };
    }
    case "browser-mouse-up": {
      if (args.confirm !== true) return fail("invalid-argument", "browser mouse up acts on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserMouseUp({
        x: typeof args.x === "number" ? args.x : void 0,
        y: typeof args.y === "number" ? args.y : void 0,
        button: typeof args.button === "string" ? args.button : void 0,
        ...browserCtx(args)
      }) };
    }
    case "browser-mouse-wheel": {
      if (args.confirm !== true) return fail("invalid-argument", "browser mouse wheel acts on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserMouseWheel({
        dy: typeof args.dy === "number" ? args.dy : void 0,
        dx: typeof args.dx === "number" ? args.dx : void 0,
        ...browserCtx(args)
      }) };
    }
    case "browser-find": {
      if (args.confirm !== true) return fail("invalid-argument", "browser find performs an action on the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserFind({
        locator: requiredString(args, "locator"),
        value: requiredString(args, "value"),
        findAction: requiredString(args, "findAction"),
        text: typeof args.text === "string" ? args.text : void 0,
        ...browserCtx(args)
      }) };
    }
    case "browser-dialog-accept": {
      if (args.confirm !== true) return fail("invalid-argument", "browser dialog accept answers a live browser dialog (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserDialogAccept({ text: typeof args.text === "string" ? args.text : void 0, ...browserCtx(args) }) };
    }
    case "browser-dialog-dismiss": {
      if (args.confirm !== true) return fail("invalid-argument", "browser dialog dismiss answers a live browser dialog (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserDialogDismiss({ ...browserCtx(args) }) };
    }
    case "browser-geolocation": {
      if (args.confirm !== true) return fail("invalid-argument", "browser geolocation overrides the live Orca browser page (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserGeolocation({
        latitude: typeof args.latitude === "number" ? args.latitude : void 0,
        longitude: typeof args.longitude === "number" ? args.longitude : void 0,
        accuracy: typeof args.accuracy === "number" ? args.accuracy : void 0,
        ...browserCtx(args)
      }) };
    }
    case "browser-extension-list":
      return { ok: true, action, data: await deps.hub.browserExtensionList({ browserProfile: typeof args.browserProfile === "string" ? args.browserProfile : void 0 }) };
    case "browser-extension-reload": {
      if (args.confirm !== true) return fail("invalid-argument", "browser extension reload restarts a live browser extension (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserExtensionReload({
        extensionId: typeof args.extensionId === "string" ? args.extensionId : void 0,
        path: typeof args.path === "string" ? args.path : void 0
      }) };
    }
    case "browser-identity-get":
      return { ok: true, action, data: await deps.hub.browserIdentityGet() };
    case "clipboard-read": {
      if (args.confirm !== true) return fail("invalid-argument", "clipboard read reads the local clipboard (sensitive read) \u2014 pass confirm:true to proceed");
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.clipboardRead({ worktree, ...remoteOf(args) }) };
    }
    case "storage-local-get": {
      if (args.confirm !== true) return fail("invalid-argument", "storage local get reads a localStorage value (sensitive credential read) \u2014 pass confirm:true to proceed");
      const key = requiredString(args, "key");
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.storageLocalGet({ key, worktree, ...remoteOf(args) }) };
    }
    case "storage-session-get": {
      if (args.confirm !== true) return fail("invalid-argument", "storage session get reads a sessionStorage value (sensitive credential read) \u2014 pass confirm:true to proceed");
      const key = requiredString(args, "key");
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.storageSessionGet({ key, worktree, ...remoteOf(args) }) };
    }
    case "storage-session-set": {
      if (args.confirm !== true) return fail("invalid-argument", "storage session set writes a sessionStorage value (credential write) \u2014 pass confirm:true to proceed");
      const key = requiredString(args, "key");
      const value = requiredString(args, "value");
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.storageSessionSet({ key, value, worktree, ...remoteOf(args) }) };
    }
    case "storage-local-set": {
      if (args.confirm !== true) return fail("invalid-argument", "storage local set writes a localStorage value (credential write) \u2014 pass confirm:true to proceed");
      const key = requiredString(args, "key");
      const value = requiredString(args, "value");
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.storageLocalSet({ key, value, worktree, ...remoteOf(args) }) };
    }
    case "storage-local-clear": {
      if (args.confirm !== true) return fail("invalid-argument", "storage local clear wipes all localStorage for the page (destructive credential write) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "storage-local-clear is destructive: pass confirmDestructive:true as well (second confirmation)");
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.storageLocalClear({ worktree, ...remoteOf(args) }) };
    }
    case "storage-session-clear": {
      if (args.confirm !== true) return fail("invalid-argument", "storage session clear wipes all sessionStorage for the page (destructive credential write) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "storage-session-clear is destructive: pass confirmDestructive:true as well (second confirmation)");
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.storageSessionClear({ worktree, ...remoteOf(args) }) };
    }
    case "cookie-get": {
      if (args.confirm !== true) return fail("invalid-argument", "cookie get reads browser cookies (sensitive credential read) \u2014 pass confirm:true to proceed");
      const url = typedArg(args, "url", "string", action);
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.cookieGet({ url, worktree, ...remoteOf(args) }) };
    }
    case "cookie-set": {
      if (args.confirm !== true) return fail("invalid-argument", "cookie set writes a browser cookie (credential write) \u2014 pass confirm:true to proceed");
      const name2 = requiredString(args, "name");
      const value = requiredString(args, "value");
      const domain = typedArg(args, "domain", "string", action);
      const path3 = typedArg(args, "path", "string", action);
      const secure = typedArg(args, "secure", "boolean", action);
      const httpOnly = typedArg(args, "httpOnly", "boolean", action);
      const sameSite = typedArg(args, "sameSite", "string", action);
      if (args.expires !== void 0 && typeof args.expires !== "number") return fail("invalid-argument", "cookie-set expires must be a number");
      const expires = typeof args.expires === "number" ? args.expires : void 0;
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.cookieSet({ name: name2, value, domain, path: path3, secure, httpOnly, sameSite, expires, worktree, ...remoteOf(args) }) };
    }
    case "cookie-delete": {
      if (args.confirm !== true) return fail("invalid-argument", "cookie delete removes a browser cookie (destructive credential write) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "cookie-delete is destructive: pass confirmDestructive:true as well (second confirmation)");
      const name2 = requiredString(args, "name");
      const domain = typedArg(args, "domain", "string", action);
      const url = typedArg(args, "url", "string", action);
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.cookieDelete({ name: name2, domain, url, worktree, ...remoteOf(args) }) };
    }
    case "cookie-import": {
      if (args.confirm !== true) return fail("invalid-argument", "cookie import imports site cookies from another browser into an Orca profile (credential write; the owner approves on the browser page) \u2014 pass confirm:true to proceed");
      const from = requiredString(args, "from");
      const domainValue = args.domain;
      if (domainValue === void 0) return fail("invalid-argument", "cookie-import requires at least one --domain");
      if (typeof domainValue !== "string" && !Array.isArray(domainValue)) return fail("invalid-argument", "cookie-import domain must be a string or an array of strings");
      const browserProfile = typedArg(args, "browserProfile", "string", action);
      const page = typedArg(args, "page", "string", action);
      const profile = typedArg(args, "profile", "string", action);
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.cookieImport({ from, domain: domainValue, browserProfile, page, profile, worktree, ...remoteOf(args) }) };
    }
    case "cookie-refresh": {
      if (args.confirm !== true) return fail("invalid-argument", "cookie refresh refreshes imported login cookies (credential write) \u2014 pass confirm:true to proceed");
      const page = typedArg(args, "page", "string", action);
      const profile = typedArg(args, "profile", "string", action);
      const includeChanged = typedArg(args, "includeChanged", "boolean", action);
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.cookieRefresh({ page, profile, includeChanged, worktree, ...remoteOf(args) }) };
    }
    case "browser-identity-set": {
      if (args.confirm !== true) return fail("invalid-argument", "browser identity set changes which browser the Orca host renders pages with (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.browserIdentitySet({ mode: requiredString(args, "mode"), reset: args.reset === true }) };
    }
    case "intercept-enable": {
      if (args.confirm !== true) return fail("invalid-argument", "intercept enable pauses matching browser requests (network interception write) \u2014 pass confirm:true to proceed");
      const patterns = typedArg(args, "patterns", "string", action);
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.interceptEnable({ patterns, worktree, ...remoteOf(args) }) };
    }
    case "intercept-disable": {
      if (args.confirm !== true) return fail("invalid-argument", "intercept disable releases paused browser requests (may trigger held side effects) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "intercept-disable is destructive: pass confirmDestructive:true as well (second confirmation)");
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.interceptDisable({ worktree, ...remoteOf(args) }) };
    }
    case "intercept-list": {
      if (args.confirm !== true) return fail("invalid-argument", "intercept list lists held browser requests (sensitive read \u2014 may contain auth headers) \u2014 pass confirm:true to proceed");
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.interceptList({ worktree, ...remoteOf(args) }) };
    }
    case "network": {
      if (args.confirm !== true) return fail("invalid-argument", "network reads captured browser network requests (sensitive read \u2014 may contain auth headers) \u2014 pass confirm:true to proceed");
      const limit = args.limit;
      if (limit !== void 0 && (typeof limit !== "number" || !Number.isInteger(limit) || limit <= 0)) return fail("invalid-argument", "network limit must be a positive integer");
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.network({ limit, worktree, ...remoteOf(args) }) };
    }
    case "set-headers": {
      if (args.confirm !== true) return fail("invalid-argument", "set headers sets extra HTTP headers for the browser (credential-adjacent write) \u2014 pass confirm:true to proceed");
      const headers = requiredString(args, "headers");
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.setHeaders({ headers, worktree, ...remoteOf(args) }) };
    }
    case "set-credentials": {
      if (args.confirm !== true) return fail("invalid-argument", "set credentials affects browser page login (credential write) - pass confirm:true to proceed");
      const user = requiredString(args, "user");
      const pass = requiredString(args, "pass");
      const worktree = typedArg(args, "worktree", "string", action);
      typedArg(args, "pairingCode", "string", action);
      typedArg(args, "environment", "string", action);
      return { ok: true, action, data: await deps.hub.setCredentials({ user, pass, worktree, ...remoteOf(args) }) };
    }
    default:
      return void 0;
  }
}

// src/tools-computer.ts
function computerCtx(args) {
  return {
    windowId: typeof args.windowId === "string" ? args.windowId : void 0,
    windowIndex: typeof args.windowIndex === "number" ? args.windowIndex : void 0,
    session: typeof args.sessionId === "string" ? args.sessionId : void 0,
    worktreeSel: typeof args.worktreeSel === "string" ? args.worktreeSel : void 0
  };
}
function computerShot(args) {
  return {
    restoreWindow: args.restoreWindow === true,
    noScreenshot: args.noScreenshot === true,
    screenshotFormat: typeof args.screenshotFormat === "string" ? args.screenshotFormat : void 0,
    screenshotScale: typeof args.screenshotScale === "number" ? args.screenshotScale : void 0,
    screenshotMaxEdge: typeof args.screenshotMaxEdge === "number" ? args.screenshotMaxEdge : void 0
  };
}
async function computerSwitch(action, args, deps) {
  switch (action) {
    case "computer-capabilities":
      return { ok: true, action, data: await deps.hub.computerCapabilities() };
    case "computer-list-apps":
      return { ok: true, action, data: await deps.hub.computerListApps() };
    case "computer-list-windows":
      return { ok: true, action, data: await deps.hub.computerListWindows({ app: requiredString(args, "app") }) };
    case "computer-get-app-state":
      if (args.restoreWindow === true && args.confirm !== true) {
        return fail("invalid-argument", `computer get-app-state --restore-window takes over the user's screen (help: "ask the user first") \u2014 pass confirm:true to proceed, or drop restoreWindow for a background read`);
      }
      return { ok: true, action, data: await deps.hub.computerGetAppState({
        app: requiredString(args, "app"),
        elementIndex: typeof args.elementIndex === "number" ? args.elementIndex : void 0,
        query: typeof args.query === "string" ? args.query : void 0,
        maxElements: typeof args.maxElements === "number" ? args.maxElements : void 0,
        ...computerCtx(args),
        ...computerShot(args)
      }) };
    case "computer-wait":
      return { ok: true, action, data: await deps.hub.computerWait({
        app: requiredString(args, "app"),
        text: typeof args.text === "string" ? args.text : void 0,
        enabled: typeof args.enabled === "string" ? args.enabled : void 0,
        windowTitle: typeof args.windowTitle === "string" ? args.windowTitle : void 0,
        timeoutMs: typeof args.timeoutMs === "number" ? args.timeoutMs : void 0,
        ...computerCtx(args)
      }) };
    case "computer-launch-app": {
      if (args.confirm !== true) return fail("invalid-argument", "computer launch-app starts a real application (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.computerLaunchApp({ app: requiredString(args, "app"), activate: args.activate === true }) };
    }
    case "computer-click": {
      if (args.confirm !== true) return fail("invalid-argument", "computer click acts on a real application window (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.computerClick({
        app: requiredString(args, "app"),
        elementIndex: typeof args.elementIndex === "number" ? args.elementIndex : void 0,
        x: typeof args.x === "number" ? args.x : void 0,
        y: typeof args.y === "number" ? args.y : void 0,
        clickCount: typeof args.clickCount === "number" ? args.clickCount : void 0,
        button: typeof args.button === "string" ? args.button : void 0,
        modifiers: typeof args.modifiers === "string" ? args.modifiers : void 0,
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args)
      }) };
    }
    case "computer-type-text": {
      if (args.confirm !== true) return fail("invalid-argument", "computer type-text types into a real application (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.computerTypeText({
        app: requiredString(args, "app"),
        text: requiredString(args, "text"),
        elementIndex: typeof args.elementIndex === "number" ? args.elementIndex : void 0,
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args)
      }) };
    }
    case "computer-paste-text": {
      if (args.confirm !== true) return fail("invalid-argument", "computer paste-text pastes into a real application (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.computerPasteText({
        app: requiredString(args, "app"),
        text: requiredString(args, "text"),
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args)
      }) };
    }
    case "computer-hotkey": {
      if (args.confirm !== true) return fail("invalid-argument", "computer hotkey sends keys to a real application (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.computerHotkey({
        app: requiredString(args, "app"),
        key: requiredString(args, "key"),
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args)
      }) };
    }
    case "computer-press-key": {
      if (args.confirm !== true) return fail("invalid-argument", "computer press-key sends a key to a real application (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.computerPressKey({
        app: requiredString(args, "app"),
        key: requiredString(args, "key"),
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args)
      }) };
    }
    case "computer-set-value": {
      if (args.confirm !== true) return fail("invalid-argument", "computer set-value writes into a real application element (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.computerSetValue({
        app: requiredString(args, "app"),
        elementIndex: typeof args.elementIndex === "number" ? args.elementIndex : void 0,
        value: requiredString(args, "value"),
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args)
      }) };
    }
    case "computer-perform-secondary-action": {
      if (args.confirm !== true) return fail("invalid-argument", "computer perform-secondary-action acts on a real application element (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.computerPerformSecondaryAction({
        app: requiredString(args, "app"),
        elementIndex: typeof args.elementIndex === "number" ? args.elementIndex : void 0,
        action: requiredString(args, "findAction"),
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args)
      }) };
    }
    case "computer-drag": {
      if (args.confirm !== true) return fail("invalid-argument", "computer drag acts on a real application window (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.computerDrag({
        app: requiredString(args, "app"),
        fromElementIndex: typeof args.fromElementIndex === "number" ? args.fromElementIndex : void 0,
        toElementIndex: typeof args.toElementIndex === "number" ? args.toElementIndex : void 0,
        fromX: typeof args.fromX === "number" ? args.fromX : void 0,
        fromY: typeof args.fromY === "number" ? args.fromY : void 0,
        toX: typeof args.toX === "number" ? args.toX : void 0,
        toY: typeof args.toY === "number" ? args.toY : void 0,
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args)
      }) };
    }
    case "computer-scroll": {
      if (args.confirm !== true) return fail("invalid-argument", "computer scroll acts on a real application window (write) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.computerScroll({
        app: requiredString(args, "app"),
        elementIndex: typeof args.elementIndex === "number" ? args.elementIndex : void 0,
        x: typeof args.x === "number" ? args.x : void 0,
        y: typeof args.y === "number" ? args.y : void 0,
        direction: requiredString(args, "direction"),
        pages: typeof args.pages === "number" ? args.pages : void 0,
        fullTree: args.fullTree === true,
        ...computerCtx(args),
        ...computerShot(args)
      }) };
    }
    case "computer-permissions": {
      if (args.confirm !== true) return fail("invalid-argument", "computer permissions opens computer-use permission setup (system permission state change) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.computerPermissions({
        id: typedArg(args, "id", "string", action),
        ...remoteOf(args)
      }) };
    }
    default:
      return void 0;
  }
}

// src/tools-t3d-input.ts
function automationsCreateInput(args, action) {
  const day = args.day;
  const item = args.item;
  const precheckTimeout = args.precheckTimeout;
  const missedRunGraceMinutes = args.missedRunGraceMinutes;
  const events = args.events;
  const extraAgentArgs = args.extraAgentArgs;
  for (const [key, value] of Object.entries({ day, item, precheckTimeout, missedRunGraceMinutes })) {
    if (value !== void 0 && typeof value !== "number") {
      throw new OrcaHubError("invalid-argument", `${action} ${key} must be a number (got ${typeof value})`);
    }
  }
  if (extraAgentArgs !== void 0 && typeof extraAgentArgs !== "string") {
    throw new OrcaHubError("invalid-argument", `${action} extraAgentArgs must be a string (got ${typeof extraAgentArgs})`);
  }
  let normalizedEvents;
  if (events !== void 0) {
    if (typeof events === "string") {
      normalizedEvents = events;
    } else if (Array.isArray(events)) {
      if (!events.every((event) => typeof event === "string" && event.trim() !== "")) {
        throw new OrcaHubError("invalid-argument", `${action} events must be a string or an array of non-empty strings`);
      }
      normalizedEvents = events;
    } else {
      throw new OrcaHubError("invalid-argument", `${action} events must be a string or an array of non-empty strings`);
    }
  }
  return {
    name: requiredString(args, "name"),
    prompt: requiredString(args, "prompt"),
    trigger: typedArg(args, "trigger", "string", action),
    schedule: typedArg(args, "schedule", "string", action),
    time: typedArg(args, "time", "string", action),
    day,
    timezone: typedArg(args, "timezone", "string", action),
    events: normalizedEvents,
    once: typedArg(args, "once", "boolean", action),
    by: typedArg(args, "by", "string", action),
    provider: typedArg(args, "provider", "string", action),
    extraAgentArgs,
    bot: typedArg(args, "bot", "string", action),
    agent: typedArg(args, "agent", "string", action),
    model: typedArg(args, "model", "string", action),
    effort: typedArg(args, "effort", "string", action),
    runsIn: typedArg(args, "runsIn", "string", action),
    resultsTo: typedArg(args, "resultsTo", "string", action),
    item,
    precheck: typedArg(args, "precheck", "string", action),
    precheckTimeout,
    repo: typedArg(args, "repo", "string", action),
    workspace: typedArg(args, "workspace", "string", action),
    project: typedArg(args, "project", "string", action),
    host: typedArg(args, "host", "string", action),
    projectHostSetup: typedArg(args, "projectHostSetup", "string", action),
    sourceContext: typedArg(args, "sourceContext", "string", action),
    workspaceMode: typedArg(args, "workspaceMode", "string", action),
    baseBranch: typedArg(args, "baseBranch", "string", action),
    setup: typedArg(args, "setup", "string", action),
    enable: typedArg(args, "enable", "boolean", action),
    disable: typedArg(args, "disable", "boolean", action),
    reuseSession: typedArg(args, "reuseSession", "boolean", action),
    freshSession: typedArg(args, "freshSession", "boolean", action),
    missedRunGraceMinutes,
    pairingCode: typedArg(args, "pairingCode", "string", action),
    environment: typedArg(args, "environment", "string", action)
  };
}
function automationsEditInput(args, action) {
  const day = args.day;
  const item = args.item;
  const precheckTimeout = args.precheckTimeout;
  const missedRunGraceMinutes = args.missedRunGraceMinutes;
  const events = args.events;
  const extraAgentArgs = args.extraAgentArgs;
  for (const [key, value] of Object.entries({ day, item, precheckTimeout, missedRunGraceMinutes })) {
    if (value !== void 0 && typeof value !== "number") {
      throw new OrcaHubError("invalid-argument", `${action} ${key} must be a number (got ${typeof value})`);
    }
  }
  if (extraAgentArgs !== void 0 && typeof extraAgentArgs !== "string") {
    throw new OrcaHubError("invalid-argument", `${action} extraAgentArgs must be a string (got ${typeof extraAgentArgs})`);
  }
  let normalizedEvents;
  if (events !== void 0) {
    if (typeof events === "string") {
      normalizedEvents = events;
    } else if (Array.isArray(events)) {
      if (!events.every((event) => typeof event === "string" && event.trim() !== "")) {
        throw new OrcaHubError("invalid-argument", `${action} events must be a string or an array of non-empty strings`);
      }
      normalizedEvents = events;
    } else {
      throw new OrcaHubError("invalid-argument", `${action} events must be a string or an array of non-empty strings`);
    }
  }
  return {
    automationId: requiredString(args, "automationId"),
    name: typedArg(args, "name", "string", action),
    prompt: typedArg(args, "prompt", "string", action),
    trigger: typedArg(args, "trigger", "string", action),
    schedule: typedArg(args, "schedule", "string", action),
    time: typedArg(args, "time", "string", action),
    day,
    timezone: typedArg(args, "timezone", "string", action),
    events: normalizedEvents,
    once: typedArg(args, "once", "boolean", action),
    by: typedArg(args, "by", "string", action),
    provider: typedArg(args, "provider", "string", action),
    extraAgentArgs,
    agent: typedArg(args, "agent", "string", action),
    model: typedArg(args, "model", "string", action),
    effort: typedArg(args, "effort", "string", action),
    runsIn: typedArg(args, "runsIn", "string", action),
    resultsTo: typedArg(args, "resultsTo", "string", action),
    item,
    precheck: typedArg(args, "precheck", "string", action),
    precheckTimeout,
    repo: typedArg(args, "repo", "string", action),
    workspace: typedArg(args, "workspace", "string", action),
    project: typedArg(args, "project", "string", action),
    host: typedArg(args, "host", "string", action),
    projectHostSetup: typedArg(args, "projectHostSetup", "string", action),
    sourceContext: typedArg(args, "sourceContext", "string", action),
    workspaceMode: typedArg(args, "workspaceMode", "string", action),
    baseBranch: typedArg(args, "baseBranch", "string", action),
    setup: typedArg(args, "setup", "string", action),
    enable: typedArg(args, "enable", "boolean", action),
    disable: typedArg(args, "disable", "boolean", action),
    reuseSession: typedArg(args, "reuseSession", "boolean", action),
    freshSession: typedArg(args, "freshSession", "boolean", action),
    missedRunGraceMinutes,
    pairingCode: typedArg(args, "pairingCode", "string", action),
    environment: typedArg(args, "environment", "string", action)
  };
}

// src/tools-t3d.ts
async function t3dSwitch(action, args, deps) {
  switch (action) {
    case "automations-create": {
      if (args.confirm !== true) return fail("invalid-argument", "automations create creates a scheduled Orca automation (persistent side effect) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.automationsCreate(automationsCreateInput(args, action)) };
    }
    case "automations-edit": {
      if (args.confirm !== true) return fail("invalid-argument", "automations edit changes an existing Orca automation (persistent behavior change) \u2014 pass confirm:true to proceed");
      return { ok: true, action, data: await deps.hub.automationsEdit(automationsEditInput(args, action)) };
    }
    case "automations-remove": {
      if (args.confirm !== true) return fail("invalid-argument", "automations remove deletes an Orca automation and its run history (destructive) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "automations-remove is destructive: pass confirmDestructive:true as well (second confirmation)");
      const input = {
        automationId: requiredString(args, "automationId"),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.automationsRemove(input) };
    }
    case "automations-run": {
      if (args.confirm !== true) return fail("invalid-argument", "automations run starts an Orca automation run immediately (may cause external side effects) \u2014 pass confirm:true to proceed");
      const input = {
        automationId: requiredString(args, "automationId"),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.automationsRun(input) };
    }
    case "automations-cancel-run": {
      if (args.confirm !== true) return fail("invalid-argument", "automations cancel-run marks a running automation run as failed (runtime state change) \u2014 pass confirm:true to proceed");
      const input = {
        automationId: requiredString(args, "automationId"),
        run: requiredString(args, "run"),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.automationsCancelRun(input) };
    }
    case "bot-set": {
      if (args.confirm !== true) return fail("invalid-argument", "bot set changes a bot's default agent/model/effort for future chats and automations (persistent config) \u2014 pass confirm:true to proceed");
      const input = {
        bot: requiredString(args, "bot"),
        agent: typedArg(args, "agent", "string", action),
        model: typedArg(args, "model", "string", action),
        effort: typedArg(args, "effort", "string", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.botSet(input) };
    }
    case "bot-tools-add": {
      if (args.confirm !== true) return fail("invalid-argument", "bot tools add adds a personal MCP tool (URL or command) to a bot (supply-chain + persistent entry) \u2014 pass confirm:true to proceed");
      const input = {
        source: requiredString(args, "source"),
        name: typedArg(args, "name", "string", action),
        bot: typedArg(args, "bot", "string", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.botToolsAdd(input) };
    }
    case "bot-tools-rm": {
      if (args.confirm !== true) return fail("invalid-argument", "bot tools rm removes one of a bot's own MCP tools (capability boundary change, destructive) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "bot-tools-rm is destructive: pass confirmDestructive:true as well (second confirmation)");
      const input = {
        name: requiredString(args, "name"),
        bot: typedArg(args, "bot", "string", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.botToolsRm(input) };
    }
    case "claude-teams": {
      if (args.confirm !== true) return fail("invalid-argument", "claude-teams starts Claude Code Agent Teams in the current Orca terminal (spawns agents and native splits) \u2014 pass confirm:true to proceed");
      const claudeArgs = args.claudeArgs;
      if (claudeArgs !== void 0 && typeof claudeArgs !== "string" && !Array.isArray(claudeArgs)) {
        return fail("invalid-argument", "claude-teams claudeArgs must be a string or an array of non-empty strings");
      }
      if (typeof claudeArgs === "string" && claudeArgs.trim() === "" || Array.isArray(claudeArgs) && ![...claudeArgs].every((value) => typeof value === "string" && value.trim() !== "")) {
        return fail("invalid-argument", "claude-teams claudeArgs must be a non-empty string or an array of non-empty strings");
      }
      return { ok: true, action, data: await deps.hub.claudeTeams({ claudeArgs }) };
    }
    case "eval": {
      if (args.confirm !== true) return fail("invalid-argument", "eval evaluates arbitrary JavaScript in the browser page context (security-sensitive) \u2014 pass confirm:true to proceed");
      const input = {
        expression: requiredString(args, "expression"),
        worktree: typedArg(args, "worktree", "string", action),
        expectUrl: typedArg(args, "expectUrl", "string", action),
        page: typedArg(args, "page", "string", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pageEval(input) };
    }
    case "exec": {
      if (args.confirm !== true) return fail("invalid-argument", "exec runs an arbitrary agent-browser command against the active browser tab (bypasses the action whitelist) \u2014 pass confirm:true to proceed");
      const input = {
        command: requiredString(args, "command"),
        worktree: typedArg(args, "worktree", "string", action),
        page: typedArg(args, "page", "string", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pageExec(input) };
    }
    case "plugin-catalog-add": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin catalog add adds a plugin catalog source (supply-chain source change; needs --approve fingerprint) \u2014 pass confirm:true to proceed");
      const input = {
        source: requiredString(args, "source"),
        ref: typedArg(args, "ref", "string", action),
        approve: typedArg(args, "approve", "string", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginCatalogAdd(input) };
    }
    case "plugin-catalog-rm": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin catalog rm removes a plugin catalog source (destructive supply-chain change) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "plugin-catalog-rm is destructive: pass confirmDestructive:true as well (second confirmation)");
      const input = {
        catalog: requiredString(args, "catalog"),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginCatalogRm(input) };
    }
    case "plugin-check": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin check renders plugin panels on this machine unsandboxed (runs plugin code with full user access) \u2014 pass confirm:true to proceed");
      const input = {
        dir: typedArg(args, "dir", "string", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginCheck(input) };
    }
    case "plugin-test": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin test runs a plugin's own tests on this machine unsandboxed (executes plugin code with full user access) \u2014 pass confirm:true to proceed");
      const input = {
        dir: typedArg(args, "dir", "string", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginTest(input) };
    }
    case "plugin-dev-emit": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin dev emit fires a test event at a development plugin worker and open panels (runs plugin code) \u2014 pass confirm:true to proceed");
      const input = {
        target: requiredString(args, "target"),
        event: requiredString(args, "event"),
        data: typedArg(args, "data", "string", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginDevEmit(input) };
    }
    case "plugin-dev-hook": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin dev hook runs a hook through a development plugin worker (runs plugin code) \u2014 pass confirm:true to proceed");
      const input = {
        target: requiredString(args, "target"),
        hook: requiredString(args, "hook"),
        data: requiredString(args, "data"),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginDevHook(input) };
    }
    case "plugin-dev-load": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin dev load loads a plugin folder into Orca as a development plugin (runs arbitrary code) \u2014 pass confirm:true to proceed");
      const input = {
        dir: requiredString(args, "dir"),
        approve: typedArg(args, "approve", "string", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginDevLoad(input) };
    }
    case "plugin-dev-reload": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin dev reload reloads development plugins (runs plugin code) \u2014 pass confirm:true to proceed");
      const input = {
        dir: typedArg(args, "dir", "string", action),
        approve: typedArg(args, "approve", "string", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginDevReload(input) };
    }
    case "plugin-dev-request": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin dev request calls a development plugin worker handler (runs plugin code) \u2014 pass confirm:true to proceed");
      if (args.timeoutMs !== void 0 && typeof args.timeoutMs !== "number") {
        return fail("invalid-argument", "plugin-dev-request timeoutMs must be a number");
      }
      const input = {
        target: requiredString(args, "target"),
        name: requiredString(args, "name"),
        data: typedArg(args, "data", "string", action),
        panel: typedArg(args, "panel", "string", action),
        timeoutMs: args.timeoutMs,
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginDevRequest(input) };
    }
    case "plugin-dev-unload": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin dev unload removes a development folder from Orca (runtime state change) \u2014 pass confirm:true to proceed");
      const input = {
        target: requiredString(args, "target"),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginDevUnload(input) };
    }
    case "plugin-dev-watch": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin dev watch loads a plugin folder and streams logs/reloads until stopped (long-running execution) \u2014 pass confirm:true to proceed");
      if (args.check !== void 0 && typeof args.check !== "boolean") {
        return fail("invalid-argument", "plugin-dev-watch check must be a boolean");
      }
      const input = {
        dir: requiredString(args, "dir"),
        approve: typedArg(args, "approve", "string", action),
        check: args.check,
        shot: typedArg(args, "shot", "string", action),
        shotPanel: typedArg(args, "shotPanel", "string", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginDevWatch(input) };
    }
    case "plugin-disable": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin disable disables a plugin and pauses the automations it created (runtime state change) \u2014 pass confirm:true to proceed");
      const input = {
        plugin: requiredString(args, "plugin"),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginDisable(input) };
    }
    case "plugin-enable": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin enable enables a plugin (code needs --approve fingerprint; may start persistent workers) \u2014 pass confirm:true to proceed");
      const input = {
        plugin: requiredString(args, "plugin"),
        approve: typedArg(args, "approve", "string", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginEnable(input) };
    }
    case "plugin-install": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin install installs a plugin from a catalog, Git repo or folder (supply-chain code install) \u2014 pass confirm:true to proceed");
      const input = {
        source: requiredString(args, "source"),
        ref: typedArg(args, "ref", "string", action),
        catalog: typedArg(args, "catalog", "string", action),
        approve: typedArg(args, "approve", "string", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginInstall(input) };
    }
    case "plugin-uninstall": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin uninstall removes an installed plugin (its files, approval and theme choices) (destructive) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "plugin-uninstall is destructive: pass confirmDestructive:true as well (second confirmation)");
      const input = {
        plugin: requiredString(args, "plugin"),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginUninstall(input) };
    }
    case "plugin-update": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin update updates an installed plugin or all plugins (new code/access, supply-chain risk) \u2014 pass confirm:true to proceed");
      const input = {
        plugin: typedArg(args, "plugin", "string", action),
        all: typedArg(args, "all", "boolean", action),
        approve: typedArg(args, "approve", "string", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginUpdate(input) };
    }
    case "plugin-system-on": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin system on turns plugins on for the Orca host (enables previously approved plugin workers) \u2014 pass confirm:true to proceed");
      const unexpectedKey = Object.keys(args).find((key) => !["action", "confirm", "pairingCode", "environment"].includes(key));
      if (unexpectedKey !== void 0) return fail("invalid-argument", `plugin-system-on does not accept ${unexpectedKey}`);
      const input = {
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginSystemOn(input) };
    }
    case "plugin-system-off": {
      if (args.confirm !== true) return fail("invalid-argument", "plugin system off stops every plugin on the Orca host and pauses plugin automations (destructive) \u2014 pass confirm:true to proceed");
      if (args.confirmDestructive !== true) return fail("invalid-argument", "plugin-system-off is destructive: pass confirmDestructive:true as well (second confirmation)");
      const unexpectedKey = Object.keys(args).find((key) => !["action", "confirm", "confirmDestructive", "pairingCode", "environment"].includes(key));
      if (unexpectedKey !== void 0) return fail("invalid-argument", "plugin-system-off does not accept " + unexpectedKey);
      const input = {
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.pluginSystemOff(input) };
    }
    case "skills-install": {
      if (args.confirm !== true) return fail("invalid-argument", "skills install writes bundled Orca skills into the shared skills folder and links them into agent folders (writes code/skills) \u2014 pass confirm:true to proceed");
      const skill = args.skill;
      if (skill !== void 0 && !(typeof skill === "string" && skill.trim() !== "" || Array.isArray(skill) && [...skill].every((value) => typeof value === "string" && value.trim() !== ""))) {
        return fail("invalid-argument", "skills-install skill must be a non-empty string or an array of non-empty strings");
      }
      const input = {
        skill,
        all: typedArg(args, "all", "boolean", action),
        agent: typedArg(args, "agent", "string", action),
        local: typedArg(args, "local", "boolean", action),
        force: typedArg(args, "force", "boolean", action),
        dryRun: typedArg(args, "dryRun", "boolean", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.skillsInstall(input) };
    }
    case "skills-update": {
      if (args.confirm !== true) return fail("invalid-argument", "skills update updates installed Orca skills to this Orca build's version (changes future model behavior/execution) \u2014 pass confirm:true to proceed");
      const skill = args.skill;
      if (skill !== void 0 && !(typeof skill === "string" && skill.trim() !== "" || Array.isArray(skill) && [...skill].every((value) => typeof value === "string" && value.trim() !== ""))) {
        return fail("invalid-argument", "skills-update skill must be a non-empty string or an array of non-empty strings");
      }
      const input = {
        skill,
        all: typedArg(args, "all", "boolean", action),
        agent: typedArg(args, "agent", "string", action),
        local: typedArg(args, "local", "boolean", action),
        force: typedArg(args, "force", "boolean", action),
        dryRun: typedArg(args, "dryRun", "boolean", action),
        pairingCode: typedArg(args, "pairingCode", "string", action),
        environment: typedArg(args, "environment", "string", action)
      };
      return { ok: true, action, data: await deps.hub.skillsUpdate(input) };
    }
    default:
      return void 0;
  }
}

// src/tools-action-keys.ts
var PER_ACTION_KEYS = {
  "status": ["environment", "pairingCode"],
  "open": ["bot", "confirm", "host", "newWindow", "project", "target", "worktree"],
  "open-url": ["confirm", "url", "worktree"],
  "pdf": ["confirm", "page", "worktree"],
  "reload": ["confirm", "expectUrl", "page", "worktree"],
  "run-create": ["environment", "objective", "pairingCode"],
  "run-show": ["environment", "pairingCode", "runId"],
  "run-list": ["environment", "pairingCode"],
  "run-use": ["environment", "pairingCode", "runId"],
  "task-create": ["deps", "displayName", "environment", "pairingCode", "parent", "runId", "spec", "title"],
  "task-list": ["brief", "environment", "pairingCode", "ready", "runId", "status"],
  "task-update": ["environment", "note", "pairingCode", "result", "runId", "status", "taskId"],
  "worker-start": ["agent", "baseBranch", "comment", "deps", "displayName", "effort", "environment", "for", "item", "keepOpen", "model", "name", "on", "pairingCode", "parent", "repo", "retryOf", "runId", "setup", "spec", "taskId", "timeoutMs", "title", "worktree"],
  "worker-show": ["dispatchId", "environment", "pairingCode"],
  "worker-read": ["cursor", "dispatchId", "environment", "limit", "pairingCode", "source"],
  "worker-stop": ["dispatchId", "environment", "pairingCode"],
  "worker-release": ["dispatchId", "environment", "pairingCode"],
  "worker-wait": ["dispatchId", "maxWaitMs", "pollMs", "timeoutMs"],
  "run-bindings": [],
  "ledger-list": ["kind", "limit"],
  "gate-create": ["environment", "options", "pairingCode", "question", "taskId"],
  "gate-resolve": ["environment", "gateId", "pairingCode", "resolution"],
  "gate-list": ["environment", "pairingCode", "runId"],
  "inbox": ["environment", "pairingCode", "runId"],
  "terminal-list": ["worktree"],
  "terminal-create": ["command", "keepOpen", "title", "worktree"],
  "run-current": ["environment", "full", "pairingCode"],
  "send": ["body", "chat", "dispatchId", "environment", "filesModified", "for", "item", "on", "onClient", "outcome", "pairingCode", "payload", "priority", "reportPath", "runId", "subject", "taskId", "threadId", "to", "type"],
  "check": ["ack", "all", "environment", "pairingCode", "peek", "retryRequest", "runId", "terminal", "timeoutMs", "types", "unread", "wait"],
  "ask": ["environment", "options", "pairingCode", "question", "resume", "runId", "timeoutMs", "to", "wait"],
  "reply": ["body", "environment", "messageId", "pairingCode", "runId"],
  "deny": ["approvalId", "dispatchId", "environment", "pairingCode", "reason"],
  "dispatch": ["dryRun", "environment", "inject", "pairingCode", "returnPreamble", "runId", "taskId", "to"],
  "dispatch-show": ["environment", "pairingCode", "preamble", "taskId"],
  "brief": ["dispatchId", "environment", "pairingCode"],
  "worker-list": ["cursor", "environment", "includeRemote", "limit", "pairingCode", "runId", "terminalState"],
  "worker-keep-open": ["dispatchId", "environment", "pairingCode"],
  "worker-abandon": ["dispatchId", "environment", "pairingCode"],
  "request-show": ["environment", "pairingCode", "requestId"],
  "reset": ["confirm", "environment", "pairingCode", "scope"],
  "worktree-list": ["limit", "repo"],
  "worktree-create": ["activate", "agent", "baseBranch", "effort", "model", "name", "noParent", "parentWorktree", "project", "prompt", "repo", "setup", "surface"],
  "worktree-show": ["worktree"],
  "worktree-rm": ["confirm", "deleteBranch", "force", "runHooks", "worktree"],
  "worktree-ps": ["agentWait", "limit", "since"],
  "terminal-read": ["limit", "lineCursor", "screen", "terminal"],
  "terminal-send": ["enter", "interrupt", "terminal", "text", "waitSubmit"],
  "terminal-wait": ["terminal", "timeoutMs", "waitFor"],
  "terminal-close": ["all", "confirm", "tab", "terminal", "worktree"],
  "agent-installed": ["worktree"],
  "agent-models": ["agent", "worktree"],
  "agent-launch": ["agent", "effort", "model", "prompt", "surface", "worktree"],
  "agent-list": ["state", "worktree"],
  "agent-show": ["sessionId"],
  "agent-read": ["limit", "sessionId"],
  "agent-send": ["now", "sessionId", "text"],
  "agent-wait": ["requestId", "timeoutSeconds"],
  "file-diff": ["path", "staged", "worktree"],
  "agent-context": ["detail", "query"],
  "return-pending": ["runId"],
  "return-rebind": ["confirm", "reason", "runId", "toSessionId"],
  "approve": ["approvalId", "confirm", "dispatchId", "environment", "pairingCode", "reason"],
  "project-list": [],
  "project-setups": ["host", "project"],
  "project-setup-existing-folder": ["displayName", "host", "kind", "path", "project"],
  "repo-add": ["kind", "path"],
  "repo-list": [],
  "repo-show": ["repo"],
  "terminal-show": ["terminal"],
  "terminal-rename": ["terminal", "title"],
  "chat-rename": ["confirm", "environment", "name", "pairingCode", "sessionId"],
  "terminal-set-pane-title": ["terminal", "title"],
  "terminal-split": ["command", "confirm", "direction", "keepOpen", "terminal"],
  "terminal-switch": ["terminal"],
  "worktree-activate": ["worktree"],
  "worktree-current": [],
  "worktree-set": ["comment", "displayName", "issue", "linearIssue", "pr", "read", "unread", "workspaceStatus", "worktree"],
  "agent-hooks-on": ["confirm"],
  "agent-hooks-off": ["confirm"],
  "agent-hooks-prepare-codex": [],
  "agent-hooks-status": [],
  "file-open": ["column", "focus", "line", "path", "worktree"],
  "file-open-changed": ["focus", "mode", "worktree"],
  "project-setup-clone": ["confirm", "destination", "displayName", "folderName", "host", "project", "url"],
  "project-setup-create": ["displayName", "gitUsername", "host", "kind", "method", "path", "project", "setupId", "state", "worktreeBasePath"],
  "project-setup-delete": ["confirm", "force", "host", "setupId"],
  "project-setup-update": ["displayName", "gitUsername", "host", "kind", "method", "path", "setupId", "state", "worktreeBasePath"],
  "repo-hide": ["host", "repo"],
  "repo-unhide": ["host", "repo"],
  "repo-search-refs": ["limit", "query", "repo"],
  "repo-set-base-ref": ["ref", "repo"],
  "repo-set": ["browserProfile", "externalWorktreeVisibility", "repo"],
  "linear-issue": ["activity", "attachments", "children", "comments", "current", "depth", "full", "issueId", "relations", "workspace"],
  "linear-list": ["filter", "limit", "team", "workspace"],
  "linear-list-issues": ["assignee", "createdAt", "cursor", "cycle", "delegate", "includeArchived", "label", "limit", "order", "parentId", "priority", "project", "query", "release", "state", "team", "updatedAt", "workspace"],
  "linear-search": ["limit", "query", "workspace"],
  "linear-project-list": ["limit", "query", "workspace"],
  "linear-team-list": ["workspace"],
  "linear-team-labels": ["team", "workspace"],
  "linear-team-members": ["team", "workspace"],
  "linear-team-states": ["team", "workspace"],
  "linear-view-list": ["limit", "model", "workspace"],
  "linear-view-issues": ["limit", "target", "workspace"],
  "linear-view-projects": ["limit", "target", "workspace"],
  "linear-view-show": ["model", "target", "workspace"],
  "linear-create": ["assignee", "body", "confirm", "dueDate", "estimate", "label", "parent", "parentCurrent", "priority", "project", "state", "team", "title", "workspace", "writeId"],
  "linear-save-issue": ["assignee", "body", "confirm", "current", "dueDate", "estimate", "issueId", "label", "parentId", "priority", "project", "state", "team", "title", "workspace", "writeId"],
  "linear-status-set": ["confirm", "current", "issueId", "to", "workspace"],
  "linear-priority-set": ["confirm", "current", "issueId", "to", "workspace"],
  "linear-priority-clear": ["confirm", "current", "issueId", "workspace"],
  "linear-assignee-set": ["confirm", "current", "issueId", "me", "toId", "workspace"],
  "linear-assignee-clear": ["confirm", "current", "issueId", "workspace"],
  "linear-label-set": ["confirm", "current", "issueId", "label", "workspace"],
  "linear-label-add": ["confirm", "current", "issueId", "label", "workspace"],
  "linear-label-remove": ["confirm", "current", "issueId", "label", "workspace"],
  "linear-due-date-set": ["confirm", "current", "issueId", "to", "workspace"],
  "linear-due-date-clear": ["confirm", "current", "issueId", "workspace"],
  "linear-estimate-set": ["confirm", "current", "issueId", "to", "workspace"],
  "linear-estimate-clear": ["confirm", "current", "issueId", "workspace"],
  "linear-attach": ["confirm", "current", "issueId", "title", "url", "workspace", "writeId"],
  "linear-comment-add": ["body", "confirm", "current", "issueId", "replyTo", "workspace", "writeId"],
  "linear-comment-edit": ["body", "commentId", "confirm", "workspace"],
  "linear-comment-delete": ["commentId", "confirm", "workspace"],
  "linear-relation-add": ["confirm", "current", "issueId", "related", "type", "workspace"],
  "linear-relation-remove": ["confirm", "current", "issueId", "related", "type", "workspace"],
  "linear-connect": ["confirm", "environment", "key", "pairingCode"],
  "jira-issue": ["key", "site"],
  "jira-comment-list": ["key", "site"],
  "jira-comment-add": ["body", "confirm", "key", "site"],
  "jira-assignee-list": ["key", "query", "site"],
  "jira-assignee-set": ["confirm", "key", "site", "toId"],
  "jira-assignee-clear": ["confirm", "key", "site"],
  "jira-list": ["filter", "limit", "site"],
  "jira-connection": [],
  "jira-create": ["body", "confirm", "fieldsJson", "project", "site", "title", "type", "userField"],
  "jira-label-add": ["confirm", "key", "label", "site"],
  "jira-label-rm": ["confirm", "key", "label", "site"],
  "jira-label-set": ["confirm", "key", "label", "site"],
  "jira-priority-clear": ["confirm", "key", "site"],
  "jira-priority-list": ["site"],
  "jira-priority-set": ["confirm", "key", "site", "toId"],
  "jira-project-fields": ["project", "site", "type"],
  "jira-project-list": ["site"],
  "jira-project-types": ["project", "site"],
  "jira-search": ["jql", "limit", "site"],
  "jira-status-list": ["key", "site"],
  "jira-status-set": ["confirm", "key", "site", "to", "toId"],
  "gmail-archive": ["account", "confirm", "target"],
  "gmail-draft": ["account", "attachment", "bcc", "body", "cc", "confirm", "draft", "forward", "replyAll", "replyTo", "subject", "to"],
  "gmail-label": ["account", "addLabel", "confirm", "removeLabel", "target"],
  "gmail-mark-read": ["account", "confirm", "target"],
  "gmail-read": ["account", "download", "offset", "out", "target"],
  "gmail-search": ["account", "limit", "pageToken", "query"],
  "gmail-send": ["account", "confirm", "draft"],
  "google-bot": ["accounts", "bot", "confirm", "on"],
  "google-default": ["confirm", "to"],
  "google-status": ["check"],
  "google-connect": ["account", "confirm", "services"],
  "google-disconnect": ["account", "confirm", "confirmDestructive", "revoke"],
  "google-client-export": ["confirm", "out"],
  "google-client-import": ["confirm", "file"],
  "calendar-list": ["account", "calendarId", "calendars", "from", "pageToken", "to"],
  "calendar-get": ["account", "calendarId", "target"],
  "calendar-create": ["account", "allDay", "body", "calendarId", "confirm", "duration", "end", "meet", "noNotify", "repeat", "start", "title", "tz", "where", "with"],
  "calendar-update": ["account", "allDay", "body", "calendarId", "confirm", "duration", "end", "meet", "noNotify", "series", "start", "target", "title", "tz", "where", "with", "without"],
  "calendar-delete": ["account", "confirm", "noNotify", "series", "target"],
  "calendar-respond": ["account", "confirm", "response", "series", "target"],
  "calendar-suggest-time": ["account", "duration", "from", "hours", "to", "with"],
  "contacts-find": ["account", "name"],
  "drive-search": ["account", "in", "limit", "pageToken", "query"],
  "drive-list": ["account", "folder", "limit", "pageToken"],
  "drive-read": ["account", "download", "file", "offset", "out"],
  "drive-mkdir": ["account", "confirm", "in", "name"],
  "drive-move": ["account", "confirm", "file", "folder"],
  "drive-share": ["account", "confirm", "file", "noNotify", "role", "with"],
  "docs-read": ["account", "doc", "offset"],
  "docs-replace": ["account", "all", "confirm", "doc", "matchCase", "newText", "oldText", "pairs", "suggest"],
  "docs-comment": ["account", "body", "confirm", "doc", "on"],
  "sheets-read": ["account", "range", "sheet", "tab"],
  "sheets-write": ["account", "confirm", "formulas", "range", "sheet", "tab", "values"],
  "sheets-upsert": ["account", "confirm", "formulas", "key", "sheet", "tab", "values"],
  "slack-attach": ["attachFile", "confirm", "place", "text"],
  "slack-canvas": ["canvasTitle", "confirm", "markdown", "place"],
  "slack-check": ["confirm", "join", "place"],
  "slack-delete": ["confirm", "message"],
  "slack-edit": ["confirm", "message", "text"],
  "slack-find": ["limit", "name", "search", "workspace"],
  "slack-list": ["canvasTitle", "confirm", "items", "place"],
  "slack-pin": ["confirm", "message", "remove"],
  "slack-post": ["at", "confirm", "place", "text"],
  "slack-react": ["confirm", "emoji", "message", "remove"],
  "slack-read": ["before", "download", "downloadId", "limit", "out", "place"],
  "slack-scheduled": ["cancel", "confirm", "place"],
  "emulator-attach": ["confirm", "device", "focus", "worktreeSel"],
  "emulator-ax": ["device", "worktreeSel"],
  "emulator-button": ["confirm", "device", "name", "worktreeSel"],
  "emulator-devices": ["worktreeSel"],
  "emulator-exec": ["command", "confirm", "device", "worktreeSel"],
  "emulator-gesture": ["confirm", "device", "gestureJson", "worktreeSel"],
  "emulator-install": ["apkPath", "confirm", "device", "reinstall"],
  "emulator-kill": ["confirm", "device", "worktreeSel"],
  "emulator-launch": ["activity", "confirm", "device", "packageName"],
  "emulator-list": ["worktreeSel"],
  "emulator-logcat": ["device", "lines", "worktreeSel"],
  "emulator-permissions": ["confirm", "device", "packageName", "permission", "permissionOp"],
  "emulator-rotate": ["confirm", "device", "orientation", "worktreeSel"],
  "emulator-shutdown": ["confirm", "device", "emulator", "worktreeSel"],
  "emulator-tap": ["confirm", "device", "tapX", "tapY", "worktreeSel"],
  "emulator-type": ["confirm", "device", "typeText", "worktreeSel"],
  "account-add": ["agent", "answer", "confirm", "integration", "label", "method"],
  "account-rm": ["account", "agent", "confirm", "confirmDestructive"],
  "account-select": ["account", "agent", "confirm"],
  "account-list": ["agent"],
  "auth-login": ["confirm", "environment", "org", "pairingCode", "switch"],
  "auth-status": [],
  "auth-logout": ["confirm", "confirmDestructive", "environment", "pairingCode"],
  "artifacts-list": ["cursor"],
  "artifacts-share": ["apiUrl", "confirm", "file"],
  "artifacts-update": ["apiUrl", "confirm", "file"],
  "artifacts-delete": ["apiUrl", "confirm", "confirmDestructive", "id"],
  "artifacts-unshare": ["apiUrl", "confirm", "confirmDestructive", "file"],
  "automations-list": [],
  "automations-runs": ["automationId", "cursor", "limit"],
  "automations-show": ["automationId"],
  "automations-trigger-options": ["bot", "source"],
  "automations-watch-pr": ["agent", "bot", "by", "confirm", "effort", "environment", "for", "model", "name", "pairingCode", "pr", "prompt", "resultsTo", "runsIn"],
  "bot-asks": [],
  "bot-chats": ["all", "bot"],
  "bot-chats-open": ["bot", "chat", "confirm", "focus"],
  "bot-connectors": [],
  "bot-list": [],
  "bot-tools": ["bot"],
  "skills-get": ["full", "reference", "references", "topic"],
  "skills-installed": [],
  "skills-list": [],
  "skills-share": ["bundleName", "confirm", "environment", "pairingCode", "releaseNotes", "skill"],
  "browser-get": ["element", "page", "selector", "what", "worktreeSel"],
  "browser-is": ["element", "page", "selector", "what", "worktreeSel"],
  "browser-snapshot": ["compact", "delta", "depth", "full", "interactive", "page", "selector", "urls", "worktreeSel"],
  "browser-screenshot": ["annotate", "format", "ifChanged", "page", "worktreeSel"],
  "browser-full-screenshot": ["format", "page", "worktreeSel"],
  "browser-console": ["limit", "page", "worktreeSel"],
  "browser-wait": ["load", "page", "selector", "state", "text", "timeoutMs", "url", "worktreeSel"],
  "browser-tab-list": ["showProfile", "worktreeSel"],
  "browser-tab-current": ["worktreeSel"],
  "browser-tab-show": ["page", "worktreeSel"],
  "browser-tab-annotations": ["page", "worktreeSel"],
  "browser-click": ["confirm", "element", "expectUrl", "page", "selector", "worktreeSel"],
  "browser-dblclick": ["confirm", "element", "expectUrl", "page", "selector", "worktreeSel"],
  "browser-check": ["confirm", "element", "expectUrl", "page", "selector", "worktreeSel"],
  "browser-uncheck": ["confirm", "element", "expectUrl", "page", "selector", "worktreeSel"],
  "browser-fill": ["confirm", "element", "expectUrl", "page", "selector", "value", "worktreeSel"],
  "browser-clear": ["confirm", "element", "expectUrl", "page", "selector", "worktreeSel"],
  "browser-type": ["confirm", "expectUrl", "input", "page", "worktreeSel"],
  "browser-inserttext": ["confirm", "expectUrl", "page", "text", "worktreeSel"],
  "browser-keypress": ["confirm", "expectUrl", "key", "page", "worktreeSel"],
  "browser-hover": ["confirm", "element", "expectUrl", "page", "selector", "worktreeSel"],
  "browser-focus": ["confirm", "element", "expectUrl", "page", "selector", "worktreeSel"],
  "browser-highlight": ["confirm", "page", "selector", "worktreeSel"],
  "browser-select": ["confirm", "element", "expectUrl", "page", "selector", "value", "worktreeSel"],
  "browser-select-all": ["confirm", "element", "expectUrl", "page", "selector", "worktreeSel"],
  "browser-drag": ["confirm", "expectUrl", "from", "page", "to", "worktreeSel"],
  "browser-scroll": ["amount", "confirm", "direction", "expectUrl", "page", "worktreeSel"],
  "browser-scrollintoview": ["confirm", "element", "expectUrl", "page", "selector", "worktreeSel"],
  "browser-back": ["confirm", "expectUrl", "page", "worktreeSel"],
  "browser-forward": ["confirm", "expectUrl", "page", "worktreeSel"],
  "browser-goto": ["confirm", "expectUrl", "page", "url", "worktreeSel"],
  "browser-download": ["confirm", "expectUrl", "page", "path", "selector", "worktreeSel"],
  "browser-upload": ["confirm", "element", "expectUrl", "files", "page", "selector", "worktreeSel"],
  "browser-viewport": ["confirm", "height", "mobile", "page", "reset", "scale", "width", "worktreeSel"],
  "browser-set-device": ["confirm", "name", "page", "worktreeSel"],
  "browser-set-media": ["colorScheme", "confirm", "page", "reducedMotion", "worktreeSel"],
  "browser-set-offline": ["confirm", "page", "state", "worktreeSel"],
  "browser-capture-start": ["confirm", "worktreeSel"],
  "browser-capture-stop": ["confirm", "worktreeSel"],
  "browser-tab-create": ["browserProfile", "confirm", "focus", "headless", "split", "url", "worktreeSel"],
  "browser-tab-close": ["confirm", "index", "worktreeSel"],
  "browser-tab-switch": ["confirm", "focus", "index", "page", "worktreeSel"],
  "browser-tab-move": ["back", "confirm", "focus", "newWindow", "tabId", "window"],
  "browser-tab-profile-list": [],
  "browser-tab-profile-show": ["page", "worktreeSel"],
  "browser-tab-profile-create": ["confirm", "profileLabel", "profileScope"],
  "browser-tab-profile-clone": ["browserProfile", "confirm", "page", "worktreeSel"],
  "browser-tab-profile-set": ["browserProfile", "confirm", "page", "worktreeSel"],
  "browser-tab-profile-use-default": ["confirm", "page", "worktreeSel"],
  "browser-tab-profile-delete": ["browserProfile", "confirm"],
  "browser-mouse-click": ["button", "confirm", "expectUrl", "page", "worktreeSel", "x", "y"],
  "browser-mouse-down": ["button", "confirm", "expectUrl", "page", "worktreeSel", "x", "y"],
  "browser-mouse-move": ["confirm", "expectUrl", "page", "worktreeSel", "x", "y"],
  "browser-mouse-up": ["button", "confirm", "expectUrl", "page", "worktreeSel", "x", "y"],
  "browser-mouse-wheel": ["confirm", "dx", "dy", "expectUrl", "page", "worktreeSel"],
  "browser-find": ["confirm", "expectUrl", "findAction", "locator", "page", "text", "value", "worktreeSel"],
  "browser-dialog-accept": ["confirm", "expectUrl", "page", "text", "worktreeSel"],
  "browser-dialog-dismiss": ["confirm", "expectUrl", "page", "worktreeSel"],
  "browser-geolocation": ["accuracy", "confirm", "latitude", "longitude", "page", "worktreeSel"],
  "browser-extension-list": ["browserProfile"],
  "browser-extension-reload": ["confirm", "extensionId", "path"],
  "browser-identity-get": [],
  "browser-identity-set": ["confirm", "mode", "reset"],
  "intercept-enable": ["confirm", "environment", "pairingCode", "patterns", "worktree"],
  "intercept-disable": ["confirm", "confirmDestructive", "environment", "pairingCode", "worktree"],
  "intercept-list": ["confirm", "environment", "pairingCode", "worktree"],
  "network": ["confirm", "environment", "limit", "pairingCode", "worktree"],
  "set-headers": ["confirm", "environment", "headers", "pairingCode", "worktree"],
  "computer-capabilities": [],
  "computer-list-apps": [],
  "computer-list-windows": ["app"],
  "computer-get-app-state": ["app", "confirm", "elementIndex", "maxElements", "noScreenshot", "query", "restoreWindow", "screenshotFormat", "screenshotMaxEdge", "screenshotScale", "sessionId", "windowId", "windowIndex", "worktreeSel"],
  "computer-wait": ["app", "enabled", "sessionId", "text", "timeoutMs", "windowId", "windowIndex", "windowTitle", "worktreeSel"],
  "computer-launch-app": ["activate", "app", "confirm"],
  "computer-click": ["app", "button", "clickCount", "confirm", "elementIndex", "fullTree", "modifiers", "noScreenshot", "restoreWindow", "screenshotFormat", "screenshotMaxEdge", "screenshotScale", "sessionId", "windowId", "windowIndex", "worktreeSel", "x", "y"],
  "computer-type-text": ["app", "confirm", "elementIndex", "fullTree", "noScreenshot", "restoreWindow", "screenshotFormat", "screenshotMaxEdge", "screenshotScale", "sessionId", "text", "windowId", "windowIndex", "worktreeSel"],
  "computer-paste-text": ["app", "confirm", "fullTree", "noScreenshot", "restoreWindow", "screenshotFormat", "screenshotMaxEdge", "screenshotScale", "sessionId", "text", "windowId", "windowIndex", "worktreeSel"],
  "computer-hotkey": ["app", "confirm", "fullTree", "key", "noScreenshot", "restoreWindow", "screenshotFormat", "screenshotMaxEdge", "screenshotScale", "sessionId", "windowId", "windowIndex", "worktreeSel"],
  "computer-press-key": ["app", "confirm", "fullTree", "key", "noScreenshot", "restoreWindow", "screenshotFormat", "screenshotMaxEdge", "screenshotScale", "sessionId", "windowId", "windowIndex", "worktreeSel"],
  "computer-set-value": ["app", "confirm", "elementIndex", "fullTree", "noScreenshot", "restoreWindow", "screenshotFormat", "screenshotMaxEdge", "screenshotScale", "sessionId", "value", "windowId", "windowIndex", "worktreeSel"],
  "computer-perform-secondary-action": ["app", "confirm", "elementIndex", "findAction", "fullTree", "noScreenshot", "restoreWindow", "screenshotFormat", "screenshotMaxEdge", "screenshotScale", "sessionId", "windowId", "windowIndex", "worktreeSel"],
  "computer-drag": ["app", "confirm", "fromElementIndex", "fromX", "fromY", "fullTree", "noScreenshot", "restoreWindow", "screenshotFormat", "screenshotMaxEdge", "screenshotScale", "sessionId", "toElementIndex", "toX", "toY", "windowId", "windowIndex", "worktreeSel"],
  "computer-scroll": ["app", "confirm", "direction", "elementIndex", "fullTree", "noScreenshot", "pages", "restoreWindow", "screenshotFormat", "screenshotMaxEdge", "screenshotScale", "sessionId", "windowId", "windowIndex", "worktreeSel", "x", "y"],
  "computer-permissions": ["confirm", "environment", "id", "pairingCode"],
  "window-list": [],
  "window-focus": ["confirm", "window"],
  "diagnostics-memory": ["environment", "pairingCode"],
  "mcp-list": ["environment", "pairingCode"],
  "vm-recipe-doctor": ["recipeId", "repoPath"],
  "terminal-daemon-status": ["environment", "pairingCode"],
  "terminal-daemon-restart": ["confirm", "confirmDestructive", "environment", "pairingCode"],
  "cookie-sources": ["environment", "pairingCode"],
  "cookie-get": ["confirm", "environment", "pairingCode", "url", "worktree"],
  "storage-local-get": ["confirm", "environment", "key", "pairingCode", "worktree"],
  "storage-session-get": ["confirm", "environment", "key", "pairingCode", "worktree"],
  "storage-session-set": ["confirm", "environment", "key", "pairingCode", "value", "worktree"],
  "storage-local-set": ["confirm", "environment", "key", "pairingCode", "value", "worktree"],
  "storage-local-clear": ["confirm", "confirmDestructive", "environment", "pairingCode", "worktree"],
  "storage-session-clear": ["confirm", "confirmDestructive", "environment", "pairingCode", "worktree"],
  "cookie-set": ["confirm", "domain", "environment", "expires", "httpOnly", "name", "pairingCode", "path", "sameSite", "secure", "value", "worktree"],
  "cookie-delete": ["confirm", "confirmDestructive", "domain", "environment", "name", "pairingCode", "url", "worktree"],
  "cookie-import": ["browserProfile", "confirm", "domain", "environment", "from", "page", "pairingCode", "profile", "worktree"],
  "cookie-refresh": ["confirm", "environment", "includeChanged", "page", "pairingCode", "profile", "worktree"],
  "ports": ["all", "environment", "pairingCode", "worktree"],
  "host-list": ["includeWsl"],
  "host-rm": ["confirm", "confirmDestructive", "host"],
  "host-name": ["confirm", "environment", "name", "pairingCode"],
  "serve": ["allowPublic", "bind", "confirm", "dataRoot", "environment", "force", "grantDesktopControl", "mobilePairing", "noPairing", "pairingAddress", "pairingCode", "port", "projectRoot", "recipeJson", "reclaimStaleLock", "refusePublic", "supervise", "yes"],
  "serve-service-status": [],
  "serve-service-install": ["allowPublic", "bind", "command", "confirm", "dryRun", "pairingAddress", "port", "refusePublic"],
  "serve-service-uninstall": ["confirm", "confirmDestructive"],
  "serve-reset-identity": ["confirm", "confirmDestructive"],
  "serve-restore-resume": ["confirm"],
  "environment-list": [],
  "environment-show": ["environment"],
  "environment-add": ["confirm", "name", "pairingCode"],
  "environment-rm": ["confirm", "confirmDestructive", "environment"],
  "environment-forget": ["confirm", "confirmDestructive", "environment"],
  "environment-rollback": ["confirm", "confirmDestructive", "environment"],
  "environment-stop": ["confirm", "confirmDestructive", "environment"],
  "environment-cancel-stop": ["confirm", "environment"],
  "environment-update": ["confirm", "environment", "force", "yes"],
  "environment-recover": ["acceptChangedState", "confirm", "environment", "yes"],
  "profile-state-exports": ["profileId"],
  "profile-state-rollback": ["backup", "confirm", "confirmDestructive", "currentJson", "currentSqlite", "latestJson", "profileId", "repair", "revision"],
  "vm-env-doctor": ["path"],
  "tab-profile-list": ["environment", "pairingCode"],
  "tab-profile-show": ["environment", "page", "pairingCode", "worktree"],
  "tab-profile-create": ["confirm", "label", "scope"],
  "tab-profile-set": ["confirm", "page", "profile", "worktree"],
  "tab-profile-set-default": ["confirm", "profile"],
  "tab-profile-use-default": ["confirm", "page", "worktree"],
  "pair-devices": ["environment", "pairingCode"],
  "pair-mobile": ["confirm", "environment", "pairingCode", "targetHost"],
  "pair-revoke": ["confirm", "confirmDestructive", "environment", "id", "pairingCode"],
  "pair": ["address", "confirm", "environment", "grantDesktopControl", "mobile", "pairingCode", "relay", "rotate"],
  "search": ["agent", "cursor", "debug", "environment", "fresh", "limit", "pairingCode", "path", "query", "scope", "since", "sort"],
  "environment-status": ["environment"],
  "workspace-cleanup-preview": ["environment", "pairingCode"],
  "workspace-cleanup-report": ["environment", "pairingCode"],
  "workspace-cleanup-run": ["confirm", "confirmDestructive", "environment", "pairingCode"],
  "reference-find": ["environment", "includeArchived", "limit", "pairingCode", "query", "repo", "worktree"],
  "reference-list": ["environment", "pairingCode", "worktree"],
  "reference-add": ["confirm", "environment", "pairingCode", "referenceSite", "urls", "worktree"],
  "reference-remove": ["confirm", "environment", "keys", "pairingCode", "urls", "worktree"],
  "clipboard-write": ["confirm", "page", "text", "worktree"],
  "clipboard-read": ["confirm", "environment", "pairingCode", "worktree"],
  "plugin-list": ["environment", "pairingCode"],
  "plugin-logs": ["confirm", "environment", "pairingCode", "plugin"],
  "plugin-restart": ["confirm", "environment", "pairingCode", "plugin"],
  "plugin-inspect": ["path"],
  "plugin-validate": ["path"],
  "plugin-catalog-list": ["environment", "pairingCode"],
  "plugin-release-entry": ["dir"],
  "plugin-types": ["confirm", "dir"],
  "plugin-dev-inspect": ["confirm", "plugin"],
  "plugin-open": ["confirm", "editor", "panel", "plugin"],
  "plugin-shot": ["act", "confirm", "editor", "environment", "height", "inPlace", "out", "pairingCode", "panel", "plugin", "scenario", "statusBar", "theme", "width", "window"],
  "plugin-create": ["confirm", "dir", "id", "name", "publisher", "template"],
  "speech-openai-key-status": ["environment", "pairingCode"],
  "speech-openai-key-set": ["confirm", "environment", "key", "pairingCode"],
  "set-credentials": ["confirm", "environment", "pairingCode", "pass", "user", "worktree"],
  "speech-openai-key-clear": ["confirm", "confirmDestructive", "environment", "pairingCode"],
  "bot-import-sources": ["environment", "pairingCode"],
  "bot-import-read": ["environment", "pairingCode", "path"],
  "bot-import-plan": ["environment", "file", "pairingCode"],
  "bot-import-done": ["environment", "file", "pairingCode"],
  "bot-google-setup-show": ["environment", "pairingCode"],
  "bot-google-setup-start": ["confirm", "environment", "mode", "newApp", "page", "pairingCode"],
  "bot-google-setup-step": ["confirm", "environment", "note", "pairingCode", "status", "step"],
  "bot-google-setup-set": ["account", "accounts", "confirm", "environment", "kind", "page", "pairingCode", "project", "services"],
  "bot-google-setup-answer": ["card", "confirm", "environment", "pairingCode", "path", "values"],
  "bot-google-setup-need-user": ["confirm", "note", "step"],
  "bot-google-setup-done": ["confirm", "environment", "pairingCode"],
  "bot-google-setup-fail": ["confirm", "environment", "error", "pairingCode"],
  "bot-composio-setup": ["app", "confirm", "environment", "name", "pairingCode"],
  "bot-composio-events": ["config", "confirm", "environment", "hook", "pairingCode", "trigger"],
  "bot-tools-connect": ["bot", "confirm", "environment", "finish", "name", "pairingCode"],
  "bot-create": ["agent", "does", "effort", "environment", "model", "name", "on", "pairingCode", "purpose", "reports", "template", "watches", "worktree"],
  "bot-post": ["bot", "confirm", "environment", "pairingCode", "text", "textFile"],
  "bot-reply": ["cardFile", "choice", "confirm", "environment", "file", "leaveThread", "note", "pairingCode", "react", "text", "textFile"],
  "docs-create": ["account", "body", "bodyFile", "confirm", "environment", "folder", "pairingCode", "title"],
  "docs-append": ["account", "body", "bodyFile", "confirm", "doc", "environment", "pairingCode"],
  "sheets-create": ["account", "confirm", "environment", "pairingCode", "title"],
  "sheets-append": ["account", "confirm", "environment", "formulas", "pairingCode", "sheet", "tab", "values", "valuesFile"],
  "drive-upload": ["account", "confirm", "convert", "environment", "folder", "pairingCode", "path"],
  "automations-create": ["agent", "baseBranch", "bot", "by", "confirm", "day", "disable", "effort", "enable", "environment", "events", "extraAgentArgs", "freshSession", "host", "item", "missedRunGraceMinutes", "model", "name", "once", "pairingCode", "precheck", "precheckTimeout", "project", "projectHostSetup", "prompt", "provider", "repo", "resultsTo", "reuseSession", "runsIn", "schedule", "setup", "sourceContext", "time", "timezone", "trigger", "workspace", "workspaceMode"],
  "automations-edit": ["agent", "automationId", "baseBranch", "by", "confirm", "day", "disable", "effort", "enable", "environment", "events", "extraAgentArgs", "freshSession", "host", "item", "missedRunGraceMinutes", "model", "name", "once", "pairingCode", "precheck", "precheckTimeout", "project", "projectHostSetup", "prompt", "provider", "repo", "resultsTo", "reuseSession", "runsIn", "schedule", "setup", "sourceContext", "time", "timezone", "trigger", "workspace", "workspaceMode"],
  "automations-remove": ["automationId", "confirm", "confirmDestructive", "environment", "pairingCode"],
  "automations-run": ["automationId", "confirm", "environment", "pairingCode"],
  "automations-cancel-run": ["automationId", "confirm", "environment", "pairingCode", "run"],
  "bot-set": ["agent", "bot", "confirm", "effort", "environment", "model", "pairingCode"],
  "bot-tools-add": ["bot", "confirm", "environment", "name", "pairingCode", "source"],
  "bot-tools-rm": ["bot", "confirm", "confirmDestructive", "environment", "name", "pairingCode"],
  "claude-teams": ["claudeArgs", "confirm"],
  "eval": ["confirm", "environment", "expectUrl", "expression", "page", "pairingCode", "worktree"],
  "exec": ["command", "confirm", "environment", "page", "pairingCode", "worktree"],
  "plugin-catalog-add": ["approve", "confirm", "environment", "pairingCode", "ref", "source"],
  "plugin-catalog-rm": ["catalog", "confirm", "confirmDestructive", "environment", "pairingCode"],
  "plugin-check": ["confirm", "dir", "environment", "pairingCode"],
  "plugin-test": ["confirm", "dir", "environment", "pairingCode"],
  "plugin-dev-emit": ["confirm", "data", "environment", "event", "pairingCode", "target"],
  "plugin-dev-hook": ["confirm", "data", "environment", "hook", "pairingCode", "target"],
  "plugin-dev-load": ["approve", "confirm", "dir", "environment", "pairingCode"],
  "plugin-dev-reload": ["approve", "confirm", "dir", "environment", "pairingCode"],
  "plugin-dev-request": ["confirm", "data", "environment", "name", "pairingCode", "panel", "target", "timeoutMs"],
  "plugin-dev-unload": ["confirm", "environment", "pairingCode", "target"],
  "plugin-dev-watch": ["approve", "check", "confirm", "dir", "environment", "pairingCode", "shot", "shotPanel"],
  "plugin-disable": ["confirm", "environment", "pairingCode", "plugin"],
  "plugin-enable": ["approve", "confirm", "environment", "pairingCode", "plugin"],
  "plugin-install": ["approve", "catalog", "confirm", "environment", "pairingCode", "ref", "source"],
  "plugin-uninstall": ["confirm", "confirmDestructive", "environment", "pairingCode", "plugin"],
  "plugin-update": ["all", "approve", "confirm", "environment", "pairingCode", "plugin"],
  "plugin-system-on": ["confirm", "environment", "pairingCode"],
  "plugin-system-off": ["confirm", "confirmDestructive", "environment", "pairingCode"],
  "skills-install": ["agent", "all", "confirm", "dryRun", "environment", "force", "local", "pairingCode", "skill"],
  "skills-update": ["agent", "all", "confirm", "dryRun", "environment", "force", "local", "pairingCode", "skill"]
};

// src/tools-schema.ts
var HUB_ACTIONS = Object.keys(PER_ACTION_KEYS);
var ORCA_HUB_PARAMETERS = {
  action: { type: "string", enum: [...HUB_ACTIONS], required: true, description: "Action to perform." },
  approve: { type: "string", description: "plugin-catalog-add: fingerprint approval for the catalog source; plugin-dev-load: optional --approve <fingerprint> for the plugin folder; plugin-dev-reload: optional non-empty --approve <fingerprint> for development plugin reload; plugin-dev-watch: optional non-empty --approve <fingerprint> for the watched plugin folder; plugin-enable: optional non-empty --approve <fingerprint> for enabling the plugin; plugin-install: optional non-empty --approve <fingerprint> for installing plugin code; plugin-update: optional non-empty --approve <fingerprint> for updating plugin code." },
  catalog: { type: "string", description: "plugin-catalog-rm: required non-empty plugin catalog ID, name, or URL (positional); plugin-install: optional non-empty catalog ID, name, or URL." },
  expression: { type: "string", description: "eval: required JavaScript expression evaluated in the selected browser page context." },
  objective: { type: "string", description: "run-create: objective text." },
  runId: { type: "string", description: "Run id (run-create output or run-list)." },
  toSessionId: { type: "string", description: "return-rebind: target session id to receive the run return-wake affinity (caller must be the current owner)." },
  taskId: { type: "string", description: "Task id." },
  title: { type: "string", description: "task-create/worker-start: task title; terminal-rename: new tab title (empty string resets to the auto-generated one); terminal-set-pane-title: pane title (required); docs-create: Google Doc title (required positional); sheets-create: Google Sheet title (required positional)." },
  spec: { type: "string", description: "task-create/worker-start: self-contained task spec." },
  displayName: { type: "string", description: "Task display name." },
  deps: { type: "array", items: { type: "string" }, description: "Task dependency ids." },
  parent: { type: "string", description: "task-create: Parent task id; linear-create: parent issue key/id/URL (save-issue uses parentId)." },
  status: { type: "string", description: "task-list filter or task-update status (pending|ready|dispatched|completed|failed|blocked); bot-google-setup-step: required setup-step status (active|done|skipped|failed|pending)." },
  ready: { type: "boolean", description: "task-list: only ready tasks." },
  brief: { type: "boolean", description: "task-list: brief output." },
  result: { type: "string", description: "task-update result text." },
  agent: { type: "string", description: "worker-start: agent id such as codex, claude, kimi, dsh; account-list/account-rm/account-select: --agent claude|codex|opencode|devin|antigravity; account-add: optional --agent claude|codex|opencode|devin; bot-create: optional agent id; automations-watch-pr: optional --agent <agent>; automations-create/automations-edit: optional --agent <id|bot>; bot-set: optional default --agent <agent>; skills-install: optional non-empty comma-separated agent target names." },
  model: { type: "string", description: "worker-start/bot-create: optional model id; automations-watch-pr: optional --model <id>; automations-create/automations-edit: optional --model <id>; bot-set: optional default --model <id|default>." },
  effort: { type: "string", description: "worker-start/bot-create: optional reasoning effort; automations-watch-pr: optional --effort <level>; automations-create/automations-edit: optional --effort <level>; bot-set: optional default --effort <level|default>." },
  worktree: { oneOf: [{ type: "string", description: "Single worktree selector." }, { type: "array", items: { type: "string" }, description: "Repeated worktree selectors (bot-create only)." }], description: "open: --worktree <selector> (requires newWindow:true); open-url/reload/cookie-get/clipboard-read/storage-local-get/storage-local-set/storage-local-clear/storage-session-clear/cookie-set/cookie-delete/cookie-import/intercept-enable/intercept-list/set-headers: optional --worktree <selector>; eval/exec: optional non-empty --worktree <selector>; worker-start: Orca worktree selector (current|new-child|new-top-level|...); reference-add/reference-remove: selected worktree (required); bot-create: one or more repeatable --worktree selectors." },
  name: { type: "string", description: "worker-start: new worktree name; chat-rename: new chat tab name (required); host-name: optional host name to set (empty string resets to the detected computer name); cookie-set/cookie-delete: required cookie name; plugin-create: optional display name; bot-create: required bot name; bot-tools-connect: MCP tool name (positional, required); automations-watch-pr/automations-edit: optional --name <name>; automations-create: required --name <name>; bot-tools-add: optional --name <name> for the added MCP tool; bot-tools-rm: required MCP tool name to remove (positional); environment-add: required saved environment name; slack-find: channel/person name (positional); emulator-button: button name (positional); drive-mkdir: folder name; plugin-dev-request: required handler name (positional)." },
  finish: { type: "string", description: "bot-tools-connect: optional --finish <address> for the login/connection flow." },
  by: { type: "string", description: "automations-watch-pr: optional --by <time> deadline; automations-create/automations-edit: optional --by <time>; exclusive with for." },
  purpose: { type: "string", description: "bot-create: one-sentence bot purpose (required)." },
  watches: { type: "string", description: "bot-create: optional text describing what the bot watches." },
  does: { type: "string", description: "bot-create: optional text describing what the bot does." },
  reports: { type: "string", description: "bot-create: optional text describing what the bot reports." },
  repo: { type: "string", description: "worker-start: repo selector; repo-show: repo selector id:<id>|name:<name>|path:<path> (required); automations-create/automations-edit: optional --repo selector." },
  baseBranch: { type: "string", description: "worker-start: base branch; automations-create/automations-edit: optional --base-branch ref." },
  setup: { type: "string", description: "worker-start: setup policy run|skip|inherit; automations-create/automations-edit: --setup run|skip|inherit." },
  keepOpen: { type: "boolean", description: "worker-start: keep terminal open." },
  timeoutMs: { type: "number", description: "worker-start: timeout ms; worker-wait: max wait (cap 300000; same as maxWaitMs, timeoutMs accepted); ask/check/terminal-wait: blocking-wait window in ms (capped at 600000; the spawn gets a +30s grace); browser-wait: --timeout <ms>; computer-wait: --timeout <ms> (CLI default 10000, at most 120000, timeout fails with wait_timeout); plugin-dev-request: worker request timeout ms (default 30000, integer 1-120000). Waiting actions can block the tool call up to ~10.5 minutes \u2014 pass a smaller timeoutMs when you need the turn back sooner." },
  dispatchId: { type: "string", description: "worker-*: Orca dispatch id." },
  source: { type: "string", description: "worker-read: auto|transcript|terminal; automations-trigger-options: slack|github|linear; bot-tools-add: required URL or command for the personal MCP tool; plugin-catalog-add: required owner/repo or git URL catalog source; plugin-install: required publisher.id, owner/repo[@ref], git URL, page URL, or local directory source." },
  cursor: { type: "string", description: "worker-read: opaque cursor; automations-runs/artifacts-list: cursor from a previous page." },
  limit: { type: "number", description: "worker-read: max rows; slack-read/slack-find: message/result cap; automations-runs: max rows per page; network: positive integer captured-request cap." },
  question: { type: "string", description: "gate-create: question text." },
  options: { type: "array", items: { type: "string" }, description: "gate-create: answer options." },
  gateId: { type: "string", description: "gate-resolve: gate id." },
  command: { type: "string", description: "terminal-create: command to run in the new terminal; emulator-exec: device shell command (required); serve-service-install: optional --command <path>; exec: required non-empty agent-browser command passed as one --command argument (requires confirm:true)." },
  resolution: { type: "string", description: "gate-resolve: resolution text." },
  maxWaitMs: { type: "number", description: "worker-wait: max wait in ms (default 60000, capped at 300000); timeoutMs is an accepted alias." },
  pollMs: { type: "number", description: "worker-wait: poll interval in ms (default 2000, min 250)." },
  kind: { type: "string", description: "ledger-list: filter by entry kind; repo-add/project-setup-existing-folder: git|folder (defaults to git). Full ledger set: run-created|task-created|worker-started|task-updated|gate-created|gate-resolved|mail-sent|mail-replied|mail-checked|asked|prompt-denied|dispatched|orchestration-reset|agent-launched|agent-messaged|worktree-created|worktree-removed|worker-kept-open|worker-abandoned|terminal-closed|terminal-input|file-diff-opened|worker-stopped|worker-released|run-bound|terminal-created|prompt-approved|project-imported|repo-added|terminal-renamed|chat-renamed|host-name-set|pane-renamed|terminal-split|terminal-switched|reference-added|reference-removed|plugin-types-generated|plugin-shot-captured|worktree-activated|worktree-metadata-set|agent-hooks-enabled|agent-hooks-disabled|file-opened|file-changed-opened|project-setup-cloned|project-setup-created|project-setup-deleted|project-setup-updated|repo-hidden|repo-unhidden|repo-base-ref-set|repo-visibility-set|linear-issue-created|linear-issue-saved|linear-status-set|linear-priority-set|linear-priority-cleared|linear-assignee-set|linear-assignee-cleared|linear-label-set|linear-label-added|linear-label-removed|linear-due-date-set|linear-due-date-cleared|linear-estimate-set|linear-estimate-cleared|linear-attached|linear-comment-added|linear-comment-edited|linear-comment-deleted|linear-relation-added|linear-relation-removed|jira-assignee-set|jira-assignee-cleared|jira-comment-added|jira-issue-created|jira-label-added|jira-label-removed|jira-label-set|jira-priority-cleared|jira-priority-set|jira-status-set|mail-archived|mail-drafted|mail-labeled|mail-marked-read|gmail-sent|google-bot-set|google-default-set|calendar-event-created|calendar-event-updated|calendar-event-deleted|calendar-invite-responded|drive-folder-created|drive-file-moved|drive-file-shared|doc-replaced|doc-commented|sheet-written|sheet-upserted|slack-attached|slack-canvas-created|slack-message-deleted|slack-message-edited|slack-channel-joined|slack-list-created|slack-pin-toggled|slack-posted|slack-react-toggled|slack-schedule-cancelled|emulator-attached|emulator-button-pressed|emulator-command-executed|emulator-gesture-performed|emulator-apk-installed|emulator-killed|emulator-app-launched|emulator-permission-set|emulator-rotated|emulator-shutdown|emulator-tapped|emulator-text-typed|browser-clicked|browser-dblclicked|browser-checked|browser-unchecked|browser-filled|browser-cleared|browser-text-typed|browser-text-inserted|browser-key-pressed|browser-hovered|browser-focused|browser-highlighted|browser-option-selected|browser-select-all|browser-dragged|browser-scrolled|browser-scrolled-into-view|browser-navigated-back|browser-navigated-forward|browser-navigated|browser-file-downloaded|browser-files-uploaded|browser-viewport-set|browser-device-set|browser-media-set|browser-offline-set|browser-capture-started|browser-capture-stopped|browser-tab-created|browser-tab-closed|browser-tab-switched|browser-tab-moved|browser-profile-created|browser-profile-cloned|browser-profile-set|browser-default-profile-restored|browser-profile-deleted|browser-mouse-clicked|browser-mouse-pressed|browser-mouse-moved|browser-mouse-released|browser-mouse-wheeled|browser-found-and-acted|browser-dialog-accepted|browser-dialog-dismissed|browser-geolocation-set|browser-extension-reloaded|browser-identity-set|cookies-deleted|cookies-imported|cookies-refreshed|storage-local-cleared|storage-session-cleared|computer-app-launched|computer-clicked|computer-text-typed|computer-hotkey-sent|computer-dragged|computer-scrolled|computer-text-pasted|computer-key-pressed|computer-value-set|computer-secondary-action-performed|serve-identity-reset|serve-restore-resumed|serve-service-uninstalled." },
  // W2105 P1 parameters (flags verified against Orca 1.4.312 --help)
  subject: { type: "string", description: "send: message subject (required)." },
  to: { type: "string", description: "send: recipient run:<id>|dispatch:<id>|bot:<name>|term_<handle>; linear-status/priority/estimate/due-date set: new value (required)." },
  body: { type: "string", description: "send: message body; reply: reply body; docs-create/docs-append: Markdown document body (exactly one of body or bodyFile)." },
  bodyFile: { type: "string", description: "docs-create/docs-append: --body-file <path|-> Markdown document source (exactly one of body or bodyFile)." },
  type: { type: "string", description: "send: message type (e.g. worker_done)." },
  priority: { type: "string", description: "send: priority level; linear create/save-issue: none|low|medium|high|urgent; list-issues: 0-4." },
  threadId: { type: "string", description: "send: thread id." },
  payload: { type: "string", description: "send: JSON payload string." },
  outcome: { type: "string", description: "send: succeeded|failed (typically with --type worker_done)." },
  filesModified: { type: "string", description: "send: comma-separated modified files." },
  reportPath: { type: "string", description: "send: report path." },
  ack: { type: "string", description: "check: acknowledge a delivery id from an older Orca." },
  unread: { type: "boolean", description: "check: unread FIFO batch; worktree-set: mark the worktree unread." },
  peek: { type: "boolean", description: "check: peek without marking read." },
  retryRequest: { type: "string", description: "check: --retry-request <id> \u2014 replay a lost response by its request id (help Usage)." },
  all: { type: "boolean", description: "check: recent messages without marking read; terminal-close: every terminal in the worktree (DESTRUCTIVE); bot-chats: include closed chats; plugin-update: update all installed plugins (exclusive with plugin); skills-install: install all bundled Orca skills." },
  local: { type: "boolean", description: "skills-install: pass --local to install into the current project instead of the global shared skills folder." },
  types: { type: "string", description: "check: comma-separated type filter." },
  wait: { type: "boolean", description: "check/ask: block until a matching message or answer arrives." },
  resume: { type: "string", description: "ask: resume a message id instead of asking a new question." },
  inject: { type: "boolean", description: "dispatch: inject context into the worker." },
  dryRun: { type: "boolean", description: "dispatch: Orca-side --dry-run (records argv, no real dispatch); serve-service-install: pass --dry-run to Orca; skills-install: pass --dry-run to preview the installation plan without writing." },
  returnPreamble: { type: "boolean", description: "dispatch: return the coordinator preamble." },
  preamble: { type: "boolean", description: "dispatch-show: include the coordinator preamble preview." },
  requestId: { type: "string", description: "request-show: mutation request id; agent-wait: request id printed by agent-send." },
  approvalId: { type: "string", description: "deny: approval id from the escalation (CLI --prompt)." },
  reason: { type: "string", description: "deny: why the permission prompt is denied." },
  scope: { type: "string", description: "reset: explicit scope, all|tasks|messages. DESTRUCTIVE: wipes orchestration state in the chosen scope; tab-profile-create: isolated|imported." },
  full: { type: "boolean", description: "run-current: print the full record Orca returned; skills-get: print the full guide with bundled references (exclusive with reference); browser-snapshot: whole tree, resets the delta baseline (exclusive with delta)." },
  project: { type: "string", description: "open: --project <selector> (requires newWindow:true); worktree-create: project id-or-name (alternative to repo); project-setups: filter by project id; project-setup-existing-folder: project id or existing project name (required); automations-create/automations-edit: optional --project target." },
  host: { type: "string", description: "open: optional --host <selector>; project-setups: filter by host; project-setup-existing-folder: target host (local|ssh:<target-id>|runtime:<environment-id>|bare name) (required); automations-create/automations-edit: optional --host target." },
  targetHost: { type: "string", description: "pair-mobile: optional target host selector passed as a positional argument." },
  surface: { type: "string", description: "worktree-create/agent-launch: chat|terminal." },
  activate: { type: "boolean", description: "worktree-create: activate the worktree after create; computer-launch-app: --activate takes the keyboard from the user \u2014 only when the user asked." },
  noParent: { type: "boolean", description: "worktree-create: force no parent lineage for unrelated work (mutually exclusive with parentWorktree \u2014 a hub-level rule, not from the CLI)." },
  parentWorktree: { type: "string", description: "worktree-create: explicit parent selector (active, id:<repo-id>::<path>, folder:<id>, worktree:<id>, \u2026) \u2014 mutually exclusive with noParent (a hub-level rule, not from the CLI)." },
  force: { type: "boolean", description: "worktree-rm: discard uncommitted/untracked work (DESTRUCTIVE); environment-update: pass --force to update even with running terminals; serve: pass --force; skills-install: replace skipped copies where possible after backing them up." },
  yes: { type: "boolean", description: "environment-update: pass --yes for non-interactive update confirmation; requires force:true. environment-recover: pass --yes for non-interactive recovery confirmation; requires acceptChangedState:true. serve: pass --yes for stale-lock reclaim confirmation." },
  acceptChangedState: { type: "boolean", description: "environment-recover: pass --accept-changed-state to allow recovery to discard changed state." },
  deleteBranch: { type: "boolean", description: "worktree-rm: also delete the branch." },
  since: { type: "string", description: "worktree-ps: age filter." },
  agentWait: { type: "boolean", description: "worktree-ps: include agent wait verdicts." },
  terminal: { type: "string", description: "terminal-*/check: runtime terminal handle. REQUIRED for terminal-read/terminal-send/terminal-wait/check (without it the CLI would default to the current worktree's active terminal / the caller's own mailbox)." },
  text: { type: "string", description: "terminal-send: input text; agent-send: message text; slack-post/slack-edit: message text; slack-attach: comment (--text); bot-post: message text (exactly one of text or textFile); bot-reply: reply text; browser-inserttext: --text <text>; browser-wait: --text appears condition; browser-find: --text fill text for the action; browser-dialog-accept: --text prompt reply; computer-type-text/paste-text: --text (required, >8000 rides --text-stdin); computer-wait: --text appears condition." },
  textFile: { type: "string", description: "bot-post: --text-file <path|-> message source (exactly one of text or textFile); bot-reply: --text-file <path|-> reply source." },
  enter: { type: "boolean", description: "terminal-send: append Enter after the text." },
  interrupt: { type: "boolean", description: "terminal-send: send as interrupt-style input." },
  waitSubmit: { type: "number", description: "terminal-send: wait seconds for the prompt to start a turn." },
  waitFor: { type: "string", description: "terminal-wait: exit|tui-idle." },
  screen: { type: "boolean", description: "terminal-read: return the rendered screen instead of accumulated output." },
  // W2185 建议4：tab 在 terminal-close 是布尔（关整个 tab），在 sheets read/write/upsert 是
  // 字符串标签名（--tab <name>）——声明成 oneOf，两分支各自带说明（先例：activity/label/items）。
  tab: { oneOf: [{ type: "boolean", description: "terminal-close: close the whole tab." }, { type: "string", description: "sheets read/write/upsert/append: --tab <name> sheet tab name." }], description: "terminal-close: close the whole tab (boolean); sheets read/write/upsert/append: --tab <name> sheet tab name (string)." },
  state: { type: "string", description: "agent-list: working|blocked|waiting|done; project-setup-create/update: ready|not-set-up|setting-up|error|unsupported; browser-wait: hidden|visible (with selector); browser-set-offline: on|off." },
  sessionId: { type: "string", description: "agent-show/read/send: orca_session_id from agent-list; chat-rename: target chat session id (required with environment); computer-*: --session <id> (exclusive with worktreeSel)." },
  now: { type: "boolean", description: "agent-send: steer the running turn instead of queueing." },
  timeoutSeconds: { type: "number", description: "agent-wait: seconds (default 60, at most 600)." },
  path: { type: "string", description: "file-diff: file path. Note: file-diff OPENS a diff tab in Orca's UI (external effect, ledgered); it returns the tab record, not the diff content. Also required by project-setup-existing-folder/project-setup-clone (destination)/repo-add/browser-download (--path, required); cookie-set: optional cookie path; drive-upload: local file path (required positional); bot-google-setup-answer: setup path (positional, required)." },
  direction: { type: "string", description: "terminal-split: horizontal|vertical; browser-scroll/computer-scroll: up|down|left|right (required)." },
  line: { type: "number", description: "file-open: 1-based line to open." },
  column: { type: "number", description: "file-open: 1-based column (requires line)." },
  focus: { type: "boolean", description: "file-open/file-open-changed: bring the user to the opened tab(s). Only pass when the user asked to be brought over; browser-tab-create/switch: show the tab in its worktree; bot-chats-open: --focus opens the chat focused." },
  mode: { type: "string", description: "file-open-changed: edit|diff|both; browser-identity-set: clean|native (required); bot-google-setup-start: do-it-for-me|guide-here|guide-browser." },
  url: { type: "string", description: "open-url: http:// or https:// URL (required); project-setup-clone: clone URL (required); browser-goto: URL to navigate to; browser-tab-create: page to open; browser-wait: URL contains/glob condition; cookie-get/cookie-delete: optional cookie scope URL." },
  patterns: { type: "string", description: "intercept-enable: optional comma-delimited glob patterns for browser requests." },
  destination: { type: "string", description: "project-setup-clone: parent directory path (required)." },
  folderName: { type: "string", description: "project-setup-clone: folder name for the clone." },
  setupId: { type: "string", description: "project-setup-create: pre-existing setup id; project-setup-delete/project-setup-update: setup id (required, CLI --setup)." },
  worktreeBasePath: { type: "string", description: "project-setup-create/update: base path for worktrees." },
  gitUsername: { type: "string", description: "project-setup-create/update: git username." },
  method: { type: "string", description: "project-setup-create: imported-existing-folder|cloned|provisioned; project-setup-update: legacy-repo|imported-existing-folder|cloned|provisioned; account-add: optional method id." },
  integration: { type: "string", description: "account-add: optional integration id." },
  org: { type: "string", description: "auth-login: optional Orca organization id or name." },
  switch: { type: "boolean", description: "auth-login: optional --switch to switch the host to the selected organization." },
  ref: { type: "string", description: "repo-set-base-ref: base git ref (required); plugin-catalog-add: optional branch ref; plugin-install: optional branch/tag ref." },
  issue: { type: "string", description: 'worktree-set: issue number passed as a string; pass "null" to clear.' },
  pr: { type: "string", description: 'worktree-set: PR number passed as a string; pass "null" to clear; automations-watch-pr: GitHub pull request owner/repo#number (positional, required).' },
  linearIssue: { type: "string", description: 'worktree-set: Linear issue id-or-url; pass "null" to clear.' },
  comment: { type: "string", description: "worktree-set: worktree comment." },
  workspaceStatus: { type: "string", description: "worktree-set: board status id (todo|in-progress|in-review|completed or custom id)." },
  read: { type: "boolean", description: "worktree-set: mark the worktree read." },
  externalWorktreeVisibility: { type: "string", description: "repo-set: show|hide|inherit (inherit clears the override)." },
  browserProfile: { type: "string", description: "repo-set: browser profile id or inherit; browser-tab-create: --profile <id>; browser-tab-profile-clone/set/delete: --profile <id> (required); browser-extension-list: --profile <id>; cookie-import: optional --browser-profile <dir>." },
  profile: { type: "string", description: "tab-profile-set/tab-profile-set-default: --profile <id> (required); cookie-import/cookie-refresh: optional --profile <id> (exclusive with page)." },
  // W2129 B3 Linear parameters (flags verified against the archived 1.4.312 help)
  workspace: { type: "string", description: "linear-*: connected Linear workspace id, or all (where the CLI accepts it); slack-find: --workspace <name>; automations-create/automations-edit: optional --workspace selector." },
  current: { type: "boolean", description: "linear issue/save-issue/attach/comment-add and the *-set/*-clear/label-add/label-remove/relation-add/relation-remove verbs: --current targets the worktree-linked Linear issue instead of passing an issue id (help: not accepted by linear list/create)." },
  issueId: { type: "string", description: "linear-*: issue id/key/URL (positional argument for most linear verbs)." },
  target: { type: "string", description: "open: positional project or workspace selector after --new-window; linear-view-issues/projects/show: issue or project id|url (positional, required); plugin-dev-emit: required non-empty plugin directory or plugin key (positional); plugin-dev-hook: required non-empty plugin directory or plugin key (positional); plugin-dev-request: required plugin directory or plugin key (positional). plugin-dev-unload: required non-empty plugin directory or plugin key (first positional)." },
  toId: { type: "string", description: "linear-assignee-set: --to-id user id." },
  replyTo: { type: "string", description: "linear-comment-add: comment id to reply to." },
  writeId: { type: "string", description: "linear create/attach/comment-add/save-issue: --write-id <uuid> \u2014 retry id from linear_write_unconfirmed (help: those four verbs only)." },
  label: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "tab-profile-create: non-empty profile name; linear-label-* / list-issues / create / jira-label-*: label id or exact name; account-add: optional label name; single string or array of strings (repeatable CLI flag where supported)." },
  answer: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "account-add: repeatable --answer <key=value>; values may contain credentials and are not retained in the hub ledger." },
  filter: { type: "string", description: "linear-list: assigned|created|all|completed|open." },
  depth: { type: "number", description: "linear-issue: children traversal depth; browser-snapshot: limit the tree to n levels." },
  attachments: { type: "boolean", description: "linear-issue: include attachments." },
  relations: { type: "boolean", description: "linear-issue: include issue relations." },
  cycle: { type: "string", description: "linear-list-issues: cycle filter." },
  order: { type: "string", description: "linear-list-issues: createdAt|updatedAt (CLI --order-by)." },
  release: { type: "string", description: "linear-list-issues: release filter." },
  assignee: { type: "string", description: 'linear create/save-issue/list-issues: me|<user>|<userId>; pass the string "null" to clear.' },
  related: { type: "string", description: "linear-relation-add/remove: related issue (required)." },
  commentId: { type: "string", description: "linear-comment-edit/delete: comment id (required)." },
  estimate: { type: "string", description: 'linear-create: estimate passed as a string; save-issue: number as a string, or the string "null" to clear.' },
  dueDate: { type: "string", description: 'linear-create: yyyy-mm-dd; save-issue: yyyy-mm-dd as a string, or the string "null" to clear.' },
  parentCurrent: { type: "boolean", description: "linear-create: use the current linked issue as parent." },
  parentId: { type: "string", description: 'linear-save-issue/list-issues: parent issue id (or the string "null" to clear).' },
  me: { type: "boolean", description: "linear-assignee-set: assign to me." },
  // W2139 B3 Slack/emulator parameters (flags verified against archived help)
  place: { type: "string", description: "slack-attach/canvas/check/list/post/read/scheduled: channel id, name or @person (positional, required)." },
  markdown: { type: "string", description: "slack-canvas: canvas markdown content." },
  join: { type: "boolean", description: "slack-check: join the channel if not a member." },
  message: { type: "string", description: "slack-delete/edit/pin/react: message ref (positional, required)." },
  emoji: { type: "string", description: "slack-react: emoji name (positional, required)." },
  cancel: { type: "string", description: "slack-scheduled: cancel the given scheduled message id (write; requires confirm)." },
  device: { type: "string", description: "emulator-*: device id (optional; defaults to the attached device)." },
  gestureJson: { type: "string", description: "emulator-gesture: gesture JSON (positional, required)." },
  apkPath: { type: "string", description: "emulator-install: APK path (positional, required)." },
  reinstall: { type: "boolean", description: "emulator-install: reinstall over an existing install." },
  packageName: { type: "string", description: "emulator-launch/permissions: package name (positional, required)." },
  activity: { oneOf: [{ type: "boolean", description: "linear-issue: include activity feed." }, { type: "string", description: "emulator-launch: activity name." }], description: "linear-issue: include activity feed (boolean); emulator-launch: activity name (string)." },
  permission: { type: "string", description: "emulator-permissions: permission name (positional, required)." },
  permissionOp: { type: "string", description: "emulator-permissions: grant|revoke (positional, required)." },
  orientation: { type: "string", description: "emulator-rotate: orientation (positional, required)." },
  tapX: { type: "number", description: "emulator-tap: normalized x in 0..1 (positional, required)." },
  tapY: { type: "number", description: "emulator-tap: normalized y in 0..1 (positional, required)." },
  typeText: { type: "string", description: "emulator-type: text to type (positional, required)." },
  team: { type: "string", description: "linear-*: team key or id (team verbs require it)." },
  search: { type: "string", description: "slack-find: --search <words> full-text mode (alternative to positional name)." },
  downloadId: { type: "string", description: "slack-read: --download <file id> (W2141 advice 2)." },
  remove: { type: "boolean", description: "slack-pin/react: remove the pin or reaction (W2131 \u7528\u6CD5\u6CBF\u88AD)." },
  emulator: { type: "string", description: "emulator-shutdown: --emulator <id> specific emulator (optional)." },
  lines: { type: "number", description: "emulator-logcat: number of lines." },
  worktreeSel: { type: "string", description: "emulator-attach/ax/logcat: --worktree selector; browser-*/tab-*: --worktree <selector> (tab-list accepts all)." },
  before: { type: "string", description: "slack-read: read messages before this ref." },
  items: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "slack-list: --item text (repeatable; pass a string or an array)." },
  at: { type: "string", description: "slack-post: schedule for <time>." },
  attachFile: { type: "string", description: "slack-attach: --file path (required)." },
  canvasTitle: { type: "string", description: "slack-canvas: --title (required)." },
  // W2135 B3 Google parameters (flags verified against archived + fresh 1.4.312 help)
  account: { type: "string", description: "account-rm/account-select: required Orca account selector (ID, email, or label); google-connect: optional Google account email; gmail-*/calendar-*/contacts/drive/docs/sheets: connected Google account email (optional)." },
  pageToken: { type: "string", description: "gmail-search/calendar-list/drive-search/list: page token from a previous page." },
  addLabel: { type: "string", description: "gmail-label: --add label to add (one string per call; the CLI flag is repeatable, repeat the call to add more)." },
  removeLabel: { type: "string", description: "gmail-label: --remove label to remove (one string per call; the CLI flag is repeatable, repeat the call to remove more)." },
  download: { type: "boolean", description: "gmail-read/drive-read/slack-read: download the attachment/file instead of reading text (slack-read pairs with downloadId)." },
  out: { type: "string", description: "google-client-export: required output file for the Google OAuth client config; gmail-read --download / drive-read --download / slack-read --download: output path (optional); plugin-shot: --out <file.png>." },
  from: { type: "string", description: "calendar-list/suggest-time: from <day|time> window start; browser-drag: --from <ref|selector> (required); cookie-import: --from <family> (required)." },
  calendarId: { type: "string", description: "calendar-list/get/create/update/delete/respond: --calendar <id|name>." },
  allDay: { type: "boolean", description: "calendar-create/update: all-day event." },
  tz: { type: "string", description: "calendar-create/update: IANA time zone." },
  with: { type: "string", description: "calendar-create/update: attendee email; calendar-suggest-time: required attendee." },
  where: { type: "string", description: "calendar-create/update: location text." },
  repeat: { type: "string", description: "calendar-create: RRULE repeat rule." },
  meet: { type: "boolean", description: "calendar-create: attach a Google Meet link." },
  noNotify: { type: "boolean", description: "calendar-create/update/delete: suppress notifications." },
  series: { type: "boolean", description: "calendar-delete/respond: apply to the whole series." },
  duration: { type: "string", description: "calendar-create: --duration <30m>; suggest-time: required duration." },
  hours: { type: "string", description: "calendar-suggest-time: working hours like 09:00-17:00." },
  in: { type: "string", description: "drive-search: --in <folder>; drive-mkdir: --in <folder>." },
  folder: { type: "string", description: "drive-list: folder (positional, required); drive-move: target folder (positional); docs-create: --folder <folder> destination; drive-upload: --folder <folder> destination." },
  convert: { type: "boolean", description: "drive-upload: --convert converts the uploaded file to a Google Workspace format." },
  file: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "google-client-import: Google OAuth client config file (credential; positional, required); drive-read/move/share: Drive file (positional, required); bot-import-plan: --file <plan.json> (required); bot-import-done: --file <done.json> (required); bot-reply: --file <path> attachment (repeatable; pass a string or an array); artifacts-share/artifacts-update/artifacts-unshare: HTML/Markdown file (positional, required)." },
  apiUrl: { type: "string", description: "artifacts-share/artifacts-update/artifacts-delete/artifacts-unshare: --api-url <url> (optional)." },
  confirmDestructive: { type: "boolean", description: "account-rm/environment-rm/host-rm/auth-logout/google-disconnect/artifacts-delete/artifacts-unshare/cookie-delete/storage-local-clear/storage-session-clear/automations-remove/bot-tools-rm/plugin-catalog-rm/plugin-uninstall/plugin-system-off: required second confirmation for the destructive operation." },
  revoke: { type: "boolean", description: "google-disconnect: pass --revoke to revoke Google authorization as part of disconnecting the account." },
  role: { type: "string", description: "drive-share: reader|commenter|writer." },
  values: { type: "string", description: "sheets-write/upsert/append: cell values as JSON (long payloads ride --values-file stdin); append requires exactly one of values or valuesFile; bot-google-setup-answer: non-empty comma-separated answer values (--values, required)." },
  valuesFile: { type: "string", description: "sheets-append: --values-file <path|-> JSON values source (exactly one of values or valuesFile)." },
  formulas: { type: "boolean", description: "sheets-write/upsert/append: treat values starting with = as formulas." },
  doc: { type: "string", description: "docs-read/append/replace/comment: doc id or URL (positional, required)." },
  suggest: { type: "boolean", description: "docs-replace: edit as suggestions instead of direct edits." },
  matchCase: { type: "boolean", description: "docs-replace: match case exactly." },
  // W2185 建议4：on 在 google-bot 是布尔开关（true 发 --on / false 发 --off），在
  // docs-comment 是字符串锚点（--on "<exact quote>"）——声明成 oneOf（先例：activity）。
  on: { oneOf: [{ type: "boolean", description: "google-bot: --on switch (true sends --on, false sends --off)." }, { type: "string", description: `docs-comment: --on "<exact quote>" anchor; worker-start: --on <saved-environment> server selector (can't combine with --item; boolean refused); send: --on <server> (exclusive with --on-client/--environment; boolean refused).` }], description: `google-bot: --on switch (boolean, use with off/accounts); docs-comment: --on "<exact quote>" anchor (string); worker-start: --on <saved-environment> (string, can't combine with --item); send: --on <server> (string, exclusive with --on-client and --environment). Booleans other than google-bot's switch are refused.` },
  accounts: { type: "string", description: "google-bot: --accounts <email,email...>." },
  services: { type: "string", description: "google-connect/bot-google-setup-set: optional comma-separated Google services (gmail,calendar,files)." },
  response: { type: "string", description: "calendar-respond: accept|decline|maybe (positional, required)." },
  start: { type: "string", description: "calendar-create/update: --start <time|day> (required for create)." },
  end: { type: "string", description: "calendar-create/update: --end <time|day>." },
  oldText: { type: "string", description: "docs-replace: exact old text (positional pair with newText)." },
  newText: { type: "string", description: "docs-replace: replacement text (positional pair with oldText)." },
  // W2137: 13 keys the google handlers read but the table omitted (blocker fix)
  offset: { type: "number", description: "gmail-read/docs-read/drive-read: read offset (text mode)." },
  replyAll: { type: "boolean", description: "gmail-draft: reply to all recipients of the source message." },
  forward: { type: "string", description: "gmail-draft: forward the given gmail:msg id." },
  draft: { type: "string", description: "gmail-draft: edit/send the given gmail:draft id." },
  cc: { type: "string", description: "gmail-draft: cc recipient email." },
  bcc: { type: "string", description: "gmail-draft: bcc recipient email." },
  attachment: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "gmail-draft: --attach file path (repeatable; pass a string or an array)." },
  check: { type: "boolean", description: "google-status: --check verifies each service; plugin-dev-watch: optional --check runs plugin checks before watching." },
  calendars: { type: "boolean", description: "calendar-list: --calendars lists calendar ids instead of events." },
  without: { type: "string", description: "calendar-update: --without attendee email to remove." },
  range: { type: "string", description: "sheets-read/write: A1 range (write requires it)." },
  choice: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "bot-reply: --choice <label> button (repeatable; pass a string or an array)." },
  react: { type: "string", description: "bot-reply: --react <emoji> reaction response." },
  cardFile: { type: "string", description: "bot-reply: --card-file <path|-> JSON card source." },
  card: { type: "string", description: "bot-google-setup-answer: optional --card <...> selector." },
  leaveThread: { type: "boolean", description: "bot-reply: --leave-thread stops waking the bot in the current thread." },
  bot: { type: "string", description: "open: --bot <name> (requires newWindow:true); google-bot: bot name (positional, required); automations-trigger-options/bot-chats/bot-tools/bot-chats-open/bot-post/bot-tools-connect/bot-tools-add/bot-tools-rm: --bot <name>; automations-watch-pr: required --bot <name>; automations-create: optional --bot <name>; bot-set: required --bot <name>." },
  hook: { type: "string", description: "bot-composio-events: required Composio hook id (--hook <hook id>); plugin-dev-hook: required non-empty hook name (positional)." },
  trigger: { type: "string", description: "bot-composio-events: required Composio trigger slug (--trigger <TRIGGER_SLUG>); automations-create: optional --trigger <preset|cron|rrule>; automations-edit: optional --trigger <preset|cron|rrule|none>." },
  config: { type: "string", description: "bot-composio-events: optional --config <json>; must be valid JSON." },
  sheet: { type: "string", description: "sheets-read/write/upsert/append: sheet id or URL (positional, required)." },
  comments: { type: "boolean", description: "linear-issue: include comments." },
  children: { type: "boolean", description: "linear-issue: include child issues." },
  delegate: { type: "string", description: 'linear-list-issues: delegate filter \u2014 <user|me>; pass the string "null" to clear.' },
  createdAt: { type: "string", description: "linear-list-issues: created-at <datetime|duration> filter." },
  updatedAt: { type: "string", description: "linear-list-issues: updated-at <datetime|duration> filter." },
  includeArchived: { type: "boolean", description: "linear-list-issues: include archived issues." },
  // W2131 C: Jira parameters
  site: { type: "string", description: "jira-*: site id (optional; defaults to the connected site)." },
  key: { type: "string", description: "storage-local-get/storage-local-set: required localStorage key selector (not recorded in the ledger); linear-connect: required Linear API key sent via stdin; speech-openai-key-set: required OpenAI key sent via stdin and never retained in ledger or returned data; jira-*: issue key (positional, required for most jira verbs); browser-keypress: --key <name> (required); computer-hotkey: --key <key-combo>; computer-press-key: --key <key> (both required)." },
  user: { type: "string", description: "set-credentials: required --user value for a browser page login." },
  pass: { type: "string", description: "set-credentials: required --pass value; excluded from ledger input and CLI error text." },
  fieldsJson: { type: "string", description: "jira-create: --fields-json raw JSON for custom fields." },
  userField: { type: "string", description: "jira-create: --user-field key=value (one string per call; the CLI flag is repeatable, repeat the call for more)." },
  jql: { type: "string", description: "jira-search: JQL query (positional, required)." },
  pairs: { type: "string", description: "docs-replace: --pairs-file <path> JSON old/new pairs list file (alternative to oldText/newText)." },
  staged: { type: "boolean", description: "file-diff: staged changes." },
  // W2107: keys the handlers read but the table omitted (additionalProperties:false refused them at the schema layer)
  messageId: { type: "string", description: "reply: message id to reply to (required)." },
  terminalState: { type: "string", description: "worker-list: active|reclaimable|retained|release_pending|release_unknown|released." },
  includeRemote: { type: "boolean", description: "worker-list: include connected-server worker observations." },
  prompt: { type: "string", description: "worktree-create/agent-launch: prompt text; automations-watch-pr/automations-edit: optional --prompt <text>; automations-create: required --prompt <text>." },
  runHooks: { type: "boolean", description: "worktree-rm: run archive hooks before removal." },
  lineCursor: { type: "number", description: "terminal-read: line cursor from a previous read (returns only new output). Distinct from the worker-read opaque string cursor." },
  confirm: { type: "boolean", description: "account-add: required before starting an agent account sign-in and writing credentials; environment-add: required before saving a remote Orca runtime environment from a pairing code; environment-rm: required before removing a saved Orca runtime environment (also requires confirmDestructive:true); host-rm: required before removing a saved SSH target (also requires confirmDestructive:true); environment-update: required before updating a managed Orca server version (may restart terminals with force); google-disconnect: required before removing a Google sign-in (also requires confirmDestructive:true); open-url: required for this ledgered GUI action; intercept-enable: required before pausing matching browser requests (network interception write); set-headers: required before setting extra browser HTTP headers (credential-adjacent write); cookie-get: required before reading browser cookies (sensitive credential read); storage-local-get: required before reading one localStorage value (sensitive credential read; the value is not returned); storage-local-set: required before writing one localStorage value (credential write); storage-local-clear: required before clearing all localStorage for the page (also requires confirmDestructive:true); storage-session-clear: required before clearing all sessionStorage for the page (also requires confirmDestructive:true); cookie-set: required before writing a browser cookie (credential write); cookie-import: required before importing site cookies into an Orca profile (credential write); plugin-types/plugin-shot/tab-profile-create/tab-profile-set-default: required for these ledgered writes; plugin-dev-inspect: required to open the plugin DevTools window; plugin-open: required to open a plugin panel or file in its editor; plugin-check: required before rendering plugin panels and running plugin code unsandboxed with full user access; plugin-test: required before running plugin tests unsandboxed with full user access; plugin-dev-emit: required before firing a test event at a development plugin worker and open panels (runs plugin code); plugin-dev-hook: required before running a hook through a development plugin worker (runs plugin code); plugin-dev-load: required before loading a development plugin folder into Orca (runs arbitrary plugin code); plugin-dev-reload: required before reloading development plugins (runs plugin code); plugin-dev-request: required before calling a development plugin worker handler (runs plugin code); bot-chats-open: required to open a bot chat tab; bot-composio-events: required to enable a Composio trigger and store its signing secret; bot-tools-connect: required to start a bot MCP tool login/connection flow; bot-tools-add: required before adding a personal MCP tool from a URL or command (supply-chain + persistent entry); bot-tools-rm: required before removing an MCP tool from a bot (also requires confirmDestructive:true); plugin-catalog-add: required before adding a plugin catalog source (supply-chain source change; needs --approve fingerprint); plugin-catalog-rm: required before removing a plugin catalog source (destructive supply-chain change; also requires confirmDestructive:true); bot-google-setup-step/bot-google-setup-answer/bot-google-setup-fail: required to record or end a Google setup action; automations-watch-pr: required for the persistent one-shot PR watcher; automations-edit: required before changing an existing Orca automation; automations-remove: required before deleting an Orca automation and its run history (also requires confirmDestructive:true); automations-run: required before starting an automation run immediately (may cause external side effects); automations-cancel-run: required before marking a running automation run as failed (runtime state change); bot-set: required before changing a bot defaults for future chats and automations; claude-teams: required before starting Claude Code Agent Teams in the current Orca terminal, which spawns agents and native splits; exec: required before running an arbitrary agent-browser command that bypasses the action whitelist; eval: required before evaluating arbitrary JavaScript in the browser page context (security-sensitive); artifacts-update: required before overwriting an already-shared artifact; artifacts-unshare: required before removing an artifact share; host-name: required when setting name (including empty string reset); chat-rename: required for this reversible chat-tab rename; reset: explicit second confirmation REQUIRED for every scope (the CLI wipes orchestration state globally); terminal-close: required with worktree+all; worktree-rm: required with force. plugin-dev-unload: required before removing a development folder from Orca (runtime state change); plugin-dev-watch: required before loading a plugin folder and streaming logs/reloads until stopped (long-running execution); plugin-disable: required before disabling a plugin and pausing its created automations (runtime state change); plugin-enable: required before enabling a plugin (code needs --approve fingerprint; may start persistent workers); plugin-install: required before installing plugin code from a catalog, Git repo, page URL, or folder (supply-chain code install); plugin-uninstall: required before uninstalling a plugin (destructive; also requires confirmDestructive:true); plugin-update: required before updating one or all installed plugins (new code/access, supply-chain risk); plugin-system-on: required before enabling previously approved plugin workers for the Orca host; plugin-system-off: required before stopping every plugin and pausing its plugin automations (destructive; also requires confirmDestructive:true). skills-install: required before installing bundled Orca skills into shared and agent skills folders (writes code/skills), including dry-run and name-listing requests." },
  claudeArgs: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "claude-teams: optional Claude Code argument string (passed as one argument) or an array of non-empty argument strings." },
  query: { type: "string", description: "agent-context: substring filter over command/summary/usage; matching entries return full fields; computer-get-app-state: --query <text> case-insensitive element filter." },
  detail: { type: "boolean", description: "agent-context: MUST be used together with query \u2014 returns only the matching entries with full fields (the whole schema document is ~462KB in 1.4.312 and is never returned wholesale)." },
  // W2145 B3 read-only parameters (flags verified against archived help)
  automationId: { type: "string", description: "automations-show: automation id (positional, required); automations-runs: --id filter; automations-edit/automations-remove/automations-run/automations-cancel-run: automation id (positional, required)." },
  run: { type: "string", description: "automations-cancel-run: required run id passed as --run." },
  topic: { type: "string", description: "skills-get: skill guide topic (positional, required)." },
  reference: { type: "string", description: "skills-get: --reference <name> print one bundled reference (exclusive with full)." },
  references: { type: "boolean", description: "skills-get: --references list the bundled reference names for a topic. Options-line only \u2014 the help Usage line is [--full | --reference <name>]; independent of both (no exclusivity stated, so none enforced)." },
  skill: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "skills-share: installed skill discovery id or unambiguous name; pass a string or an array for repeated --skill selectors (required); skills-install: optional bundled skill name or array of non-empty names, emitted as repeated --skill selectors; omit skill and all to list installable names." },
  bundleName: { type: "string", description: "skills-share: --bundle-name <name> for the published skill bundle (required)." },
  releaseNotes: { type: "string", description: "skills-share: optional --release-notes <text> for the published skill bundle." },
  // W2147 B4 browser parameters (flags verified against archived help)
  what: { type: "string", description: "browser-get: --what <property> (text, html, value, url, title, count, box); browser-is: --what <state> (visible, enabled, checked)." },
  element: { type: "string", description: "browser-*: --element <ref|selector> \u2014 element ref from snapshot (e.g. @e3) or CSS selector; exclusive with selector." },
  selector: { type: "string", description: "browser-*: --selector <css|xpath> CSS selector or xpath=//... (alias for --element; exclusive with it); browser-highlight: --selector <ref|css> (required); browser-download: --selector <ref> (required); browser-snapshot/wait: element/page condition." },
  value: { type: "string", description: "browser-fill: --value <text> to fill; browser-select: --value <value> option (both required); browser-find: --value <text> search text (required); cookie-set: required cookie value (credential); storage-local-set: required localStorage value (credential; omitted from returned data and ledger input)." },
  domain: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "cookie-set/cookie-delete: optional --domain <domain>; cookie-import: one or more repeated --domain <site> selectors." },
  secure: { type: "boolean", description: "cookie-set: optional --secure." },
  httpOnly: { type: "boolean", description: "cookie-set: optional --httpOnly." },
  sameSite: { type: "string", description: "cookie-set: optional --sameSite <s>." },
  expires: { type: "number", description: "cookie-set: optional --expires <epoch>." },
  input: { type: "string", description: "browser-type: --input <text> (required; no stdin form \u2014 long text rides argv)." },
  amount: { type: "number", description: "browser-scroll: --amount <pixels>." },
  width: { type: "number", description: "browser-viewport: --width <w> (with height, or reset:true); plugin-shot: positive integer --width <px>." },
  height: { type: "number", description: "browser-viewport: --height <h> (with width, or reset:true); plugin-shot: positive integer --height <px>." },
  scale: { type: "number", description: "browser-viewport: --scale <n>." },
  mobile: { type: "boolean", description: "browser-viewport: --mobile; pair: --mobile." },
  relay: { type: "boolean", description: "pair: --relay (requires mobile:true)." },
  address: { type: "string", description: "pair: --address <host>." },
  grantDesktopControl: { type: "boolean", description: "pair/serve: --grant-desktop-control." },
  port: { type: "number", description: "serve/serve-service-install: optional --port, an integer from 1 to 65535." },
  bind: { type: "string", description: "serve/serve-service-install: optional --bind <ip>." },
  pairingAddress: { type: "string", description: "serve/serve-service-install: optional --pairing-address <host>." },
  allowPublic: { type: "boolean", description: "serve/serve-service-install: pass --allow-public; mutually exclusive with refusePublic." },
  refusePublic: { type: "boolean", description: "serve/serve-service-install: pass --refuse-public; mutually exclusive with allowPublic." },
  mobilePairing: { type: "boolean", description: "serve: pass --mobile-pairing." },
  noPairing: { type: "boolean", description: "serve: pass --no-pairing." },
  projectRoot: { type: "string", description: "serve: optional --project-root <path>." },
  recipeJson: { type: "boolean", description: "serve: pass --recipe-json." },
  supervise: { type: "boolean", description: "serve: pass --supervise." },
  reclaimStaleLock: { type: "boolean", description: "serve: pass --reclaim-stale-lock." },
  dataRoot: { type: "string", description: "serve: optional --data-root <dir>." },
  rotate: { type: "boolean", description: "pair: --rotate." },
  reset: { type: "boolean", description: "browser-viewport: --reset restores the default viewport (exclusive with width/height); browser-identity-set: --reset with mode." },
  colorScheme: { type: "string", description: "browser-set-media: --color-scheme dark|light." },
  reducedMotion: { type: "string", description: "browser-set-media: --reduced-motion reduce|no-preference." },
  index: { type: "number", description: "browser-tab-close: --index <n>; browser-tab-switch: --index <n> (exactly one of index/page)." },
  tabId: { type: "string", description: "browser-tab-move: --tab <id> workspace tab id (required)." },
  back: { type: "boolean", description: "browser-tab-move: --back returns the tab to its workspace window (one of newWindow/window/back)." },
  window: { oneOf: [{ type: "string" }, { type: "boolean" }], description: "browser-tab-move: --window <key|prefix|title> (one of newWindow/window/back); plugin-shot: boolean --window selector." },
  newWindow: { type: "boolean", description: "open: --new-window opens another Orca window; only valid with target, project, worktree, or bot selectors; browser-tab-move: --new-window (one of newWindow/window/back)." },
  page: { type: "string", description: "reload: optional --page <id>; eval/exec: optional non-empty --page <id>; browser-*/tab-*: --page <id> stable browser page id from tab list (tab-show requires it; tab-switch alternative to index); bot-google-setup-start: optional --page <id>; cookie-import/cookie-refresh: optional --page <id> (exclusive with profile)." },
  includeChanged: { type: "boolean", description: "cookie-refresh: optional --include-changed." },
  newApp: { type: "boolean", description: "bot-google-setup-start: --new-app creates a new Google Cloud app during setup." },
  files: { type: "string", description: "browser-upload: --files <path,...> comma-separated (required)." },
  interactive: { type: "boolean", description: "browser-snapshot: only interactive elements (buttons, inputs, links)." },
  compact: { type: "boolean", description: "browser-snapshot: drop empty structural nodes." },
  urls: { oneOf: [{ type: "boolean" }, { type: "string" }, { type: "array", items: { type: "string" } }], description: "browser-snapshot: include link URLs; reference-add/reference-remove: one or more URL values (string or string array)." },
  delta: { type: "boolean", description: "browser-snapshot: only what changed since the last delta snapshot (exclusive with full)." },
  format: { type: "string", description: "browser-screenshot/full-screenshot: --format png|jpeg." },
  ifChanged: { type: "boolean", description: "browser-screenshot: skip saving when the page looks the same as the last capture." },
  annotate: { type: "boolean", description: "browser-screenshot: label interactive elements; label [N] is ref @eN." },
  load: { type: "string", description: "browser-wait: --load load|domcontentloaded|networkidle." },
  split: { type: "string", description: "browser-tab-create: --split right|left|down|up." },
  headless: { type: "boolean", description: "browser-tab-create: open in the host's own headless browser." },
  showProfile: { type: "boolean", description: "browser-tab-list: --show-profile include the profile column." },
  expectUrl: { type: "string", description: "reload: --expect-url <url> must be an absolute http(s) URL; eval/browser writes: --expect-url <url> \u2014 fail before acting unless the page is at this exact absolute URL." },
  // W2152 B4-2 browser second-batch parameters (flags verified against archived help)
  profileLabel: { type: "string", description: "browser-tab-profile-create: --label <name> (required)." },
  profileScope: { type: "string", description: "browser-tab-profile-create: --scope isolated|imported." },
  x: { type: "number", description: "browser-mouse-click/move: --x <n> viewport CSS pixels (required); mouse-down/up: optional pair with y; computer-click/scroll: --x <x> (exclusive with elementIndex)." },
  y: { type: "number", description: "browser-mouse-click/move: --y <n> viewport CSS pixels (required); mouse-down/up: optional pair with x; computer-click/scroll: --y <y> (exclusive with elementIndex)." },
  button: { type: "string", description: "browser-mouse-click: left|right|middle; browser-mouse-down/up: left|right|middle|back|forward; computer-click: --mouse-button left|right|middle." },
  dy: { type: "number", description: "browser-mouse-wheel: --dy <n> (required)." },
  dx: { type: "number", description: "browser-mouse-wheel: --dx <n>." },
  locator: { type: "string", description: "browser-find: --locator <type> (required; help states no enum \u2014 passed through)." },
  findAction: { type: "string", description: "browser-find: --action <action> (required; help states no enum \u2014 passed through)." },
  latitude: { type: "number", description: "browser-geolocation: --latitude <lat> (required)." },
  longitude: { type: "number", description: "browser-geolocation: --longitude <lon> (required)." },
  accuracy: { type: "number", description: "browser-geolocation: --accuracy <n>." },
  extensionId: { type: "string", description: "browser-extension-reload: <extension-id> positional (exactly one of extensionId/path)." },
  // W2154 B4-3 computer parameters (flags verified against archived help)
  app: { type: "string", description: "computer-*: --app <name|bundle|pid:N> (required almost everywhere); launch-app: positional name or bundle id only \u2014 path form refused at the tool surface (arbitrary-executable launch stays out of the toolset)." },
  windowId: { type: "string", description: "computer-*: --window-id <id> (exclusive with windowIndex)." },
  windowIndex: { type: "number", description: "computer-*: --window-index <n> (exclusive with windowId)." },
  elementIndex: { type: "number", description: "computer-get-app-state/click/type-text/set-value/perform-secondary-action/scroll: --element-index <n> from get-app-state; click/scroll: exclusive with x/y." },
  maxElements: { type: "number", description: "computer-get-app-state: --max-elements <n> tree walk cap." },
  restoreWindow: { type: "boolean", description: `computer get-app-state/writes: --restore-window brings the target window forward and uses foreground input \u2014 takes over the user's screen (help: "ask the user first"); get-app-state refuses it without confirm:true, writes are already confirm-gated.` },
  noScreenshot: { type: "boolean", description: "computer get-app-state/writes: --no-screenshot skip the capture." },
  screenshotFormat: { type: "string", description: "computer get-app-state/writes: --screenshot-format png|jpeg." },
  screenshotScale: { type: "number", description: "computer get-app-state/writes: --screenshot-scale <n> (1 drops Retina detail)." },
  screenshotMaxEdge: { type: "number", description: "computer get-app-state/writes: --screenshot-max-edge <px>." },
  clickCount: { type: "number", description: "computer-click: --click-count <n>." },
  modifiers: { type: "string", description: "computer-click: --modifiers <modifier-chord>." },
  fullTree: { type: "boolean", description: "computer writes: --full-tree include the whole accessibility tree in the receipt." },
  fromElementIndex: { type: "number", description: "computer-drag: --from-element-index <n> (element form, with toElementIndex)." },
  toElementIndex: { type: "number", description: "computer-drag: --to-element-index <n> (element form, with fromElementIndex)." },
  fromX: { type: "number", description: "computer-drag: --from-x <x> (coordinate form, with fromY/toX/toY)." },
  fromY: { type: "number", description: "computer-drag: --from-y <y> (coordinate form)." },
  toX: { type: "number", description: "computer-drag: --to-x <x> (coordinate form)." },
  toY: { type: "number", description: "computer-drag: --to-y <y> (coordinate form)." },
  pages: { type: "number", description: "computer-scroll: --pages <n>." },
  enabled: { type: "string", description: "computer-wait: --enabled <text> \u2014 hold once the element contains the text and none containing it is disabled (exclusive with text/windowTitle)." },
  windowTitle: { type: "string", description: "computer-wait: --window-title <text> (exclusive with text/enabled)." },
  // W2260 B1：本地纯读批次的六个新参数键（逐一对照 archived 1.4.312 help）。
  pairingCode: { type: "string", description: "environment-add: required --pairing-code payload for saving a remote runtime environment (not a remote target selector); diagnostics-memory/mcp-list/terminal-daemon-status/terminal-daemon-restart/cookie-sources/cookie-get/clipboard-read/storage-local-get/storage-local-set/storage-local-clear/storage-session-clear/cookie-set/cookie-delete/cookie-import/intercept-enable/intercept-list/set-headers/ports/host-name/reference-add/reference-remove/plugin-shot/bot-post/bot-reply/bot-composio-events/bot-tools-connect/bot-tools-add/bot-tools-rm/plugin-catalog-add/plugin-catalog-rm/plugin-check/plugin-test/plugin-dev-emit/plugin-dev-hook/plugin-dev-load/plugin-dev-reload/plugin-dev-request/plugin-dev-watch/plugin-install/plugin-uninstall/plugin-update/bot-google-setup-start/bot-google-setup-step/bot-google-setup-answer/bot-google-setup-fail/google-connect/google-disconnect/google-client-export/docs-create/docs-append/sheets-create/sheets-append/drive-upload/skills-share/auth-login/auth-logout/pair-revoke/automations-edit/automations-remove/automations-run/automations-cancel-run/bot-set/eval/exec: run against a remote Orca server using an orca://pair?... code; automations-edit/automations-remove/automations-run/automations-cancel-run/bot-set/bot-tools-rm/plugin-catalog-add/plugin-catalog-rm/plugin-check/plugin-test/plugin-dev-emit/plugin-dev-hook/plugin-dev-load/plugin-dev-reload/plugin-dev-request/plugin-dev-watch/plugin-install/plugin-uninstall/plugin-update/plugin-disable/eval/exec omit pairing codes from their ledger inputs. plugin-dev-unload: optional remote --pairing-code selector; omitted from ledger inputs; plugin-enable: remote --pairing-code selector; omitted from ledger inputs; plugin-install: remote --pairing-code selector; omitted from ledger inputs; plugin-uninstall: remote --pairing-code selector; omitted from ledger inputs; plugin-update: remote --pairing-code selector; omitted from ledger inputs; plugin-system-on: remote --pairing-code selector; omitted from ledger inputs; plugin-system-off: remote --pairing-code selector; omitted from ledger inputs. skills-install: optional non-empty remote --pairing-code selector, omitted from ledger inputs." },
  environment: { type: "string", description: "remote targeting: diagnostics-memory/mcp-list/terminal-daemon-status/terminal-daemon-restart/cookie-sources/cookie-get/clipboard-read/storage-local-get/storage-local-set/storage-local-clear/storage-session-clear/cookie-set/cookie-delete/cookie-import/intercept-enable/intercept-list/set-headers/ports/host-name/reference-add/reference-remove/plugin-shot/bot-post/bot-reply/bot-composio-events/bot-tools-connect/bot-tools-add/bot-tools-rm/plugin-catalog-add/plugin-catalog-rm/plugin-check/plugin-test/plugin-dev-emit/plugin-dev-hook/plugin-dev-load/plugin-dev-reload/plugin-dev-request/plugin-dev-watch/plugin-install/plugin-uninstall/plugin-update/bot-google-setup-start/bot-google-setup-step/bot-google-setup-answer/bot-google-setup-fail/google-connect/google-disconnect/google-client-export/docs-create/docs-append/sheets-create/sheets-append/drive-upload/skills-share/auth-login/auth-logout/pair-revoke/automations-edit/automations-remove/automations-run/automations-cancel-run/bot-set/eval/exec --environment <selector> (id or name, relayed-wsl:, or local); environment-show: --environment <selector> is the REQUIRED environment to show (different semantics, same flag); environment-rm: --environment <selector> is the REQUIRED saved environment to remove (not remote targeting); environment-update: --environment <selector> is the REQUIRED managed environment to update (not remote targeting). plugin-dev-unload/plugin-dev-watch/plugin-disable: optional remote --environment selector; included in ledger inputs when defined; plugin-enable: optional remote --environment selector; included in ledger inputs when defined; plugin-install: optional remote --environment selector; included in ledger inputs when defined; plugin-uninstall: optional remote --environment selector; included in ledger inputs when defined; plugin-update: optional remote --environment selector; included in ledger inputs when defined; plugin-system-on: optional remote --environment selector; included in ledger inputs when defined; plugin-system-off: optional remote --environment selector; included in ledger inputs when defined. skills-install: optional non-empty remote --environment selector, included in ledger inputs when defined." },
  referenceSite: { type: "string", description: "reference-add: --reference-site <id>." },
  keys: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "reference-remove: one or more Jira keys to pass as repeated --key flags (string or string array)." },
  recipeId: { type: "string", description: "vm-recipe-doctor: <recipe-id> (positional, required)." },
  repoPath: { type: "string", description: "vm-recipe-doctor: --repo-path <path>." },
  includeWsl: { type: "boolean", description: "host-list: --include-wsl asks paired desktops for their WSL hosts." },
  profileId: { type: "string", description: "profile-state-exports/profile-state-rollback: --profile-id <id>." },
  repair: { type: "boolean", description: "profile-state-rollback: --repair (one rollback mode)." },
  backup: { type: "string", description: "profile-state-rollback: --backup <id> (one rollback mode)." },
  revision: { type: "string", description: "profile-state-rollback: --revision <revision> (one rollback mode)." },
  currentJson: { type: "boolean", description: "profile-state-rollback: --current-json (one rollback mode)." },
  currentSqlite: { type: "boolean", description: "profile-state-rollback: --current-sqlite (one rollback mode)." },
  latestJson: { type: "boolean", description: "profile-state-rollback: --latest-json (one rollback mode)." },
  headers: { type: "string", description: "set-headers: required JSON string for extra browser HTTP headers; values are omitted from returned data, events, and ledger input." },
  item: { type: "number", minimum: 1, description: "worker-start/send: --item <n> (integer \u2265 1) \u2014 worker-start links the worker to a bot item (can't combine with --on); send targets the chat owning the item (requires --to bot:<name> or dispatch:<id>; exclusive with --chat). automations-edit validates it and keeps it in the ledger; the edit CLI has no --item flag." },
  retryOf: { type: "string", description: "worker-start: --retry-of <dispatch_id> retries a failed Dispatch; needs --task (help Notes)." },
  error: { type: "string", description: "bot-google-setup-fail: non-empty error explanation (required)." },
  step: { type: "string", description: "bot-google-setup-need-user: Google setup step to hand to the user (required); bot-google-setup-step: account|project|apis|branding|links|publish|client|connect." },
  note: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "bot-google-setup-need-user: non-empty instruction for the setup step (required); bot-google-setup-step: optional non-empty status note; task-update: --note <text> passive worker progress note (\u2264500 chars, active workers only, omit --id; exclusive with --status); bot-reply: --note <path:line:text> line note (repeatable; pass a string or an array)." },
  chat: { type: "string", description: "send: --chat <id|new> \u2014 with --to bot:<name>; new starts a chat and needs --type handoff or question; bot-chats-open: required positional chat id." },
  onClient: { type: "string", description: "send: --on-client <computer> \u2014 mail a bot on a paired computer (exclusive with --on)." },
  for: { type: "string", description: "send: --for <message_id> \u2014 with --to dispatch:<id>, link the worker to a question it is answering (refuses --on/--on-client); automations-watch-pr: optional --for <length> deadline, exclusive with by." },
  runsIn: { type: "string", description: "automations-watch-pr: optional --runs-in new|chat|chat:<id>; automations-create/automations-edit: optional --runs-in new|chat|chat:<id>." },
  resultsTo: { type: "string", description: "automations-watch-pr: optional --results-to chat|thread|owner|none|channel:<channel>; automations-create/automations-edit: optional --results-to destination." },
  dir: { type: "string", description: "plugin-release-entry: <dir> positional (REQUIRED) \u2014 folder holding orca-plugin.json/orca-catalog.json whose release entry is printed; plugin-types: <dir> positional (REQUIRED) \u2014 local plugin folder to generate TypeScript definitions for; plugin-create: <dir> positional (REQUIRED) \u2014 new or empty authorized directory for the scaffold; plugin-check: optional positional plugin folder to check (non-empty when provided); plugin-test: optional positional plugin folder whose tests run unsandboxed (non-empty when provided); plugin-dev-load: required non-empty plugin folder to load as a development plugin; plugin-dev-reload: optional non-empty positional development plugin folder to reload; plugin-dev-watch: required non-empty plugin folder to watch." },
  shot: { type: "string", description: "plugin-dev-watch: optional --shot <out-dir> output directory for screenshots." },
  shotPanel: { type: "string", description: "plugin-dev-watch: optional --shot-panel <id> panel selector used with --shot." },
  id: { type: "string", description: "plugin-create: optional --id <id>; artifacts-delete: shared artifact id (positional, required); pair-revoke: device or access-link ID from pair-devices (positional, required)." },
  publisher: { type: "string", description: "plugin-create: optional --publisher <name>." },
  template: { type: "string", description: "plugin-create: required template from its supported list; bot-create: optional template id." },
  plugin: { type: "string", description: "plugin-restart/plugin-logs/plugin-disable/plugin-enable/plugin-uninstall: <plugin-key> positional (required); plugin-update: <plugin-key> positional (exclusive with all:true); plugin-shot: <plugin-key|dir> positional (required); plugin-dev-inspect/plugin-open: <plugin-key> positional (required)." },
  panel: { type: "string", description: "plugin-shot: --panel <id> selector (exclusive with editor, statusBar, and window); plugin-open: optional --panel <id> selector (exclusive with editor); plugin-dev-request: optional --panel <id> selector." },
  editor: { type: "string", description: "plugin-shot: --editor <file> selector (exclusive with panel, statusBar, and window); plugin-open: optional --editor <file> selector (exclusive with panel)." },
  statusBar: { type: "boolean", description: "plugin-shot: --status-bar selector (exclusive with panel, editor, and window)." },
  theme: { type: "string", enum: ["light", "dark"], description: "plugin-shot: --theme light|dark." },
  act: { type: "string", description: "plugin-shot: --act <json> (exclusive with scenario)." },
  inPlace: { type: "boolean", description: "plugin-shot: --in-place; only valid with act." },
  scenario: { type: "string", description: "plugin-shot: --scenario <name> (exclusive with act)." },
  fresh: { type: "boolean", description: "search: --fresh \u2014 rebuild index before searching." },
  sort: { type: "string", description: "search: --sort relevance|newest (default relevance)." },
  debug: { type: "boolean", description: "search: --debug \u2014 verbose search diagnostics." },
  schedule: { type: "string", description: "automations-create/automations-edit: optional --schedule <preset|cron|rrule> alias for trigger." },
  time: { type: "string", description: "automations-create/automations-edit: optional --time <HH:MM>." },
  day: { type: "number", description: "automations-create/automations-edit: optional --day integer from 0 to 6." },
  timezone: { type: "string", description: "automations-create/automations-edit: optional IANA --timezone." },
  events: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "automations-create/automations-edit: event rules passed as repeated --on values (string or string array); automations-edit also accepts none to clear." },
  once: { type: "boolean", description: "automations-create/automations-edit: pass --once for a one-time bot reminder or event wait." },
  provider: { type: "string", description: "automations-create/automations-edit: optional --provider <agent>; create requires provider or bot." },
  extraAgentArgs: { type: "string", description: "automations-create/automations-edit: optional --extra-agent-args=<args> passed as one token; an empty string clears it on edit." },
  precheck: { type: "string", description: "automations-create/automations-edit: optional --precheck command; empty is not accepted." },
  precheckTimeout: { type: "number", description: "automations-create/automations-edit: optional --precheck-timeout integer in seconds, at least 1." },
  projectHostSetup: { type: "string", description: "automations-create/automations-edit: optional --project-host-setup id." },
  sourceContext: { type: "string", description: "automations-create/automations-edit: optional --source-context JSON text." },
  workspaceMode: { type: "string", description: "automations-create/automations-edit: optional --workspace-mode existing|new-per-run." },
  enable: { type: "boolean", description: "automations-create/automations-edit: pass --enabled." },
  disable: { type: "boolean", description: "automations-create/automations-edit: pass --disabled." },
  reuseSession: { type: "boolean", description: "automations-create/automations-edit: pass --reuse-session." },
  freshSession: { type: "boolean", description: "automations-create/automations-edit: pass --fresh-session." },
  missedRunGraceMinutes: { type: "number", description: "automations-create/automations-edit: optional --missed-run-grace-minutes integer >= 0." },
  event: { type: "string", description: "plugin-dev-emit: required non-empty event name (positional)." },
  data: { type: "string", description: "plugin-dev-emit: optional --data <json>; must be a valid JSON string and is forwarded unchanged; plugin-dev-hook: required --data <json>, must be valid JSON and is forwarded unchanged; plugin-dev-request: optional --data <json>, must be a valid JSON string and is forwarded unchanged." }
};
var SKILLS_UPDATE_PARAMETER_DESCRIPTIONS = {
  skill: " skills-update: optional installed skill name or array of non-empty names, emitted as repeated --skill selectors; omit skill and all to list updatable names.",
  all: " skills-update: update all installed Orca skills.",
  agent: " skills-update: optional non-empty comma-separated agent target names.",
  local: " skills-update: pass --local to update into the current project instead of the global shared skills folder.",
  force: " skills-update: pass --force to request forced updates.",
  dryRun: " skills-update: pass --dry-run to preview the update plan without writing.",
  pairingCode: " skills-update: optional non-empty remote --pairing-code selector, omitted from ledger inputs.",
  environment: " skills-update: optional non-empty remote --environment selector, included in ledger inputs when defined.",
  confirm: " skills-update: required before updating installed Orca skills to this build (changes future model behavior/execution), including dry-run and name-listing requests."
};
for (const [key, addition] of Object.entries(SKILLS_UPDATE_PARAMETER_DESCRIPTIONS)) {
  const definition = ORCA_HUB_PARAMETERS[key];
  definition.description += addition;
}
var ORCA_HUB_PARAMETER_SCHEMA = (() => {
  const properties = {};
  const required = [];
  for (const [name2, definition] of Object.entries(ORCA_HUB_PARAMETERS)) {
    const { required: isRequired, ...schema } = definition;
    properties[name2] = schema;
    if (isRequired === true) required.push(name2);
  }
  return { type: "object", properties, required, additionalProperties: false };
})();
var ORCA_HUB_OUTPUT_SCHEMA = { type: "object" };

// src/tools-actions.ts
var HUB_ACTIONS2 = [
  "status",
  "open",
  "open-url",
  "pdf",
  "reload",
  "run-create",
  "run-show",
  "run-list",
  "run-use",
  "task-create",
  "task-list",
  "task-update",
  "worker-start",
  "worker-show",
  "worker-read",
  "worker-stop",
  "worker-release",
  "worker-wait",
  "run-bindings",
  "ledger-list",
  "gate-create",
  "gate-resolve",
  "gate-list",
  "inbox",
  "terminal-list",
  "terminal-create",
  // W2105 P1 expansion (each verb verified against Orca 1.4.312 --help)
  "run-current",
  "send",
  "check",
  "ask",
  "reply",
  "deny",
  "dispatch",
  "dispatch-show",
  "brief",
  "worker-list",
  "worker-keep-open",
  "worker-abandon",
  "request-show",
  "reset",
  "worktree-list",
  "worktree-create",
  "worktree-show",
  "worktree-rm",
  "worktree-ps",
  "terminal-read",
  "terminal-send",
  "terminal-wait",
  "terminal-close",
  "agent-installed",
  "agent-models",
  "agent-launch",
  "agent-list",
  "agent-show",
  "agent-read",
  "agent-send",
  "agent-wait",
  "file-diff",
  "agent-context",
  // W2333 方案 A：结果回流账本的只读出口（纯账本动作，不 spawn CLI）。
  "return-pending",
  "return-rebind",
  // W2125 P1 (verbs verified against Orca 1.4.312 --help)
  "approve",
  "project-list",
  "project-setups",
  "project-setup-existing-folder",
  "repo-add",
  "repo-list",
  "repo-show",
  // W2127 B2 (verbs verified against the archived 1.4.312 help in w2123-orca-full-cli)
  "terminal-show",
  "terminal-rename",
  // W2400 T2 pilot: reversible chat-tab rename, explicitly confirmed by the caller.
  "chat-rename",
  "terminal-set-pane-title",
  "terminal-split",
  "terminal-switch",
  "worktree-activate",
  "worktree-current",
  "worktree-set",
  "agent-hooks-on",
  "agent-hooks-off",
  "agent-hooks-prepare-codex",
  "agent-hooks-status",
  "file-open",
  "file-open-changed",
  "project-setup-clone",
  "project-setup-create",
  "project-setup-delete",
  "project-setup-update",
  "repo-hide",
  "repo-unhide",
  "repo-search-refs",
  "repo-set-base-ref",
  "repo-set",
  // W2129 B3: Linear integration (34 CLI commands; connect receives its key via stdin).
  "linear-issue",
  "linear-list",
  "linear-list-issues",
  "linear-search",
  "linear-project-list",
  "linear-team-list",
  "linear-team-labels",
  "linear-team-members",
  "linear-team-states",
  "linear-view-list",
  "linear-view-issues",
  "linear-view-projects",
  "linear-view-show",
  "linear-create",
  "linear-save-issue",
  "linear-status-set",
  "linear-priority-set",
  "linear-priority-clear",
  "linear-assignee-set",
  "linear-assignee-clear",
  "linear-label-set",
  "linear-label-add",
  "linear-label-remove",
  "linear-due-date-set",
  "linear-due-date-clear",
  "linear-estimate-set",
  "linear-estimate-clear",
  "linear-attach",
  "linear-comment-add",
  "linear-comment-edit",
  "linear-comment-delete",
  "linear-relation-add",
  "linear-relation-remove",
  "linear-connect",
  // W2131 C: Jira integration (21 CLI commands; jira connection is a read-only probe)
  "jira-issue",
  "jira-comment-list",
  "jira-comment-add",
  "jira-assignee-list",
  "jira-assignee-set",
  "jira-assignee-clear",
  "jira-list",
  "jira-connection",
  "jira-create",
  "jira-label-add",
  "jira-label-rm",
  "jira-label-set",
  "jira-priority-clear",
  "jira-priority-list",
  "jira-priority-set",
  "jira-project-fields",
  "jira-project-list",
  "jira-project-types",
  "jira-search",
  "jira-status-list",
  "jira-status-set",
  // W2135 B3: Google family (34 CLI commands; google connect/client-export/
  // client-import/disconnect skipped — credential/OAuth paths)
  "gmail-archive",
  "gmail-draft",
  "gmail-label",
  "gmail-mark-read",
  "gmail-read",
  "gmail-search",
  "gmail-send",
  "google-bot",
  "google-default",
  "google-status",
  "google-connect",
  "google-disconnect",
  "google-client-export",
  "google-client-import",
  "calendar-list",
  "calendar-get",
  "calendar-create",
  "calendar-update",
  "calendar-delete",
  "calendar-respond",
  "calendar-suggest-time",
  "contacts-find",
  "drive-search",
  "drive-list",
  "drive-read",
  "drive-mkdir",
  "drive-move",
  "drive-share",
  "docs-read",
  "docs-replace",
  "docs-comment",
  "sheets-read",
  "sheets-write",
  "sheets-upsert",
  // W2139 B3: Slack (12) + emulator (16) — W2141 blocker: these were in the tool
  // description and had branch cases but were missing from HUB_ACTIONS, so the
  // host schema enum rejected every call.
  "slack-attach",
  "slack-canvas",
  "slack-check",
  "slack-delete",
  "slack-edit",
  "slack-find",
  "slack-list",
  "slack-pin",
  "slack-post",
  "slack-react",
  "slack-read",
  "slack-scheduled",
  "emulator-attach",
  "emulator-ax",
  "emulator-button",
  "emulator-devices",
  "emulator-exec",
  "emulator-gesture",
  "emulator-install",
  "emulator-kill",
  "emulator-launch",
  "emulator-list",
  "emulator-logcat",
  "emulator-permissions",
  "emulator-rotate",
  "emulator-shutdown",
  "emulator-tap",
  "emulator-type",
  // W2145 B3: read-only surface (bot/automations/artifacts/account/auth/skills —
  // flags verified against the archived 1.4.312 help). automations watch-pr is
  // not wired: its help says it creates a one-shot automation (server-side
  // effect), not a pure read — it stays with the write-batch design.
  "account-add",
  "account-rm",
  "account-select",
  "account-list",
  "auth-login",
  "auth-status",
  "auth-logout",
  "artifacts-list",
  "artifacts-share",
  "artifacts-update",
  "artifacts-delete",
  "artifacts-unshare",
  "automations-list",
  "automations-runs",
  "automations-show",
  "automations-trigger-options",
  "automations-watch-pr",
  "bot-asks",
  "bot-chats",
  "bot-chats-open",
  "bot-connectors",
  "bot-list",
  "bot-tools",
  "skills-get",
  "skills-installed",
  "skills-list",
  "skills-share",
  // W2147 B4: top-level browser automation (43 commands — reads 11 + writes 32).
  // Security-sensitive paths not wired: eval/exec, storage
  // read/write/clear, network + intercept, wait --fn (page-context JS). Cookie-get
  // and cookie-set are separately confirm-gated sensitive operations; cookie-delete requires two confirmations.
  "browser-get",
  "browser-is",
  "browser-snapshot",
  "browser-screenshot",
  "browser-full-screenshot",
  "browser-console",
  "browser-wait",
  "browser-tab-list",
  "browser-tab-current",
  "browser-tab-show",
  "browser-tab-annotations",
  "browser-click",
  "browser-dblclick",
  "browser-check",
  "browser-uncheck",
  "browser-fill",
  "browser-clear",
  "browser-type",
  "browser-inserttext",
  "browser-keypress",
  "browser-hover",
  "browser-focus",
  "browser-highlight",
  "browser-select",
  "browser-select-all",
  "browser-drag",
  "browser-scroll",
  "browser-scrollintoview",
  "browser-back",
  "browser-forward",
  "browser-goto",
  "browser-download",
  "browser-upload",
  "browser-viewport",
  "browser-set-device",
  "browser-set-media",
  "browser-set-offline",
  "browser-capture-start",
  "browser-capture-stop",
  "browser-tab-create",
  "browser-tab-close",
  "browser-tab-switch",
  "browser-tab-move",
  // W2152 B4-2: browser second batch (20 — tab-profile 7, mouse 5, find, dialog 2,
  // geolocation, extension 2, identity 2). Security-sensitive paths stay unwired.
  "browser-tab-profile-list",
  "browser-tab-profile-show",
  "browser-tab-profile-create",
  "browser-tab-profile-clone",
  "browser-tab-profile-set",
  "browser-tab-profile-use-default",
  "browser-tab-profile-delete",
  "browser-mouse-click",
  "browser-mouse-down",
  "browser-mouse-move",
  "browser-mouse-up",
  "browser-mouse-wheel",
  "browser-find",
  "browser-dialog-accept",
  "browser-dialog-dismiss",
  "browser-geolocation",
  "browser-extension-list",
  "browser-extension-reload",
  "browser-identity-get",
  "browser-identity-set",
  // W2511 T3C-2: explicitly confirm-gated interception-enable exception.
  "intercept-enable",
  // W2511 T3C-2: explicitly double-confirm-gated interception-disable exception.
  "intercept-disable",
  // W2511 T3C-2: explicitly confirm-gated sensitive interception-list read.
  "intercept-list",
  // W2511 T3C-2: explicitly confirm-gated sensitive captured-network read.
  "network",
  // W2511 T3C-2: confirm-gated credential-adjacent browser header write.
  "set-headers",
  // W2154 B4-3: computer automation (16 actions; --allow-system-shortcut trimmed, see adapter).
  "computer-capabilities",
  "computer-list-apps",
  "computer-list-windows",
  "computer-get-app-state",
  "computer-wait",
  "computer-launch-app",
  "computer-click",
  "computer-type-text",
  "computer-paste-text",
  "computer-hotkey",
  "computer-press-key",
  "computer-set-value",
  "computer-perform-secondary-action",
  "computer-drag",
  "computer-scroll",
  "computer-permissions",
  // W2260 B1：本地纯读第一批（12 条；W2253 分档方案 §3/B1 表，全部无 confirm、不读秘密）。
  // vm-recipe-doctor 禁 --provision/--connect（不声明键，守卫显式拒绝）；cookie-sources 只列
  // 浏览器/profile 来源；environment-list 的 CLI 自身拒 --environment/--pairing-code（无其他
  // 宿主可答），本侧同样不声明、guard 拒绝=与 CLI fail-closed 对齐。
  "window-list",
  // W2436 T2 batch 2: confirmed GUI action, adjacent to the window selector.
  "window-focus",
  "diagnostics-memory",
  "mcp-list",
  "vm-recipe-doctor",
  "terminal-daemon-status",
  "terminal-daemon-restart",
  "cookie-sources",
  "cookie-get",
  "storage-local-get",
  "storage-session-get",
  "storage-session-set",
  "storage-local-set",
  "storage-local-clear",
  "storage-session-clear",
  "cookie-set",
  "cookie-delete",
  "cookie-import",
  "cookie-refresh",
  "ports",
  "host-list",
  "host-rm",
  "host-name",
  "serve",
  "serve-service-status",
  "serve-service-install",
  "serve-service-uninstall",
  "serve-reset-identity",
  "serve-restore-resume",
  "environment-list",
  "environment-show",
  "environment-add",
  "environment-rm",
  "environment-forget",
  "environment-rollback",
  "environment-stop",
  "environment-cancel-stop",
  "environment-update",
  "environment-recover",
  "profile-state-exports",
  "profile-state-rollback",
  "vm-env-doctor",
  "tab-profile-list",
  "tab-profile-show",
  "tab-profile-create",
  "tab-profile-set",
  "tab-profile-set-default",
  "tab-profile-use-default",
  "pair-devices",
  "pair-mobile",
  "pair-revoke",
  "pair",
  "search",
  "environment-status",
  "workspace-cleanup-preview",
  "workspace-cleanup-report",
  "workspace-cleanup-run",
  "reference-find",
  "reference-list",
  "reference-add",
  "reference-remove",
  "clipboard-write",
  "clipboard-read",
  "plugin-list",
  "plugin-logs",
  "plugin-restart",
  "plugin-inspect",
  "plugin-validate",
  "plugin-catalog-list",
  "plugin-release-entry",
  "plugin-types",
  "plugin-dev-inspect",
  "plugin-open",
  "plugin-shot",
  "plugin-create",
  "speech-openai-key-status",
  "speech-openai-key-set",
  "set-credentials",
  "speech-openai-key-clear",
  "bot-import-sources",
  "bot-import-read",
  "bot-import-plan",
  "bot-import-done",
  "bot-google-setup-show",
  "bot-google-setup-start",
  "bot-google-setup-step",
  "bot-google-setup-set",
  "bot-google-setup-answer",
  "bot-google-setup-need-user",
  "bot-google-setup-done",
  "bot-google-setup-fail",
  "bot-composio-setup",
  "bot-composio-events",
  "bot-tools-connect",
  "bot-create",
  "bot-post",
  "bot-reply",
  "docs-create",
  "docs-append",
  "sheets-create",
  "sheets-append",
  "drive-upload",
  "automations-create",
  "automations-edit",
  "automations-remove",
  "automations-run",
  "automations-cancel-run",
  "bot-set",
  "bot-tools-add",
  "bot-tools-rm",
  "claude-teams",
  "eval",
  "exec",
  "plugin-catalog-add",
  "plugin-catalog-rm",
  "plugin-check",
  "plugin-test",
  "plugin-dev-emit",
  "plugin-dev-hook",
  "plugin-dev-load",
  "plugin-dev-reload",
  "plugin-dev-request",
  "plugin-dev-unload",
  "plugin-dev-watch",
  "plugin-disable",
  "plugin-enable",
  "plugin-install",
  "plugin-uninstall",
  "plugin-update",
  "plugin-system-on",
  "plugin-system-off",
  "skills-install",
  "skills-update"
  // W2335 B2 T1 余量
];
var DESCRIPTION = [
  "W2436 T2: open starts Orca only when none is open unless newWindow:true opens another window; without --new-window it never takes the foreground. Pass confirm:true for this GUI state change.",
  "W2436 T2: open-url opens an http:// or https:// URL in the paired client; pass confirm:true for this ledgered GUI state change.",
  "W2436 T2: pdf saves the active browser tab as a PDF file; without --worktree it saves the current tab; pass confirm:true for this ledgered write, with optional --worktree and --page selectors.",
  "W2436 T2 batch 2: reload refreshes the active browser tab and may replay page scripts or requests; pass confirm:true for this ledgered action, with optional --worktree, --expect-url, and --page selectors.",
  "W2436 T2 batch 2: window-focus activates an Orca desktop window and may interrupt the user; pass confirm:true for this ledgered GUI action.",
  "Full ledger set addendum: page-reloaded.",
  "Full ledger set addendum: window-focused.",
  "Full ledger set addendum: plugin-dev-inspected.",
  "Full ledger set addendum: plugin-opened.",
  "W2511 T3C-2: plugin-logs reads a plugin's recent log lines (sensitive read; log lines may contain secrets); pass confirm:true with a required plugin key and optional remote targeting. Log lines are returned to the confirmed caller, while ledger and event data retain only plugin/environment selectors. Ledger kind: plugin-logs-read.",
  "W2524 T3B: plugin-restart restarts a plugin worker (runtime state change); pass confirm:true with a required plugin key and optional pairingCode/environment remote selectors. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-restarted.",
  "Full ledger set addendum: plugin-restarted.",
  "W2524 T3B: pair-mobile asks the Orca desktop app to show the mobile pairing QR for a host; pass confirm:true with optional targetHost and remote targeting. Ledger kind: pairing-offer-created.",
  "W2524 T3B: serve starts the long-running local Orca runtime server in detached mode and opens a listening endpoint; pass confirm:true. It accepts server, pairing, project-root, supervision, and stale-lock flags, with no remote target flags. Ledger kind: serve-started.",
  "Full ledger set addendum: serve-started.",
  "W2511 T3C: google-client-export writes the Google OAuth client config file (credential-adjacent write); pass confirm:true with required out and optional remote targeting. The returned data and ledger omit the exported credentials. Ledger kind: google-client-exported.",
  "Full ledger set addendum: google-client-exported.",
  "W2511 T3C: google-client-import loads a Google OAuth client config file (credential write); pass confirm:true with required file and optional remote targeting. The returned data and ledger omit imported credentials. Ledger kind: google-client-imported.",
  "Full ledger set addendum: google-client-imported.",
  "W2511 T3C: cookie-get is the explicit confirm-gated exception for browser cookie reads (sensitive credential read); pass confirm:true with optional url, worktree, and remote targeting selectors. The result is returned to the caller, while event and ledger inputs contain only selectors. Ledger kind: cookies-read.",
  "W2511 T3C-2: intercept-list lists held browser requests (sensitive read; may contain auth headers); pass confirm:true with optional worktree and remote targeting selectors. Returned data is redacted, and ledger inputs contain only worktree/environment selectors. Ledger kind: intercept-listed. Full ledger set addendum: intercept-listed.",
  "W2511 T3C-2: set-headers writes extra HTTP headers for the browser (credential-adjacent write); pass confirm:true with required JSON headers and optional worktree and remote targeting. Header values and remote pairing codes are omitted from returned data, events, and ledger inputs; ledger input records only hasHeaders and non-secret selectors. Ledger kind: browser-headers-set.",
  "Full ledger set addendum: browser-headers-set.",
  "W2511 T3C: cookie-set stores a browser cookie (credential write); pass confirm:true with required name and value and optional domain, path, secure, httpOnly, sameSite, expires, worktree, and remote targeting. The cookie value and remote pairing code are omitted from returned data, events, and ledger inputs. Ledger kind: cookies-set.",
  "W2511 T3C: cookie-delete removes a browser cookie (destructive credential write); pass confirm:true and confirmDestructive:true with required name and optional domain, url, worktree, and remote targeting. The response is sanitized; ledger inputs contain only cookie selectors, never pairing codes. Ledger kind: cookies-deleted.",
  "W2511 T3C: cookie-import imports site cookies from another browser into an Orca profile (credential write); pass confirm:true with required from and one or more domains, optional browserProfile and either page or profile, worktree, and remote targeting. Returned data and ledger inputs omit cookie values and pairing codes. Ledger kind: cookies-imported.",
  "W2511 T3C: cookie-refresh refreshes imported login cookies (credential write); pass confirm:true with optional page or profile, includeChanged, worktree, and remote targeting. Returned data and ledger inputs omit cookie values and pairing codes. Ledger kind: cookies-refreshed.",
  "W2511 T3C: storage-local-get reads one localStorage entry; pass confirm:true with required key and optional worktree and remote targeting. The returned value and key selector are omitted from returned data and ledger input; pairing codes are omitted from ledger input. Ledger kind: storage-local-read.",
  "W2511 T3C: storage-session-get reads one sessionStorage entry (sensitive credential read); pass confirm:true with required key and optional worktree and remote targeting. Returned data is redacted and ledger inputs omit the key and pairing code, retaining only worktree/environment selectors. Ledger kind: storage-session-read.",
  "W2511 T3C-2: storage-session-set writes one sessionStorage entry (credential write); pass confirm:true with required key and value and optional worktree and remote targeting. The value, key selector, and pairing code are omitted from returned data, events, and ledger input. Ledger kind: storage-session-write.",
  "W2511 T3C: storage-local-set writes one localStorage entry (credential write); pass confirm:true with required key and value and optional worktree and remote targeting. The value, key selector, and pairing code are omitted from returned data, events, and ledger input. Ledger kind: storage-local-write.",
  "W2511 T3C: storage-local-clear wipes all localStorage for the page (destructive credential write); pass confirm:true and confirmDestructive:true, with optional worktree and remote targeting. The result is sanitized and pairing codes are omitted from ledger input. Ledger kind: storage-local-cleared.",
  "W2511 T3C-2: storage-session-clear wipes all sessionStorage for the page (destructive credential write); pass confirm:true and confirmDestructive:true, with optional worktree and remote targeting. The result is sanitized and pairing codes are omitted from ledger input. Ledger kind: storage-session-cleared.",
  "Full ledger set addendum: cookies-set.",
  "Full ledger set addendum: storage-session-read.",
  "Full ledger set addendum: storage-session-write.",
  "Full ledger set addendum: cookies-deleted.",
  "Full ledger set addendum: cookies-imported.",
  "Full ledger set addendum: cookies-refreshed.",
  "Full ledger set addendum: storage-local-read.",
  "Full ledger set addendum: storage-local-write.",
  "Full ledger set addendum: storage-local-cleared.",
  "W2511 T3C: google-connect signs a Google account in on this computer (external auth write); pass confirm:true with optional services, account, and remote targeting. Ledger kind: google-connected.",
  "Full ledger set addendum: google-connected.",
  "W2511 T3C update: linear-connect is now offered; it stores a Linear API key on this Orca host (credential write). Pass confirm:true with required key and optional remote targeting. The key is sent via stdin and omitted from argv, returned data, errors, and ledger; pairing codes are omitted from the ledger. Ledger kind: linear-connected.",
  "W2511 T3C: speech-openai-key-set stores the OpenAI key for cloud voice dictation (credential write); pass confirm:true with a required key and optional remote targeting. The key is sent via stdin and omitted from argv, returned data, errors, and ledger; pairing codes are omitted from the ledger. Ledger kind: speech-openai-key-set.",
  "Full ledger set addendum: speech-openai-key-set.",
  "W2511 T3C: set-credentials writes browser-page login credentials through Orca set credentials; pass confirm:true with required user and pass and optional worktree and remote targeting. CLI errors are reduced to generic text, and only the user/worktree selectors are recorded. Ledger kind: credentials-set.",
  "Full ledger set addendum: credentials-set.",
  "W2511 T3C: speech-openai-key-clear removes the stored OpenAI dictation key (destructive credential write); pass confirm:true and confirmDestructive:true, with optional --pairing-code and --environment. Pairing codes are omitted from the ledger. Ledger kind: speech-openai-key-cleared.",
  "Full ledger set addendum: speech-openai-key-cleared.",
  "Full ledger set addendum: linear-connected.",
  "W2511 T3C: google-disconnect removes a Google sign-in from this computer (destructive auth write); pass confirm:true and confirmDestructive:true with optional account, revoke, and remote targeting. Pairing codes are omitted from the ledger. Ledger kind: google-disconnected.",
  "Full ledger set addendum: google-disconnected.",
  "W2400 T2: chat-rename renames a chat tab as a reversible write; host-name reads the detected host name without confirmation, or writes a supplied name (including empty string to reset) with confirm:true; pass sessionId when using environment for chat-rename.",
  "W2400 T2 pilot: reference-add adds one or more URLs or Jira keys to a selected worktree; it is a confirmed, ledgered write and accepts remote targeting flags.",
  "W2400 T2 pilot: reference-remove removes URLs or Jira keys from a selected worktree; pass confirm:true for this ledgered reversible write, with optional remote targeting flags.",
  "W2400 T2 pilot: plugin-types writes .orca/types/orca/index.d.ts and .orca/types/tsconfig.json locally; pass confirm:true for this ledgered write; it does not accept remote targeting flags (exit codes: 0 ok, 1 error, 2 plugin_invalid, 3 approval_required).",
  "W2436 T2 batch 2: plugin-dev-inspect opens the selected plugin in a DevTools window; pass confirm:true for this ledgered GUI state change.",
  "W2436 T2 batch 2: plugin-open opens a plugin panel or file in its editor; pass confirm:true for this ledgered GUI state change.",
  "W2400 T2 pilot: plugin-shot captures a plugin view or scenario to a PNG; pass confirm:true for this ledgered write and use remote targeting flags as needed.",
  "W2436 T2 batch 2: plugin-create scaffolds a new plugin directory with an approved template; pass confirm:true for this ledgered write, and keep dir inside an authorized workspace root.",
  "W2436 T2 batch 2: bot-google-setup-need-user hands a Google setup step to the user and writes setup state; pass confirm:true with non-empty step and note. W2491 T3A: bot-google-setup-start starts the Google connection setup flow (external auth write); pass confirm:true with optional mode, page, newApp, and remote targeting flags. Ledger kind: bot-google-setup-started. Full ledger set addendum: bot-google-setup-started. W2491 T3A: bot-google-setup-step records the status of a Google setup step (external auth write); pass confirm:true with an allowed step and status, optional non-empty note, and remote targeting flags. Ledger kind: bot-google-setup-step. Full ledger set addendum: bot-google-setup-step.",
  "W2491 T3A: bot-google-setup-set writes Google setup answers (account/project/services) (external auth write); pass confirm:true with optional non-empty account, accounts, project, services, and page, optional kind work|personal, and remote targeting flags. Ledger kind: bot-google-setup-set. Full ledger set addendum: bot-google-setup-set. W2491 T3A: bot-google-setup-answer records the owner typed answer to a Google setup card (external auth write); pass confirm:true with a non-empty setup path and values, optional card, and remote targeting flags. Ledger kind: bot-google-setup-answered.",
  "W2491 T3A: bot-composio-setup configures a Composio app connection for the bot (external integration write); pass confirm:true with optional app slug and app name, plus remote targeting flags as needed.",
  "W2491 T3A: bot-composio-events enables a Composio trigger and stores its signing secret (external integration write); pass confirm:true with a hook id, trigger slug, optional JSON config, and remote targeting flags as needed.",
  "W2491 T3A: bot-tools-connect starts the login/connection flow for a bot MCP tool (external auth write); pass confirm:true with a tool name, optional finish address and bot name, plus remote targeting flags as needed. Ledger kind: bot-tools-connected.",
  "W2480 B0: bot-create asks Orca to create a bot and presents the owner with an offer card; the bot is created only after the owner accepts, so no confirm:true is required.",
  "W2480 B0: bot-import-plan sends Orca a plan file and presents the owner with a plan card; nothing is written before the owner answers, so no confirm:true is required.",
  "W2480 B0: bot-import-done sends Orca a completed import file and presents the owner with a summary card; no confirm:true is required.",
  "W2491 T3A: bot-google-setup-done completes the Google connection (external auth write); pass confirm:true with optional --pairing-code and --environment. Ledger kind: bot-google-setup-done.",
  "W2491 T3A: bot-google-setup-fail ends the Google setup with a failure (external auth write); pass confirm:true with a non-empty --error and optional --pairing-code and --environment. Ledger kind: bot-google-setup-failed.",
  "W2491 T3A: automations-watch-pr creates a one-shot watcher automation on a GitHub PR (persistent side effect); pass confirm:true with a PR and bot, optional mutually exclusive by/for, prompt, name, agent/model/effort, runs-in/results-to, and remote targeting.",
  "W2491 T3A: bot-post sends a message to the bot owner in their paired chat; pass confirm:true with exactly one of text or textFile, optional bot, and remote targeting flags as needed.",
  "W2491 T3A: bot-reply posts a reply to the external thread that woke the bot; pass confirm:true and at least one of text/textFile, note, file, choice, react, cardFile, or leaveThread, with remote targeting flags as needed.",
  "W2491 T3A: docs-create creates a new Google Doc from Markdown (external write); pass confirm:true with a title and exactly one of body or bodyFile, with optional folder, account, and remote targeting flags.",
  "W2491 T3A: docs-append appends Markdown to an existing Google Doc (external write); pass confirm:true with a doc and exactly one of body or bodyFile, with optional account and remote targeting flags.",
  "W2491 T3A: sheets-create creates a new Google Sheet (external write); pass confirm:true with a title, optional account, and remote targeting flags.",
  "W2491 T3A: sheets-append appends rows to a Google Sheet (external write); pass confirm:true with a sheet and exactly one of values or valuesFile, optional tab, formulas, account, and remote targeting flags.",
  "W2491 T3A: drive-upload uploads a local file to Google Drive (external write); pass confirm:true with a path, optional folder, convert, account, and remote targeting flags.",
  "W2491 T3A: skills-share publishes explicitly selected installed skills as one unlisted share link (external publish); pass confirm:true with one or more skill selectors, a bundleName, optional releaseNotes, and remote targeting flags.",
  "W2491 T3A: artifacts-share uploads and shares an HTML/Markdown artifact as a public link (external publish); pass confirm:true with a file and optional apiUrl; no remote targeting flags.",
  "W2491 T3A: artifacts-update overwrites an already-shared HTML/Markdown artifact (external write); pass confirm:true with a file and optional apiUrl; no remote targeting flags.",
  "W2491 T3A: artifacts-delete permanently deletes a shared artifact (destructive external write); pass confirm:true and confirmDestructive:true with an id and optional apiUrl; no remote targeting flags.",
  "W2491 T3A: artifacts-unshare removes the public share link of an artifact (destructive external write); pass confirm:true and confirmDestructive:true with a file and optional apiUrl; no remote targeting flags.",
  "W2436 T2 batch 2: bot-chats-open opens a bot chat in the chat tab bar; pass confirm:true for this ledgered GUI state change, with a required chat id and optional bot and focus selectors.",
  "Full ledger set addendum: plugin-created.",
  "W2549 T3D: automations-cancel-run marks a running Orca automation run as failed (runtime state change); pass confirm:true with required automationId and run plus optional pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: automation-run-cancelled.",
  "Full ledger set addendum: automation-run-cancelled.",
  "W2549 T3D: bot-set changes a bot's default agent/model/effort for future chats and automations (persistent config); pass confirm:true with required bot and at least one of agent/model/effort plus optional pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: bot-set.",
  "Full ledger set addendum: bot-set.",
  "W2549 T3D: bot-tools-add adds a personal MCP tool to a bot from a URL or command (supply-chain + persistent entry); pass confirm:true with required source and optional name/bot plus pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: bot-tool-added.",
  "Full ledger set addendum: bot-tool-added.",
  "W2549 T3D: bot-tools-rm removes one of a bot's own MCP tools (capability boundary change, destructive); pass confirm:true and confirmDestructive:true with required name, optional bot, and pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: bot-tool-removed.",
  "Full ledger set addendum: bot-tool-removed.",
  "W2549 T3D: claude-teams starts Claude Code Agent Teams from inside the current Orca terminal, spawning agents and native splits; it passes all following claudeArgs through to Claude Code and requires confirm:true. It has no remote targeting flags. Ledger kind: claude-teams-started.",
  "Full ledger set addendum: claude-teams-started.",
  "Full ledger set addendum: bot-google-setup-need-user. Full ledger set addendum: bot-google-setup-answered. Full ledger set addendum: bot-google-setup-done. Full ledger set addendum: bot-google-setup-failed.",
  "Full ledger set addendum: bot-composio-setup.",
  "Full ledger set addendum: bot-composio-events.",
  "Full ledger set addendum: bot-tools-connected.",
  "Full ledger set addendum: bot-chat-opened.",
  "Full ledger set addendum: bot-create-offer.",
  "Full ledger set addendum: bot-import-plan-card.",
  "Full ledger set addendum: bot-import-done-card.",
  "Full ledger set addendum: automation-watch-pr-created.",
  "Full ledger set addendum: bot-posted.",
  "Full ledger set addendum: bot-replied.",
  "Full ledger set addendum: doc-created.",
  "Full ledger set addendum: doc-appended.",
  "Full ledger set addendum: sheet-created.",
  "Full ledger set addendum: sheet-appended.",
  "Full ledger set addendum: drive-uploaded.",
  "Full ledger set addendum: skill-shared.",
  "Full ledger set addendum: artifact-shared.",
  "Full ledger set addendum: artifact-updated.",
  "Full ledger set addendum: artifact-deleted.",
  "Full ledger set addendum: artifact-unshared.",
  "W2511 T3C: account-add starts an Orca agent account sign-in and writes credentials; pass confirm:true with optional agent, label, integration, method, and repeatable answer values. Answer values are excluded from the ledger. Ledger kind: account-added. Full ledger set addendum: account-added.",
  "W2511 T3C: account-rm removes an Orca agent account by agent and account ID, email, or label; pass confirm:true and confirmDestructive:true. It has no remote targeting flags. Only these non-secret selectors are recorded in the ledger. Ledger kind: account-removed. Full ledger set addendum: account-removed.",
  "W2524 T3B: environment-rm removes a saved Orca runtime environment (destructive write); pass confirm:true and confirmDestructive:true with a required environment selector. The selector is passed as --environment, not remote targeting; pairingCode is not accepted. Ledger kind: environment-removed. Full ledger set addendum: environment-removed.",
  "W2524 T3B: host-rm removes a saved SSH target from this Orca host (destructive write); pass confirm:true and confirmDestructive:true with a required --host ssh:<target-id>. It has no remote targeting flags; --environment and --pairing-code are rejected. Ledger kind: host-removed. Full ledger set addendum: host-removed.",
  "W2511 T3C: account-select switches the active Orca agent account by agent and account ID, email, or label; pass confirm:true. It has no remote targeting flags. Only these non-secret selectors are recorded in the ledger. Ledger kind: account-selected. Full ledger set addendum: account-selected.",
  "W2511 T3C: auth-login signs this Orca host in to the Orca account (prints a sign-in link and code); pass confirm:true with optional org, switch, and remote targeting flags. Ledger kind: auth-logged-in. Full ledger set addendum: auth-logged-in.",
  "W2511 T3C: auth-logout signs this Orca host out of the Orca account (destructive auth write); pass confirm:true and confirmDestructive:true with optional remote targeting flags. Ledger kind: auth-logged-out. Full ledger set addendum: auth-logged-out.",
  "W2436 T2 batch 2: tab-profile-create creates a browser session profile; pass confirm:true for this ledgered write, with optional --scope isolated|imported.",
  "W2436 T2 batch 2: tab-profile-set switches a browser tab to another profile (reversible); pass confirm:true and exactly one of --page or --worktree, plus required --profile.",
  "W2480 B0: tab-profile-set-default sets the default browser profile for new tabs (reversible write); pass confirm:true with required --profile.",
  "W2436 T2 batch 2: tab-profile-use-default switches a browser tab back to the default profile (reversible); pass confirm:true with required --page and optional --worktree.",
  "Full ledger set addendum: tab-profile-created.",
  "Full ledger set addendum: tab-profile-set.",
  "Full ledger set addendum: tab-profile-default-set.",
  "Full ledger set addendum: tab-profile-default.",
  "W2524 T3B: computer-permissions opens computer-use permission setup (system permission state change); pass confirm:true with optional id accessibility|screenshots and remote targeting flags. Pairing codes are omitted from ledger inputs. Ledger kind: computer-permission-set. Full ledger set addendum: computer-permission-set.",
  "reference-add and reference-remove accept pairingCode and environment to target a remote Orca server.",
  "Full ledger set addendum: reference-added.",
  "Full ledger set addendum: reference-removed.",
  "Full ledger set addendum: clipboard-written.",
  "Full ledger set addendum: opened.",
  "Full ledger set addendum: url-opened.",
  "Full ledger set addendum: pdf-saved.",
  "reference-remove requires worktree and at least one non-empty urls or keys value; urls are positional and keys become repeated --key flags.",
  "Coordinate multi-agent work through Orca (multi-agent workspace hub). You are the single orchestrator: Orca is the execution hub, never a second bot brain; worker agents may open/update/merge pull requests only after a human says yes (W2319: conventions merged from the former DS Bot plugin system prompt).",
  "Use this tool as the DS Bot chief hub to create runs/tasks, start Codex/Claude/Kimi/DSH workers on isolated Orca worktrees, monitor worker status/output, stop/release workers, and create/resolve decision gates.",
  'Actions: status | run-create | run-show | run-list | run-use | run-bindings | task-create | task-list | task-update | worker-start | worker-show | worker-read | worker-wait | worker-stop | worker-release | gate-create | gate-resolve | gate-list | inbox | ledger-list | terminal-list | terminal-create | run-current | send | check | ask | reply | deny | dispatch | dispatch-show | brief | worker-list | worker-keep-open | worker-abandon | request-show | reset | worktree-list | worktree-create | worktree-show | worktree-rm | worktree-ps | terminal-read | terminal-send | terminal-wait | terminal-close | agent-installed | agent-models | agent-launch | agent-list | agent-show | agent-read | agent-send | agent-wait | file-diff | agent-context | approve | project-list | project-setups | project-setup-existing-folder | repo-add | repo-list | repo-show | terminal-show | terminal-rename | terminal-set-pane-title | terminal-split | terminal-switch | worktree-activate | worktree-current | worktree-set | agent-hooks-on | agent-hooks-off | agent-hooks-prepare-codex | agent-hooks-status | file-open | file-open-changed | project-setup-clone | project-setup-create | project-setup-delete | project-setup-update | repo-hide | repo-unhide | repo-search-refs | repo-set-base-ref | repo-set | linear-issue | linear-list | linear-list-issues | linear-search | linear-project-list | linear-team-list | linear-team-labels | linear-team-members | linear-team-states | linear-view-list | linear-view-issues | linear-view-projects | linear-view-show | linear-create | linear-save-issue | linear-status-set | linear-priority-set | linear-priority-clear | linear-assignee-set | linear-assignee-clear | linear-label-set | linear-label-add | linear-label-remove | linear-due-date-set | linear-due-date-clear | linear-estimate-set | linear-estimate-clear | linear-attach | linear-comment-add | linear-comment-edit | linear-comment-delete | linear-relation-add | linear-relation-remove | jira-issue | jira-comment-list | jira-comment-add | jira-assignee-list | jira-assignee-set | jira-assignee-clear | jira-list | jira-connection | jira-create | jira-label-add | jira-label-rm | jira-label-set | jira-priority-clear | jira-priority-list | jira-priority-set | jira-project-fields | jira-project-list | jira-project-types | jira-search | jira-status-list | jira-status-set | gmail-archive | gmail-draft | gmail-label | gmail-mark-read | gmail-read | gmail-search | gmail-send | google-bot | google-default | google-status | calendar-list | calendar-get | calendar-create | calendar-update | calendar-delete | calendar-respond | calendar-suggest-time | contacts-find | drive-search | drive-list | drive-read | drive-mkdir | drive-move | drive-share | docs-read | docs-replace | docs-comment | sheets-read | sheets-write | sheets-upsert | slack-attach | slack-canvas | slack-check | slack-delete | slack-edit | slack-find | slack-list | slack-pin | slack-post | slack-react | slack-read | slack-scheduled | emulator-attach | emulator-ax | emulator-button | emulator-devices | emulator-exec | emulator-gesture | emulator-install | emulator-kill | emulator-launch | emulator-list | emulator-logcat | emulator-permissions | emulator-rotate | emulator-shutdown | emulator-tap | emulator-type | account-list | auth-status | artifacts-list | automations-list | automations-runs | automations-show | automations-trigger-options | bot-asks | bot-chats | bot-connectors | bot-list | bot-tools | skills-get | skills-installed | skills-list | browser-get | browser-is | browser-snapshot | browser-screenshot | browser-full-screenshot | browser-console | browser-wait | browser-tab-list | browser-tab-current | browser-tab-show | browser-tab-annotations | browser-click | browser-dblclick | browser-check | browser-uncheck | browser-fill | browser-clear | browser-type | browser-inserttext | browser-keypress | browser-hover | browser-focus | browser-highlight | browser-select | browser-select-all | browser-drag | browser-scroll | browser-scrollintoview | browser-back | browser-forward | browser-goto | browser-download | browser-upload | browser-viewport | browser-set-device | browser-set-media | browser-set-offline | browser-capture-start | browser-capture-stop | browser-tab-create | browser-tab-close | browser-tab-switch | browser-tab-move | browser-tab-profile-list | browser-tab-profile-show | browser-tab-profile-create | browser-tab-profile-clone | browser-tab-profile-set | browser-tab-profile-use-default | browser-tab-profile-delete | browser-mouse-click | browser-mouse-down | browser-mouse-move | browser-mouse-up | browser-mouse-wheel | browser-find | browser-dialog-accept | browser-dialog-dismiss | browser-geolocation | browser-extension-list | browser-extension-reload | browser-identity-get | browser-identity-set | window-list | diagnostics-memory | mcp-list | vm-recipe-doctor | terminal-daemon-status | cookie-sources | ports | host-list | serve-service-status | environment-list | environment-show | profile-state-exports. W2335 B2 T1: vm-env-doctor | tab-profile-list | tab-profile-show | pair-devices | search | environment-status | workspace-cleanup-preview | workspace-cleanup-report | reference-find | reference-list | plugin-list | plugin-inspect | plugin-validate | plugin-catalog-list | plugin-release-entry | speech-openai-key-status | bot-import-sources | bot-import-read | bot-google-setup-show. All readonly (B2 T1 \u4F59\u91CF), no confirm, no write. W2333 \u65B9\u6848 A: return-pending (ledger-only, read-only) lists undelivered message returns per run and marks them consumed on read. return-rebind explicitly transfers the return-wake affinity of one run to another session: require runId, toSessionId, confirm:true and optional reason; only the current owner session may call it; each transfer is recorded in return-affinity.json rebinds (at, runId, from, to, actor, reason). W2260 B1 local reads (12) need no confirm and never read secrets; vm-recipe-doctor does not offer --provision/--connect; cookie-sources only lists browser/profile sources (no cookie values); environment-list answers from the local pairing store only; serve-service-status reports unsupported_platform on Windows yet (kept in the surface: risk-based, W2269 \u5EFA\u8BAE4). Browser writes act on the live embedded browser: confirm:true required and ledgered; eval/exec, cookie read/write, storage read/write/clear, network/intercept and wait --fn are not offered (security-sensitive). Slack writes post to a shared workspace and emulator writes drive a real device: confirm:true required and ledgered; linear connect is not offered (credentials). collaboration verbs (send/ask/reply/deny/dispatch/approve) force an explicit coordinator handle; approve is gated by the "Let coordinators approve" Orca setting and additionally requires confirm:true; reset and worktree-rm --force are destructive. When the chief is not inside an Orca terminal, use terminal-list/terminal-create to obtain the coordinator handle passed as --from. run-bindings lists persisted run bindings and the active run so callers do not have to remember run ids across restarts; worker-wait polls worker-show until the state leaves the active set (or maxWaitMs/timeoutMs), or returns early when worker-show reports a non-empty attention (e.g. ["input"]); ledger-list reads the bounded hub journal (one entry per planned/done Orca operation). W2372: the W2366 read-only batch speaks the real CLI subcommand words \u2014 vm env doctor / tab profile list|show / pair devices / environment status / workspace cleanup preview|report / reference find|list / plugin list|inspect|validate / plugin catalog list / plugin release-entry <dir> (REQUIRED positional) / speech openai-key status / bot import sources / bot import read <file|folder|-> / bot google-setup show; reference find takes --worktree OR --repo (either-or). W2400 T2 pilot (6 new confirmed writes, each requires confirm:true \u2014 strings like "true" are rejected \u2014 and is ledgered): chat-rename renames a chat tab (pass sessionId when using environment; reversible); host-name reads the detected host name without confirm, or writes a supplied name (empty string resets to the detected name); reference-add adds URLs or Jira keys to a selected worktree (--reference-site optional); reference-remove removes URLs or Jira keys from a selected worktree (reversible \u2014 record removed values for re-adding); plugin-types writes .orca/types/orca/index.d.ts and .orca/types/tsconfig.json locally (no remote targeting flags; exit codes 0 ok/1 error/2 plugin_invalid/3 approval_required); plugin-shot captures a plugin view or scenario to a PNG (--out writes the PNG to the given path, restricted to allowed output directories). W2400 T2 pilot (6 new confirmed writes, each requires confirm:true \u2014 strings like "true" are rejected \u2014 and is ledgered): chat-rename renames a chat tab (pass sessionId when using environment; reversible); host-name reads the detected host name without confirm, or writes a supplied name (empty string resets to the detected name); reference-add adds URLs or Jira keys to a selected worktree (--reference-site optional); reference-remove removes URLs or Jira keys from a selected worktree (reversible \u2014 record removed values for re-adding); plugin-types writes .orca/types/orca/index.d.ts and .orca/types/tsconfig.json locally (no remote targeting flags; exit codes 0 ok/1 error/2 plugin_invalid/3 approval_required); plugin-shot captures a plugin view or scenario to a PNG (--out writes the PNG to the given path, restricted to allowed output directories). W2400 T2 pilot (6 new confirmed writes, each requires confirm:true \u2014 strings like "true" are rejected \u2014 and is ledgered): chat-rename renames a chat tab (pass sessionId when using environment; reversible); host-name reads the detected host name without confirm, or writes a supplied name (empty string resets to the detected name); reference-add adds URLs or Jira keys to a selected worktree (--reference-site optional); reference-remove removes URLs or Jira keys from a selected worktree (reversible \u2014 record removed values for re-adding); plugin-types writes .orca/types/orca/index.d.ts and .orca/types/tsconfig.json locally (no remote targeting flags; exit codes 0 ok/1 error/2 plugin_invalid/3 approval_required); plugin-shot captures a plugin view or scenario to a PNG (--out writes the PNG to the given path, restricted to allowed output directories).',
  "W2511 T3C-2: intercept-enable pauses matching browser requests (network interception write); pass confirm:true with optional comma-delimited patterns, worktree, and remote targeting flags. Ledger kind: intercept-enabled. Full ledger set addendum: intercept-enabled.",
  "W2511 T3C-2: intercept-disable releases paused browser requests and may trigger held side effects; pass confirm:true and confirmDestructive:true with optional worktree and remote targeting flags. Ledger kind: intercept-disabled. Full ledger set addendum: intercept-disabled.",
  "W2511 T3C-2: network reads captured browser network requests (sensitive read; may contain auth headers); pass confirm:true with optional positive integer limit, worktree, and remote targeting selectors. Returned data is redacted, and ledger inputs contain only non-secret selectors. Ledger kind: network-read. Full ledger set addendum: network-read.",
  "W2511 T3C-2: clipboard-read reads the local clipboard (sensitive read); pass confirm:true with optional worktree and remote targeting. Clipboard contents are returned to the confirmed caller, while ledger and event data retain only worktree/environment selectors. Ledger kind: clipboard-read.",
  "W2524 T3B: environment-add saves a named remote Orca runtime environment from a pairing code; pass confirm:true with required name and pairingCode. pairingCode is the payload, not a remote target selector, and is omitted from ledger inputs, returned data, and command-error details. Ledger kind: environment-added. Full ledger set addendum: environment-added.",
  "W2524 T3B: environment-update updates a managed Orca server version; pass confirm:true with a required environment selector, optional force, and optional yes (yes requires force). It has no remote targeting flags. Ledger kind: environment-updated. Full ledger set addendum: environment-updated.",
  "W2524 T3B: environment-recover restores a managed Orca server to its pre-launch snapshot; pass confirm:true with a required environment selector and optional acceptChangedState and yes (yes requires acceptChangedState:true). It has no remote targeting flags. Ledger kind: environment-recovered. Full ledger set addendum: environment-recovered.",
  "W2524 T3B: environment-rollback rolls a managed Orca server back to its previous version (destructive write); pass confirm:true and confirmDestructive:true with a required environment selector. It has no remote targeting flags. Ledger kind: environment-rolled-back. Full ledger set addendum: environment-rolled-back.",
  "W2524 T3B: environment-stop stops a managed Orca server and removes it from this machine, ending its terminals; pass confirm:true and confirmDestructive:true with a required environment selector. It has no remote targeting flags and always passes --yes to Orca. Ledger kind: environment-stopped. Full ledger set addendum: environment-stopped.",
  "W2524 T3B: environment-cancel-stop withdraws a pending managed Orca server stop; pass confirm:true with a required environment selector. It has no remote targeting flags. Ledger kind: environment-stop-cancelled. Full ledger set addendum: environment-stop-cancelled.",
  "W2524 T3B: environment-forget removes a saved Orca environment without contacting its host (destructive write); pass confirm:true and confirmDestructive:true with a required environment selector. It has no remote targeting flags and always passes --yes to Orca. Ledger kind: environment-forgotten. Full ledger set addendum: environment-forgotten.",
  "W2524 T3B: pair creates a pairing offer for this Orca host; pass confirm:true, with optional mobile, relay (requires mobile), address, grantDesktopControl, rotate, and remote targeting. Ledger kind: pairing-offer-created.",
  "W2524 T3B: pair-revoke immediately revokes access for a device or access link by required ID from pair-devices; pass confirm:true and confirmDestructive:true, with optional remote targeting. Ledger kind: pairing-access-revoked.",
  "W2524 T3B: serve-reset-identity replaces the pairing key and removes every paired device; pass confirm:true and confirmDestructive:true. It has no remote targeting flags and always passes --yes to Orca. Ledger kind: serve-identity-reset.",
  "W2524 T3B: serve-restore-resume clears the paused automatic session restore of the running Orca (starts resumed sessions); pass confirm:true. It has no other arguments or remote targeting flags. Ledger kind: serve-restore-resumed.",
  "W2524 T3B: serve-service-install installs the Orca runtime service on this host; pass confirm:true for this persistent system change. Optional flags: port, bind, pairingAddress, allowPublic/refusePublic, command, dryRun. It has no remote targeting flags. Ledger kind: serve-service-installed.",
  "W2524 T3B: serve-service-uninstall stops and removes the Orca runtime service (destructive); pass confirm:true and confirmDestructive:true. It has no other arguments or remote targeting flags. Ledger kind: serve-service-uninstalled.",
  "W2524 T3B: terminal-daemon-restart restarts the terminal daemon and ends every process running in its terminals; pass confirm:true and confirmDestructive:true. It accepts optional pairingCode/environment remote selectors and always passes --yes to Orca. Ledger kind: terminal-daemon-restarted.",
  "Full ledger set addendum: serve-identity-reset.",
  "Full ledger set addendum: serve-service-installed.",
  "Full ledger set addendum: serve-service-uninstalled.",
  "Full ledger set addendum: terminal-daemon-restarted.",
  "Full ledger set addendum: profile-state-rolled-back.",
  "W2524 T3B: profile-state-rollback replaces profile state from exactly one backup, revision, current JSON/SQLite export, latest JSON export, or repair; pass confirm:true and confirmDestructive:true. It accepts optional --profile-id and does not accept remote targeting flags. Ledger kind: profile-state-rolled-back.",
  "Full ledger set addendum: pairing-offer-created.",
  "Full ledger set addendum: pairing-access-revoked.",
  "W2524 T3B: workspace-cleanup-run removes workspaces matched by cleanup rules; pass confirm:true and confirmDestructive:true. It accepts optional pairingCode/environment remote selectors and has no other action arguments. Pairing codes are omitted from ledger input. Ledger kind: workspaces-cleaned.",
  "Full ledger set addendum: workspaces-cleaned.",
  "automations-create creates a scheduled or event-driven Orca automation; pass confirm:true for this persistent side effect. Ledger kind: automation-created.",
  "Full ledger set addendum: automation-created.",
  "automations-edit changes an existing Orca automation; pass confirm:true for this persistent behavior change. Pairing codes are omitted from ledger inputs. Ledger kind: automation-edited.",
  "Full ledger set addendum: automation-edited.",
  "automations-remove deletes an Orca automation and its run history (destructive); pass confirm:true and confirmDestructive:true with a required automationId and optional remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: automation-removed.",
  "Full ledger set addendum: automation-removed.",
  "automations-run starts an Orca automation run immediately (may cause external side effects); pass confirm:true with a required automationId and optional remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: automation-run-started.",
  "Full ledger set addendum: automation-run-started.",
  "eval evaluates arbitrary JavaScript in the browser page context (security-sensitive); pass confirm:true with a required expression and optional worktree, expectUrl, page, and remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: page-evaluated.",
  "Full ledger set addendum: page-evaluated.",
  "exec runs an arbitrary agent-browser command against the active browser tab and bypasses the action whitelist; pass confirm:true with a required command and optional worktree, page, and remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: browser-command-executed.",
  "W2549 T3D: plugin-catalog-add adds a plugin catalog source from an owner/repo or git URL (supply-chain source change; pass confirm:true and --approve <fingerprint>, with optional --ref and remote targeting). Ledger kind: plugin-catalog-added.",
  "Full ledger set addendum: plugin-catalog-added.",
  "W2549 T3D: plugin-catalog-rm removes a plugin catalog source by ID, name, or URL (destructive supply-chain change); pass confirm:true and confirmDestructive:true with required catalog and optional pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-catalog-removed.",
  "Full ledger set addendum: plugin-catalog-removed.",
  "W2549 T3D: plugin-check renders plugin panels on this machine and runs plugin code unsandboxed with full user access; pass confirm:true with optional dir and remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-checked.",
  "Full ledger set addendum: plugin-checked.",
  "W2549 T3D: plugin-test runs a plugin's own tests on this machine unsandboxed (executes plugin code with full user access); pass confirm:true with optional dir and remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-tested.",
  "Full ledger set addendum: plugin-tested.",
  "W2549 T3D: plugin-dev-emit fires a test event at a development plugin worker and open panels, running plugin code; pass confirm:true with required target and event, optional valid JSON data, and pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-dev-event-emitted.",
  "Full ledger set addendum: plugin-dev-event-emitted.",
  "W2549 T3D: plugin-dev-hook runs a hook through a development plugin worker (runs plugin code); pass confirm:true with required target, hook, and valid JSON data plus optional pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-dev-hook-run.",
  "Full ledger set addendum: plugin-dev-hook-run.",
  "W2549 T3D: plugin-dev-load loads a plugin folder into Orca as a development plugin and runs its code; pass confirm:true with required dir, optional --approve fingerprint, and optional pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-dev-loaded.",
  "Full ledger set addendum: plugin-dev-loaded.",
  "W2549 T3D: plugin-dev-reload reloads development plugins and runs plugin code; pass confirm:true with optional non-empty dir, optional --approve fingerprint, and optional pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-dev-reloaded.",
  "Full ledger set addendum: plugin-dev-reloaded.",
  "W2549 T3D: plugin-dev-request calls a development plugin worker handler and runs plugin code; pass confirm:true with required target and name, optional valid JSON data, panel ID, timeoutMs (default 30000, integer 1-120000), and pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-dev-request-handled.",
  "Full ledger set addendum: plugin-dev-request-handled.",
  "W2549 T3D: plugin-dev-unload removes a development folder from Orca (runtime state change); pass confirm:true with required non-empty target (plugin directory or plugin key) and optional pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-dev-unloaded.",
  "Full ledger set addendum: plugin-dev-unloaded.",
  "W2549 T3D: plugin-dev-watch loads a plugin folder and streams logs/reloads until stopped (long-running execution); pass confirm:true with required dir, optional --approve fingerprint, --check, --shot output directory, --shot-panel ID, and pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-dev-watch-started.",
  "Full ledger set addendum: plugin-dev-watch-started.",
  "W2549 T3D: plugin-disable disables a plugin and pauses the automations it created (runtime state change); pass confirm:true with a required plugin key and optional pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-disabled.",
  "Full ledger set addendum: plugin-disabled.",
  "W2549 T3D: plugin-enable enables a plugin (code needs --approve fingerprint; may start persistent workers); pass confirm:true with a required plugin key, optional --approve fingerprint, and optional pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-enabled.",
  "Full ledger set addendum: plugin-enabled.",
  "W2549 T3D: plugin-install installs a plugin from a catalog, Git repo, page URL, or local folder (supply-chain code install); pass confirm:true with required source, optional ref/catalog/approve, and optional pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-installed.",
  "Full ledger set addendum: plugin-installed.",
  "W2549 T3D: plugin-uninstall removes an installed plugin, its files, approval and theme choices (destructive); pass confirm:true and confirmDestructive:true with a required plugin key and optional pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-uninstalled.",
  "Full ledger set addendum: plugin-uninstalled.",
  "W2549 T3D: plugin-update updates one installed plugin or all plugins (new code/access, supply-chain risk); pass confirm:true with exactly one of plugin or all:true, optional --approve fingerprint, and optional pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-updated.",
  "Full ledger set addendum: plugin-updated.",
  "W2549 T3D: plugin-system-on enables previously approved plugin workers for the Orca host; pass confirm:true with optional pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-system-enabled.",
  "Full ledger set addendum: plugin-system-enabled.",
  "W2549 T3D: plugin-system-off stops every plugin on the Orca host and pauses plugin automations (destructive); pass confirm:true and confirmDestructive:true with optional pairingCode/environment remote targeting. Pairing codes are omitted from ledger inputs. Ledger kind: plugin-system-disabled.",
  "Full ledger set addendum: plugin-system-disabled.",
  "W2549 T3D: skills-install installs bundled Orca skills into the shared skills folder and links them into agent folders (writes code/skills); pass confirm:true with optional repeated skill names, all, agent targets, local, force, dryRun, and pairingCode/environment remote targeting. Omit skill and all to list installable skill names. Pairing codes are omitted from ledger inputs. Ledger kind: skills-installed.",
  "Full ledger set addendum: skills-installed.",
  "W2549 T3D: skills-update updates installed Orca skills to this Orca build's version (changes future model behavior/execution); pass confirm:true with optional repeated skill names, all, agent targets, local, force, dryRun, and pairingCode/environment remote targeting. Omit skill and all to list updatable skill names. Pairing codes are omitted from ledger inputs. Ledger kind: skills-updated.",
  "Full ledger set addendum: skills-updated.",
  "Full ledger set addendum: browser-command-executed.",
  "Selector verbs (gate-list/task-list/inbox) resolve the Orca workspace from the working directory when runId is absent; pass runId (see run-bindings) or configure the cwd option / ORCA_CWD when Orca reports selector_ambiguous.",
  "Deprecated aliases (still accepted; use the canonical action): browser-tab-profile-list -> tab-profile-list; browser-tab-profile-show -> tab-profile-show; browser-tab-profile-create -> tab-profile-create; browser-tab-profile-set -> tab-profile-set; browser-tab-profile-use-default -> tab-profile-use-default."
].join(" ");

// src/tools.ts
function requireExplicitSelector(hub, action, args) {
  if (typeof args.runId === "string" && args.runId.trim() !== "") return args.runId;
  if (hub.cwdConfigured()) return void 0;
  throw new OrcaHubError(
    "invalid-argument",
    `${action} without runId needs an explicit selector: pass runId (run-bindings lists the active run), or configure cwd (adapter cwd option / ORCA_CWD)`
  );
}
function createOrcaHubHandler(deps) {
  const handle = async (args = {}, ctx) => {
    const action = args.action;
    if (typeof action === "string" && PER_ACTION_KEYS[action]) {
      const unknown = Object.keys(args).filter((k) => k !== "action" && !PER_ACTION_KEYS[action].includes(k));
      if (unknown.length > 0) {
        return { ok: false, error: { code: "invalid-argument", message: action + " does not read: " + unknown.join(", ") } };
      }
    }
    if (action !== "bot-create" && Array.isArray(args.worktree)) {
      return { ok: false, error: { code: "invalid-argument", message: action + " worktree must be a string" } };
    }
    try {
      const p1 = typeof action === "string" ? await p1Switch(action, args, deps) : void 0;
      if (p1 !== void 0) return p1;
      const lin = typeof action === "string" ? await linearSwitch(action, args, deps) : void 0;
      if (lin !== void 0) return lin;
      const jira = typeof action === "string" ? await jiraSwitch(action, args, deps) : void 0;
      if (jira !== void 0) return jira;
      const goog = typeof action === "string" ? await googleSwitch(action, args, deps) : void 0;
      if (goog !== void 0) return goog;
      const slack = typeof action === "string" ? await slackSwitch(action, args, deps) : void 0;
      if (slack !== void 0) return slack;
      const emu = typeof action === "string" ? await emulatorSwitch(action, args, deps) : void 0;
      if (emu !== void 0) return emu;
      const ro = typeof action === "string" ? await readonlySwitch(action, args, deps) : void 0;
      if (ro !== void 0) return ro;
      const br = typeof action === "string" ? await browserSwitch(action, args, deps) : void 0;
      if (br !== void 0) return br;
      const pc = typeof action === "string" ? await computerSwitch(action, args, deps) : void 0;
      if (pc !== void 0) return pc;
      const t3d = typeof action === "string" ? await t3dSwitch(action, args, deps) : void 0;
      if (t3d !== void 0) return t3d;
      switch (action) {
        case "status":
          return { ok: true, action, data: await deps.hub.status(remoteOf(args)) };
        case "run-create":
          return { ok: true, action, data: await deps.hub.createRun(requiredString(args, "objective"), remoteOf(args)) };
        case "run-show":
          return { ok: true, action, data: await deps.hub.runShow(requiredString(args, "runId"), remoteOf(args)) };
        case "run-list":
          return { ok: true, action, data: await deps.hub.listRuns(remoteOf(args)) };
        case "run-use":
          return { ok: true, action, data: await deps.hub.bindRun(requiredString(args, "runId"), remoteOf(args)) };
        case "task-create":
          return { ok: true, action, data: await deps.hub.createTask({
            runId: typeof args.runId === "string" ? args.runId : void 0,
            spec: requiredString(args, "spec"),
            title: typeof args.title === "string" ? args.title : void 0,
            displayName: typeof args.displayName === "string" ? args.displayName : void 0,
            deps: Array.isArray(args.deps) ? args.deps.map(String) : typeof args.deps === "string" ? args.deps : void 0,
            parent: typeof args.parent === "string" ? args.parent : void 0,
            ...remoteOf(args)
          }) };
        case "task-list":
          requireExplicitSelector(deps.hub, "task-list", args);
          return { ok: true, action, data: await deps.hub.listTasks({
            runId: typeof args.runId === "string" ? args.runId : void 0,
            status: typeof args.status === "string" ? args.status : void 0,
            ready: args.ready === true,
            brief: args.brief === true,
            ...remoteOf(args)
          }) };
        case "task-update":
          if (args.note !== void 0 && (args.status !== void 0 || args.taskId !== void 0 || args.result !== void 0)) {
            return fail("invalid-argument", "task-update --note cannot be combined with --status/--result/--id (help Notes: active workers only)");
          }
          return { ok: true, action, data: await deps.hub.updateTask({
            ...args.note !== void 0 ? { note: requiredString(args, "note") } : { taskId: requiredString(args, "taskId"), status: requiredString(args, "status") },
            result: typeof args.result === "string" ? args.result : void 0,
            runId: typeof args.runId === "string" ? args.runId : void 0,
            ...remoteOf(args)
          }) };
        case "worker-start":
          if (args.on !== void 0 && typeof args.on !== "string") return fail("invalid-argument", "worker-start --on must be a string server selector (help: --on <saved-environment>), not a boolean");
          if (typeof args.agent !== "string" && typeof deps.hub.workerAgentDefault !== "string") {
            return fail("invalid-argument", "worker-start requires agent (no config default set)");
          }
          return { ok: true, action, data: await deps.hub.startWorker({
            runId: typeof args.runId === "string" ? args.runId : void 0,
            taskId: typeof args.taskId === "string" ? args.taskId : void 0,
            spec: typeof args.spec === "string" ? args.spec : void 0,
            agent: typeof args.agent === "string" ? args.agent : void 0,
            model: typeof args.model === "string" ? args.model : void 0,
            effort: typeof args.effort === "string" ? args.effort : void 0,
            worktree: typeof args.worktree === "string" ? args.worktree : void 0,
            name: typeof args.name === "string" ? args.name : void 0,
            repo: typeof args.repo === "string" ? args.repo : void 0,
            baseBranch: typeof args.baseBranch === "string" ? args.baseBranch : void 0,
            setup: typeof args.setup === "string" ? args.setup : void 0,
            title: typeof args.title === "string" ? args.title : void 0,
            displayName: typeof args.displayName === "string" ? args.displayName : void 0,
            deps: Array.isArray(args.deps) ? args.deps.map(String) : typeof args.deps === "string" ? args.deps : void 0,
            parent: typeof args.parent === "string" ? args.parent : void 0,
            keepOpen: args.keepOpen === true,
            timeoutMs: typeof args.timeoutMs === "number" ? args.timeoutMs : void 0,
            item: typeof args.item === "number" ? args.item : void 0,
            on: typeof args.on === "string" ? args.on : void 0,
            retryOf: typeof args.retryOf === "string" ? args.retryOf : void 0,
            for: typeof args.for === "string" ? args.for : void 0,
            comment: typeof args.comment === "string" ? args.comment : void 0,
            ...remoteOf(args)
          }) };
        case "worker-show":
          return { ok: true, action, data: await deps.hub.showWorker(requiredString(args, "dispatchId"), remoteOf(args)) };
        case "worker-read":
          return { ok: true, action, data: await deps.hub.readWorker(requiredString(args, "dispatchId"), {
            source: typeof args.source === "string" ? args.source : void 0,
            cursor: typeof args.cursor === "string" ? args.cursor : void 0,
            limit: typeof args.limit === "number" ? args.limit : void 0,
            ...remoteOf(args)
          }) };
        case "worker-stop":
          return { ok: true, action, data: await deps.hub.stopWorker(requiredString(args, "dispatchId"), remoteOf(args)) };
        case "worker-release":
          return { ok: true, action, data: await deps.hub.releaseWorker(requiredString(args, "dispatchId"), remoteOf(args)) };
        case "worker-wait": {
          if (args.timeoutMs !== void 0 && typeof args.timeoutMs !== "number") return fail("invalid-argument", "worker-wait timeoutMs must be a number, got " + typeof args.timeoutMs);
          if (args.timeoutMs !== void 0 && args.maxWaitMs !== void 0 && args.timeoutMs !== args.maxWaitMs) return fail("invalid-argument", "worker-wait timeoutMs and maxWaitMs must match when both are passed");
          const waitMs = typeof args.timeoutMs === "number" ? args.timeoutMs : typeof args.maxWaitMs === "number" ? args.maxWaitMs : void 0;
          return { ok: true, action, data: await deps.hub.waitWorker(requiredString(args, "dispatchId"), {
            maxWaitMs: waitMs,
            pollMs: typeof args.pollMs === "number" ? args.pollMs : void 0
          }) };
        }
        case "run-bindings": {
          const activeBefore = deps.hub.activeRunId();
          const bindings = deps.hub.listBindings();
          const data = { activeRunId: activeBefore, bindings };
          try {
            const runs = await deps.hub.listRuns();
            const ids = new Set(runs.map((run) => String(run.id)));
            data.liveRunIds = [...ids];
            const stale = bindings.map((b) => b.runId).filter((id) => !ids.has(id));
            if (stale.length > 0) data.staleRunIds = stale;
            if (activeBefore !== void 0 && !ids.has(activeBefore)) {
              const cleared = deps.hub.clearActiveRun();
              data.activeRunId = deps.hub.activeRunId();
              if (cleared !== void 0) {
                data.activeRunIdCleared = cleared;
                data.note = "activeRunId cleared: the run no longer exists in Orca (stale binding)";
              }
            }
          } catch (error) {
            data.verificationError = error instanceof Error ? error.message : String(error);
          }
          return { ok: true, action, data };
        }
        case "ledger-list":
          return { ok: true, action, data: await Promise.resolve(deps.hub.ledger({
            limit: typeof args.limit === "number" ? args.limit : void 0,
            kind: typeof args.kind === "string" ? args.kind : void 0
          })) };
        case "gate-create":
          return { ok: true, action, data: await deps.hub.createGate({
            taskId: requiredString(args, "taskId"),
            question: requiredString(args, "question"),
            options: Array.isArray(args.options) ? args.options.map(String) : typeof args.options === "string" ? args.options : void 0,
            ...remoteOf(args)
          }) };
        case "gate-resolve":
          return { ok: true, action, data: await deps.hub.resolveGate(requiredString(args, "gateId"), requiredString(args, "resolution"), remoteOf(args)) };
        case "gate-list":
          requireExplicitSelector(deps.hub, "gate-list", args);
          return { ok: true, action, data: await deps.hub.listGates(typeof args.runId === "string" ? args.runId : void 0, remoteOf(args)) };
        case "inbox":
          requireExplicitSelector(deps.hub, "inbox", args);
          return { ok: true, action, data: await deps.hub.inbox(typeof args.runId === "string" ? args.runId : void 0, remoteOf(args)) };
        case "return-pending":
          return { ok: true, action, data: await deps.hub.returnPendingList(typeof args.runId === "string" ? args.runId : void 0) };
        case "return-rebind": {
          if (args.confirm !== true) return fail("invalid-argument", "return-rebind requires confirm:true");
          const out = deps.hub.returnAffinity.rebind(requiredString(args, "runId"), requiredString(args, "toSessionId"), {
            actor: ctx?.callerSessionId ?? "",
            reason: typeof args.reason === "string" ? args.reason : void 0
          });
          if (!out.ok && out.error === "not-owner") return fail("policy", "return-rebind: only the current owner session may transfer this run");
          return { ok: true, action, data: out };
        }
        case "terminal-list":
          return { ok: true, action, data: await deps.hub.adapter.terminalList(typeof args.worktree === "string" ? args.worktree : void 0) };
        case "terminal-create":
          return { ok: true, action, data: await deps.hub.createSenderTerminal({
            worktree: typeof args.worktree === "string" ? args.worktree : void 0,
            title: typeof args.title === "string" ? args.title : void 0,
            command: typeof args.command === "string" ? args.command : void 0,
            keepOpen: args.keepOpen === true
          }) };
        default:
          return fail("invalid-argument", `Unknown action: ${String(action)}`);
      }
    } catch (error) {
      if (error instanceof OrcaHubError) return fail(error.code, error.message, error.detail);
      if (isRecord(error) && typeof error.message === "string") return fail("runtime-error", error.message);
      return fail("runtime-error", error instanceof Error ? error.message : String(error));
    }
  };
  return async (args = {}, ctx) => {
    const receipt = await handle(args, ctx);
    if (args.action === "cookie-get" && receipt.ok === true) {
      const redacted = redactDeep(receipt);
      return losslessValue({ ...redacted, data: receipt.data });
    }
    return losslessValue(redactDeep(receipt));
  };
}
function callerSessionId(exec) {
  const agent = exec?.agent;
  if (typeof agent === "string" && agent !== "") return agent;
  if (agent && typeof agent === "object") {
    const id = agent.id;
    if (typeof id === "string" && id !== "") return id;
  }
  return void 0;
}
function resultRunId(result) {
  if (!result || typeof result !== "object") return void 0;
  const data = result.data;
  if (data && typeof data === "object") {
    const rid = data.runId;
    if (typeof rid === "string" && rid !== "") return rid;
    const id = data.id;
    if (typeof id === "string" && id.startsWith("run-")) return id;
  }
  const rid2 = result.runId;
  return typeof rid2 === "string" && rid2 !== "" ? rid2 : void 0;
}
function createDshOrcaTool(deps, defineTool) {
  const handler = createOrcaHubHandler(deps);
  const spec = {
    // W2279：统一工具名 dsh_orca_hub（DS Bot 插件与 DSH bundle 同名；单一工具面）。
    name: "dsh_orca_hub",
    description: DESCRIPTION,
    parameters: ORCA_HUB_PARAMETER_SCHEMA,
    // PTC 调度器只有 isConcurrencySafe(args)===true 才并行；默认未声明=exclusive，两个 worker-wait 就会串行。
    // 只把纯等待轮询的 worker-wait 标为可并发（其它 action 维持 exclusive）。
    isConcurrencySafe: (args = {}) => args.action === "worker-wait",
    output: {
      schema: ORCA_HUB_OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }]
    },
    execute: async (args = {}, exec) => {
      const caller = callerSessionId(exec);
      const result = await handler(args, { callerSessionId: caller });
      if (caller && args.action === "run-create" && result.ok === true) {
        const runId = resultRunId(result);
        if (runId) {
          try {
            deps.hub.noteRunCreator(caller, runId);
          } catch {
          }
        }
      }
      return result;
    }
  };
  return defineTool ? defineTool(spec) : spec;
}

// src/return-ledger.ts
import { appendFileSync, existsSync as existsSync3, mkdirSync as mkdirSync2, readFileSync as readFileSync3, renameSync as renameSync2, unlinkSync, writeFileSync as writeFileSync2 } from "node:fs";
import { dirname as dirname3 } from "node:path";
var RETURN_STATUS = {
  PENDING: "pending",
  DELIVERED: "delivered",
  FAILED: "failed"
};
var MAX_RECORDS = 5e3;
function requestKey(d) {
  return [d?.runtimeId ?? "-", d?.runId ?? "-", d?.deliveryId ?? d?.messageId ?? "-"].join("/");
}
function createReturnLedger(options) {
  const filePath = options?.filePath;
  const now = options?.now ?? (() => Date.now());
  const log = options?.log ?? (() => {
  });
  const byId = /* @__PURE__ */ new Map();
  let appended = 0;
  function replay() {
    if (typeof filePath !== "string" || filePath === "" || !existsSync3(filePath)) return;
    let raw = "";
    try {
      raw = readFileSync3(filePath, "utf8");
    } catch {
      return;
    }
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (trimmed === "") continue;
      try {
        const rec = JSON.parse(trimmed);
        if (rec && typeof rec === "object" && typeof rec.requestId === "string") byId.set(rec.requestId, rec);
      } catch {
      }
    }
    log("ledger.replayed", { file: filePath, records: byId.size });
  }
  replay();
  function append(record) {
    if (typeof filePath !== "string" || filePath === "") return;
    try {
      mkdirSync2(dirname3(filePath), { recursive: true });
      const line = JSON.stringify(record);
      appendFileSync(filePath, line + "\n", "utf8");
      appended += 1;
    } catch {
    }
  }
  function compact() {
    if (typeof filePath !== "string" || filePath === "") return;
    if (byId.size > MAX_RECORDS) {
      const all = [...byId.values()];
      const pendingRecords = all.filter((r) => r.status !== RETURN_STATUS.DELIVERED);
      const deliveredRecords = all.filter((r) => r.status === RETURN_STATUS.DELIVERED);
      const keepDelivered = deliveredRecords.slice(-Math.max(0, MAX_RECORDS - pendingRecords.length));
      byId.clear();
      for (const rec of [...pendingRecords, ...keepDelivered]) byId.set(rec.requestId, rec);
      log("ledger.compacted", { keptPending: pendingRecords.length, keptDelivered: keepDelivered.length, evicted: deliveredRecords.length - keepDelivered.length });
    }
    try {
      const tmp = filePath + ".tmp";
      const body = [...byId.values()].map((r) => JSON.stringify(r)).join("\n");
      if (existsSync3(filePath)) renameSync2(filePath, filePath + ".old");
      writeFileSync2(tmp, body, "utf8");
      renameSync2(tmp, filePath);
      try {
        if (existsSync3(filePath + ".old")) unlinkSync(filePath + ".old");
      } catch {
      }
      log("ledger.compacted", { records: byId.size });
    } catch {
    }
  }
  function recordPending(delivery) {
    const requestId = requestKey(delivery);
    const existing = byId.get(requestId);
    if (existing?.status === RETURN_STATUS.DELIVERED) return { requestId, status: RETURN_STATUS.DELIVERED, duplicate: true };
    if (existing?.status === RETURN_STATUS.PENDING) return { requestId, status: RETURN_STATUS.PENDING, duplicate: true };
    const raw = {
      requestId,
      status: RETURN_STATUS.PENDING,
      runtimeId: delivery?.runtimeId ?? null,
      runId: delivery?.runId ?? null,
      mailbox: delivery?.mailbox ?? null,
      deliveryId: delivery?.deliveryId ?? delivery?.messageId ?? null,
      type: typeof delivery?.type === "string" ? delivery.type : "unknown",
      // W2335: preserve message content fields — the host needs these to find the worker
      fromHandle: typeof delivery?.fromHandle === "string" ? delivery.fromHandle : null,
      subject: typeof delivery?.subject === "string" ? delivery.subject : null,
      body: typeof delivery?.body === "string" ? delivery.body : null,
      payload: delivery?.payload ?? null,
      observedAt: new Date(now()).toISOString()
    };
    const rec = redactDeep(raw);
    byId.set(requestId, rec);
    append(rec);
    if (appended >= 500) {
      appended = 0;
      compact();
    }
    return { requestId, status: rec.status, duplicate: false };
  }
  function markDelivered(requestId) {
    const rec = byId.get(requestId);
    if (!rec) return false;
    if (rec.status === RETURN_STATUS.DELIVERED) return true;
    rec.status = RETURN_STATUS.DELIVERED;
    rec.deliveredAt = new Date(now()).toISOString();
    append(rec);
    return true;
  }
  function markFailed(requestId, reason) {
    const rec = byId.get(requestId);
    if (!rec) return false;
    rec.status = RETURN_STATUS.PENDING;
    rec.lastError = String(reason ?? "").slice(0, 200);
    rec.failedAt = new Date(now()).toISOString();
    append(redactDeep(rec));
    return true;
  }
  function isDelivered(requestId) {
    return byId.get(requestId)?.status === RETURN_STATUS.DELIVERED;
  }
  function markSeen(delivery) {
    const rec = recordPending(delivery);
    markDelivered(rec.requestId);
    return { requestId: rec.requestId, status: RETURN_STATUS.DELIVERED };
  }
  function listPending(runId) {
    return [...byId.values()].filter((r) => r.status === RETURN_STATUS.PENDING && (runId === void 0 || r.runId === runId));
  }
  function snapshot() {
    return { records: byId.size, pending: listPending().length, file: filePath };
  }
  function knownRunIds() {
    const out = /* @__PURE__ */ new Set();
    for (const rec of byId.values()) {
      if (typeof rec.runId === "string" && rec.runId.trim() !== "") out.add(rec.runId);
    }
    return [...out];
  }
  function knownPendingRunIds() {
    const out = /* @__PURE__ */ new Set();
    for (const rec of byId.values()) {
      if (rec.status === RETURN_STATUS.PENDING && typeof rec.runId === "string" && rec.runId.trim() !== "") out.add(rec.runId);
    }
    return [...out];
  }
  return { recordPending, markDelivered, markFailed, markSeen, isDelivered, listPending, snapshot, requestKey, knownRunIds, knownPendingRunIds };
}

// src/return-wake.ts
import { randomUUID } from "node:crypto";
function frameReturnDelivery(delivery) {
  const subject = String(delivery.subject ?? "(no subject)");
  const body = String(delivery.body ?? "").slice(0, 1200);
  const runId = typeof delivery.runId === "string" ? delivery.runId : "";
  const deliveryId = String(delivery.deliveryId ?? delivery.messageId ?? "");
  return [
    "\u3010Orca \u56DE\u6D41\u4EA4\u4ED8\u3011" + subject + (runId ? "\uFF08run " + runId + "\uFF09" : ""),
    body,
    "",
    "\uFF08Orca worker \u7684\u4EA4\u4ED8\u5DF2\u8BB0\u5165 return-pending \u8D26\u672C\uFF1BrunId: " + (runId || "-") + " \xB7 deliveryId: " + (deliveryId || "-") + "\uFF09"
  ].join("\n");
}
function createWakeMessage(text) {
  const message = {
    id: randomUUID(),
    role: "user",
    content: [{ type: "text", text }],
    source: { kind: "schedule" }
  };
  return deepFreeze(message);
}
function deepFreeze(value) {
  if (value !== null && typeof value === "object") {
    for (const key of Object.keys(value)) deepFreeze(value[key]);
    Object.freeze(value);
  }
  return value;
}
async function resolveWakeAgent(host, sessionId) {
  const ctx = host;
  try {
    const controller = ctx?.get?.("sessionController");
    if (controller && typeof controller.resolveAgent === "function") {
      const result = await controller.resolveAgent(sessionId);
      if (result && typeof result === "object") {
        const r = result;
        if (r.agent) return r.agent;
        if (!("error" in r) && typeof r.followup === "function") return r;
      }
    }
  } catch {
  }
  try {
    const agents = ctx?.get?.("agents");
    const a = agents && typeof agents.get === "function" ? agents.get(sessionId) : void 0;
    if (a && typeof a.then === "function") return await a;
    return a;
  } catch {
    return void 0;
  }
}
async function deliverBuiltinWake(host, sessionId, delivery) {
  if (!sessionId) return { ok: false, reason: "no session affinity (ledger-only)" };
  const agent = await resolveWakeAgent(host, sessionId);
  if (!agent) return { ok: false, reason: "session agent unavailable: " + sessionId };
  const message = createWakeMessage(frameReturnDelivery(delivery));
  try {
    if (typeof agent.followup === "function") agent.followup(message);
    else if (typeof agent.send === "function") await agent.send(message, "next-turn", true);
    else if (agent.inbox && typeof agent.inbox.enqueue === "function") agent.inbox.enqueue(message);
    else if (agent.inbox && typeof agent.inbox.splice === "function") agent.inbox.splice("next-turn", Number.MAX_SAFE_INTEGER, 0, [message]);
    else return { ok: false, reason: "session agent cannot accept messages" };
    let flushed;
    try {
      const sessions = host?.get?.("sessions");
      if (sessions && typeof sessions.flush === "function") {
        flushed = await sessions.flush(agent.session) !== false;
      }
    } catch {
      flushed = false;
    }
    return { ok: true, ...flushed === void 0 ? {} : { flushed } };
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error).slice(0, 200) };
  }
}

// src/index.ts
import { dirname as dirname4, join as join4 } from "node:path";
import { spawn as nodeSpawn4 } from "node:child_process";

// src/dsbot-plugin.ts
var DSBOT_PLUGIN_ID = "dsh-orca-hub";
var DSBOT_PLUGIN_NAME = "Orca Hub";
var DSBOT_PLUGIN_VERSION = "0.2.9";
var DSBOT_SYSTEM_PROMPT = [
  "You coordinate multi-agent development through Orca. You are the single orchestrator: Orca is the execution hub, never a second bot brain.",
  "Use dsh_orca_hub to create the Run, break work into tasks, start workers on isolated Orca worktrees (codex, claude, kimi, dsh), watch worker status and output, stop or release workers, and create or resolve decision gates.",
  "Worker agents may open/update/merge pull requests only after a human says yes."
].join(" ");
function createDsBotMount(options = {}) {
  return async function mount(host) {
    const hub = options.hub ?? createOrcaHub({
      ...options.hubOptions,
      statePath: resolveStatePath(options.hubOptions?.statePath)
    });
    const handler = createOrcaHubHandler({ hub });
    const tool = {
      name: "dsh_orca_hub",
      // W2129: the count is derived from HUB_ACTIONS so it can never go stale.
      description: `Coordinate multi-agent work through Orca from DS Bot: ${HUB_ACTIONS2.length} actions across orchestration runs/tasks/workers/dispatches, inter-agent mail (send/check/ask/reply), decision gates, worktrees, live terminals, agent sessions, project/repo registration, Linear issues and a capability probe (agent-context). Collaboration verbs force the hub coordinator handle; destructive verbs (reset, worktree-rm --force, terminal-close --all, project-setup-delete --force) require confirm:true; waiting verbs can block up to ~10.5 minutes (timeoutMs).`,
      parameters: ORCA_HUB_PARAMETER_SCHEMA,
      output: {
        schema: ORCA_HUB_OUTPUT_SCHEMA,
        render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }]
      },
      // (args, exec) keeps the host execution context available; the handler is single-arg by design.
      execute: (args) => handler(args)
    };
    if (typeof host.registerTool !== "function") {
      throw new OrcaHubError("not-configured", "DS Bot mount requires host.registerTool");
    }
    host.registerTool(tool);
    if (typeof host.addSystemPrompt === "function") host.addSystemPrompt(DSBOT_SYSTEM_PROMPT);
    const handle = {
      hub,
      dispose() {
      }
    };
    if (typeof host.onDispose === "function") host.onDispose(handle.dispose);
    return handle;
  };
}
function createDsBotPluginSpec(options = {}) {
  return {
    id: options.pluginId ?? DSBOT_PLUGIN_ID,
    name: DSBOT_PLUGIN_NAME,
    description: "DS Bot hub for Orca: one orchestrator, isolated worktrees, Codex/Claude/Kimi/DSH workers, decision gates.",
    version: DSBOT_PLUGIN_VERSION,
    category: "dev",
    execution: "trusted-worker",
    capabilities: ["tools.register", "orca.cli"],
    toolPrefixes: ["dsh_orca_hub"],
    supportsPerBot: true,
    supportsGrants: false,
    mount: createDsBotMount(options)
  };
}
function resolveDsBotPluginsService(ctx) {
  const get = ctx.get;
  if (typeof get !== "function") return void 0;
  try {
    const service = get.call(ctx, "dsBotPlugins");
    return isRecord(service) ? service : void 0;
  } catch {
    return void 0;
  }
}
function registerDsBotPlugin(ctx, options = {}) {
  const service = resolveDsBotPluginsService(ctx);
  if (!service || typeof service.registerPlugin !== "function") {
    throw new OrcaHubError("not-configured", 'DS Bot plugin service (ctx.get("dsBotPlugins").registerPlugin) is unavailable');
  }
  const spec = createDsBotPluginSpec(options);
  const define = typeof service.defineBotPlugin === "function" ? service.defineBotPlugin : (s) => s;
  const descriptor = define({ ...spec });
  const dispose = service.registerPlugin(descriptor);
  return typeof dispose === "function" ? dispose : () => {
  };
}

// src/index.ts
function deliveryPayloadRecord(value) {
  if (isRecord(value)) return value;
  if (typeof value !== "string" || value.trim() === "") return void 0;
  try {
    const parsed = JSON.parse(value);
    return isRecord(parsed) ? parsed : void 0;
  } catch {
    return void 0;
  }
}
var name = "dsh-orca-hub";
var inject = ["tools"];
async function attach(host, config = {}) {
  const hub = config.hub ?? createOrcaHub({ ...config, statePath: resolveStatePath(config.statePath) });
  const log = (event, detail) => {
    if (process.env.DSH_GUARD_HOOK_VERBOSE === "1" || process.env.DSH_ORCA_VERBOSE === "1") console.log("[dsh-orca-hub]", event, detail ? JSON.stringify(detail) : "");
  };
  const disposers = [];
  const result = { dshTool: false };
  const disposeEmbeddedSkill = registerEmbeddedSkill(host);
  if (disposeEmbeddedSkill) disposers.push(disposeEmbeddedSkill);
  const toolSpec = createDshOrcaTool({ hub }, void 0);
  const tools = host.tools;
  if (tools && typeof tools.register === "function") {
    const disposeTool = tools.register(toolSpec);
    if (typeof disposeTool === "function") disposers.push(disposeTool);
    result.dshTool = true;
  } else if (typeof config.registerTool === "function") {
    config.registerTool(toolSpec);
    result.dshTool = true;
  } else {
    throw new TypeError("dsh-orca-hub requires ctx.tools.register");
  }
  const mrEnabled = config.messageReturn?.enabled !== false;
  const mrConfig = config.messageReturn ?? {};
  if (mrEnabled) {
    const mrConfig2 = config.messageReturn ?? {};
    const stateFile = resolveStatePath(config.statePath);
    const ledgerFilePath = mrConfig2.ledgerFilePath ?? (typeof stateFile === "string" ? join4(dirname4(stateFile), "return-pending.jsonl") : void 0);
    const ledger = createReturnLedger({ filePath: ledgerFilePath, log: (event, detail) => log("return-ledger." + event, detail) });
    const builtinWakeEnabled = typeof mrConfig2.onDelivery !== "function" && mrConfig2.wake !== false;
    const deliver = async (delivery) => {
      const rec = ledger.recordPending(delivery);
      if (rec.status === "delivered") return true;
      if (rec.duplicate !== true && delivery.type === "worker_done") {
        const runId = typeof delivery.runId === "string" && delivery.runId !== "" ? delivery.runId : void 0;
        const callerSessionId2 = runId ? hub.wakeTargetSessionFor(runId) : void 0;
        const payload = deliveryPayloadRecord(delivery.payload);
        const payloadDispatchId = payload && typeof payload.dispatchId === "string" && payload.dispatchId !== "" ? payload.dispatchId : void 0;
        const dispatchId = payloadDispatchId ?? hub.externalDispatchIdForHandle(typeof delivery.fromHandle === "string" ? delivery.fromHandle : void 0) ?? hub.externalDispatchIdForRun(runId);
        const workerSessionId = hub.workerSessionForExternal(dispatchId, runId);
        try {
          hub.externalEvents.append({
            source: "orca-hub",
            type: "worker-result",
            at: (/* @__PURE__ */ new Date()).toISOString(),
            ...runId !== void 0 ? { runId } : {},
            ...dispatchId !== void 0 ? { dispatchId } : {},
            ...workerSessionId !== void 0 ? { workerSessionId } : {},
            ...callerSessionId2 !== void 0 ? { callerSessionId: callerSessionId2 } : {},
            ...typeof delivery.subject === "string" && delivery.subject !== "" ? { subject: delivery.subject } : {},
            detail: { deliveryType: "worker_done" }
          }, "worker-result:" + rec.requestId);
        } catch {
        }
      }
      let deliverer;
      if (typeof mrConfig2.onDelivery === "function") deliverer = mrConfig2.onDelivery;
      else if (builtinWakeEnabled) {
        deliverer = async (d) => {
          const deliveryKey = rec.requestId;
          if (hub.returnAffinity.hasWoken(deliveryKey)) return true;
          const sessionId = hub.wakeTargetSessionFor(typeof d.runId === "string" ? d.runId : void 0);
          if (!sessionId) throw new Error("no session affinity (ledger-only)");
          const woke = await deliverBuiltinWake(host, sessionId, d);
          if (!woke.ok) throw new Error(String(woke.reason ?? "wake failed").slice(0, 200));
          if (woke.flushed === false) log("return.wake.flush-false", { runId: d.runId ?? null, deliveryKey });
          hub.returnAffinity.markWoken(deliveryKey);
          try {
            hub.returnAffinity.flush();
          } catch {
          }
          return true;
        };
      }
      if (!deliverer) {
        ledger.markFailed(rec.requestId, "no deliverer configured (ledger-only sink)");
        return false;
      }
      try {
        const ok = await deliverer(delivery);
        if (ok) {
          ledger.markDelivered(rec.requestId);
          return true;
        }
        ledger.markFailed(rec.requestId, "deliverer reported failure");
        return false;
      } catch (error) {
        ledger.markFailed(rec.requestId, String(error.message).slice(0, 200));
        return false;
      }
    };
    const watcher = createMessageReturnWatcher({
      // W2393: the peek/consume --terminal is the hub's coordinator terminal
      // HANDLE, resolved fresh at every launch (a late-appearing autoSender
      // handle is picked up on the next window). W2401: sync value when the
      // cache holds a handle (zero extra CLI); a Promise (liveness-verified
      // re-resolution) only when the cache is empty or was just invalidated.
      terminalHandleProvider: () => {
        const cached = hub.senderHandle;
        if (cached) return cached;
        return hub.ensureSenderHandle().catch(() => void 0);
      },
      // W2401: a peek window that fails with stable_pane_required means the
      // cached handle died — drop it so the next relaunch re-resolves.
      onTerminalInvalid: () => {
        hub.invalidateSender();
      },
      // Injectable spawnFn lives on config.watcher (tests); live default is nodeSpawn.
      spawnFn: typeof mrConfig2.watcher?.spawnFn === "function" ? mrConfig2.watcher.spawnFn : (binary, args) => nodeSpawn4(binary, args, { windowsHide: true, env: process.env, cwd: process.env.ORCA_CWD ?? process.env.USERPROFILE }),
      log: (event, detail) => log(event, detail),
      onDelivery: (delivery) => {
        void deliver(delivery).catch(() => {
        });
      },
      onState: (state) => {
        try {
          mrConfig2.onReturnState?.(state);
        } catch {
        }
        if (state.state === "reconciled-required") log("return.reconciled-required", state);
      },
      config: {
        binary: typeof mrConfig2.watcher?.binary === "string" && mrConfig2.watcher.binary !== "" ? mrConfig2.watcher.binary : typeof config.binary === "string" && config.binary !== "" ? config.binary : void 0,
        // undefined → watcher defaults to the adapter's resolveOrcaBinary
        ...mrConfig2.watcher,
        // W2337 blocker B (W2336 review N2/N3): consumeFn lives INSIDE config —
        // as a top-level option the watcher never read it (live consume calls
        // were 0). The call is a default-mode check (no --all, no --peek): help
        // orchestration_check.txt says --all "does not mark read"; the default
        // mode CONSUMES the batch under the run's own --terminal identity, so
        // the next peek window comes back empty and the reopen loop stops
        // instead of merely being rate-limited.
        // W2339 (W2338 blocker): the consume step must NOT go through
        // hub.checkMail — that records the returned messages as "Bot-consumed"
        // and flips the pending records the watcher JUST wrote into delivered
        // (same dedup key), so return-pending comes back empty. It calls the
        // dedicated consumeMailForReturn: adapter only, no ledger, no journal.
        consumeFn: (spec) => {
          const handle = hub.senderHandle;
          if (!handle || typeof hub.consumeMailForReturn !== "function") return;
          void hub.consumeMailForReturn({ terminal: handle, run: spec.runId }).catch(() => {
          });
        }
      }
    });
    hub.returnLedger = ledger;
    hub.returnWatcher = watcher;
    hub.onReturnDelivery = async (delivery) => deliver(delivery);
    if (!hub.senderHandle && typeof hub.adapter.ensureSender === "function") {
      void hub.adapter.ensureSender().catch((error) => {
        log("return.sender.unresolved", { error: String(error.message).slice(0, 200) });
      });
    }
    for (const run of mrConfig2.runs ?? []) {
      try {
        watcher.start(run);
      } catch (error) {
        log("return.start.failed", { runId: run.runId, error: String(error.message) });
      }
    }
    try {
      const configured = new Set((mrConfig2.runs ?? []).map((r) => r.runId));
      const reconcileIds = /* @__PURE__ */ new Set();
      for (const runId of ledger.knownPendingRunIds()) reconcileIds.add(runId);
      try {
        for (const binding of hub.listBindings()) {
          if (typeof binding.runId === "string" && binding.runId.trim() !== "") reconcileIds.add(binding.runId);
        }
      } catch (error) {
        log("return.reconcile.bindings.failed", { error: String(error.message).slice(0, 200) });
      }
      for (const runId of reconcileIds) {
        if (configured.has(runId)) continue;
        try {
          watcher.start({ runId });
          log("return.reconciled.watcher", { runId });
        } catch (error) {
          log("return.reconcile.failed", { runId, error: String(error.message) });
        }
      }
    } catch (error) {
      log("return.reconcile.failed", { error: String(error.message) });
    }
    disposers.push(() => watcher.dispose());
    result.messageReturn = true;
    log("return.enabled", { runs: (mrConfig2.runs ?? []).length, ledgerFilePath });
  }
  return {
    result,
    dispose() {
      for (const dispose of disposers) {
        try {
          dispose();
        } catch {
        }
      }
    }
  };
}
async function apply(ctx, config = {}) {
  const { dispose } = await attach(ctx, config);
  console.log("[dsh-orca-hub] dsh_orca_hub registered (bundle tool, single entry \u2014 W2319)");
  return dispose;
}
export {
  ORCA_HUB_OUTPUT_SCHEMA,
  ORCA_HUB_PARAMETER_SCHEMA,
  ORCA_VERBS,
  OrcaAdapter,
  OrcaAdapterBrowser,
  OrcaAdapterComputer,
  OrcaAdapterCore,
  OrcaAdapterEmulator,
  OrcaAdapterGoogle,
  OrcaAdapterJira,
  OrcaAdapterLinear,
  OrcaAdapterReadonly,
  OrcaAdapterSlack,
  OrcaAdapterT3d,
  OrcaHubError,
  OrcaJournal,
  OrcaRunBindings,
  apply,
  arrayField,
  attach,
  createDsBotPluginSpec,
  createDshOrcaTool,
  createOrcaAdapter,
  createOrcaHub,
  createOrcaHubHandler,
  defaultSpawn,
  defaultStatePath,
  inject,
  isRecord,
  losslessValue,
  name,
  nestedRecord,
  normalizeRun,
  normalizeTask,
  normalizeWorker,
  orcaFailure,
  parseOrcaJson,
  redactDeep,
  redactSecretKeys,
  redactUrlUserInfo,
  registerDsBotPlugin,
  resolveDsBotPluginsService,
  resolveOrcaBinary,
  resolveStatePath,
  stringField
};
//# sourceMappingURL=index.mjs.map
