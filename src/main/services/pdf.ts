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

export async function renderPdfBuffer(html: string): Promise<Buffer> {
  return withHtmlWindow(html, false, async (win) => {
    return win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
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
