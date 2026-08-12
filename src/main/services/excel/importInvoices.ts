/**
 * Reads invoices that staff typed into the Excel workbooks and adds any the
 * database does not already hold.
 *
 * This exists for the changeover period. JKR bill from several PCs into a
 * shared Dropbox folder; until they stop doing that, the app would otherwise
 * sit frozen at whatever it was seeded with while the real billing carried on
 * in Excel.
 *
 * It only ever ADDS. An invoice already in the database is never re-read,
 * re-priced or overwritten — those figures were filed with GST, and a sheet
 * edited afterwards must not silently rewrite the filed record.
 *
 * The same function backs the in-app importer and `npm run import:missing`,
 * so the two cannot drift apart.
 */
import fs from 'node:fs'
import path from 'node:path'
import type Database from 'better-sqlite3'
import { readWorkbook } from './readSheet'
import { parseInvoiceSheet } from './parseInvoiceSheet'
import { calculateTax, round2 } from '../../../shared/taxCalc'
import { amountToWords } from '../numberToWords'

const COMPANY_STATE_CODE = '33'
const GST_RATE = 18

/**
 * Excel autosave snapshots and cloud-sync conflict copies hold mid-edit state.
 * Reading them as if they were filed invoices produced five wrong dates when
 * this was checked against the register, so they are ignored outright.
 */
const NOT_AUTHORITATIVE = /\(autosaved\)|conflicted copy|autorecovered/i

/**
 * How far above the highest known invoice number a sheet may claim before it
 * is treated as a typo rather than a new bill.
 *
 * JKR's June 2026 register contains an Excel fill-series accident running
 * 6168 → 6469 → 6770 → 7071, stepping by 301. Importing those would invent
 * phantom invoices and shove the live counter thousands of numbers forward.
 * They bill roughly 8–20 a month, so a genuine gap of more than 100 would mean
 * the app had not been opened in half a year.
 */
const MAX_PLAUSIBLE_JUMP = 100

export interface ImportedInvoice {
  invoiceNo: number
  date: string
  customerName: string
  netTotal: number
  file: string
  sheet: string
}

export interface ImportSkip {
  invoiceNo: number
  reason: string
  file: string
  sheet: string
}

export interface ImportResult {
  folder: string
  ok: boolean
  message: string
  filesScanned: number
  imported: ImportedInvoice[]
  skipped: ImportSkip[]
  counterMovedTo: number | null
}

export interface ImportOptions {
  folder: string
  /** Report what would happen without writing anything. */
  dryRun?: boolean
}

function listExcelFiles(dir: string): string[] {
  const found: string[] = []
  const walk = (current: string): void => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(current, { withFileTypes: true })
    } catch {
      // An unreadable subfolder must not abort the whole scan.
      return
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (
        entry.isFile() &&
        entry.name.toLowerCase().endsWith('.xlsx') &&
        !entry.name.startsWith('~$') &&
        !NOT_AUTHORITATIVE.test(entry.name)
      ) {
        found.push(full)
      }
    }
  }
  walk(dir)
  return found.sort()
}

function stateCodeFromGstin(gstin: string | null): string | null {
  if (!gstin || gstin.length < 2) return null
  const prefix = gstin.slice(0, 2)
  return /^\d{2}$/.test(prefix) ? prefix : null
}

/** Normalises customer names so "R.K. INDUSTRIES," and "RK Industries" merge. */
function customerKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/[.,'"()]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\b(PVT|PRIVATE)\b/g, 'PVT')
    .replace(/\b(LTD|LIMITED)\b/g, 'LTD')
    .trim()
}

