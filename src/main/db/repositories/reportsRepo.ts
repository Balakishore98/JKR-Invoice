import type Database from 'better-sqlite3'
import type {
  CustomerLedgerEntry,
  DashboardSummary,
  GstSummaryRow,
  HsnSummaryRow,
  MonthlySalesRow
} from '@shared/types'

const NOT_CANCELLED = "status != 'cancelled'"

/**
 * Grouped by month across any date range, so the same report serves a financial
 * year (April-March), a calendar year, or a single month. Grouping by month
 * while filtering by range is what lets an Indian FY be reported at all — a
 * calendar-year filter cannot express April-to-March.
 */
export function monthlySalesRegister(
  db: Database.Database,
  fromDate: string,
  toDate: string
): MonthlySalesRow[] {
  return db
    .prepare(
      `SELECT strftime('%Y-%m', invoice_date) as month,
              COUNT(*) as invoiceCount,
              SUM(subtotal) as salesValue,
              SUM(cgst_amount) as cgst,
              SUM(sgst_amount) as sgst,
              SUM(igst_amount) as igst,
              SUM(freight_charges) as freight,
              SUM(net_total) as netTotal
       FROM invoices
       WHERE ${NOT_CANCELLED} AND invoice_date BETWEEN ? AND ?
       GROUP BY month
       ORDER BY month`
    )
    .all(fromDate, toDate) as MonthlySalesRow[]
}

export interface InvoiceRegisterRow {
  invoiceNo: number
  invoiceDate: string
  customerName: string
  customerGstin: string | null
  freight: number
  salesValue: number
  discount: number
  taxableValue: number
  cgst: number
  sgst: number
  igst: number
  netTotal: number
  status: string
}

/**
 * Invoice-by-invoice register for a period. This is the layout JKR's Excel
 * "SALES FOR THE MONTH OF ..." sheets used, so it is what they will check
 * against and hand to their accountant.
 */
export function invoiceRegister(
  db: Database.Database,
  fromDate: string,
  toDate: string
): InvoiceRegisterRow[] {
  return db
    .prepare(
      `SELECT invoice_no as invoiceNo,
              invoice_date as invoiceDate,
              customer_name as customerName,
              customer_gstin as customerGstin,
              freight_charges as freight,
              subtotal as salesValue,
              discount_amount as discount,
              taxable_value as taxableValue,
              cgst_amount as cgst,
              sgst_amount as sgst,
              igst_amount as igst,
              net_total as netTotal,
              status
       FROM invoices
       WHERE ${NOT_CANCELLED} AND invoice_date BETWEEN ? AND ?
       ORDER BY invoice_no`
    )
    .all(fromDate, toDate) as InvoiceRegisterRow[]
}

export function gstSummary(
  db: Database.Database,
  fromDate: string,
  toDate: string
): GstSummaryRow[] {
  return db
    .prepare(
      `SELECT strftime('%Y-%m', invoice_date) as month,
              SUM(taxable_value) as taxableValue,
              SUM(cgst_amount) as cgst,
              SUM(sgst_amount) as sgst,
              SUM(igst_amount) as igst,
              SUM(net_total) as total
       FROM invoices
       WHERE ${NOT_CANCELLED} AND invoice_date BETWEEN ? AND ?
       GROUP BY month
       ORDER BY month`
    )
    .all(fromDate, toDate) as GstSummaryRow[]
}

export function hsnSummary(
  db: Database.Database,
  fromDate: string,
  toDate: string
): HsnSummaryRow[] {
  const rows = db
    .prepare(
      `SELECT
         COALESCE(ii.hsn_code, 'UNSPECIFIED') as hsnCode,
         ii.description as description,
         SUM(ii.qty) as qty,
         SUM(ii.amount) as taxableValue,
         SUM(ii.amount * i.cgst_rate / 100.0) as cgst,
         SUM(ii.amount * i.sgst_rate / 100.0) as sgst,
         SUM(ii.amount * i.igst_rate / 100.0) as igst
       FROM invoice_items ii
       JOIN invoices i ON i.id = ii.invoice_id
       WHERE i.${NOT_CANCELLED} AND i.invoice_date BETWEEN ? AND ?
       GROUP BY ii.hsn_code
       ORDER BY taxableValue DESC`
    )
    .all(fromDate, toDate) as HsnSummaryRow[]
  return rows
}

export function customerLedger(db: Database.Database, customerId: number): CustomerLedgerEntry[] {
  const rows = db
    .prepare(
      `SELECT id as invoiceId, invoice_no as invoiceNo, invoice_date as invoiceDate,
              net_total as netTotal, status
       FROM invoices
       WHERE customer_id = ? AND ${NOT_CANCELLED}
       ORDER BY invoice_date DESC`
    )
    .all(customerId) as CustomerLedgerEntry[]
  return rows
}

export function outstandingInvoices(db: Database.Database) {
  return db
    .prepare(
      `SELECT id, invoice_no as invoiceNo, invoice_date as invoiceDate, customer_name as customerName,
              net_total as netTotal, status
       FROM invoices
       WHERE status IN ('issued', 'overdue')
       ORDER BY invoice_date`
    )
    .all()
}

export function dashboardSummary(db: Database.Database): DashboardSummary {
  const currentMonth = db
    .prepare(
      `SELECT COALESCE(SUM(net_total), 0) as revenue, COUNT(*) as count
       FROM invoices
       WHERE ${NOT_CANCELLED} AND strftime('%Y-%m', invoice_date) = strftime('%Y-%m', 'now')`
    )
    .get() as { revenue: number; count: number }

  // Last month up to the SAME day of the month. Comparing a part-finished month
  // against a whole one manufactures a large fake drop early in every month.
  const previousMonthToDate = db
    .prepare(
      `SELECT COALESCE(SUM(net_total), 0) as revenue
       FROM invoices
       WHERE ${NOT_CANCELLED}
         AND invoice_date >= date('now', 'start of month', '-1 month')
         AND invoice_date <= date('now', '-1 month')`
    )
    .get() as { revenue: number }

  const outstanding = db
    .prepare(
      `SELECT COALESCE(SUM(net_total), 0) as amount, COUNT(*) as count
       FROM invoices WHERE status IN ('issued', 'overdue')`
    )
    .get() as { amount: number; count: number }

  const revenueByMonth = db
    .prepare(
      `SELECT strftime('%Y-%m', invoice_date) as month, SUM(net_total) as total
       FROM invoices
       WHERE ${NOT_CANCELLED} AND invoice_date >= date('now', '-11 months', 'start of month')
       GROUP BY month
       ORDER BY month`
    )
    .all() as { month: string; total: number }[]

  const topCustomers = db
    .prepare(
      `SELECT customer_name as customerName, SUM(net_total) as total
       FROM invoices
       WHERE ${NOT_CANCELLED} AND invoice_date >= date('now', '-11 months', 'start of month')
       GROUP BY customer_name
       ORDER BY total DESC
       LIMIT 10`
    )
    .all() as { customerName: string; total: number }[]

  return {
    currentMonthRevenue: currentMonth.revenue,
    currentMonthInvoiceCount: currentMonth.count,
    previousMonthToDateRevenue: previousMonthToDate.revenue,
    outstandingAmount: outstanding.amount,
    outstandingCount: outstanding.count,
    revenueByMonth,
    topCustomers
  }
}
