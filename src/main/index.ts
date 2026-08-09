import { app, BrowserWindow, shell } from 'electron'
import { join } from 'path'
import { getWindowIconPath } from './services/logo'
import { getDb, closeDb } from './db/client'
import { registerAllIpcHandlers } from './ipc'
import { flushOutbox } from './services/sync'

const SYNC_INTERVAL_MS = 60_000

function createMainWindow(): void {
  const win = new BrowserWindow({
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

  win.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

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
