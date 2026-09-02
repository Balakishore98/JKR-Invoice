import type Database from 'better-sqlite3'
import type { Vendor, VendorInput } from '@shared/types'
import { queueSync } from '../outbox'

interface VendorRow {
  id: number
  name: string
  gstin: string | null
  address_line1: string | null
  address_line2: string | null
  city: string | null
  state: string | null
  state_code: string | null
  pincode: string | null
  phone: string | null
  email: string | null
  contact_person: string | null
  category: string | null
  payment_terms_days: number
  opening_balance: number
  notes: string | null
  is_active: number
  created_at: string
  updated_at: string
}

function toVendor(row: VendorRow): Vendor {
  return {
    id: row.id,
    name: row.name,
    gstin: row.gstin,
    addressLine1: row.address_line1,
    addressLine2: row.address_line2,
    city: row.city,
    state: row.state,
    stateCode: row.state_code,
    pincode: row.pincode,
    phone: row.phone,
    email: row.email,
    contactPerson: row.contact_person,
    category: row.category,
    paymentTermsDays: row.payment_terms_days,
    openingBalance: row.opening_balance,
    notes: row.notes,
    isActive: !!row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function listVendors(db: Database.Database, search?: string): Vendor[] {
  const rows = search
    ? (db
        .prepare(
          `SELECT * FROM vendors
           WHERE is_active = 1 AND (name LIKE @q OR gstin LIKE @q OR city LIKE @q OR category LIKE @q)
           ORDER BY name COLLATE NOCASE`
        )
        .all({ q: `%${search}%` }) as VendorRow[])
    : (db
        .prepare('SELECT * FROM vendors WHERE is_active = 1 ORDER BY name COLLATE NOCASE')
        .all() as VendorRow[])
  return rows.map(toVendor)
}

export function getVendor(db: Database.Database, id: number): Vendor | null {
  const row = db.prepare('SELECT * FROM vendors WHERE id = ?').get(id) as VendorRow | undefined
  return row ? toVendor(row) : null
}

const FIELDS = {
  name: 'name',
  gstin: 'gstin',
  addressLine1: 'address_line1',
  addressLine2: 'address_line2',
  city: 'city',
  state: 'state',
  stateCode: 'state_code',
  pincode: 'pincode',
  phone: 'phone',
  email: 'email',
  contactPerson: 'contact_person',
  category: 'category',
  paymentTermsDays: 'payment_terms_days',
  openingBalance: 'opening_balance',
  notes: 'notes'
} as const

export function createVendor(db: Database.Database, input: VendorInput): Vendor {
  const columns = Object.values(FIELDS)
  const result = db
    .prepare(
      `INSERT INTO vendors (${columns.join(', ')})
       VALUES (${columns.map((c) => `@${c}`).join(', ')})`
    )
    .run(
      Object.fromEntries(
        Object.entries(FIELDS).map(([key, column]) => [
          column,
          (input as Record<string, unknown>)[key] ?? null
        ])
      ) as Record<string, string | number | null>
    )

  const vendor = getVendor(db, Number(result.lastInsertRowid))!
  queueSync(db, 'vendors', vendor.id, 'upsert', vendor)
  return vendor
}

export function updateVendor(db: Database.Database, id: number, input: VendorInput): Vendor {
  const sets = Object.values(FIELDS).map((c) => `${c} = @${c}`)
  db.prepare(
    `UPDATE vendors SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = @id`
  ).run({
    id,
    ...Object.fromEntries(
      Object.entries(FIELDS).map(([key, column]) => [
        column,
        (input as Record<string, unknown>)[key] ?? null
      ])
    )
  } as Record<string, string | number | null>)

  const vendor = getVendor(db, id)!
  queueSync(db, 'vendors', id, 'upsert', vendor)
  return vendor
}

/**
 * Vendors are deactivated, never deleted: their purchase bills stay in the
 * ledger and a removed row would orphan them.
 */
export function deactivateVendor(db: Database.Database, id: number): void {
  db.prepare("UPDATE vendors SET is_active = 0, updated_at = datetime('now') WHERE id = ?").run(id)
  queueSync(db, 'vendors', id, 'upsert', { id, isActive: false })
}

/** Finds a vendor by name, or creates one. Used when importing bills in bulk. */
export function findOrCreateVendor(db: Database.Database, name: string): number {
  const key = name.trim()
  const existing = db
    .prepare('SELECT id FROM vendors WHERE name = ? COLLATE NOCASE')
    .get(key) as { id: number } | undefined
  if (existing) return existing.id

  const result = db.prepare('INSERT INTO vendors (name) VALUES (?)').run(key)
  return Number(result.lastInsertRowid)
}
