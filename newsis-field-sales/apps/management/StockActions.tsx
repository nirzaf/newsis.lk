import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { rpc, type Session, ApiError } from '../../packages/client'
type Payload = {
  transferId: string
  warehouse: string
  direction: string
  quantities: Record<string, number>
}
export function Transfer({
  session,
  warehouse,
  sku,
  locked = false,
}: {
  session: Session
  warehouse: string
  sku: string
  locked?: boolean
}) {
  const client = useQueryClient()
  const [pending, setPending] = useState<Payload>()
  const move = useMutation({
    mutationFn: (body: Payload) => rpc<{ reference: string }>('transfer', session, body),
    onSuccess: () => {
      setPending(undefined)
      void client.invalidateQueries({ queryKey: ['dashboard'] })
    },
    onError: (e) => {
      if (e instanceof ApiError && [400, 403, 417, 422].includes(e.code)) setPending(undefined)
    },
  })
  return (
    <form
      className="movement"
      onSubmit={(e) => {
        e.preventDefault()
        if (locked || move.isPending) return
        const form = new FormData(e.currentTarget)
        const body = pending ?? {
          transferId: crypto.randomUUID(),
          warehouse,
          direction: String(form.get('direction')),
          quantities: { [sku]: Number(form.get('qty')) },
        }
        if (
          confirm(
            body.direction +
              ' ' +
              body.quantities[sku] +
              ' × ' +
              sku +
              ' · ' +
              warehouse +
              '? Check all devices have synced and closed.',
          )
        ) {
          setPending(body)
          move.mutate(body)
        }
      }}
    >
      <select name="direction" aria-label="Movement" disabled={locked || !!pending}>
        <option>Load</option>
        <option>Unload</option>
      </select>
      <label>
        Pieces
        <input
          name="qty"
          required
          disabled={locked || !!pending}
          type="number"
          min="1"
          max="100000"
          step="1"
        />
      </label>
      <button disabled={locked || move.isPending} type="submit">
        {pending ? 'Retry same transfer' : 'Transfer stock'}
      </button>
      {move.error && (
        <p role="alert">
          {move.error.message}{' '}
          {pending && 'Verify transfer ' + pending.transferId + ' before leaving this page.'}
        </p>
      )}
      {move.data && <p role="status">Stock entry {move.data.reference}</p>}
    </form>
  )
}
