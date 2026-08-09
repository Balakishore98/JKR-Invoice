import { useCallback, useEffect, useState } from 'react'
import type { GstSummaryRow, HsnSummaryRow, MonthlySalesRow } from '@shared/types'
import { useToast } from '../components/Toast'
import { formatCurrency, monthLabel, todayIso } from '../lib/format'

type Tab = 'sales' | 'gst' | 'hsn'

export default function Reports(): JSX.Element {
  const { notify } = useToast()
  const [tab, setTab] = useState<Tab>('sales')
  const [year, setYear] = useState(new Date().getFullYear())
  const [sales, setSales] = useState<MonthlySalesRow[]>([])
  const [gst, setGst] = useState<GstSummaryRow[]>([])
  const [hsn, setHsn] = useState<HsnSummaryRow[]>([])
  const [fromDate, setFromDate] = useState(`${new Date().getFullYear()}-04-01`)
  const [toDate, setToDate] = useState(todayIso())

  const loadHsn = useCallback(async () => {
    setHsn(await window.api.reports.hsnSummary({ fromDate, toDate }))
  }, [fromDate, toDate])

  useEffect(() => {
    window.api.reports.monthlySales(year).then(setSales)
    window.api.reports.gstSummary(year).then(setGst)
  }, [year])

  useEffect(() => {
    loadHsn()
  }, [loadHsn])

  const exportCsv = async (): Promise<void> => {
    const path = await window.api.reports.exportSalesRegisterCsv(year)
    if (path) notify(`Exported to ${path}`, 'success')
  }

  const years: number[] = []
  for (let y = new Date().getFullYear() + 1; y >= 2017; y--) years.push(y)

  const salesTotal = sales.reduce(
    (acc, row) => ({
      salesValue: acc.salesValue + row.salesValue,
      cgst: acc.cgst + row.cgst,
      sgst: acc.sgst + row.sgst,
      igst: acc.igst + row.igst,
      freight: acc.freight + row.freight,
      netTotal: acc.netTotal + row.netTotal,
      invoiceCount: acc.invoiceCount + row.invoiceCount
    }),
    { salesValue: 0, cgst: 0, sgst: 0, igst: 0, freight: 0, netTotal: 0, invoiceCount: 0 }
  )

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Reports</h2>
          <p>Sales register, GST summary and HSN-wise breakdown</p>
        </div>
        <div className="page-actions">
          {tab === 'sales' && <button onClick={exportCsv}>Export CSV</button>}
        </div>
      </div>

      <div className="toolbar">
        <button className={tab === 'sales' ? 'primary' : ''} onClick={() => setTab('sales')}>
          Sales Register
        </button>
        <button className={tab === 'gst' ? 'primary' : ''} onClick={() => setTab('gst')}>
          GST Summary
        </button>
        <button className={tab === 'hsn' ? 'primary' : ''} onClick={() => setTab('hsn')}>
          HSN Summary
        </button>

        {tab !== 'hsn' && (
          <select value={year} onChange={(event) => setYear(Number(event.target.value))}>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        )}

        {tab === 'hsn' && (
          <>
            <input
              type="date"
              value={fromDate}
              onChange={(event) => setFromDate(event.target.value)}
            />
            <input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} />
          </>
        )}
      </div>

      {tab === 'sales' && (
        <div className="card">
          <p className="card-title">Monthly Sales Register &mdash; {year}</p>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="num">Invoices</th>
                  <th className="num">Sales Value</th>
                  <th className="num">CGST</th>
                  <th className="num">SGST</th>
                  <th className="num">IGST</th>
                  <th className="num">Freight</th>
                  <th className="num">Net Amount</th>
                </tr>
              </thead>
              <tbody>
                {sales.map((row) => (
                  <tr key={row.month}>
                    <td>{monthLabel(row.month)}</td>
                    <td className="num">{row.invoiceCount}</td>
                    <td className="num">{formatCurrency(row.salesValue)}</td>
                    <td className="num">{formatCurrency(row.cgst)}</td>
                    <td className="num">{formatCurrency(row.sgst)}</td>
                    <td className="num">{formatCurrency(row.igst)}</td>
                    <td className="num">{formatCurrency(row.freight)}</td>
                    <td className="num">
                      <strong>{formatCurrency(row.netTotal)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
              {sales.length > 0 && (
                <tfoot>
                  <tr>
                    <th>Grand Total</th>
                    <th className="num">{salesTotal.invoiceCount}</th>
                    <th className="num">{formatCurrency(salesTotal.salesValue)}</th>
                    <th className="num">{formatCurrency(salesTotal.cgst)}</th>
                    <th className="num">{formatCurrency(salesTotal.sgst)}</th>
                    <th className="num">{formatCurrency(salesTotal.igst)}</th>
                    <th className="num">{formatCurrency(salesTotal.freight)}</th>
                    <th className="num">{formatCurrency(salesTotal.netTotal)}</th>
                  </tr>
                </tfoot>
              )}
            </table>
            {sales.length === 0 && <div className="empty">No invoices found for {year}.</div>}
          </div>
        </div>
      )}

      {tab === 'gst' && (
        <div className="card">
          <p className="card-title">GST Summary &mdash; {year} (for GSTR filing)</p>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="num">Taxable Value</th>
                  <th className="num">CGST</th>
                  <th className="num">SGST</th>
                  <th className="num">IGST</th>
                  <th className="num">Total Tax</th>
                  <th className="num">Invoice Total</th>
                </tr>
              </thead>
              <tbody>
                {gst.map((row) => (
                  <tr key={row.month}>
                    <td>{monthLabel(row.month)}</td>
                    <td className="num">{formatCurrency(row.taxableValue)}</td>
                    <td className="num">{formatCurrency(row.cgst)}</td>
                    <td className="num">{formatCurrency(row.sgst)}</td>
                    <td className="num">{formatCurrency(row.igst)}</td>
                    <td className="num">
                      <strong>{formatCurrency(row.cgst + row.sgst + row.igst)}</strong>
                    </td>
                    <td className="num">{formatCurrency(row.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {gst.length === 0 && <div className="empty">No invoices found for {year}.</div>}
          </div>
        </div>
      )}

      {tab === 'hsn' && (
        <div className="card">
          <p className="card-title">HSN-wise Summary</p>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>HSN Code</th>
                  <th>Sample Description</th>
                  <th className="num">Qty</th>
                  <th className="num">Taxable Value</th>
                  <th className="num">CGST</th>
                  <th className="num">SGST</th>
                  <th className="num">IGST</th>
                </tr>
              </thead>
              <tbody>
                {hsn.map((row) => (
                  <tr key={row.hsnCode}>
                    <td>
                      <strong>{row.hsnCode}</strong>
                    </td>
                    <td className="muted">{row.description}</td>
                    <td className="num">{row.qty}</td>
                    <td className="num">{formatCurrency(row.taxableValue)}</td>
                    <td className="num">{formatCurrency(row.cgst)}</td>
                    <td className="num">{formatCurrency(row.sgst)}</td>
                    <td className="num">{formatCurrency(row.igst)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {hsn.length === 0 && <div className="empty">No data in the selected date range.</div>}
          </div>
        </div>
      )}
    </>
  )
}
