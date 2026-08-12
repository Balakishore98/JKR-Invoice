/** Diagnostic: dump the header area of a sheet so date formats can be inspected. */
import { readWorkbook, cell } from '../../src/main/services/excel/readSheet'

const file = process.argv[2]!
const sheetName = process.argv[3]

async function main(): Promise<void> {
  const sheets = await readWorkbook(file)
  const target = sheetName ? sheets.filter((s) => s.name === sheetName) : sheets.slice(0, 1)

  for (const sheet of target) {
    console.log(`=== ${sheet.name} ===`)
    for (let row = 8; row <= 20; row++) {
      const parts: string[] = []
      for (let col = 1; col <= 14; col++) {
        const value = cell(sheet.grid, row, col)
        if (value !== null && value !== undefined && String(value).trim() !== '') {
          parts.push(`${String.fromCharCode(64 + col)}${row}=${JSON.stringify(value)}`)
        }
      }
      if (parts.length > 0) console.log(parts.join(' | '))
    }
  }
}

main()
