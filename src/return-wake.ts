/**
 * W2698/W2701 (W2693 option A): in-process return-delivery wake.
 *
 * The message-return watcher hands a delivery to the ledger + deliver() path.
 * Without an explicit onDelivery callback (YAML configs cannot provide
 * functions) the bundle provides a built-in deliverer: resolve the session
 * that used the hub tool (return-affinity) and push a schedule-sourced user
 * message into that live Agent via agent.followup() — the same primitive
 * ds-bot deliverWake and dsh-schedule use. Zero new process, zero port,
 * zero extra polling. Failure leaves the ledger record pending (markFailed)
 * for the return-pending reconciliation net.
 */
import { randomUUID } from 'node:crypto'

export interface WakeAgentLike {
  id?: unknown
  session?: unknown
  followup?: (message: unknown) => void
  send?: (...args: unknown[]) => unknown
  inbox?: { enqueue?: (message: unknown) => void; splice?: (...args: unknown[]) => unknown }
}

export interface BuiltinWakeResult {
  ok: boolean
  reason?: string
  /** Present when ok:true — false means the message was enqueued into the live Agent inbox but the Session flush did not acknowledge (W2703: still counts as a successful wake; retries are blocked by the delivery-key woken set). */
  flushed?: boolean
}

/** Render one delivery as the schedule-style user message the wake carries. */
export function frameReturnDelivery(delivery: Record<string, unknown>): string {
  const subject = String(delivery.subject ?? '(no subject)')
  const body = String(delivery.body ?? '').slice(0, 1200)
  const runId = typeof delivery.runId === 'string' ? delivery.runId : ''
  const deliveryId = String(delivery.deliveryId ?? delivery.messageId ?? '')
  return [
    '【Orca 回流交付】' + subject + (runId ? '（run ' + runId + '）' : ''),
    body,
    '',
    '（Orca worker 的交付已记入 return-pending 账本；runId: ' + (runId || '-') + ' · deliveryId: ' + (deliveryId || '-') + '）',
  ].join('\n')
}

/**
 * Build a UserMessage equivalent to @deepseek-ai/dsh-llm createUserMessage:
 * { id, role:'user', content:[{type:'text',text}], source:{kind:'schedule'} },
 * detached and deep-frozen. Constructed locally so the plugin bundle keeps
 * zero runtime imports of host packages.
 */
export function createWakeMessage(text: string): Record<string, unknown> {
  const message = {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'schedule' },
  }
  return deepFreeze(message) as unknown as Record<string, unknown>
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value as object)) deepFreeze((value as Record<string, unknown>)[key])
    Object.freeze(value)
  }
  return value
}

/**
 * Resolve the live Agent of one Session from the host cordis ctx.
 * 1) ctx.get('sessionController').resolveAgent(sessionId) — the kernel service
 *    (may resume a cold Session) → { agent } | { error }.
 * 2) ctx.get('agents').get(sessionId) — the live AgentRegistry lookup.
 */
export async function resolveWakeAgent(host: unknown, sessionId: string): Promise<WakeAgentLike | undefined> {
  const ctx = host as { get?: (name: string) => unknown } | undefined
  try {
    const controller = ctx?.get?.('sessionController') as { resolveAgent?: (id: string) => Promise<unknown> } | undefined
    if (controller && typeof controller.resolveAgent === 'function') {
      const result = await controller.resolveAgent(sessionId)
      if (result && typeof result === 'object') {
        const r = result as { agent?: WakeAgentLike; error?: unknown }
        if (r.agent) return r.agent
        if (!('error' in r) && typeof (r as WakeAgentLike).followup === 'function') return r as WakeAgentLike
      }
    }
  } catch { /* fall through to the live registry */ }
  try {
    const agents = ctx?.get?.('agents') as { get?: (id: string) => unknown } | undefined
    const a = agents && typeof agents.get === 'function' ? agents.get(sessionId) : undefined
    if (a && typeof (a as PromiseLike<unknown>).then === 'function') return (await a) as WakeAgentLike | undefined
    return a as WakeAgentLike | undefined
  } catch { return undefined }
}

/** Deliver one return delivery to one session: followup → send → inbox.enqueue/splice, then flush. */
export async function deliverBuiltinWake(host: unknown, sessionId: string | undefined, delivery: Record<string, unknown>): Promise<BuiltinWakeResult> {
  if (!sessionId) return { ok: false, reason: 'no session affinity (ledger-only)' }
  const agent = await resolveWakeAgent(host, sessionId)
  if (!agent) return { ok: false, reason: 'session agent unavailable: ' + sessionId }
  const message = createWakeMessage(frameReturnDelivery(delivery))
  try {
    if (typeof agent.followup === 'function') agent.followup(message)
    else if (typeof agent.send === 'function') await agent.send(message, 'next-turn', true)
    else if (agent.inbox && typeof agent.inbox.enqueue === 'function') agent.inbox.enqueue(message)
    else if (agent.inbox && typeof agent.inbox.splice === 'function') agent.inbox.splice('next-turn', Number.MAX_SAFE_INTEGER, 0, [message])
    else return { ok: false, reason: 'session agent cannot accept messages' }
    // W2703: the followup already enqueued the message into the live Agent inbox.
    // A false/rejected flush is only a persistence-acknowledgement gap, NOT a wake
    // failure: reporting failure would leave the ledger pending and a retry would
    // enqueue a second wake message. Report flushed:false and let the delivery-key
    // woken set block any retry.
    let flushed: boolean | undefined
    try {
      const sessions = (host as { get?: (name: string) => unknown } | undefined)?.get?.('sessions') as { flush?: (session: unknown) => unknown } | undefined
      if (sessions && typeof sessions.flush === 'function') {
        flushed = (await sessions.flush(agent.session)) !== false
      }
    } catch { flushed = false }
    return { ok: true, ...(flushed === undefined ? {} : { flushed }) }
  } catch (error) {
    return { ok: false, reason: String((error as Error)?.message ?? error).slice(0, 200) }
  }
}
