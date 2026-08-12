/**
 * End-to-end smoke test: boots a real Electron app instance, exercises the
 * invoice/quotation flow through the same repositories and services the UI
 * uses, and renders a PDF. Run with:
 *
 *   npm run smoke
 *
 * Uses a throwaway database so it never touches real billing data.
 */
import { app } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { quit } from './quit'

const tmpDb = path.join(os.tmpdir(), `jkr-smoke-${process.pid}.sqlite3`)
process.env.JKR_DB_PATH = tmpDb

const RESULTS_PATH = path.join(process.cwd(), 'data', 'smoke-results.txt')
const lines: string[] = []

// Electron on Windows runs as a GUI subsystem process and is not attached to
// the console, so results are written to a file the caller can read.
function log(line: string): void {
  lines.push(line)
  console.log(line)
}

let failures = 0
function check(label: string, condition: boolean, detail = ''): void {
  if (condition) {
    log(`ok    ${label}`)
  } else {
    failures++
    log(`FAIL  ${label}${detail ? ' - ' + detail : ''}`)
  }
}

async function run(): Promise<void> {
  const { getDb, closeDb } = await import('../src/main/db/client')
  const { createCustomer } = await import('../src/main/db/repositories/customersRepo')
  const { createInvoice, getInvoice } = await import('../src/main/db/repositories/invoicesRepo')
  const { consumeNextInvoiceNo } = await import('../src/main/services/numbering')
  const { getSettings } = await import('../src/main/db/repositories/settingsRepo')
  const { calculateTax } = await import('../src/shared/taxCalc')
  const { amountToWords } = await import('../src/main/services/numberToWords')
  const { renderInvoiceHtml } = await import('../src/main/services/documentTemplate')
  const { renderPdfBuffer } = await import('../src/main/services/pdf')
  const { monthlySalesRegister, dashboardSummary } = await import(
    '../src/main/db/repositories/reportsRepo'
  )

  const db = getDb()
  const settings = getSettings(db)
  check('default settings seeded', settings.gstin === '33AGCPC0919L1ZR', settings.gstin ?? 'null')
  check('invoice counter starts at 6194', settings.nextInvoiceNo === 6194, String(settings.nextInvoiceNo))

  // --- Intrastate customer -------------------------------------------------
  const local = createCustomer(db, {
    name: 'SMOKE TEST ENGINEERING',
    gstin: '33AADFT4154D1ZK',
    addressLine1: 'No. 1, Test Street',
    addressLine2: null,
    city: 'Chennai',
    state: 'Tamil Nadu',
    stateCode: '33',
    pincode: '600058',
    phone: null,
    email: null,
    notes: null,
    isActive: true
  })
  check('customer created', local.id > 0)

  const items = [
    { siNo: 1, description: 'STFCR 8 CA 09 CATRIDGE', hsnCode: '84663090', qty: 2, unit: 'Nos', rate: 800, amount: 1600 },
    { siNo: 2, description: 'M3 BACK SCREW', hsnCode: '84669310', qty: 2, unit: 'Nos', rate: 30, amount: 60 }
  ]
  const tax = calculateTax({
    items,
    freightCharges: 0,
    discountAmount: 0,
    gstRate: settings.defaultGstRate,
    companyStateCode: settings.stateCode,
    customerStateCode: local.stateCode
  })
  // Mirrors real invoice #6193.
  check('intrastate CGST 149.4', tax.cgstAmount === 149.4, String(tax.cgstAmount))
  check('intrastate SGST 149.4', tax.sgstAmount === 149.4, String(tax.sgstAmount))
  check('intrastate IGST 0', tax.igstAmount === 0, String(tax.igstAmount))
  check('net total 1959', tax.netTotal === 1959, String(tax.netTotal))

  const invoiceNo = consumeNextInvoiceNo(db)
  check('consumed invoice no 6194', invoiceNo === 6194, String(invoiceNo))

  const invoice = createInvoice(db, {
    invoiceNo,
    invoiceDate: '2026-08-10',
    customerId: local.id,
    customerName: local.name,
    customerAddress: 'No. 1, Test Street\nChennai - 600058',
    customerGstin: local.gstin,
    customerState: local.state,
    customerStateCode: local.stateCode,
    poNumber: 'PO-123',
    poDate: null,
    dcNumber: null,
    dcDate: null,
    amountInWords: amountToWords(tax.netTotal),
    status: 'issued',
    source: 'app',
    quotationId: null,
    notes: null,
    items,
    ...tax
  })
  check('invoice persisted with items', invoice.items.length === 2, String(invoice.items.length))
  check(
    'amount in words',
    invoice.amountInWords === 'Rupees One Thousand Nine Hundred Fifty Nine Only',
    invoice.amountInWords
  )

  const reread = getInvoice(db, invoice.id)!
  check('reread net total matches', reread.netTotal === 1959, String(reread.netTotal))
  check('reread taxable value', reread.taxableValue === 1660, String(reread.taxableValue))

  // --- Interstate should switch to IGST ------------------------------------
  const igst = calculateTax({
    items,
    freightCharges: 0,
    discountAmount: 0,
    gstRate: 18,
    companyStateCode: '33',
    customerStateCode: '27'
  })
  check('interstate uses IGST', igst.igstAmount === 298.8 && igst.cgstAmount === 0, JSON.stringify(igst))

  // --- Freight is taxed, discount is deducted, both before GST -------------
  const withFreight = calculateTax({
    items: [{ siNo: 1, description: 'x', hsnCode: null, qty: 1, unit: 'Nos', rate: 13450, amount: 13450 }],
    freightCharges: 280,
    discountAmount: 0,
    gstRate: 18,
    companyStateCode: '33',
    customerStateCode: '33'
  })
  check('freight taxed (net 16201)', withFreight.netTotal === 16201, String(withFreight.netTotal))

  const withDiscount = calculateTax({
    items: [{ siNo: 1, description: 'x', hsnCode: null, qty: 1, unit: 'Nos', rate: 850, amount: 850 }],
    freightCharges: 0,
    discountAmount: 85,
    gstRate: 18,
    companyStateCode: '33',
    customerStateCode: '33'
  })
  check('discount deducted (taxable 765)', withDiscount.taxableValue === 765, String(withDiscount.taxableValue))

  // --- Reports -------------------------------------------------------------
  const register = monthlySalesRegister(db, '2026-01-01', '2026-12-31')
  check('sales register has the invoice', register.length === 1 && register[0]!.netTotal === 1959)
  const dash = dashboardSummary(db)
  check('dashboard outstanding picked up', dash.outstandingCount === 1, String(dash.outstandingCount))

  // --- PDF rendering -------------------------------------------------------
  const html = renderInvoiceHtml(reread, getSettings(db))
  check('html contains customer', html.includes('SMOKE TEST ENGINEERING'))
  check('html contains HSN', html.includes('84663090'))
  check('html shows net total', html.includes('1,959.00'))

  const pdf = await renderPdfBuffer(html)
  check('pdf produced', pdf.length > 5000, `${pdf.length} bytes`)
  check('pdf has PDF header', pdf.subarray(0, 5).toString() === '%PDF-')

  closeDb()
  fs.rmSync(tmpDb, { force: true })
  fs.rmSync(`${tmpDb}-wal`, { force: true })
  fs.rmSync(`${tmpDb}-shm`, { force: true })
}

app.whenReady().then(async () => {
  try {
    await run()
  } catch (error) {
    failures++
    log(String(error instanceof Error ? error.stack : error))
  }
  log(failures === 0 ? '\nAll smoke checks passed.' : `\n${failures} check(s) FAILED.`)
  fs.mkdirSync(path.dirname(RESULTS_PATH), { recursive: true })
  fs.writeFileSync(RESULTS_PATH, lines.join('\n'), 'utf-8')
  quit(failures === 0 ? 0 : 1)
})
