/**
 * Renders a real invoice to PNG (and PDF) so the printed layout can be checked
 * without installing the app.
 *
 *   npm run preview            # newest invoice
 *   npm run preview -- 6193    # a specific invoice number
 *
 * Writes data/preview-invoice.png and data/preview-invoice.pdf.
 */
import { app, BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { quit } from './quit'

async function main(): Promise<void> {
  // Prefer the installed app's database so the preview shows real data.
  const installed = path.join(
    process.env.APPDATA ?? '',
    'jkr-billing-software',
    'jkr-billing.sqlite3'
  )
  const dev = path.join(process.cwd(), 'data', 'jkr-billing.sqlite3')
  process.env.JKR_DB_PATH = fs.existsSync(installed) ? installed : dev

  const { getDb } = await import('../src/main/db/client')
  const { getInvoice, getInvoiceByNo, listInvoices } = await import(
    '../src/main/db/repositories/invoicesRepo'
  )
  const { getSettings, getBrandImageDataUri } = await import(
    '../src/main/db/repositories/settingsRepo'
  )
  const { renderInvoiceHtml } = await import('../src/main/services/documentTemplate')

  const db = getDb()
  const wanted = process.argv.find((arg) => /^\d{3,}$/.test(arg))

  const invoice = wanted
    ? getInvoiceByNo(db, Number(wanted))
    : (() => {
        const newest = listInvoices(db, { limit: 1 })[0]
        return newest ? getInvoice(db, newest.id) : null
      })()

  if (!invoice) {
    console.log(`No invoice found${wanted ? ` with number ${wanted}` : ''}.`)
    quit(1)
    return
  }

  console.log(
    `Previewing #${invoice.invoiceNo} — ${invoice.customerName} — Rs. ${invoice.netTotal}` +
      ` (${invoice.items.length} line items)`
  )

  // Same images the app uses, so the preview shows the real signature and QR.
  const html = renderInvoiceHtml(invoice, getSettings(db), {
    logo: getBrandImageDataUri(db, 'logo'),
    signature: getBrandImageDataUri(db, 'signature'),
    upiQr: getBrandImageDataUri(db, 'upiQr')
  })

  const win = new BrowserWindow({
    show: false,
    width: 900,
    height: 1280,
    webPreferences: { sandbox: true, offscreen: true }
  })
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  // Give the inlined logo a moment to decode before capturing.
  await new Promise((resolve) => setTimeout(resolve, 600))

  const outDir = path.join(process.cwd(), 'data')
  fs.mkdirSync(outDir, { recursive: true })

  // A preview file that is currently open in a viewer is locked on Windows.
  // That should warn, not abort the whole preview.
  const writeOrWarn = (file: string, data: Buffer): void => {
    try {
      fs.writeFileSync(file, data)
      console.log('wrote', file)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
        console.warn(`could not write ${file} — close it if it is open in a viewer`)
      } else {
        throw error
      }
    }
  }

  const image = await win.webContents.capturePage()
  writeOrWarn(path.join(outDir, 'preview-invoice.png'), image.toPNG())

  const pdf = await win.webContents.printToPDF({
    printBackground: true,
    pageSize: 'A4',
    margins: { marginType: 'none' }
  })
  writeOrWarn(path.join(outDir, 'preview-invoice.pdf'), pdf)
  console.log('logo embedded:', html.includes('data:image/png;base64,'))

  win.destroy()
  quit(0)
}

app.whenReady().then(() =>
  main().catch((error) => {
    console.error(error)
    quit(1)
  })
)
