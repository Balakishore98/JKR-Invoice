import type Database from 'better-sqlite3'
import type {
  AgeingSummary,
  OutstandingRow,
  Payment,
  PaymentAllocation,
  PaymentInput
} from '@shared/types'
import { round2 } from '@shared/taxCalc'
import { queueSync } from '../outbox'
import { refreshPurchaseStatus } from './purchasesRepo'

interface PaymentRow {
  id: number
  direction: 'in' | 'out'
  payment_date: string
  party_type: 'customer' | 'vendor'
  party_id: number | null
  party_name: string
  amount: number
  mode: string
  reference: string | null
  deduction_amount: number
  deduction_reason: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

export interface PaymentFilters {
  direction?: 'in' | 'out'
  partyType?: 'customer' | 'vendor'
  partyId?: number
  fromDate?: string
  toDate?: string
  search?: string
}

function allocationsFor(db: Database.Database, paymentId: number): PaymentAllocation[] {
  const rows = db
    .prepare('SELECT * FROM payment_allocations WHERE payment_id = ? ORDER BY id')
    .all(paymentId) as {
    id: number
    document_type: 'invoice' | 'purchase'
    document_id: number
    amount: number
  }[]

  return rows.map((row) => {
    // Label the allocation with the document it points at, so a payment can be
    // shown in full without the caller running a query per line.
    const doc =
      row.document_type === 'invoice'
        ? (db
            .prepare('SELECT invoice_no no, invoice_date d, net_total t FROM invoices WHERE id = ?')
            .get(row.document_id) as { no: number; d: string; t: number } | undefined)
        : (db
            .prepare('SELECT bill_no no, bill_date d, net_total t FROM purchases WHERE id = ?')
            .get(row.document_id) as { no: string; d: string; t: number } | undefined)

    return {
      id: row.id,
      documentType: row.document_type,
      documentId: row.document_id,
      amount: row.amount,
      documentNo: doc ? String(doc.no) : undefined,
      documentDate: doc?.d,
      documentTotal: doc?.t
    }
  })
}

function toPayment(db: Database.Database, row: PaymentRow): Payment {
  const allocations = allocationsFor(db, row.id)
  const allocated = allocations.reduce((sum, a) => sum + a.amount, 0)
  return {
    id: row.id,
    direction: row.direction,
    paymentDate: row.payment_date,
    partyType: row.party_type,
    partyId: row.party_id,
    partyName: row.party_name,
    amount: row.amount,
    mode: row.mode as Payment['mode'],
    reference: row.reference,
    deductionAmount: row.deduction_amount,
    deductionReason: row.deduction_reason,
    notes: row.notes,
    allocations,
    unallocated: round2(row.amount + row.deduction_amount - allocated),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function listPayments(db: Database.Database, filters: PaymentFilters = {}): Payment[] {
  const where: string[] = []
  const params: Record<string, string | number> = {}

  if (filters.direction) {
    where.push('direction = @direction')
    params.direction = filters.direction
  }
  if (filters.partyType) {
    where.push('party_type = @partyType')
    params.partyType = filters.partyType
  }
  if (filters.partyId) {
    where.push('party_id = @partyId')
    params.partyId = filters.partyId
  }
  if (filters.fromDate) {
    where.push('payment_date >= @fromDate')
    params.fromDate = filters.fromDate
  }
  if (filters.toDate) {
    where.push('payment_date <= @toDate')
    params.toDate = filters.toDate
  }
  if (filters.search) {
    where.push('(party_name LIKE @q OR reference LIKE @q OR notes LIKE @q)')
    params.q = `%${filters.search}%`
  }

  const rows = db
    .prepare(
      `SELECT * FROM payments ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY payment_date DESC, id DESC`
    )
    .all(params) as PaymentRow[]

  return rows.map((row) => toPayment(db, row))
}

export function getPayment(db: Database.Database, id: number): Payment | null {
  const row = db.prepare('SELECT * FROM payments WHERE id = ?').get(id) as PaymentRow | undefined
  return row ? toPayment(db, row) : null
}

/** Documents touched by a payment, so their status can be recomputed after. */
function touchedDocuments(
  db: Database.Database,
  paymentId: number
): { type: 'invoice' | 'purchase'; id: number }[] {
  return (
    db
      .prepare(
        'SELECT document_type t, document_id i FROM payment_allocations WHERE payment_id = ?'
      )
      .all(paymentId) as { t: 'invoice' | 'purchase'; i: number }[]
  ).map((r) => ({ type: r.t, id: r.i }))
}

function refreshDocument(db: Database.Database, type: 'invoice' | 'purchase', id: number): void {
  if (type === 'purchase') {
    refreshPurchaseStatus(db, id)
    return
  }

  const row = db
    .prepare(
      `SELECT net_total, status, COALESCE((
         SELECT SUM(a.amount) FROM payment_allocations a
         JOIN payments p ON p.id = a.payment_id
         WHERE a.document_type = 'invoice' AND a.document_id = invoices.id AND p.direction = 'in'
       ), 0) AS paid
       FROM invoices WHERE id = ?`
    )
    .get(id) as { net_total: number; status: string; paid: number } | undefined
  if (!row) return

  // A cancelled invoice keeps that status regardless of money against it.
  if (row.status === 'cancelled') return

  const balance = round2(row.net_total - row.paid)
  const status = balance <= 0.5 ? 'paid' : row.paid > 0 ? 'partial' : 'issued'
  const paidAt = balance <= 0.5 ? "COALESCE(paid_at, datetime('now'))" : 'NULL'
  db.prepare(
    `UPDATE invoices SET status = ?, paid_at = ${paidAt}, updated_at = datetime('now') WHERE id = ?`
  ).run(status, id)
}

/**
 * Records one payment and applies it to the documents it settles.
 *
 * Over-allocation is refused rather than clamped. Allocating more than a
 * document's balance quietly turns a data-entry slip into a credit that never
 * shows up anywhere, and the vendor or customer balance then disagrees with
 * the paperwork with nothing to point at.
 */
export function createPayment(db: Database.Database, input: PaymentInput): Payment {
  const deduction = round2(input.deductionAmount ?? 0)
  const allocated = round2(input.allocations.reduce((sum, a) => sum + a.amount, 0))
  const available = round2(input.amount + deduction)

  if (allocated - available > 0.5) {
    throw new Error(
      `Allocated ${allocated.toLocaleString('en-IN')} but the payment is only ` +
        `${available.toLocaleString('en-IN')} including deductions.`
    )
  }

  for (const alloc of input.allocations) {
    const balance = documentBalance(db, alloc.documentType, alloc.documentId)
    if (balance === null) {
      throw new Error(`That ${alloc.documentType} no longer exists.`)
    }
    if (alloc.amount - balance > 0.5) {
      throw new Error(
        `Cannot apply ${alloc.amount.toLocaleString('en-IN')} to a ` +
          `${alloc.documentType} with only ${balance.toLocaleString('en-IN')} outstanding.`
      )
    }
  }

  const write = db.transaction(() => {
    const result = db
      .prepare(
        `INSERT INTO payments (
           direction, payment_date, party_type, party_id, party_name, amount, mode,
           reference, deduction_amount, deduction_reason, notes
         ) VALUES (
           @direction, @paymentDate, @partyType, @partyId, @partyName, @amount, @mode,
           @reference, @deductionAmount, @deductionReason, @notes
         )`
      )
      .run({
        direction: input.direction,
        paymentDate: input.paymentDate,
        partyType: input.partyType,
        partyId: input.partyId,
        partyName: input.partyName,
        amount: round2(input.amount),
        mode: input.mode ?? 'bank',
        reference: input.reference ?? null,
        deductionAmount: deduction,
        deductionReason: input.deductionReason ?? null,
        notes: input.notes ?? null
      })

    const paymentId = Number(result.lastInsertRowid)
    const insertAlloc = db.prepare(
      `INSERT INTO payment_allocations (payment_id, document_type, document_id, amount)
       VALUES (?, ?, ?, ?)`
    )
    for (const alloc of input.allocations) {
      if (alloc.amount <= 0) continue
      insertAlloc.run(paymentId, alloc.documentType, alloc.documentId, round2(alloc.amount))
    }
    return paymentId
  })

  const paymentId = write()
  for (const doc of touchedDocuments(db, paymentId)) refreshDocument(db, doc.type, doc.id)

  const payment = getPayment(db, paymentId)!
  queueSync(db, 'payments', paymentId, 'upsert', payment)
  return payment
}

export function deletePayment(db: Database.Database, id: number): void {
  const affected = touchedDocuments(db, id)
  db.transaction(() => {
    db.prepare('DELETE FROM payment_allocations WHERE payment_id = ?').run(id)
    db.prepare('DELETE FROM payments WHERE id = ?').run(id)
  })()
  // Statuses are derived from allocations, so they must be recomputed after
  // the rows are gone or a settled invoice stays marked paid.
  for (const doc of affected) refreshDocument(db, doc.type, doc.id)
  queueSync(db, 'payments', id, 'delete', { id })
}

/** What is still owed on one document, or null if it does not exist. */
export function documentBalance(
  db: Database.Database,
  type: 'invoice' | 'purchase',
  id: number
): number | null {
  if (type === 'invoice') {
    const row = db
      .prepare(
        `SELECT net_total, status, COALESCE((
           SELECT SUM(a.amount) FROM payment_allocations a
           JOIN payments p ON p.id = a.payment_id
           WHERE a.document_type = 'invoice' AND a.document_id = invoices.id AND p.direction = 'in'
         ), 0) AS paid FROM invoices WHERE id = ?`
      )
      .get(id) as { net_total: number; status: string; paid: number } | undefined
    if (!row) return null
    if (row.status === 'cancelled') return 0
    return round2(row.net_total - row.paid)
  }

  const row = db
    .prepare(
      `SELECT net_total, COALESCE((
         SELECT SUM(a.amount) FROM payment_allocations a
         JOIN payments p ON p.id = a.payment_id
         WHERE a.document_type = 'purchase' AND a.document_id = purchases.id AND p.direction = 'out'
       ), 0) AS paid FROM purchases WHERE id = ?`
    )
    .get(id) as { net_total: number; paid: number } | undefined
  return row ? round2(row.net_total - row.paid) : null
}

function bucketFor(days: number): OutstandingRow['bucket'] {
  if (days <= 30) return '0-30'
  if (days <= 60) return '31-60'
  if (days <= 90) return '61-90'
  return '90+'
}

/**
 * Everything still owed, in one direction, with ageing.
 *
 * 'in' is money customers owe JKR; 'out' is money JKR owes vendors. Ageing
 * runs from the due date where one is set, otherwise from the document date,
 * which is how a shop without agreed terms reads its own book.
 *
 * Documents already marked paid are excluded outright rather than having a
 * balance computed for them. The imported history carries eight years of
 * invoices marked paid with no payment rows behind them - the money was
 * collected long before this software existed. Deriving their balance from
 * allocations alone reported the entire history as owed, about 1.87 crore of
 * imaginary debt. The status is the assertion that it was settled; a genuinely
 * part-paid document reads 'partial' and does appear here with its real
 * balance.
 */
export function outstanding(db: Database.Database, direction: 'in' | 'out'): AgeingSummary {
  const rows: OutstandingRow[] =
    direction === 'in'
      ? (
          db
            .prepare(
              `SELECT
                 i.id, i.invoice_no AS no, i.invoice_date AS doc_date, NULL AS due_date,
                 i.customer_id AS party_id, i.customer_name AS party_name, i.net_total AS total,
                 COALESCE((
                   SELECT SUM(a.amount) FROM payment_allocations a
                   JOIN payments p ON p.id = a.payment_id
                   WHERE a.document_type = 'invoice' AND a.document_id = i.id AND p.direction = 'in'
                 ), 0) AS paid
               FROM invoices i
               WHERE i.status NOT IN ('cancelled', 'paid')
               ORDER BY i.invoice_date`
            )
            .all() as {
            id: number
            no: number
            doc_date: string
            due_date: string | null
            party_id: number | null
            party_name: string
            total: number
            paid: number
          }[]
        )
          .map((r) => buildRow('invoice', r))
          .filter((r) => r.balance > 0.5)
      : (
          db
            .prepare(
              `SELECT
                 p.id, p.bill_no AS no, p.bill_date AS doc_date, p.due_date,
                 p.vendor_id AS party_id, p.vendor_name AS party_name, p.net_total AS total,
                 COALESCE((
                   SELECT SUM(a.amount) FROM payment_allocations a
                   JOIN payments pay ON pay.id = a.payment_id
                   WHERE a.document_type = 'purchase' AND a.document_id = p.id AND pay.direction = 'out'
                 ), 0) AS paid
               FROM purchases p
               WHERE p.status <> 'paid'
               ORDER BY p.bill_date`
            )
            .all() as {
            id: number
            no: string | number
            doc_date: string
            due_date: string | null
            party_id: number | null
            party_name: string
            total: number
            paid: number
          }[]
        )
          .map((r) => buildRow('purchase', r))
          .filter((r) => r.balance > 0.5)

  const totals = { current: 0, d31to60: 0, d61to90: 0, over90: 0, total: 0 }
  const byPartyMap = new Map<string, AgeingSummary['byParty'][number]>()

  for (const row of rows) {
    totals.total = round2(totals.total + row.balance)
    if (row.bucket === '0-30') totals.current = round2(totals.current + row.balance)
    else if (row.bucket === '31-60') totals.d31to60 = round2(totals.d31to60 + row.balance)
    else if (row.bucket === '61-90') totals.d61to90 = round2(totals.d61to90 + row.balance)
    else totals.over90 = round2(totals.over90 + row.balance)

    const key = `${row.partyId ?? 'x'}|${row.partyName}`
    const entry = byPartyMap.get(key) ?? {
      partyId: row.partyId,
      partyName: row.partyName,
      current: 0,
      d31to60: 0,
      d61to90: 0,
      over90: 0,
      total: 0
    }
    entry.total = round2(entry.total + row.balance)
    if (row.bucket === '0-30') entry.current = round2(entry.current + row.balance)
    else if (row.bucket === '31-60') entry.d31to60 = round2(entry.d31to60 + row.balance)
    else if (row.bucket === '61-90') entry.d61to90 = round2(entry.d61to90 + row.balance)
    else entry.over90 = round2(entry.over90 + row.balance)
    byPartyMap.set(key, entry)
  }

  return {
    rows: rows.sort((a, b) => b.daysOverdue - a.daysOverdue),
    totals,
    byParty: [...byPartyMap.values()].sort((a, b) => b.total - a.total)
  }
}

function buildRow(
  documentType: 'invoice' | 'purchase',
  r: {
    id: number
    no: string | number
    doc_date: string
    due_date: string | null
    party_id: number | null
    party_name: string
    total: number
    paid: number
  }
): OutstandingRow {
  const from = r.due_date ?? r.doc_date
  const days = Math.max(
    0,
    Math.floor((Date.now() - new Date(`${from}T00:00:00`).getTime()) / 86_400_000)
  )
  return {
    documentType,
    documentId: r.id,
    documentNo: String(r.no),
    documentDate: r.doc_date,
    dueDate: r.due_date,
    partyId: r.party_id,
    partyName: r.party_name,
    total: r.total,
    paid: round2(r.paid),
    balance: round2(r.total - r.paid),
    daysOverdue: days,
    bucket: bucketFor(days)
  }
}

/**
 * Open documents for one party, oldest first, for the "apply this payment
 * to..." picker. Oldest first because that is the order a part payment is
 * normally meant to clear.
 */
export function openDocumentsFor(
  db: Database.Database,
  partyType: 'customer' | 'vendor',
  partyId: number
): OutstandingRow[] {
  const direction = partyType === 'customer' ? 'in' : 'out'
  return outstanding(db, direction)
    .rows.filter((row) => row.partyId === partyId)
    .sort((a, b) => a.documentDate.localeCompare(b.documentDate))
}
