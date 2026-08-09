import { useCallback, useEffect, useState } from 'react'
import type { Product, ProductInput } from '@shared/types'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'
import { formatCurrency } from '../lib/format'

const EMPTY_PRODUCT: ProductInput = {
  category: '',
  description: '',
  hsnCode: '',
  defaultRate: null,
  unit: 'Nos'
}

export default function Products(): JSX.Element {
  const { notify } = useToast()
  const [products, setProducts] = useState<Product[]>([])
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<{ id: number | null; input: ProductInput } | null>(null)

  const load = useCallback(async () => {
    setProducts(await window.api.products.list(search || undefined))
  }, [search])

  useEffect(() => {
    const timer = setTimeout(load, 200)
    return () => clearTimeout(timer)
  }, [load])

  const save = async (): Promise<void> => {
    if (!editing) return
    if (!editing.input.description.trim()) {
      notify('Description is required.', 'error')
      return
    }
    try {
      if (editing.id === null) {
        await window.api.products.create(editing.input)
        notify('Product added.', 'success')
      } else {
        await window.api.products.update(editing.id, editing.input)
        notify('Product updated.', 'success')
      }
      setEditing(null)
      load()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Failed to save product.', 'error')
    }
  }

  const remove = async (product: Product): Promise<void> => {
    if (!confirm(`Delete "${product.description}" from the catalog?`)) return
    await window.api.products.delete(product.id)
    notify('Product deleted.', 'success')
    load()
  }

  const patch = (changes: Partial<ProductInput>): void => {
    setEditing((prev) => (prev ? { ...prev, input: { ...prev.input, ...changes } } : prev))
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Products / HSN Catalog</h2>
          <p>
            {products.length} items &mdash; used to auto-fill HSN codes and rates while billing
          </p>
        </div>
        <div className="page-actions">
          <button
            className="primary"
            onClick={() => setEditing({ id: null, input: { ...EMPTY_PRODUCT } })}
          >
            Add Product
          </button>
        </div>
      </div>

      <div className="toolbar">
        <input
          placeholder="Search by description, HSN or category..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          style={{ minWidth: 320 }}
        />
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Description</th>
                <th>Category</th>
                <th>HSN Code</th>
                <th>Unit</th>
                <th className="num">Default Rate</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {products.map((product) => (
                <tr key={product.id}>
                  <td>
                    <strong>{product.description}</strong>
                  </td>
                  <td className="muted">{product.category || '-'}</td>
                  <td>{product.hsnCode || '-'}</td>
                  <td>{product.unit}</td>
                  <td className="num">
                    {product.defaultRate !== null ? formatCurrency(product.defaultRate) : '-'}
                  </td>
                  <td>
                    <div className="btn-row">
                      <button
                        className="small"
                        onClick={() =>
                          setEditing({
                            id: product.id,
                            input: {
                              category: product.category,
                              description: product.description,
                              hsnCode: product.hsnCode,
                              defaultRate: product.defaultRate,
                              unit: product.unit
                            }
                          })
                        }
                      >
                        Edit
                      </button>
                      <button className="small danger" onClick={() => remove(product)}>
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {products.length === 0 && (
            <div className="empty">
              {search ? 'No products match your search.' : 'No products yet. Add your first one.'}
            </div>
          )}
        </div>
      </div>

      {editing && (
        <Modal
          title={editing.id === null ? 'Add Product' : 'Edit Product'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button onClick={() => setEditing(null)}>Cancel</button>
              <button className="primary" onClick={save}>
                Save
              </button>
            </>
          }
        >
          <div className="form-grid">
            <div className="field full">
              <label>Description *</label>
              <input
                value={editing.input.description}
                onChange={(event) => patch({ description: event.target.value })}
                autoFocus
              />
            </div>
            <div className="field">
              <label>Category</label>
              <input
                value={editing.input.category ?? ''}
                onChange={(event) => patch({ category: event.target.value })}
                placeholder="e.g. CATRIDGE"
              />
            </div>
            <div className="field">
              <label>HSN Code</label>
              <input
                value={editing.input.hsnCode ?? ''}
                onChange={(event) => patch({ hsnCode: event.target.value })}
                placeholder="e.g. 84663090"
              />
            </div>
            <div className="field">
              <label>Unit</label>
              <input
                value={editing.input.unit}
                onChange={(event) => patch({ unit: event.target.value })}
              />
            </div>
            <div className="field">
              <label>Default Rate</label>
              <input
                className="num"
                type="number"
                value={editing.input.defaultRate ?? ''}
                onChange={(event) =>
                  patch({ defaultRate: event.target.value === '' ? null : Number(event.target.value) })
                }
              />
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
