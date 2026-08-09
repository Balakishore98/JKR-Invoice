import { useEffect, useState } from 'react'
import type { LineItem, Product } from '@shared/types'
import { formatCurrency } from '../lib/format'

interface LineItemsEditorProps {
  items: LineItem[]
  onChange: (items: LineItem[]) => void
}

export const emptyLineItem = (siNo: number): LineItem => ({
  siNo,
  description: '',
  hsnCode: '',
  qty: 1,
  unit: 'Nos',
  rate: 0,
  amount: 0
})

export function LineItemsEditor({ items, onChange }: LineItemsEditorProps): JSX.Element {
  const [products, setProducts] = useState<Product[]>([])

  useEffect(() => {
    window.api.products.list().then(setProducts)
  }, [])

  const update = (index: number, changes: Partial<LineItem>): void => {
    const next = items.map((item, i) => (i === index ? { ...item, ...changes } : item))
    onChange(next)
  }

  /** Picking a catalog description carries its HSN and rate over automatically. */
  const applyProductMatch = (index: number, description: string): void => {
    const match = products.find(
      (product) => product.description.toLowerCase() === description.toLowerCase()
    )
    if (match) {
      update(index, {
        description,
        hsnCode: match.hsnCode ?? items[index].hsnCode,
        rate: match.defaultRate ?? items[index].rate,
        unit: match.unit || items[index].unit
      })
    } else {
      update(index, { description })
    }
  }

  const addRow = (): void => onChange([...items, emptyLineItem(items.length + 1)])

  const removeRow = (index: number): void => {
    const next = items.filter((_, i) => i !== index).map((item, i) => ({ ...item, siNo: i + 1 }))
    onChange(next.length > 0 ? next : [emptyLineItem(1)])
  }

  return (
    <>
      <datalist id="product-descriptions">
        {products.map((product) => (
          <option key={product.id} value={product.description} />
        ))}
      </datalist>

      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th style={{ width: 40 }}>#</th>
              <th>Description</th>
              <th style={{ width: 120 }}>HSN</th>
              <th style={{ width: 80 }} className="num">
                Qty
              </th>
              <th style={{ width: 80 }}>Unit</th>
              <th style={{ width: 110 }} className="num">
                Rate
              </th>
              <th style={{ width: 120 }} className="num">
                Amount
              </th>
              <th style={{ width: 50 }}></th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => (
              <tr key={index}>
                <td className="num muted">{index + 1}</td>
                <td>
                  <input
                    list="product-descriptions"
                    value={item.description}
                    onChange={(event) => applyProductMatch(index, event.target.value)}
                    placeholder="Item description"
                  />
                </td>
                <td>
                  <input
                    value={item.hsnCode ?? ''}
                    onChange={(event) => update(index, { hsnCode: event.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="num"
                    type="number"
                    step="any"
                    value={item.qty}
                    onChange={(event) => update(index, { qty: Number(event.target.value) })}
                  />
                </td>
                <td>
                  <input
                    value={item.unit}
                    onChange={(event) => update(index, { unit: event.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="num"
                    type="number"
                    step="any"
                    value={item.rate}
                    onChange={(event) => update(index, { rate: Number(event.target.value) })}
                  />
                </td>
                <td className="num">{formatCurrency(item.qty * item.rate)}</td>
                <td>
                  <button
                    className="small danger"
                    onClick={() => removeRow(index)}
                    title="Remove line"
                  >
                    &times;
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 10 }}>
        <button onClick={addRow}>+ Add Line</button>
      </div>
    </>
  )
}
