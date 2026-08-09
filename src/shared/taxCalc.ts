import type { LineItem, TaxBreakup } from './types'

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export function sumItems(items: LineItem[]): number {
  return round2(items.reduce((total, item) => total + item.qty * item.rate, 0))
}

export interface TaxCalcInput {
  items: LineItem[]
  freightCharges: number
  gstRate: number
  companyStateCode: string
  customerStateCode: string | null
  /** Flat amount deducted from the goods value before GST (the "LESS: DISCOUNT" line). */
  discountAmount?: number
}

/**
 * Same-state (Tamil Nadu) customers get CGST+SGST split evenly; anything
 * else is treated as interstate (IGST). A missing customer state code is
 * treated as same-state, matching how the majority of JKR's local buyers
 * appear in the historical invoices.
 *
 * Discount is deducted and freight added BEFORE GST, matching JKR's existing
 * invoices: #5997 shows items 13450 + freight 280 = Sub. Total 13730 with
 * CGST 9% = 1235.7 on that 13730; #4123 shows items 850 less a 10% discount
 * of 85 = Sub. Total 765 with CGST 9% = 68.85 on the 765.
 *
 * Lives in shared/ so the renderer's live preview and the main process's
 * authoritative calculation are always the exact same code.
 */
export function calculateTax(input: TaxCalcInput): TaxBreakup {
  const { items, freightCharges, gstRate, companyStateCode, customerStateCode } = input
  const subtotal = sumItems(items)
  const discountAmount = round2(input.discountAmount ?? 0)
  const freight = round2(freightCharges)
  const taxableValue = round2(subtotal - discountAmount + freight)
  const isInterstate = !!customerStateCode && customerStateCode !== companyStateCode

  let cgstRate = 0
  let sgstRate = 0
  let igstRate = 0
  if (isInterstate) {
    igstRate = gstRate
  } else {
    cgstRate = gstRate / 2
    sgstRate = gstRate / 2
  }

  const cgstAmount = round2((taxableValue * cgstRate) / 100)
  const sgstAmount = round2((taxableValue * sgstRate) / 100)
  const igstAmount = round2((taxableValue * igstRate) / 100)

  const rawTotal = taxableValue + cgstAmount + sgstAmount + igstAmount
  const netTotal = Math.round(rawTotal)
  const roundOff = round2(netTotal - rawTotal)

  return {
    subtotal,
    discountAmount,
    taxableValue,
    cgstRate,
    cgstAmount,
    sgstRate,
    sgstAmount,
    igstRate,
    igstAmount,
    freightCharges: freight,
    roundOff,
    netTotal
  }
}
