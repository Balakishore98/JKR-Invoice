import fs from 'node:fs'
import path from 'node:path'
import type Database from 'better-sqlite3'
import { resolveDbPath } from '../db/client'

export interface BackupFile {
  path: string
  name: string
  sizeBytes: number
  takenAt: string
  invoiceCount: number | null
}

export const BACKUP_PREFIX = 'jkr-billing-backup-'
const KEEP = 30

function stamp(date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `_${pad(date.getHours())}${pad(date.getMinutes())}`
  )
}

/**
 * Writes a consistent snapshot of the database.
 *
 * VACUUM INTO is used rather than a file copy: it produces a single, fully
 * checkpointed file even while the app is running, so a backup can never catch
 * the database mid-write or miss data still sitting in the WAL.
 */
export function createBackup(db: Database.Database, folder: string): BackupFile {
  // A stored folder that is really a file (or has since been replaced by one)
  // would make every backup fail silently. Fall back rather than lose backups.
  const usable =
    folder && (!fs.existsSync(folder) || fs.statSync(folder).isDirectory())
      ? folder
      : defaultBackupFolder()

  fs.mkdirSync(usable, { recursive: true })
  const target = path.join(usable, `${BACKUP_PREFIX}${stamp()}.sqlite3`)

  // A second backup inside the same minute would collide.
  const unique = fs.existsSync(target)
    ? target.replace(/\.sqlite3$/, `-${Date.now().toString().slice(-4)}.sqlite3`)
    : target

  db.prepare('VACUUM INTO ?').run(unique)
  pruneOldBackups(usable)

  const stats = fs.statSync(unique)
  return {
    path: unique,
    name: path.basename(unique),
    sizeBytes: stats.size,
    takenAt: stats.mtime.toISOString(),
    invoiceCount: countInvoices(unique)
  }
}

/** Keeps the newest KEEP snapshots so a sync folder does not grow without limit. */
function pruneOldBackups(folder: string): void {
  const files = listBackups(folder)
  for (const file of files.slice(KEEP)) {
    try {
      fs.rmSync(file.path, { force: true })
    } catch {
      // A locked or already-removed file must not fail the backup itself.
    }
  }
}

function countInvoices(file: string): number | null {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const Database = require('better-sqlite3')
  let db: { prepare: (sql: string) => { get: () => unknown }; close: () => void } | null = null
  try {
    db = new Database(file, { readonly: true, fileMustExist: true })
    return (db!.prepare('SELECT COUNT(*) as c FROM invoices').get() as { c: number }).c
  } catch {
    return null
  } finally {
    try {
      db?.close()
    } catch {
      // Leaving a handle open would lock the backup file on Windows.
    }
  }
}

export function listBackups(folder: string): BackupFile[] {
  if (!folder || !fs.existsSync(folder)) return []
  return fs
    .readdirSync(folder)
    .filter((name) => name.startsWith(BACKUP_PREFIX) && name.endsWith('.sqlite3'))
    .map((name) => {
      const full = path.join(folder, name)
      const stats = fs.statSync(full)
      return {
        path: full,
        name,
        sizeBytes: stats.size,
        takenAt: stats.mtime.toISOString(),
        invoiceCount: null
      }
    })
    .sort((a, b) => b.takenAt.localeCompare(a.takenAt))
}

export interface RestoreCheck {
  ok: boolean
  message: string
  invoiceCount?: number
  customerCount?: number
  takenAt?: string
}

/** Confirms a file really is a JKR billing database before anything is replaced. */
export function inspectBackup(file: string): RestoreCheck {
  if (!fs.existsSync(file)) return { ok: false, message: 'That file no longer exists.' }

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const Database = require('better-sqlite3')
  let db: { prepare: (sql: string) => { all: () => unknown; get: () => unknown }; close: () => void } | null =
    null

  // The handle is released in `finally`: a file that turns out not to be a
  // database still leaves an open handle otherwise, which on Windows locks it.
  try {
    db = new Database(file, { readonly: true, fileMustExist: true })
    const tables = (
      db!.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]
    ).map((row) => row.name)

    for (const required of ['invoices', 'invoice_items', 'customers', 'company_settings']) {
      if (!tables.includes(required)) {
        return {
          ok: false,
          message: `This does not look like a JKR backup (no "${required}" table).`
        }
      }
    }

    const invoices = (db!.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c
    const customers = (db!.prepare('SELECT COUNT(*) c FROM customers').get() as { c: number }).c

    return {
      ok: true,
      message: `Valid backup — ${invoices} invoices, ${customers} customers.`,
      invoiceCount: invoices,
      customerCount: customers,
      takenAt: fs.statSync(file).mtime.toISOString()
    }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'Could not read that file.'
    }
  } finally {
    try {
      db?.close()
    } catch {
      // Nothing useful to do if the handle was never really opened.
    }
  }
}

