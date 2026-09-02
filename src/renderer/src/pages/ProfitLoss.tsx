import { useEffect, useMemo, useState } from 'react'
import type { ProfitLossReport } from '@shared/types'
import { Icon } from '../components/Icon'
import { PeriodFilter, defaultPeriod, periodRange, type PeriodValue } from '../components/PeriodFilter'
import { formatCurrency } from '../lib/format'
import { monthLabel } from '../lib/format'

interface Row {
  customerName: string
  revenue: number
  share: number
  invoiceCount: number
}
interface VendorRow {
  vendorName: string
  spend: number
  share: number
  billCount: number
}
interface FlowRow {
  month: string
  received: number
  paid: number
  net: number
}

/** The whole financial year when nothing narrower is chosen. */
function resolve(period: PeriodValue): { from: string; to: string } {
  const range = periodRange(period)
  if (range) return { from: range.fromDate, to: range.toDate }
  return { from: '2017-04-01', to: new Date().toISOString().slice(0, 10) }
}

export default function ProfitLoss(): JSX.Element {
  const [period, setPeriod] = useState<PeriodValue>(defaultPeriod())
  const [report, setReport] = useState<ProfitLossReport | null>(null)
  const [customers, setCustomers] = useState<Row[]>([])
  const [vendors, setVendors] = useState<VendorRow[]>([])
  const [flow, setFlow] = useState<FlowRow[]>([])
  const [loading, setLoading] = useState(true)

  const { from, to } = useMemo(() => resolve(period), [period])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.all([
      window.api.analysis.profitLoss(from, to),
      window.api.analysis.revenueByCustomer(from, to),
      window.api.analysis.spendByVendor(from, to),
      window.api.analysis.cashflow(from, to)
    ]).then(([pl, byCustomer, byVendor, cash]) => {
      if (cancelled) return
      setReport(pl)
      setCustomers(byCustomer)
      setVendors(byVendor)
      setFlow(cash)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [from, to])

  const peak = useMemo(
    () => Math.max(1, ...(report?.monthly ?? []).map((m) => Math.max(m.revenue, m.costOfGoods + m.expenses))),
    [report]
  )

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Profit &amp; Loss</h2>
          <p>What was earned, what it cost, and what is left</p>
        </div>
        <div className="page-actions">
          <PeriodFilter value={period} onChange={setPeriod} />
        </div>
      </div>

      {loading ? (
        <p className="muted">Loading…</p>
      ) : !report ? null : (
        <>
          {report.costsIncomplete && (
            <p className="callout warn">
              This period has sales but no purchases or expenses recorded, so the profit shown is
              just the revenue. Enter supplier bills under <strong>Purchase Bills</strong> and
              running costs under <strong>Expenses</strong> to make the margin meaningful.
            </p>
          )}

          <div className="stat-grid">
            <div className="stat hero">
              <span className="label">Revenue</span>
              <span className="value">{formatCurrency(report.revenue)}</span>
              <span className="sub">
                <span>
                  {report.salesCount} invoice{report.salesCount === 1 ? '' : 's'}, excluding GST
                </span>
              </span>
            </div>
            <div className="stat">
              <span className="label">Gross profit</span>
              <span className="value" style={{ fontSize: 20 }}>
                {formatCurrency(report.grossProfit)}
              </span>
              <span className="sub">{report.grossMarginPct}% of revenue</span>
            </div>
            <div className="stat">
              <span className="label">Operating expenses</span>
              <span className="value" style={{ fontSize: 20 }}>
                {formatCurrency(report.operatingExpenses)}
              </span>
              <span className="sub">Running costs for the period</span>
            </div>
            <div className={`stat ${report.netProfit < 0 ? 'alarm' : ''}`}>
              <span className="label">Net profit</span>
              <span className="value" style={{ fontSize: 20 }}>
                {formatCurrency(report.netProfit)}
              </span>
              <span className="sub">{report.netMarginPct}% of revenue</span>
            </div>
          </div>

          <div className="card">
            <p className="card-title">Statement</p>
            <p className="card-sub">
              Every figure excludes GST &mdash; it is collected for the government on a sale and
              reclaimed on a purchase, so it is neither income nor cost.
            </p>
            <div className="table-wrap">
              <table className="data pnl">
                <tbody>
                  {report.lines.map((line) => {
                    const isTotal = line.label === 'Gross profit' || line.label === 'Net profit'
                    return (
                      <>
                        <tr key={line.label} className={isTotal ? 'total-row' : ''}>
                          <td>{isTotal ? <strong>{line.label}</strong> : line.label}</td>
                          <td className="num">
                            {isTotal ? (
                              <strong className={line.amount < 0 ? 'danger' : ''}>
                                {formatCurrency(line.amount)}
                              </strong>
                            ) : (
                              <span className={line.amount < 0 ? 'muted' : ''}>
                                {formatCurrency(line.amount)}
                              </span>
                            )}
                          </td>
                          <td className="num cell-muted">
                            {line.percentOfRevenue !== 0 ? `${line.percentOfRevenue}%` : '—'}
                          </td>
                        </tr>
                        {(line.detail ?? []).map((d) => (
                          <tr key={`${line.label}-${d.label}`} className="detail-row">
                            <td className="cell-muted" style={{ paddingLeft: 28 }}>
                              {d.label}
                            </td>
                            <td className="num cell-muted">{formatCurrency(-d.amount)}</td>
                            <td />
                          </tr>
                        ))}
                      </>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {report.monthly.length > 1 && (
            <div className="card">
              <p className="card-title">Month by month</p>
              <p className="card-sub">Revenue against total cost, and the profit left over</p>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th className="num">Revenue</th>
                      <th className="num">Materials</th>
                      <th className="num">Expenses</th>
                      <th className="num">Net profit</th>
                      <th style={{ width: '28%' }} />
                    </tr>
                  </thead>
                  <tbody>
                    {report.monthly.map((m) => (
                      <tr key={m.month}>
                        <td>{monthLabel(m.month)}</td>
                        <td className="num">{formatCurrency(m.revenue)}</td>
                        <td className="num cell-muted">{formatCurrency(m.costOfGoods)}</td>
                        <td className="num cell-muted">{formatCurrency(m.expenses)}</td>
                        <td className={`num ${m.netProfit < 0 ? 'danger' : ''}`}>
                          <strong>{formatCurrency(m.netProfit)}</strong>
                        </td>
                        <td>
                          {/* Revenue as the full bar, cost stacked inside it, so
                              the gap between them is the profit at a glance. */}
                          <div className="minibar">
                            <div
                              className="minibar-fill"
                              style={{ width: `${(m.revenue / peak) * 100}%` }}
                            />
                            <div
                              className="minibar-cost"
                              style={{
                                width: `${((m.costOfGoods + m.expenses) / peak) * 100}%`
                              }}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
                <span className="swatch revenue" /> Revenue
                <span className="swatch cost" style={{ marginLeft: 14 }} /> Materials + expenses
              </p>
            </div>
          )}

          <div className="card">
            <p className="card-title">GST for the period</p>
            <p className="card-sub">
              Not part of profit, but it is money that has to be paid over
            </p>
            <div className="stat-grid" style={{ marginBottom: 0 }}>
              <div className="stat">
                <span className="label">Collected on sales</span>
                <span className="value" style={{ fontSize: 20 }}>
                  {formatCurrency(report.gstOnSales)}
                </span>
                <span className="sub">Output tax</span>
              </div>
              <div className="stat">
                <span className="label">Paid on purchases</span>
                <span className="value" style={{ fontSize: 20 }}>
                  {formatCurrency(report.gstOnPurchases)}
                </span>
                <span className="sub">Input credit, where eligible</span>
              </div>
              <div className="stat">
                <span className="label">Net payable</span>
                <span className="value" style={{ fontSize: 20 }}>
                  {formatCurrency(report.gstNetPayable)}
                </span>
                <span className="sub">Collected less credit</span>
              </div>
            </div>
          </div>

          <div className="two-col">
            <div className="card">
              <p className="card-title">Where the revenue came from</p>
              <p className="card-sub">Top customers for the period</p>
              {customers.length === 0 ? (
                <p className="muted">No sales in this period.</p>
              ) : (
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Customer</th>
                        <th className="num">Bills</th>
                        <th className="num">Revenue</th>
                        <th className="num">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {customers.slice(0, 10).map((row) => (
                        <tr key={row.customerName}>
                          <td>{row.customerName}</td>
                          <td className="num cell-muted">{row.invoiceCount}</td>
                          <td className="num">{formatCurrency(row.revenue)}</td>
                          <td className="num cell-muted">{row.share}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card">
              <p className="card-title">Where the money went</p>
              <p className="card-sub">Top vendors for the period</p>
              {vendors.length === 0 ? (
                <p className="muted">No purchase bills recorded in this period.</p>
              ) : (
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Vendor</th>
                        <th className="num">Bills</th>
                        <th className="num">Spend</th>
                        <th className="num">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {vendors.slice(0, 10).map((row) => (
                        <tr key={row.vendorName}>
                          <td>{row.vendorName}</td>
                          <td className="num cell-muted">{row.billCount}</td>
                          <td className="num">{formatCurrency(row.spend)}</td>
                          <td className="num cell-muted">{row.share}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {flow.some((f) => f.received || f.paid) && (
            <div className="card">
              <p className="card-title">Cash in and out</p>
              <p className="card-sub">
                Payments actually received and made, which is not the same as profit &mdash; an
                invoice can be earned this month and paid three months later
              </p>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th className="num">Received</th>
                      <th className="num">Paid out</th>
                      <th className="num">Net movement</th>
                    </tr>
                  </thead>
                  <tbody>
                    {flow.map((f) => (
                      <tr key={f.month}>
                        <td>{monthLabel(f.month)}</td>
                        <td className="num">{formatCurrency(f.received)}</td>
                        <td className="num cell-muted">{formatCurrency(f.paid)}</td>
                        <td className={`num ${f.net < 0 ? 'danger' : ''}`}>
                          <strong>{formatCurrency(f.net)}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <p className="muted" style={{ fontSize: 12.5, marginTop: 12 }}>
            <Icon name="reports" size={13} /> Costs are counted when the bill is dated, not when
            the material is used &mdash; there is no stock valuation, so a month with a large
            material purchase will look leaner than it was.
          </p>
        </>
      )}
    </>
  )
}
