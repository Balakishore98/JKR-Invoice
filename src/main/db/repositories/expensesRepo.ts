import type Database from 'better-sqlite3'
import type { Expense, ExpenseInput } from '@shared/types'
import { queueSync } from '../outbox'

interface ExpenseRow {
  id: number
  expense_date: string
  category: string
  description: string | null
  vendor_id: number | null
  vendor_name: string | null
  amount: number
  gst_amount: number
  itc_eligible: number
  payment_mode: string | null
  reference: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

/**
 * Starting categories, so the first expense entered has sensible choices
 * instead of a blank box. Anything typed in becomes a category too.
 */
export const DEFAULT_EXPENSE_CATEGORIES = [
  'Salaries & wages',
  'Rent',
  'Electricity',
  'Machinery maintenance',
  'Tools & consumables',
  'Transport & freight',
  'Telephone & internet',
  'Bank charges',
  'Professional fees',
  'Insurance',
  'Office & stationery',
  'Fuel & travel',
  'Repairs',
  'Other'
]

function toExpense(row: ExpenseRow): Expense {
  return {
    id: row.id,
    expenseDate: row.expense_date,
    category: row.category,
    description: row.description,
    vendorId: row.vendor_id,
    vendorName: row.vendor_name,
    amount: row.amount,
    gstAmount: row.gst_amount,
    itcEligible: !!row.itc_eligible,
    paymentMode: row.payment_mode,
    reference: row.reference,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export interface ExpenseFilters {
  search?: string
  category?: string
  fromDate?: string
  toDate?: string
}

export function listExpenses(db: Database.Database, filters: ExpenseFilters = {}): Expense[] {
  const where: string[] = []
  const params: Record<string, string> = {}

  if (filters.search) {
    where.push('(description LIKE @q OR vendor_name LIKE @q OR reference LIKE @q OR notes LIKE @q)')
    params.q = `%${filters.search}%`
  }
  if (filters.category) {
    where.push('category = @category')
    params.category = filters.category
  }
  if (filters.fromDate) {
    where.push('expense_date >= @fromDate')
    params.fromDate = filters.fromDate
  }
  if (filters.toDate) {
    where.push('expense_date <= @toDate')
    params.toDate = filters.toDate
  }

  return (
    db
      .prepare(
        `SELECT * FROM expenses ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY expense_date DESC, id DESC`
      )
      .all(params) as ExpenseRow[]
  ).map(toExpense)
}

export function getExpense(db: Database.Database, id: number): Expense | null {
  const row = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) as ExpenseRow | undefined
  return row ? toExpense(row) : null
}

const PARAMS = (input: ExpenseInput): Record<string, string | number | null> => ({
  expenseDate: input.expenseDate,
  category: input.category,
  description: input.description ?? null,
  vendorId: input.vendorId ?? null,
  vendorName: input.vendorName ?? null,
  amount: input.amount,
  gstAmount: input.gstAmount ?? 0,
  itcEligible: input.itcEligible ? 1 : 0,
  paymentMode: input.paymentMode ?? null,
  reference: input.reference ?? null,
  notes: input.notes ?? null
})

export function createExpense(db: Database.Database, input: ExpenseInput): Expense {
  const result = db
    .prepare(
      `INSERT INTO expenses (
         expense_date, category, description, vendor_id, vendor_name, amount, gst_amount,
         itc_eligible, payment_mode, reference, notes
       ) VALUES (
         @expenseDate, @category, @description, @vendorId, @vendorName, @amount, @gstAmount,
         @itcEligible, @paymentMode, @reference, @notes
       )`
    )
    .run(PARAMS(input))

  const expense = getExpense(db, Number(result.lastInsertRowid))!
  queueSync(db, 'expenses', expense.id, 'upsert', expense)
  return expense
}

export function updateExpense(db: Database.Database, id: number, input: ExpenseInput): Expense {
  db.prepare(
    `UPDATE expenses SET
       expense_date = @expenseDate, category = @category, description = @description,
       vendor_id = @vendorId, vendor_name = @vendorName, amount = @amount,
       gst_amount = @gstAmount, itc_eligible = @itcEligible, payment_mode = @paymentMode,
       reference = @reference, notes = @notes, updated_at = datetime('now')
     WHERE id = @id`
  ).run({ id, ...PARAMS(input) })

  const expense = getExpense(db, id)!
  queueSync(db, 'expenses', id, 'upsert', expense)
  return expense
}

export function deleteExpense(db: Database.Database, id: number): void {
  db.prepare('DELETE FROM expenses WHERE id = ?').run(id)
  queueSync(db, 'expenses', id, 'delete', { id })
}

/** Known categories: the defaults plus anything already used. */
export function expenseCategories(db: Database.Database): string[] {
  const used = (
    db
      .prepare("SELECT DISTINCT category c FROM expenses WHERE category <> '' ORDER BY c")
      .all() as { c: string }[]
  ).map((r) => r.c)
  return [...new Set([...DEFAULT_EXPENSE_CATEGORIES, ...used])].sort((a, b) =>
    a.localeCompare(b)
  )
}
