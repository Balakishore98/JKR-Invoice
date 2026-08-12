/**
 * Takes a backup of the installed database from the command line.
 *
 *   npm run backup:now
 *   npm run backup:now -- "D:/OneDrive/JKR Backups"
 *
 * Opens the database through the app's own client so pending migrations are
 * applied first, then writes a snapshot and records when it was taken.
 */
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { quit } from './quit'

async function main(): Promise<void> {
  const installed = path.join(
    process.env.APPDATA ?? '',
    'jkr-billing-software',
    'jkr-billing.sqlite3'
  )
  const dev = path.join(process.cwd(), 'data', 'jkr-billing.sqlite3')
  process.env.JKR_DB_PATH = fs.existsSync(installed) ? installed : dev

  const { getDb } = await import('../src/main/db/client')
  const { getSettings, setLastBackupAt, updateSettings } = await import(
    '../src/main/db/repositories/settingsRepo'
  )
  const { createBackup, defaultBackupFolder } = await import('../src/main/services/backup')

  const db = getDb()

  // An explicit flag only. Sniffing argv for anything path-shaped picks up
  // Electron's own executable path and tries to back up into it.
  const flagIndex = process.argv.indexOf('--folder')
  const requested = flagIndex >= 0 ? process.argv[flagIndex + 1] : undefined

  const folder = requested || getSettings(db).backupFolder || defaultBackupFolder()
  if (requested) {
    updateSettings(db, { backupFolder: requested })
    console.log('Backup folder set to:', requested)
  }

  const file = createBackup(db, folder)
  setLastBackupAt(db, new Date().toISOString())

  console.log('\nBackup written')
  console.log('  file     :', file.path)
  console.log('  size     :', (file.sizeBytes / 1024 / 1024).toFixed(1), 'MB')
  console.log('  invoices :', file.invoiceCount)
  console.log(
    '  customers:',
    (db.prepare('SELECT COUNT(*) c FROM customers').get() as { c: number }).c
  )
}

main()
  .then(() => quit(0))
  .catch((error) => {
    console.error(error)
    quit(1)
  })
