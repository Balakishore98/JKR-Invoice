import type Database from 'better-sqlite3'

export type SyncOperation = 'upsert' | 'delete'

/**
 * Queues a row change for the background Supabase sync. Called from inside
 * the same write transaction as the actual table mutation so the outbox
 * entry can never drift from what was really persisted locally.
 */
export function queueSync(
  db: Database.Database,
  tableName: string,
  rowId: number,
  operation: SyncOperation,
  payload: unknown
): void {
  db.prepare(
    `INSERT INTO sync_outbox (table_name, row_id, operation, payload) VALUES (?, ?, ?, ?)`
  ).run(tableName, rowId, operation, JSON.stringify(payload))
}
