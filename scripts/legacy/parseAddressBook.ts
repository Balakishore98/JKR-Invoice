import type { Grid } from '../../src/main/services/excel/readSheet'
import { cell, text } from '../../src/main/services/excel/readSheet'

const COMPANY_GSTIN = '33AGCPC0919L1ZR'
const GSTIN_RE = /\b(\d{2}[A-Z]{5}\d{4}[A-Z]\d[A-Z\d]Z?[A-Z\d])\b/i
const EMAIL_RE = /([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i
const PHONE_RE = /(\d[\d\s\-/]{8,})/

export interface ParsedContact {
  name: string
  addressLines: string[]
  gstin: string | null
  email: string | null
  phone: string | null
}

/**
 * The address sheets are visual layouts, not tables: "M/S :" blocks appear at
 * varying columns (and ADDR-ENVLP has two side-by-side columns of them). So we
 * scan for every "M/S" marker and read the block that follows it.
 */
export function parseAddressBook(grid: Grid): ParsedContact[] {
  const contacts: ParsedContact[] = []

  for (let row = 1; row <= grid.length; row++) {
    const cols = grid[row - 1]?.length ?? 0
    for (let col = 1; col <= cols; col++) {
      const value = text(cell(grid, row, col))
      if (!/^M\/S\s*:?\s*$/i.test(value)) continue

      // Name sits immediately to the right of the marker.
      let name = ''
      for (let offset = 1; offset <= 3 && !name; offset++) {
        name = text(cell(grid, row, col + offset))
      }
      name = name.replace(/,\s*$/, '').trim()
      if (!name || name.length < 3) continue

      // Address lines run down the block's left-hand column until GSTIN or a gap.
      const blockCol = Math.max(1, col)
      const addressLines: string[] = []
      let gstin: string | null = null
      let email: string | null = null
      let phone: string | null = null

      for (let r = row + 1; r <= row + 8; r++) {
        // Gather the whole row's text within this block's horizontal span so
        // GSTIN/phone that sit in adjacent columns are still picked up.
        const rowText = [0, 1, 2, 3, 4]
          .map((d) => text(cell(grid, r, blockCol + d)))
          .filter(Boolean)
          .join(' ')
        if (!rowText) continue

        if (/^M\/S/i.test(rowText) || /^TO$/i.test(rowText) || /^FROM$/i.test(rowText)) break

        const gstinMatch = rowText.match(GSTIN_RE)
        if (gstinMatch && gstinMatch[1].toUpperCase() !== COMPANY_GSTIN) {
          gstin = gstinMatch[1].toUpperCase()
        }
        const emailMatch = rowText.match(EMAIL_RE)
        if (emailMatch) email = emailMatch[1].toLowerCase()

        if (/PH\.?|MB\.?|CELL|MOBILE/i.test(rowText)) {
          const phoneMatch = rowText.match(PHONE_RE)
          if (phoneMatch) phone = phoneMatch[1].trim()
        }

        const isMetaLine = /GSTIN|E-?Mail|PH\.?\s*\/|MB\.?\s*NO|CELL\s*NO/i.test(rowText)
        if (!isMetaLine) {
          const line = text(cell(grid, r, blockCol))
          if (line) addressLines.push(line.replace(/,\s*$/, ''))
        }
      }

      contacts.push({ name, addressLines, gstin, email, phone })
    }
  }

  return contacts
}

export interface ParsedHsn {
  category: string
  hsnCode: string
}

/**
 * The master INVOICE sheet embeds a category-to-HSN lookup table off to the
 * right (e.g. "CATRIDGE" -> 84663090) that JKR uses as a manual reference.
 */
export function parseHsnTable(grid: Grid): ParsedHsn[] {
  const results = new Map<string, string>()

  for (let row = 1; row <= grid.length; row++) {
    const cols = grid[row - 1]?.length ?? 0
    for (let col = 1; col <= cols; col++) {
      const category = text(cell(grid, row, col))
      if (!category || category.length < 3) continue
      if (!/^[A-Z0-9 '&/,()\-.]+$/i.test(category)) continue

      // The HSN code sits a few columns to the right on the same row.
      for (let offset = 1; offset <= 4; offset++) {
        const candidate = text(cell(grid, row, col + offset))
        if (/^\d{8}$/.test(candidate)) {
          const key = category.toUpperCase().trim()
          if (!results.has(key)) results.set(key, candidate)
          break
        }
      }
    }
  }

  return [...results.entries()].map(([category, hsnCode]) => ({ category, hsnCode }))
}
