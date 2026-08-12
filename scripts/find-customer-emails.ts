/**
 * Scans the whole Excel archive for email addresses and works out which
 * customer each belongs to, filling gaps in the customer master.
 *
 *   npm run emails:find -- --dry-run    report only
 *   npm run emails:find                 apply
 *
 * An address is only attached when exactly one known customer appears near it
 * in the sheet. Ambiguous hits are reported, never guessed at, because sending
 * an invoice to the wrong company is worse than sending none.
 */
import fs from 'node:fs'
import path from 'node:path'
import { readWorkbook, cell, text } from '../src/main/services/excel/readSheet'
import { quit } from './quit'

const dryRun = process.argv.includes('--dry-run')
const SOURCE_DIR = 'D:\\Softwares\\JKR Billing Software\\jkr'

const EMAIL_RE = /([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/gi
// JKR's own addresses must never be attached to a customer.
const OWN = /jkrchidambaram|jkr@|@jkr/i

function listExcelFiles(dir: string): string[] {
  const found: string[] = []
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.toLowerCase().endsWith('.xlsx') && !entry.name.startsWith('~$')) {
        found.push(full)
      }
    }
  }
  walk(dir)
  return found.sort()
}

/** Loose key so "R.K. INDUSTRIES," and "RK Industries" compare equal. */
function nameKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/[.,'"()&-]/g, ' ')
    .replace(/\b(PVT|PRIVATE)\b/g, 'PVT')
    .replace(/\b(LTD|LIMITED)\b/g, 'LTD')
    .replace(/\s+/g, ' ')
    .trim()
}

