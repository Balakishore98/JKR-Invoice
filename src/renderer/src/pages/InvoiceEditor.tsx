import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { CompanySettings, Customer, LineItem } from '@shared/types'
import type { InvoiceFormInput } from '@shared/api'
import { calculateTax } from '@shared/taxCalc'
import { LineItemsEditor, emptyLineItem } from '../components/LineItemsEditor'
import { useToast } from '../components/Toast'
import { formatCurrency, todayIso } from '../lib/format'

function buildEmptyForm(): InvoiceFormInput {
  return {
    invoiceDate: todayIso(),
    customerId: null,
    customerName: '',
    customerAddress: null,
    customerGstin: null,
    customerState: null,
    customerStateCode: null,
    poNumber: null,
    poDate: null,
    dcNumber: null,
    dcDate: null,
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

export default function InvoiceEditor(): JSX.Element {
  const { id } = useParams()
  const navigate = useNavigate()
  const { notify } = useToast()
  const isEditing = id !== undefined

  const [settings, setSettings] = useState<CompanySettings | null>(null)
  const [customers, setCustomers] = useState<Customer[]>([])
  const [form, setForm] = useState<InvoiceFormInput>(buildEmptyForm)
  const [invoiceNo, setInvoiceNo] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    window.api.settings.get().then(setSettings)
    window.api.customers.list().then(setCustomers)
  }, [])

  useEffect(() => {
    if (!isEditing) return
    window.api.invoices.get(Number(id)).then((invoice) => {
      if (!invoice) return
      setInvoiceNo(invoice.invoiceNo)
      setForm({
        invoiceDate: invoice.invoiceDate,
        customerId: invoice.customerId,
        customerName: invoice.customerName,
        customerAddress: invoice.customerAddress,
        customerGstin: invoice.customerGstin,
        customerState: invoice.customerState,
        customerStateCode: invoice.customerStateCode,
        poNumber: invoice.poNumber,
        poDate: invoice.poDate,
        dcNumber: invoice.dcNumber,
        dcDate: invoice.dcDate,
        freightCharges: invoice.freightCharges,
        discountAmount: invoice.discountAmount,
        notes: invoice.notes,
        items: invoice.items.length > 0 ? invoice.items : [emptyLineItem(1)]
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

  const patch = (changes: Partial<InvoiceFormInput>): void => {
    setForm((prev) => ({ ...prev, ...changes }))
  }

  const selectCustomer = (customerId: string): void => {
    if (!customerId) {
      patch({
        customerId: null,
        customerName: '',
        customerAddress: null,
        customerGstin: null,
        customerState: null,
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
      customerState: customer.state,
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
      const payload: InvoiceFormInput = { ...form, items: validItems as LineItem[] }
      if (isEditing) {
        await window.api.invoices.update(Number(id), payload)
        notify('Invoice updated.', 'success')
      } else {
        const created = await window.api.invoices.create(payload)
        notify(`Invoice #${created.invoiceNo} created.`, 'success')
      }
      navigate('/invoices')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Failed to save invoice.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const taxLabel = totals && totals.igstAmount > 0 ? 'Interstate (IGST)' : 'Intrastate (CGST + SGST)'

  return (
    <>
      <div className="page-header">
        <div>
          <h2>{isEditing ? `Invoice #${invoiceNo ?? ''}` : 'New Invoice'}</h2>
          <p>
            {isEditing
              ? 'Editing an existing invoice'
              : `Next invoice number: ${settings?.nextInvoiceNo ?? '...'}`}
          </p>
        </div>
        <div className="page-actions">
          <button onClick={() => navigate('/invoices')}>Cancel</button>
          <button className="primary" onClick={save} disabled={saving}>
            {saving ? 'Saving...' : 'Save Invoice'}
          </button>
        </div>
      </div>

      <div className="card">
        <p className="card-title">Customer &amp; Invoice Details</p>
        <div className="form-grid">
          <div className="field">
            <label>Customer *</label>
            <select value={form.customerId ?? ''} onChange={(event) => selectCustomer(event.target.value)}>
              <option value="">- Select customer -</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Invoice Date</label>
            <input
              type="date"
              value={form.invoiceDate}
              onChange={(event) => patch({ invoiceDate: event.target.value })}
            />
          </div>
          <div className="field">
            <label>GSTIN</label>
            <input value={form.customerGstin ?? ''} readOnly className="muted" />
          </div>
          <div className="field full">
            <label>Billing Address</label>
            <textarea
              value={form.customerAddress ?? ''}
              onChange={(event) => patch({ customerAddress: event.target.value })}
              rows={3}
            />
          </div>
          <div className="field">
            <label>Your P.O. / D.C. No.</label>
            <input
              value={form.poNumber ?? ''}
              onChange={(event) => patch({ poNumber: event.target.value })}
            />
          </div>
          <div className="field">
            <label>P.O. Date</label>
            <input
              type="date"
              value={form.poDate ?? ''}
              onChange={(event) => patch({ poDate: event.target.value || null })}
            />
          </div>
          <div className="field">
            <label>Our D.C. No.</label>
            <input
              value={form.dcNumber ?? ''}
              onChange={(event) => patch({ dcNumber: event.target.value })}
            />
          </div>
          <div className="field">
            <label>D.C. Date</label>
            <input
              type="date"
              value={form.dcDate ?? ''}
              onChange={(event) => patch({ dcDate: event.target.value || null })}
            />
          </div>
        </div>
      </div>

      <div className="card">
        <p className="card-title">Line Items</p>
        <LineItemsEditor items={form.items} onChange={(items) => patch({ items })} />
      </div>

      <div className="card">
        <p className="card-title">Totals &mdash; {taxLabel}</p>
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
            <label>Notes</label>
            <input
              value={form.notes ?? ''}
              onChange={(event) => patch({ notes: event.target.value })}
              placeholder="Optional note shown on your records"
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
            {totals.roundOff !== 0 && (
              <div className="row">
                <span>Round Off</span>
                <span>{formatCurrency(totals.roundOff)}</span>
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
