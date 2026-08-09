export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
]

export interface DateRange {
  fromDate: string
  toDate: string
}

function iso(date: Date): string {
  return (
    `${date.getFullYear()}-` +
    `${String(date.getMonth() + 1).padStart(2, '0')}-` +
    `${String(date.getDate()).padStart(2, '0')}`
  )
}

/**
 * Indian financial year runs April to March, and is named by its starting
 * year: FY 2026-27 means 01-Apr-2026 to 31-Mar-2027.
 */
export function financialYearRange(startYear: number): DateRange {
  return { fromDate: `${startYear}-04-01`, toDate: `${startYear + 1}-03-31` }
}

export function financialYearLabel(startYear: number): string {
  return `FY ${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`
}

/** The FY a date falls in, as its starting year. January–March belong to the previous FY. */
export function financialYearOf(date = new Date()): number {
  return date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1
}

export function monthRange(year: number, monthIndex: number): DateRange {
  return {
    fromDate: iso(new Date(year, monthIndex, 1)),
    toDate: iso(new Date(year, monthIndex + 1, 0))
  }
}

export function calendarYearRange(year: number): DateRange {
  return { fromDate: `${year}-01-01`, toDate: `${year}-12-31` }
}
