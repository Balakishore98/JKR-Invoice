import ExcelJS from 'exceljs'
import { renderPdfBuffer } from './pdf'

export type ExportFormat = 'csv' | 'xlsx' | 'pdf'

export interface ExportColumn {
  key: string
  label: string
  numeric?: boolean
  /** A count rather than money — rendered without decimal places. */
  integer?: boolean
}

export interface ExportRequest {
  title: string
  subtitle?: string
  columns: ExportColumn[]
  rows: Record<string, unknown>[]
  /** Column keys that should be summed into a totals row. */
  totalKeys?: string[]
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  return String(value)
}

function escapeCsv(value: unknown): string {
  const text = cellText(value)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function sumColumn(rows: Record<string, unknown>[], key: string): number {
  return rows.reduce((total, row) => {
    const value = Number(row[key])
    return total + (Number.isFinite(value) ? value : 0)
  }, 0)
}

function toCsv(request: ExportRequest): Buffer {
  const lines = [request.columns.map((column) => escapeCsv(column.label)).join(',')]

  for (const row of request.rows) {
    lines.push(request.columns.map((column) => escapeCsv(row[column.key])).join(','))
  }

  if (request.totalKeys?.length) {
    const totals = request.columns.map((column, index) => {
      if (index === 0) return escapeCsv('TOTAL')
      if (!request.totalKeys!.includes(column.key)) return ''
      return escapeCsv(sumColumn(request.rows, column.key).toFixed(column.integer ? 0 : 2))
    })
    lines.push(totals.join(','))
  }

  // BOM so Excel opens rupee amounts and customer names in the right encoding.
  return Buffer.from('﻿' + lines.join('\r\n'), 'utf-8')
}

async function toXlsx(request: ExportRequest): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'JKR Billing'
  const sheet = workbook.addWorksheet(request.title.slice(0, 30) || 'Report')

  const titleRow = sheet.addRow([request.title])
  titleRow.font = { bold: true, size: 14 }
  sheet.mergeCells(1, 1, 1, Math.max(1, request.columns.length))

  if (request.subtitle) {
    const subtitleRow = sheet.addRow([request.subtitle])
    subtitleRow.font = { color: { argb: 'FF6B7280' } }
    sheet.mergeCells(subtitleRow.number, 1, subtitleRow.number, Math.max(1, request.columns.length))
  }
  sheet.addRow([])

  const header = sheet.addRow(request.columns.map((column) => column.label))
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7F0606' } }
    cell.alignment = { vertical: 'middle' }
  })

  for (const row of request.rows) {
    const added = sheet.addRow(
      request.columns.map((column) => {
        const value = row[column.key]
        if (column.numeric) {
          const numeric = Number(value)
          return Number.isFinite(numeric) ? numeric : null
        }
        return cellText(value)
      })
    )
    added.eachCell((cell, index) => {
      const column = request.columns[index - 1]
      if (column?.numeric) cell.numFmt = column.integer ? '#,##0' : '#,##0.00'
    })
  }

  if (request.totalKeys?.length) {
    const totalsRow = sheet.addRow(
      request.columns.map((column, index) => {
        if (index === 0) return 'TOTAL'
        if (!request.totalKeys!.includes(column.key)) return null
        return sumColumn(request.rows, column.key)
      })
    )
    totalsRow.font = { bold: true }
    totalsRow.eachCell((cell, index) => {
      const column = request.columns[index - 1]
      if (column?.numeric) cell.numFmt = column.integer ? '#,##0' : '#,##0.00'
    })
  }

  request.columns.forEach((column, index) => {
    const longest = request.rows.reduce(
      (width, row) => Math.max(width, cellText(row[column.key]).length),
      column.label.length
    )
    sheet.getColumn(index + 1).width = Math.min(46, Math.max(11, longest + 3))
  })

  sheet.views = [{ state: 'frozen', ySplit: header.number }]

  const arrayBuffer = await workbook.xlsx.writeBuffer()
  return Buffer.from(arrayBuffer)
}

function escapeHtml(value: unknown): string {
  return cellText(value).replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!
  )
}

async function toPdf(request: ExportRequest): Promise<Buffer> {
  const headerCells = request.columns
    .map((column) => `<th class="${column.numeric ? 'num' : ''}">${escapeHtml(column.label)}</th>`)
    .join('')

  const bodyRows = request.rows
    .map(
      (row) =>
        `<tr>${request.columns
          .map((column) => {
            const value = row[column.key]
            const digits = column.integer ? 0 : 2
            const text = column.numeric
              ? Number(value || 0).toLocaleString('en-IN', {
                  minimumFractionDigits: digits,
                  maximumFractionDigits: digits
                })
              : escapeHtml(value)
            return `<td class="${column.numeric ? 'num' : ''}">${text}</td>`
          })
          .join('')}</tr>`
    )
    .join('')

  const totalsRow = request.totalKeys?.length
    ? `<tr class="totals">${request.columns
        .map((column, index) => {
          if (index === 0) return '<td>TOTAL</td>'
          if (!request.totalKeys!.includes(column.key))
            return `<td class="${column.numeric ? 'num' : ''}"></td>`
          const digits = column.integer ? 0 : 2
          return `<td class="num">${sumColumn(request.rows, column.key).toLocaleString('en-IN', {
            minimumFractionDigits: digits,
            maximumFractionDigits: digits
          })}</td>`
        })
        .join('')}</tr>`
    : ''

  const html = `<!doctype html>
<html><head><meta charset="utf-8" /><title>${escapeHtml(request.title)}</title><style>
  body { font-family: 'Segoe UI', Arial, sans-serif; margin: 0; padding: 26px; color: #1f2430; }
  h1 { font-size: 18px; margin: 0 0 2px; }
  .subtitle { font-size: 12px; color: #6b7280; margin: 0 0 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
  th { background: #7f0606; color: #fff; padding: 6px 7px; text-align: left; font-size: 9.5px;
       text-transform: uppercase; letter-spacing: 0.03em; }
  td { padding: 5px 7px; border-bottom: 1px solid #e5e7eb; }
  tr:nth-child(even) td { background: #f8fafc; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  tr.totals td { font-weight: 700; border-top: 2px solid #7f0606; background: #fff; }
</style></head>
<body>
  <h1>${escapeHtml(request.title)}</h1>
  ${request.subtitle ? `<p class="subtitle">${escapeHtml(request.subtitle)}</p>` : ''}
  <table>
    <thead><tr>${headerCells}</tr></thead>
    <tbody>${bodyRows}${totalsRow}</tbody>
  </table>
</body></html>`

  return renderPdfBuffer(html, { landscape: request.columns.length > 7 })
}

export async function buildExport(
  request: ExportRequest,
  format: ExportFormat
): Promise<Buffer> {
  if (format === 'csv') return toCsv(request)
  if (format === 'xlsx') return toXlsx(request)
  return toPdf(request)
}

export const EXPORT_EXTENSIONS: Record<ExportFormat, string> = {
  csv: 'csv',
  xlsx: 'xlsx',
  pdf: 'pdf'
}

export const EXPORT_FILTER_NAMES: Record<ExportFormat, string> = {
  csv: 'CSV (comma separated)',
  xlsx: 'Excel workbook',
  pdf: 'PDF document'
}
