import { useEffect, useState } from 'react'
import type { Vendor, VendorInput } from '@shared/types'
import { useToast } from '../components/Toast'
import { Icon } from '../components/Icon'
import { EmptyState } from '../components/EmptyState'
import { GST_STATES, stateNameForCode } from '../lib/gstStates'

const BLANK: VendorInput = {
  name: '',
  gstin: null,
  addressLine1: null,
  addressLine2: null,
  city: null,
  state: 'Tamil Nadu',
  stateCode: '33',
  pincode: null,
  phone: null,
  email: null,
  contactPerson: null,
  category: null,
  paymentTermsDays: 30,
  openingBalance: 0,
  notes: null
}

/** What JKR actually buys, so the P&L can group spend without free text. */
const CATEGORIES = [
  'Raw material',
  'Carbide / inserts',
  'Tooling',
  'Job work',
  'Heat treatment',
  'Grinding',
  'Consumables',
  'Packing material',
  'Transport',
  'Utilities',
  'Services',
  'Other'
]

export default function Vendors(): JSX.Element {
  const { notify } = useToast()
  const [vendors, setVendors] = useState<Vendor[]>([])
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Vendor | null>(null)
  const [draft, setDraft] = useState<VendorInput>(BLANK)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const refresh = async (term = search): Promise<void> => {
    setVendors(await window.api.vendors.list(term || undefined))
  }

  useEffect(() => {
    refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => refresh(search), 200)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  const startNew = (): void => {
    setEditing(null)
    setDraft(BLANK)
    setOpen(true)
  }

  const startEdit = (vendor: Vendor): void => {
    setEditing(vendor)
    const { id, createdAt, updatedAt, isActive, ...rest } = vendor
    void id
    void createdAt
    void updatedAt
    void isActive
    setDraft(rest)
    setOpen(true)
  }

  const patch = (changes: Partial<VendorInput>): void =>
    setDraft((current) => ({ ...current, ...changes }))

  const save = async (): Promise<void> => {
    if (!draft.name.trim()) {
      notify('A vendor needs a name.', 'error')
      return
    }
    setBusy(true)
    try {
      if (editing) {
        await window.api.vendors.update(editing.id, draft)
        notify(`${draft.name} updated.`, 'success')
      } else {
        await window.api.vendors.create(draft)
        notify(`${draft.name} added.`, 'success')
      }
      setOpen(false)
      refresh()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not save.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (vendor: Vendor): Promise<void> => {
    if (!confirm(`Remove ${vendor.name} from the vendor list?\n\nTheir purchase bills are kept.`)) {
      return
    }
    await window.api.vendors.deactivate(vendor.id)
    notify(`${vendor.name} removed.`, 'success')
    refresh()
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Vendors</h2>
          <p>Who JKR buys from &mdash; materials, tooling, job work and services</p>
        </div>
        <div className="page-actions">
          <button className="primary" onClick={startNew}>
            <Icon name="plus" />
            New Vendor
          </button>
        </div>
      </div>

      <div className="card">
        <div className="toolbar">
          <div className="search-field" style={{ flex: 1 }}>
            <Icon name="search" />
            <input
              placeholder="Search by name, GSTIN, city or category"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {vendors.length === 0 ? (
          <EmptyState
            icon="vendors"
            title={search ? 'No vendors match that' : 'No vendors yet'}
            hint={
              search
                ? 'Try a shorter search.'
                : 'Add the suppliers you buy from, then record their bills to build the cost side of the profit and loss.'
            }
            action={
              search ? undefined : (
                <button className="primary" onClick={startNew}>
                  <Icon name="plus" />
                  New Vendor
                </button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Vendor</th>
                  <th>Category</th>
                  <th>GSTIN</th>
                  <th>Place</th>
                  <th>Contact</th>
                  <th className="num">Terms</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {vendors.map((vendor) => (
                  <tr key={vendor.id}>
                    <td>
                      <strong>{vendor.name}</strong>
                      {vendor.contactPerson && (
                        <div className="cell-muted">{vendor.contactPerson}</div>
                      )}
                    </td>
                    <td className="cell-muted">{vendor.category ?? '—'}</td>
                    <td className="cell-muted">{vendor.gstin ?? '—'}</td>
                    <td className="cell-muted">
                      {vendor.city ?? '—'}
                      {vendor.stateCode && vendor.stateCode !== '33' && (
                        <div className="cell-muted">{stateNameForCode(vendor.stateCode)}</div>
                      )}
                    </td>
                    <td className="cell-muted">
                      {vendor.phone ?? '—'}
                      {vendor.email && <div className="cell-muted">{vendor.email}</div>}
                    </td>
                    <td className="num cell-muted">
                      {vendor.paymentTermsDays > 0 ? `${vendor.paymentTermsDays} days` : '—'}
                    </td>
                    <td className="row-actions">
                      <button className="icon-btn" title="Edit" onClick={() => startEdit(vendor)}>
                        <Icon name="edit" />
                      </button>
                      <button className="icon-btn" title="Remove" onClick={() => remove(vendor)}>
                        <Icon name="trash" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {open && (
        <div className="modal-backdrop" onClick={() => setOpen(false)}>
          <div className="modal wide" onClick={(e) => e.stopPropagation()}>
            <h3>{editing ? `Edit ${editing.name}` : 'New Vendor'}</h3>

            <div className="form-grid">
              <div className="field full">
                <label>Vendor name *</label>
                <input
                  value={draft.name}
                  autoFocus
                  onChange={(e) => patch({ name: e.target.value })}
                  placeholder="FALCON STEEL INDIA"
                />
              </div>

              <div className="field">
                <label>GSTIN</label>
                <input
                  value={draft.gstin ?? ''}
                  onChange={(e) => {
                    const gstin = e.target.value.toUpperCase()
                    // The first two digits of a GSTIN are the state code, which
                    // is what decides IGST vs CGST+SGST on their bills.
                    const code = gstin.slice(0, 2)
                    patch(
                      /^\d{2}$/.test(code)
                        ? { gstin, stateCode: code, state: stateNameForCode(code) }
                        : { gstin }
                    )
                  }}
                  placeholder="33AABCF1234M1Z5"
                />
                <span className="hint">Sets the state, which decides IGST vs CGST/SGST.</span>
              </div>
              <div className="field">
                <label>Supplies</label>
                <select
                  value={draft.category ?? ''}
                  onChange={(e) => patch({ category: e.target.value || null })}
                >
                  <option value="">Not set</option>
                  {CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field full">
                <label>Address</label>
                <input
                  value={draft.addressLine1 ?? ''}
                  onChange={(e) => patch({ addressLine1: e.target.value || null })}
                  placeholder="Street and area"
                />
              </div>
              <div className="field full">
                <input
                  value={draft.addressLine2 ?? ''}
                  onChange={(e) => patch({ addressLine2: e.target.value || null })}
                  placeholder="Line 2 (optional)"
                />
              </div>

              <div className="field">
                <label>City</label>
                <input
                  value={draft.city ?? ''}
                  onChange={(e) => patch({ city: e.target.value || null })}
                />
              </div>
              <div className="field">
                <label>State</label>
                <select
                  value={draft.stateCode ?? ''}
                  onChange={(e) =>
                    patch({
                      stateCode: e.target.value || null,
                      state: stateNameForCode(e.target.value)
                    })
                  }
                >
                  {GST_STATES.map((state) => (
                    <option key={state.code} value={state.code}>
                      {state.code} &mdash; {state.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Pincode</label>
                <input
                  value={draft.pincode ?? ''}
                  onChange={(e) => patch({ pincode: e.target.value || null })}
                />
              </div>

              <div className="field">
                <label>Contact person</label>
                <input
                  value={draft.contactPerson ?? ''}
                  onChange={(e) => patch({ contactPerson: e.target.value || null })}
                />
              </div>
              <div className="field">
                <label>Phone</label>
                <input
                  value={draft.phone ?? ''}
                  onChange={(e) => patch({ phone: e.target.value || null })}
                />
              </div>
              <div className="field">
                <label>Email</label>
                <input
                  value={draft.email ?? ''}
                  onChange={(e) => patch({ email: e.target.value || null })}
                />
              </div>

              <div className="field">
                <label>Payment terms</label>
                <input
                  type="number"
                  min={0}
                  value={draft.paymentTermsDays}
                  onChange={(e) => patch({ paymentTermsDays: Number(e.target.value) || 0 })}
                />
                <span className="hint">Days. Used to work out when a bill is overdue.</span>
              </div>
              <div className="field full">
                <label>Notes</label>
                <input
                  value={draft.notes ?? ''}
                  onChange={(e) => patch({ notes: e.target.value || null })}
                />
              </div>
            </div>

            <div className="modal-actions">
              <button onClick={() => setOpen(false)}>Cancel</button>
              <button className="primary" onClick={save} disabled={busy}>
                {editing ? 'Save Changes' : 'Add Vendor'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
