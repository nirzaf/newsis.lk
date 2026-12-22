import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { rpc, type Session } from '../../packages/client'

const labels = {
  cash_account: 'Cash account',
  bank_account: 'Bank account',
  damaged: 'Damaged stock warehouse',
  customer_group: 'Customer group',
  territory: 'Territory',
}
type Field = keyof typeof labels
type Options = {
  company: string
  priceList: string
  revision: string
  posting: boolean
  choices: Record<Field, string[]>
  values: Record<Field, string | null>
  discount: number
  free: boolean
  sellers: Record<string, { employee: string; user: string }>
  vehicles: string[]
  routes: string[]
  customers: { name: string; customer_name: string }[]
}
export function SalesSetup({ session }: { session: Session }) {
  const [open, toggle] = useState(false)
  const [create, newRoute] = useState(false)
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['field-setup', session.user],
    enabled: open,
    queryFn: () => rpc<Options>('setup_options', session),
    refetchOnWindowFocus: false,
  })
  const save = useMutation({
    mutationFn: ({ method, body }: { method: string; body: object }) => rpc(method, session, body),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['field-setup'] })
      await client.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
  const data = query.data
  return (
    <details className="sales-setup" onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>Sales settings and route assignments</summary>
      {query.isFetching && <p role="status">Loading ERPNext options…</p>}
      {query.error && <p role="alert">{query.error.message}</p>}
      {data && (
        <>
          <p>
            {data.company} · {data.priceList} · {data.posting ? 'Posting enabled' : 'Posting disabled'}
          </p>
          {Object.values(data.values).some((v) => !v) && (
            <p role="status">
              Setup incomplete. Save available choices now and refresh after adding missing records in
              ERPNext. All accounts and mappings are required before selling.
            </p>
          )}
          <form
            key={data.revision}
            onSubmit={(e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              if (!confirm('Apply these company settings to all field routes?')) return
              save.mutate({
                method: 'save_setup',
                body: {
                  values: Object.fromEntries(Object.keys(labels).map((k) => [k, fd.get(k)])),
                  revision: data.revision,
                  discount: Math.round(Number(fd.get('discount')) * 100),
                  free: Number(fd.get('free')),
                },
              })
            }}
          >
            {(Object.keys(labels) as Field[]).map((k) => (
              <label key={k}>
                {labels[k]}
                <select
                  name={k}
                  required={data.posting || !!data.values[k]}
                  defaultValue={data.values[k] ?? ''}
                >
                  <option value="">
                    {data.choices[k].length ? 'Select from ERPNext' : 'No eligible ERPNext records'}
                  </option>
                  {data.choices[k].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            ))}
            <label>
              Maximum discount (%)
              <input
                type="number"
                name="discount"
                min={0}
                max={100}
                step="0.01"
                defaultValue={data.discount / 100}
                required
              />
            </label>
            <label>
              Free issues
              <select name="free" defaultValue={data.free ? '1' : '0'}>
                <option value="0">Disabled</option>
                <option value="1">Allowed</option>
              </select>
            </label>
            <button type="submit" disabled={save.isPending}>
              Save sales settings
            </button>
          </form>
          <h3>Assign a new salesperson</h3>
          {!data.customers.length && (
            <p>No customers available. Add customers in ERPNext or check your customer permissions.</p>
          )}
          {!Object.keys(data.sellers).length && (
            <p>
              Link an active ERPNext Sales Person to an employee with an enabled login and the Field
              Salesperson role.
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const form = e.currentTarget
              const fd = new FormData(form)
              if (!confirm('Grant field access for this salesperson, route and vehicle?')) return
              save.mutate(
                {
                  method: 'assign_route',
                  body: {
                    seller: fd.get('seller'),
                    vehicle: fd.get('vehicle'),
                    route: fd.get('route'),
                    create: Number(create),
                    customers: fd.getAll('customers'),
                  },
                },
                {
                  onSuccess: () => {
                    form.reset()
                    newRoute(false)
                  },
                },
              )
            }}
          >
            <label>
              Sales Person
              <select required name="seller">
                <option value="">Select salesperson</option>
                {Object.entries(data.sellers).map(([k, v]) => (
                  <option value={k} key={k}>
                    {k} · {v.employee} · {v.user}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Vehicle warehouse
              <select name="vehicle" required>
                <option value="">Select vehicle</option>
                {data.vehicles.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Route type
              <select
                value={create ? 'new' : 'existing'}
                onChange={(e) => newRoute(e.target.value === 'new')}
              >
                <option value="existing">Existing route</option>
                <option value="new">New route</option>
              </select>
            </label>
            {create ? (
              <>
                <label>
                  Route name
                  <input name="route" required maxLength={140} />
                </label>
                <label>
                  Customers
                  <select name="customers" required multiple size={6}>
                    {data.customers.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.customer_name} · {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : (
              <label>
                Route
                <select required name="route">
                  <option value="">Select route</option>
                  {data.routes.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            )}
            <button
              type="submit"
              disabled={
                save.isPending ||
                !Object.keys(data.sellers).length ||
                !data.vehicles.length ||
                !(create ? data.customers.length : data.routes.length)
              }
            >
              Assign route
            </button>
          </form>
        </>
      )}
      {save.error && <p role="alert">{save.error.message} Refresh options and check current assignments.</p>}
      {save.isSuccess && (
        <p role="status">
          {save.variables.method === 'save_setup'
            ? 'Sales settings saved.'
            : 'Route assigned. Verify the device before approval.'}
        </p>
      )}
      <button type="button" disabled={query.isFetching || save.isPending} onClick={() => query.refetch()}>
        Refresh options
      </button>
    </details>
  )
}
