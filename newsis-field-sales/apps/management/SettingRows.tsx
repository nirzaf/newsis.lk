import { Plus, Trash2 } from 'lucide-react'
import { type Row, targetKeys } from './businessValues'

const labels: Record<string, string> = {
  month: 'Month',
  representative: 'Sales person',
  route: 'Route',
  product: 'Product',
  category: 'Category',
  sales: 'Sales (LKR cents)',
  collections: 'Collections (LKR cents)',
  sku: 'Product code',
}

export function SettingRows({
  name,
  label,
  rows,
  change,
  problem,
}: {
  name: string
  label: string
  rows: Row[]
  change: (rows: Row[]) => void
  problem?: string
}) {
  const targets = name === 'monthlyTargets'
  const columns = targets ? targetKeys : ['sku', 'amount']
  const unit = name === 'discountLimits' ? 'Basis points' : 'Free pieces'
  const caption = targets ? 'target' : 'product'
  return (
    <div className="biz-field biz-rows" data-setting={name} id={`setting-${name}`} tabIndex={-1}>
      <strong>{label}</strong>
      <small>
        {targets
          ? 'Month and sales person are required. Leave route, product or category blank for all.'
          : name === 'discountLimits'
            ? '100 basis points = 1% discount'
            : 'Use whole pieces per product.'}
      </small>
      {rows.map((row, index) => (
        <div className="biz-row" key={row.rowId}>
          {columns.map((key) => {
            const numeric = ['sales', 'collections', 'amount'].includes(key)
            return (
              <div className="biz-field" key={key}>
                <label htmlFor={name + index + key}>{labels[key] ?? unit}</label>
                <input
                  id={name + index + key}
                  value={row[key]}
                  maxLength={140}
                  type={numeric ? 'number' : key === 'month' ? 'month' : 'text'}
                  min={numeric ? 0 : undefined}
                  onChange={(e) =>
                    change(rows.map((item, i) => (i === index ? { ...item, [key]: e.target.value } : item)))
                  }
                />
              </div>
            )
          })}
          <button
            type="button"
            aria-label={`Remove ${caption} ${index + 1}`}
            onClick={() => change(rows.filter((_, i) => i !== index))}
          >
            <Trash2 aria-hidden />
          </button>
        </div>
      ))}
      {problem && <small role="alert">{problem}</small>}
      <button
        type="button"
        onClick={() =>
          change([
            ...rows,
            {
              rowId: crypto.randomUUID(),
              ...Object.fromEntries(columns.map((k) => [k, k === 'sales' || k === 'collections' ? '0' : ''])),
            },
          ])
        }
      >
        <Plus aria-hidden />
        Add {caption}
      </button>
    </div>
  )
}
