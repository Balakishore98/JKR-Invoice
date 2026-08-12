/**
 * Diagnostic: compares the imported invoices against the SALES registers
 * invoice-by-invoice for a given month, so gaps can be traced to specific
 * bills rather than guessed at from monthly totals.
 *
 *   npm run reconcile -- 2022-11
 */
import path from 'node:path'
import { getDb } from '../../src/main/db/client'
import { readWorkbook, asDate, cell, num, text } from '../../src/main/services/excel/readSheet'
import fs from 'node:fs'

const targetMonth = process.argv[2]
const SOURCE_DIR = 'D:\\Softwares\\JKR Billing Software\\jkr'

function listSalesFiles(dir: string): string[] {
  const found: string[] = []
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/SALES/i.test(entry.name) && entry.name.toLowerCase().endsWith('.xlsx')) {
        found.push(full)
      }
    }
  }
  walk(dir)
  return found
}

async function main(): Promise<void> {
  const registerByBill = new Map<
    number,
    { date: string; customer: string; net: number; file: string }
  >()

  for (const file of listSalesFiles(SOURCE_DIR)) {
    let sheets
    try {
      sheets = await readWorkbook(file)
    } catch {
      continue
    }
    for (const sheet of sheets) {
      for (let row = 1; row <= sheet.grid.length; row++) {
        const date = asDate(cell(sheet.grid, row, 3))
        const net = num(cell(sheet.grid, row, 9))
        const billNo = num(cell(sheet.grid, row, 2))
        if (!date || net === null || billNo === null) continue
        if (!Number.isInteger(billNo) || billNo < 1000 || billNo > 99999) continue
        registerByBill.set(billNo, {
          date,
          customer: text(cell(sheet.grid, row, 4)),
          net,
          file: path.basename(file)
        })
      }
    }
  }

  const db = getDb()
  const imported = new Map(
    (
      db
        .prepare('SELECT invoice_no as no, invoice_date as date, net_total as net FROM invoices')
        .all() as { no: number; date: string; net: number }[]
    ).map((r) => [r.no, r])
  )

  const rows = [...registerByBill.entries()]
    .filter(([, entry]) => !targetMonth || entry.date.startsWith(targetMonth))
    .sort((a, b) => a[0] - b[0])

  let missing = 0
  let mismatched = 0
  let matched = 0

  console.log(`Register rows in ${targetMonth ?? 'ALL'}: ${rows.length}\n`)
  for (const [billNo, entry] of rows) {
    const got = imported.get(billNo)
    if (!got) {
      missing++
      console.log(`MISSING  #${billNo} ${entry.date} ${entry.customer} register=${entry.net}`)
    } else if (Math.abs(got.net - entry.net) > 2) {
      mismatched++
      console.log(
        `DIFFERS  #${billNo} ${entry.date} ${entry.customer} register=${entry.net} imported=${got.net}`
      )
    } else {
      matched++
    }
  }

  console.log(`\nmatched=${matched} differs=${mismatched} missing=${missing}`)
}

main()
