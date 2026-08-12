import type { Grid } from './readSheet'
import { asDate, cell, num, text } from './readSheet'

export interface ParsedLineItem {
  siNo: number
  description: string
  hsnCode: string | null
  qty: number
  rate: number
  amount: number
}

export interface ParsedInvoice {
  invoiceNo: number
  invoiceDate: string | null
  customerName: string
  customerAddress: string | null
  customerGstin: string | null
  poNumber: string | null
  dcNumber: string | null
  items: ParsedLineItem[]
  subtotalCell: number | null
  cgstAmount: number
  sgstAmount: number
  igstAmount: number
  freightCharges: number
  discountAmount: number
  netTotal: number | null
  amountInWords: string | null
}

/** JKR's own GSTIN, so the seller's number is never mistaken for the buyer's. */
const COMPANY_GSTIN = '33AGCPC0919L1ZR'

interface Found {
  row: number
  col: number
}

/** Finds the first cell whose text matches, scanning row-major. */
function findLabel(grid: Grid, pattern: RegExp, maxRow = 60): Found | null {
  for (let row = 1; row <= Math.min(maxRow, grid.length); row++) {
    const cols = grid[row - 1]?.length ?? 0
    for (let col = 1; col <= cols; col++) {
      const value = cell(grid, row, col)
      if (typeof value === 'string' && pattern.test(value)) {
        return { row, col }
      }
    }
  }
  return null
}

/** Reads the first non-empty numeric cell to the right of a label. */
function valueRightOf(grid: Grid, found: Found, maxOffset = 6): number | null {
  for (let offset = 1; offset <= maxOffset; offset++) {
    const value = num(cell(grid, found.row, found.col + offset))
    if (value !== null) return value
  }
  return null
}

/**
 * Reads a totals figure from a known amount column. The totals rows also
 * carry unrelated stray numbers (e.g. a piece count sitting two columns left
 * of the amount), so pinning the column avoids grabbing the wrong one.
 */
function valueInColumn(grid: Grid, row: number, col: number): number | null {
  return num(cell(grid, row, col))
}

function textRightOf(grid: Grid, found: Found, maxOffset = 6): string | null {
  for (let offset = 1; offset <= maxOffset; offset++) {
    const value = text(cell(grid, found.row, found.col + offset))
    if (value) return value
  }
  return null
}

/**
 * Parses one sheet laid out in JKR's invoice template. Fields are located by
 * their label text rather than fixed coordinates, because column positions
 * drift slightly across the ~8 years of files.
 *
 * Returns null when the sheet is not an invoice (e.g. address books, notes).
 */
