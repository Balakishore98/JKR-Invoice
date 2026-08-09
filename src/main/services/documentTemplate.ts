import type { CompanySettings, Invoice, LineItem, Quotation, TaxBreakup } from '@shared/types'
import type { BrandImages } from '@shared/types'
import { getLogoDataUri } from './logo'

function esc(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ''
  return String(value).replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!
  )
}

function formatCurrency(value: number): string {
  return value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return esc(iso)
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

const BASE_STYLES = `
  * { box-sizing: border-box; }
  body {
    font-family: 'Segoe UI', -apple-system, Arial, sans-serif;
    color: #1f2430;
    margin: 0;
    padding: 32px;
    font-size: 13px;
    line-height: 1.5;
  }
  .sheet { max-width: 820px; margin: 0 auto; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #7f0606; padding-bottom: 16px; margin-bottom: 20px; }
  .brand { display: flex; gap: 14px; align-items: flex-start; }
  .brand img { width: 74px; height: auto; flex-shrink: 0; }
  .company-name { font-size: 22px; font-weight: 700; color: #111827; margin: 0; }
  .company-tagline { font-size: 12px; color: #6b7280; margin: 2px 0 8px; }
  .company-meta { font-size: 12px; color: #374151; }
  .doc-title { font-size: 24px; font-weight: 700; color: #7f0606; text-align: right; margin: 0 0 8px; letter-spacing: 1px; }
  .doc-meta { font-size: 12px; text-align: right; }
  .doc-meta table { margin-left: auto; border-collapse: collapse; }
  .doc-meta td { padding: 2px 0 2px 12px; }
  .doc-meta td.label { color: #6b7280; text-align: right; }
  .doc-meta td.value { font-weight: 600; text-align: right; }
  .parties { display: flex; justify-content: space-between; gap: 24px; margin-bottom: 20px; }
  .party-box { flex: 1; background: #f8fafc; border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px 14px; }
  .party-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: #6b7280; font-weight: 700; margin-bottom: 4px; }
  .party-name { font-weight: 700; font-size: 14px; margin-bottom: 2px; }
  .ref-row { display: flex; gap: 24px; margin-bottom: 16px; font-size: 12px; }
  .ref-row div { flex: 1; }
  .ref-row .label { color: #6b7280; }
  table.items { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
  table.items th { background: #7f0606; color: #fff; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; padding: 8px 10px; text-align: left; }
  table.items td { padding: 7px 10px; border-bottom: 1px solid #e5e7eb; font-size: 12.5px; }
  table.items tr:nth-child(even) td { background: #f8fafc; }
  table.items th.num, table.items td.num { text-align: right; }
  .totals-wrap { display: flex; justify-content: flex-end; margin-bottom: 20px; }
  table.totals { border-collapse: collapse; width: 320px; }
  table.totals td { padding: 5px 4px; font-size: 12.5px; }
  table.totals td.label { color: #4b5563; }
  table.totals td.value { text-align: right; font-variant-numeric: tabular-nums; }
  table.totals tr.net td { border-top: 2px solid #7f0606; font-weight: 700; font-size: 14px; padding-top: 8px; }
  .words { font-size: 12.5px; margin-bottom: 20px; padding: 10px 14px; background: #f8fafc; border-left: 3px solid #7f0606; border-radius: 4px; }
  .footer { display: flex; justify-content: space-between; gap: 24px; margin-top: 28px; }
  .bank-box { font-size: 11.5px; color: #374151; }
  .bank-box .party-label { margin-bottom: 6px; }
  .signature { text-align: center; font-size: 12px; }
  .signature .line { margin-top: 6px; border-top: 1px solid #9ca3af; padding-top: 6px; }
  .signature img { display: block; height: 56px; margin: 6px auto 0; object-fit: contain; }
  .signature .spacer { height: 48px; }
  .upi-box { text-align: center; font-size: 11px; color: #374151; }
  .upi-box img { display: block; width: 122px; height: 122px; object-fit: contain; margin: 4px auto; }
  .upi-box .upi-id { font-size: 10.5px; word-break: break-all; max-width: 150px; margin: 0 auto; }
  .terms { font-size: 11px; color: #6b7280; margin-top: 4px; max-width: 320px; }
  .receiver { font-size: 11.5px; color: #374151; margin-top: 26px; }
  .receiver .line { margin-top: 26px; border-top: 1px solid #9ca3af; padding-top: 5px; width: 220px; }
  .fine-print { margin-top: 20px; font-size: 10.5px; color: #9ca3af; text-align: center; }
`

function itemsTableRows(items: LineItem[]): string {
  return items
    .map(
      (item) => `
      <tr>
        <td class="num">${item.siNo}</td>
        <td>${esc(item.description)}</td>
        <td>${esc(item.hsnCode)}</td>
        <td class="num">${item.qty}</td>
        <td>${esc(item.unit)}</td>
        <td class="num">${formatCurrency(item.rate)}</td>
        <td class="num">${formatCurrency(item.amount)}</td>
      </tr>`
    )
    .join('')
}

function itemsTable(items: LineItem[]): string {
  return `
    <table class="items">
      <thead>
        <tr>
          <th class="num">#</th>
          <th>Description</th>
          <th>HSN</th>
          <th class="num">Qty</th>
          <th>Unit</th>
          <th class="num">Rate</th>
          <th class="num">Amount</th>
        </tr>
      </thead>
      <tbody>${itemsTableRows(items)}</tbody>
    </table>`
}

type TotalsInput = TaxBreakup

/**
 * Freight is listed before the taxable subtotal because GST is charged on
 * goods + freight, matching JKR's existing invoice format.
 */
function totalsTable(t: TotalsInput): string {
  const rows: string[] = []

  if (t.freightCharges) {
    rows.push(
      `<tr><td class="label">Goods Value</td><td class="value">${formatCurrency(t.subtotal)}</td></tr>`,
      `<tr><td class="label">Add: Freight Charges</td><td class="value">${formatCurrency(t.freightCharges)}</td></tr>`
    )
  }
  rows.push(
    `<tr><td class="label">Taxable Value</td><td class="value">${formatCurrency(t.taxableValue)}</td></tr>`
  )

  if (t.cgstAmount > 0 || t.sgstAmount > 0) {
    rows.push(
      `<tr><td class="label">CGST @ ${t.cgstRate}%</td><td class="value">${formatCurrency(t.cgstAmount)}</td></tr>`,
      `<tr><td class="label">SGST @ ${t.sgstRate}%</td><td class="value">${formatCurrency(t.sgstAmount)}</td></tr>`
    )
  }
  if (t.igstAmount > 0) {
    rows.push(
      `<tr><td class="label">IGST @ ${t.igstRate}%</td><td class="value">${formatCurrency(t.igstAmount)}</td></tr>`
    )
  }
  if (t.roundOff) {
    rows.push(
      `<tr><td class="label">Round Off</td><td class="value">${formatCurrency(t.roundOff)}</td></tr>`
    )
  }
  rows.push(
    `<tr class="net"><td class="label">Net Total</td><td class="value">Rs. ${formatCurrency(t.netTotal)}</td></tr>`
  )
  return `<table class="totals">${rows.join('')}</table>`
}

function companyHeader(
  settings: CompanySettings,
  docTitle: string,
  metaRows: string,
  uploadedLogo: string | null
): string {
  // An uploaded logo wins; otherwise fall back to the one bundled with the app.
  const logo = uploadedLogo ?? getLogoDataUri()
  return `
    <div class="header">
      <div class="brand">
        ${logo ? `<img src="${logo}" alt="" />` : ''}
        <div>
        <p class="company-name">${esc(settings.name)}</p>
        ${settings.tagline ? `<p class="company-tagline">${esc(settings.tagline)}</p>` : ''}
        <div class="company-meta">
          ${esc(settings.addressLine1)}${settings.addressLine2 ? ', ' + esc(settings.addressLine2) : ''}<br/>
          ${esc(settings.city)}${settings.pincode ? ' - ' + esc(settings.pincode) : ''}, ${esc(settings.state)}<br/>
          ${settings.gstin ? `GSTIN: ${esc(settings.gstin)} &nbsp; ` : ''}${settings.pan ? `PAN: ${esc(settings.pan)}` : ''}<br/>
          ${settings.phone ? `Ph: ${esc(settings.phone)} &nbsp; ` : ''}${settings.email ? `Email: ${esc(settings.email)}` : ''}
        </div>
        </div>
      </div>
      <div>
        <p class="doc-title">${esc(docTitle)}</p>
        <div class="doc-meta"><table>${metaRows}</table></div>
      </div>
    </div>`
}

function bankAndSignature(
  settings: CompanySettings,
  images: BrandImages,
  showTerms = true
): string {
  const showUpi = settings.showUpiOnInvoice && (images.upiQr || settings.upiId)
  return `
    <div class="footer">
      <div class="bank-box">
        <div class="party-label">Bank Details (NEFT / RTGS)</div>
        Bank: ${esc(settings.bankName)}<br/>
        A/c No.: ${esc(settings.bankAccountNo)}<br/>
        IFSC: ${esc(settings.bankIfsc)}
        ${
          showTerms
            ? `<p class="terms">We reserve the right to charge overdue interest at the prevailing rate for delayed payments.</p>`
            : ''
        }
        ${showTerms ? `<div class="receiver"><div class="line">Receiver's Signature</div></div>` : ''}
      </div>
      ${
        showUpi
          ? `<div class="upi-box">
               <div class="party-label">Pay by UPI</div>
               ${images.upiQr ? `<img src="${images.upiQr}" alt="UPI QR code" />` : ''}
               ${settings.upiId ? `<div class="upi-id">${esc(settings.upiId)}</div>` : ''}
             </div>`
          : ''
      }
      <div class="signature">
        For ${esc(settings.name)}
        ${
          images.signature
            ? `<img src="${images.signature}" alt="" />`
            : '<div class="spacer"></div>'
        }
        <div class="line">Authorised Signatory</div>
      </div>
    </div>`
}

export function renderInvoiceHtml(
  invoice: Invoice,
  settings: CompanySettings,
  images: BrandImages = { logo: null, signature: null, upiQr: null }
): string {
  const metaRows = `
    <tr><td class="label">Invoice No.</td><td class="value">${esc(settings.invoicePrefix)}${invoice.invoiceNo}</td></tr>
    <tr><td class="label">Date</td><td class="value">${formatDate(invoice.invoiceDate)}</td></tr>
    ${invoice.poNumber ? `<tr><td class="label">P.O. No.</td><td class="value">${esc(invoice.poNumber)}</td></tr>` : ''}
    ${invoice.poDate ? `<tr><td class="label">P.O. Date</td><td class="value">${formatDate(invoice.poDate)}</td></tr>` : ''}
    ${invoice.dcNumber ? `<tr><td class="label">D.C. No.</td><td class="value">${esc(invoice.dcNumber)}</td></tr>` : ''}
  `

  return `<!doctype html>
<html>
<head><meta charset="utf-8" /><title>Invoice ${esc(invoice.invoiceNo)}</title><style>${BASE_STYLES}</style></head>
<body>
  <div class="sheet">
    ${companyHeader(settings, 'TAX INVOICE', metaRows, images.logo)}
    <div class="parties">
      <div class="party-box">
        <div class="party-label">Bill To</div>
        <div class="party-name">${esc(invoice.customerName)}</div>
        ${invoice.customerAddress ? `${esc(invoice.customerAddress).replace(/\n/g, '<br/>')}<br/>` : ''}
        ${invoice.customerGstin ? `GSTIN: ${esc(invoice.customerGstin)}` : ''}
      </div>
    </div>
    ${itemsTable(invoice.items)}
    <div class="totals-wrap">${totalsTable(invoice)}</div>
    <div class="words"><strong>Amount in Words:</strong> ${esc(invoice.amountInWords)}</div>
    ${bankAndSignature(settings, images)}
  </div>
</body>
</html>`
}

export function renderQuotationHtml(
  quotation: Quotation,
  settings: CompanySettings,
  images: BrandImages = { logo: null, signature: null, upiQr: null }
): string {
  const metaRows = `
    <tr><td class="label">Quotation No.</td><td class="value">${esc(quotation.quotationNo)}</td></tr>
    <tr><td class="label">Date</td><td class="value">${formatDate(quotation.quotationDate)}</td></tr>
    ${quotation.validUntil ? `<tr><td class="label">Valid Until</td><td class="value">${formatDate(quotation.validUntil)}</td></tr>` : ''}
  `

  return `<!doctype html>
<html>
<head><meta charset="utf-8" /><title>Quotation ${esc(quotation.quotationNo)}</title><style>${BASE_STYLES}</style></head>
<body>
  <div class="sheet">
    ${companyHeader(settings, 'QUOTATION', metaRows, images.logo)}
    <div class="parties">
      <div class="party-box">
        <div class="party-label">To</div>
        <div class="party-name">${esc(quotation.customerName)}</div>
        ${quotation.customerAddress ? `${esc(quotation.customerAddress).replace(/\n/g, '<br/>')}<br/>` : ''}
        ${quotation.customerGstin ? `GSTIN: ${esc(quotation.customerGstin)}` : ''}
      </div>
    </div>
    ${itemsTable(quotation.items)}
    <div class="totals-wrap">${totalsTable(quotation)}</div>
    ${quotation.notes ? `<div class="words"><strong>Notes:</strong> ${esc(quotation.notes).replace(/\n/g, '<br/>')}</div>` : ''}
    ${bankAndSignature(settings, images, false)}
  </div>
</body>
</html>`
}
