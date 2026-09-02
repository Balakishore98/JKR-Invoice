import type Database from 'better-sqlite3'
import { registerSettingsHandlers } from './settings'
import { registerCustomersHandlers } from './customers'
import { registerProductsHandlers } from './products'
import { registerInvoicesHandlers } from './invoices'
import { registerQuotationsHandlers } from './quotations'
import { registerReportsHandlers } from './reports'
import { registerSyncHandlers } from './sync'
import { registerUpdateHandlers } from './updates'
import { registerBackupHandlers } from './backup'
import { registerExcelImportHandlers } from './excelImport'
import { registerLedgerHandlers } from './ledger'

export function registerAllIpcHandlers(db: Database.Database): void {
  registerSettingsHandlers(db)
  registerCustomersHandlers(db)
  registerProductsHandlers(db)
  registerInvoicesHandlers(db)
  registerQuotationsHandlers(db)
  registerReportsHandlers(db)
  registerSyncHandlers(db)
  registerUpdateHandlers()
  registerBackupHandlers(db)
  registerExcelImportHandlers(db)
  registerLedgerHandlers(db)
}
