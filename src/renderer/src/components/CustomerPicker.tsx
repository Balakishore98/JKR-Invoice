import { useEffect, useMemo, useRef, useState } from 'react'
import type { Customer } from '@shared/types'

export interface CustomerSelection {
  customerId: number | null
  customerName: string
  customerAddress: string | null
  customerGstin: string | null
  customerState: string | null
  customerStateCode: string | null
}

interface CustomerPickerProps {
  customers: Customer[]
  value: CustomerSelection
  onChange: (selection: CustomerSelection) => void
  autoFocus?: boolean
}

export function customerAddressText(customer: Customer): string {
  return [
    customer.addressLine1,
    customer.addressLine2,
    [customer.city, customer.pincode].filter(Boolean).join(' - ')
  ]
    .filter((part) => part && part.trim())
    .join('\n')
}

export function selectionFromCustomer(customer: Customer): CustomerSelection {
  return {
    customerId: customer.id,
    customerName: customer.name,
    customerAddress: customerAddressText(customer),
    customerGstin: customer.gstin,
    customerState: customer.state,
    customerStateCode: customer.stateCode
  }
}

const EMPTY_SELECTION: CustomerSelection = {
  customerId: null,
  customerName: '',
  customerAddress: null,
  customerGstin: null,
  customerState: null,
  customerStateCode: null
}

const MAX_RESULTS = 60

/**
 * Type-to-search customer picker. JKR has 125+ customers, which is far too many
 * for a plain dropdown, so this filters as you type and fills the address,
 * GSTIN and state (which decides CGST/SGST vs IGST) on selection.
 */
export function CustomerPicker({
  customers,
  value,
  onChange,
  autoFocus
}: CustomerPickerProps): JSX.Element {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [highlighted, setHighlighted] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  const needle = query.trim().toLowerCase()

  const matches = useMemo(() => {
    if (!needle) return []
    return customers
      .filter((customer) => {
        const haystack = [customer.name, customer.city, customer.gstin]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return haystack.includes(needle)
      })
      .slice(0, MAX_RESULTS)
  }, [customers, needle])

  // The list only appears once something has been typed: opening a 125-row
  // dropdown on focus buries the rest of the form for no benefit.
  const showList = open && needle.length > 0

  useEffect(() => {
    setHighlighted(0)
  }, [query])

  // Close when clicking away, so the list never covers the form.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent): void => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  // Keep the highlighted row in view when navigating with the keyboard.
  useEffect(() => {
    if (!showList) return
    const node = listRef.current?.children[highlighted] as HTMLElement | undefined
    node?.scrollIntoView({ block: 'nearest' })
  }, [highlighted, showList])

  const choose = (customer: Customer): void => {
    onChange(selectionFromCustomer(customer))
    setQuery('')
    setOpen(false)
  }

  const clear = (): void => {
    onChange({ ...EMPTY_SELECTION })
    setQuery('')
    setOpen(true)
    inputRef.current?.focus()
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setOpen(true)
      setHighlighted((current) => Math.min(current + 1, matches.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlighted((current) => Math.max(current - 1, 0))
    } else if (event.key === 'Enter') {
      if (showList && matches[highlighted]) {
        event.preventDefault()
        choose(matches[highlighted]!)
      }
    } else if (event.key === 'Escape') {
      setOpen(false)
    }
  }

  // Once a customer is chosen, show it as a settled row rather than an input,
  // so it is obvious the details below were filled from this record.
  if (value.customerId !== null) {
    return (
      <div className="picker-selected">
        <div className="picker-selected-main">
          <strong>{value.customerName}</strong>
          <span className="muted">
            {value.customerGstin ? `GSTIN ${value.customerGstin}` : 'No GSTIN on file'}
            {value.customerState ? ` · ${value.customerState}` : ''}
          </span>
        </div>
        <button type="button" className="small" onClick={clear}>
          Change
        </button>
      </div>
    )
  }

  return (
    <div className="picker" ref={containerRef}>
      <input
        ref={inputRef}
        value={query}
        autoFocus={autoFocus}
        placeholder="Type to search customers by name, city or GSTIN..."
        onChange={(event) => {
          setQuery(event.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-expanded={showList}
        aria-controls="customer-picker-list"
        aria-autocomplete="list"
      />

      {showList && (
        <ul className="picker-list" id="customer-picker-list" ref={listRef} role="listbox">
          {matches.map((customer, index) => (
            <li
              key={customer.id}
              role="option"
              aria-selected={index === highlighted}
              className={index === highlighted ? 'highlighted' : ''}
              onMouseEnter={() => setHighlighted(index)}
              onMouseDown={(event) => {
                // mousedown, not click: the blur from click would close the list first.
                event.preventDefault()
                choose(customer)
              }}
            >
              <span className="picker-name">{customer.name}</span>
              <span className="picker-meta">
                {[customer.city, customer.gstin].filter(Boolean).join(' · ') || '—'}
              </span>
            </li>
          ))}

          {matches.length === 0 && (
            <li className="picker-empty">
              No customer matches &ldquo;{query}&rdquo;. Add them under Customers first.
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
