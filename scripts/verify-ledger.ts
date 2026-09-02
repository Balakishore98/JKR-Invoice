/**
 * Proves the vendor / purchase / payment / P&L layer.
 *
 *   npm run verify:ledger
 *
 * Runs against a throwaway copy of the real database so the arithmetic is
 * exercised against real invoice history, not a toy fixture. The live database
 * is never opened for writing.
 *
 * The properties that matter here are the ones that quietly corrupt a ledger:
 * a payment applied twice, a part payment leaving the wrong balance, a
 * cancelled invoice still counted as owed, GST leaking into profit.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { quit } from './quit'

let failures = 0
function check(label: string, condition: boolean, detail = ''): void {
  console.log(`${condition ? 'ok  ' : 'FAIL'}  ${label}${detail ? ` - ${detail}` : ''}`)
  if (!condition) failures++
}

function near(a: number, b: number, tolerance = 0.5): boolean {
  return Math.abs(a - b) <= tolerance
}

async function main(): Promise<void> {
  const live = path.join(process.env.APPDATA ?? '', 'jkr-billing-software', 'jkr-billing.sqlite3')
  if (!fs.existsSync(live)) throw new Error(`No installed database at ${live}`)

  const scratch = path.join(os.tmpdir(), `jkr-ledger-test-${process.pid}.sqlite3`)
  fs.copyFileSync(live, scratch)
  process.env.JKR_DB_PATH = scratch

  const { getDb, closeDb } = await import('../src/main/db/client')
  const vendors = await import('../src/main/db/repositories/vendorsRepo')
  const purchases = await import('../src/main/db/repositories/purchasesRepo')
  const expensesRepo = await import('../src/main/db/repositories/expensesRepo')
  const payments = await import('../src/main/db/repositories/paymentsRepo')
  const pnl = await import('../src/main/db/repositories/pnlRepo')
  const db = getDb()

  console.log('--- schema ---')
  for (const table of ['vendors', 'purchases', 'purchase_items', 'expenses', 'payments', 'payment_allocations']) {
    check(
      `table ${table} exists`,
      !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)
    )
  }

  console.log('\n--- vendors ---')
  const vendor = vendors.createVendor(db, {
    name: 'FALCON STEEL INDIA',
    gstin: '33AABCF1234M1Z5',
    addressLine1: 'Ambattur Industrial Estate',
    addressLine2: null,
    city: 'Chennai',
    state: 'Tamil Nadu',
    stateCode: '33',
    pincode: '600058',
    phone: '9840012345',
    email: null,
    contactPerson: null,
    category: 'Raw material',
    paymentTermsDays: 30,
    openingBalance: 0,
    notes: null
  })
  check('vendor created', vendor.id > 0, vendor.name)
  check('vendor appears in the list', vendors.listVendors(db, 'FALCON').length === 1)
  check('deactivated vendors drop out', (() => {
    const temp = vendors.createVendor(db, { ...vendor, name: 'TEMP VENDOR' } as never)
    vendors.deactivateVendor(db, temp.id)
    return vendors.listVendors(db, 'TEMP VENDOR').length === 0
  })())

  console.log('\n--- purchases: GST split matches the sales engine ---')
  // 10,000 of steel, intrastate, 18% -> CGST 900 + SGST 900, net 11,800.
  const bill = purchases.createPurchase(db, {
    billNo: 'FS/2026/881',
    billDate: '2026-08-10',
    dueDate: '2026-09-09',
    vendorId: vendor.id,
    vendorName: vendor.name,
    vendorGstin: vendor.gstin,
    vendorStateCode: '33',
    gstRate: 18,
    costType: 'goods',
    category: 'Raw material',
    items: [
      { siNo: 1, description: 'EN8 round bar 40mm', hsnCode: '72142090', qty: 100, unit: 'Kg', rate: 100, amount: 10000 }
    ]
  })
  check('taxable value', near(bill.taxableValue, 10000), String(bill.taxableValue))
  check('CGST 900', near(bill.cgstAmount, 900), String(bill.cgstAmount))
  check('SGST 900', near(bill.sgstAmount, 900), String(bill.sgstAmount))
  check('no IGST intrastate', near(bill.igstAmount, 0))
  check('net 11800', near(bill.netTotal, 11800), String(bill.netTotal))
  check('starts unpaid', bill.status === 'unpaid', bill.status)
  check('balance is the whole bill', near(bill.balanceAmount ?? 0, 11800))

  // Interstate vendor must produce IGST, not CGST/SGST.
  const outState = purchases.createPurchase(db, {
    billNo: 'MH/77',
    billDate: '2026-08-11',
    vendorId: vendor.id,
    vendorName: 'PUNE CARBIDE CO',
    vendorStateCode: '27',
    gstRate: 18,
    items: [{ siNo: 1, description: 'Carbide inserts', hsnCode: '82090090', qty: 10, unit: 'Nos', rate: 500, amount: 5000 }]
  })
  check('interstate uses IGST', near(outState.igstAmount, 900) && near(outState.cgstAmount, 0), `igst ${outState.igstAmount}`)

  console.log('\n--- payments against a purchase ---')
  payments.createPayment(db, {
    direction: 'out',
    paymentDate: '2026-08-20',
    partyType: 'vendor',
    partyId: vendor.id,
    partyName: vendor.name,
    amount: 5000,
    mode: 'neft',
    reference: 'NEFT/8891',
    allocations: [{ documentType: 'purchase', documentId: bill.id, amount: 5000 }]
  })
  const partPaid = purchases.getPurchase(db, bill.id)!
  check('part payment recorded', near(partPaid.paidAmount ?? 0, 5000), String(partPaid.paidAmount))
  check('balance falls to 6800', near(partPaid.balanceAmount ?? 0, 6800), String(partPaid.balanceAmount))
  check('status becomes partial', partPaid.status === 'partial', partPaid.status)

  let refused = ''
  try {
    payments.createPayment(db, {
      direction: 'out',
      paymentDate: '2026-08-21',
      partyType: 'vendor',
      partyId: vendor.id,
      partyName: vendor.name,
      amount: 50000,
      allocations: [{ documentType: 'purchase', documentId: bill.id, amount: 50000 }]
    })
  } catch (error) {
    refused = error instanceof Error ? error.message : String(error)
  }
  check('over-allocation is refused', refused.includes('outstanding'), refused.slice(0, 60))

  const settle = payments.createPayment(db, {
    direction: 'out',
    paymentDate: '2026-08-25',
    partyType: 'vendor',
    partyId: vendor.id,
    partyName: vendor.name,
    amount: 6800,
    allocations: [{ documentType: 'purchase', documentId: bill.id, amount: 6800 }]
  })
  check('settled bill reads paid', purchases.getPurchase(db, bill.id)!.status === 'paid')

  payments.deletePayment(db, settle.id)
  check(
    'deleting a payment reopens the bill',
    purchases.getPurchase(db, bill.id)!.status === 'partial',
    purchases.getPurchase(db, bill.id)!.status
  )
  check(
    'and restores the balance',
    near(purchases.getPurchase(db, bill.id)!.balanceAmount ?? 0, 6800)
  )

  console.log('\n--- receivables against real invoice history ---')
  const invoice = db
    .prepare("SELECT id, net_total, customer_id, customer_name FROM invoices WHERE status <> 'cancelled' AND customer_id IS NOT NULL ORDER BY invoice_no DESC LIMIT 1")
    .get() as { id: number; net_total: number; customer_id: number; customer_name: string }

  const before = payments.outstanding(db, 'in')
  const beforeTotal = before.totals.total
  check('every invoice starts outstanding', beforeTotal > 0, `Rs ${Math.round(beforeTotal).toLocaleString('en-IN')}`)

  const half = Math.round(invoice.net_total / 2)
  payments.createPayment(db, {
    direction: 'in',
    paymentDate: '2026-08-31',
    partyType: 'customer',
    partyId: invoice.customer_id,
    partyName: invoice.customer_name,
    amount: half,
    mode: 'upi',
    allocations: [{ documentType: 'invoice', documentId: invoice.id, amount: half }]
  })
  const after = payments.outstanding(db, 'in')
  check(
    'receipt reduces receivables by exactly the amount',
    near(beforeTotal - after.totals.total, half, 1),
    `${Math.round(beforeTotal - after.totals.total)} vs ${half}`
  )
  check(
    'the invoice is now partial',
    (db.prepare('SELECT status s FROM invoices WHERE id = ?').get(invoice.id) as { s: string }).s === 'partial'
  )
  check(
    'ageing buckets add up to the total',
    near(
      after.totals.current + after.totals.d31to60 + after.totals.d61to90 + after.totals.over90,
      after.totals.total,
      2
    )
  )
  check('per-party totals add up to the total', near(after.byParty.reduce((s, p) => s + p.total, 0), after.totals.total, 2))

  // A cancelled invoice is not owed.
  const toCancel = db.prepare("SELECT id, net_total FROM invoices WHERE status = 'issued' ORDER BY invoice_no DESC LIMIT 1").get() as { id: number; net_total: number } | undefined
  if (toCancel) {
    const beforeCancel = payments.outstanding(db, 'in').totals.total
    db.prepare("UPDATE invoices SET status = 'cancelled' WHERE id = ?").run(toCancel.id)
    const afterCancel = payments.outstanding(db, 'in').totals.total
    check(
      'cancelled invoices drop out of receivables',
      near(beforeCancel - afterCancel, toCancel.net_total, 1),
      `${Math.round(beforeCancel - afterCancel)} vs ${toCancel.net_total}`
    )
  }

  console.log('\n--- profit and loss ---')
  expensesRepo.createExpense(db, {
    expenseDate: '2026-08-15',
    category: 'Electricity',
    description: 'TNEB August',
    vendorId: null,
    vendorName: null,
    amount: 12000,
    gstAmount: 0,
    itcEligible: false,
    paymentMode: 'bank',
    reference: null,
    notes: null
  })

  const report = pnl.profitAndLoss(db, '2026-08-01', '2026-08-31')
  const salesTaxable = (
    db
      .prepare("SELECT COALESCE(SUM(taxable_value),0) v FROM invoices WHERE invoice_date BETWEEN '2026-08-01' AND '2026-08-31' AND status <> 'cancelled'")
      .get() as { v: number }
  ).v

  check('revenue is taxable value, not net total', near(report.revenue, salesTaxable, 1), String(report.revenue))
  check('cost of materials = goods purchases', near(report.costOfGoods, 15000), String(report.costOfGoods))
  check('gross profit = revenue - materials', near(report.grossProfit, report.revenue - report.costOfGoods))
  check('operating expenses picked up', near(report.operatingExpenses, 12000), String(report.operatingExpenses))
  check('net profit = gross - expenses', near(report.netProfit, report.grossProfit - 12000))
  check('GST is excluded from profit', report.revenue < salesTaxable * 1.05)
  check('GST on sales reported separately', report.gstOnSales > 0, String(report.gstOnSales))
  check(
    'net GST payable = collected - reclaimable',
    near(report.gstNetPayable, report.gstOnSales - report.gstOnPurchases)
  )
  check('monthly trend covers the period', report.monthly.length === 1, `${report.monthly.length} month(s)`)
  check('costs no longer flagged incomplete', report.costsIncomplete === false)

  const emptyPeriod = pnl.profitAndLoss(db, '2019-01-01', '2019-01-31')
  check(
    'a period with sales but no costs is flagged',
    emptyPeriod.revenue > 0 && emptyPeriod.costsIncomplete === true
  )

  console.log('\n--- analysis ---')
  const byCustomer = pnl.revenueByCustomer(db, '2026-04-01', '2026-08-31')
  check('revenue by customer returns rows', byCustomer.length > 0, `${byCustomer.length} customers`)
  check('shares sum to about 100%', near(byCustomer.reduce((s, r) => s + r.share, 0), 100, 2) || byCustomer.length >= 20)
  const byVendor = pnl.spendByVendor(db, '2026-08-01', '2026-08-31')
  check('spend by vendor returns rows', byVendor.length === 2, `${byVendor.length}`)
  const flow = pnl.cashflow(db, '2026-08-01', '2026-08-31')
  check('cashflow reports money out', flow.length === 1 && flow[0]!.paid > 0, JSON.stringify(flow[0]))

  console.log('\n--- guards ---')
  let deleteRefused = ''
  try {
    purchases.deletePurchase(db, bill.id)
  } catch (error) {
    deleteRefused = error instanceof Error ? error.message : String(error)
  }
  check('cannot delete a bill with payments on it', deleteRefused.includes('payments'), deleteRefused.slice(0, 50))

  closeDb()
  fs.rmSync(scratch, { force: true })
  for (const suffix of ['-wal', '-shm']) fs.rmSync(scratch + suffix, { force: true })

  console.log(failures ? `\n${failures} check(s) FAILED.` : '\nLedger verified.')
  if (failures) throw new Error('ledger verification failed')
}

main()
  .then(() => quit(0))
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    quit(1)
  })
