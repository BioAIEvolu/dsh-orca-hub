export interface OrcaJournalEntry {
  at: number
  kind: string
  phase: 'planned' | 'done' | 'failed'
  op?: string
  runId?: string
  taskId?: string
  dispatchId?: string
  gateId?: string
  [key: string]: unknown
}

export interface OrcaJournalFilter {
  limit?: number
  kind?: string
  runId?: string
}

/**
 * Bounded in-memory ledger of hub operations, newest-first on read. This is the
 * queryable task-board surface for the DS Bot side: the hub appends one entry per
 * planned/done Orca operation and tools read it back through ledger-list.
 */
export class OrcaJournal {
  private entries: OrcaJournalEntry[] = []
  private readonly max: number

  constructor(max = 200) {
    this.max = Math.max(1, max)
  }

  append(entry: OrcaJournalEntry): void {
    this.entries.push(entry)
    if (this.entries.length > this.max) {
      this.entries.splice(0, this.entries.length - this.max)
    }
  }

  size(): number {
    return this.entries.length
  }

  list(filter: OrcaJournalFilter = {}): OrcaJournalEntry[] {
    let rows = this.entries
    if (filter.kind) rows = rows.filter((entry) => entry.kind === filter.kind)
    if (filter.runId) rows = rows.filter((entry) => entry.runId === filter.runId)
    const limit = typeof filter.limit === 'number' && filter.limit > 0 ? filter.limit : 50
    return rows.slice(-limit).reverse()
  }
}
