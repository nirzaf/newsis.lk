import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ShieldCheck, ShieldOff, Smartphone, TriangleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import { ApiError, rpc, type Session } from '../../packages/client'

type Row = Record<string, unknown>
export function DeviceActions({
  item,
  devices,
  session,
  review,
  notify,
}: {
  item: Row
  devices: Row[]
  session: Session
  review: (id: string) => void
  notify: (message: string) => void
}) {
  const client = useQueryClient()
  const dialog = useRef<HTMLDialogElement>(null)
  const [synced, setSynced] = useState(false)
  const reapprove = item.status === 'Revoked'
  const approve = reapprove || item.status === 'Pending'
  const active = approve && devices.find((d) => d.user === item.user && d.status === 'Active')
  const verb = reapprove ? 'Re-approve' : approve ? 'Approve' : 'Revoke'
  const Icon = active ? TriangleAlert : approve ? ShieldCheck : ShieldOff
  const action = useMutation({
    mutationFn: async () => {
      const status = approve ? 'Active' : 'Revoked'
      const result = await rpc<{ status: string }>('device_status', session, {
        deviceId: item.deviceId,
        status,
        ...(reapprove ? { reapproveRevision: item.revision } : {}),
      })
      if (result.status !== status) throw Error('Unexpected status')
    },
    onSuccess: () => {
      dialog.current?.close()
      notify(
        `Device ${approve ? 'approved' : 'revoked'} for ${item.user}.${approve ? ' The salesperson can sign in again.' : ''}`,
      )
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['dashboard', session.user] }),
  })
  if (!approve && item.status !== 'Active') return null
  return (
    <div className="device-actions">
      <button
        type="button"
        className={active ? 'conflict' : approve ? 'approve' : 'revoke'}
        disabled={action.isPending}
        onClick={() => {
          action.reset()
          notify('')
          setSynced(false)
          dialog.current?.showModal()
        }}
      >
        <Icon aria-hidden />
        {active ? 'Review conflict' : verb}
      </button>
      {active && <small>Another device is active</small>}
      <dialog
        ref={dialog}
        aria-label={active ? 'Device conflict' : verb + ' device'}
        onCancel={(e) => {
          if (action.isPending) e.preventDefault()
        }}
      >
        <div className="device-heading">
          <Icon aria-hidden />
          <h2>{active ? 'Another device is active' : verb + ' device?'}</h2>
        </div>
        <p>{String(item.user)}</p>
        <strong>{reapprove ? 'Revoked device' : approve ? 'Requested device' : 'Active device'}</strong>
        <code>{String(item.deviceId)}</code>
        {active ? (
          <>
            <strong>Active device</strong>
            <code>{String(active.deviceId)}</code>
            <p>
              {reapprove
                ? 'Sync any pending records and revoke the active device before restoring this one.'
                : 'Verify both IDs with the salesperson. In Approvals, review the device replacement to revoke the active device and transfer the open shift.'}
            </p>
            <p>
              Sync the old device first if possible. Only pending records already backed up can be recovered
              when the salesperson signs in on the replacement.
            </p>
          </>
        ) : reapprove ? (
          <label>
            <input type="checkbox" checked={synced} onChange={(e) => setSynced(e.target.checked)} />I verified
            this device ID with the salesperson and reviewed any unsynced work before restoring access.
          </label>
        ) : approve ? (
          <p>Confirm this ID with the salesperson before granting access to field sales.</p>
        ) : (
          <>
            <p>This device will lose access. Keep it until you have confirmed all pending work in ERPNext.</p>
            <label>
              <input type="checkbox" checked={synced} onChange={(e) => setSynced(e.target.checked)} />
              All work on this device has synced
            </label>
          </>
        )}
        {action.error && !active && (
          <p role="alert">
            {action.error instanceof ApiError && [401, 403, 429].includes(action.error.code)
              ? action.error.message
              : 'Could not confirm the change. Refresh Devices and check the current status before retrying.'}
          </p>
        )}
        <footer>
          <button type="button" disabled={action.isPending} onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          {active ? (
            <button
              type="button"
              className="approve"
              onClick={() => {
                dialog.current?.close()
                review(String(active.user))
              }}
            >
              <Smartphone aria-hidden />
              Show seller devices
            </button>
          ) : (
            <button
              type="button"
              className={approve ? 'approve' : 'danger'}
              disabled={
                action.isPending || ((!approve || reapprove) && !synced) || (reapprove && !item.revision)
              }
              onClick={() => action.mutate()}
            >
              <Icon aria-hidden />
              {action.isPending ? 'Saving…' : verb + ' device'}
            </button>
          )}
        </footer>
      </dialog>
    </div>
  )
}
