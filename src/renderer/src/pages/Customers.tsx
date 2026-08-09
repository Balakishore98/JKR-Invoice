import { useCallback, useEffect, useState } from 'react'
import type { Customer, CustomerInput, CustomerLedgerEntry } from '@shared/types'
import { Modal } from '../components/Modal'
import { StatusBadge } from '../components/StatusBadge'
import { useToast } from '../components/Toast'
import { formatCurrency, formatDate, stateCodeFromGstin } from '../lib/format'
import { GST_STATES, stateNameForCode } from '../lib/gstStates'

const EMPTY_CUSTOMER: CustomerInput = {
  name: '',
  gstin: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: 'Tamil Nadu',
  stateCode: '33',
  pincode: '',
  phone: '',
  email: '',
  notes: '',
  isActive: true
}

export default function Customers(): JSX.Element {
  const { notify } = useToast()
  const [customers, setCustomers] = useState<Customer[]>([])
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<{ id: number | null; input: CustomerInput } | null>(null)
  const [ledgerFor, setLedgerFor] = useState<Customer | null>(null)
  const [ledger, setLedger] = useState<CustomerLedgerEntry[]>([])

  const load = useCallback(async () => {
    setCustomers(await window.api.customers.list(search || undefined))
  }, [search])

  useEffect(() => {
    const timer = setTimeout(load, 200)
    return () => clearTimeout(timer)
  }, [load])

  const openLedger = async (customer: Customer): Promise<void> => {
    setLedgerFor(customer)
    setLedger(await window.api.reports.customerLedger(customer.id))
  }

  const save = async (): Promise<void> => {
    if (!editing) return
    if (!editing.input.name.trim()) {
      notify('Customer name is required.', 'error')
      return
    }
    try {
      if (editing.id === null) {
        await window.api.customers.create(editing.input)
        notify('Customer added.', 'success')
      } else {
        await window.api.customers.update(editing.id, editing.input)
        notify('Customer updated.', 'success')
      }
      setEditing(null)
      load()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Failed to save customer.', 'error')
    }
  }

  const remove = async (customer: Customer): Promise<void> => {
    if (!confirm(`Remove ${customer.name} from the active customer list?`)) return
    await window.api.customers.deactivate(customer.id)
    notify('Customer removed.', 'success')
    load()
  }

  const patch = (changes: Partial<CustomerInput>): void => {
    setEditing((prev) => (prev ? { ...prev, input: { ...prev.input, ...changes } } : prev))
  }

  /** Auto-fill state from a pasted GSTIN so tax type is right without extra typing. */
  const onGstinChange = (gstin: string): void => {
    const code = stateCodeFromGstin(gstin)
    const name = stateNameForCode(code)
    patch(code && name ? { gstin, stateCode: code, state: name } : { gstin })
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Customers</h2>
          <p>{customers.length} active customers</p>
        </div>
        <div className="page-actions">
          <button className="primary" onClick={() => setEditing({ id: null, input: { ...EMPTY_CUSTOMER } })}>
            Add Customer
          </button>
        </div>
      </div>

      <div className="toolbar">
        <input
          placeholder="Search by name, GSTIN or city..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          style={{ minWidth: 320 }}
        />
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Name</th>
                <th>GSTIN</th>
                <th>City</th>
                <th>State</th>
                <th>Phone</th>
                <th>Email</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {customers.map((customer) => (
                <tr key={customer.id}>
                  <td>
                    <strong>{customer.name}</strong>
                  </td>
                  <td className="muted">{customer.gstin || '-'}</td>
                  <td>{customer.city || '-'}</td>
                  <td>{customer.state || '-'}</td>
                  <td>{customer.phone || '-'}</td>
                  <td>{customer.email || '-'}</td>
                  <td>
                    <div className="btn-row">
                      <button className="small" onClick={() => openLedger(customer)}>
                        Ledger
                      </button>
                      <button
                        className="small"
                        onClick={() =>
                          setEditing({
                            id: customer.id,
                            input: {
                              name: customer.name,
                              gstin: customer.gstin,
                              addressLine1: customer.addressLine1,
                              addressLine2: customer.addressLine2,
                              city: customer.city,
                              state: customer.state,
                              stateCode: customer.stateCode,
                              pincode: customer.pincode,
                              phone: customer.phone,
                              email: customer.email,
                              notes: customer.notes,
                              isActive: customer.isActive
                            }
                          })
                        }
                      >
                        Edit
                      </button>
                      <button className="small danger" onClick={() => remove(customer)}>
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {customers.length === 0 && (
            <div className="empty">
              {search ? 'No customers match your search.' : 'No customers yet. Add your first one.'}
            </div>
          )}
        </div>
      </div>

      {editing && (
        <Modal
          title={editing.id === null ? 'Add Customer' : 'Edit Customer'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button onClick={() => setEditing(null)}>Cancel</button>
              <button className="primary" onClick={save}>
                Save
              </button>
            </>
          }
        >
          <div className="form-grid">
            <div className="field full">
              <label>Customer Name *</label>
              <input
                value={editing.input.name}
                onChange={(event) => patch({ name: event.target.value })}
                autoFocus
              />
            </div>
            <div className="field">
              <label>GSTIN</label>
              <input
                value={editing.input.gstin ?? ''}
                onChange={(event) => onGstinChange(event.target.value.toUpperCase())}
                placeholder="33AAAAA0000A1Z5"
              />
            </div>
            <div className="field">
              <label>State</label>
              <select
                value={editing.input.stateCode ?? ''}
                onChange={(event) =>
                  patch({
                    stateCode: event.target.value,
                    state: stateNameForCode(event.target.value) ?? ''
                  })
                }
              >
                <option value="">- Select -</option>
                {GST_STATES.map((state) => (
                  <option key={state.code} value={state.code}>
                    {state.code} - {state.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field full">
              <label>Address Line 1</label>
              <input
                value={editing.input.addressLine1 ?? ''}
                onChange={(event) => patch({ addressLine1: event.target.value })}
              />
            </div>
            <div className="field full">
              <label>Address Line 2</label>
              <input
                value={editing.input.addressLine2 ?? ''}
                onChange={(event) => patch({ addressLine2: event.target.value })}
              />
            </div>
            <div className="field">
              <label>City</label>
              <input
                value={editing.input.city ?? ''}
                onChange={(event) => patch({ city: event.target.value })}
              />
            </div>
            <div className="field">
              <label>Pincode</label>
              <input
                value={editing.input.pincode ?? ''}
                onChange={(event) => patch({ pincode: event.target.value })}
              />
            </div>
            <div className="field">
              <label>Phone</label>
              <input
                value={editing.input.phone ?? ''}
                onChange={(event) => patch({ phone: event.target.value })}
              />
            </div>
            <div className="field">
              <label>Email</label>
              <input
                value={editing.input.email ?? ''}
                onChange={(event) => patch({ email: event.target.value })}
                placeholder="For emailing invoices"
              />
            </div>
            <div className="field full">
              <label>Notes</label>
              <textarea
                value={editing.input.notes ?? ''}
                onChange={(event) => patch({ notes: event.target.value })}
              />
            </div>
          </div>
        </Modal>
      )}

      {ledgerFor && (
        <Modal
          title={`Ledger - ${ledgerFor.name}`}
          wide
          onClose={() => setLedgerFor(null)}
          footer={<button onClick={() => setLedgerFor(null)}>Close</button>}
        >
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Date</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((entry) => (
                  <tr key={entry.invoiceId}>
                    <td>{entry.invoiceNo}</td>
                    <td>{formatDate(entry.invoiceDate)}</td>
                    <td className="num">{formatCurrency(entry.netTotal)}</td>
                    <td>
                      <StatusBadge status={entry.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
              {ledger.length > 0 && (
                <tfoot>
                  <tr>
                    <th colSpan={2}>Total</th>
                    <th className="num">
                      {formatCurrency(ledger.reduce((total, e) => total + e.netTotal, 0))}
                    </th>
                    <th></th>
                  </tr>
                </tfoot>
              )}
            </table>
            {ledger.length === 0 && <div className="empty">No invoices for this customer yet.</div>}
          </div>
        </Modal>
      )}
    </>
  )
}
