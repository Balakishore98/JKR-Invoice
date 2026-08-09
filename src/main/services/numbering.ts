import type Database from 'better-sqlite3'

/** Atomically consumes and returns the next running invoice number. */
export function consumeNextInvoiceNo(db: Database.Database): number {
  const tx = db.transaction(() => {
    const row = db
      .prepare('SELECT next_invoice_no as n FROM company_settings WHERE id = 1')
      .get() as { n: number }
    db.prepare('UPDATE company_settings SET next_invoice_no = next_invoice_no + 1 WHERE id = 1').run()
    return row.n
  })
  return tx()
}

/** Atomically consumes and returns the next quotation number, formatted with the configured prefix. */
export function consumeNextQuotationNo(db: Database.Database): string {
  const tx = db.transaction(() => {
    const row = db
      .prepare(
        'SELECT next_quotation_no as n, quotation_prefix as prefix FROM company_settings WHERE id = 1'
      )
      .get() as { n: number; prefix: string }
    db.prepare(
      'UPDATE company_settings SET next_quotation_no = next_quotation_no + 1 WHERE id = 1'
    ).run()
    return `${row.prefix}${String(row.n).padStart(4, '0')}`
  })
  return tx()
}
