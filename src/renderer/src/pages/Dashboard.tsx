import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { DashboardSummary } from '@shared/types'
import type { OutstandingInvoiceRow } from '@shared/api'
import { formatCurrency, formatCurrencyShort, formatDate, monthLabel } from '../lib/format'
import { StatusBadge } from '../components/StatusBadge'
import { RevenueChart } from '../components/RevenueChart'
import { EmptyState } from '../components/EmptyState'
import { Icon } from '../components/Icon'

function currentMonthLabel(): string {
  return new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
}

export default function Dashboard(): JSX.Element {
  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const [outstanding, setOutstanding] = useState<OutstandingInvoiceRow[]>([])

  useEffect(() => {
    window.api.reports.dashboard().then(setSummary)
    window.api.reports.outstanding().then(setOutstanding)
  }, [])

  const months = summary?.revenueByMonth ?? []
  const twelveMonthTotal = months.reduce((total, row) => total + row.total, 0)

  // Compare month-to-date against last month up to the same day. Measuring a
  // part-finished month against a whole one shows a large drop every time.
  const thisMonth = summary?.currentMonthRevenue ?? 0
  const lastMonthToDate = summary?.previousMonthToDateRevenue ?? 0
  const deltaPct =
    lastMonthToDate > 0 ? Math.round(((thisMonth - lastMonthToDate) / lastMonthToDate) * 100) : null

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Dashboard</h2>
          <p>{currentMonthLabel()}</p>
        </div>
        <div className="page-actions">
          <Link to="/quotations/new">
            <button>
              <Icon name="plus" />
              New Quotation
            </button>
          </Link>
          <Link to="/invoices/new">
            <button className="primary">
              <Icon name="plus" />
              New Invoice
            </button>
          </Link>
        </div>
      </div>

      <div className="stat-grid">
        <div className="stat hero">
          <span className="label">Revenue this month</span>
          <span className="value">Rs. {formatCurrencyShort(summary?.currentMonthRevenue)}</span>
          <span className="sub">
            {summary?.currentMonthInvoiceCount ?? 0} invoices
            {deltaPct !== null && (
              <>
                {' · '}
                <span
                  className={`delta ${deltaPct > 0 ? 'up' : deltaPct < 0 ? 'down' : 'flat'}`}
                >
                  <Icon name={deltaPct >= 0 ? 'up' : 'down'} size={13} />
                  {Math.abs(deltaPct)}% vs same point last month
                </span>
              </>
            )}
          </span>
        </div>

        <div className="stat">
          <span className="label">Outstanding</span>
          <span className="value">Rs. {formatCurrencyShort(summary?.outstandingAmount)}</span>
          <span className="sub">
            {summary?.outstandingCount ?? 0} invoice
            {(summary?.outstandingCount ?? 0) === 1 ? '' : 's'} awaiting payment
          </span>
        </div>

        <div className="stat">
          <span className="label">Billed, recent months</span>
          <span className="value">Rs. {formatCurrencyShort(twelveMonthTotal)}</span>
          <span className="sub">
            {months.length > 0
              ? `${monthLabel(months[0]!.month)} – ${monthLabel(months[months.length - 1]!.month)}`
              : 'No invoices yet'}
          </span>
        </div>

        <div className="stat">
          <span className="label">Top customer</span>
          <span className="value small">{summary?.topCustomers[0]?.customerName ?? '—'}</span>
          <span className="sub">
            {summary?.topCustomers[0]
              ? `Rs. ${formatCurrencyShort(summary.topCustomers[0].total)} billed`
              : 'No invoices yet'}
          </span>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <p className="card-title">Revenue by month</p>
            <p className="card-sub">Net invoiced value, excluding cancelled invoices</p>
          </div>
        </div>
        <RevenueChart data={months} />
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <p className="card-title">Outstanding invoices</p>
            <p className="card-sub">Issued or overdue, oldest first</p>
          </div>
          {outstanding.length > 0 && (
            <Link to="/invoices">
              <button className="small">View all</button>
            </Link>
          )}
        </div>

        {outstanding.length > 0 ? (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Date</th>
                  <th>Customer</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {outstanding.slice(0, 8).map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link to={`/invoices/${row.id}`}>{row.invoiceNo}</Link>
                    </td>
                    <td className="cell-muted">{formatDate(row.invoiceDate)}</td>
                    <td>{row.customerName}</td>
                    <td className="num cell-strong">{formatCurrency(row.netTotal)}</td>
                    <td>
                      <StatusBadge status={row.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon="check"
            title="Everything is settled"
            hint="No invoices are waiting for payment."
          />
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <p className="card-title">Top customers</p>
            <p className="card-sub">By value billed over the charted period</p>
          </div>
        </div>

        {summary && summary.topCustomers.length > 0 ? (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th className="num">Total billed</th>
                  <th className="num">Share</th>
                </tr>
              </thead>
              <tbody>
                {summary.topCustomers.map((row) => {
                  const share = twelveMonthTotal > 0 ? (row.total / twelveMonthTotal) * 100 : 0
                  return (
                    <tr key={row.customerName}>
                      <td>{row.customerName}</td>
                      <td className="num cell-strong">{formatCurrency(row.total)}</td>
                      <td className="num cell-muted">{share.toFixed(1)}%</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No customer activity yet" />
        )}
      </div>

      <p className="muted" style={{ fontSize: 12, marginTop: 16 }}>
        All figures exclude cancelled invoices.
      </p>
    </>
  )
}
