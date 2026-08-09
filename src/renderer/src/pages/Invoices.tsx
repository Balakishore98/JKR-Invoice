import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Customer, DocStatus, Invoice } from '@shared/types'
import { Modal } from '../components/Modal'
import { CustomerFilter } from '../components/CustomerFilter'
import {
  PeriodFilter,
  defaultPeriod,
  periodLabel,
  periodRange,
  type PeriodValue
} from '../components/PeriodFilter'
import { StatusBadge } from '../components/StatusBadge'
import { RowMenu } from '../components/RowMenu'
import { EmptyState } from '../components/EmptyState'
import { Icon } from '../components/Icon'
import { useToast } from '../components/Toast'
import { formatCurrency, formatDate } from '../lib/format'

const STATUS_OPTIONS: DocStatus[] = ['issued', 'paid', 'overdue', 'cancelled']

// Enough for any realistic period; the header says so when it is reached.
const ROW_LIMIT = 1000

export default function Invoices(): JSX.Element {
  const { notify } = useToast()
  const navigate = useNavigate()
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<'' | DocStatus>('')
  const [customers, setCustomers] = useState<Customer[]>([])
  const [customerId, setCustomerId] = useState<number | null>(null)
  const [period, setPeriod] = useState<PeriodValue>(defaultPeriod)
  const [emailing, setEmailing] = useState<{ invoice: Invoice; to: string } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    window.api.customers.list().then(setCustomers)
  }, [])

  const load = useCallback(async () => {
    const range = periodRange(period)
    setInvoices(
      await window.api.invoices.list({
        search: search || undefined,
        status: status || undefined,
        customerId: customerId ?? undefined,
        fromDate: range?.fromDate,
        toDate: range?.toDate,
        limit: ROW_LIMIT
      })
    )
  }, [search, status, customerId, period])

  useEffect(() => {
    const timer = setTimeout(load, 200)
    return () => clearTimeout(timer)
  }, [load])

  const changeStatus = async (invoice: Invoice, next: DocStatus): Promise<void> => {
    await window.api.invoices.setStatus(invoice.id, next)
    notify(`Invoice #${invoice.invoiceNo} marked ${next}.`, 'success')
    load()
  }

  const remove = async (invoice: Invoice): Promise<void> => {
    const warning = [
      `Permanently delete invoice #${invoice.invoiceNo} (${invoice.customerName}, Rs. ${invoice.netTotal})?`,
      '',
      'This cannot be undone. If the invoice has already been filed with GST,',
      'cancel it instead so the number stays on record.'
    ].join('\n')
    if (!confirm(warning)) return
    try {
      await window.api.invoices.delete(invoice.id)
      notify(`Invoice #${invoice.invoiceNo} deleted.`, 'success')
      load()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Failed to delete invoice.', 'error')
    }
  }

  const savePdf = async (invoice: Invoice): Promise<void> => {
    setBusy(true)
    try {
      const path = await window.api.invoices.savePdf(invoice.id)
      if (path) notify(`Saved to ${path}`, 'success')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Failed to save PDF.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const openEmail = async (invoice: Invoice): Promise<void> => {
    let to = ''
    if (invoice.customerId) {
      const customer = await window.api.customers.get(invoice.customerId)
      to = customer?.email ?? ''
    }
    setEmailing({ invoice, to })
  }

  const sendEmail = async (): Promise<void> => {
    if (!emailing) return
    if (!emailing.to.trim()) {
      notify('Enter a recipient email address.', 'error')
      return
    }
    setBusy(true)
    try {
      const result = await window.api.invoices.email({
        id: emailing.invoice.id,
        to: emailing.to.trim()
      })
      notify(result.message, result.ok ? 'success' : 'error')
      if (result.ok) {
        setEmailing(null)
        load()
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Invoices</h2>
          <p>
            {invoices.length === ROW_LIMIT ? `First ${ROW_LIMIT}` : invoices.length} invoices ·{' '}
            {periodLabel(period)}
            {invoices.length > 0 &&
              ` · Rs. ${Math.round(
                invoices
                  .filter((i) => i.status !== 'cancelled')
                  .reduce((sum, i) => sum + i.netTotal, 0)
              ).toLocaleString('en-IN')}`}
            {invoices.length === ROW_LIMIT && ' — narrow the period to see the rest'}
          </p>
        </div>
        <div className="page-actions">
          <button className="primary" onClick={() => navigate('/invoices/new')}>
            <Icon name="plus" />
            New Invoice
          </button>
        </div>
      </div>

      <div className="toolbar">
        <span className="search-field">
          <Icon name="search" />
          <input
            placeholder="Search invoice number or customer"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            style={{ minWidth: 268 }}
          />
        </span>
        <select value={status} onChange={(event) => setStatus(event.target.value as DocStatus | '')}>
          <option value="">All statuses</option>
          {STATUS_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
        <CustomerFilter customers={customers} value={customerId} onChange={setCustomerId} />
        <PeriodFilter value={period} onChange={setPeriod} />
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Invoice #</th>
                <th>Date</th>
                <th>Customer</th>
                <th className="num">Taxable</th>
                <th className="num">Tax</th>
                <th className="num">Net Total</th>
                <th>Status</th>
                <th style={{ width: 44 }}></th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((invoice) => (
                <tr key={invoice.id}>
                  <td>
                    <Link to={`/invoices/${invoice.id}`}>
                      <strong>{invoice.invoiceNo}</strong>
                    </Link>
                    {invoice.source === 'legacy_import' && (
                      <span className="cell-muted" style={{ fontSize: 11 }} title="Imported from the Excel records">
                        {' '}
                        archive
                      </span>
                    )}
                  </td>
                  <td className="cell-muted">{formatDate(invoice.invoiceDate)}</td>
                  <td>{invoice.customerName}</td>
                  <td className="num">{formatCurrency(invoice.subtotal)}</td>
                  <td className="num">
                    {formatCurrency(invoice.cgstAmount + invoice.sgstAmount + invoice.igstAmount)}
                  </td>
                  <td className="num">
                    <strong>{formatCurrency(invoice.netTotal)}</strong>
                  </td>
                  <td>
                    <StatusBadge status={invoice.status} />
                  </td>
                  <td className="right">
                    <RowMenu
                      disabled={busy}
                      actions={[
                        {
                          label: 'Print',
                          icon: 'print',
                          onSelect: () => window.api.invoices.print(invoice.id)
                        },
                        { label: 'Save as PDF', icon: 'pdf', onSelect: () => savePdf(invoice) },
                        { label: 'Email to customer', icon: 'mail', onSelect: () => openEmail(invoice) },
                        {
                          label: 'Mark as paid',
                          icon: 'check',
                          separated: true,
                          hidden: invoice.status === 'paid',
                          onSelect: () => changeStatus(invoice, 'paid')
                        },
                        {
                          label: 'Cancel invoice',
                          icon: 'ban',
                          hidden: invoice.status === 'cancelled',
                          onSelect: () => changeStatus(invoice, 'cancelled')
                        },
                        {
                          label: 'Delete permanently',
                          icon: 'trash',
                          danger: true,
                          separated: true,
                          onSelect: () => remove(invoice)
                        }
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {invoices.length === 0 && (
            <EmptyState
              icon="invoice"
              title={
                search || status || customerId
                  ? 'No invoices match these filters'
                  : `No invoices in ${periodLabel(period)}`
              }
              hint={
                search || status || customerId
                  ? 'Try widening the period or clearing a filter.'
                  : 'Choose a different period, or raise a new invoice.'
              }
            />
          )}
        </div>
      </div>

      {emailing && (
        <Modal
          title={`Email Invoice #${emailing.invoice.invoiceNo}`}
          onClose={() => setEmailing(null)}
          footer={
            <>
              <button onClick={() => setEmailing(null)}>Cancel</button>
              <button className="primary" onClick={sendEmail} disabled={busy}>
                {busy ? 'Sending...' : 'Send'}
              </button>
            </>
          }
        >
          <div className="form-grid">
            <div className="field full">
              <label>To</label>
              <input
                value={emailing.to}
                onChange={(event) =>
                  setEmailing((prev) => (prev ? { ...prev, to: event.target.value } : prev))
                }
                placeholder="customer@example.com"
                autoFocus
              />
            </div>
            <div className="field full">
              <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
                The invoice PDF will be attached automatically and sent from your configured Gmail
                account.
              </p>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
