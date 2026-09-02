import ExcelJS from 'exceljs'

export type Grid = (string | number | Date | null)[][]

/** 1-indexed cell access that never throws on ragged/short rows. */
export function cell(grid: Grid, row: number, col: number): string | number | Date | null {
  return grid[row - 1]?.[col - 1] ?? null
}

export function text(value: string | number | Date | null): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) {
    // Some legacy cells hold out-of-range dates that throw on toISOString().
    return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10)
  }
  return String(value).trim()
}

export function num(value: string | number | Date | null): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (value instanceof Date) return null
  const cleaned = String(value).replace(/[,\s₹]/g, '')
  if (cleaned === '' || cleaned === '-') return null
  const parsed = Number(cleaned)
  return Number.isFinite(parsed) ? parsed : null
}

export function asDate(value: string | number | Date | null): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    // Excel dates come back as UTC midnight; take the calendar date directly.
    return value.toISOString().slice(0, 10)
  }
  if (typeof value === 'string') {
    // An already-ISO date must be recognised FIRST. The day-first pattern below
    // happily matches inside one and reads it backwards: "2020-07-10" gives
    // day 20, month 07, year 10, i.e. 2010-07-20. That is silent and wrong,
    // and only obvious when the year lands somewhere impossible.
    const iso = value.match(/(\d{4})-(\d{1,2})-(\d{1,2})/)
    if (iso) {
      const [, y, m, d] = iso
      return `${y}-${m!.padStart(2, '0')}-${d!.padStart(2, '0')}`
    }

    // Their sheets also carry hand-typed "06 . 08 . 2026" style dates, which
    // are day-first.
    const match = value.match(/(\d{1,2})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{2,4})/)
    if (match) {
      const [, d, m, y] = match
      const year = y!.length === 2 ? `20${y}` : y
      return `${year}-${m!.padStart(2, '0')}-${d!.padStart(2, '0')}`
    }
  }
  return null
}

/**
 * ExcelJS returns rich-text / formula objects for some cells; flatten
 * everything to a primitive so downstream parsing stays simple.
 */
function flatten(value: unknown): string | number | Date | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' || typeof value === 'number') return value
  if (value instanceof Date) return value
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>
    if ('result' in obj) return flatten(obj.result)
    if ('text' in obj) return flatten(obj.text)
    if ('richText' in obj && Array.isArray(obj.richText)) {
      return obj.richText.map((part) => (part as { text?: string }).text ?? '').join('')
    }
    if ('hyperlink' in obj) return flatten(obj.text)
  }
  return null
}

export interface SheetGrid {
  name: string
  grid: Grid
}

export async function readWorkbook(filePath: string): Promise<SheetGrid[]> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.readFile(filePath)

  return workbook.worksheets.map((worksheet) => {
    const grid: Grid = []
    worksheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const values: (string | number | Date | null)[] = []
      row.eachCell({ includeEmpty: true }, (excelCell, colNumber) => {
        values[colNumber - 1] = flatten(excelCell.value)
      })
      grid[rowNumber - 1] = values
    })
    return { name: worksheet.name, grid }
  })
}
