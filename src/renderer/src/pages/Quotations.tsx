import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Customer, Quotation } from '@shared/types'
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

export default function Quotations(): JSX.Element {
  const { notify } = useToast()
  const navigate = useNavigate()
  const [quotations, setQuotations] = useState<Quotation[]>([])
  const [search, setSearch] = useState('')
  const [customers, setCustomers] = useState<Customer[]>([])
  const [customerId, setCustomerId] = useState<number | null>(null)
  const [period, setPeriod] = useState<PeriodValue>(defaultPeriod)
  const [emailing, setEmailing] = useState<{ quotation: Quotation; to: string } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    window.api.customers.list().then(setCustomers)
  }, [])

  const load = useCallback(async () => {
    const range = periodRange(period)
    setQuotations(
      await window.api.quotations.list({
        search: search || undefined,
        customerId: customerId ?? undefined,
        fromDate: range?.fromDate,
        toDate: range?.toDate
      })
    )
  }, [search, customerId, period])

  useEffect(() => {
    const timer = setTimeout(load, 200)
    return () => clearTimeout(timer)
  }, [load])

  const convert = async (quotation: Quotation): Promise<void> => {
    if (!confirm(`Convert quotation ${quotation.quotationNo} into a tax invoice?`)) return
    try {
      const invoice = await window.api.quotations.convertToInvoice(quotation.id)
      notify(`Created invoice #${invoice.invoiceNo}.`, 'success')
      navigate(`/invoices/${invoice.id}`)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Failed to convert.', 'error')
    }
  }

  const remove = async (quotation: Quotation): Promise<void> => {
    if (!confirm(`Permanently delete quotation ${quotation.quotationNo}? This cannot be undone.`)) {
      return
    }
    try {
      await window.api.quotations.delete(quotation.id)
      notify(`Quotation ${quotation.quotationNo} deleted.`, 'success')
      load()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Failed to delete quotation.', 'error')
    }
  }

  const savePdf = async (quotation: Quotation): Promise<void> => {
    setBusy(true)
    try {
      const path = await window.api.quotations.savePdf(quotation.id)
      if (path) notify(`Saved to ${path}`, 'success')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Failed to save PDF.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const openEmail = async (quotation: Quotation): Promise<void> => {
    let to = ''
    if (quotation.customerId) {
      const customer = await window.api.customers.get(quotation.customerId)
      to = customer?.email ?? ''
    }
    setEmailing({ quotation, to })
  }

  const sendEmail = async (): Promise<void> => {
    if (!emailing) return
    if (!emailing.to.trim()) {
      notify('Enter a recipient email address.', 'error')
      return
    }
    setBusy(true)
    try {
      const result = await window.api.quotations.email({
        id: emailing.quotation.id,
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
          <h2>Quotations</h2>
          <p>
            {quotations.length} quotations · {periodLabel(period)}
          </p>
        </div>
        <div className="page-actions">
          <button className="primary" onClick={() => navigate('/quotations/new')}>
            <Icon name="plus" />
            New Quotation
          </button>
        </div>
      </div>

      <div className="toolbar">
        <span className="search-field">
          <Icon name="search" />
          <input
            placeholder="Search quotation number or customer"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            style={{ minWidth: 268 }}
          />
        </span>
        <CustomerFilter customers={customers} value={customerId} onChange={setCustomerId} />
        <PeriodFilter value={period} onChange={setPeriod} />
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Quotation #</th>
                <th>Date</th>
                <th>Customer</th>
                <th className="num">Net Total</th>
                <th>Status</th>
                <th style={{ width: 44 }}></th>
              </tr>
            </thead>
            <tbody>
              {quotations.map((quotation) => (
                <tr key={quotation.id}>
                  <td>
                    <Link to={`/quotations/${quotation.id}`}>
                      <strong>{quotation.quotationNo}</strong>
                    </Link>
                  </td>
                  <td className="cell-muted">{formatDate(quotation.quotationDate)}</td>
                  <td>{quotation.customerName}</td>
                  <td className="num">
                    <strong>{formatCurrency(quotation.netTotal)}</strong>
                  </td>
                  <td>
                    <StatusBadge status={quotation.status} />
                  </td>
                  <td className="right">
                    <RowMenu
                      disabled={busy}
                      actions={[
                        {
                          label: 'Print',
                          icon: 'print',
                          onSelect: () => window.api.quotations.print(quotation.id)
                        },
                        { label: 'Save as PDF', icon: 'pdf', onSelect: () => savePdf(quotation) },
                        {
                          label: 'Email to customer',
                          icon: 'mail',
                          onSelect: () => openEmail(quotation)
                        },
                        {
                          label: 'Convert to invoice',
                          icon: 'invoice',
                          separated: true,
                          hidden: quotation.status === 'converted',
                          onSelect: () => convert(quotation)
                        },
                        {
                          label: 'Delete permanently',
                          icon: 'trash',
                          danger: true,
                          separated: true,
                          onSelect: () => remove(quotation)
                        }
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {quotations.length === 0 && (
            <EmptyState
              icon="quote"
              title={
                search || customerId
                  ? 'No quotations match these filters'
                  : `No quotations in ${periodLabel(period)}`
              }
              hint="Prepare a quote and convert it to an invoice once accepted."
            />
          )}
        </div>
      </div>

      {emailing && (
        <Modal
          title={`Email Quotation ${emailing.quotation.quotationNo}`}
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
          </div>
        </Modal>
      )}
    </>
  )
}
