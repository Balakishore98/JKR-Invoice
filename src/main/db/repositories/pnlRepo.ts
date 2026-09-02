import type Database from 'better-sqlite3'
import type { ProfitLossReport, ProfitLossLine } from '@shared/types'
import { round2 } from '@shared/taxCalc'

/**
 * Profit and loss for a period.
 *
 * Two rules govern every figure here:
 *
 * 1. **GST is never income or expense.** It is collected on the government's
 *    behalf on a sale and reclaimed on a purchase, so the statement is built
 *    entirely from taxable values. GST is reported separately at the bottom as
 *    a net payable, because it matters to cash even though it is not profit.
 *
 * 2. **Cancelled invoices are excluded**, since nothing was earned on them.
 *
 * The cost side is purchases and expenses in the period, not cost of goods
 * actually sold — there is no stock valuation, so material bought and not yet
 * consumed still lands in the period it was bought. For a shop that buys to
 * order this tracks closely; over a single month it can swing. `costsIncomplete`
 * is set when the period has revenue but no costs recorded at all, so the UI
 * can say the margin is not yet meaningful rather than showing a fictional
 * 100% profit.
 */

interface PeriodTotals {
  revenue: number
  salesCount: number
  gstOnSales: number
  goods: number
  goodsGst: number
  billedExpenses: number
  billedExpensesGst: number
  otherExpenses: number
  otherExpensesGst: number
  reclaimableGst: number
}

function periodTotals(db: Database.Database, fromDate: string, toDate: string): PeriodTotals {
  const sales = db
    .prepare(
      `SELECT
         COALESCE(SUM(taxable_value), 0) AS revenue,
         COUNT(*) AS n,
         COALESCE(SUM(cgst_amount + sgst_amount + igst_amount), 0) AS gst
       FROM invoices
       WHERE invoice_date BETWEEN @from AND @to AND status <> 'cancelled'`
    )
    .get({ from: fromDate, to: toDate }) as { revenue: number; n: number; gst: number }

  // Purchases split by what they were for: stock and materials are a direct
  // cost of the goods; anything flagged as an expense is a running cost.
  const purchases = db
    .prepare(
      `SELECT
         cost_type,
         COALESCE(SUM(taxable_value + freight_charges), 0) AS value,
         COALESCE(SUM(cgst_amount + sgst_amount + igst_amount), 0) AS gst,
         COALESCE(SUM(CASE WHEN itc_eligible = 1
           THEN cgst_amount + sgst_amount + igst_amount ELSE 0 END), 0) AS reclaimable
       FROM purchases
       WHERE bill_date BETWEEN @from AND @to
       GROUP BY cost_type`
    )
    .all({ from: fromDate, to: toDate }) as {
    cost_type: string
    value: number
    gst: number
    reclaimable: number
  }[]

  const goodsRow = purchases.find((p) => p.cost_type === 'goods')
  const expenseRow = purchases.find((p) => p.cost_type === 'expense')

  const expenses = db
    .prepare(
      `SELECT
         COALESCE(SUM(amount), 0) AS amount,
         COALESCE(SUM(gst_amount), 0) AS gst,
         COALESCE(SUM(CASE WHEN itc_eligible = 1 THEN gst_amount ELSE 0 END), 0) AS reclaimable
       FROM expenses WHERE expense_date BETWEEN @from AND @to`
    )
    .get({ from: fromDate, to: toDate }) as { amount: number; gst: number; reclaimable: number }

  return {
    revenue: round2(sales.revenue),
    salesCount: sales.n,
    gstOnSales: round2(sales.gst),
    goods: round2(goodsRow?.value ?? 0),
    goodsGst: round2(goodsRow?.gst ?? 0),
    billedExpenses: round2(expenseRow?.value ?? 0),
    billedExpensesGst: round2(expenseRow?.gst ?? 0),
    otherExpenses: round2(expenses.amount),
    otherExpensesGst: round2(expenses.gst),
    reclaimableGst: round2(
      (goodsRow?.reclaimable ?? 0) + (expenseRow?.reclaimable ?? 0) + expenses.reclaimable
    )
  }
}

