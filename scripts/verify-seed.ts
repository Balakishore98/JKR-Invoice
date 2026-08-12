/**
 * Proves the installer's bundled database really lands on a machine that has
 * never run the app, and never touches one that has.
 *
 *   npm run verify:seed
 *
 * This path only fires in a packaged build, so without this check it would go
 * untested until a real install on a real PC came up empty.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { quit } from './quit'

const SEED = path.join(process.cwd(), 'resources', 'seed.sqlite3')

let failures = 0
function check(label: string, condition: boolean, detail = ''): void {
  console.log(`${condition ? 'ok  ' : 'FAIL'}  ${label}${detail ? ` - ${detail}` : ''}`)
  if (!condition) failures++
}

async function main(): Promise<void> {
  if (!fs.existsSync(SEED)) throw new Error(`No seed at ${SEED} — run "npm run seed:make" first.`)

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const Database = require('better-sqlite3')
  const read = (file: string, sql: string): number => {
    const db = new Database(file, { readonly: true })
    try {
      return (db.prepare(sql).get() as { c: number }).c
    } finally {
      db.close()
    }
  }

  const expected = read(SEED, 'SELECT COUNT(*) c FROM invoices')
  console.log(`Seed holds ${expected} invoices.\n`)

  const fresh = path.join(os.tmpdir(), `jkr-seed-test-${process.pid}.sqlite3`)
  fs.rmSync(fresh, { force: true })

  process.env.JKR_SEED_PATH = SEED
  process.env.JKR_DB_PATH = fresh

  const { getDb, closeDb } = await import('../src/main/db/client')

  // First run: nothing on disk, so the bundled records should appear.
  const db = getDb()
  check(
    'fresh install receives the history',
    (db.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c === expected,
    String((db.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c)
  )
  check(
    'settings came across',
    (db.prepare("SELECT gstin g FROM company_settings WHERE id = 1").get() as { g: string }).g ===
      '33AGCPC0919L1ZR'
  )
  check(
    'no credentials shipped',
    (
      db
        .prepare('SELECT gmail_app_password_enc a, supabase_anon_key_enc b FROM company_settings WHERE id = 1')
        .get() as { a: unknown; b: unknown }
    ).a === null
  )

  // Second run: an existing database must survive untouched. This is the
  // guard that matters — re-seeding over live data would destroy the company's
  // records on every launch.
  db.prepare("DELETE FROM invoices WHERE invoice_no = (SELECT MAX(invoice_no) FROM invoices)").run()
  const afterEdit = (db.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c
  closeDb()

  const reopened = getDb()
  check(
    'existing database is never overwritten',
    (reopened.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c === afterEdit,
    `${afterEdit} expected`
  )
  closeDb()

  fs.rmSync(fresh, { force: true })
  for (const suffix of ['-wal', '-shm']) fs.rmSync(fresh + suffix, { force: true })

  console.log(failures ? `\n${failures} check(s) FAILED.` : '\nSeeding verified.')
  if (failures) throw new Error('seed verification failed')
}

main()
  .then(() => quit(0))
  .catch((error) => {
    console.error(error)
    quit(1)
  })
