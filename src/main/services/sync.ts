import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type Database from 'better-sqlite3'
import { getSettings, getSupabaseAnonKeyEnc } from '../db/repositories/settingsRepo'
import { decryptSecret } from './secrets'
import { getInvoice } from '../db/repositories/invoicesRepo'
import { getQuotation } from '../db/repositories/quotationsRepo'
import { getCustomer } from '../db/repositories/customersRepo'
import { getProduct } from '../db/repositories/productsRepo'

interface OutboxRow {
  id: number
  table_name: string
  row_id: number
  operation: string
  payload: string
}

function camelToSnakeRow(obj: object): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(obj)) {
    if (key === 'items') continue
    const snake = key.replace(/[A-Z]/g, (m) => '_' + m.toLowerCase())
    out[snake] = value
  }
  return out
}

export function getSupabaseClient(db: Database.Database): SupabaseClient | null {
  const settings = getSettings(db)
  const enc = getSupabaseAnonKeyEnc(db)
  if (!settings.supabaseUrl || !enc) return null
  const key = decryptSecret(enc)
  return createClient(settings.supabaseUrl, key)
}

export function getPendingSyncCount(db: Database.Database): number {
  const row = db
    .prepare('SELECT COUNT(*) as c FROM sync_outbox WHERE synced_at IS NULL')
    .get() as { c: number }
  return row.c
}

export function getLastSyncInfo(db: Database.Database): {
  lastSyncedAt: string | null
  lastError: string | null
} {
  const synced = db
    .prepare('SELECT MAX(synced_at) as t FROM sync_outbox WHERE synced_at IS NOT NULL')
    .get() as { t: string | null }
  const errored = db
    .prepare('SELECT last_error as e FROM sync_outbox WHERE last_error IS NOT NULL ORDER BY id DESC LIMIT 1')
    .get() as { e: string | null } | undefined
  return { lastSyncedAt: synced.t, lastError: errored?.e ?? null }
}

async function syncOne(db: Database.Database, client: SupabaseClient, row: OutboxRow): Promise<void> {
  if (row.operation === 'delete') {
    const { error } = await client.from(row.table_name).delete().eq('id', row.row_id)
    if (error) throw new Error(error.message)
    return
  }

  if (row.table_name === 'invoices') {
    const invoice = getInvoice(db, row.row_id)
    if (!invoice) return
    const { items, ...header } = invoice
    const { error } = await client.from('invoices').upsert(camelToSnakeRow(header))
    if (error) throw new Error(error.message)
    await client.from('invoice_items').delete().eq('invoice_id', invoice.id)
    if (items.length > 0) {
      const itemRows = items.map((item) => ({ ...camelToSnakeRow(item), invoice_id: invoice.id }))
      const { error: itemsError } = await client.from('invoice_items').insert(itemRows)
      if (itemsError) throw new Error(itemsError.message)
    }
    return
  }

  if (row.table_name === 'quotations') {
    const quotation = getQuotation(db, row.row_id)
    if (!quotation) return
    const { items, ...header } = quotation
    const { error } = await client.from('quotations').upsert(camelToSnakeRow(header))
    if (error) throw new Error(error.message)
    await client.from('quotation_items').delete().eq('quotation_id', quotation.id)
    if (items.length > 0) {
      const itemRows = items.map((item) => ({ ...camelToSnakeRow(item), quotation_id: quotation.id }))
      const { error: itemsError } = await client.from('quotation_items').insert(itemRows)
      if (itemsError) throw new Error(itemsError.message)
    }
    return
  }

  if (row.table_name === 'customers') {
    const customer = getCustomer(db, row.row_id)
    if (!customer) return
    const { error } = await client.from('customers').upsert(camelToSnakeRow(customer))
    if (error) throw new Error(error.message)
    return
  }

  if (row.table_name === 'products') {
    const product = getProduct(db, row.row_id)
    if (!product) return
    const { error } = await client.from('products').upsert(camelToSnakeRow(product))
    if (error) throw new Error(error.message)
  }
}

export async function flushOutbox(
  db: Database.Database
): Promise<{ synced: number; error: string | null }> {
  const client = getSupabaseClient(db)
  if (!client) return { synced: 0, error: 'Supabase is not configured yet.' }

  const rows = db
    .prepare('SELECT * FROM sync_outbox WHERE synced_at IS NULL ORDER BY id ASC LIMIT 200')
    .all() as OutboxRow[]

  let synced = 0
  for (const row of rows) {
    try {
      await syncOne(db, client, row)
      db.prepare("UPDATE sync_outbox SET synced_at = datetime('now'), last_error = NULL WHERE id = ?").run(
        row.id
      )
      synced++
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      db.prepare('UPDATE sync_outbox SET last_error = ? WHERE id = ?').run(message, row.id)
      // Stop at the first failure so the outbox stays strictly ordered; the
      // next scheduled/manual sync retries from the same row.
      return { synced, error: message }
    }
  }
  return { synced, error: null }
}
