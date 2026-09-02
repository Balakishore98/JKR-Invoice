import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { AgeingSummary, OutstandingRow } from '@shared/types'
import { Icon } from '../components/Icon'
import { EmptyState } from '../components/EmptyState'
import { formatCurrency, formatDate } from '../lib/format'

type Side = 'receivable' | 'payable'
type View = 'document' | 'party'

const BUCKETS: { key: OutstandingRow['bucket']; label: string }[] = [
  { key: '0-30', label: 'Not yet 30 days' },
  { key: '31-60', label: '31 – 60 days' },
  { key: '61-90', label: '61 – 90 days' },
  { key: '90+', label: 'Over 90 days' }
]

export default function Outstanding(): JSX.Element {
  const [side, setSide] = useState<Side>('receivable')
  const [view, setView] = useState<View>('party')
  const [bucket, setBucket] = useState<OutstandingRow['bucket'] | 'all'>('all')
  const [data, setData] = useState<AgeingSummary | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    const load = side === 'receivable' ? window.api.outstanding.receivable() : window.api.outstanding.payable()
    load.then((result) => {
      if (!cancelled) {
        setData(result)
        setLoading(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [side])

  const rows = useMemo(() => {
    if (!data) return []
    return bucket === 'all' ? data.rows : data.rows.filter((row) => row.bucket === bucket)
  }, [data, bucket])

  const isReceivable = side === 'receivable'
  const totals = data?.totals

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Outstanding</h2>
          <p>
            {isReceivable
              ? 'Money customers still owe, oldest first'
              : 'Bills JKR has not yet paid, oldest first'}
          </p>
        </div>
        <div className="page-actions">
          <div className="segmented">
            <button
              className={isReceivable ? 'active' : ''}
              onClick={() => {
                setSide('receivable')
                setBucket('all')
              }}
            >
              Receivable
            </button>
            <button
              className={!isReceivable ? 'active' : ''}
              onClick={() => {
                setSide('payable')
                setBucket('all')
              }}
            >
              Payable
            </button>
          </div>
        </div>
      </div>

      {/* Ageing buckets double as the filter: the number you want to chase is
          the one you click. */}
      <div className="stat-grid ageing">
        <div
          className={`stat clickable ${bucket === 'all' ? 'selected' : ''}`}
          onClick={() => setBucket('all')}
        >
          <span className="label">Total {isReceivable ? 'receivable' : 'payable'}</span>
          <span className="value">{formatCurrency(totals?.total ?? 0)}</span>
          <span className="sub">
            {data?.rows.length ?? 0} {isReceivable ? 'invoice' : 'bill'}
            {(data?.rows.length ?? 0) === 1 ? '' : 's'}
          </span>
        </div>
        {BUCKETS.map((b) => {
          const amount =
            b.key === '0-30'
              ? totals?.current
              : b.key === '31-60'
                ? totals?.d31to60
                : b.key === '61-90'
                  ? totals?.d61to90
                  : totals?.over90
          return (
            <div
              key={b.key}
              className={`stat clickable ${bucket === b.key ? 'selected' : ''} ${
                b.key === '90+' && (amount ?? 0) > 0 ? 'alarm' : ''
              }`}
              onClick={() => setBucket(b.key)}
            >
              <span className="label">{b.label}</span>
              <span className="value" style={{ fontSize: 20 }}>
                {formatCurrency(amount ?? 0)}
              </span>
              <span className="sub">
                {data?.rows.filter((r) => r.bucket === b.key).length ?? 0} document(s)
              </span>
            </div>
          )
        })}
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <p className="card-title">
              {view === 'party'
                ? isReceivable
                  ? 'By customer'
                  : 'By vendor'
                : isReceivable
                  ? 'By invoice'
                  : 'By bill'}
            </p>
            <p className="card-sub">
              {bucket === 'all' ? 'Everything outstanding' : `Only ${bucket} days`}
            </p>
          </div>
          <div className="segmented small">
            <button className={view === 'party' ? 'active' : ''} onClick={() => setView('party')}>
              Summary
            </button>
            <button
              className={view === 'document' ? 'active' : ''}
              onClick={() => setView('document')}
            >
              Detail
            </button>
          </div>
        </div>

        {loading ? (
          <p className="muted">Loading…</p>
        ) : (data?.rows.length ?? 0) === 0 ? (
          <EmptyState
            icon="check"
            title={isReceivable ? 'Nothing outstanding' : 'Nothing owed'}
            hint={
              isReceivable
                ? 'Every invoice is settled. Record a receipt from Payments when money comes in.'
                : 'Every purchase bill is paid.'
            }
          />
        ) : view === 'party' ? (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>{isReceivable ? 'Customer' : 'Vendor'}</th>
                  <th className="num">Not yet 30</th>
                  <th className="num">31 – 60</th>
                  <th className="num">61 – 90</th>
                  <th className="num">Over 90</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {data!.byParty.map((party) => (
                  <tr key={`${party.partyId}-${party.partyName}`}>
                    <td>
                      <strong>{party.partyName}</strong>
                    </td>
                    <td className="num cell-muted">{party.current ? formatCurrency(party.current) : '—'}</td>
                    <td className="num cell-muted">{party.d31to60 ? formatCurrency(party.d31to60) : '—'}</td>
                    <td className="num cell-muted">{party.d61to90 ? formatCurrency(party.d61to90) : '—'}</td>
                    <td className={`num ${party.over90 > 0 ? 'danger' : 'cell-muted'}`}>
                      {party.over90 ? formatCurrency(party.over90) : '—'}
                    </td>
                    <td className="num">
                      <strong>{formatCurrency(party.total)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th>Total</th>
                  <th className="num">{formatCurrency(totals?.current ?? 0)}</th>
                  <th className="num">{formatCurrency(totals?.d31to60 ?? 0)}</th>
                  <th className="num">{formatCurrency(totals?.d61to90 ?? 0)}</th>
                  <th className="num">{formatCurrency(totals?.over90 ?? 0)}</th>
                  <th className="num">{formatCurrency(totals?.total ?? 0)}</th>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>{isReceivable ? 'Invoice' : 'Bill'}</th>
                  <th>Date</th>
                  <th>{isReceivable ? 'Customer' : 'Vendor'}</th>
                  <th className="num">Total</th>
                  <th className="num">Paid</th>
                  <th className="num">Balance</th>
                  <th className="num">Age</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={`${row.documentType}-${row.documentId}`}>
                    <td>
                      {row.documentType === 'invoice' ? (
                        <Link to={`/invoices/${row.documentId}`}>#{row.documentNo}</Link>
                      ) : (
                        <Link to={`/purchases/${row.documentId}`}>{row.documentNo}</Link>
                      )}
                    </td>
                    <td className="cell-muted">{formatDate(row.documentDate)}</td>
                    <td>{row.partyName}</td>
                    <td className="num cell-muted">{formatCurrency(row.total)}</td>
                    <td className="num cell-muted">{row.paid ? formatCurrency(row.paid) : '—'}</td>
                    <td className="num">
                      <strong>{formatCurrency(row.balance)}</strong>
                    </td>
                    <td className={`num ${row.bucket === '90+' ? 'danger' : 'cell-muted'}`}>
                      {row.daysOverdue} d
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="muted" style={{ fontSize: 12.5, marginTop: 12 }}>
        <Icon name="check" size={13} /> Invoices imported from the Excel history are marked paid,
        so they are not counted here &mdash; that money was collected before this software existed.
      </p>
    </>
  )
}
