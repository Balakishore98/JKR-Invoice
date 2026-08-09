/**
 * Corrects HSN codes in the PRODUCT CATALOG (which drives future invoices).
 *
 *   npm run hsn:fix -- --dry-run     report only, writes nothing
 *   npm run hsn:fix                  apply
 *
 * Historical invoice line items are deliberately left untouched: those were
 * filed with GST, and rewriting them would put the software out of step with
 * returns already submitted.
 *
 * Changes are split into tiers so that data repair is never confused with tax
 * classification judgement:
 *
 *   TIER 1  Typos. The intended code is obvious from the digits (a 9-digit
 *           code, a transposed pair). No classification decision is made.
 *
 *   TIER 2  Codes from the wrong chapter entirely - woodworking machinery,
 *           textile machinery, toys, rolling mills, or the gear-cutting
 *           MACHINE headings - applied to hand/machine tools. These move to
 *           whichever code JKR already uses for that same tool type.
 *
 *   TIER 3  Genuine classification questions (is a mount a "chuck"? is a VNMG
 *           turning insert holder milling or turning?). These are REPORTED
 *           ONLY and left alone, because they need a GST practitioner.
 */
const Database = require('better-sqlite3')
const path = require('path')
const fs = require('fs')

const dryRun = process.argv.includes('--dry-run')

const installed = path.join(process.env.APPDATA, 'jkr-billing-software', 'jkr-billing.sqlite3')
const dev = path.join(process.cwd(), 'data', 'jkr-billing.sqlite3')
const dbPath = fs.existsSync(installed) ? installed : dev
const db = new Database(dbPath)

// ---------------------------------------------------------------------------
// TIER 1 - typo repair. Key is the broken code, value is the intended one.
// ---------------------------------------------------------------------------
const TYPO_FIXES = {
  '884661010': '84661010', // extra leading 8
  '84661000': '84661010', // truncated tool-holder code
  '8207800': '82078000', // one digit short
  '80278000': '82078000', // 82 transposed to 80
  '62076090': '82076090', // leading 6 should be 8
  '84963090': '84663090', // 96 should be 66
  '85669310': '84669310' // 85 should be 84
}

// ---------------------------------------------------------------------------
// TIER 2 - wrong chapter. These codes describe machines or unrelated goods.
// The replacement is chosen by what the item actually is, using the code JKR
// already applies to the same tool type elsewhere in the catalog.
// ---------------------------------------------------------------------------
const WRONG_CHAPTER = new Set([
  '84659990', // machine tools for working WOOD  -> these rows are 'U' DRILLs
  '84614019', // gear-cutting MACHINE            -> these rows are cutters
  '84614024', // gear-cutting MACHINE            -> these rows are chamfer tools
  '84482000', // TEXTILE machinery parts         -> levers / tool parts
  '84551010', // metal ROLLING MILLS             -> a boring tool
  '82090010', // inserts/tips for tools          -> a parting holder
  '95030030', // TOYS                            -> packaging boxes
  '7318' // screws & fasteners (4-digit)     -> mixed holders/tools
])

/**
 * Decides the code for an item from its description, following the convention
 * already dominant in JKR's own catalog for each tool type. Order matters:
 * the most specific phrase must be tested first.
 */
function classify(description) {
  const d = description.toUpperCase()

  // --- Parts and consumables: parts of machine tools (8466.93.10) ----------
  if (/\bSCREW|\bSHIM\b|\bKEY\b|\bCLAMP\b|\bLEVER\b|\bWRENCH\b|\bSPANNER\b|\bNUT\b|\bWASHER\b|\bPIN\b|\bSPARE/.test(d)) {
    return { hsn: '84669310', why: 'part / consumable for a machine tool' }
  }
  if (/\bBOX\b|\bPACKING\b|\bCASE\b/.test(d)) {
    return { hsn: null, why: 'packaging - not a tool; needs its own code' }
  }

  // --- Cutting tools (chapter 8207) ---------------------------------------
  if (/'?U'?\s*DRILL|\bDRILL\b/.test(d)) {
    return { hsn: '82075000', why: 'tool for drilling' }
  }
  if (/THREADING/.test(d)) {
    return { hsn: '82074090', why: 'tool for threading / tapping' }
  }
  if (/SLOT CUTTER|END MILL|\bCUTTER\b/.test(d)) {
    return { hsn: '82077010', why: 'tool for milling' }
  }
  if (/ID\s*GROOVI?I?NG|INTERNAL GROOV/.test(d)) {
    return { hsn: '82076090', why: 'tool for boring / internal work' }
  }
  if (/OD\s*GROOVING|FACE GROOVING|GROOVING|PARTING/.test(d)) {
    return { hsn: '82078000', why: 'tool for turning' }
  }
  if (/CHMF|CHAMF|CHAMBERING/.test(d)) {
    return { hsn: '82079090', why: 'other interchangeable tool (chamfering)' }
  }

  // --- Holders and attachments (chapter 8466) -----------------------------
  if (/CATRIDGE|CARTRIDGE/.test(d)) {
    return { hsn: '84663090', why: 'special attachment for a machine tool' }
  }
  if (/\bMOUNT\b|ADAPTOR|ADAPTER|MANDREL|MANDRILL|\bARBOR\b/.test(d)) {
    return { hsn: '84663010', why: 'work-holding attachment (JKR convention)' }
  }
  if (/BORING TOOL|BORING BAR|BORING HOLDER|TOOL HOLDER|\bHOLDER\b|\bBAR\b|\bTOOL\b/.test(d)) {
    return { hsn: '84661010', why: 'tool holder' }
  }

  return { hsn: null, why: 'could not classify from the description' }
}

