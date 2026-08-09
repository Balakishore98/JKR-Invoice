import { ipcMain } from 'electron'
import type Database from 'better-sqlite3'
import { IPC } from '@shared/ipcChannels'
import type { SyncStatus } from '@shared/types'
import { getSettings } from '../db/repositories/settingsRepo'
import { flushOutbox, getLastSyncInfo, getPendingSyncCount } from '../services/sync'

export function registerSyncHandlers(db: Database.Database): void {
  ipcMain.handle(IPC.syncStatus, (): SyncStatus => {
    const settings = getSettings(db)
    const { lastSyncedAt, lastError } = getLastSyncInfo(db)
    return {
      configured: !!settings.supabaseUrl && settings.hasSupabaseKey,
      pendingCount: getPendingSyncCount(db),
      lastSyncedAt,
      lastError,
      online: true
    }
  })

  ipcMain.handle(IPC.syncNow, () => flushOutbox(db))
}
