import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Purchase, Vendor } from '@shared/types'
import { useToast } from '../components/Toast'
import { Icon } from '../components/Icon'
import { EmptyState } from '../components/EmptyState'
import { StatusBadge } from '../components/StatusBadge'
import {
  PeriodFilter,
  defaultPeriod,
  periodRange,
  type PeriodValue
} from '../components/PeriodFilter'
import { formatCurrency, formatDate } from '../lib/format'

export default function Purchases(): JSX.Element {
  const { notify } = useToast()
  const navigate = useNavigate()
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [vendors, setVendors] = useState<Vendor[]>([])
  const [period, setPeriod] = useState<PeriodValue>(defaultPeriod())
  const [search, setSearch] = useState('')
  const [vendorId, setVendorId] = useState('')
  const [status, setStatus] = useState('')

  const range = useMemo(() => periodRange(period), [period])

  const refresh = async (): Promise<void> => {
    setPurchases(
      await window.api.purchases.list({
        search: search || undefined,
        vendorId: vendorId ? Number(vendorId) : undefined,
        status: status || undefined,
        fromDate: range?.fromDate,
        toDate: range?.toDate
      })
    )
  }

  useEffect(() => {
    window.api.vendors.list().then(setVendors)
  }, [])

  useEffect(() => {
    const timer = setTimeout(refresh, 200)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, vendorId, status, range?.fromDate, range?.toDate])

  const totals = useMemo(
    () => ({
      value: purchases.reduce((sum, p) => sum + p.taxableValue + p.freightCharges, 0),
      gst: purchases.reduce(
        (sum, p) => sum + p.cgstAmount + p.sgstAmount + p.igstAmount,
        0
      ),
      owed: purchases.reduce((sum, p) => sum + (p.balanceAmount ?? 0), 0)
    }),
    [purchases]
  )

  const remove = async (purchase: Purchase): Promise<void> => {
    if (!confirm(`Delete bill ${purchase.billNo} from ${purchase.vendorName}?`)) return
    try {
      await window.api.purchases.remove(purchase.id)
      notify('Bill deleted.', 'success')
      refresh()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not delete.', 'error')
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Purchase Bills</h2>
          <p>What suppliers have billed JKR &mdash; the cost side of the profit and loss</p>
        </div>
        <div className="page-actions">
          <PeriodFilter value={period} onChange={setPeriod} />
          <button className="primary" onClick={() => navigate('/purchases/new')}>
            <Icon name="plus" />
            New Bill
          </button>
        </div>
      </div>

      <div className="stat-grid">
        <div className="stat hero">
          <span className="label">Purchases for the period</span>
          <span className="value">{formatCurrency(totals.value)}</span>
          <span className="sub">
            <span>
              {purchases.length} bill{purchases.length === 1 ? '' : 's'}, excluding GST
            </span>
          </span>
        </div>
        <div className="stat">
          <span className="label">GST paid</span>
          <span className="value" style={{ fontSize: 20 }}>
            {formatCurrency(totals.gst)}
          </span>
          <span className="sub">Input credit where eligible</span>
        </div>
        <div className={`stat ${totals.owed > 0 ? 'alarm' : ''}`}>
          <span className="label">Still to pay</span>
          <span className="value" style={{ fontSize: 20 }}>
            {formatCurrency(totals.owed)}
          </span>
          <span className="sub">
            <Link to="/outstanding">See what is due</Link>
          </span>
        </div>
      </div>

      <div className="card">
        <div className="toolbar">
          <div className="search-field" style={{ flex: 1 }}>
            <Icon name="search" />
            <input
              placeholder="Search bill number, vendor or note"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
            <option value="">All vendors</option>
            {vendors.map((vendor) => (
              <option key={vendor.id} value={vendor.id}>
                {vendor.name}
              </option>
            ))}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Any status</option>
            <option value="unpaid">Unpaid</option>
            <option value="partial">Part paid</option>
            <option value="paid">Paid</option>
          </select>
        </div>

        {purchases.length === 0 ? (
          <EmptyState
            icon="purchase"
            title="No purchase bills in this period"
            hint="Enter what suppliers bill you. Without this the profit and loss shows revenue with no cost against it."
            action={
              <button className="primary" onClick={() => navigate('/purchases/new')}>
                <Icon name="plus" />
                New Bill
              </button>
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Bill</th>
                  <th>Date</th>
                  <th>Vendor</th>
                  <th>For</th>
                  <th className="num">Value</th>
                  <th className="num">GST</th>
                  <th className="num">Total</th>
                  <th className="num">Balance</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {purchases.map((purchase) => (
                  <tr key={purchase.id}>
                    <td>
                      <Link to={`/purchases/${purchase.id}`}>
                        <strong>{purchase.billNo}</strong>
                      </Link>
                    </td>
                    <td className="cell-muted">{formatDate(purchase.billDate)}</td>
                    <td>{purchase.vendorName}</td>
                    <td className="cell-muted">
                      {purchase.category ?? (purchase.costType === 'goods' ? 'Materials' : 'Expense')}
                    </td>
                    <td className="num cell-muted">
                      {formatCurrency(purchase.taxableValue + purchase.freightCharges)}
                    </td>
                    <td className="num cell-muted">
                      {formatCurrency(
                        purchase.cgstAmount + purchase.sgstAmount + purchase.igstAmount
                      )}
                      {!purchase.itcEligible && <div className="cell-muted">no credit</div>}
                    </td>
                    <td className="num">{formatCurrency(purchase.netTotal)}</td>
                    <td className="num">
                      {(purchase.balanceAmount ?? 0) > 0 ? (
                        <strong>{formatCurrency(purchase.balanceAmount!)}</strong>
                      ) : (
                        <span className="cell-muted">—</span>
                      )}
                    </td>
                    <td>
                      <StatusBadge status={purchase.status} />
                    </td>
                    <td className="row-actions">
                      <button
                        className="icon-btn"
                        title="Edit"
                        onClick={() => navigate(`/purchases/${purchase.id}`)}
                      >
                        <Icon name="edit" />
                      </button>
                      <button className="icon-btn" title="Delete" onClick={() => remove(purchase)}>
                        <Icon name="trash" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th colSpan={4}>Total</th>
                  <th className="num">{formatCurrency(totals.value)}</th>
                  <th className="num">{formatCurrency(totals.gst)}</th>
                  <th className="num">{formatCurrency(totals.value + totals.gst)}</th>
                  <th className="num">{formatCurrency(totals.owed)}</th>
                  <th colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </>
  )
}
