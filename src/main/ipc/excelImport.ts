import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type Database from 'better-sqlite3'
import type { ExcelImportStatus, ImportResult } from '@shared/types'
import { IPC } from '@shared/ipcChannels'
import {
  getSettings,
  setLastExcelImportAt,
  updateSettings
} from '../db/repositories/settingsRepo'
import { importInvoicesFromExcel } from '../services/excel/importInvoices'
import { detectDropboxFolder } from '../services/backup'

/**
 * Where JKR's invoice workbooks live by default.
 *
 * They bill into a shared Dropbox folder from whichever PC they are at, so the
 * synced folder is the only current copy. A copy on a local drive looks
 * identical and goes stale within days.
 */
export function defaultExcelFolder(): string {
  const dropbox = detectDropboxFolder()
  return dropbox ? path.join(dropbox, 'jkr') : ''
}

export function resolveExcelFolder(db: Database.Database): string {
  return getSettings(db).excelFolder || defaultExcelFolder()
}

/**
 * Runs the import and records when it happened.
 *
 * Never throws: this runs unattended at startup, and a missing Dropbox folder
 * or a workbook someone has open in Excel must not surface as a crash.
 */
export async function runExcelImport(
  db: Database.Database,
  options: { dryRun?: boolean } = {}
): Promise<ImportResult> {
  const folder = resolveExcelFolder(db)
  try {
    const result = await importInvoicesFromExcel(db, { folder, dryRun: options.dryRun })
    if (result.ok && !options.dryRun) {
      setLastExcelImportAt(db, new Date().toISOString())
    }
    return result
  } catch (error) {
    return {
      folder,
      ok: false,
      message: error instanceof Error ? error.message : 'Could not read the Excel folder.',
      filesScanned: 0,
      imported: [],
      skipped: [],
      counterMovedTo: null
    }
  }
}

export function registerExcelImportHandlers(db: Database.Database): void {
  ipcMain.handle(IPC.excelImportStatus, (): ExcelImportStatus => {
    const settings = getSettings(db)
    const folder = resolveExcelFolder(db)
    return {
      folder,
      folderExists: !!folder && fs.existsSync(folder),
      autoImport: settings.excelAutoImport,
      lastImportAt: settings.lastExcelImportAt
    }
  })

  ipcMain.handle(IPC.excelImportChooseFolder, async (event) => {
    const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined
    const current = resolveExcelFolder(db)
    const { canceled, filePaths } = await dialog.showOpenDialog(parent as BrowserWindow, {
      title: 'Choose the Excel invoice folder',
      message: 'Pick the Dropbox folder the invoice workbooks are saved in',
      properties: ['openDirectory'],
      defaultPath: current && fs.existsSync(current) ? current : undefined
    })
    if (canceled || filePaths.length === 0) return null
    updateSettings(db, { excelFolder: filePaths[0]! })
    return filePaths[0]!
  })

  ipcMain.handle(IPC.excelImportRun, (_event, dryRun?: boolean) => runExcelImport(db, { dryRun }))

  ipcMain.handle(IPC.excelImportSetAuto, (_event, enabled: boolean) => {
    updateSettings(db, { excelAutoImport: enabled })
    return enabled
  })

  ipcMain.handle(IPC.excelImportReveal, async () => {
    const folder = resolveExcelFolder(db)
    if (folder) await shell.openPath(folder)
  })
}
