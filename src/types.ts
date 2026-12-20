export type OrcaAgentId = string

export interface OrcaRun {
  id: string
  objective?: string
  legacy?: boolean
  [key: string]: unknown
}

export interface OrcaTask {
  id: string
  status: string
  title?: string
  task_title?: string
  display_name?: string
  spec?: string
  assignee_handle?: string
  [key: string]: unknown
}

export interface OrcaWorker {
  dispatchId: string
  taskId?: string
  runId?: string
  state?: string
  stage?: string
  liveness?: string
  activity?: string
  agent?: string
  mode?: string
  terminal?: string
  workspace?: string
  id?: string
  task_id?: string
  run_id?: string
  [key: string]: unknown
}

export interface OrcaGate {
  id: string
  [key: string]: unknown
}

export interface OrcaCommandResult<T = unknown> {
  ok: boolean
  result?: T
  error?: { code?: string; message?: string; data?: Record<string, unknown> }
  [key: string]: unknown
}
