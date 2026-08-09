import { useCallback, useEffect, useMemo, useState } from 'react'
import type { GstSummaryRow, HsnSummaryRow, MonthlySalesRow } from '@shared/types'
import type { ExportColumn, ExportFormat, InvoiceRegisterRow } from '@shared/api'
import { useToast } from '../components/Toast'
import { Icon } from '../components/Icon'
import { EmptyState } from '../components/EmptyState'
import { formatCurrency, formatDate, monthLabel } from '../lib/format'

type Tab = 'register' | 'monthly' | 'gst' | 'hsn'

const TABS: { key: Tab; label: string }[] = [
  { key: 'register', label: 'Invoice Register' },
  { key: 'monthly', label: 'Monthly Summary' },
  { key: 'gst', label: 'GST Summary' },
  { key: 'hsn', label: 'HSN Summary' }
]

const MONTHS = [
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

/** Inclusive first/last day of a month, or of a whole year when month is null. */
function periodRange(year: number, month: number | null): { from: string; to: string } {
  if (month === null) {
    return { from: `${year}-01-01`, to: `${year}-12-31` }
  }
  const from = new Date(year, month, 1)
  const to = new Date(year, month + 1, 0)
  const iso = (d: Date): string =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return { from: iso(from), to: iso(to) }
}

export default function Reports(): JSX.Element {
  const { notify } = useToast()
  const now = new Date()

  const [tab, setTab] = useState<Tab>('register')
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState<number | null>(now.getMonth())
  const [busy, setBusy] = useState(false)

  const [register, setRegister] = useState<InvoiceRegisterRow[]>([])
  const [monthly, setMonthly] = useState<MonthlySalesRow[]>([])
  const [gst, setGst] = useState<GstSummaryRow[]>([])
  const [hsn, setHsn] = useState<HsnSummaryRow[]>([])

  const range = useMemo(() => periodRange(year, month), [year, month])

  const periodLabel = useMemo(
    () => (month === null ? `${year}` : `${MONTHS[month]} ${year}`),
    [year, month]
  )

  const load = useCallback(async () => {
    const [registerRows, hsnRows, monthlyRows, gstRows] = await Promise.all([
      window.api.reports.invoiceRegister({ fromDate: range.from, toDate: range.to }),
      window.api.reports.hsnSummary({ fromDate: range.from, toDate: range.to }),
      window.api.reports.monthlySales(year),
      window.api.reports.gstSummary(year)
    ])
    setRegister(registerRows)
    setHsn(hsnRows)
    setMonthly(monthlyRows)
    setGst(gstRows)
  }, [range.from, range.to, year])

  useEffect(() => {
    load()
  }, [load])

  const years: number[] = []
  for (let y = now.getFullYear() + 1; y >= 2017; y--) years.push(y)

  // ---- Column definitions, shared by the on-screen table and the exports ----

  const REGISTER_COLUMNS: ExportColumn[] = [
    { key: 'invoiceNo', label: 'Invoice No.' },
    { key: 'invoiceDate', label: 'Date' },
    { key: 'customerName', label: 'Customer' },
    { key: 'customerGstin', label: 'GSTIN' },
    { key: 'salesValue', label: 'Sales Value', numeric: true },
    { key: 'discount', label: 'Discount', numeric: true },
    { key: 'freight', label: 'Freight', numeric: true },
    { key: 'taxableValue', label: 'Taxable Value', numeric: true },
    { key: 'cgst', label: 'CGST', numeric: true },
    { key: 'sgst', label: 'SGST', numeric: true },
    { key: 'igst', label: 'IGST', numeric: true },
    { key: 'netTotal', label: 'Net Amount', numeric: true }
  ]

  const MONTHLY_COLUMNS: ExportColumn[] = [
    { key: 'month', label: 'Month' },
    { key: 'invoiceCount', label: 'Invoices', numeric: true },
    { key: 'salesValue', label: 'Sales Value', numeric: true },
    { key: 'freight', label: 'Freight', numeric: true },
    { key: 'cgst', label: 'CGST', numeric: true },
    { key: 'sgst', label: 'SGST', numeric: true },
    { key: 'igst', label: 'IGST', numeric: true },
    { key: 'netTotal', label: 'Net Amount', numeric: true }
  ]

  const GST_COLUMNS: ExportColumn[] = [
    { key: 'month', label: 'Month' },
    { key: 'taxableValue', label: 'Taxable Value', numeric: true },
    { key: 'cgst', label: 'CGST', numeric: true },
    { key: 'sgst', label: 'SGST', numeric: true },
    { key: 'igst', label: 'IGST', numeric: true },
    { key: 'totalTax', label: 'Total Tax', numeric: true },
    { key: 'total', label: 'Invoice Total', numeric: true }
  ]

  const HSN_COLUMNS: ExportColumn[] = [
    { key: 'hsnCode', label: 'HSN Code' },
    { key: 'description', label: 'Sample Description' },
    { key: 'qty', label: 'Qty', numeric: true },
    { key: 'taxableValue', label: 'Taxable Value', numeric: true },
    { key: 'cgst', label: 'CGST', numeric: true },
    { key: 'sgst', label: 'SGST', numeric: true },
    { key: 'igst', label: 'IGST', numeric: true }
  ]

  const gstRowsWithTotal = gst.map((row) => ({ ...row, totalTax: row.cgst + row.sgst + row.igst }))

  const current = {
    register: {
      title: 'Invoice Register',
      subtitle: periodLabel,
      columns: REGISTER_COLUMNS,
      rows: register as unknown as Record<string, unknown>[],
      totalKeys: ['salesValue', 'discount', 'freight', 'taxableValue', 'cgst', 'sgst', 'igst', 'netTotal'],
      fileName: `Invoice-Register-${periodLabel.replace(/\s+/g, '-')}`
    },
    monthly: {
      title: 'Monthly Sales Summary',
      subtitle: String(year),
      columns: MONTHLY_COLUMNS,
      rows: monthly.map((row) => ({ ...row, month: monthLabel(row.month) })) as unknown as Record<
        string,
        unknown
      >[],
      totalKeys: ['invoiceCount', 'salesValue', 'freight', 'cgst', 'sgst', 'igst', 'netTotal'],
      fileName: `Monthly-Sales-${year}`
    },
    gst: {
      title: 'GST Summary',
      subtitle: `${year} — for GSTR filing`,
      columns: GST_COLUMNS,
      rows: gstRowsWithTotal.map((row) => ({
        ...row,
        month: monthLabel(row.month)
      })) as unknown as Record<string, unknown>[],
      totalKeys: ['taxableValue', 'cgst', 'sgst', 'igst', 'totalTax', 'total'],
      fileName: `GST-Summary-${year}`
    },
    hsn: {
      title: 'HSN-wise Summary',
      subtitle: periodLabel,
      columns: HSN_COLUMNS,
      rows: hsn as unknown as Record<string, unknown>[],
      totalKeys: ['qty', 'taxableValue', 'cgst', 'sgst', 'igst'],
      fileName: `HSN-Summary-${periodLabel.replace(/\s+/g, '-')}`
    }
  }[tab]

  const doExport = async (format: ExportFormat): Promise<void> => {
    if (current.rows.length === 0) {
      notify('Nothing to export for this period.', 'error')
      return
    }
    setBusy(true)
    try {
      const path = await window.api.reports.export({
        request: {
          title: current.title,
          subtitle: current.subtitle,
          columns: current.columns,
          rows: current.rows,
          totalKeys: current.totalKeys
        },
        format,
        suggestedName: current.fileName
      })
      if (path) notify(`Exported to ${path}`, 'success')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Export failed.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const total = (key: string): number =>
    current.rows.reduce((sum, row) => sum + (Number(row[key]) || 0), 0)

  const usesPeriod = tab === 'register' || tab === 'hsn'

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Reports</h2>
          <p>
            {current.title} — {current.subtitle} · {current.rows.length} rows
          </p>
        </div>
        <div className="page-actions">
          <button disabled={busy} onClick={() => doExport('csv')}>
            <Icon name="download" />
            CSV
          </button>
          <button disabled={busy} onClick={() => doExport('xlsx')}>
            <Icon name="download" />
            Excel
          </button>
          <button disabled={busy} onClick={() => doExport('pdf')}>
            <Icon name="download" />
            PDF
          </button>
        </div>
      </div>

      <div className="toolbar">
        <span className="segmented">
          {TABS.map((entry) => (
            <button
              key={entry.key}
              className={tab === entry.key ? 'on' : ''}
              onClick={() => setTab(entry.key)}
            >
              {entry.label}
            </button>
          ))}
        </span>

        <span className="spacer" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {usesPeriod && (
            <select
              value={month === null ? 'all' : month}
              onChange={(event) =>
                setMonth(event.target.value === 'all' ? null : Number(event.target.value))
              }
            >
              <option value="all">Whole year</option>
              {MONTHS.map((name, index) => (
                <option key={name} value={index}>
                  {name}
                </option>
              ))}
            </select>
          )}
          <select value={year} onChange={(event) => setYear(Number(event.target.value))}>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </span>
      </div>

      <div className="card">
        <p className="card-title">
          {current.title} — {current.subtitle}
        </p>
        <div className="table-wrap">
          <table className="data wide">
            <thead>
              <tr>
                {current.columns.map((column) => (
                  <th key={column.key} className={column.numeric ? 'num' : 'nowrap'}>
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {current.rows.map((row, index) => (
                <tr key={index}>
                  {current.columns.map((column) => {
                    const value = row[column.key]
                    return (
                      <td
                        key={column.key}
                        className={
                          column.numeric
                            ? 'num'
                            : column.key === 'invoiceDate' || column.key === 'month'
                              ? 'nowrap cell-muted'
                              : ''
                        }
                      >
                        {column.numeric
                          ? formatCurrency(Number(value) || 0)
                          : column.key === 'invoiceDate'
                            ? formatDate(String(value))
                            : (value as string) || '-'}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
            {current.rows.length > 0 && (
              <tfoot>
                <tr>
                  {current.columns.map((column, index) => (
                    <th key={column.key} className={column.numeric ? 'num' : ''}>
                      {index === 0
                        ? 'TOTAL'
                        : current.totalKeys.includes(column.key)
                          ? formatCurrency(total(column.key))
                          : ''}
                    </th>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
          {current.rows.length === 0 && (
            <EmptyState
              icon="reports"
              title={`Nothing recorded for ${current.subtitle}`}
              hint="Pick a different month or year from the filters above."
            />
          )}
        </div>
      </div>
    </>
  )
}