async function main(): Promise<void> {
  const installed = path.join(
    process.env.APPDATA ?? '',
    'jkr-billing-software',
    'jkr-billing.sqlite3'
  )
  const dev = path.join(process.cwd(), 'data', 'jkr-billing.sqlite3')
  process.env.JKR_DB_PATH = fs.existsSync(installed) ? installed : dev

  const { getDb } = await import('../src/main/db/client')
  const db = getDb()

  const customers = db
    .prepare('SELECT id, name, email FROM customers ORDER BY LENGTH(name) DESC')
    .all() as { id: number; name: string; email: string | null }[]

  const missing = customers.filter((c) => !c.email || !c.email.trim())
  console.log(`${customers.length} customers, ${missing.length} without an email.\n`)

  // customerId -> email -> how many times seen
  const votes = new Map<number, Map<string, number>>()
  const ambiguous: { email: string; candidates: string[]; file: string }[] = []
  const orphans = new Map<string, string>()

  for (const file of listExcelFiles(SOURCE_DIR)) {
    let sheets
    try {
      sheets = await readWorkbook(file)
    } catch {
      continue
    }

    for (const sheet of sheets) {
      const rowText: string[] = []
      for (let row = 1; row <= sheet.grid.length; row++) {
        const cols = sheet.grid[row - 1]?.length ?? 0
        rowText[row] = Array.from({ length: cols }, (_, i) => text(cell(sheet.grid, row, i + 1)))
          .filter(Boolean)
          .join(' ')
      }

      for (let row = 1; row < rowText.length; row++) {
        const line = rowText[row]
        if (!line) continue
        EMAIL_RE.lastIndex = 0
        const emails = line.match(EMAIL_RE)
        if (!emails) continue

        for (const raw of emails) {
          const email = raw.toLowerCase()
          if (OWN.test(email)) continue

          // Look for a customer name in the surrounding block.
          const windowText = nameKey(
            rowText
              .slice(Math.max(1, row - 6), row + 4)
              .filter(Boolean)
              .join(' ')
          )
          const hits = customers.filter((c) => {
            const key = nameKey(c.name)
            return key.length >= 6 && windowText.includes(key)
          })

          if (hits.length === 1) {
            const byEmail = votes.get(hits[0]!.id) ?? new Map<string, number>()
            byEmail.set(email, (byEmail.get(email) ?? 0) + 1)
            votes.set(hits[0]!.id, byEmail)
          } else if (hits.length > 1) {
            ambiguous.push({
              email,
              candidates: hits.map((h) => h.name),
              file: path.relative(SOURCE_DIR, file)
            })
          } else if (!orphans.has(email)) {
            orphans.set(email, `${path.relative(SOURCE_DIR, file)} :: ${sheet.name}`)
          }
        }
      }
    }
  }

  // Addresses already belonging to somebody else. The archive's envelope
  // sheets place two companies side by side, so a neighbour's address can sit
  // within the search window - assigning it would email the wrong company.
  const alreadyTaken = new Map<string, string>()
  for (const customer of customers) {
    if (customer.email?.trim()) alreadyTaken.set(customer.email.trim().toLowerCase(), customer.name)
  }

  // Pick the most frequently seen address for each customer.
  const proposals: { id: number; name: string; email: string; seen: number }[] = []
  const rejected: string[] = []
  for (const customer of missing) {
    const byEmail = votes.get(customer.id)
    if (!byEmail) continue
    const ranked = [...byEmail.entries()].sort((a, b) => b[1] - a[1])
    const pick = ranked.find(([email]) => !alreadyTaken.has(email))
    if (!pick) {
      const [email] = ranked[0]!
      rejected.push(`  ${customer.name.slice(0, 38).padEnd(38)} ${email} already belongs to ${alreadyTaken.get(email)}`)
      continue
    }
    proposals.push({ id: customer.id, name: customer.name, email: pick[0], seen: pick[1] })
    alreadyTaken.set(pick[0], customer.name)
  }
  proposals.sort((a, b) => a.name.localeCompare(b.name))

  console.log(`=== ${proposals.length} email(s) found for customers that had none ===`)
  for (const p of proposals) {
    console.log(`  ${p.name.slice(0, 42).padEnd(42)} ${p.email}   (seen ${p.seen}x)`)
  }

  if (rejected.length > 0) {
    console.log(`
=== ${rejected.length} skipped: the address belongs to another customer ===`)
    rejected.forEach((line) => console.log(line))
  }

  // Where a customer already has an address but the archive shows a different
  // one, say so rather than overwriting a value someone may have corrected.
  const conflicts: string[] = []
  for (const customer of customers) {
    if (!customer.email) continue
    const byEmail = votes.get(customer.id)
    if (!byEmail) continue
    for (const found of byEmail.keys()) {
      if (found !== customer.email.toLowerCase()) {
        conflicts.push(`  ${customer.name.slice(0, 38).padEnd(38)} has ${customer.email}  archive also shows ${found}`)
      }
    }
  }
  if (conflicts.length > 0) {
    console.log(`\n=== ${conflicts.length} customer(s) where the archive shows a different address (not changed) ===`)
    conflicts.slice(0, 20).forEach((line) => console.log(line))
  }

  if (orphans.size > 0) {
    console.log(`\n=== ${orphans.size} address(es) found with no customer name nearby (not used) ===`)
    ;[...orphans.entries()].slice(0, 25).forEach(([email, where]) => console.log(`  ${email.padEnd(42)} ${where}`))
    if (orphans.size > 25) console.log(`  ... and ${orphans.size - 25} more`)
  }

  if (ambiguous.length > 0) {
    console.log(`\n=== ${ambiguous.length} ambiguous hit(s), skipped ===`)
    ambiguous.slice(0, 10).forEach((a) => console.log(`  ${a.email} -> ${a.candidates.join(' | ')}`))
  }

  if (!dryRun && proposals.length > 0) {
    const update = db.prepare(
      "UPDATE customers SET email = ?, updated_at = datetime('now') WHERE id = ?"
    )
    db.transaction(() => {
      for (const p of proposals) update.run(p.email, p.id)
    })()
    console.log(`\nSaved ${proposals.length} email address(es).`)
  }

  const after = db
    .prepare("SELECT COUNT(*) t, SUM(CASE WHEN email IS NOT NULL AND TRIM(email)<>'' THEN 1 ELSE 0 END) e FROM customers")
    .get() as { t: number; e: number }
  console.log(`\nCustomers with an email: ${after.e} of ${after.t}.`)
}

main()
  .then(() => quit(0))
  .catch((error) => {
    console.error(error)
    quit(1)
  })
