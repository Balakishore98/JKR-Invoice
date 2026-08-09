import { BrowserWindow, dialog, ipcMain } from 'electron'
import type Database from 'better-sqlite3'
import { IPC } from '@shared/ipcChannels'
import {
  customerLedger,
  dashboardSummary,
  gstSummary,
  hsnSummary,
  monthlySalesRegister,
  outstandingInvoices
} from '../db/repositories/reportsRepo'

function toCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return ''
  const headers = Object.keys(rows[0])
  const escapeCell = (value: unknown): string => {
    const str = value === null || value === undefined ? '' : String(value)
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str
  }
  const lines = [headers.join(',')]
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCell(row[h])).join(','))
  }
  return lines.join('\n')
}

export function registerReportsHandlers(db: Database.Database): void {
  ipcMain.handle(IPC.reportsDashboard, () => dashboardSummary(db))
  ipcMain.handle(IPC.reportsMonthlySales, (_event, year: number) => monthlySalesRegister(db, year))
  ipcMain.handle(IPC.reportsGstSummary, (_event, year: number) => gstSummary(db, year))
  ipcMain.handle(
    IPC.reportsHsnSummary,
    (_event, { fromDate, toDate }: { fromDate: string; toDate: string }) =>
      hsnSummary(db, fromDate, toDate)
  )
  ipcMain.handle(IPC.reportsCustomerLedger, (_event, customerId: number) =>
    customerLedger(db, customerId)
  )
  ipcMain.handle(IPC.reportsOutstanding, () => outstandingInvoices(db))

  ipcMain.handle(IPC.reportsExportSalesRegisterCsv, async (event, year: number) => {
    const rows = monthlySalesRegister(db, year)
    const csv = toCsv(rows as unknown as Record<string, unknown>[])
    const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined
    const { canceled, filePath } = await dialog.showSaveDialog(parent as BrowserWindow, {
      title: 'Export Sales Register',
      defaultPath: `Sales-Register-${year}.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }]
    })
    if (canceled || !filePath) return null
    const fs = await import('node:fs/promises')
    await fs.writeFile(filePath, csv, 'utf-8')
    return filePath
  })
}
