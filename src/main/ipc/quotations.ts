import { BrowserWindow, dialog, ipcMain } from 'electron'
import type Database from 'better-sqlite3'
import type { DocStatus, LineItem } from '@shared/types'
import type { EmailInput, QuotationFormInput } from '@shared/api'
import { IPC } from '@shared/ipcChannels'
import {
  createQuotation,
  deleteQuotation,
  getQuotation,
  listQuotations,
  type QuotationFilters,
  markQuotationConverted,
  type NewQuotationData,
  type QuotationUpdateData,
  setQuotationStatus,
  updateQuotation
} from '../db/repositories/quotationsRepo'
import { createInvoice, type NewInvoiceData } from '../db/repositories/invoicesRepo'
import {
  getBrandImageDataUri,
  getGmailAppPasswordEnc,
  getSettings
} from '../db/repositories/settingsRepo'
import { calculateTax, round2 } from '../services/taxCalc'
import { amountToWords } from '../services/numberToWords'
import { consumeNextInvoiceNo, consumeNextQuotationNo } from '../services/numbering'
import { renderQuotationHtml } from '../services/documentTemplate'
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

function buildTaxedFields(db: Database.Database, input: QuotationFormInput) {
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
  return { items, tax, settings }
}

async function getQuotationPdfBuffer(db: Database.Database, id: number): Promise<Buffer> {
  const quotation = getQuotation(db, id)
  if (!quotation) throw new Error('Quotation not found')
  const settings = getSettings(db)
  return renderPdfBuffer(renderQuotationHtml(quotation, settings, brandImages(db)))
}

/** Brand images live in the database so they travel with backups. */
function brandImages(db: Database.Database) {
  return {
    logo: getBrandImageDataUri(db, 'logo'),
    signature: getBrandImageDataUri(db, 'signature'),
    upiQr: getBrandImageDataUri(db, 'upiQr')
  }
}

export function registerQuotationsHandlers(db: Database.Database): void {
  ipcMain.handle(IPC.quotationsList, (_event, filters: QuotationFilters = {}) =>
    listQuotations(db, filters)
  )
  ipcMain.handle(IPC.quotationsGet, (_event, id: number) => getQuotation(db, id))

  ipcMain.handle(IPC.quotationsCreate, (_event, input: QuotationFormInput) => {
    const { items, tax } = buildTaxedFields(db, input)
    const quotationNo = consumeNextQuotationNo(db)
    const data: NewQuotationData = {
      quotationNo,
      quotationDate: input.quotationDate,
      validUntil: input.validUntil,
      customerId: input.customerId,
      customerName: input.customerName,
      customerAddress: input.customerAddress,
      customerGstin: input.customerGstin,
      notes: input.notes,
      status: 'draft',
      items,
      ...tax
    }
    return createQuotation(db, data)
  })

  ipcMain.handle(
    IPC.quotationsUpdate,
    (_event, { id, input }: { id: number; input: QuotationFormInput }) => {
      const { items, tax } = buildTaxedFields(db, input)
      const data: QuotationUpdateData = {
        quotationDate: input.quotationDate,
        validUntil: input.validUntil,
        customerId: input.customerId,
        customerName: input.customerName,
        customerAddress: input.customerAddress,
        customerGstin: input.customerGstin,
        notes: input.notes,
        items,
        ...tax
      }
      return updateQuotation(db, id, data)
    }
  )

  ipcMain.handle(
    IPC.quotationsSetStatus,
    (_event, { id, status }: { id: number; status: DocStatus }) => setQuotationStatus(db, id, status)
  )

  ipcMain.handle(IPC.quotationsConvertToInvoice, (_event, id: number) => {
    const quotation = getQuotation(db, id)
    if (!quotation) throw new Error('Quotation not found')
    if (quotation.status === 'converted') throw new Error('Quotation already converted')

    const invoiceNo = consumeNextInvoiceNo(db)
    const amountInWords = amountToWords(quotation.netTotal)
    const invoiceData: NewInvoiceData = {
      invoiceNo,
      invoiceDate: new Date().toISOString().slice(0, 10),
      customerId: quotation.customerId,
      customerName: quotation.customerName,
      customerAddress: quotation.customerAddress,
      customerGstin: quotation.customerGstin,
      customerState: null,
      customerStateCode: null,
      poNumber: null,
      poDate: null,
      dcNumber: null,
      dcDate: null,
      amountInWords,
      status: 'issued',
      source: 'app',
      quotationId: quotation.id,
      notes: quotation.notes,
      items: quotation.items,
      subtotal: quotation.subtotal,
      discountAmount: quotation.discountAmount,
      taxableValue: quotation.taxableValue,
      cgstRate: quotation.cgstRate,
      cgstAmount: quotation.cgstAmount,
      sgstRate: quotation.sgstRate,
      sgstAmount: quotation.sgstAmount,
      igstRate: quotation.igstRate,
      igstAmount: quotation.igstAmount,
      freightCharges: quotation.freightCharges,
      roundOff: quotation.roundOff,
      netTotal: quotation.netTotal
    }
    const invoice = createInvoice(db, invoiceData)
    markQuotationConverted(db, id, invoice.id)
    return invoice
  })

  ipcMain.handle(IPC.quotationsDelete, (_event, id: number) => deleteQuotation(db, id))

  ipcMain.handle(IPC.quotationsPrint, async (_event, id: number) => {
    const quotation = getQuotation(db, id)
    if (!quotation) throw new Error('Quotation not found')
    const settings = getSettings(db)
    await printDocument(renderQuotationHtml(quotation, settings, brandImages(db)))
  })

  ipcMain.handle(IPC.quotationsSavePdf, async (event, id: number) => {
    const quotation = getQuotation(db, id)
    if (!quotation) throw new Error('Quotation not found')
    const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined
    const { canceled, filePath } = await dialog.showSaveDialog(parent as BrowserWindow, {
      title: 'Save Quotation PDF',
      defaultPath: `Quotation-${quotation.quotationNo}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    })
    if (canceled || !filePath) return null
    const buffer = await getQuotationPdfBuffer(db, id)
    const fs = await import('node:fs/promises')
    await fs.writeFile(filePath, buffer)
    return filePath
  })

  ipcMain.handle(
    IPC.quotationsEmail,
    async (
      _event,
      { id, to, subject, message }: EmailInput
    ) => {
      const settings = getSettings(db)
      const enc = getGmailAppPasswordEnc(db)
      if (!settings.gmailAddress || !enc) {
        return { ok: false, message: 'Configure your Gmail address and App Password in Settings first.' }
      }
      const quotation = getQuotation(db, id)
      if (!quotation) return { ok: false, message: 'Quotation not found.' }

      try {
        const buffer = await getQuotationPdfBuffer(db, id)
        const appPassword = decryptSecret(enc)
        await sendEmail({
          gmailAddress: settings.gmailAddress,
          appPassword,
          to,
          subject: subject || `Quotation ${quotation.quotationNo} from ${settings.name}`,
          text:
            message ||
            `Dear ${quotation.customerName},\n\nPlease find attached quotation ${quotation.quotationNo} dated ${quotation.quotationDate} for Rs. ${quotation.netTotal}.\n\nRegards,\n${settings.name}`,
          attachments: [{ filename: `Quotation-${quotation.quotationNo}.pdf`, content: buffer }]
        })
        setQuotationStatus(db, id, 'sent')
        return { ok: true, message: `Quotation emailed to ${to}.` }
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : 'Failed to send email.' }
      }
    }
  )
}
