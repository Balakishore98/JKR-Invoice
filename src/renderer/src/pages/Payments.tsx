import { useEffect, useMemo, useState } from 'react'
import type {
  Customer,
  OutstandingRow,
  Payment,
  PaymentInput,
  PaymentMode,
  Vendor
} from '@shared/types'
import { useToast } from '../components/Toast'
import { Icon } from '../components/Icon'
import { EmptyState } from '../components/EmptyState'
import { formatCurrency, formatDate, todayIso } from '../lib/format'

const MODES: PaymentMode[] = ['bank', 'cash', 'cheque', 'upi', 'neft', 'rtgs', 'other']

export default function Payments(): JSX.Element {
  const { notify } = useToast()
  const [direction, setDirection] = useState<'in' | 'out'>('in')
  const [payments, setPayments] = useState<Payment[]>([])
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  // --- the form ----------------------------------------------------------
  const [parties, setParties] = useState<(Customer | Vendor)[]>([])
  const [partyId, setPartyId] = useState<number | null>(null)
  const [partyName, setPartyName] = useState('')
  const [date, setDate] = useState(todayIso())
  const [amount, setAmount] = useState('')
  const [mode, setMode] = useState<PaymentMode>('bank')
  const [reference, setReference] = useState('')
  const [deduction, setDeduction] = useState('')
  const [deductionReason, setDeductionReason] = useState('')
  const [openDocs, setOpenDocs] = useState<OutstandingRow[]>([])
  const [allocation, setAllocation] = useState<Record<number, string>>({})

  const refresh = async (): Promise<void> => {
    setPayments(await window.api.payments.list({ direction, search: search || undefined }))
  }

  useEffect(() => {
    refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [direction])

  useEffect(() => {
    const timer = setTimeout(refresh, 200)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  const isIn = direction === 'in'

  const startNew = async (): Promise<void> => {
    setPartyId(null)
    setPartyName('')
    setDate(todayIso())
    setAmount('')
    setMode('bank')
    setReference('')
    setDeduction('')
    setDeductionReason('')
    setOpenDocs([])
    setAllocation({})
    setParties(isIn ? await window.api.customers.list() : await window.api.vendors.list())
    setOpen(true)
  }

  const pickParty = async (id: number): Promise<void> => {
    const party = parties.find((p) => p.id === id)
    setPartyId(id)
    setPartyName(party?.name ?? '')
    const docs = await window.api.payments.openDocuments(isIn ? 'customer' : 'vendor', id)
    setOpenDocs(docs)
    setAllocation({})
  }

  const totalAvailable = (Number(amount) || 0) + (Number(deduction) || 0)
  const totalAllocated = useMemo(
    () => Object.values(allocation).reduce((sum, v) => sum + (Number(v) || 0), 0),
    [allocation]
  )
  const unallocated = Math.round((totalAvailable - totalAllocated) * 100) / 100

  /** Fills the oldest documents first, which is how a lump sum is meant to land. */
  const autoAllocate = (): void => {
    let left = totalAvailable
    const next: Record<number, string> = {}
    for (const doc of openDocs) {
      if (left <= 0) break
      const take = Math.min(left, doc.balance)
      next[doc.documentId] = String(Math.round(take * 100) / 100)
      left = Math.round((left - take) * 100) / 100
    }
    setAllocation(next)
  }

  const save = async (): Promise<void> => {
    if (!partyId || !partyName) {
      notify(isIn ? 'Choose a customer.' : 'Choose a vendor.', 'error')
      return
    }
    if (!(Number(amount) > 0)) {
      notify('Enter the amount.', 'error')
      return
    }

    const allocations = Object.entries(allocation)
      .map(([documentId, value]) => ({
        documentType: (isIn ? 'invoice' : 'purchase') as 'invoice' | 'purchase',
        documentId: Number(documentId),
        amount: Number(value) || 0
      }))
      .filter((a) => a.amount > 0)

    const input: PaymentInput = {
      direction,
      paymentDate: date,
      partyType: isIn ? 'customer' : 'vendor',
      partyId,
      partyName,
      amount: Number(amount),
      mode,
      reference: reference || null,
      deductionAmount: Number(deduction) || 0,
      deductionReason: deductionReason || null,
      allocations
    }

    setBusy(true)
    try {
      await window.api.payments.create(input)
      notify(
        `${isIn ? 'Receipt' : 'Payment'} of ${formatCurrency(Number(amount))} recorded.`,
        'success'
      )
      setOpen(false)
      refresh()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not save.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (payment: Payment): Promise<void> => {
    if (
      !confirm(
        `Delete this ${payment.direction === 'in' ? 'receipt' : 'payment'} of ` +
          `${formatCurrency(payment.amount)} from ${payment.partyName}?\n\n` +
          'Any invoice or bill it settled goes back to outstanding.'
      )
    ) {
      return
    }
    await window.api.payments.remove(payment.id)
    notify('Deleted.', 'success')
    refresh()
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Payments</h2>
          <p>{isIn ? 'Money received from customers' : 'Money paid to vendors'}</p>
        </div>
        <div className="page-actions">
          <div className="segmented">
            <button className={isIn ? 'active' : ''} onClick={() => setDirection('in')}>
              Received
            </button>
            <button className={!isIn ? 'active' : ''} onClick={() => setDirection('out')}>
              Paid out
            </button>
          </div>
          <button className="primary" onClick={startNew}>
            <Icon name="plus" />
            {isIn ? 'Record Receipt' : 'Record Payment'}
          </button>
        </div>
      </div>

      <div className="card">
        <div className="toolbar">
          <div className="search-field" style={{ flex: 1 }}>
            <Icon name="search" />
            <input
              placeholder="Search by name, reference or note"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {payments.length === 0 ? (
          <EmptyState
            icon="payment"
            title={isIn ? 'No receipts yet' : 'No payments yet'}
            hint={
              isIn
                ? 'Record what customers pay so Outstanding shows what is really still owed.'
                : 'Record what you pay suppliers so vendor balances stay right.'
            }
            action={
              <button className="primary" onClick={startNew}>
                <Icon name="plus" />
                {isIn ? 'Record Receipt' : 'Record Payment'}
              </button>
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>{isIn ? 'From' : 'To'}</th>
                  <th>Mode</th>
                  <th>Reference</th>
                  <th>Applied to</th>
                  <th className="num">Amount</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {payments.map((payment) => (
                  <tr key={payment.id}>
                    <td className="cell-muted">{formatDate(payment.paymentDate)}</td>
                    <td>
                      <strong>{payment.partyName}</strong>
                    </td>
                    <td className="cell-muted">{payment.mode}</td>
                    <td className="cell-muted">{payment.reference ?? '—'}</td>
                    <td className="cell-muted">
                      {payment.allocations.length === 0 ? (
                        <span className="badge unpaid">on account</span>
                      ) : (
                        payment.allocations
                          .map((a) => (a.documentType === 'invoice' ? `#${a.documentNo}` : a.documentNo))
                          .join(', ')
                      )}
                      {(payment.unallocated ?? 0) > 0.5 && payment.allocations.length > 0 && (
                        <div className="cell-muted">
                          {formatCurrency(payment.unallocated!)} unapplied
                        </div>
                      )}
                    </td>
                    <td className="num">
                      <strong>{formatCurrency(payment.amount)}</strong>
                      {payment.deductionAmount > 0 && (
                        <div className="cell-muted">
                          +{formatCurrency(payment.deductionAmount)}{' '}
                          {payment.deductionReason ?? 'deducted'}
                        </div>
                      )}
                    </td>
                    <td className="row-actions">
                      <button className="icon-btn" title="Delete" onClick={() => remove(payment)}>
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
            <h3>{isIn ? 'Record a receipt' : 'Record a payment'}</h3>

            <div className="form-grid">
              <div className="field">
                <label>{isIn ? 'Customer' : 'Vendor'} *</label>
                <select
                  value={partyId ?? ''}
                  onChange={(e) => e.target.value && pickParty(Number(e.target.value))}
                >
                  <option value="">Choose…</option>
                  {parties.map((party) => (
                    <option key={party.id} value={party.id}>
                      {party.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Date</label>
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
              <div className="field">
                <label>Amount *</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                />
              </div>
              <div className="field">
                <label>Mode</label>
                <select value={mode} onChange={(e) => setMode(e.target.value as PaymentMode)}>
                  {MODES.map((m) => (
                    <option key={m} value={m}>
                      {m.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Reference</label>
                <input
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="Cheque or UTR number"
                />
              </div>
              <div className="field">
                <label>Deducted at source</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={deduction}
                  onChange={(e) => setDeduction(e.target.value)}
                  placeholder="0.00"
                />
                <span className="hint">
                  TDS or bank charges kept back. Counts towards settling the bill even though the
                  cash never arrived.
                </span>
              </div>
              {Number(deduction) > 0 && (
                <div className="field">
                  <label>Deduction reason</label>
                  <input
                    value={deductionReason}
                    onChange={(e) => setDeductionReason(e.target.value)}
                    placeholder="TDS 194C"
                  />
                </div>
              )}
            </div>

            {partyId !== null && (
              <>
                <div className="card-head" style={{ marginTop: 20, marginBottom: 10 }}>
                  <div>
                    <p className="card-title">Apply to</p>
                    <p className="card-sub">
                      {openDocs.length === 0
                        ? 'Nothing outstanding for this party — the payment will sit on account.'
                        : 'Oldest first. Leave blank to hold the money on account.'}
                    </p>
                  </div>
                  {openDocs.length > 0 && (
                    <button className="small" onClick={autoAllocate} disabled={totalAvailable <= 0}>
                      Fill oldest first
                    </button>
                  )}
                </div>

                {openDocs.length > 0 && (
                  <div className="table-wrap">
                    <table className="data">
                      <thead>
                        <tr>
                          <th>{isIn ? 'Invoice' : 'Bill'}</th>
                          <th>Date</th>
                          <th className="num">Outstanding</th>
                          <th className="num">Age</th>
                          <th className="num" style={{ width: 150 }}>
                            Apply
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {openDocs.map((doc) => (
                          <tr key={doc.documentId}>
                            <td>
                              {doc.documentType === 'invoice' ? `#${doc.documentNo}` : doc.documentNo}
                            </td>
                            <td className="cell-muted">{formatDate(doc.documentDate)}</td>
                            <td className="num">{formatCurrency(doc.balance)}</td>
                            <td className={`num ${doc.bucket === '90+' ? 'danger' : 'cell-muted'}`}>
                              {doc.daysOverdue} d
                            </td>
                            <td className="num">
                              <input
                                type="number"
                                min={0}
                                max={doc.balance}
                                step="0.01"
                                style={{ textAlign: 'right' }}
                                value={allocation[doc.documentId] ?? ''}
                                onChange={(e) =>
                                  setAllocation((current) => ({
                                    ...current,
                                    [doc.documentId]: e.target.value
                                  }))
                                }
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <th colSpan={4}>
                            {unallocated < -0.5
                              ? 'Applied more than the payment'
                              : unallocated > 0.5
                                ? 'Left on account'
                                : 'Fully applied'}
                          </th>
                          <th className={`num ${unallocated < -0.5 ? 'danger' : ''}`}>
                            {formatCurrency(unallocated)}
                          </th>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </>
            )}

            <div className="modal-actions">
              <button onClick={() => setOpen(false)}>Cancel</button>
              <button
                className="primary"
                onClick={save}
                disabled={busy || unallocated < -0.5 || !(Number(amount) > 0)}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
