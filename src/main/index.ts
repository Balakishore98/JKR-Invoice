import { app, BrowserWindow, shell } from 'electron'
import { join } from 'path'
import { getWindowIconPath } from './services/logo'
import { getDb, closeDb } from './db/client'
import { getSettings } from './db/repositories/settingsRepo'
import { registerAllIpcHandlers } from './ipc'
import { flushOutbox } from './services/sync'
import { initUpdater, scheduleStartupCheck } from './services/updater'

const SYNC_INTERVAL_MS = 60_000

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

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    closeDb()
    app.quit()
  }
})
