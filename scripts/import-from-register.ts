/**
 * Imports invoices that exist in JKR's filed SALES register but have no usable
 * detail sheet.
 *
 *   npm run import:register -- 4629 4702 4902
 *   npm run import:register -- 4629 4702 4902 --apply
 *
 * Three ways a detail sheet can fail while the invoice is perfectly real:
 *   - the sheet has no date on it (#4702)
 *   - the sheet was copied from another invoice and still carries that
 *     invoice's number and figures (#4629's "MADHU 4629" parses as #4614)
 *   - there is no sheet at all (#4902)
 *
 * The register is the filed document, so it supplies the date and the money.
 * Where a detail sheet does parse to the same number AND agrees with the filed
 * total, its line items and address are taken as well; otherwise the invoice is
 * stored header-only, which is what the original migration did for the
 * pre-2019 years.
 */
import fs from 'node:fs'
import path from 'node:path'
import { readWorkbook, text, asDate, type Grid } from '../src/main/services/excel/readSheet'
import { parseInvoiceSheet, type ParsedInvoice } from '../src/main/services/excel/parseInvoiceSheet'
import { amountToWords } from '../src/main/services/numberToWords'
import { quit } from './quit'

const ARCHIVE = path.join(process.env.USERPROFILE ?? '', 'Dropbox', 'jkr')
const apply = process.argv.includes('--apply')
const WANTED = process.argv
  .slice(2)
  .filter((a) => /^\d+$/.test(a))
  .map(Number)

type RawRow = Grid[number]

interface RegisterRow {
  invoiceNo: number
  date: string
  customer: string
  taxable: number
  cgst: number
  sgst: number
  net: number
  source: string
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (entry.name.toLowerCase().endsWith('.xlsx') && !entry.name.startsWith('~$')) {
      out.push(full)
    }
  }
  return out
}


const MONTH_NAMES = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'
]

/** The month a register sheet covers, from names like "AUG'18" or "JULY'20". */
function monthFromSheetName(sheetName: string): number | null {
  const upper = sheetName.toUpperCase()
  for (let i = 0; i < MONTH_NAMES.length; i++) {
    if (upper.includes(MONTH_NAMES[i]!)) return i + 1
  }
  return null
}

/**
 * Reconciles a register date against the month its sheet covers.
 *
 * Some register rows have day and month transposed: every dated row on the
 * 2018 "AUG'18" sheet reads as 2018-01-08, 2018-02-08, 2018-11-08 and so on —
 * January, February and November on a sheet of August invoices. In each the
 * day is 08 (August) and the month is the real day. Swapping is only safe when
 * it actually resolves to the sheet's month, so anything that stays
 * inconsistent is refused rather than guessed at.
 */
function reconcileDate(iso: string, sheetMonth: number | null): { date: string; note: string } | null {
  if (sheetMonth === null) return { date: iso, note: '' }

  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  if (m === sheetMonth) return { date: iso, note: '' }

  // Day and month swapped: the stored "day" is the real month.
  if (d === sheetMonth && m >= 1 && m <= 31) {
    const swapped = `${y}-${String(d).padStart(2, '0')}-${String(m).padStart(2, '0')}`
    return { date: swapped, note: ` (day/month transposed in the register: ${iso})` }
  }

  return null
}

/**
 * Reads one register row: S.No | Bill No | Date | Customer | Value | CGST | SGST | Net.
 *
 * The row is compacted to its non-empty cells first. Registers carry blank
 * spacer columns that differ between years, so indexing the raw row walks off
 * by one and reads the wrong cell as the date.
 *
 * Raw values are kept alongside the text: a date cell is usually a real Date
 * object, and handing asDate the string form throws away information it would
 * otherwise use.
 */
function readRegisterRow(
  row: RawRow,
  want: number,
  where: string,
  sheetMonth: number | null
): RegisterRow | null {
  const cellsWithRaw = row
    .map((raw) => ({ raw, txt: text(raw) }))
    .filter((c) => c.txt.trim() !== '')

  const at = cellsWithRaw.findIndex((c) => c.txt.trim() === String(want))
  if (at < 0) return null

  const rawDate = asDate(cellsWithRaw[at + 1]?.raw ?? null)
  const customer = (cellsWithRaw[at + 2]?.txt ?? '').trim()
  const numbers = cellsWithRaw
    .slice(at + 3)
    .map((c) => Number(String(c.txt).replace(/[, ]/g, '')))
    .filter((n) => Number.isFinite(n) && n !== 0)

  if (!rawDate || !customer || numbers.length < 4) return null

  const reconciled = reconcileDate(rawDate, sheetMonth)
  if (!reconciled) return null
  const date = reconciled.date

  const net = numbers[numbers.length - 1]!
  const sgst = numbers[numbers.length - 2]!
  const cgst = numbers[numbers.length - 3]!
  const taxable = numbers[numbers.length - 4]!

  // Refuse a row whose own arithmetic does not add up. The columns differ
  // between years (some carry a freight column), and a misread must never
  // become an invoice.
  if (Math.abs(net - (taxable + cgst + sgst)) > 2) return null

  return {
    invoiceNo: want,
    date,
    customer,
    taxable,
    cgst,
    sgst,
    net,
    source: where + reconciled.note
  }
}

