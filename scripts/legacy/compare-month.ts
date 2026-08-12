/**
 * Cross-checks one month's invoices in the database against a monthly Excel
 * workbook, invoice by invoice.
 *
 *   npm run compare -- "<path to xlsx>" 2026-07
 */
import path from 'node:path'
import { readWorkbook } from '../../src/main/services/excel/readSheet'
import { parseInvoiceSheet } from '../../src/main/services/excel/parseInvoiceSheet'
import fs from 'node:fs'
import { quit } from '../quit'

const file = process.argv.find((a) => a.toLowerCase().endsWith('.xlsx'))
const month = process.argv.find((a) => /^\d{4}-\d{2}$/.test(a))

function money(n: number | null | undefined): string {
  return (n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })
}

async function main(): Promise<void> {
  if (!file) {
    console.error('usage: npm run compare -- "<file.xlsx>" [YYYY-MM]')
    process.exit(1)
  }

  const installed = path.join(
    process.env.APPDATA ?? '',
    'jkr-billing-software',
    'jkr-billing.sqlite3'
  )
  const dev = path.join(process.cwd(), 'data', 'jkr-billing.sqlite3')
  process.env.JKR_DB_PATH = fs.existsSync(installed) ? installed : dev

  const { getDb } = await import('../../src/main/db/client')
  const db = getDb()

  // ---- Excel side -------------------------------------------------------
  const sheets = await readWorkbook(file)
  console.log(`Excel file : ${path.basename(file)}  (${sheets.length} sheets)\n`)

  interface ExcelInvoice {
    invoiceNo: number
    date: string | null
    customer: string
    items: number
    goods: number
    freight: number
    discount: number
    subtotalCell: number | null
    cgst: number
    sgst: number
    net: number | null
    sheet: string
  }

  const excel: ExcelInvoice[] = []
  for (const sheet of sheets) {
    const parsed = parseInvoiceSheet(sheet.grid)
    if (!parsed) continue
    excel.push({
      invoiceNo: parsed.invoiceNo,
      date: parsed.invoiceDate,
      customer: parsed.customerName,
      items: parsed.items.length,
      goods: parsed.items.reduce((s, i) => s + i.amount, 0),
      freight: parsed.freightCharges,
      discount: parsed.discountAmount,
      subtotalCell: parsed.subtotalCell,
      cgst: parsed.cgstAmount,
      sgst: parsed.sgstAmount,
      net: parsed.netTotal,
      sheet: sheet.name
    })
  }
  excel.sort((a, b) => a.invoiceNo - b.invoiceNo)

  // ---- Database side ----------------------------------------------------
  const dbRows = db
    .prepare(
      `SELECT invoice_no as invoiceNo, invoice_date as date, customer_name as customer,
              subtotal as goods, freight_charges as freight, discount_amount as discount,
              taxable_value as taxable, cgst_amount as cgst, sgst_amount as sgst,
              net_total as net,
              (SELECT COUNT(*) FROM invoice_items WHERE invoice_id = invoices.id) as items
       FROM invoices
       WHERE invoice_no BETWEEN ? AND ?
       ORDER BY invoice_no`
    )
    .all(
      Math.min(...excel.map((e) => e.invoiceNo)),
      Math.max(...excel.map((e) => e.invoiceNo))
    ) as Record<string, number | string>[]

  const dbByNo = new Map(dbRows.map((r) => [Number(r.invoiceNo), r]))

  console.log('=== EXCEL vs DATABASE, invoice by invoice ===\n')
  let mismatches = 0

  for (const e of excel) {
    const d = dbByNo.get(e.invoiceNo)
    if (!d) {
      mismatches++
      console.log(`#${e.invoiceNo}  MISSING FROM DATABASE  (${e.sheet}, ${e.customer})`)
      continue
    }

    const problems: string[] = []
    if (Math.abs(Number(d.net) - (e.net ?? 0)) > 1) {
      problems.push(`net: excel ${money(e.net)} vs db ${money(Number(d.net))}`)
    }
    if (Math.abs(Number(d.goods) - e.goods) > 1) {
      problems.push(`goods: excel ${money(e.goods)} vs db ${money(Number(d.goods))}`)
    }
    if (Math.abs(Number(d.freight) - e.freight) > 1) {
      problems.push(`freight: excel ${money(e.freight)} vs db ${money(Number(d.freight))}`)
    }
    if (Math.abs(Number(d.cgst) - e.cgst) > 1) {
      problems.push(`cgst: excel ${money(e.cgst)} vs db ${money(Number(d.cgst))}`)
    }
    if (e.date && d.date !== e.date) {
      problems.push(`date: excel ${e.date} vs db ${d.date}`)
    }
    if (Number(d.items) !== e.items) {
      problems.push(`line items: excel ${e.items} vs db ${d.items}`)
    }

    if (problems.length > 0) {
      mismatches++
      console.log(`#${e.invoiceNo}  ${e.customer}`)
      problems.forEach((p) => console.log(`      ${p}`))
    } else {
      console.log(
        `#${e.invoiceNo}  ok   ${String(e.customer).slice(0, 34).padEnd(34)} net ${money(e.net).padStart(12)}`
      )
    }
  }

  // Rows in the DB for this range that the Excel file does not contain.
  for (const row of dbRows) {
    if (!excel.some((e) => e.invoiceNo === Number(row.invoiceNo))) {
      console.log(
        `#${row.invoiceNo}  IN DATABASE BUT NOT IN THIS FILE  (${row.customer}, ${row.date}, net ${money(Number(row.net))})`
      )
    }
  }

  // ---- Month totals -----------------------------------------------------
  if (month) {
    const totals = db
      .prepare(
        `SELECT COUNT(*) n, SUM(subtotal) goods, SUM(freight_charges) freight,
                SUM(taxable_value) taxable, SUM(cgst_amount) cgst,
                SUM(sgst_amount) sgst, SUM(net_total) net
         FROM invoices
         WHERE status <> 'cancelled' AND strftime('%Y-%m', invoice_date) = ?`
      )
      .get(month) as Record<string, number>

    console.log(`\n=== DATABASE totals for ${month} ===`)
    console.log(`  invoices ${totals.n}`)
    console.log(`  goods    ${money(totals.goods)}`)
    console.log(`  freight  ${money(totals.freight)}`)
    console.log(`  taxable  ${money(totals.taxable)}`)
    console.log(`  cgst     ${money(totals.cgst)}   sgst ${money(totals.sgst)}`)
    console.log(`  net      ${money(totals.net)}`)

    const excelNet = excel.reduce((s, e) => s + (e.net ?? 0), 0)
    console.log(`\n=== EXCEL totals across the ${excel.length} invoice sheets in this file ===`)
    console.log(`  net      ${money(excelNet)}`)
  }

  console.log(`\n${mismatches === 0 ? 'No mismatches.' : `${mismatches} invoice(s) differ.`}`)
}

// Runs inside Electron (better-sqlite3 is built against its ABI), so the
// process must be told to exit or it lingers with no window.
main()
  .then(() => quit(0))
  .catch((error) => {
    console.error(error)
    quit(1)
  })
