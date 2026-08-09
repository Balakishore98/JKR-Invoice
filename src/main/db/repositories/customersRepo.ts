import type Database from 'better-sqlite3'
import type { Customer, CustomerInput } from '@shared/types'
import { queueSync } from '../outbox'

interface CustomerRow {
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
  notes: string | null
  is_active: number
  created_at: string
  updated_at: string
}

function toCustomer(row: CustomerRow): Customer {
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
    notes: row.notes,
    isActive: !!row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function listCustomers(db: Database.Database, search?: string): Customer[] {
  const rows = search
    ? (db
        .prepare(
          `SELECT * FROM customers WHERE is_active = 1 AND (name LIKE @q OR gstin LIKE @q OR city LIKE @q)
           ORDER BY name COLLATE NOCASE`
        )
        .all({ q: `%${search}%` }) as CustomerRow[])
    : (db
        .prepare('SELECT * FROM customers WHERE is_active = 1 ORDER BY name COLLATE NOCASE')
        .all() as CustomerRow[])
  return rows.map(toCustomer)
}

export function getCustomer(db: Database.Database, id: number): Customer | null {
  const row = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as CustomerRow | undefined
  return row ? toCustomer(row) : null
}

export function createCustomer(db: Database.Database, input: CustomerInput): Customer {
  const tx = db.transaction(() => {
    const result = db
      .prepare(
        `INSERT INTO customers (
          name, gstin, address_line1, address_line2, city, state, state_code, pincode,
          phone, email, notes, is_active
        ) VALUES (
          @name, @gstin, @addressLine1, @addressLine2, @city, @state, @stateCode, @pincode,
          @phone, @email, @notes, @isActive
        )`
      )
      .run({ ...input, isActive: input.isActive ? 1 : 0 })
    const customer = getCustomer(db, Number(result.lastInsertRowid))!
    queueSync(db, 'customers', customer.id, 'upsert', customer)
    return customer
  })
  return tx()
}

export function updateCustomer(
  db: Database.Database,
  id: number,
  input: Partial<CustomerInput>
): Customer {
  const tx = db.transaction(() => {
    const columnMap: Record<string, string> = {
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
      notes: 'notes',
      isActive: 'is_active'
    }
    const entries = Object.entries(input).filter(([key]) => key in columnMap)
    if (entries.length > 0) {
      const params: Record<string, unknown> = { id }
      const setClause = entries
        .map(([key, value]) => {
          params[key] = key === 'isActive' ? (value ? 1 : 0) : value
          return `${columnMap[key]} = @${key}`
        })
        .join(', ')
      db.prepare(
        `UPDATE customers SET ${setClause}, updated_at = datetime('now') WHERE id = @id`
      ).run(params)
    }
    const customer = getCustomer(db, id)!
    queueSync(db, 'customers', customer.id, 'upsert', customer)
    return customer
  })
  return tx()
}

export function deactivateCustomer(db: Database.Database, id: number): void {
  db.transaction(() => {
    db.prepare(
      "UPDATE customers SET is_active = 0, updated_at = datetime('now') WHERE id = ?"
    ).run(id)
    queueSync(db, 'customers', id, 'upsert', { id, isActive: false })
  })()
}
