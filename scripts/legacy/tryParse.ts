/** Diagnostic: parse one legacy workbook and print what was extracted. */
import { readWorkbook } from '../../src/main/services/excel/readSheet'
import { parseInvoiceSheet } from '../../src/main/services/excel/parseInvoiceSheet'

const file = process.argv[2]
if (!file) {
  console.error('usage: tsx scripts/legacy/tryParse.ts "<path to xlsx>"')
  process.exit(1)
}

async function main(): Promise<void> {
  const sheets = await readWorkbook(file!)
  console.log(`${sheets.length} sheets in ${file}\n`)

  let parsed = 0
  for (const sheet of sheets) {
    const invoice = parseInvoiceSheet(sheet.grid)
    if (!invoice) {
      console.log(`-- ${sheet.name}: NOT AN INVOICE`)
      continue
    }
    parsed++
    const itemsTotal = invoice.items.reduce((sum, item) => sum + item.amount, 0)
    console.log(
      `-- ${sheet.name}: #${invoice.invoiceNo} ${invoice.invoiceDate ?? '(no date)'} | ${invoice.customerName}`
    )
    console.log(
      `     gstin=${invoice.customerGstin ?? '-'} items=${invoice.items.length} itemsTotal=${itemsTotal}` +
        ` subtotalCell=${invoice.subtotalCell} freight=${invoice.freightCharges}` +
        ` cgst=${invoice.cgstAmount} sgst=${invoice.sgstAmount} net=${invoice.netTotal}`
    )
    for (const item of invoice.items) {
      console.log(
        `       ${item.siNo}. ${item.description} | hsn=${item.hsnCode ?? '-'} qty=${item.qty} rate=${item.rate}`
      )
    }
  }
  console.log(`\nParsed ${parsed}/${sheets.length} sheets as invoices.`)
}

main()
