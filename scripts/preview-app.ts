/**
 * Boots the real application window off-screen and captures screenshots of
 * each page, so the UI can be checked without a display.
 *
 *   npm run build && npm run preview:app
 *
 * Writes data/screen-<page>.png. Reads the installed database when present so
 * the screenshots show real data.
 */
import { app, BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { quit } from './quit'

const PAGES = ['dashboard', 'invoices', 'reports', 'settings', 'invoices/new']

async function main(): Promise<void> {
  const installed = path.join(
    process.env.APPDATA ?? '',
    'jkr-billing-software',
    'jkr-billing.sqlite3'
  )
  const dev = path.join(process.cwd(), 'data', 'jkr-billing.sqlite3')
  process.env.JKR_DB_PATH = fs.existsSync(installed) ? installed : dev

  const { getDb } = await import('../src/main/db/client')
  const { registerAllIpcHandlers } = await import('../src/main/ipc')
  registerAllIpcHandlers(getDb())

  const win = new BrowserWindow({
    show: false,
    width: 1440,
    height: 900,
    webPreferences: {
      preload: path.join(process.cwd(), 'out', 'preload', 'index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      offscreen: true
    }
  })

  const indexHtml = path.join(process.cwd(), 'out', 'renderer', 'index.html')
  if (!fs.existsSync(indexHtml)) {
    console.error('Renderer build not found — run `npm run build` first.')
    quit(1)
    return
  }

  const outDir = path.join(process.cwd(), 'data')
  fs.mkdirSync(outDir, { recursive: true })

  for (const page of PAGES) {
    await win.loadFile(indexHtml, { hash: `/${page}` })
    // Let the page fetch its data over IPC and paint before capturing.
    await new Promise((resolve) => setTimeout(resolve, 1400))

    // On the invoice form, type into the customer search so the screenshot
    // shows the picker doing its job rather than an empty field.
    if (page === 'reports') {
      // Click through every tab so each is captured under the same period.
      for (const [index, name] of ['register', 'monthly', 'gst', 'hsn'].entries()) {
        await win.webContents.executeJavaScript(`
          (() => {
            const tabs = document.querySelectorAll('.segmented button');
            if (tabs[${index}]) tabs[${index}].click();
            return true;
          })()
        `)
        await new Promise((resolve) => setTimeout(resolve, 900))
        const shot = await win.webContents.capturePage()
        fs.writeFileSync(path.join(outDir, `report-${name}.png`), shot.toPNG())
        console.log('wrote', `report-${name}.png`)
      }
    }

    if (page.endsWith('/new')) {
      await win.webContents.executeJavaScript(`
        (() => {
          const input = document.querySelector('input[role="combobox"]');
          if (!input) return false;
          const setter = Object.getOwnPropertyDescriptor(
            window.HTMLInputElement.prototype, 'value'
          ).set;
          setter.call(input, 'mad');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.focus();
          return true;
        })()
      `)
      await new Promise((resolve) => setTimeout(resolve, 700))

      const searching = await win.webContents.capturePage()
      const searchFile = path.join(outDir, 'screen-customer-search.png')
      fs.writeFileSync(searchFile, searching.toPNG())
      console.log('wrote', searchFile)

      // Press Enter to accept the highlighted match, proving the address,
      // GSTIN and state actually flow through into the form.
      await win.webContents.executeJavaScript(`
        (() => {
          const input = document.querySelector('input[role="combobox"]');
          if (!input) return false;
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          return true;
        })()
      `)
      await new Promise((resolve) => setTimeout(resolve, 700))
    }

    const image = await win.webContents.capturePage()
    const file = path.join(outDir, `screen-${page.replace(/\//g, '-')}.png`)
    fs.writeFileSync(file, image.toPNG())
    console.log('wrote', file)
  }

  win.destroy()
  quit(0)
}

app.whenReady().then(() =>
  main().catch((error) => {
    console.error(error)
    quit(1)
  })
)
