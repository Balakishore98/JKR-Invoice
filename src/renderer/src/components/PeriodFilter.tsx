import {
  MONTH_NAMES,
  calendarYearRange,
  financialYearLabel,
  financialYearOf,
  financialYearRange,
  monthRange,
  type DateRange
} from '../lib/period'

export type PeriodMode = 'all' | 'fy' | 'month' | 'year'

export interface PeriodValue {
  mode: PeriodMode
  /** Starting year for 'fy', calendar year for 'month' and 'year'. */
  year: number
  monthIndex: number
}

/**
 * Opens on the current financial year rather than all time: it is the period
 * being worked in, and it keeps the list to a size worth scrolling.
 */
export function defaultPeriod(): PeriodValue {
  const now = new Date()
  return { mode: 'fy', year: financialYearOf(now), monthIndex: now.getMonth() }
}

/** Resolves the selection to dates, or null when no date filter should apply. */
export function periodRange(value: PeriodValue): DateRange | null {
  if (value.mode === 'all') return null
  if (value.mode === 'fy') return financialYearRange(value.year)
  if (value.mode === 'year') return calendarYearRange(value.year)
  return monthRange(value.year, value.monthIndex)
}

export function periodLabel(value: PeriodValue): string {
  if (value.mode === 'all') return 'All time'
  if (value.mode === 'fy') return financialYearLabel(value.year)
  if (value.mode === 'year') return String(value.year)
  return `${MONTH_NAMES[value.monthIndex]} ${value.year}`
}

interface PeriodFilterProps {
  value: PeriodValue
  onChange: (value: PeriodValue) => void
  /** Earliest year to offer. JKR's records start in 2017. */
  earliestYear?: number
}

export function PeriodFilter({
  value,
  onChange,
  earliestYear = 2017
}: PeriodFilterProps): JSX.Element {
  const thisYear = new Date().getFullYear()

  const years: number[] = []
  for (let y = thisYear + 1; y >= earliestYear; y--) years.push(y)

  // An FY is named by its starting year, so the newest one to offer starts
  // this calendar year (or last year if it is still Jan–Mar).
  const fyStartYears: number[] = []
  for (let y = financialYearOf(new Date(thisYear + 1, 3, 1)); y >= earliestYear; y--) {
    fyStartYears.push(y)
  }

  return (
    <>
      <select
        value={value.mode}
        onChange={(event) => onChange({ ...value, mode: event.target.value as PeriodMode })}
        title="Period"
      >
        <option value="all">All time</option>
        <option value="fy">Financial year</option>
        <option value="month">Month</option>
        <option value="year">Calendar year</option>
      </select>

      {value.mode === 'fy' && (
        <select
          value={value.year}
          onChange={(event) => onChange({ ...value, year: Number(event.target.value) })}
        >
          {fyStartYears.map((y) => (
            <option key={y} value={y}>
              {financialYearLabel(y)}
            </option>
          ))}
        </select>
      )}

      {value.mode === 'month' && (
        <select
          value={value.monthIndex}
          onChange={(event) => onChange({ ...value, monthIndex: Number(event.target.value) })}
        >
          {MONTH_NAMES.map((name, index) => (
            <option key={name} value={index}>
              {name}
            </option>
          ))}
        </select>
      )}

      {(value.mode === 'month' || value.mode === 'year') && (
        <select
          value={value.year}
          onChange={(event) => onChange({ ...value, year: Number(event.target.value) })}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      )}
    </>
  )
}
