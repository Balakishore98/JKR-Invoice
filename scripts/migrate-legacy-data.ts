/**
 * Imports JKR's ~8 years of Excel history into the local SQLite database.
 *
 *   npx tsx scripts/migrate-legacy-data.ts [--source "<jkr folder>"] [--dry-run]
 *
 * Strategy:
 *   1. Walk every workbook that could hold per-invoice sheets and parse each
 *      sheet with the label-driven invoice parser.
 *   2. Build the customer master from the invoices themselves (the addresses
 *      actually used when billing), then enrich with the address-book sheets.
 *   3. Seed the product/HSN catalog from both the embedded HSN table and the
 *      distinct line-item descriptions that appear in the history.
 *   4. Reconcile imported monthly totals against the yearly SALES registers
 *      and write a JSON + console report.
 */
import fs from 'node:fs'
import path from 'node:path'
import { getDb, resolveDbPath } from '../src/main/db/client'
import { calculateTax, round2 } from '../src/shared/taxCalc'
import { amountToWords } from '../src/main/services/numberToWords'
import { readWorkbook, type Grid, asDate, cell, num, text } from '../src/main/services/excel/readSheet'
import { parseInvoiceSheet, type ParsedInvoice } from '../src/main/services/excel/parseInvoiceSheet'
import { parseAddressBook, parseHsnTable, type ParsedContact } from './legacy/parseAddressBook'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const sourceIndex = args.indexOf('--source')
// The Dropbox folder, not a local copy of it: the staff save from whichever
// PC they are at, so only the synced folder is ever current.
const SOURCE_DIR =
  sourceIndex >= 0 && args[sourceIndex + 1]
    ? args[sourceIndex + 1]!
    : path.join(process.env.USERPROFILE ?? 'C:\\Users\\Balakishore', 'Dropbox', 'jkr')

const COMPANY_STATE_CODE = '33'
const GST_RATE = 18

interface Report {
  startedAt: string
  finishedAt: string
  filesScanned: number
  sheetsScanned: number
  invoicesImported: number
  invoicesHeaderOnly: number
  invoicesDuplicate: number
  sheetsNotInvoices: number
  customersImported: number
  productsImported: number
  errors: { file: string; sheet?: string; message: string }[]
  totalsMismatches: {
    invoiceNo: number
    file: string
    excelNet: number | null
    recomputedNet: number
  }[]
  reconciliation: {
    month: string
    registerNet: number
    importedNet: number
    difference: number
  }[]
  invoicesMatchingRegister: number
  sourceConflicts: {
    invoiceNo: number
    date: string
    customerName: string
    registerNet: number
    importedNet: number | null
    note: string
  }[]
  invoiceNoRange: { min: number; max: number } | null
}

const report: Report = {
  startedAt: new Date().toISOString(),
  finishedAt: '',
  filesScanned: 0,
  sheetsScanned: 0,
  invoicesImported: 0,
  invoicesHeaderOnly: 0,
  invoicesDuplicate: 0,
  sheetsNotInvoices: 0,
  customersImported: 0,
  productsImported: 0,
  errors: [],
  totalsMismatches: [],
  reconciliation: [],
  invoicesMatchingRegister: 0,
  sourceConflicts: [],
  invoiceNoRange: null
}

