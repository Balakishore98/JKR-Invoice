/**
 * Repairs invoices whose stored number or date disagrees with JKR's own filed
 * sales register.
 *
 *   npm run repair:numbering            # report only
 *   npm run repair:numbering -- --apply
 *
 * Background. `MAR'2019.xlsx` contains sheets named "ACCU 4555" and
 * "ACCU 4556" whose printed invoice numbers are typos for 4355 and 4356 — a
 * 43→45 transposition. The register (SALES' 2019.xlsx, sheet MAR'19) lists
 * #4355 at 3,186 and #4356 at 2,708.10 on 12.03.2019, which are exactly the
 * amounts on those two sheets, and the March 2019 sequence has gaps at 4355
 * and 4356 and nowhere else.
 *
 * The damage: the "4556" sheet won the deduplication against the genuine
 * #4556 (NAGA PRECISION, 22.01.2020, 1,416), so that invoice never made it in;
 * the "4555" sheet lost to the genuine #4555 and was dropped entirely, taking
 * #4355 with it.
 *
 * Every repair states the amount the register says it should produce, and is
 * refused if the parsed sheet does not match it. The register is the filed
 * document, so it — not this script and not the sheet's own header — decides
 * what is correct.
 */
import fs from 'node:fs'
import path from 'node:path'
import { readWorkbook } from '../src/main/services/excel/readSheet'
import { parseInvoiceSheet } from '../src/main/services/excel/parseInvoiceSheet'
import { calculateTax, round2 } from '../src/shared/taxCalc'
import { amountToWords } from '../src/main/services/numberToWords'
import { quit } from './quit'

const apply = process.argv.includes('--apply')
const ARCHIVE = path.join(process.env.USERPROFILE ?? 'C:\\Users\\Balakishore', 'Dropbox', 'jkr')
const COMPANY_STATE_CODE = '33'
const GST_RATE = 18

/** A renumber of a row already in the database. */
interface Renumber {
  kind: 'renumber'
  from: number
  to: number
  expectNet: number
  why: string
}

/** An invoice to read out of a sheet whose printed number is wrong. */
interface Insert {
  kind: 'insert'
  invoiceNo: number
  file: string
  sheet: string
  expectNet: number
  expectDate: string
  why: string
}

const REPAIRS: (Renumber | Insert)[] = [
  {
    kind: 'renumber',
    from: 4556,
    to: 4356,
    expectNet: 2708.1,
    why: "register MAR'19 lists this ACCURATE invoice of 2,708.10 as #4356"
  },
  {
    kind: 'insert',
    invoiceNo: 4355,
    file: "JKR 2019 - 2020\\MAR'2019.xlsx",
    sheet: 'ACCU 4555',
    expectNet: 3186,
    expectDate: '2019-03-12',
    why: "sheet is numbered 4555 by mistake; register MAR'19 lists it as #4355"
  },
  {
    kind: 'insert',
    invoiceNo: 4556,
    file: "JAN'2020.xlsx",
    sheet: 'NAGA 4556',
    expectNet: 1416,
    expectDate: '2020-01-22',
    why: 'the genuine #4556, displaced by the mislabelled 2019 sheet'
  }
]

function stateCodeFromGstin(gstin: string | null): string | null {
  if (!gstin || gstin.length < 2) return null
  const prefix = gstin.slice(0, 2)
  return /^\d{2}$/.test(prefix) ? prefix : null
}

function customerKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/[.,'"()]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\b(PVT|PRIVATE)\b/g, 'PVT')
    .replace(/\b(LTD|LIMITED)\b/g, 'LTD')
    .trim()
}

let failures = 0
function refuse(message: string): void {
  console.log(`  REFUSED  ${message}`)
  failures++
}

