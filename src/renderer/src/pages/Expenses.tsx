import { useEffect, useMemo, useState } from 'react'
import type { Expense, ExpenseInput } from '@shared/types'
import { useToast } from '../components/Toast'
import { Icon } from '../components/Icon'
import { EmptyState } from '../components/EmptyState'
import {
  PeriodFilter,
  defaultPeriod,
  periodRange,
  type PeriodValue
} from '../components/PeriodFilter'
import { formatCurrency, formatDate, todayIso } from '../lib/format'

const BLANK = (): ExpenseInput => ({
  expenseDate: todayIso(),
  category: 'Other',
  description: null,
  vendorId: null,
  vendorName: null,
  amount: 0,
  gstAmount: 0,
  itcEligible: false,
  paymentMode: 'bank',
  reference: null,
  notes: null
})

export default function Expenses(): JSX.Element {
  const { notify } = useToast()
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [categories, setCategories] = useState<string[]>([])
  const [period, setPeriod] = useState<PeriodValue>(defaultPeriod())
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [editing, setEditing] = useState<Expense | null>(null)
  const [draft, setDraft] = useState<ExpenseInput>(BLANK())
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const range = useMemo(() => periodRange(period), [period])

  const refresh = async (): Promise<void> => {
    setExpenses(
      await window.api.expenses.list({
        search: search || undefined,
        category: category || undefined,
        fromDate: range?.fromDate,
        toDate: range?.toDate
      })
    )
  }

  useEffect(() => {
    window.api.expenses.categories().then(setCategories)
  }, [])

  useEffect(() => {
    const timer = setTimeout(refresh, 200)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, category, range?.fromDate, range?.toDate])

  const total = useMemo(() => expenses.reduce((sum, e) => sum + e.amount, 0), [expenses])
  const byCategory = useMemo(() => {
    const map = new Map<string, number>()
    for (const expense of expenses) {
      map.set(expense.category, (map.get(expense.category) ?? 0) + expense.amount)
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1])
  }, [expenses])

  const startNew = (): void => {
    setEditing(null)
    setDraft(BLANK())
    setOpen(true)
  }

  const startEdit = (expense: Expense): void => {
    setEditing(expense)
    const { id, createdAt, updatedAt, ...rest } = expense
    void id
    void createdAt
    void updatedAt
    setDraft(rest)
    setOpen(true)
  }

  const patch = (changes: Partial<ExpenseInput>): void =>
    setDraft((current) => ({ ...current, ...changes }))

  const save = async (): Promise<void> => {
    if (!(draft.amount > 0)) {
      notify('Enter an amount.', 'error')
      return
    }
    setBusy(true)
    try {
      if (editing) await window.api.expenses.update(editing.id, draft)
      else await window.api.expenses.create(draft)
      notify('Expense saved.', 'success')
      setOpen(false)
      refresh()
      window.api.expenses.categories().then(setCategories)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not save.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (expense: Expense): Promise<void> => {
    if (!confirm(`Delete this ${formatCurrency(expense.amount)} ${expense.category} expense?`)) return
    await window.api.expenses.remove(expense.id)
    notify('Deleted.', 'success')
    refresh()
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Expenses</h2>
          <p>Running costs with no supplier bill &mdash; wages, rent, power, bank charges</p>
        </div>
        <div className="page-actions">
          <PeriodFilter value={period} onChange={setPeriod} />
          <button className="primary" onClick={startNew}>
            <Icon name="plus" />
            New Expense
          </button>
        </div>
      </div>

      <div className="stat-grid">
        <div className="stat hero">
          <span className="label">Total for the period</span>
          <span className="value">{formatCurrency(total)}</span>
          <span className="sub">
            <span>
              {expenses.length} entr{expenses.length === 1 ? 'y' : 'ies'}
            </span>
          </span>
        </div>
        {byCategory.slice(0, 3).map(([name, amount]) => (
          <div key={name} className="stat">
            <span className="label">{name}</span>
            <span className="value" style={{ fontSize: 20 }}>
              {formatCurrency(amount)}
            </span>
            <span className="sub">{total > 0 ? Math.round((amount / total) * 100) : 0}% of costs</span>
          </div>
        ))}
      </div>

      <div className="card">
        <div className="toolbar">
          <div className="search-field" style={{ flex: 1 }}>
            <Icon name="search" />
            <input
              placeholder="Search description, reference or note"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        {expenses.length === 0 ? (
          <EmptyState
            icon="expense"
            title="No expenses in this period"
            hint="Enter wages, rent, electricity and the rest so the profit and loss shows what running the shop actually costs."
            action={
              <button className="primary" onClick={startNew}>
                <Icon name="plus" />
                New Expense
              </button>
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Category</th>
                  <th>Description</th>
                  <th>Paid to</th>
                  <th>Mode</th>
                  <th className="num">Amount</th>
                  <th className="num">GST</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {expenses.map((expense) => (
                  <tr key={expense.id}>
                    <td className="cell-muted">{formatDate(expense.expenseDate)}</td>
                    <td>
                      <strong>{expense.category}</strong>
                    </td>
                    <td className="cell-muted">{expense.description ?? '—'}</td>
                    <td className="cell-muted">{expense.vendorName ?? '—'}</td>
                    <td className="cell-muted">{expense.paymentMode ?? '—'}</td>
                    <td className="num">
                      <strong>{formatCurrency(expense.amount)}</strong>
                    </td>
                    <td className="num cell-muted">
                      {expense.gstAmount ? formatCurrency(expense.gstAmount) : '—'}
                      {expense.gstAmount > 0 && expense.itcEligible && (
                        <div className="cell-muted">claimable</div>
                      )}
                    </td>
                    <td className="row-actions">
                      <button className="icon-btn" title="Edit" onClick={() => startEdit(expense)}>
                        <Icon name="edit" />
                      </button>
                      <button className="icon-btn" title="Delete" onClick={() => remove(expense)}>
                        <Icon name="trash" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th colSpan={5}>Total</th>
                  <th className="num">{formatCurrency(total)}</th>
                  <th colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {open && (
        <div className="modal-backdrop" onClick={() => setOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>{editing ? 'Edit expense' : 'New expense'}</h3>

            <div className="form-grid">
              <div className="field">
                <label>Date</label>
                <input
                  type="date"
                  value={draft.expenseDate}
                  onChange={(e) => patch({ expenseDate: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Category</label>
                <select
                  value={draft.category}
                  onChange={(e) => patch({ category: e.target.value })}
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field full">
                <label>Description</label>
                <input
                  value={draft.description ?? ''}
                  autoFocus
                  onChange={(e) => patch({ description: e.target.value || null })}
                  placeholder="TNEB bill for August"
                />
              </div>
              <div className="field">
                <label>Amount *</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={draft.amount || ''}
                  onChange={(e) => patch({ amount: Number(e.target.value) || 0 })}
                />
                <span className="hint">Before GST.</span>
              </div>
              <div className="field">
                <label>GST on it</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={draft.gstAmount || ''}
                  onChange={(e) => patch({ gstAmount: Number(e.target.value) || 0 })}
                />
              </div>
              {draft.gstAmount > 0 && (
                <div className="field">
                  <label>Input credit</label>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={draft.itcEligible}
                      onChange={(e) => patch({ itcEligible: e.target.checked })}
                    />
                    <span>Can be claimed back</span>
                  </label>
                </div>
              )}
              <div className="field">
                <label>Paid by</label>
                <select
                  value={draft.paymentMode ?? 'bank'}
                  onChange={(e) => patch({ paymentMode: e.target.value })}
                >
                  <option value="bank">Bank</option>
                  <option value="cash">Cash</option>
                  <option value="cheque">Cheque</option>
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                </select>
              </div>
              <div className="field">
                <label>Paid to</label>
                <input
                  value={draft.vendorName ?? ''}
                  onChange={(e) => patch({ vendorName: e.target.value || null })}
                  placeholder="Optional"
                />
              </div>
              <div className="field">
                <label>Reference</label>
                <input
                  value={draft.reference ?? ''}
                  onChange={(e) => patch({ reference: e.target.value || null })}
                />
              </div>
            </div>

            <div className="modal-actions">
              <button onClick={() => setOpen(false)}>Cancel</button>
              <button className="primary" onClick={save} disabled={busy}>
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