export async function importInvoicesFromExcel(
  db: Database.Database,
  options: ImportOptions
): Promise<ImportResult> {
  const { folder, dryRun = false } = options
  const empty: ImportResult = {
    folder,
    ok: false,
    message: '',
    filesScanned: 0,
    imported: [],
    skipped: [],
    counterMovedTo: null
  }

  if (!folder) {
    return { ...empty, message: 'No Excel folder is set.' }
  }
  // Dropbox may not have finished syncing, or the folder may be on a machine
  // that is offline. Neither is an error worth interrupting anyone over.
  if (!fs.existsSync(folder)) {
    return { ...empty, message: `Folder not found: ${folder}` }
  }
  if (!fs.statSync(folder).isDirectory()) {
    return { ...empty, message: `Not a folder: ${folder}` }
  }

  const existing = new Set(
    (db.prepare('SELECT invoice_no n FROM invoices').all() as { n: number }[]).map((r) => r.n)
  )
  const highestKnown = existing.size
    ? (db.prepare('SELECT MAX(invoice_no) m FROM invoices').get() as { m: number }).m
    : 0

  const customerIdByKey = new Map<string, number>()
  for (const row of db.prepare('SELECT id, name FROM customers').all() as {
    id: number
    name: string
  }[]) {
    customerIdByKey.set(customerKey(row.name), row.id)
  }

  const imported: ImportedInvoice[] = []
  const skipped: ImportSkip[] = []
  const inserts: (() => void)[] = []
  const seen = new Set<number>()

  const insertInvoice = db.prepare(
    `INSERT INTO invoices (
       invoice_no, invoice_date, customer_id, customer_name, customer_address, customer_gstin,
       customer_state, customer_state_code, po_number, dc_number,
       subtotal, discount_amount, taxable_value, cgst_rate, cgst_amount, sgst_rate, sgst_amount,
       igst_rate, igst_amount, freight_charges, round_off, net_total, amount_in_words,
       status, source, notes
     ) VALUES (
       @invoiceNo, @invoiceDate, @customerId, @customerName, @customerAddress, @customerGstin,
       @customerState, @customerStateCode, @poNumber, @dcNumber,
       @subtotal, @discountAmount, @taxableValue, @cgstRate, @cgstAmount, @sgstRate, @sgstAmount,
       @igstRate, @igstAmount, @freightCharges, @roundOff, @netTotal, @amountInWords,
       'paid', 'excel_import', @notes
     )`
  )
  const insertItem = db.prepare(
    `INSERT INTO invoice_items (invoice_id, si_no, description, hsn_code, qty, unit, rate, amount)
     VALUES (@invoiceId, @siNo, @description, @hsnCode, @qty, 'Nos', @rate, @amount)`
  )

  const files = listExcelFiles(folder)

  for (const file of files) {
    let sheets
    try {
      sheets = await readWorkbook(file)
    } catch {
      // A workbook open elsewhere, or not really a workbook at all.
      continue
    }

    const relFile = path.relative(folder, file)

    for (const sheet of sheets) {
      let parsed
      try {
        parsed = parseInvoiceSheet(sheet.grid)
      } catch {
        continue
      }
      if (!parsed) continue
      if (existing.has(parsed.invoiceNo) || seen.has(parsed.invoiceNo)) continue

      if (!parsed.invoiceDate) {
        skipped.push({
          invoiceNo: parsed.invoiceNo,
          reason: 'no date on the sheet',
          file: relFile,
          sheet: sheet.name
        })
        continue
      }
      if (highestKnown > 0 && parsed.invoiceNo > highestKnown + MAX_PLAUSIBLE_JUMP) {
        skipped.push({
          invoiceNo: parsed.invoiceNo,
          reason: `number is ${parsed.invoiceNo - highestKnown} above the latest invoice — looks like a typo`,
          file: relFile,
          sheet: sheet.name
        })
        continue
      }

      seen.add(parsed.invoiceNo)

      const items = parsed.items.map((item) => ({
        siNo: item.siNo,
        description: item.description,
        hsnCode: item.hsnCode,
        qty: item.qty,
        unit: 'Nos',
        rate: item.rate,
        amount: item.amount
      }))
      const customerStateCode = stateCodeFromGstin(parsed.customerGstin)
      const computed = calculateTax({
        items,
        freightCharges: parsed.freightCharges,
        discountAmount: parsed.discountAmount,
        gstRate: GST_RATE,
        companyStateCode: COMPANY_STATE_CODE,
        customerStateCode
      })

      // The sheet's own totals win when they are internally consistent: that is
      // what the customer was given and what was filed. The tax engine only
      // fills in for a sheet whose arithmetic does not add up.
      const taxable = parsed.subtotalCell ?? computed.taxableValue
      const cgst = parsed.cgstAmount || 0
      const sgst = parsed.sgstAmount || 0
      const igst = parsed.igstAmount || 0
      const net = parsed.netTotal ?? computed.netTotal
      const consistent =
        (cgst > 0 || sgst > 0 || igst > 0) &&
        taxable > 0 &&
        Math.abs(net - (taxable + cgst + sgst + igst)) <= 2

      const totals = consistent
        ? {
            subtotal: computed.subtotal,
            discountAmount: parsed.discountAmount,
            taxableValue: taxable,
            cgstRate: taxable > 0 ? round2((cgst / taxable) * 100) : 0,
            cgstAmount: cgst,
            sgstRate: taxable > 0 ? round2((sgst / taxable) * 100) : 0,
            sgstAmount: sgst,
            igstRate: taxable > 0 ? round2((igst / taxable) * 100) : 0,
            igstAmount: igst,
            freightCharges: parsed.freightCharges,
            roundOff: round2(net - (taxable + cgst + sgst + igst)),
            netTotal: net
          }
        : computed

      imported.push({
        invoiceNo: parsed.invoiceNo,
        date: parsed.invoiceDate,
        customerName: parsed.customerName,
        netTotal: totals.netTotal,
        file: relFile,
        sheet: sheet.name
      })

      const captured = parsed
      inserts.push(() => {
        const result = insertInvoice.run({
          invoiceNo: captured.invoiceNo,
          invoiceDate: captured.invoiceDate,
          customerId: customerIdByKey.get(customerKey(captured.customerName)) ?? null,
          customerName: captured.customerName,
          customerAddress: captured.customerAddress,
          customerGstin: captured.customerGstin,
          customerState: customerStateCode === COMPANY_STATE_CODE ? 'Tamil Nadu' : null,
          customerStateCode,
          poNumber: captured.poNumber,
          dcNumber: captured.dcNumber,
          ...totals,
          amountInWords: amountToWords(totals.netTotal),
          notes: `Imported from Excel: ${relFile} :: ${sheet.name}`
        })
        const invoiceId = Number(result.lastInsertRowid)
        for (const item of items) insertItem.run({ invoiceId, ...item })
      })
    }
  }

  imported.sort((a, b) => a.invoiceNo - b.invoiceNo)
  skipped.sort((a, b) => a.invoiceNo - b.invoiceNo)

  let counterMovedTo: number | null = null

  if (!dryRun && inserts.length > 0) {
    db.transaction(() => {
      for (const insert of inserts) insert()
    })()

    const maxRow = db.prepare('SELECT MAX(invoice_no) m FROM invoices').get() as { m: number }
    const settings = db
      .prepare('SELECT next_invoice_no n FROM company_settings WHERE id = 1')
      .get() as { n: number }
    // Only ever forward. Moving the counter back would hand out a number that
    // is already on a filed invoice.
    if (maxRow.m + 1 > settings.n) {
      db.prepare('UPDATE company_settings SET next_invoice_no = ? WHERE id = 1').run(maxRow.m + 1)
      counterMovedTo = maxRow.m + 1
    }
  }

  const message = imported.length
    ? `${imported.length} invoice${imported.length === 1 ? '' : 's'} added from Excel.`
    : 'Already up to date with the Excel folder.'

  return {
    folder,
    ok: true,
    message,
    filesScanned: files.length,
    imported,
    skipped,
    counterMovedTo
  }
}