async function main(): Promise<void> {
  if (WANTED.length === 0) throw new Error('Give one or more invoice numbers.')

  const installed = path.join(
    process.env.APPDATA ?? '',
    'jkr-billing-software',
    'jkr-billing.sqlite3'
  )
  const dev = path.join(process.cwd(), 'data', 'jkr-billing.sqlite3')
  process.env.JKR_DB_PATH = fs.existsSync(installed) ? installed : dev

  const { getDb } = await import('../src/main/db/client')
  const db = getDb()

  console.log(apply ? 'Mode: APPLYING\n' : 'Mode: REPORT ONLY\n')

  const files = walk(ARCHIVE)
  const registers = files.filter(
    (f) => /SALES/i.test(path.basename(f)) && !/autosaved|conflicted/i.test(path.basename(f))
  )

  // 1. Find each wanted invoice in the filed registers.
  const found = new Map<number, RegisterRow>()
  for (const file of registers) {
    let sheets
    try {
      sheets = await readWorkbook(file)
    } catch {
      continue
    }
    for (const sheet of sheets) {
      for (const row of sheet.grid) {
        for (const want of WANTED) {
          if (found.has(want)) continue
          const parsed = readRegisterRow(
            row,
            want,
            `${path.basename(file)} [${sheet.name}]`,
            monthFromSheetName(sheet.name)
          )
          if (parsed) found.set(want, parsed)
        }
      }
    }
  }

  // 2. Look for a detail sheet that genuinely belongs to each one.
  const details = new Map<number, ParsedInvoice>()
  for (const file of files) {
    let sheets
    try {
      sheets = await readWorkbook(file)
    } catch {
      continue
    }
    for (const sheet of sheets) {
      for (const want of WANTED) {
        if (details.has(want) || !new RegExp(`\\b${want}\\b`).test(sheet.name)) continue
        let parsed: ParsedInvoice | null = null
        try {
          parsed = parseInvoiceSheet(sheet.grid)
        } catch {
          continue
        }
        const reg = found.get(want)
        if (!parsed || !reg) continue
        // The sheet must claim this invoice AND agree with the filed money.
        // "MADHU 4629" claims #4614 and carries #4614's figures.
        if (parsed.invoiceNo !== want) continue
        if (parsed.netTotal !== null && Math.abs(parsed.netTotal - reg.net) > 2) continue
        details.set(want, parsed)
      }
    }
  }

  const insertInvoice = db.prepare(
    `INSERT INTO invoices (
       invoice_no, invoice_date, customer_id, customer_name, customer_address, customer_gstin,
       customer_state, customer_state_code, po_number, dc_number,
       subtotal, discount_amount, taxable_value, cgst_rate, cgst_amount, sgst_rate, sgst_amount,
       igst_rate, igst_amount, freight_charges, round_off, net_total, amount_in_words,
       status, source, notes
     ) VALUES (
       @invoiceNo, @invoiceDate, @customerId, @customerName, @customerAddress, @customerGstin,
       'Tamil Nadu', '33', NULL, NULL,
       @taxable, 0, @taxable, 9, @cgst, 9, @sgst,
       0, 0, 0, @roundOff, @net, @words,
       'paid', 'register_import', @notes
     )`
  )
  const insertItem = db.prepare(
    `INSERT INTO invoice_items (invoice_id, si_no, description, hsn_code, qty, unit, rate, amount)
     VALUES (@invoiceId, @siNo, @description, @hsnCode, @qty, 'Nos', @rate, @amount)`
  )

  const customerIdByName = new Map<string, number>()
  for (const row of db.prepare('SELECT id, name FROM customers').all() as {
    id: number
    name: string
  }[]) {
    customerIdByName.set(row.name.toUpperCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim(), row.id)
  }
  const lookupCustomer = (name: string): number | null =>
    customerIdByName.get(name.toUpperCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim()) ?? null

  let written = 0
  for (const want of WANTED) {
    const reg = found.get(want)
    if (!reg) {
      console.log(`#${want}  NOT FOUND in any register`)
      continue
    }
    if (db.prepare('SELECT 1 FROM invoices WHERE invoice_no = ?').get(want)) {
      console.log(`#${want}  already in the database - skipped`)
      continue
    }

    const detail = details.get(want)
    console.log(
      `#${want}  ${reg.date}  ${reg.customer.slice(0, 36).padEnd(36)} net ${reg.net
        .toLocaleString('en-IN')
        .padStart(9)}  ${detail ? `${detail.items.length} line item(s) from its sheet` : 'header-only'}`
    )
    console.log(`        ${reg.source}`)

    if (!apply) continue

    const customerName = detail?.customerName || reg.customer
    const result = insertInvoice.run({
      invoiceNo: want,
      invoiceDate: reg.date,
      customerId: lookupCustomer(customerName),
      customerName,
      customerAddress: detail?.customerAddress ?? null,
      customerGstin: detail?.customerGstin ?? null,
      taxable: reg.taxable,
      cgst: reg.cgst,
      sgst: reg.sgst,
      roundOff: Math.round((reg.net - (reg.taxable + reg.cgst + reg.sgst)) * 100) / 100,
      net: reg.net,
      words: amountToWords(reg.net),
      notes:
        `Imported from register (${reg.source})` +
        (detail ? ' with line items from its detail sheet' : ' - no usable detail sheet')
    })
    const invoiceId = Number(result.lastInsertRowid)
    for (const item of detail?.items ?? []) {
      insertItem.run({
        invoiceId,
        siNo: item.siNo,
        description: item.description,
        hsnCode: item.hsnCode,
        qty: item.qty,
        rate: item.rate,
        amount: item.amount
      })
    }
    written++
  }

  console.log(apply ? `\nImported ${written}.` : '\nRe-run with --apply to write them.')
  console.log(
    `Database holds ${(db.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c} invoices.`
  )
}

main()
  .then(() => quit(0))
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    quit(1)
  })