export function parseInvoiceSheet(grid: Grid): ParsedInvoice | null {
  const invoiceNoLabel = findLabel(grid, /Invoice\s*No/i, 30)
  const itemHeaderLabel = findLabel(grid, /^\s*SI\.?\s*No/i, 40)
  if (!invoiceNoLabel || !itemHeaderLabel) return null

  const invoiceNoRaw = valueRightOf(grid, invoiceNoLabel, 4)
  if (invoiceNoRaw === null || !Number.isInteger(invoiceNoRaw) || invoiceNoRaw <= 0) return null
  const invoiceNo = invoiceNoRaw

  // --- Date ---
  // Older sheets put the label and value in one cell ("Date :  01 . 06 . 2018")
  // while newer ones split them, so try the label cell itself before scanning
  // to the right.
  //
  // The buyer's P.O. row and our D.C. row each carry their own "Date :" label,
  // so they must be skipped or one of them wins the row-major scan. The test is
  // anchored to those exact labels ("Your P...", "Our D...", "D.C. No") rather
  // than a loose "P.O." pattern: a looser test matched the "PO" inside
  // "OPP. TRAFFIC POLICE STATION" in a customer's address and silently dropped
  // invoice #6173.
  const PO_DC_LABEL = /\bYour\s+P|\bOur\s+D|\bD\s*\.?\s*C\s*\.?\s*No\b/i
  let invoiceDate: string | null = null
  for (let row = 1; row <= Math.min(30, grid.length) && !invoiceDate; row++) {
    const cols = grid[row - 1]?.length ?? 0
    const rowText = Array.from({ length: cols }, (_, i) => text(cell(grid, row, i + 1))).join(' ')
    if (PO_DC_LABEL.test(rowText)) continue

    for (let col = 1; col <= cols && !invoiceDate; col++) {
      const raw = text(cell(grid, row, col))
      if (!/date/i.test(raw)) continue
      invoiceDate = asDate(raw)
      for (let offset = 1; offset <= 6 && !invoiceDate; offset++) {
        invoiceDate = asDate(cell(grid, row, col + offset))
      }
    }
  }

  // --- Customer block: "M/S :" then following rows are address lines ---
  const msLabel = findLabel(grid, /^\s*M\/S\s*:?\s*$/i, 30)
  let customerName = ''
  const addressLines: string[] = []
  if (msLabel) {
    customerName = textRightOf(grid, msLabel, 4) ?? ''
    for (let row = msLabel.row + 1; row < msLabel.row + 5; row++) {
      const line = text(cell(grid, row, msLabel.col))
      if (!line || /^GSTIN/i.test(line) || /P\.?O\.?/i.test(line)) break
      addressLines.push(line)
    }
  }
  customerName = customerName.replace(/,\s*$/, '').trim()
  if (!customerName) return null

  // --- Customer GSTIN ---
  // Scan the buyer block only. Row ~8 carries JKR's OWN "GSTIN No.: 33AGCPC..."
  // header, so searching from row 1 would pick up the seller's number.
  const gstinSearchStart = msLabel ? msLabel.row : 10
  let customerGstin: string | null = null
  for (let row = gstinSearchStart; row <= gstinSearchStart + 8 && !customerGstin; row++) {
    const cols = grid[row - 1]?.length ?? 0
    for (let col = 1; col <= cols; col++) {
      const raw = text(cell(grid, row, col))
      const match = raw.match(/\b(\d{2}[A-Z]{5}\d{4}[A-Z]\d[A-Z\d]Z?[A-Z\d])\b/i)
      if (match && match[1].toUpperCase() !== COMPANY_GSTIN) {
        customerGstin = match[1].toUpperCase()
        break
      }
    }
  }

  const poLabel = findLabel(grid, /P\.?\s*O\.?\s*\/?\s*D\.?\s*C\.?\s*No/i, 30)
  const poNumber = poLabel ? textRightOf(grid, poLabel, 4) : null
  const dcLabel = findLabel(grid, /Our\s+D\.?\s*C\.?\s*No/i, 30)
  const dcNumber = dcLabel ? textRightOf(grid, dcLabel, 4) : null

  // --- Totals block ---
  const subtotalLabel = findLabel(grid, /Sub\.?\s*Total/i)
  const cgstLabel = findLabel(grid, /CGST/i)
  const sgstLabel = findLabel(grid, /SGST/i)
  const igstLabel = findLabel(grid, /IGST/i)
  const freightLabel = findLabel(grid, /F\s*right\s*Charges|Freight\s*Charges/i)
  const netLabel = findLabel(grid, /Net\s*Total/i)

  // Pin the money column before reading any total. The totals rows also carry
  // unrelated stray numbers - e.g. 2018 sheets have a piece count in column I
  // and the real figure in column K - so a left-to-right scan grabs the wrong
  // one. The "Amount" header above the line items marks the true column.
  const amountHeader = findLabel(grid, /^\s*Amount\s*$/i, itemHeaderLabel.row + 1)
  let amountCol: number | null = amountHeader ? amountHeader.col : null

  if (amountCol === null && subtotalLabel) {
    // Fallback: the rightmost numeric on the Sub. Total row.
    for (let offset = 8; offset >= 1; offset--) {
      if (num(cell(grid, subtotalLabel.row, subtotalLabel.col + offset)) !== null) {
        amountCol = subtotalLabel.col + offset
        break
      }
    }
  }

  const subtotalCell =
    subtotalLabel && amountCol ? valueInColumn(grid, subtotalLabel.row, amountCol) : null
  const readTotal = (label: Found | null): number | null => {
    if (!label) return null
    return amountCol ? valueInColumn(grid, label.row, amountCol) : valueRightOf(grid, label)
  }

  const cgstAmount = readTotal(cgstLabel) ?? 0
  const sgstAmount = readTotal(sgstLabel) ?? 0
  const igstAmount = readTotal(igstLabel) ?? 0
  const netTotal = readTotal(netLabel)

  // Freight appears either as an "ADD: FRIGHT CHARGES" line above the totals
  // or as a labelled row inside the totals block, depending on the year.
  let freightCharges = readTotal(freightLabel) ?? 0
  const addFreightLabel = findLabel(grid, /FRIGHT\s*CHARGES/i)
  if (!freightCharges && addFreightLabel) {
    freightCharges =
      (amountCol ? valueInColumn(grid, addFreightLabel.row, amountCol) : null) ??
      valueRightOf(grid, addFreightLabel, 10) ??
      0
  }

  // Some customers (e.g. ACCURATE) get a "LESS : 10% DISCOUNT" line deducted
  // from the goods value before GST.
  const discountLabel = findLabel(grid, /DISCOUNT/i)
  const discountAmount = discountLabel
    ? ((amountCol ? valueInColumn(grid, discountLabel.row, amountCol) : null) ??
      valueRightOf(grid, discountLabel, 10) ??
      0)
    : 0

  // --- Line items: scan rows under the "SI. No." header until the totals ---
  const itemsStart = itemHeaderLabel.row + 1
  const itemsEnd = subtotalLabel ? subtotalLabel.row - 1 : itemsStart + 20
  const descCol = itemHeaderLabel.col + 1
  const hsnLabel = findLabel(grid, /HSN/i, itemHeaderLabel.row)
  const qtyLabel = findLabel(grid, /^\s*Qty/i, itemHeaderLabel.row)
  const rateLabel = findLabel(grid, /Each\s*Rate/i, itemHeaderLabel.row)

  const items: ParsedLineItem[] = []
  for (let row = itemsStart; row <= itemsEnd; row++) {
    const siNo = num(cell(grid, row, itemHeaderLabel.col))
    const description = text(cell(grid, row, descCol))
    if (siNo === null || !description) continue

    const qty = (qtyLabel ? num(cell(grid, row, qtyLabel.col)) : null) ?? 1
    const rate = (rateLabel ? num(cell(grid, row, rateLabel.col)) : null) ?? 0
    const hsnRaw = hsnLabel ? cell(grid, row, hsnLabel.col) : null
    const hsnCode = hsnRaw !== null ? text(hsnRaw) || null : null

    items.push({
      siNo: items.length + 1,
      description,
      hsnCode,
      qty,
      rate,
      amount: qty * rate
    })
  }

  if (items.length === 0) return null

  const wordsLabel = findLabel(grid, /^\s*Rupees\s*:/i)
  let amountInWords: string | null = null
  if (wordsLabel) {
    amountInWords =
      textRightOf(grid, wordsLabel, 4) ??
      (text(cell(grid, wordsLabel.row + 1, wordsLabel.col)) || null)
  }

  return {
    invoiceNo,
    invoiceDate,
    customerName,
    customerAddress: addressLines.length > 0 ? addressLines.join('\n') : null,
    customerGstin,
    poNumber,
    dcNumber,
    items,
    subtotalCell,
    cgstAmount,
    sgstAmount,
    igstAmount,
    freightCharges,
    discountAmount,
    netTotal,
    amountInWords
  }
}
