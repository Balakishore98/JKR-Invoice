import type Database from 'better-sqlite3'
import type { DocStatus, Invoice, LineItem, TaxBreakup } from '@shared/types'
import type { InvoiceFilters } from '@shared/api'
import { queueSync } from '../outbox'

export type { InvoiceFilters }

interface InvoiceRow {
  id: number
  invoice_no: number
  invoice_date: string
  customer_id: number | null
  customer_name: string
  customer_address: string | null
  customer_gstin: string | null
  customer_state: string | null
  customer_state_code: string | null
  po_number: string | null
  po_date: string | null
  dc_number: string | null
  dc_date: string | null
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
  amount_in_words: string | null
  status: DocStatus
  source: 'app' | 'legacy_import'
  quotation_id: number | null
  email_sent_at: string | null
  paid_at: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

interface ItemRow {
  id: number
  invoice_id: number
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

function toInvoice(row: InvoiceRow, items: LineItem[]): Invoice {
  return {
    id: row.id,
    invoiceNo: row.invoice_no,
    invoiceDate: row.invoice_date,
    customerId: row.customer_id,
    customerName: row.customer_name,
    customerAddress: row.customer_address,
    customerGstin: row.customer_gstin,
    customerState: row.customer_state,
    customerStateCode: row.customer_state_code,
    poNumber: row.po_number,
    poDate: row.po_date,
    dcNumber: row.dc_number,
    dcDate: row.dc_date,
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
    amountInWords: row.amount_in_words ?? '',
    status: row.status,
    source: row.source,
    quotationId: row.quotation_id,
    emailSentAt: row.email_sent_at,
    paidAt: row.paid_at,
    notes: row.notes,
    items,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function getItems(db: Database.Database, invoiceId: number): LineItem[] {
  const rows = db
    .prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY si_no')
    .all(invoiceId) as ItemRow[]
  return rows.map(toLineItem)
}

export function listInvoices(db: Database.Database, filters: InvoiceFilters = {}): Invoice[] {
  const clauses: string[] = []
  const params: Record<string, unknown> = {}

  if (filters.search) {
    clauses.push('(customer_name LIKE @search OR CAST(invoice_no AS TEXT) LIKE @search)')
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
    clauses.push('invoice_date >= @fromDate')
    params.fromDate = filters.fromDate
  }
  if (filters.toDate) {
    clauses.push('invoice_date <= @toDate')
    params.toDate = filters.toDate
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
  const limit = filters.limit ? `LIMIT ${Number(filters.limit)}` : ''
  const rows = db
    .prepare(`SELECT * FROM invoices ${where} ORDER BY invoice_no DESC ${limit}`)
    .all(params) as InvoiceRow[]

  return rows.map((row) => toInvoice(row, []))
}

export function getInvoice(db: Database.Database, id: number): Invoice | null {
  const row = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as InvoiceRow | undefined
  if (!row) return null
  return toInvoice(row, getItems(db, row.id))
}

export function getInvoiceByNo(db: Database.Database, invoiceNo: number): Invoice | null {
  const row = db.prepare('SELECT * FROM invoices WHERE invoice_no = ?').get(invoiceNo) as
    | InvoiceRow
    | undefined
  if (!row) return null
  return toInvoice(row, getItems(db, row.id))
}

export interface NewInvoiceData extends TaxBreakup {
  invoiceNo: number
  invoiceDate: string
  customerId: number | null
  customerName: string
  customerAddress: string | null
  customerGstin: string | null
  customerState: string | null
  customerStateCode: string | null
  poNumber: string | null
  poDate: string | null
  dcNumber: string | null
  dcDate: string | null
  amountInWords: string
  status: DocStatus
  source: 'app' | 'legacy_import'
  quotationId: number | null
  notes: string | null
  items: LineItem[]
}

function insertItems(db: Database.Database, invoiceId: number, items: LineItem[]): void {
  const stmt = db.prepare(
    `INSERT INTO invoice_items (invoice_id, si_no, description, hsn_code, qty, unit, rate, amount)
     VALUES (@invoiceId, @siNo, @description, @hsnCode, @qty, @unit, @rate, @amount)`
  )
  items.forEach((item, index) => {
    stmt.run({
      invoiceId,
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

export function createInvoice(db: Database.Database, data: NewInvoiceData): Invoice {
  const tx = db.transaction(() => {
    const result = db
      .prepare(
        `INSERT INTO invoices (
          invoice_no, invoice_date, customer_id, customer_name, customer_address, customer_gstin,
          customer_state, customer_state_code, po_number, po_date, dc_number, dc_date,
          subtotal, discount_amount, taxable_value, cgst_rate, cgst_amount, sgst_rate, sgst_amount, igst_rate, igst_amount,
          freight_charges, round_off, net_total, amount_in_words, status, source, quotation_id, notes
        ) VALUES (
          @invoiceNo, @invoiceDate, @customerId, @customerName, @customerAddress, @customerGstin,
          @customerState, @customerStateCode, @poNumber, @poDate, @dcNumber, @dcDate,
          @subtotal, @discountAmount, @taxableValue, @cgstRate, @cgstAmount, @sgstRate, @sgstAmount, @igstRate, @igstAmount,
          @freightCharges, @roundOff, @netTotal, @amountInWords, @status, @source, @quotationId, @notes
        )`
      )
      .run(data)

    const invoiceId = Number(result.lastInsertRowid)
    insertItems(db, invoiceId, data.items)

    const invoice = getInvoice(db, invoiceId)!
    queueSync(db, 'invoices', invoice.id, 'upsert', invoice)
    return invoice
  })
  return tx()
}

export interface InvoiceUpdateData extends TaxBreakup {
  invoiceDate: string
  customerId: number | null
  customerName: string
  customerAddress: string | null
  customerGstin: string | null
  customerState: string | null
  customerStateCode: string | null
  poNumber: string | null
  poDate: string | null
  dcNumber: string | null
  dcDate: string | null
  amountInWords: string
  notes: string | null
  items: LineItem[]
}

export function updateInvoice(db: Database.Database, id: number, data: InvoiceUpdateData): Invoice {
  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE invoices SET
        invoice_date = @invoiceDate, customer_id = @customerId, customer_name = @customerName,
        customer_address = @customerAddress, customer_gstin = @customerGstin,
        customer_state = @customerState, customer_state_code = @customerStateCode,
        po_number = @poNumber, po_date = @poDate, dc_number = @dcNumber, dc_date = @dcDate,
        subtotal = @subtotal, discount_amount = @discountAmount, taxable_value = @taxableValue, cgst_rate = @cgstRate, cgst_amount = @cgstAmount,
        sgst_rate = @sgstRate, sgst_amount = @sgstAmount, igst_rate = @igstRate, igst_amount = @igstAmount,
        freight_charges = @freightCharges, round_off = @roundOff, net_total = @netTotal,
        amount_in_words = @amountInWords, notes = @notes, updated_at = datetime('now')
       WHERE id = @id`
    ).run({ ...data, id })

    db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(id)
    insertItems(db, id, data.items)

    const invoice = getInvoice(db, id)!
    queueSync(db, 'invoices', invoice.id, 'upsert', invoice)
    return invoice
  })
  return tx()
}

export function setInvoiceStatus(db: Database.Database, id: number, status: DocStatus): Invoice {
  const tx = db.transaction(() => {
    const paidClause = status === 'paid' ? ", paid_at = datetime('now')" : ''
    db.prepare(
      `UPDATE invoices SET status = @status, updated_at = datetime('now')${paidClause} WHERE id = @id`
    ).run({ status, id })
    const invoice = getInvoice(db, id)!
    queueSync(db, 'invoices', invoice.id, 'upsert', invoice)
    return invoice
  })
  return tx()
}

export function setInvoiceEmailSent(db: Database.Database, id: number): void {
  db.transaction(() => {
    db.prepare("UPDATE invoices SET email_sent_at = datetime('now') WHERE id = ?").run(id)
    const invoice = getInvoice(db, id)!
    queueSync(db, 'invoices', invoice.id, 'upsert', invoice)
  })()
}

/**
 * Permanently removes an invoice and its line items. Items cascade via the
 * foreign key. The invoice number is deliberately NOT returned to the pool:
 * reusing a number that may already be on a filed GST return would be worse
 * than leaving a gap in the sequence.
 */
export function deleteInvoice(db: Database.Database, id: number): void {
  db.transaction(() => {
    db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(id)
    db.prepare('DELETE FROM invoices WHERE id = ?').run(id)
    queueSync(db, 'invoices', id, 'delete', { id })
  })()
}

export function maxInvoiceNo(db: Database.Database): number {
  const row = db.prepare('SELECT MAX(invoice_no) as m FROM invoices').get() as { m: number | null }
  return row.m ?? 0
}