/** Month boundaries covering the period, so the trend has no gaps. */
function monthsBetween(fromDate: string, toDate: string): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = []
  const start = new Date(`${fromDate}T00:00:00`)
  const last = new Date(`${toDate}T00:00:00`)
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1)

  while (cursor <= last) {
    const y = cursor.getFullYear()
    const m = cursor.getMonth()
    const monthStart = `${y}-${String(m + 1).padStart(2, '0')}-01`
    const monthEnd = new Date(y, m + 1, 0)
    const monthEndIso = `${y}-${String(m + 1).padStart(2, '0')}-${String(monthEnd.getDate()).padStart(2, '0')}`
    out.push({
      start: monthStart < fromDate ? fromDate : monthStart,
      end: monthEndIso > toDate ? toDate : monthEndIso
    })
    cursor.setMonth(cursor.getMonth() + 1)
  }
  return out
}

export function profitAndLoss(
  db: Database.Database,
  fromDate: string,
  toDate: string
): ProfitLossReport {
  const t = periodTotals(db, fromDate, toDate)

  const costOfGoods = t.goods
  const grossProfit = round2(t.revenue - costOfGoods)
  const operatingExpenses = round2(t.billedExpenses + t.otherExpenses)
  const netProfit = round2(grossProfit - operatingExpenses)

  const pct = (value: number): number =>
    t.revenue > 0 ? round2((value / t.revenue) * 100) : 0

  // Operating expenses broken out by category, largest first, so the biggest
  // cost is visible without opening another report.
  const expenseDetail = (
    db
      .prepare(
        `SELECT label, SUM(amount) amount FROM (
           SELECT COALESCE(NULLIF(category, ''), 'Uncategorised') AS label,
                  amount + gst_amount * 0 AS amount
           FROM expenses WHERE expense_date BETWEEN @from AND @to
           UNION ALL
           SELECT COALESCE(NULLIF(category, ''), 'Supplier bills') AS label,
                  taxable_value + freight_charges AS amount
           FROM purchases WHERE bill_date BETWEEN @from AND @to AND cost_type = 'expense'
         ) GROUP BY label ORDER BY amount DESC`
      )
      .all({ from: fromDate, to: toDate }) as { label: string; amount: number }[]
  ).map((r) => ({ label: r.label, amount: round2(r.amount) }))

  const materialDetail = (
    db
      .prepare(
        `SELECT COALESCE(NULLIF(category, ''), 'Uncategorised') AS label,
                SUM(taxable_value + freight_charges) AS amount
         FROM purchases
         WHERE bill_date BETWEEN @from AND @to AND cost_type = 'goods'
         GROUP BY label ORDER BY amount DESC`
      )
      .all({ from: fromDate, to: toDate }) as { label: string; amount: number }[]
  ).map((r) => ({ label: r.label, amount: round2(r.amount) }))

  const lines: ProfitLossLine[] = [
    { label: 'Revenue from sales', amount: t.revenue, percentOfRevenue: 100 },
    {
      label: 'Cost of materials',
      amount: -costOfGoods,
      percentOfRevenue: -pct(costOfGoods),
      detail: materialDetail
    },
    { label: 'Gross profit', amount: grossProfit, percentOfRevenue: pct(grossProfit) },
    {
      label: 'Operating expenses',
      amount: -operatingExpenses,
      percentOfRevenue: -pct(operatingExpenses),
      detail: expenseDetail
    },
    { label: 'Net profit', amount: netProfit, percentOfRevenue: pct(netProfit) }
  ]

  const monthly = monthsBetween(fromDate, toDate).map((m) => {
    const mt = periodTotals(db, m.start, m.end)
    const mGross = round2(mt.revenue - mt.goods)
    const mExpenses = round2(mt.billedExpenses + mt.otherExpenses)
    return {
      month: m.start.slice(0, 7),
      revenue: mt.revenue,
      costOfGoods: mt.goods,
      expenses: mExpenses,
      netProfit: round2(mGross - mExpenses)
    }
  })

  return {
    fromDate,
    toDate,
    revenue: t.revenue,
    salesCount: t.salesCount,
    costOfGoods,
    grossProfit,
    grossMarginPct: pct(grossProfit),
    operatingExpenses,
    netProfit,
    netMarginPct: pct(netProfit),
    lines,
    monthly,
    gstOnSales: t.gstOnSales,
    gstOnPurchases: t.reclaimableGst,
    gstNetPayable: round2(t.gstOnSales - t.reclaimableGst),
    // Revenue with no costs at all recorded is not a 100%-margin business, it
    // is a book that has not been filled in yet. Say so rather than imply it.
    costsIncomplete: t.revenue > 0 && costOfGoods === 0 && operatingExpenses === 0
  }
}