async function main(): Promise<void> {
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

  const customerIdByKey = new Map<string, number>()
  for (const row of db.prepare('SELECT id, name FROM customers').all() as {
    id: number
    name: string
  }[]) {
    customerIdByKey.set(customerKey(row.name), row.id)
  }

  const actions: (() => void)[] = []

  // Repairs are order-dependent: #4556 cannot be re-inserted until the
  // renumber ahead of it releases that number. The checks run before anything
  // is written, so they need a view of which numbers WILL be occupied rather
  // than which are occupied right now.
  const occupied = new Set(
    (db.prepare('SELECT invoice_no n FROM invoices').all() as { n: number }[]).map((r) => r.n)
  )

  for (const repair of REPAIRS) {
    if (repair.kind === 'renumber') {
      const row = db
        .prepare('SELECT id, invoice_date, customer_name, net_total FROM invoices WHERE invoice_no = ?')
        .get(repair.from) as
        | { id: number; invoice_date: string; customer_name: string; net_total: number }
        | undefined

      console.log(`#${repair.from} -> #${repair.to}  (${repair.why})`)
      if (!row) {
        refuse(`#${repair.from} is not in the database`)
        continue
      }
      if (Math.abs(row.net_total - repair.expectNet) > 0.5) {
        refuse(`#${repair.from} is ${row.net_total}, register says ${repair.expectNet}`)
        continue
      }
      if (occupied.has(repair.to)) {
        refuse(`#${repair.to} already exists — will not overwrite`)
        continue
      }
      occupied.delete(repair.from)
      occupied.add(repair.to)
      console.log(`  ok  ${row.invoice_date}  ${row.customer_name}  ${row.net_total}`)
      actions.push(() => {
        db.prepare(
          `UPDATE invoices SET invoice_no = ?, notes = COALESCE(notes,'') || ' | renumbered from ' || ?
           WHERE id = ?`
        ).run(repair.to, repair.from, row.id)
      })
      continue
    }

    console.log(`#${repair.invoiceNo}  from ${repair.file} :: ${repair.sheet}  (${repair.why})`)
    if (occupied.has(repair.invoiceNo)) {
      refuse(`#${repair.invoiceNo} already exists — will not overwrite`)
      continue
    }

    const full = path.join(ARCHIVE, repair.file)
    if (!fs.existsSync(full)) {
      refuse(`missing file ${full}`)
      continue
    }

    const sheets = await readWorkbook(full)
    const match = sheets.find((s) => s.name === repair.sheet)
    if (!match) {
      refuse(`sheet "${repair.sheet}" not found in ${repair.file}`)
      continue
    }

    const parsed = parseInvoiceSheet(match.grid)
    if (!parsed) {
      refuse('sheet did not parse as an invoice')
      continue
    }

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

    // The register decides. If the sheet does not reproduce the filed figure,
    // the assumption behind this repair is wrong and nothing should be written.
    if (Math.abs(totals.netTotal - repair.expectNet) > 0.5) {
      refuse(`sheet totals ${totals.netTotal}, register says ${repair.expectNet}`)
      continue
    }
    if (parsed.invoiceDate !== repair.expectDate) {
      refuse(`sheet dated ${parsed.invoiceDate}, register says ${repair.expectDate}`)
      continue
    }

    console.log(
      `  ok  ${parsed.invoiceDate}  ${parsed.customerName}  ${totals.netTotal}  ` +
        `(sheet printed #${parsed.invoiceNo})`
    )
    occupied.add(repair.invoiceNo)

    actions.push(() => {
      const result = db
        .prepare(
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
        .run({
          invoiceNo: repair.invoiceNo,
          invoiceDate: parsed.invoiceDate,
          customerId: customerIdByKey.get(customerKey(parsed.customerName)) ?? null,
          customerName: parsed.customerName,
          customerAddress: parsed.customerAddress,
          customerGstin: parsed.customerGstin,
          customerState: customerStateCode === COMPANY_STATE_CODE ? 'Tamil Nadu' : null,
          customerStateCode,
          poNumber: parsed.poNumber,
          dcNumber: parsed.dcNumber,
          ...totals,
          amountInWords: amountToWords(totals.netTotal),
          notes:
            `Imported from ${repair.file} :: ${repair.sheet} | ` +
            `sheet printed #${parsed.invoiceNo}, filed as #${repair.invoiceNo} per register`
        })
      const invoiceId = Number(result.lastInsertRowid)
      const insertItem = db.prepare(
        `INSERT INTO invoice_items (invoice_id, si_no, description, hsn_code, qty, unit, rate, amount)
         VALUES (@invoiceId, @siNo, @description, @hsnCode, @qty, 'Nos', @rate, @amount)`
      )
      for (const item of items) insertItem.run({ invoiceId, ...item })
    })
  }

  console.log('')
  if (failures) {
    console.log(`${failures} repair(s) refused. Nothing written.`)
    throw new Error('repair refused')
  }

  if (!apply) {
    console.log(`${actions.length} repair(s) ready. Re-run with --apply to write them.`)
    return
  }

  db.transaction(() => {
    for (const action of actions) action()
  })()
  console.log(`${actions.length} repair(s) applied.`)
  console.log(
    `Database now holds ${(db.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c} invoices.`
  )
}

main()
  .then(() => quit(0))
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    quit(1)
  })