// ---------------------------------------------------------------------------
// TIER 3 - reported only, never auto-applied.
// ---------------------------------------------------------------------------
const REVIEW_RULES = [
  {
    match: (d, hsn) => hsn === '84663010' && /\bMOUNT\b|ADAPTOR|ADAPTER/.test(d.toUpperCase()),
    note: '84663010 is specifically "chucks"; a mount/adaptor may belong under 84663090'
  },
  {
    match: (d, hsn) => hsn === '82077090' && /VNMG|SVJCL/.test(d.toUpperCase()),
    note: '8207.70 is milling; a VNMG holder is arguably turning (82078000)'
  },
  {
    match: (d, hsn) => hsn === '82075000' && /T\s*CAP/.test(d.toUpperCase()),
    note: '8207.50 is drilling; a T-CAP holder is arguably a tool holder (84661010)'
  }
]

// ---------------------------------------------------------------------------

const products = db.prepare('SELECT id, description, hsn_code FROM products').all()

const changes = []
const review = []
const unresolved = []

for (const product of products) {
  const current = (product.hsn_code || '').trim()

  for (const rule of REVIEW_RULES) {
    if (rule.match(product.description, current)) {
      review.push({ ...product, note: rule.note })
    }
  }

  let target = null
  let tier = null
  let why = ''

  if (TYPO_FIXES[current]) {
    target = TYPO_FIXES[current]
    tier = 1
    why = 'typo in the code'
  } else if (WRONG_CHAPTER.has(current)) {
    const guess = classify(product.description)
    if (!guess.hsn) {
      unresolved.push({ ...product, why: guess.why })
      continue
    }
    target = guess.hsn
    tier = 2
    why = guess.why
  } else if (!current) {
    const guess = classify(product.description)
    if (!guess.hsn) {
      unresolved.push({ ...product, why: guess.why })
      continue
    }
    target = guess.hsn
    tier = 2
    why = `was blank - ${guess.why}`
  }

  if (target && target !== current) {
    changes.push({ ...product, from: current || '(blank)', to: target, tier, why })
  }
}

// ---------------------------------------------------------------------------

const byTier = (n) => changes.filter((c) => c.tier === n)

console.log(`Database: ${dbPath}`)
console.log(dryRun ? 'Mode    : DRY RUN (nothing will be written)\n' : 'Mode    : APPLYING CHANGES\n')

for (const tier of [1, 2]) {
  const rows = byTier(tier)
  console.log(
    `--- TIER ${tier}: ${tier === 1 ? 'typo repair' : 'wrong chapter'} — ${rows.length} item(s) ---`
  )
  const grouped = {}
  for (const row of rows) {
    const key = `${row.from} -> ${row.to}  (${row.why})`
    grouped[key] = grouped[key] || []
    grouped[key].push(row.description)
  }
  for (const [key, items] of Object.entries(grouped)) {
    console.log(`  ${String(items.length).padStart(4)}x  ${key}`)
    items.slice(0, 3).forEach((d) => console.log(`          e.g. ${d}`))
  }
  console.log()
}

console.log(`--- TIER 3: needs your CA's view — ${review.length} item(s), NOT changed ---`)
const reviewGrouped = {}
for (const row of review) {
  reviewGrouped[row.note] = (reviewGrouped[row.note] || 0) + 1
}
Object.entries(reviewGrouped).forEach(([note, n]) => console.log(`  ${String(n).padStart(4)}x  ${note}`))

console.log(`\n--- Could not classify — ${unresolved.length} item(s), left as-is ---`)
unresolved.slice(0, 10).forEach((row) =>
  console.log(`   [${row.hsn_code || 'blank'}] ${row.description}  (${row.why})`)
)
if (unresolved.length > 10) console.log(`   ... and ${unresolved.length - 10} more`)

if (!dryRun && changes.length > 0) {
  const update = db.prepare(
    "UPDATE products SET hsn_code = ?, updated_at = datetime('now') WHERE id = ?"
  )
  db.transaction(() => {
    for (const change of changes) update.run(change.to, change.id)
  })()
  console.log(`\nApplied ${changes.length} correction(s) to the product catalog.`)
  console.log('Historical invoices were NOT modified.')
}

const reportPath = path.join(process.cwd(), 'data', 'hsn-corrections.json')
fs.mkdirSync(path.dirname(reportPath), { recursive: true })
fs.writeFileSync(
  reportPath,
  JSON.stringify({ appliedAt: dryRun ? null : new Date().toISOString(), changes, review, unresolved }, null, 2)
)
console.log(`\nFull detail written to ${reportPath}`)

db.close()
