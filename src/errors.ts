export type OrcaHubErrorCode =
  | 'not-configured'
  | 'no-sender'
  | 'no-agent'
  | 'spawn-failed'
  | 'unparseable'
  | 'not-found'
  | 'invalid-argument'
  | 'runtime-error'
  | 'unsupported'
  | 'policy'

export class OrcaHubError extends Error {
  readonly code: OrcaHubErrorCode
  readonly detail?: Record<string, unknown>

  constructor(code: OrcaHubErrorCode, message: string, detail?: Record<string, unknown>) {
    super(message)
    this.name = 'OrcaHubError'
    this.code = code
    this.detail = detail
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * W2129: redact URL userinfo (scheme://user:password@host → scheme://***@host)
 * before CLI output lands in an error receipt. Orca command lines can carry
 * authenticated URLs (git remotes, webhooks) and stderr/stdout echoes them verbatim.
 */
export function redactUrlUserInfo(text: string): string {
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/\s@]+:[^/\s@]+@/gi, '$1***@')
}

/** W2131 A5: deep-redact every string in a receipt value (objects/arrays/nested). */
export function redactDeep(value: unknown): unknown {
  return redactSecretKeys(value, undefined, new Set())
}

/** W2269 阻断：翻页令牌放行清单——Gmail/Drive/Calendar 翻页依赖 nextPageToken，
 * nextCursor/continuationToken 同类。这些是 opaque 分页游标不是秘密，必须原样透传，
 * 否则四个老动作翻页会断。键名精确匹配（锚定整词），先于秘密键判定。 */
const PAGINATION_KEY_RE = /^(nextpagetoken|nextcursor|continuationtoken)$/i

/** W2263 建议3＋W2269 建议2：按键名脱敏——键名命中秘密形态的值整值替换 [REDACTED]。
 * W2269 建议2②：键名清单加宽（privateKey/bearer/session_id/pwd）；①：数字与布尔同样遮蔽；
 * ③：字符串值形态识别（GitHub/OpenAI/AWS 令牌、JWT、PEM 私钥、Bearer 头、Orca 配对码）——
 * 普通键名下的秘密值也拦；④：字符串里命中的秘密形态整段替换。计数器复数形态
 * （prompt_tokens/total_tokens）与翻页令牌（PAGINATION_KEY_RE）不误伤。 */
/** W2286 阻断＋建议4：键名规则收窄——
 * - session[-_]?id$ 删除（阻断：orcaSessionId 是 agent 编排标识键不是秘密）
 * - pwd 删除（env.PWD 不是秘密；pwdChanged 计数键被误伤）
 * - token 收窄为 token$ 或 token 后跟分隔符/大写（tokenCount/tokenName 放行）
 * - credential 收窄同理
 * - bearer 保留为键名（bearerToken 已被 token$ 覆盖；裸 bearer 键仍拦）
 * - 放行清单：PASSTHROUGH_KEY_RE（runId/dispatchId/terminal handle/orcaSessionId 等标识键）
 */
const PASSTHROUGH_KEY_RE = /^(run[-_]?id|dispatch[-_]?id|terminal[-_]?handle|orcasession[-_]?id|agent[-_]?session[-_]?id|task[-_]?id|gate[-_]?id|request[-_]?id|message[-_]?id|item[-_]?id|handle|runid|dispatchid|terminalhandle|orcasessionid)$/i
/** W2286 建议4：计数/尺寸/索引键放行——tokenCount/credentialsCount/pwdChanged/env.PWD
   * 等元数据键不是秘密，值（通常是 number/boolean）必须原样出站。锚定后缀。 */

/** W2286 建议4：计数键放行——tokenCount/credentialsCount/pwdChanged/prompt_tokens/
   * total_tokens 等元数据计数键不是秘密。后缀锚定。 */
const COUNTER_KEY_RE = /(?:count|total|changed|number|length|size)$/i
/** W2286 建议4＋W2312 item 9：token 收窄为 token$ 或后跟分隔符/空白——
   * accessToken/refresh_token/GITHUB_TOKEN/token_value 被抹；tokenCount/tokenLimit/
   * tokenName/tokenEstimate/tokenizer/prompt_tokens 放行（计数类另有 COUNTER_KEY_RE 兜底）。 */
const SECRET_KEY_RE = /token$|token(?=[-_:.\s])|authorization|cookie|api[-_]?key|secret|credential|creds(?:$|[-_])|pass(?:wo?rd|phrase)|private[-_]?key|access[-_]?key$|signing[-_]?key$|jwt(?:$|[-_])|csrf(?:$|[-_])|(?<![a-z])bearer(?![a-z])/i
/** W2286 建议3：值形态层收紧——
 * - Bearer 后要求 ≥20 chars 且含至少一个数字（"the bearer responsibility" 不被改写）
 * - sk- 要求后续含至少一个数字（sk-outline-chapter-draft-v2.md 文件名放行）
 * - ④：--token "ab cd ef" 引号内整段抹（不只到第一个空格）
 */
const SECRET_STRING_RE = /(--(?:token|api-key|secret|passwo?rd)[=\s])(?:"[^"]*"|\S+)/gi

/** W2269 建议2③：值形态识别——不看键名，字符串值本身长得像秘密就整段抹。 */
const SECRET_VALUE_SHAPES: Array<[RegExp, string]> = [
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, '[REDACTED]'],
  // W2312 item 1（阻断修复）：sk- ≥20 位、含至少一个数字且至少一个大写字母、允许连字符——
  // sk-ant-…/sk-proj-… 等带连字符真密钥被抹；sk-outline-2026-budget-review-final.md（全小写文件名）放行。
  [/\bsk-(?=[A-Za-z0-9_-]{20,})(?=[A-Za-z0-9_-]*[0-9])(?=[A-Za-z0-9_-]*[A-Z])[A-Za-z0-9_-]+\b/g, '[REDACTED]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED]'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED]'],
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED:private-key]'],
  [/\b(Bearer)\s+(?=[A-Za-z0-9._~+/=-]{20,})(?=[A-Za-z0-9._~+/=-]*[0-9])[A-Za-z0-9._~+/=-]+/gi, '$1 [REDACTED]'], // W2286 建议3: must contain a digit
  [/\b(orca:\/\/pair\?)\S+/gi, '$1[REDACTED]'],
  // W2312 item 8（四缺口剩余）：Slack 令牌 / GitHub fine-grained PAT / Cookie 认证头 / token= 查询参数 / -p 长值
  [/\bxox[bpars]-[A-Za-z0-9-]{10,}\b/g, '[REDACTED]'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[REDACTED]'],
  // W2315 item 5：Cookie: 收窄——仅键=值形态（含 =）才抹，抹到第一个分号或行尾；散文句（无 =）原样。
  [/\b((?:Set-)?Cookie:)\s*[A-Za-z0-9._-]+=[^;\"\n]{4,}/gi, '$1 [REDACTED]'],
  [/\b(token=)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]'],
  // W2315 阻断修复：-p 限定数据库客户端命令（mysql/mysqldump/psql）且 -p<值> 紧贴无空格（带空格时 mysql 把下一个词当库名，不是密码）；mkdir -p 等路径用法不在名单、原样。
  [/\b((?:mysql|mysqldump|psql)\b[^"'\n]{0,120}?\s-p)([A-Za-z0-9+/_=-]{8,})/gi, '$1[REDACTED]'],
]

function redactSecretShapes(text: string): string {
  let out = text
  for (const [re, replacement] of SECRET_VALUE_SHAPES) out = out.replace(re, replacement)
  return out
}

export function redactSecretKeys(value: unknown, key: string | undefined, seen: Set<unknown>): unknown {
  // W2269 阻断：翻页令牌先放行（opaque 游标非秘密），再判秘密键。
  // W2286 建议2：标识键（runId/dispatchId/terminal handle/orcaSessionId 等）先放行——
  // 这些是编排链路必需的标识符，必须原样出站，不是秘密。
  const paginated = key !== undefined && PAGINATION_KEY_RE.test(key)
  const passthrough = key !== undefined && PASSTHROUGH_KEY_RE.test(key)
  const isCounter = key !== undefined && COUNTER_KEY_RE.test(key)
  const secretKey = !paginated && !passthrough && !isCounter && key !== undefined && SECRET_KEY_RE.test(key)
  if (typeof value === 'string') {
    if (secretKey) return '[REDACTED]'
    let out = redactUrlUserInfo(value)
    out = redactSecretShapes(out)
    out = out.replace(SECRET_STRING_RE, '$1[REDACTED]')
    return out
  }
  if (Array.isArray(value)) {
    if (secretKey) return '[REDACTED]'
    if (seen.has(value)) return '[REDACTED:cycle]'
    seen.add(value)
    const out = value.map((item) => redactSecretKeys(item, key, seen))
    seen.delete(value)
    return out
  }
  if (typeof value === 'object' && value !== null) {
    if (secretKey) return '[REDACTED]'
    if (seen.has(value)) return '[REDACTED:cycle]'
    seen.add(value)
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) out[k] = redactSecretKeys(v, k, seen)
    seen.delete(value)
    return out
  }
  // W2269 建议2①：数字/布尔在秘密键下同样遮蔽。
  return secretKey ? '[REDACTED]' : value
}