export interface CustomerProfitRow {
  customerId: number | null
  customerName: string
  invoiceCount: number
  revenue: number
  share: number
}

/** Who the revenue actually comes from, for the period. */
export function revenueByCustomer(
  db: Database.Database,
  fromDate: string,
  toDate: string,
  limit = 20
): CustomerProfitRow[] {
  const rows = db
    .prepare(
      `SELECT customer_id, customer_name, COUNT(*) n, COALESCE(SUM(taxable_value), 0) v
       FROM invoices
       WHERE invoice_date BETWEEN @from AND @to AND status <> 'cancelled'
       GROUP BY customer_name
       ORDER BY v DESC
       LIMIT @limit`
    )
    .all({ from: fromDate, to: toDate, limit }) as {
    customer_id: number | null
    customer_name: string
    n: number
    v: number
  }[]

  const total = (
    db
      .prepare(
        `SELECT COALESCE(SUM(taxable_value), 0) v FROM invoices
         WHERE invoice_date BETWEEN @from AND @to AND status <> 'cancelled'`
      )
      .get({ from: fromDate, to: toDate }) as { v: number }
  ).v

  return rows.map((r) => ({
    customerId: r.customer_id,
    customerName: r.customer_name,
    invoiceCount: r.n,
    revenue: round2(r.v),
    share: total > 0 ? round2((r.v / total) * 100) : 0
  }))
}

export interface VendorSpendRow {
  vendorId: number | null
  vendorName: string
  billCount: number
  spend: number
  share: number
}

export function spendByVendor(
  db: Database.Database,
  fromDate: string,
  toDate: string,
  limit = 20
): VendorSpendRow[] {
  const rows = db
    .prepare(
      `SELECT vendor_id, vendor_name, COUNT(*) n,
              COALESCE(SUM(taxable_value + freight_charges), 0) v
       FROM purchases WHERE bill_date BETWEEN @from AND @to
       GROUP BY vendor_name ORDER BY v DESC LIMIT @limit`
    )
    .all({ from: fromDate, to: toDate, limit }) as {
    vendor_id: number | null
    vendor_name: string
    n: number
    v: number
  }[]

  const total = (
    db
      .prepare(
        `SELECT COALESCE(SUM(taxable_value + freight_charges), 0) v FROM purchases
         WHERE bill_date BETWEEN @from AND @to`
      )
      .get({ from: fromDate, to: toDate }) as { v: number }
  ).v

  return rows.map((r) => ({
    vendorId: r.vendor_id,
    vendorName: r.vendor_name,
    billCount: r.n,
    spend: round2(r.v),
    share: total > 0 ? round2((r.v / total) * 100) : 0
  }))
}

export interface CashflowRow {
  month: string
  received: number
  paid: number
  net: number
}

/** Cash actually in and out, which is not the same shape as the P&L. */
export function cashflow(
  db: Database.Database,
  fromDate: string,
  toDate: string
): CashflowRow[] {
  return monthsBetween(fromDate, toDate).map((m) => {
    const row = db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN direction = 'in' THEN amount ELSE 0 END), 0) AS received,
           COALESCE(SUM(CASE WHEN direction = 'out' THEN amount ELSE 0 END), 0) AS paid
         FROM payments WHERE payment_date BETWEEN @from AND @to`
      )
      .get({ from: m.start, to: m.end }) as { received: number; paid: number }
    return {
      month: m.start.slice(0, 7),
      received: round2(row.received),
      paid: round2(row.paid),
      net: round2(row.received - row.paid)
    }
  })
}
