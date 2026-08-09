import { BrowserWindow, dialog, ipcMain } from 'electron'
import type Database from 'better-sqlite3'
import type { DocStatus, LineItem } from '@shared/types'
import type { EmailInput, InvoiceFormInput } from '@shared/api'
import { IPC } from '@shared/ipcChannels'
import {
  createInvoice,
  deleteInvoice,
  getInvoice,
  type InvoiceFilters,
  type InvoiceUpdateData,
  listInvoices,
  setInvoiceEmailSent,
  setInvoiceStatus,
  updateInvoice,
  type NewInvoiceData
} from '../db/repositories/invoicesRepo'
import {
  getBrandImageDataUri,
  getGmailAppPasswordEnc,
  getSettings
} from '../db/repositories/settingsRepo'
import { calculateTax, round2 } from '../services/taxCalc'
import { amountToWords } from '../services/numberToWords'
import { consumeNextInvoiceNo } from '../services/numbering'
import { renderInvoiceHtml } from '../services/documentTemplate'
import { printDocument, renderPdfBuffer } from '../services/pdf'
import { decryptSecret } from '../services/secrets'
import { sendEmail } from '../services/email'

function normalizeItems(items: LineItem[]): LineItem[] {
  return items.map((item, index) => ({
    ...item,
    siNo: index + 1,
    amount: round2(item.qty * item.rate)
  }))
}

function buildTaxedFields(db: Database.Database, input: InvoiceFormInput) {
  const settings = getSettings(db)
  const items = normalizeItems(input.items)
  const tax = calculateTax({
    items,
    freightCharges: input.freightCharges || 0,
    discountAmount: input.discountAmount || 0,
    gstRate: input.gstRate ?? settings.defaultGstRate,
    companyStateCode: settings.stateCode,
    customerStateCode: input.customerStateCode
  })
  const amountInWords = amountToWords(tax.netTotal)
  return { items, tax, amountInWords, settings }
}

async function getInvoicePdfBuffer(db: Database.Database, id: number): Promise<Buffer> {
  const invoice = getInvoice(db, id)
  if (!invoice) throw new Error('Invoice not found')
  const settings = getSettings(db)
  const html = renderInvoiceHtml(invoice, settings, brandImages(db))
  return renderPdfBuffer(html)
}

/** Brand images live in the database so they travel with backups. */
function brandImages(db: Database.Database) {
  return {
    logo: getBrandImageDataUri(db, 'logo'),
    signature: getBrandImageDataUri(db, 'signature'),
    upiQr: getBrandImageDataUri(db, 'upiQr')
  }
}

export function registerInvoicesHandlers(db: Database.Database): void {
  ipcMain.handle(IPC.invoicesList, (_event, filters: InvoiceFilters = {}) =>
    listInvoices(db, filters)
  )

  ipcMain.handle(IPC.invoicesGet, (_event, id: number) => getInvoice(db, id))

  ipcMain.handle(IPC.invoicesCreate, (_event, input: InvoiceFormInput) => {
    const { items, tax, amountInWords } = buildTaxedFields(db, input)
    const invoiceNo = consumeNextInvoiceNo(db)
    const data: NewInvoiceData = {
      invoiceNo,
      invoiceDate: input.invoiceDate,
      customerId: input.customerId,
      customerName: input.customerName,
      customerAddress: input.customerAddress,
      customerGstin: input.customerGstin,
      customerState: input.customerState,
      customerStateCode: input.customerStateCode,
      poNumber: input.poNumber,
      poDate: input.poDate,
      dcNumber: input.dcNumber,
      dcDate: input.dcDate,
      amountInWords,
      status: input.status ?? 'issued',
      source: 'app',
      quotationId: input.quotationId ?? null,
      notes: input.notes,
      items,
      ...tax
    }
    return createInvoice(db, data)
  })

  ipcMain.handle(
    IPC.invoicesUpdate,
    (_event, { id, input }: { id: number; input: InvoiceFormInput }) => {
      const { items, tax, amountInWords } = buildTaxedFields(db, input)
      const data: InvoiceUpdateData = {
        invoiceDate: input.invoiceDate,
        customerId: input.customerId,
        customerName: input.customerName,
        customerAddress: input.customerAddress,
        customerGstin: input.customerGstin,
        customerState: input.customerState,
        customerStateCode: input.customerStateCode,
        poNumber: input.poNumber,
        poDate: input.poDate,
        dcNumber: input.dcNumber,
        dcDate: input.dcDate,
        amountInWords,
        notes: input.notes,
        items,
        ...tax
      }
      return updateInvoice(db, id, data)
    }
  )

  ipcMain.handle(
    IPC.invoicesSetStatus,
    (_event, { id, status }: { id: number; status: DocStatus }) => setInvoiceStatus(db, id, status)
  )

  ipcMain.handle(IPC.invoicesDelete, (_event, id: number) => deleteInvoice(db, id))

  ipcMain.handle(IPC.invoicesPrint, async (_event, id: number) => {
    const invoice = getInvoice(db, id)
    if (!invoice) throw new Error('Invoice not found')
    const settings = getSettings(db)
    await printDocument(renderInvoiceHtml(invoice, settings, brandImages(db)))
  })

  ipcMain.handle(IPC.invoicesSavePdf, async (event, id: number) => {
    const invoice = getInvoice(db, id)
    if (!invoice) throw new Error('Invoice not found')
    const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined
    const { canceled, filePath } = await dialog.showSaveDialog(parent as BrowserWindow, {
      title: 'Save Invoice PDF',
      defaultPath: `Invoice-${invoice.invoiceNo}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    })
    if (canceled || !filePath) return null
    const buffer = await getInvoicePdfBuffer(db, id)
    const fs = await import('node:fs/promises')
    await fs.writeFile(filePath, buffer)
    return filePath
  })

  ipcMain.handle(
    IPC.invoicesEmail,
    async (_event, { id, to, subject, message }: EmailInput) => {
      const settings = getSettings(db)
      const enc = getGmailAppPasswordEnc(db)
      if (!settings.gmailAddress || !enc) {
        return { ok: false, message: 'Configure your Gmail address and App Password in Settings first.' }
      }
      const invoice = getInvoice(db, id)
      if (!invoice) return { ok: false, message: 'Invoice not found.' }

      try {
        const buffer = await getInvoicePdfBuffer(db, id)
        const appPassword = decryptSecret(enc)
        await sendEmail({
          gmailAddress: settings.gmailAddress,
          appPassword,
          to,
          subject: subject || `Invoice #${invoice.invoiceNo} from ${settings.name}`,
          text:
            message ||
            `Dear ${invoice.customerName},\n\nPlease find attached invoice #${invoice.invoiceNo} dated ${invoice.invoiceDate} for Rs. ${invoice.netTotal}.\n\nRegards,\n${settings.name}`,
          attachments: [{ filename: `Invoice-${invoice.invoiceNo}.pdf`, content: buffer }]
        })
        setInvoiceEmailSent(db, id)
        return { ok: true, message: `Invoice emailed to ${to}.` }
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : 'Failed to send email.' }
      }
    }
  )
}
