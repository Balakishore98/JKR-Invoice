import type Database from 'better-sqlite3'
import type { Product, ProductInput } from '@shared/types'
import { queueSync } from '../outbox'

interface ProductRow {
  id: number
  category: string | null
  description: string
  hsn_code: string | null
  default_rate: number | null
  unit: string
}

function toProduct(row: ProductRow): Product {
  return {
    id: row.id,
    category: row.category,
    description: row.description,
    hsnCode: row.hsn_code,
    defaultRate: row.default_rate,
    unit: row.unit
  }
}

export function listProducts(db: Database.Database, search?: string): Product[] {
  const rows = search
    ? (db
        .prepare(
          `SELECT * FROM products WHERE description LIKE @q OR hsn_code LIKE @q OR category LIKE @q
           ORDER BY description COLLATE NOCASE`
        )
        .all({ q: `%${search}%` }) as ProductRow[])
    : (db.prepare('SELECT * FROM products ORDER BY description COLLATE NOCASE').all() as ProductRow[])
  return rows.map(toProduct)
}

export function getProduct(db: Database.Database, id: number): Product | null {
  const row = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as ProductRow | undefined
  return row ? toProduct(row) : null
}

export function findHsnForDescription(db: Database.Database, description: string): string | null {
  const row = db
    .prepare('SELECT hsn_code FROM products WHERE description = ? COLLATE NOCASE')
    .get(description) as { hsn_code: string | null } | undefined
  return row?.hsn_code ?? null
}

export function createProduct(db: Database.Database, input: ProductInput): Product {
  const tx = db.transaction(() => {
    const result = db
      .prepare(
        `INSERT INTO products (category, description, hsn_code, default_rate, unit)
         VALUES (@category, @description, @hsnCode, @defaultRate, @unit)`
      )
      .run(input)
    const product = getProduct(db, Number(result.lastInsertRowid))!
    queueSync(db, 'products', product.id, 'upsert', product)
    return product
  })
  return tx()
}

export function updateProduct(
  db: Database.Database,
  id: number,
  input: Partial<ProductInput>
): Product {
  const tx = db.transaction(() => {
    const columnMap: Record<string, string> = {
      category: 'category',
      description: 'description',
      hsnCode: 'hsn_code',
      defaultRate: 'default_rate',
      unit: 'unit'
    }
    const entries = Object.entries(input).filter(([key]) => key in columnMap)
    if (entries.length > 0) {
      const params: Record<string, unknown> = { id, ...input }
      const setClause = entries.map(([key]) => `${columnMap[key]} = @${key}`).join(', ')
      db.prepare(
        `UPDATE products SET ${setClause}, updated_at = datetime('now') WHERE id = @id`
      ).run(params)
    }
    const product = getProduct(db, id)!
    queueSync(db, 'products', product.id, 'upsert', product)
    return product
  })
  return tx()
}

export function deleteProduct(db: Database.Database, id: number): void {
  db.transaction(() => {
    db.prepare('DELETE FROM products WHERE id = ?').run(id)
    queueSync(db, 'products', id, 'delete', { id })
  })()
}
