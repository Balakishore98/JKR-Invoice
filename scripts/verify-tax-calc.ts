/**
 * Sanity-checks the GST engine and amount-in-words against real numbers
 * taken from JKR's historical Excel invoices. Run with: npx tsx scripts/verify-tax-calc.ts
 */
import { calculateTax } from '../src/shared/taxCalc'
import { amountToWords } from '../src/main/services/numberToWords'
import type { LineItem } from '../src/shared/types'

interface Case {
  name: string
  items: { description: string; qty: number; rate: number }[]
  freight?: number
  customerStateCode: string | null
  expect: { subtotal: number; cgst: number; sgst: number; igst: number; net: number }
  expectWords?: string
}

// Sourced from jkr/JKR INVOICE.xlsx and jkr/JKR 2025 - 2026/AUGUST' 2025.xlsx
const CASES: Case[] = [
  {
    name: "Invoice #6193 NAGA PRECISION (INVOICE sheet)",
    items: [
      { description: 'STFCR 8 CA 09 CATRIDGE', qty: 2, rate: 800 },
      { description: 'M3 BACK SCREW', qty: 2, rate: 30 }
    ],
    customerStateCode: '33',
    expect: { subtotal: 1660, cgst: 149.4, sgst: 149.4, igst: 0, net: 1959 },
    expectWords: 'Rupees One Thousand Nine Hundred Fifty Nine Only'
  },
  {
    name: 'Invoice #6040 MR INDUSTRIES',
    items: [{ description: 'S 20 FRONT & BACK FACING TOOL', qty: 1, rate: 2500 }],
    customerStateCode: '33',
    expect: { subtotal: 2500, cgst: 225, sgst: 225, igst: 0, net: 2950 },
    expectWords: 'Rupees Two Thousand Nine Hundred Fifty Only'
  },
  // Freight is taxed: register shows CGST 337.5 = 9% of (3500 + 250).
  {
    name: "Register APR'25 #5970 VINAYAKA (freight 250, taxed)",
    items: [{ description: 'Tooling', qty: 1, rate: 3500 }],
    freight: 250,
    customerStateCode: '33',
    expect: { subtotal: 3500, cgst: 337.5, sgst: 337.5, igst: 0, net: 4425 }
  },
  // Real invoice #5997: items 13450 + freight 280 = Sub. Total 13730, CGST 1235.7, net 16201.
  {
    name: 'Invoice #5997 LEADSPOOLL (4 line items + freight 280)',
    items: [
      { description: 'S 25 - 40 - 45 (TCMT 16) BACK FACING TOOL', qty: 1, rate: 2450 },
      { description: 'S 25 - 46 - 45 (TCMT 16) BACK FACING TOOL', qty: 1, rate: 2450 },
      { description: 'S 16 Q SCLNR 09 BORING TOOL', qty: 4, rate: 1650 },
      { description: 'S 25 - 17.8 - 60 (CCMT 06) BACK FACING TOOL', qty: 1, rate: 1950 }
    ],
    freight: 280,
    customerStateCode: '33',
    expect: { subtotal: 13450, cgst: 1235.7, sgst: 1235.7, igst: 0, net: 16201 },
    expectWords: 'Rupees Sixteen Thousand Two Hundred One Only'
  },
  // Register SEP'26: freight 500, sales 8500, CGST 810 = 9% of 9000, net 10620.
  {
    name: "Register SEP'26 #6062 SOLAR AUTO (freight 500)",
    items: [{ description: 'Tooling', qty: 1, rate: 8500 }],
    freight: 500,
    customerStateCode: '33',
    expect: { subtotal: 8500, cgst: 810, sgst: 810, igst: 0, net: 10620 }
  },
  {
    name: "Register APR'25 #5972 K.R.S. INDUSTRIES",
    items: [{ description: 'Tooling', qty: 1, rate: 9650 }],
    customerStateCode: '33',
    expect: { subtotal: 9650, cgst: 868.5, sgst: 868.5, igst: 0, net: 11387 }
  },
  {
    name: 'Interstate customer (Pune, state 27) - should be IGST',
    items: [{ description: 'Tooling', qty: 1, rate: 8500 }],
    customerStateCode: '27',
    expect: { subtotal: 8500, cgst: 0, sgst: 0, igst: 1530, net: 10030 }
  }
]

function toLineItems(items: Case['items']): LineItem[] {
  return items.map((item, index) => ({
    siNo: index + 1,
    description: item.description,
    hsnCode: null,
    qty: item.qty,
    unit: 'Nos',
    rate: item.rate,
    amount: item.qty * item.rate
  }))
}

let failures = 0

for (const testCase of CASES) {
  const result = calculateTax({
    items: toLineItems(testCase.items),
    freightCharges: testCase.freight ?? 0,
    gstRate: 18,
    companyStateCode: '33',
    customerStateCode: testCase.customerStateCode
  })

  const checks: [string, number, number][] = [
    ['subtotal', result.subtotal, testCase.expect.subtotal],
    ['cgst', result.cgstAmount, testCase.expect.cgst],
    ['sgst', result.sgstAmount, testCase.expect.sgst],
    ['igst', result.igstAmount, testCase.expect.igst],
    ['net', result.netTotal, testCase.expect.net]
  ]

  const bad = checks.filter(([, actual, expected]) => Math.abs(actual - expected) > 0.005)
  if (bad.length > 0) {
    failures++
    console.log(`FAIL  ${testCase.name}`)
    for (const [field, actual, expected] of bad) {
      console.log(`        ${field}: got ${actual}, expected ${expected}`)
    }
  } else {
    console.log(`ok    ${testCase.name}  (net ${result.netTotal})`)
  }

  if (testCase.expectWords) {
    const words = amountToWords(result.netTotal)
    if (words !== testCase.expectWords) {
      failures++
      console.log(`FAIL  ${testCase.name} [words]`)
      console.log(`        got      "${words}"`)
      console.log(`        expected "${testCase.expectWords}"`)
    } else {
      console.log(`ok    ${testCase.name} [words] "${words}"`)
    }
  }
}

// Amount-in-words spot checks across Indian numbering boundaries.
const WORD_CASES: [number, string][] = [
  [1959, 'Rupees One Thousand Nine Hundred Fifty Nine Only'],
  [17700, 'Rupees Seventeen Thousand Seven Hundred Only'],
  [110330, 'Rupees One Lakh Ten Thousand Three Hundred Thirty Only'],
  [61183, 'Rupees Sixty One Thousand One Hundred Eighty Three Only'],
  [2950, 'Rupees Two Thousand Nine Hundred Fifty Only']
]

for (const [amount, expected] of WORD_CASES) {
  const actual = amountToWords(amount)
  if (actual !== expected) {
    failures++
    console.log(`FAIL  words(${amount})`)
    console.log(`        got      "${actual}"`)
    console.log(`        expected "${expected}"`)
  } else {
    console.log(`ok    words(${amount}) = "${actual}"`)
  }
}

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
