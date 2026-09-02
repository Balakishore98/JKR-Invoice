import type Database from 'better-sqlite3'
import type { LineItem, Purchase, PurchaseInput } from '@shared/types'
import { calculateTax, round2 } from '@shared/taxCalc'
import { queueSync } from '../outbox'

interface PurchaseRow {
  id: number
  bill_no: string
  bill_date: string
  received_date: string | null
  due_date: string | null
  vendor_id: number | null
  vendor_name: string
  vendor_gstin: string | null
  vendor_state_code: string | null
  subtotal: number
  discount_amount: number
  taxable_value: number
  cgst_rate: number
  cgst_amount: number
  sgst_rate: number
  sgst_amount: number
  igst_rate: number
  igst_amount: number
  freight_charges: number
  round_off: number
  net_total: number
  itc_eligible: number
  cost_type: string
  category: string | null
  status: string
  source: string
  notes: string | null
  created_at: string
  updated_at: string
  paid_amount?: number
}

export interface PurchaseFilters {
  search?: string
  vendorId?: number
  fromDate?: string
  toDate?: string
  status?: string
  costType?: string
}

function toPurchase(row: PurchaseRow, items: LineItem[]): Purchase {
  const paid = round2(row.paid_amount ?? 0)
  return {
    id: row.id,
    billNo: row.bill_no,
    billDate: row.bill_date,
    receivedDate: row.received_date,
    dueDate: row.due_date,
    vendorId: row.vendor_id,
    vendorName: row.vendor_name,
    vendorGstin: row.vendor_gstin,
    vendorStateCode: row.vendor_state_code,
    subtotal: row.subtotal,
    discountAmount: row.discount_amount,
    taxableValue: row.taxable_value,
    cgstRate: row.cgst_rate,
    cgstAmount: row.cgst_amount,
    sgstRate: row.sgst_rate,
    sgstAmount: row.sgst_amount,
    igstRate: row.igst_rate,
    igstAmount: row.igst_amount,
    freightCharges: row.freight_charges,
    roundOff: row.round_off,
    netTotal: row.net_total,
    itcEligible: !!row.itc_eligible,
    costType: row.cost_type === 'expense' ? 'expense' : 'goods',
    category: row.category,
    status: row.status as Purchase['status'],
    source: row.source,
    notes: row.notes,
    items,
    paidAmount: paid,
    balanceAmount: round2(row.net_total - paid),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/**
 * Every read joins in what has been paid so far.
 *
 * Payment is held in payment_allocations rather than on the bill, because one
 * cheque routinely settles several bills and one bill is often part-paid. A
 * "paid" flag on the row cannot express either.
 */
const PAID_SUBQUERY = `
  COALESCE((
    SELECT SUM(a.amount) FROM payment_allocations a
    JOIN payments p ON p.id = a.payment_id
    WHERE a.document_type = 'purchase' AND a.document_id = purchases.id AND p.direction = 'out'
  ), 0) AS paid_amount`

function itemsFor(db: Database.Database, purchaseId: number): LineItem[] {
  return (
    db
      .prepare('SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY si_no')
      .all(purchaseId) as {
      id: number
      si_no: number
      description: string
      hsn_code: string | null
      qty: number
      unit: string
      rate: number
      amount: number
    }[]
  ).map((item) => ({
    id: item.id,
    siNo: item.si_no,
    description: item.description,
    hsnCode: item.hsn_code,
    qty: item.qty,
    unit: item.unit,
    rate: item.rate,
    amount: item.amount
  }))
}

export function listPurchases(db: Database.Database, filters: PurchaseFilters = {}): Purchase[] {
  const where: string[] = []
  const params: Record<string, string | number> = {}

  if (filters.search) {
    where.push('(bill_no LIKE @q OR vendor_name LIKE @q OR notes LIKE @q)')
    params.q = `%${filters.search}%`
  }
  if (filters.vendorId) {
    where.push('vendor_id = @vendorId')
    params.vendorId = filters.vendorId
  }
  if (filters.fromDate) {
    where.push('bill_date >= @fromDate')
    params.fromDate = filters.fromDate
  }
  if (filters.toDate) {
    where.push('bill_date <= @toDate')
    params.toDate = filters.toDate
  }
  if (filters.status) {
    where.push('status = @status')
    params.status = filters.status
  }
  if (filters.costType) {
    where.push('cost_type = @costType')
    params.costType = filters.costType
  }

  const rows = db
    .prepare(
      `SELECT *, ${PAID_SUBQUERY} FROM purchases
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY bill_date DESC, id DESC`
    )
    .all(params) as PurchaseRow[]

  // The list view does not show line items, so they are not fetched per row.
  return rows.map((row) => toPurchase(row, []))
}

export function getPurchase(db: Database.Database, id: number): Purchase | null {
  const row = db
    .prepare(`SELECT *, ${PAID_SUBQUERY} FROM purchases WHERE id = ?`)
    .get(id) as PurchaseRow | undefined
  return row ? toPurchase(row, itemsFor(db, id)) : null
}

function computeTotals(db: Database.Database, input: PurchaseInput) {
  const companyStateCode =
    (
      db.prepare('SELECT state_code s FROM company_settings WHERE id = 1').get() as {
        s: string
      } | undefined
    )?.s ?? '33'

  return calculateTax({
    items: input.items,
    freightCharges: input.freightCharges ?? 0,
    discountAmount: input.discountAmount ?? 0,
    gstRate: input.gstRate ?? 18,
    companyStateCode,
    customerStateCode: input.vendorStateCode ?? null
  })
}

export function createPurchase(db: Database.Database, input: PurchaseInput): Purchase {
  const totals = computeTotals(db, input)

  const write = db.transaction(() => {
    const result = db
      .prepare(
        `INSERT INTO purchases (
           bill_no, bill_date, received_date, due_date, vendor_id, vendor_name, vendor_gstin,
           vendor_state_code, subtotal, discount_amount, taxable_value,
           cgst_rate, cgst_amount, sgst_rate, sgst_amount, igst_rate, igst_amount,
           freight_charges, round_off, net_total, itc_eligible, cost_type, category, notes
         ) VALUES (
           @billNo, @billDate, @receivedDate, @dueDate, @vendorId, @vendorName, @vendorGstin,
           @vendorStateCode, @subtotal, @discountAmount, @taxableValue,
           @cgstRate, @cgstAmount, @sgstRate, @sgstAmount, @igstRate, @igstAmount,
           @freightCharges, @roundOff, @netTotal, @itcEligible, @costType, @category, @notes
         )`
      )
      .run({
        billNo: input.billNo,
        billDate: input.billDate,
        receivedDate: input.receivedDate ?? null,
        dueDate: input.dueDate ?? null,
        vendorId: input.vendorId,
        vendorName: input.vendorName,
        vendorGstin: input.vendorGstin ?? null,
        vendorStateCode: input.vendorStateCode ?? null,
        ...totals,
        itcEligible: input.itcEligible === false ? 0 : 1,
        costType: input.costType ?? 'goods',
        category: input.category ?? null,
        notes: input.notes ?? null
      })

    const purchaseId = Number(result.lastInsertRowid)
    const insertItem = db.prepare(
      `INSERT INTO purchase_items (purchase_id, si_no, description, hsn_code, qty, unit, rate, amount)
       VALUES (@purchaseId, @siNo, @description, @hsnCode, @qty, @unit, @rate, @amount)`
    )
    input.items.forEach((item, index) => {
      insertItem.run({
        purchaseId,
        siNo: item.siNo ?? index + 1,
        description: item.description,
        hsnCode: item.hsnCode ?? null,
        qty: item.qty,
        unit: item.unit ?? 'Nos',
        rate: item.rate,
        amount: item.amount
      })
    })
    return purchaseId
  })

  const purchase = getPurchase(db, write())!
  queueSync(db, 'purchases', purchase.id, 'upsert', purchase)
  return purchase
}

export function updatePurchase(db: Database.Database, id: number, input: PurchaseInput): Purchase {
  const totals = computeTotals(db, input)

  db.transaction(() => {
    db.prepare(
      `UPDATE purchases SET
         bill_no = @billNo, bill_date = @billDate, received_date = @receivedDate,
         due_date = @dueDate, vendor_id = @vendorId, vendor_name = @vendorName,
         vendor_gstin = @vendorGstin, vendor_state_code = @vendorStateCode,
         subtotal = @subtotal, discount_amount = @discountAmount, taxable_value = @taxableValue,
         cgst_rate = @cgstRate, cgst_amount = @cgstAmount, sgst_rate = @sgstRate,
         sgst_amount = @sgstAmount, igst_rate = @igstRate, igst_amount = @igstAmount,
         freight_charges = @freightCharges, round_off = @roundOff, net_total = @netTotal,
         itc_eligible = @itcEligible, cost_type = @costType, category = @category,
         notes = @notes, updated_at = datetime('now')
       WHERE id = @id`
    ).run({
      id,
      billNo: input.billNo,
      billDate: input.billDate,
      receivedDate: input.receivedDate ?? null,
      dueDate: input.dueDate ?? null,
      vendorId: input.vendorId,
      vendorName: input.vendorName,
      vendorGstin: input.vendorGstin ?? null,
      vendorStateCode: input.vendorStateCode ?? null,
      ...totals,
      itcEligible: input.itcEligible === false ? 0 : 1,
      costType: input.costType ?? 'goods',
      category: input.category ?? null,
      notes: input.notes ?? null
    })

    db.prepare('DELETE FROM purchase_items WHERE purchase_id = ?').run(id)
    const insertItem = db.prepare(
      `INSERT INTO purchase_items (purchase_id, si_no, description, hsn_code, qty, unit, rate, amount)
       VALUES (@purchaseId, @siNo, @description, @hsnCode, @qty, @unit, @rate, @amount)`
    )
    input.items.forEach((item, index) => {
      insertItem.run({
        purchaseId: id,
        siNo: item.siNo ?? index + 1,
        description: item.description,
        hsnCode: item.hsnCode ?? null,
        qty: item.qty,
        unit: item.unit ?? 'Nos',
        rate: item.rate,
        amount: item.amount
      })
    })
  })()

  const purchase = getPurchase(db, id)!
  queueSync(db, 'purchases', id, 'upsert', purchase)
  return purchase
}

export function deletePurchase(db: Database.Database, id: number): void {
  // Refuse while money is attached: deleting would leave the payment allocated
  // to a bill that no longer exists, and the vendor balance would silently move.
  const allocated = (
    db
      .prepare(
        `SELECT COUNT(*) c FROM payment_allocations
         WHERE document_type = 'purchase' AND document_id = ?`
      )
      .get(id) as { c: number }
  ).c
  if (allocated > 0) {
    throw new Error(
      'This bill has payments recorded against it. Remove those payments first.'
    )
  }

  db.transaction(() => {
    db.prepare('DELETE FROM purchase_items WHERE purchase_id = ?').run(id)
    db.prepare('DELETE FROM purchases WHERE id = ?').run(id)
  })()
  queueSync(db, 'purchases', id, 'delete', { id })
}

/**
 * Recomputes a bill's status from what has actually been paid.
 *
 * Derived rather than set by hand so it cannot disagree with the allocations.
 */
export function refreshPurchaseStatus(db: Database.Database, id: number): void {
  const row = db
    .prepare(`SELECT net_total, ${PAID_SUBQUERY} FROM purchases WHERE id = ?`)
    .get(id) as { net_total: number; paid_amount: number } | undefined
  if (!row) return

  const balance = round2(row.net_total - row.paid_amount)
  const status = balance <= 0.5 ? 'paid' : row.paid_amount > 0 ? 'partial' : 'unpaid'
  db.prepare("UPDATE purchases SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
    status,
    id
  )
}

export function purchaseCategories(db: Database.Database): string[] {
  return (
    db
      .prepare(
        "SELECT DISTINCT category c FROM purchases WHERE category IS NOT NULL AND category <> '' ORDER BY c"
      )
      .all() as { c: string }[]
  ).map((r) => r.c)
}
