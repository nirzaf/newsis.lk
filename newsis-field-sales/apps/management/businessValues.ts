// Mirror the management form limits in settings.py. ERPNext still validates every publication.
export const ranges: Record<string, [number, number]> = {
  offlineHours: [1, 12],
  creditDays: [1, 365],
  retentionDays: [1, 3650],
  chequeDays: [0, 120],
  chequeReminderDays: [0, 30],
  paperWidth: [58, 240],
  copies: [1, 3],
  offlineTransactionLimit: [0, 99999999999],
  offlineCreditLimit: [0, 99999999999],
}

export const targetKeys = ['month', 'representative', 'route', 'product', 'category', 'sales', 'collections']
export type Row = Record<string, string>

export function toRows(key: string, value: unknown): Row[] {
  if (key === 'monthlyTargets')
    return (value as Row[]).map((row, index) => ({
      rowId: String(index),
      ...Object.fromEntries(targetKeys.map((k) => [k, String(row[k] ?? '')])),
    }))
  return Object.entries(value as Record<string, number>).map(([sku, amount], index) => ({
    rowId: String(index),
    sku,
    amount: String(amount),
  }))
}

function whole(raw: string, min: number, max: number, prefix = '') {
  if (!/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > max)
    throw Error(`${prefix}Enter a whole number from ${min} to ${max}.`)
  return Number(raw)
}

function parseRows(key: string, rows: Row[]) {
  const unique = new Set<string>()
  if (key === 'monthlyTargets') {
    if (rows.length > 500) throw Error('Use up to 500 targets.')
    return rows.map((row, index) => {
      const prefix = `Target ${index + 1}. `
      if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(row.month)) throw Error(`${prefix}Choose a month.`)
      if (!row.representative.trim()) throw Error(`${prefix}Enter a sales person.`)
      const fields = Object.fromEntries(targetKeys.slice(0, 5).map((k) => [k, row[k].trim()]))
      const id = JSON.stringify(fields)
      if (unique.has(id)) throw Error(`${prefix}A target already exists for this combination.`)
      unique.add(id)
      const sales = whole(row.sales, 0, 99999999999, prefix)
      const collections = whole(row.collections, 0, 99999999999, prefix)
      if (!sales && !collections) throw Error(`${prefix}Enter a positive sales or collection amount.`)
      return { ...fields, sales, collections }
    })
  }
  if (rows.length > 2000) throw Error('Use up to 2,000 products.')
  return Object.fromEntries(
    rows.map(({ sku, amount }, index) => {
      const code = sku.trim()
      const prefix = `Product ${index + 1}. `
      if (!code) throw Error(`${prefix}Enter a product code.`)
      if (unique.has(code)) throw Error(`${prefix}This product code is already in the list.`)
      unique.add(code)
      return [code, whole(amount, 0, key === 'discountLimits' ? 10000 : 100000, prefix)]
    }),
  )
}

function parse(key: string, original: unknown, raw: unknown) {
  if (key === 'defaultTransaction' && raw !== 'invoice' && raw !== 'order')
    throw Error('Choose Pre Order or Sales Invoice.')
  if (key === 'creditSales' && typeof raw !== 'boolean') throw Error('Choose whether to allow credit sales.')
  if (key === 'monthlyTargets' || key === 'discountLimits' || key === 'freeLimits')
    return parseRows(key, raw as Row[])
  if (typeof raw !== 'string') return raw
  if (typeof original === 'number') return whole(raw, ...ranges[key])
  if (Array.isArray(original)) {
    const rows = raw
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    if (rows.length > (key === 'reportRecipients' ? 25 : 500))
      throw Error('Too many entries. Shorten the list.')
    if (rows.some((item) => item.length > 140)) throw Error('Use at most 140 characters per entry.')
    if (new Set(rows.map((s) => s.toLowerCase())).size !== rows.length)
      throw Error('Remove duplicate entries.')
    if (
      key === 'reportRecipients' &&
      rows.some((email) => !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email))
    )
      throw Error('Enter one valid manager email address per line.')
    return rows
  }
  if (key === 'reportTime' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(raw)) throw Error('Choose a delivery time.')
  return raw.trim()
}

export function reviewDraft(values: Record<string, unknown>, draft: Record<string, unknown>) {
  const changes: Record<string, unknown> = {}
  const errors: Record<string, string> = {}
  for (const [key, raw] of Object.entries(draft)) {
    if (key === 'specialOrders') continue
    try {
      const next = parse(key, values[key], raw)
      const comparable = (v: unknown) => (key === 'monthlyTargets' ? toRows(key, v) : v)
      if (JSON.stringify(comparable(next)) !== JSON.stringify(comparable(values[key]))) changes[key] = next
    } catch (error) {
      errors[key] = (error as Error).message
    }
  }
  const effective = { ...values, ...changes }
  if (!effective.orders && effective.defaultTransaction === 'order' &&
    ('orders' in changes || 'defaultTransaction' in changes))
    errors.defaultTransaction = 'Enable Pre Orders or choose Sales Invoice as the default.'
  return { changes, errors, dirty: [...new Set([...Object.keys(changes), ...Object.keys(errors)])] }
}