function listExcelFiles(dir: string): string[] {
  const found: string[] = []
  const walk = (current: string): void => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (
        entry.isFile() &&
        entry.name.toLowerCase().endsWith('.xlsx') &&
        !entry.name.startsWith('~$')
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

// ---------------------------------------------------------------------------

interface CollectedInvoice extends ParsedInvoice {
  sourceFile: string
  sourceSheet: string
}

/**
 * Several sheets can claim the same invoice number: loose copies in the jkr/
 * root duplicate the monthly folders, and cloud-sync "conflicted copy" files
 * hold stale versions. Higher score wins.
 */
function scoreCandidate(candidate: CollectedInvoice): number {
  let score = 0

  // JKR names each sheet after the bill it holds ("SRS 5898"), so a sheet name
  // containing the number is strong evidence it is the real one - this is what
  // separates a genuine sheet from a neighbour whose number cell was mistyped.
  if (new RegExp(`\\b${candidate.invoiceNo}\\b`).test(candidate.sourceSheet)) score += 100

  // Stale cloud-sync artefacts must never beat the live file.
  if (/conflicted copy/i.test(candidate.sourceFile)) score -= 50
  if (/autosaved|copy|temp|^XX|WANTED/i.test(path.basename(candidate.sourceFile))) score -= 10

  // Internally consistent money is worth more than a sheet mid-edit.
  const taxTotal = candidate.cgstAmount + candidate.sgstAmount + candidate.igstAmount
  if (
    candidate.netTotal !== null &&
    candidate.subtotalCell !== null &&
    Math.abs(candidate.netTotal - (candidate.subtotalCell + taxTotal)) <= 2
  ) {
    score += 25
  }

  if (candidate.invoiceDate) score += 10
  score += candidate.items.length
  return score
}

async function collectInvoices(files: string[]): Promise<Map<number, CollectedInvoice>> {
  const byInvoiceNo = new Map<number, CollectedInvoice>()

  for (const file of files) {
    report.filesScanned++
    let sheets: { name: string; grid: Grid }[]
    try {
      sheets = await readWorkbook(file)
    } catch (error) {
      report.errors.push({
        file,
        message: error instanceof Error ? error.message : String(error)
      })
      continue
    }

    for (const sheet of sheets) {
      report.sheetsScanned++
      let parsed: ParsedInvoice | null = null
      try {
        parsed = parseInvoiceSheet(sheet.grid)
      } catch (error) {
        report.errors.push({
          file,
          sheet: sheet.name,
          message: error instanceof Error ? error.message : String(error)
        })
        continue
      }

      if (!parsed) {
        report.sheetsNotInvoices++
        continue
      }

      const candidate: CollectedInvoice = {
        ...parsed,
        sourceFile: path.relative(SOURCE_DIR, file),
        sourceSheet: sheet.name
      }

      const existing = byInvoiceNo.get(parsed.invoiceNo)
      if (existing) {
        report.invoicesDuplicate++
        if (scoreCandidate(candidate) <= scoreCandidate(existing)) continue
      }

      byInvoiceNo.set(parsed.invoiceNo, candidate)
    }
  }

  return byInvoiceNo
}

// ---------------------------------------------------------------------------

async function collectAddressBook(): Promise<Map<string, ParsedContact>> {
  const contacts = new Map<string, ParsedContact>()
  const masterPath = path.join(SOURCE_DIR, 'JKR INVOICE.xlsx')
  if (!fs.existsSync(masterPath)) return contacts

  const sheets = await readWorkbook(masterPath)
  const addressSheets = sheets.filter((sheet) =>
    /ADR|ADDR|POSTAL|NAME LST|LEADSPOOL/i.test(sheet.name)
  )

  for (const sheet of addressSheets) {
    for (const contact of parseAddressBook(sheet.grid)) {
      const key = customerKey(contact.name)
      const existing = contacts.get(key)
      if (!existing) {
        contacts.set(key, contact)
        continue
      }
      // Merge: keep the richest record across sheets.
      contacts.set(key, {
        name: existing.name,
        addressLines:
          existing.addressLines.length >= contact.addressLines.length
            ? existing.addressLines
            : contact.addressLines,
        gstin: existing.gstin ?? contact.gstin,
        email: existing.email ?? contact.email,
        phone: existing.phone ?? contact.phone
      })
    }
  }

  return contacts
}

async function collectHsnTable(): Promise<Map<string, string>> {
  const table = new Map<string, string>()
  const masterPath = path.join(SOURCE_DIR, 'JKR INVOICE.xlsx')
  if (!fs.existsSync(masterPath)) return table

  const sheets = await readWorkbook(masterPath)
  const invoiceSheet = sheets.find((sheet) => /^INVOICE$/i.test(sheet.name))
  if (!invoiceSheet) return table

  for (const entry of parseHsnTable(invoiceSheet.grid)) {
    table.set(entry.category, entry.hsnCode)
  }
  return table
}

// ---------------------------------------------------------------------------

/**
 * Reads the yearly SALES registers so imported totals can be reconciled.
 *
 * Rows are keyed by bill number, not summed blindly: several register files
 * overlap (e.g. "SALES' 2022.xlsx" and "SALES' 2022 (Autosaved).xlsx", and
 * each year's file repeats the prior year's months), so a naive sum would
 * double-count and make every month look like a 50% shortfall.
 */
export interface RegisterEntry {
  billNo: number
  date: string
  customerName: string
  freight: number
  salesValue: number
  cgst: number
  sgst: number
  netTotal: number
}

async function collectRegisterTotals(
  files: string[]
): Promise<{ totals: Map<string, number>; entries: Map<number, RegisterEntry> }> {
  const byBillNo = new Map<number, RegisterEntry>()
  const registerFiles = files.filter((file) => /SALES/i.test(path.basename(file)))

  for (const file of registerFiles) {
    let sheets: { name: string; grid: Grid }[]
    try {
      sheets = await readWorkbook(file)
    } catch {
      continue
    }

    for (const sheet of sheets) {
      for (let row = 1; row <= sheet.grid.length; row++) {
        const dateValue = asDate(cell(sheet.grid, row, 3))
        const netValue = num(cell(sheet.grid, row, 9))
        const billNo = num(cell(sheet.grid, row, 2))
        if (!dateValue || netValue === null || billNo === null) continue
        if (!Number.isInteger(billNo) || billNo < 1000 || billNo > 99999) continue

        byBillNo.set(billNo, {
          billNo,
          date: dateValue,
          customerName: text(cell(sheet.grid, row, 4)),
          freight: num(cell(sheet.grid, row, 5)) ?? 0,
          salesValue: num(cell(sheet.grid, row, 6)) ?? 0,
          cgst: num(cell(sheet.grid, row, 7)) ?? 0,
          sgst: num(cell(sheet.grid, row, 8)) ?? 0,
          netTotal: netValue
        })
      }
    }
  }

  const totals = new Map<string, number>()
  for (const entry of byBillNo.values()) {
    const month = entry.date.slice(0, 7)
    totals.set(month, (totals.get(month) ?? 0) + entry.netTotal)
  }
  return { totals, entries: byBillNo }
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  console.log(`Source folder : ${SOURCE_DIR}`)
  console.log(`Database      : ${resolveDbPath()}`)
  console.log(dryRun ? 'Mode          : DRY RUN (nothing will be written)\n' : '')

  if (!fs.existsSync(SOURCE_DIR)) {
    console.error(`Source folder not found: ${SOURCE_DIR}`)
    process.exit(1)
  }

  const files = listExcelFiles(SOURCE_DIR)
  console.log(`Scanning ${files.length} Excel files...\n`)

  const invoices = await collectInvoices(files)
  console.log(`Parsed ${invoices.size} unique invoices from ${report.sheetsScanned} sheets.`)

  const addressBook = await collectAddressBook()
  console.log(`Parsed ${addressBook.size} contacts from the address sheets.`)

  const hsnTable = await collectHsnTable()
  console.log(`Parsed ${hsnTable.size} category/HSN pairs.`)

  const { totals: registerTotals, entries: registerEntries } = await collectRegisterTotals(files)
  console.log(
    `Read ${registerEntries.size} unique register rows covering ${registerTotals.size} months.\n`
  )

  // --- Build the customer master -------------------------------------------
  interface CustomerDraft {
    name: string
    gstin: string | null
    addressLines: string[]
    email: string | null
    phone: string | null
    latestInvoiceDate: string
  }
  const customerDrafts = new Map<string, CustomerDraft>()

  for (const invoice of invoices.values()) {
    const key = customerKey(invoice.customerName)
    const invoiceDate = invoice.invoiceDate ?? '0000-00-00'
    const existing = customerDrafts.get(key)
    const addressLines = invoice.customerAddress ? invoice.customerAddress.split('\n') : []

    if (!existing) {
      customerDrafts.set(key, {
        name: invoice.customerName,
        gstin: invoice.customerGstin,
        addressLines,
        email: null,
        phone: null,
        latestInvoiceDate: invoiceDate
      })
    } else if (invoiceDate > existing.latestInvoiceDate) {
      // Newer invoice wins for the address/GSTIN snapshot.
      existing.name = invoice.customerName
      existing.gstin = invoice.customerGstin ?? existing.gstin
      if (addressLines.length > 0) existing.addressLines = addressLines
      existing.latestInvoiceDate = invoiceDate
    } else if (!existing.gstin && invoice.customerGstin) {
      existing.gstin = invoice.customerGstin
    }
  }

  // Enrich from (and add contacts only present in) the address book.
  for (const [key, contact] of addressBook) {
    const existing = customerDrafts.get(key)
    if (existing) {
      existing.gstin = existing.gstin ?? contact.gstin
      existing.email = existing.email ?? contact.email
      existing.phone = existing.phone ?? contact.phone
      if (existing.addressLines.length === 0) existing.addressLines = contact.addressLines
    } else {
      customerDrafts.set(key, {
        name: contact.name,
        gstin: contact.gstin,
        addressLines: contact.addressLines,
        email: contact.email,
        phone: contact.phone,
        latestInvoiceDate: '0000-00-00'
      })
    }
  }

  // --- Build the product/HSN catalog ---------------------------------------
  const productDrafts = new Map<string, { description: string; hsnCode: string | null; rate: number | null }>()
  for (const invoice of invoices.values()) {
    for (const item of invoice.items) {
      const key = item.description.toUpperCase().trim()
      if (!key) continue
      if (!productDrafts.has(key)) {
        productDrafts.set(key, {
          description: item.description,
          hsnCode: item.hsnCode,
          rate: item.rate || null
        })
      }
    }
  }

  console.log(`Customers to import : ${customerDrafts.size}`)
  console.log(`Products to import  : ${productDrafts.size}`)

  // Invoice numbers present in the registers but with no detail sheet anywhere
  // are still real sales, so they are imported as header-only records.
  //
  // Guard against data-entry damage in the registers: JUNE'26 contains an
  // Excel fill-series accident where consecutive bills read 6168, 6469, 6770,
  // 7071 ... (stepping by 301). Accepting those would both invent invoices and
  // push the live invoice counter thousands of numbers into the future.
  const maxParsedNo = Math.max(...invoices.keys())
  const plausibleCeiling = maxParsedNo + 30

  const allHeaderOnly = [...registerEntries.values()]
    .filter((entry) => !invoices.has(entry.billNo))
    .sort((a, b) => a.billNo - b.billNo)

  const headerOnly = allHeaderOnly.filter((entry) => entry.billNo <= plausibleCeiling)
  const implausible = allHeaderOnly.filter((entry) => entry.billNo > plausibleCeiling)

  console.log(`Header-only invoices (register rows with no detail sheet): ${headerOnly.length}`)
  if (implausible.length > 0) {
    console.log(
      `Skipped ${implausible.length} register row(s) with an implausible bill number ` +
        `(> ${plausibleCeiling}) - likely a fill-series typo:`
    )
    for (const entry of implausible) {
      console.log(`   #${entry.billNo} ${entry.date} ${entry.customerName} net=${entry.netTotal}`)
      report.errors.push({
        file: "SALES register",
        message: `Bill #${entry.billNo} (${entry.date}, ${entry.customerName}) skipped - number looks like a data-entry error`
      })
    }
  }

  const invoiceNos = [...invoices.keys()].sort((a, b) => a - b)
  if (invoiceNos.length > 0) {
    report.invoiceNoRange = { min: invoiceNos[0]!, max: invoiceNos[invoiceNos.length - 1]! }
    console.log(`Invoice no. range   : ${report.invoiceNoRange.min} - ${report.invoiceNoRange.max}\n`)
  }

  if (dryRun) {
    finish()
    return
  }

  // --- Write to SQLite ------------------------------------------------------
  const db = getDb()

  const existingInvoiceNos = new Set(
    (db.prepare('SELECT invoice_no as n FROM invoices').all() as { n: number }[]).map((r) => r.n)
  )

  const insertCustomer = db.prepare(
    `INSERT INTO customers (name, gstin, address_line1, address_line2, city, state, state_code,
       phone, email, notes, is_active)
     VALUES (@name, @gstin, @addressLine1, @addressLine2, @city, @state, @stateCode,
       @phone, @email, @notes, 1)`
  )
  const insertProduct = db.prepare(
    `INSERT INTO products (category, description, hsn_code, default_rate, unit)
     VALUES (NULL, @description, @hsnCode, @defaultRate, 'Nos')`
  )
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
       'paid', 'legacy_import', @notes
     )`
  )
  const insertItem = db.prepare(
    `INSERT INTO invoice_items (invoice_id, si_no, description, hsn_code, qty, unit, rate, amount)
     VALUES (@invoiceId, @siNo, @description, @hsnCode, @qty, 'Nos', @rate, @amount)`
  )

  const customerIdByKey = new Map<string, number>()

  // Existing rows (from a previous run or manual entry) are reused, not duplicated.
  for (const row of db
    .prepare('SELECT id, name FROM customers')
    .all() as { id: number; name: string }[]) {
    customerIdByKey.set(customerKey(row.name), row.id)
  }
  const existingProducts = new Set(
    (db.prepare('SELECT description FROM products').all() as { description: string }[]).map((r) =>
      r.description.toUpperCase().trim()
    )
  )

  const runImport = db.transaction(() => {
    for (const [key, draft] of customerDrafts) {
      if (customerIdByKey.has(key)) continue
      const stateCode = stateCodeFromGstin(draft.gstin)
      const result = insertCustomer.run({
        name: draft.name,
        gstin: draft.gstin,
        addressLine1: draft.addressLines[0] ?? null,
        addressLine2: draft.addressLines.slice(1).join(', ') || null,
        city: null,
        state: stateCode === COMPANY_STATE_CODE ? 'Tamil Nadu' : null,
        stateCode,
        phone: draft.phone,
        email: draft.email,
        notes: 'Imported from Excel records'
      })
      customerIdByKey.set(key, Number(result.lastInsertRowid))
      report.customersImported++
    }

    for (const [key, draft] of productDrafts) {
      if (existingProducts.has(key)) continue
      insertProduct.run({
        description: draft.description,
        hsnCode: draft.hsnCode,
        defaultRate: draft.rate
      })
      existingProducts.add(key)
      report.productsImported++
    }

    for (const invoiceNo of invoiceNos) {
      const invoice = invoices.get(invoiceNo)!
      if (existingInvoiceNos.has(invoiceNo)) {
        report.invoicesDuplicate++
        continue
      }
      // A handful of sheets have a date cell that cannot be parsed. The SALES
      // register records the same bill's date, so fall back to it rather than
      // dropping a real invoice.
      const invoiceDate = invoice.invoiceDate ?? registerEntries.get(invoiceNo)?.date ?? null
      if (!invoiceDate) {
        report.errors.push({
          file: invoice.sourceFile,
          sheet: invoice.sourceSheet,
          message: `Invoice #${invoiceNo} has no readable date in the sheet or the register - skipped`
        })
        continue
      }

      const key = customerKey(invoice.customerName)
      const customerId = customerIdByKey.get(key) ?? null
      const customerStateCode = stateCodeFromGstin(invoice.customerGstin)

      const items = invoice.items.map((item) => ({
        siNo: item.siNo,
        description: item.description,
        hsnCode: item.hsnCode,
        qty: item.qty,
        unit: 'Nos',
        rate: item.rate,
        amount: item.amount
      }))

      // Historical invoices are immutable records that were already filed with
      // GST, so the figures printed on them are preserved verbatim. The tax
      // engine is only used to fill gaps where a cell could not be read, and
      // any disagreement is reported for review rather than silently "fixed".
      const computed = calculateTax({
        items,
        freightCharges: invoice.freightCharges,
        discountAmount: invoice.discountAmount,
        gstRate: GST_RATE,
        companyStateCode: COMPANY_STATE_CODE,
        customerStateCode
      })

      const goodsValue = computed.subtotal
      const taxableValue = invoice.subtotalCell ?? computed.taxableValue
      const cgstAmount = invoice.cgstAmount || 0
      const sgstAmount = invoice.sgstAmount || 0
      const igstAmount = invoice.igstAmount || 0
      const netTotal = invoice.netTotal ?? computed.netTotal

      // Only trust the Excel figures when they are internally consistent
      // (taxable + taxes == net). Some old sheets place a stray piece count
      // where the money should be; those fall back to the computed totals.
      const excelIsConsistent =
        (cgstAmount > 0 || sgstAmount > 0 || igstAmount > 0) &&
        taxableValue > 0 &&
        Math.abs(netTotal - (taxableValue + cgstAmount + sgstAmount + igstAmount)) <= 2

      // When the sheet's own figures disagree with each other, its "Sub. Total"
      // cell is still the number that flowed into the register and the GST
      // filing, so prefer rebuilding from that over re-summing the line items.
      const fallback =
        !excelIsConsistent && invoice.subtotalCell !== null && invoice.subtotalCell > 0
          ? calculateTax({
              items: [
                {
                  siNo: 1,
                  description: 'Sub total',
                  hsnCode: null,
                  qty: 1,
                  unit: 'Nos',
                  rate: invoice.subtotalCell,
                  amount: invoice.subtotalCell
                }
              ],
              freightCharges: 0,
              gstRate: GST_RATE,
              companyStateCode: COMPANY_STATE_CODE,
              customerStateCode
            })
          : computed

      const totals = excelIsConsistent
        ? {
            subtotal: goodsValue,
            discountAmount: invoice.discountAmount,
            taxableValue,
            // Derive the rates actually charged so GST reports stay accurate
            // even for years where the rate differed.
            cgstRate: taxableValue > 0 ? round2((cgstAmount / taxableValue) * 100) : 0,
            cgstAmount,
            sgstRate: taxableValue > 0 ? round2((sgstAmount / taxableValue) * 100) : 0,
            sgstAmount,
            igstRate: taxableValue > 0 ? round2((igstAmount / taxableValue) * 100) : 0,
            igstAmount,
            freightCharges: invoice.freightCharges,
            roundOff: round2(netTotal - (taxableValue + cgstAmount + sgstAmount + igstAmount)),
            netTotal
          }
        : fallback

      if (!excelIsConsistent && invoice.netTotal !== null) {
        report.totalsMismatches.push({
          invoiceNo,
          file: `${invoice.sourceFile} :: ${invoice.sourceSheet}`,
          excelNet: invoice.netTotal,
          recomputedNet: totals.netTotal
        })
      }

      const result = insertInvoice.run({
        invoiceNo,
        invoiceDate,
        customerId,
        customerName: invoice.customerName,
        customerAddress: invoice.customerAddress,
        customerGstin: invoice.customerGstin,
        customerState: customerStateCode === COMPANY_STATE_CODE ? 'Tamil Nadu' : null,
        customerStateCode,
        poNumber: invoice.poNumber,
        dcNumber: invoice.dcNumber,
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        taxableValue: totals.taxableValue,
        cgstRate: totals.cgstRate,
        cgstAmount: totals.cgstAmount,
        sgstRate: totals.sgstRate,
        sgstAmount: totals.sgstAmount,
        igstRate: totals.igstRate,
        igstAmount: totals.igstAmount,
        freightCharges: totals.freightCharges,
        roundOff: totals.roundOff,
        netTotal: totals.netTotal,
        amountInWords: amountToWords(totals.netTotal),
        notes: `Imported from ${invoice.sourceFile} :: ${invoice.sourceSheet}`
      })

      const invoiceId = Number(result.lastInsertRowid)
      for (const item of items) {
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
      report.invoicesImported++
    }

    // Register rows whose detail sheet is missing are still real sales, so
    // they are recorded as header-only invoices (no line items) rather than
    // being lost. This keeps the yearly totals and GST reports complete.
    for (const entry of headerOnly) {
      if (existingInvoiceNos.has(entry.billNo)) continue
      if (!entry.customerName) continue

      const key = customerKey(entry.customerName)
      const customerId = customerIdByKey.get(key) ?? null
      const taxableValue = round2(entry.salesValue + entry.freight)

      insertInvoice.run({
        invoiceNo: entry.billNo,
        invoiceDate: entry.date,
        customerId,
        customerName: entry.customerName,
        customerAddress: null,
        customerGstin: null,
        customerState: null,
        customerStateCode: null,
        poNumber: null,
        dcNumber: null,
        subtotal: entry.salesValue,
        discountAmount: 0,
        taxableValue,
        cgstRate: taxableValue > 0 ? round2((entry.cgst / taxableValue) * 100) : 0,
        cgstAmount: entry.cgst,
        sgstRate: taxableValue > 0 ? round2((entry.sgst / taxableValue) * 100) : 0,
        sgstAmount: entry.sgst,
        igstRate: 0,
        igstAmount: 0,
        freightCharges: entry.freight,
        roundOff: round2(entry.netTotal - (taxableValue + entry.cgst + entry.sgst)),
        netTotal: entry.netTotal,
        amountInWords: amountToWords(entry.netTotal),
        notes: 'Imported from SALES register (summary only - no detail sheet found)'
      })
      existingInvoiceNos.add(entry.billNo)
      report.invoicesHeaderOnly++
      report.invoicesImported++
    }

    // Continue the running invoice sequence from the highest imported number.
    const maxRow = db.prepare('SELECT MAX(invoice_no) as m FROM invoices').get() as {
      m: number | null
    }
    if (maxRow.m) {
      db.prepare('UPDATE company_settings SET next_invoice_no = ? WHERE id = 1').run(maxRow.m + 1)
    }
  })

  runImport()

  // --- Reconcile against the registers --------------------------------------
  const importedByMonth = db
    .prepare(
      `SELECT strftime('%Y-%m', invoice_date) as month, SUM(net_total) as total
       FROM invoices WHERE source = 'legacy_import' GROUP BY month ORDER BY month`
    )
    .all() as { month: string; total: number }[]

  for (const row of importedByMonth) {
    const registerNet = registerTotals.get(row.month)
    if (registerNet === undefined) continue
    report.reconciliation.push({
      month: row.month,
      registerNet: Math.round(registerNet),
      importedNet: Math.round(row.total),
      difference: Math.round(row.total - registerNet)
    })
  }

  // Invoice-by-invoice check against the register. This is the meaningful
  // accuracy measure: monthly totals can differ merely because a bill's date
  // differs between the register and its detail sheet.
  const importedByNo = new Map(
    (
      db.prepare('SELECT invoice_no as no, net_total as net FROM invoices').all() as {
        no: number
        net: number
      }[]
    ).map((row) => [row.no, row.net])
  )
  for (const entry of registerEntries.values()) {
    const importedNet = importedByNo.get(entry.billNo)
    if (importedNet === undefined) {
      report.sourceConflicts.push({
        invoiceNo: entry.billNo,
        date: entry.date,
        customerName: entry.customerName,
        registerNet: entry.netTotal,
        importedNet: null,
        note: 'In the SALES register but not imported'
      })
    } else if (Math.abs(importedNet - entry.netTotal) > 2) {
      report.sourceConflicts.push({
        invoiceNo: entry.billNo,
        date: entry.date,
        customerName: entry.customerName,
        registerNet: entry.netTotal,
        importedNet,
        note: 'Register and invoice sheet disagree - invoice sheet kept'
      })
    } else {
      report.invoicesMatchingRegister++
    }
  }

  const nextNo = db.prepare('SELECT next_invoice_no as n FROM company_settings WHERE id = 1').get() as {
    n: number
  }
  console.log(`\nNext invoice number set to: ${nextNo.n}`)

  finish()
}

