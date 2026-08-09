import { useEffect, useState } from 'react'
import type { Customer } from '@shared/types'

interface CustomerFilterProps {
  customers: Customer[]
  value: number | null
  onChange: (customerId: number | null) => void
}

/**
 * Type-to-narrow customer filter for list pages. Uses a native datalist rather
 * than the bespoke picker used on the invoice form: in a toolbar the browser's
 * own dropdown is enough, and it cannot end up floating over the table.
 */
export function CustomerFilter({ customers, value, onChange }: CustomerFilterProps): JSX.Element {
  const [text, setText] = useState('')

  // Keep the box in step when the filter is cleared from outside.
  useEffect(() => {
    if (value === null) {
      setText('')
      return
    }
    const selected = customers.find((customer) => customer.id === value)
    if (selected) setText(selected.name)
  }, [value, customers])

  const commit = (raw: string): void => {
    setText(raw)
    const trimmed = raw.trim().toLowerCase()
    if (!trimmed) {
      onChange(null)
      return
    }
    const exact = customers.find((customer) => customer.name.toLowerCase() === trimmed)
    if (exact) {
      onChange(exact.id)
      return
    }
    // A single remaining match is unambiguous, so accept it without needing
    // the whole name typed out.
    const partial = customers.filter((customer) => customer.name.toLowerCase().includes(trimmed))
    onChange(partial.length === 1 ? partial[0]!.id : null)
  }

  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <input
        list="customer-filter-options"
        value={text}
        onChange={(event) => commit(event.target.value)}
        placeholder="All customers"
        style={{ minWidth: 230 }}
        aria-label="Filter by customer"
      />
      <datalist id="customer-filter-options">
        {customers.map((customer) => (
          <option key={customer.id} value={customer.name} />
        ))}
      </datalist>
      {value !== null && (
        <button
          className="small"
          onClick={() => {
            setText('')
            onChange(null)
          }}
          title="Clear customer filter"
        >
          &times;
        </button>
      )}
    </span>
  )
}