/**
 * Replaces the live database with a backup.
 *
 * The current database is copied aside first, so a restore of the wrong file
 * is recoverable. The caller must close the database and relaunch afterwards —
 * the app holds the old file open otherwise.
 */
export function restoreBackup(file: string): { replacedFrom: string } {
  const check = inspectBackup(file)
  if (!check.ok) throw new Error(check.message)

  const live = resolveDbPath()
  const safety = live.replace(/\.sqlite3$/, `-replaced-${stamp()}.sqlite3`)

  if (fs.existsSync(live)) {
    fs.copyFileSync(live, safety)
  }

  fs.copyFileSync(file, live)
  // WAL/SHM belong to the replaced database and would contradict the new file.
  for (const suffix of ['-wal', '-shm']) {
    fs.rmSync(live + suffix, { force: true })
  }

  return { replacedFrom: safety }
}

/**
 * Where Dropbox keeps its folder on this machine.
 *
 * Read from Dropbox's own `info.json` rather than assuming `%USERPROFILE%\
 * Dropbox`: staff run this on several PCs under different Windows accounts,
 * and a personal/business install can put the folder anywhere.
 */
export function detectDropboxFolder(): string | null {
  const candidates = [
    path.join(process.env.LOCALAPPDATA ?? '', 'Dropbox', 'info.json'),
    path.join(process.env.APPDATA ?? '', 'Dropbox', 'info.json')
  ]

  for (const info of candidates) {
    try {
      if (!fs.existsSync(info)) continue
      const parsed = JSON.parse(fs.readFileSync(info, 'utf8')) as Record<
        string,
        { path?: string } | undefined
      >
      for (const account of ['business', 'personal']) {
        const root = parsed[account]?.path
        if (root && fs.existsSync(root)) return root
      }
    } catch {
      // A malformed info.json just means falling through to the guess below.
    }
  }

  const guess = path.join(process.env.USERPROFILE ?? '', 'Dropbox')
  return fs.existsSync(guess) ? guess : null
}

/**
 * Where Google Drive for desktop has mounted this account's Drive.
 *
 * Only the desktop client creates a real folder that files can be written to;
 * a drive.google.com link is a web page, not somewhere the app can save. If
 * the client is not installed this returns null and Dropbox is used instead.
 */
export function detectGoogleDriveFolder(): string | null {
  // Named "My Drive" by the client regardless of the drive letter it picks,
  // and the letter varies per machine depending on what is already taken.
  const letters = 'GHIJKLMNOPQRSTUVWXYZ'.split('')
  const candidates = [
    path.join(process.env.USERPROFILE ?? '', 'My Drive'),
    path.join(process.env.USERPROFILE ?? '', 'Google Drive'),
    ...letters.flatMap((letter) => [`${letter}:\\My Drive`, `${letter}:\\Google Drive`])
  ]

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) return candidate
    } catch {
      // A disconnected network or card reader letter throws on stat.
    }
  }
  return null
}

/**
 * Default location when none is set.
 *
 * Google Drive first, then Dropbox: both are reachable from every PC they work
 * on, and a backup sitting beside the database on one machine is lost with
 * that machine. Google Drive is preferred because Dropbox is on the 2 GB free
 * tier and close to full — and a Dropbox that hits its limit stops syncing,
 * which would take the shared Excel workflow down with it.
 */
export function defaultBackupFolder(): string {
  const googleDrive = detectGoogleDriveFolder()
  if (googleDrive) return path.join(googleDrive, 'JKR Billing Backups')

  const dropbox = detectDropboxFolder()
  if (dropbox) return path.join(dropbox, 'JKR Billing Backups')

  return path.join(path.dirname(resolveDbPath()), 'backups')
}
