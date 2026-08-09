import type Database from 'better-sqlite3'
import type { DocStatus, LineItem, Quotation, TaxBreakup } from '@shared/types'
import { queueSync } from '../outbox'

interface QuotationRow {
  id: number
  quotation_no: string
  quotation_date: string
  valid_until: string | null
  customer_id: number | null
  customer_name: string
  customer_address: string | null
  customer_gstin: string | null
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
  notes: string | null
  status: DocStatus
  converted_invoice_id: number | null
  created_at: string
  updated_at: string
}

interface ItemRow {
  id: number
  si_no: number
  description: string
  hsn_code: string | null
  qty: number
  unit: string
  rate: number
  amount: number
}

function toLineItem(row: ItemRow): LineItem {
  return {
    id: row.id,
    siNo: row.si_no,
    description: row.description,
    hsnCode: row.hsn_code,
    qty: row.qty,
    unit: row.unit,
    rate: row.rate,
    amount: row.amount
  }
}

function toQuotation(row: QuotationRow, items: LineItem[]): Quotation {
  return {
    id: row.id,
    quotationNo: row.quotation_no,
    quotationDate: row.quotation_date,
    validUntil: row.valid_until,
    customerId: row.customer_id,
    customerName: row.customer_name,
    customerAddress: row.customer_address,
    customerGstin: row.customer_gstin,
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
    notes: row.notes,
    status: row.status,
    convertedInvoiceId: row.converted_invoice_id,
    items,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function getItems(db: Database.Database, quotationId: number): LineItem[] {
  const rows = db
    .prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY si_no')
    .all(quotationId) as ItemRow[]
  return rows.map(toLineItem)
}

export interface QuotationFilters {
  search?: string
  status?: DocStatus
  customerId?: number
  fromDate?: string
  toDate?: string
}

export function listQuotations(
  db: Database.Database,
  filters: QuotationFilters = {}
): Quotation[] {
  const clauses: string[] = []
  const params: Record<string, unknown> = {}

  if (filters.search) {
    clauses.push('(customer_name LIKE @search OR quotation_no LIKE @search)')
    params.search = `%${filters.search}%`
  }
  if (filters.status) {
    clauses.push('status = @status')
    params.status = filters.status
  }
  if (filters.customerId) {
    clauses.push('customer_id = @customerId')
    params.customerId = filters.customerId
  }
  if (filters.fromDate) {
    clauses.push('quotation_date >= @fromDate')
    params.fromDate = filters.fromDate
  }
  if (filters.toDate) {
    clauses.push('quotation_date <= @toDate')
    params.toDate = filters.toDate
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = db
    .prepare(`SELECT * FROM quotations ${where} ORDER BY id DESC`)
    .all(params) as QuotationRow[]
  return rows.map((row) => toQuotation(row, []))
}

export function getQuotation(db: Database.Database, id: number): Quotation | null {
  const row = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id) as
    | QuotationRow
    | undefined
  if (!row) return null
  return toQuotation(row, getItems(db, row.id))
}

function insertItems(db: Database.Database, quotationId: number, items: LineItem[]): void {
  const stmt = db.prepare(
    `INSERT INTO quotation_items (quotation_id, si_no, description, hsn_code, qty, unit, rate, amount)
     VALUES (@quotationId, @siNo, @description, @hsnCode, @qty, @unit, @rate, @amount)`
  )
  items.forEach((item, index) => {
    stmt.run({
      quotationId,
      siNo: item.siNo ?? index + 1,
      description: item.description,
      hsnCode: item.hsnCode,
      qty: item.qty,
      unit: item.unit,
      rate: item.rate,
      amount: item.amount
    })
  })
}

export interface NewQuotationData extends TaxBreakup {
  quotationNo: string
  quotationDate: string
  validUntil: string | null
  customerId: number | null
  customerName: string
  customerAddress: string | null
  customerGstin: string | null
  notes: string | null
  status: DocStatus
  items: LineItem[]
}

export function createQuotation(db: Database.Database, data: NewQuotationData): Quotation {
  const tx = db.transaction(() => {
    const result = db
      .prepare(
        `INSERT INTO quotations (
          quotation_no, quotation_date, valid_until, customer_id, customer_name, customer_address,
          customer_gstin, subtotal, discount_amount, taxable_value, cgst_rate, cgst_amount, sgst_rate, sgst_amount, igst_rate,
          igst_amount, freight_charges, round_off, net_total, notes, status
        ) VALUES (
          @quotationNo, @quotationDate, @validUntil, @customerId, @customerName, @customerAddress,
          @customerGstin, @subtotal, @discountAmount, @taxableValue, @cgstRate, @cgstAmount, @sgstRate, @sgstAmount, @igstRate,
          @igstAmount, @freightCharges, @roundOff, @netTotal, @notes, @status
        )`
      )
      .run(data)

    const quotationId = Number(result.lastInsertRowid)
    insertItems(db, quotationId, data.items)

    const quotation = getQuotation(db, quotationId)!
    queueSync(db, 'quotations', quotation.id, 'upsert', quotation)
    return quotation
  })
  return tx()
}

export type QuotationUpdateData = Omit<NewQuotationData, 'quotationNo' | 'status'>

export function updateQuotation(
  db: Database.Database,
  id: number,
  data: QuotationUpdateData
): Quotation {
  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE quotations SET
        quotation_date = @quotationDate, valid_until = @validUntil, customer_id = @customerId,
        customer_name = @customerName, customer_address = @customerAddress,
        customer_gstin = @customerGstin, subtotal = @subtotal, discount_amount = @discountAmount, taxable_value = @taxableValue, cgst_rate = @cgstRate,
        cgst_amount = @cgstAmount, sgst_rate = @sgstRate, sgst_amount = @sgstAmount,
        igst_rate = @igstRate, igst_amount = @igstAmount, freight_charges = @freightCharges,
        round_off = @roundOff, net_total = @netTotal, notes = @notes, updated_at = datetime('now')
       WHERE id = @id`
    ).run({ ...data, id })

    db.prepare('DELETE FROM quotation_items WHERE quotation_id = ?').run(id)
    insertItems(db, id, data.items)

    const quotation = getQuotation(db, id)!
    queueSync(db, 'quotations', quotation.id, 'upsert', quotation)
    return quotation
  })
  return tx()
}

export function setQuotationStatus(db: Database.Database, id: number, status: DocStatus): Quotation {
  const tx = db.transaction(() => {
    db.prepare(
      "UPDATE quotations SET status = @status, updated_at = datetime('now') WHERE id = @id"
    ).run({ status, id })
    const quotation = getQuotation(db, id)!
    queueSync(db, 'quotations', quotation.id, 'upsert', quotation)
    return quotation
  })
  return tx()
}

export function markQuotationConverted(
  db: Database.Database,
  id: number,
  invoiceId: number
): Quotation {
  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE quotations SET status = 'converted', converted_invoice_id = @invoiceId,
       updated_at = datetime('now') WHERE id = @id`
    ).run({ id, invoiceId })
    const quotation = getQuotation(db, id)!
    queueSync(db, 'quotations', quotation.id, 'upsert', quotation)
    return quotation
  })
  return tx()
}

export function deleteQuotation(db: Database.Database, id: number): void {
  db.transaction(() => {
    db.prepare('DELETE FROM quotation_items WHERE quotation_id = ?').run(id)
    db.prepare('DELETE FROM quotations WHERE id = ?').run(id)
    queueSync(db, 'quotations', id, 'delete', { id })
  })()
}
