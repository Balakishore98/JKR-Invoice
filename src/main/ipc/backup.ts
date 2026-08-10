import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import type Database from 'better-sqlite3'
import type { BackupStatus } from '@shared/types'
import { IPC } from '@shared/ipcChannels'
import { getSettings, setLastBackupAt, updateSettings } from '../db/repositories/settingsRepo'
import {
  createBackup,
  defaultBackupFolder,
  inspectBackup,
  listBackups,
  restoreBackup
} from '../services/backup'
import { closeDb } from '../db/client'

export function resolveFolder(db: Database.Database): string {
  return getSettings(db).backupFolder || defaultBackupFolder()
}

export function runBackup(db: Database.Database): ReturnType<typeof createBackup> {
  const result = createBackup(db, resolveFolder(db))
  setLastBackupAt(db, new Date().toISOString())
  return result
}

export function registerBackupHandlers(db: Database.Database): void {
  ipcMain.handle(IPC.backupStatus, (): BackupStatus => {
    const settings = getSettings(db)
    const folder = resolveFolder(db)
    return {
      folder,
      autoBackup: settings.autoBackup,
      lastBackupAt: settings.lastBackupAt,
      backups: listBackups(folder),
      liveInvoiceCount: (db.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c,
      liveCustomerCount: (db.prepare('SELECT COUNT(*) c FROM customers').get() as { c: number }).c
    }
  })

  ipcMain.handle(IPC.backupChooseFolder, async (event) => {
    const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined
    const { canceled, filePaths } = await dialog.showOpenDialog(parent as BrowserWindow, {
      title: 'Choose a backup folder',
      message: 'Pick a folder inside OneDrive, Google Drive or Dropbox for off-site copies',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: resolveFolder(db)
    })
    if (canceled || filePaths.length === 0) return null
    updateSettings(db, { backupFolder: filePaths[0]! })
    return filePaths[0]!
  })

  ipcMain.handle(IPC.backupNow, () => runBackup(db))

  ipcMain.handle(IPC.backupInspect, async (event) => {
    const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined
    const { canceled, filePaths } = await dialog.showOpenDialog(parent as BrowserWindow, {
      title: 'Choose a backup to restore',
      properties: ['openFile'],
      defaultPath: resolveFolder(db),
      filters: [{ name: 'JKR backup', extensions: ['sqlite3'] }]
    })
    if (canceled || filePaths.length === 0) return { ok: false, message: 'Cancelled.' }
    const check = inspectBackup(filePaths[0]!)
    return { ...check, file: filePaths[0]! }
  })

  ipcMain.handle(IPC.backupRestore, (_event, file: string) => {
    // Take a snapshot of the current data first, so restoring the wrong file
    // is still recoverable, then close the database before it is overwritten.
    try {
      runBackup(db)
    } catch {
      // A failing pre-backup must not block a restore from a known-good file.
    }
    closeDb()
    restoreBackup(file)

    // The database is open at startup, so the app must restart to read the new
    // file. relaunch+exit is the only reliable way to release the handle.
    app.relaunch()
    app.exit(0)
  })

  ipcMain.handle(IPC.backupReveal, async () => {
    const folder = resolveFolder(db)
    await shell.openPath(folder)
  })
}
