import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { CompanySettings, Customer, LineItem } from '@shared/types'
import type { QuotationFormInput } from '@shared/api'
import { calculateTax } from '@shared/taxCalc'
import { LineItemsEditor, emptyLineItem } from '../components/LineItemsEditor'
import { useToast } from '../components/Toast'
import { formatCurrency, todayIso } from '../lib/format'

function buildEmptyForm(): QuotationFormInput {
  return {
    quotationDate: todayIso(),
    validUntil: null,
    customerId: null,
    customerName: '',
    customerAddress: null,
    customerGstin: null,
    customerStateCode: null,
    freightCharges: 0,
    discountAmount: 0,
    notes: null,
    items: [emptyLineItem(1)]
  }
}

function customerAddressText(customer: Customer): string {
  return [
    customer.addressLine1,
    customer.addressLine2,
    [customer.city, customer.pincode].filter(Boolean).join(' - ')
  ]
    .filter((part) => part && part.trim())
    .join('\n')
}

export default function QuotationEditor(): JSX.Element {
  const { id } = useParams()
  const navigate = useNavigate()
  const { notify } = useToast()
  const isEditing = id !== undefined

  const [settings, setSettings] = useState<CompanySettings | null>(null)
  const [customers, setCustomers] = useState<Customer[]>([])
  const [form, setForm] = useState<QuotationFormInput>(buildEmptyForm)
  const [quotationNo, setQuotationNo] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    window.api.settings.get().then(setSettings)
    window.api.customers.list().then(setCustomers)
  }, [])

  useEffect(() => {
    if (!isEditing) return
    window.api.quotations.get(Number(id)).then((quotation) => {
      if (!quotation) return
      setQuotationNo(quotation.quotationNo)
      setForm({
        quotationDate: quotation.quotationDate,
        validUntil: quotation.validUntil,
        customerId: quotation.customerId,
        customerName: quotation.customerName,
        customerAddress: quotation.customerAddress,
        customerGstin: quotation.customerGstin,
        customerStateCode: null,
        freightCharges: quotation.freightCharges,
        discountAmount: quotation.discountAmount,
        notes: quotation.notes,
        items: quotation.items.length > 0 ? quotation.items : [emptyLineItem(1)]
      })
    })
  }, [id, isEditing])

  const totals = useMemo(() => {
    if (!settings) return null
    return calculateTax({
      items: form.items,
      freightCharges: form.freightCharges || 0,
      discountAmount: form.discountAmount || 0,
      gstRate: settings.defaultGstRate,
      companyStateCode: settings.stateCode,
      customerStateCode: form.customerStateCode
    })
  }, [form.items, form.freightCharges, form.discountAmount, form.customerStateCode, settings])

  const patch = (changes: Partial<QuotationFormInput>): void => {
    setForm((prev) => ({ ...prev, ...changes }))
  }

  const selectCustomer = (customerId: string): void => {
    if (!customerId) {
      patch({
        customerId: null,
        customerName: '',
        customerAddress: null,
        customerGstin: null,
        customerStateCode: null
      })
      return
    }
    const customer = customers.find((c) => c.id === Number(customerId))
    if (!customer) return
    patch({
      customerId: customer.id,
      customerName: customer.name,
      customerAddress: customerAddressText(customer),
      customerGstin: customer.gstin,
      customerStateCode: customer.stateCode
    })
  }

  const save = async (): Promise<void> => {
    if (!form.customerName.trim()) {
      notify('Select or enter a customer.', 'error')
      return
    }
    const validItems = form.items.filter((item) => item.description.trim() && item.qty > 0)
    if (validItems.length === 0) {
      notify('Add at least one line item with a description and quantity.', 'error')
      return
    }

    setSaving(true)
    try {
      const payload: QuotationFormInput = { ...form, items: validItems as LineItem[] }
      if (isEditing) {
        await window.api.quotations.update(Number(id), payload)
        notify('Quotation updated.', 'success')
      } else {
        const created = await window.api.quotations.create(payload)
        notify(`Quotation ${created.quotationNo} created.`, 'success')
      }
      navigate('/quotations')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Failed to save quotation.', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h2>{isEditing ? `Quotation ${quotationNo ?? ''}` : 'New Quotation'}</h2>
          <p>{isEditing ? 'Editing an existing quotation' : 'Prepare a quote to send to a customer'}</p>
        </div>
        <div className="page-actions">
          <button onClick={() => navigate('/quotations')}>Cancel</button>
          <button className="primary" onClick={save} disabled={saving}>
            {saving ? 'Saving...' : 'Save Quotation'}
          </button>
        </div>
      </div>

      <div className="card">
        <p className="card-title">Customer &amp; Quotation Details</p>
        <div className="form-grid">
          <div className="field">
            <label>Customer *</label>
            <select
              value={form.customerId ?? ''}
              onChange={(event) => selectCustomer(event.target.value)}
            >
              <option value="">- Select customer -</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Quotation Date</label>
            <input
              type="date"
              value={form.quotationDate}
              onChange={(event) => patch({ quotationDate: event.target.value })}
            />
          </div>
          <div className="field">
            <label>Valid Until</label>
            <input
              type="date"
              value={form.validUntil ?? ''}
              onChange={(event) => patch({ validUntil: event.target.value || null })}
            />
          </div>
          <div className="field full">
            <label>Address</label>
            <textarea
              value={form.customerAddress ?? ''}
              onChange={(event) => patch({ customerAddress: event.target.value })}
              rows={3}
            />
          </div>
        </div>
      </div>

      <div className="card">
        <p className="card-title">Line Items</p>
        <LineItemsEditor items={form.items} onChange={(items) => patch({ items })} />
      </div>

      <div className="card">
        <p className="card-title">Totals</p>
        <div className="form-grid" style={{ marginBottom: 16 }}>
          <div className="field">
            <label>Freight Charges</label>
            <input
              className="num"
              type="number"
              step="any"
              value={form.freightCharges}
              onChange={(event) => patch({ freightCharges: Number(event.target.value) || 0 })}
            />
          </div>
          <div className="field">
            <label>Discount (Rs.)</label>
            <input
              className="num"
              type="number"
              step="any"
              value={form.discountAmount}
              onChange={(event) => patch({ discountAmount: Number(event.target.value) || 0 })}
            />
          </div>
          <div className="field full">
            <label>Notes / Terms</label>
            <textarea
              value={form.notes ?? ''}
              onChange={(event) => patch({ notes: event.target.value })}
              placeholder="Delivery terms, payment terms, validity notes..."
            />
          </div>
        </div>

        {totals && (
          <div className="totals-panel">
            {(totals.freightCharges > 0 || totals.discountAmount > 0) && (
              <>
                <div className="row">
                  <span>Goods Value</span>
                  <span>{formatCurrency(totals.subtotal)}</span>
                </div>
                {totals.discountAmount > 0 && (
                  <div className="row">
                    <span>Less: Discount</span>
                    <span>- {formatCurrency(totals.discountAmount)}</span>
                  </div>
                )}
                {totals.freightCharges > 0 && (
                  <div className="row">
                    <span>Add: Freight</span>
                    <span>{formatCurrency(totals.freightCharges)}</span>
                  </div>
                )}
              </>
            )}
            <div className="row">
              <span>Taxable Value</span>
              <span>{formatCurrency(totals.taxableValue)}</span>
            </div>
            {totals.cgstAmount > 0 && (
              <>
                <div className="row">
                  <span>CGST @ {totals.cgstRate}%</span>
                  <span>{formatCurrency(totals.cgstAmount)}</span>
                </div>
                <div className="row">
                  <span>SGST @ {totals.sgstRate}%</span>
                  <span>{formatCurrency(totals.sgstAmount)}</span>
                </div>
              </>
            )}
            {totals.igstAmount > 0 && (
              <div className="row">
                <span>IGST @ {totals.igstRate}%</span>
                <span>{formatCurrency(totals.igstAmount)}</span>
              </div>
            )}
            <div className="row net">
              <span>Net Total</span>
              <span>Rs. {formatCurrency(totals.netTotal)}</span>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