function finish(): void {
  report.finishedAt = new Date().toISOString()

  const reportPath = path.join(process.cwd(), 'data', 'migration-report.json')
  fs.mkdirSync(path.dirname(reportPath), { recursive: true })
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf-8')

  console.log('\n================ MIGRATION SUMMARY ================')
  console.log(`Files scanned        : ${report.filesScanned}`)
  console.log(`Sheets scanned       : ${report.sheetsScanned}`)
  console.log(`Invoices imported    : ${report.invoicesImported}`)
  console.log(`  of which header-only: ${report.invoicesHeaderOnly}`)
  console.log(`Duplicate sheets     : ${report.invoicesDuplicate}`)
  console.log(`Non-invoice sheets   : ${report.sheetsNotInvoices}`)
  console.log(`Customers imported   : ${report.customersImported}`)
  console.log(`Products imported    : ${report.productsImported}`)
  console.log(`Totals mismatches    : ${report.totalsMismatches.length}`)
  console.log(`Read errors          : ${report.errors.length}`)

  // Invoice-by-invoice is the meaningful accuracy measure. Monthly totals can
  // differ simply because a bill's date differs between the register and its
  // detail sheet, which is a bookkeeping quirk rather than a lost invoice.
  const checked = report.invoicesMatchingRegister + report.sourceConflicts.length
  if (checked > 0) {
    const pct = ((report.invoicesMatchingRegister / checked) * 100).toFixed(1)
    console.log(
      `\nChecked against the SALES registers invoice by invoice: ` +
        `${report.invoicesMatchingRegister}/${checked} match exactly (${pct}%).`
    )
  }

  if (report.sourceConflicts.length > 0) {
    console.log("\nNEEDS REVIEW - JKR's own register and invoice sheet disagree:")
    for (const row of report.sourceConflicts) {
      console.log(
        `   #${row.invoiceNo} ${row.date} ${row.customerName}: ` +
          `register ${row.registerNet}, imported ${row.importedNet ?? 'not imported'}`
      )
    }
    console.log('   (The invoice sheet was kept, since that is what the customer received.)')
  }

  if (report.totalsMismatches.length > 0) {
    console.log(
      `\n${report.totalsMismatches.length} sheet(s) did not add up internally and were rebuilt ` +
        `from their "Sub. Total" cell - listed in the JSON report.`
    )
  }

  console.log(`\nFull report written to: ${path.join(process.cwd(), 'data', 'migration-report.json')}`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
