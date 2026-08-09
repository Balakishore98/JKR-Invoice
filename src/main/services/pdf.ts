import { BrowserWindow } from 'electron'

async function withHtmlWindow<T>(
  html: string,
  show: boolean,
  fn: (win: BrowserWindow) => Promise<T>
): Promise<T> {
  const win = new BrowserWindow({
    show,
    width: 900,
    height: 1100,
    webPreferences: { sandbox: true }
  })
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
    return await fn(win)
  } finally {
    if (!win.isDestroyed()) win.destroy()
  }
}

export interface PdfOptions {
  /** Wide reports need landscape or the right-hand columns are cut off. */
  landscape?: boolean
}

export async function renderPdfBuffer(html: string, options: PdfOptions = {}): Promise<Buffer> {
  return withHtmlWindow(html, false, async (win) => {
    return win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      landscape: options.landscape ?? false,
      margins: { marginType: 'none' }
    })
  })
}

export async function printDocument(html: string): Promise<void> {
  await withHtmlWindow(html, true, (win) => {
    return new Promise<void>((resolvePrint) => {
      win.webContents.print({ printBackground: true, silent: false }, () => {
        resolvePrint()
      })
    })
  })
}
