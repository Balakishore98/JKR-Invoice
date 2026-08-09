export function formatCurrency(value: number | null | undefined): string {
  const n = value ?? 0
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function formatCurrencyShort(value: number | null | undefined): string {
  const n = value ?? 0
  return n.toLocaleString('en-IN', { maximumFractionDigits: 0 })
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

export function monthLabel(yyyyMm: string): string {
  const [year, month] = yyyyMm.split('-')
  const d = new Date(Number(year), Number(month) - 1, 1)
  return d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
}

/** GSTIN's first two digits are the state code, e.g. 33 = Tamil Nadu. */
export function stateCodeFromGstin(gstin: string | null | undefined): string | null {
  if (!gstin || gstin.trim().length < 2) return null
  const prefix = gstin.trim().slice(0, 2)
  return /^\d{2}$/.test(prefix) ? prefix : null
}
