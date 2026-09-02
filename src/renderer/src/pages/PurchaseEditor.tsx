import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { CostType, PurchaseInput, Vendor } from '@shared/types'
import { calculateTax } from '@shared/taxCalc'
import { useToast } from '../components/Toast'
import { Icon } from '../components/Icon'
import { formatCurrency, todayIso } from '../lib/format'

interface DraftItem {
  siNo: number
  description: string
  hsnCode: string
  qty: number
  unit: string
  rate: number
}

const blankItem = (siNo: number): DraftItem => ({
  siNo,
  description: '',
  hsnCode: '',
  qty: 1,
  unit: 'Nos',
  rate: 0
})

/** Adding a supplier's bill: the mirror of raising an invoice. */
export default function PurchaseEditor(): JSX.Element {
  const { id } = useParams()
  const navigate = useNavigate()
  const { notify } = useToast()
  const editing = id !== undefined

  const [vendors, setVendors] = useState<Vendor[]>([])
  const [vendorId, setVendorId] = useState<number | null>(null)
  const [vendorName, setVendorName] = useState('')
  const [vendorGstin, setVendorGstin] = useState('')
  const [vendorStateCode, setVendorStateCode] = useState('33')
  const [billNo, setBillNo] = useState('')
  const [billDate, setBillDate] = useState(todayIso())
  const [dueDate, setDueDate] = useState('')
  const [costType, setCostType] = useState<CostType>('goods')
  const [category, setCategory] = useState('')
  const [itcEligible, setItcEligible] = useState(true)
  const [gstRate, setGstRate] = useState(18)
  const [freight, setFreight] = useState(0)
  const [discount, setDiscount] = useState(0)
  const [notes, setNotes] = useState('')
  const [items, setItems] = useState<DraftItem[]>([blankItem(1)])
  const [busy, setBusy] = useState(false)
  const [companyStateCode, setCompanyStateCode] = useState('33')

  useEffect(() => {
    window.api.vendors.list().then(setVendors)
    window.api.settings.get().then((s) => setCompanyStateCode(s.stateCode ?? '33'))
  }, [])

  useEffect(() => {
    if (!editing) return
    window.api.purchases.get(Number(id)).then((purchase) => {
      if (!purchase) {
        notify('That bill no longer exists.', 'error')
        navigate('/purchases')
        return
      }
      setVendorId(purchase.vendorId)
      setVendorName(purchase.vendorName)
      setVendorGstin(purchase.vendorGstin ?? '')
      setVendorStateCode(purchase.vendorStateCode ?? '33')
      setBillNo(purchase.billNo)
      setBillDate(purchase.billDate)
      setDueDate(purchase.dueDate ?? '')
      setCostType(purchase.costType)
      setCategory(purchase.category ?? '')
      setItcEligible(purchase.itcEligible)
      setFreight(purchase.freightCharges)
      setDiscount(purchase.discountAmount)
      setNotes(purchase.notes ?? '')
      setItems(
        purchase.items.length
          ? purchase.items.map((item, index) => ({
              siNo: item.siNo ?? index + 1,
              description: item.description,
              hsnCode: item.hsnCode ?? '',
              qty: item.qty,
              unit: item.unit ?? 'Nos',
              rate: item.rate
            }))
          : [blankItem(1)]
      )
      // Recover the rate that was used, so editing does not silently re-rate it.
      const taxable = purchase.taxableValue
      if (taxable > 0) {
        const tax = purchase.cgstAmount + purchase.sgstAmount + purchase.igstAmount
        setGstRate(Math.round((tax / taxable) * 100))
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const priced = useMemo(
    () => items.map((item) => ({ ...item, amount: Math.round(item.qty * item.rate * 100) / 100 })),
    [items]
  )

  const totals = useMemo(
    () =>
      calculateTax({
        items: priced,
        freightCharges: freight,
        discountAmount: discount,
        gstRate,
        companyStateCode,
        customerStateCode: vendorStateCode
      }),
    [priced, freight, discount, gstRate, companyStateCode, vendorStateCode]
  )

  const pickVendor = (value: string): void => {
    const vendor = vendors.find((v) => v.id === Number(value))
    if (!vendor) {
      setVendorId(null)
      return
    }
    setVendorId(vendor.id)
    setVendorName(vendor.name)
    setVendorGstin(vendor.gstin ?? '')
    setVendorStateCode(vendor.stateCode ?? '33')
    if (vendor.category) setCategory(vendor.category)
    if (vendor.paymentTermsDays > 0 && billDate) {
      const due = new Date(`${billDate}T00:00:00`)
      due.setDate(due.getDate() + vendor.paymentTermsDays)
      setDueDate(due.toISOString().slice(0, 10))
    }
  }

  const patchItem = (index: number, changes: Partial<DraftItem>): void =>
    setItems((current) => current.map((item, i) => (i === index ? { ...item, ...changes } : item)))

  const save = async (): Promise<void> => {
    if (!vendorName.trim()) {
      notify('Choose a vendor.', 'error')
      return
    }
    if (!billNo.trim()) {
      notify("Enter the supplier's bill number.", 'error')
      return
    }
    const usable = priced.filter((item) => item.description.trim() && item.amount > 0)
    if (usable.length === 0) {
      notify('Add at least one line with a description and an amount.', 'error')
      return
    }

    const input: PurchaseInput = {
      billNo: billNo.trim(),
      billDate,
      dueDate: dueDate || null,
      vendorId,
      vendorName: vendorName.trim(),
      vendorGstin: vendorGstin || null,
      vendorStateCode,
      discountAmount: discount,
      freightCharges: freight,
      gstRate,
      itcEligible,
      costType,
      category: category || null,
      notes: notes || null,
      items: usable.map((item, index) => ({
        siNo: index + 1,
        description: item.description.trim(),
        hsnCode: item.hsnCode || null,
        qty: item.qty,
        unit: item.unit,
        rate: item.rate,
        amount: item.amount
      }))
    }

    setBusy(true)
    try {
      if (editing) await window.api.purchases.update(Number(id), input)
      else await window.api.purchases.create(input)
      notify(`Bill ${input.billNo} saved.`, 'success')
      navigate('/purchases')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not save.'
      // The unique index on (vendor, bill number) is what stops the same
      // supplier bill being entered twice and doubling the cost side.
      notify(
        /UNIQUE/i.test(message)
          ? `${vendorName} already has a bill numbered ${billNo}.`
          : message,
        'error'
      )
    } finally {
      setBusy(false)
    }
  }

  const interstate = vendorStateCode !== companyStateCode

  return (
    <>
      <div className="page-header">
        <div>
          <h2>{editing ? `Bill ${billNo}` : 'New Purchase Bill'}</h2>
          <p>Enter the supplier&rsquo;s bill exactly as they issued it</p>
        </div>
        <div className="page-actions">
          <button onClick={() => navigate('/purchases')}>Cancel</button>
          <button className="primary" onClick={save} disabled={busy}>
            <Icon name="check" />
            Save Bill
          </button>
        </div>
      </div>

      <div className="card">
        <p className="card-title">Supplier and bill</p>
        <div className="form-grid">
          <div className="field">
            <label>Vendor *</label>
            <select value={vendorId ?? ''} onChange={(e) => pickVendor(e.target.value)}>
              <option value="">Choose…</option>
              {vendors.map((vendor) => (
                <option key={vendor.id} value={vendor.id}>
                  {vendor.name}
                </option>
              ))}
            </select>
            <span className="hint">
              Not listed? Add them under <strong>Vendors</strong> first.
            </span>
          </div>
          <div className="field">
            <label>Their bill number *</label>
            <input
              value={billNo}
              onChange={(e) => setBillNo(e.target.value)}
              placeholder="FS/2026/881"
            />
          </div>
          <div className="field">
            <label>Bill date</label>
            <input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} />
          </div>
          <div className="field">
            <label>Payment due</label>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            <span className="hint">Used for the ageing in Outstanding.</span>
          </div>
          <div className="field">
            <label>This bill is for</label>
            <select value={costType} onChange={(e) => setCostType(e.target.value as CostType)}>
              <option value="goods">Materials and stock</option>
              <option value="expense">A running cost</option>
            </select>
            <span className="hint">
              Materials count against gross profit; running costs sit below it.
            </span>
          </div>
          <div className="field">
            <label>Category</label>
            <input
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Raw material"
            />
          </div>
          <div className="field">
            <label>GST rate</label>
            <select value={gstRate} onChange={(e) => setGstRate(Number(e.target.value))}>
              {[0, 5, 12, 18, 28].map((rate) => (
                <option key={rate} value={rate}>
                  {rate}%
                </option>
              ))}
            </select>
            <span className="hint">
              {interstate ? 'Interstate — charged as IGST.' : 'Within Tamil Nadu — CGST + SGST.'}
            </span>
          </div>
          <div className="field">
            <label>Input credit</label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={itcEligible}
                onChange={(e) => setItcEligible(e.target.checked)}
              />
              <span>GST on this bill can be claimed</span>
            </label>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <p className="card-title">What was billed</p>
            <p className="card-sub">Line by line, as printed on their bill</p>
          </div>
          <button className="small" onClick={() => setItems([...items, blankItem(items.length + 1)])}>
            <Icon name="plus" />
            Add line
          </button>
        </div>

        <div className="table-wrap">
          <table className="data editable">
            <thead>
              <tr>
                <th style={{ width: 40 }}>#</th>
                <th>Description</th>
                <th style={{ width: 110 }}>HSN</th>
                <th style={{ width: 90 }} className="num">
                  Qty
                </th>
                <th style={{ width: 80 }}>Unit</th>
                <th style={{ width: 110 }} className="num">
                  Rate
                </th>
                <th style={{ width: 120 }} className="num">
                  Amount
                </th>
                <th style={{ width: 40 }} />
              </tr>
            </thead>
            <tbody>
              {priced.map((item, index) => (
                <tr key={index}>
                  <td className="cell-muted">{index + 1}</td>
                  <td>
                    <input
                      value={item.description}
                      onChange={(e) => patchItem(index, { description: e.target.value })}
                      placeholder="EN8 round bar 40mm"
                    />
                  </td>
                  <td>
                    <input
                      value={item.hsnCode}
                      onChange={(e) => patchItem(index, { hsnCode: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      step="0.01"
                      style={{ textAlign: 'right' }}
                      value={item.qty}
                      onChange={(e) => patchItem(index, { qty: Number(e.target.value) || 0 })}
                    />
                  </td>
                  <td>
                    <input
                      value={item.unit}
                      onChange={(e) => patchItem(index, { unit: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      step="0.01"
                      style={{ textAlign: 'right' }}
                      value={item.rate}
                      onChange={(e) => patchItem(index, { rate: Number(e.target.value) || 0 })}
                    />
                  </td>
                  <td className="num">{formatCurrency(item.amount)}</td>
                  <td>
                    {items.length > 1 && (
                      <button
                        className="icon-btn"
                        title="Remove line"
                        onClick={() => setItems(items.filter((_, i) => i !== index))}
                      >
                        <Icon name="trash" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="totals-row">
          <div className="form-grid" style={{ flex: 1 }}>
            <div className="field">
              <label>Freight</label>
              <input
                type="number"
                step="0.01"
                value={freight || ''}
                onChange={(e) => setFreight(Number(e.target.value) || 0)}
              />
            </div>
            <div className="field">
              <label>Discount</label>
              <input
                type="number"
                step="0.01"
                value={discount || ''}
                onChange={(e) => setDiscount(Number(e.target.value) || 0)}
              />
            </div>
            <div className="field full">
              <label>Notes</label>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>

          <div className="totals-panel">
            <div>
              <span>Subtotal</span>
              <span>{formatCurrency(totals.subtotal)}</span>
            </div>
            {discount > 0 && (
              <div>
                <span>Less discount</span>
                <span>−{formatCurrency(totals.discountAmount)}</span>
              </div>
            )}
            {freight > 0 && (
              <div>
                <span>Freight</span>
                <span>{formatCurrency(totals.freightCharges)}</span>
              </div>
            )}
            <div>
              <span>Taxable value</span>
              <span>{formatCurrency(totals.taxableValue)}</span>
            </div>
            {interstate ? (
              <div>
                <span>IGST @ {totals.igstRate}%</span>
                <span>{formatCurrency(totals.igstAmount)}</span>
              </div>
            ) : (
              <>
                <div>
                  <span>CGST @ {totals.cgstRate}%</span>
                  <span>{formatCurrency(totals.cgstAmount)}</span>
                </div>
                <div>
                  <span>SGST @ {totals.sgstRate}%</span>
                  <span>{formatCurrency(totals.sgstAmount)}</span>
                </div>
              </>
            )}
            {totals.roundOff !== 0 && (
              <div>
                <span>Round off</span>
                <span>{formatCurrency(totals.roundOff)}</span>
              </div>
            )}
            <div className="grand">
              <span>Bill total</span>
              <span>{formatCurrency(totals.netTotal)}</span>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
