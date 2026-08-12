import { app, BrowserWindow, shell } from 'electron'
import { join } from 'path'
import { getWindowIconPath } from './services/logo'
import { getDb, closeDb } from './db/client'
import { getSettings } from './db/repositories/settingsRepo'
import { registerAllIpcHandlers } from './ipc'
import { flushOutbox } from './services/sync'
import { initUpdater, scheduleStartupCheck } from './services/updater'
import { runBackup } from './ipc/backup'
import { runExcelImport } from './ipc/excelImport'

const SYNC_INTERVAL_MS = 60_000
const BACKUP_INTERVAL_MS = 6 * 60 * 60 * 1000
const BACKUP_MIN_GAP_MS = 60 * 60 * 1000
const EXCEL_IMPORT_INTERVAL_MS = 30 * 60 * 1000

function createMainWindow(): void {
  // The window title follows the company name in Settings, so renaming the
  // business renames the application everywhere the user sees it.
  const companyName = (() => {
    try {
      return getSettings(getDb()).name
    } catch {
      return 'JKR Engineering'
    }
  })()

  const win = new BrowserWindow({
    title: `${companyName} - Billing`,
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    icon: getWindowIconPath(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  win.once('ready-to-show', () => win.show())

  initUpdater(win)
  scheduleStartupCheck()

  win.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // Electron would otherwise let the page's <title> override the window title.
  win.on('page-title-updated', (event) => event.preventDefault())

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  const db = getDb()
  registerAllIpcHandlers(db)

  createMainWindow()

  setInterval(() => {
    flushOutbox(db).catch(() => {
      // Sync failures are surfaced via the sync:status IPC channel; the
      // background timer just needs to keep retrying, not crash the app.
    })
  }, SYNC_INTERVAL_MS)

  // A backup shortly after launch means a machine that is only ever turned on
  // briefly still gets one, and then periodically while it stays open.
  const backupIfDue = (): void => {
    try {
      const settings = getSettings(db)
      if (!settings.autoBackup) return
      const last = settings.lastBackupAt ? Date.parse(settings.lastBackupAt) : 0
      if (Date.now() - last < BACKUP_MIN_GAP_MS) return
      runBackup(db)
    } catch {
      // A failing backup must never stop the user from invoicing. The Settings
      // screen shows when the last successful one was taken.
    }
  }
  setTimeout(backupIfDue, 20_000)
  setInterval(backupIfDue, BACKUP_INTERVAL_MS)

  // While the changeover lasts, staff still bill in Excel from other PCs. The
  // scan pulls in anything new so this machine's reports do not quietly fall
  // behind what was actually invoiced.
  //
  // Deliberately after the window is up and never awaited: reading a few
  // hundred workbooks off a synced folder takes seconds, and nobody should
  // wait on it to see the dashboard. It only ever adds invoices the database
  // does not have, so a scan that overlaps with normal use is harmless.
  const importIfEnabled = (): void => {
    try {
      if (!getSettings(db).excelAutoImport) return
      runExcelImport(db).catch(() => {
        // runExcelImport already swallows its own errors; this guards the
        // promise itself so a rejection cannot take the process down.
      })
    } catch {
      // Settings unreadable — nothing to do until the next tick.
    }
  }
  setTimeout(importIfEnabled, 8_000)
  setInterval(importIfEnabled, EXCEL_IMPORT_INTERVAL_MS)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    // One last snapshot on the way out, so the newest invoices of the day are
    // captured even if the machine is switched off straight after.
    try {
      const db = getDb()
      if (getSettings(db).autoBackup) runBackup(db)
    } catch {
      // Never block shutdown on a backup.
    }
    closeDb()
    app.quit()
  }
})
