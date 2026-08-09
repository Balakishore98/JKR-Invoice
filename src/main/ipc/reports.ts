import { BrowserWindow, dialog, ipcMain } from 'electron'
import fs from 'node:fs/promises'
import type Database from 'better-sqlite3'
import { IPC } from '@shared/ipcChannels'
import type { ReportExportRequest } from '@shared/api'
import {
  customerLedger,
  dashboardSummary,
  gstSummary,
  hsnSummary,
  invoiceRegister,
  monthlySalesRegister,
  outstandingInvoices
} from '../db/repositories/reportsRepo'
import {
  buildExport,
  EXPORT_EXTENSIONS,
  EXPORT_FILTER_NAMES,
  type ExportFormat
} from '../services/exporters'

export function registerReportsHandlers(db: Database.Database): void {
  ipcMain.handle(IPC.reportsDashboard, () => dashboardSummary(db))
  ipcMain.handle(
    IPC.reportsMonthlySales,
    (_event, { fromDate, toDate }: { fromDate: string; toDate: string }) =>
      monthlySalesRegister(db, fromDate, toDate)
  )
  ipcMain.handle(
    IPC.reportsGstSummary,
    (_event, { fromDate, toDate }: { fromDate: string; toDate: string }) =>
      gstSummary(db, fromDate, toDate)
  )
  ipcMain.handle(
    IPC.reportsHsnSummary,
    (_event, { fromDate, toDate }: { fromDate: string; toDate: string }) =>
      hsnSummary(db, fromDate, toDate)
  )
  ipcMain.handle(
    IPC.reportsInvoiceRegister,
    (_event, { fromDate, toDate }: { fromDate: string; toDate: string }) =>
      invoiceRegister(db, fromDate, toDate)
  )
  ipcMain.handle(IPC.reportsCustomerLedger, (_event, customerId: number) =>
    customerLedger(db, customerId)
  )
  ipcMain.handle(IPC.reportsOutstanding, () => outstandingInvoices(db))

  /**
   * The renderer already has the rows on screen, so it sends them back to be
   * written. That keeps what is exported identical to what was reviewed,
   * rather than re-running a query that could drift from the visible table.
   */
  ipcMain.handle(
    IPC.reportsExport,
    async (event, { request, format, suggestedName }: ReportExportRequest) => {
      const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined
      const extension = EXPORT_EXTENSIONS[format as ExportFormat]

      const { canceled, filePath } = await dialog.showSaveDialog(parent as BrowserWindow, {
        title: `Export ${request.title}`,
        defaultPath: `${suggestedName}.${extension}`,
        filters: [
          { name: EXPORT_FILTER_NAMES[format as ExportFormat], extensions: [extension] }
        ]
      })
      if (canceled || !filePath) return null

      const buffer = await buildExport(request, format as ExportFormat)
      await fs.writeFile(filePath, buffer)
      return filePath
    }
  )
}
