import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { DashboardSummary } from '@shared/types'
import type { OutstandingInvoiceRow } from '@shared/api'
import { formatCurrency, formatCurrencyShort, formatDate, monthLabel } from '../lib/format'
import { StatusBadge } from '../components/StatusBadge'

export default function Dashboard(): JSX.Element {
  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const [outstanding, setOutstanding] = useState<OutstandingInvoiceRow[]>([])

  useEffect(() => {
    window.api.reports.dashboard().then(setSummary)
    window.api.reports.outstanding().then(setOutstanding)
  }, [])

  const maxRevenue = Math.max(1, ...(summary?.revenueByMonth.map((r) => r.total) ?? [1]))

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Dashboard</h2>
          <p>Overview of your billing activity</p>
        </div>
        <div className="page-actions">
          <Link to="/quotations/new">
            <button>New Quotation</button>
          </Link>
          <Link to="/invoices/new">
            <button className="primary">New Invoice</button>
          </Link>
        </div>
      </div>

      <div className="stat-grid">
        <div className="stat">
          <div className="label">This Month Revenue</div>
          <div className="value">Rs. {formatCurrencyShort(summary?.currentMonthRevenue)}</div>
          <div className="sub">{summary?.currentMonthInvoiceCount ?? 0} invoices</div>
        </div>
        <div className="stat">
          <div className="label">Outstanding</div>
          <div className="value">Rs. {formatCurrencyShort(summary?.outstandingAmount)}</div>
          <div className="sub">{summary?.outstandingCount ?? 0} unpaid invoices</div>
        </div>
        <div className="stat">
          <div className="label">Last 12 Months</div>
          <div className="value">
            Rs.{' '}
            {formatCurrencyShort(
              summary?.revenueByMonth.reduce((total, row) => total + row.total, 0)
            )}
          </div>
          <div className="sub">Total billed</div>
        </div>
        <div className="stat">
          <div className="label">Top Customer</div>
          <div className="value" style={{ fontSize: 16 }}>
            {summary?.topCustomers[0]?.customerName ?? '-'}
          </div>
          <div className="sub">
            {summary?.topCustomers[0]
              ? `Rs. ${formatCurrencyShort(summary.topCustomers[0].total)}`
              : 'No data yet'}
          </div>
        </div>
      </div>

      <div className="card">
        <p className="card-title">Revenue - Last 12 Months</p>
        {summary && summary.revenueByMonth.length > 0 ? (
          <div className="bar-chart">
            {summary.revenueByMonth.map((row) => (
              <div className="bar-col" key={row.month} title={`Rs. ${formatCurrency(row.total)}`}>
                <div
                  className="bar"
                  style={{ height: `${Math.max(2, (row.total / maxRevenue) * 100)}%` }}
                />
                <div className="bar-label">{monthLabel(row.month)}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty">No invoices yet. Create your first invoice to see trends here.</div>
        )}
      </div>

      <div className="card">
        <p className="card-title">Outstanding Invoices</p>
        {outstanding.length > 0 ? (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Date</th>
                  <th>Customer</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {outstanding.slice(0, 12).map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link to={`/invoices/${row.id}`}>{row.invoiceNo}</Link>
                    </td>
                    <td>{formatDate(row.invoiceDate)}</td>
                    <td>{row.customerName}</td>
                    <td className="num">{formatCurrency(row.netTotal)}</td>
                    <td>
                      <StatusBadge status={row.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">No outstanding invoices. Everything is settled.</div>
        )}
      </div>

      <div className="card">
        <p className="card-title">Top Customers (Last 12 Months)</p>
        {summary && summary.topCustomers.length > 0 ? (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th className="num">Total Billed</th>
                </tr>
              </thead>
              <tbody>
                {summary.topCustomers.map((row) => (
                  <tr key={row.customerName}>
                    <td>{row.customerName}</td>
                    <td className="num">{formatCurrency(row.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">No data yet.</div>
        )}
      </div>
    </>
  )
}
