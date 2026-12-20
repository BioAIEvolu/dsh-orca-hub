import { OrcaHubError } from './errors.ts'
import type { OrcaHub } from './hub.ts'

/** W2127: shared handler helpers — split from tools.ts together with the P1
 * branch table so both files stay inside the 800-line budget. */

export interface HubToolDeps {
  hub: OrcaHub
  /** When true, disallow externally visible PR/merge/push actions (not exposed by this tool anyway). */
  allowExternalWrites?: boolean
}

export function fail(code: string, message: string, detail?: Record<string, unknown>) {
  return { ok: false, error: { code, message, ...(detail === undefined ? {} : { detail }) } }
}

export function requiredString(args: Record<string, unknown>, key: string): string {
  const value = args[key]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new OrcaHubError('invalid-argument', `action requires ${key}`)
  }
  return value
}

/** W2187 建议3：oneOf 键按动作校验分支。schema 的 oneOf 是全局声明（无 per-action
 *  类型），错误的分支必须在这里显式拒绝——不许收下再丢（W2186 实测 sheets-read 传
 *  tab:true、docs-comment 传 on:true 返回 ok 且命令行里没有它）。 */
export function typedArg<T extends string | boolean>(args: Record<string, unknown>, key: string, expect: 'string' | 'boolean', action: string): T | undefined {
  const value = args[key]
  if (value === undefined) return undefined
  if (typeof value !== expect) {
    throw new OrcaHubError('invalid-argument', `${action} ${key} must be ${expect === 'string' ? 'a string' : 'a boolean'} (got ${typeof value})`)
  }
  // W2233 建议5①：字符串分支拒空白串（与 requiredString 同纪律——空串发了等于没发）。
  if (expect === 'string' && (value as string).trim() === '') {
    throw new OrcaHubError('invalid-argument', `${action} ${key} must be a non-empty string (got an empty/whitespace string)`)
  }
  return value as T
}

/** W2283 Batch 1：编排动作的远端目标（--pairing-code/--environment），从 args 统一取值。 */
export function remoteOf(args: Record<string, unknown>): { pairingCode?: string; environment?: string } {
  return {
    pairingCode: typeof args.pairingCode === 'string' ? args.pairingCode : undefined,
    environment: typeof args.environment === 'string' ? args.environment : undefined,
  }
}
