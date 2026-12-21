import { useRef, useState } from 'react'
import { CameraOff, Clock3, MapPin, ScanFace, X } from 'lucide-react'
import { rpc, type Session } from '../../packages/client'

type Proof = { location: [number, number] | null; photo: string | null }
type Details = Record<'checkin' | 'checkout', Proof>
export function hours(start: unknown, end: unknown, now: unknown) {
  const minutes = Math.floor((Date.parse(String(end || now)) - Date.parse(String(start))) / 60000)
  if (!Number.isFinite(minutes) || minutes < 0) return '—'
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m${end ? '' : ' · Active'}`
}
export function localTime(value: unknown) {
  return value
    ? new Date(String(value)).toLocaleString('en-GB', {
        timeZone: 'Asia/Colombo',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Still on duty'
}
export function Attendance({ row, session }: { row: Record<string, unknown>; session: Session }) {
  const modal = useRef<HTMLDialogElement>(null)
  const [details, set] = useState<Details>()
  const [failed, fail] = useState(false)
  const [zoom, expand] = useState<string>()
  const request = useRef(0)
  async function load() {
    const id = ++request.current
    fail(false)
    try {
      const result = await rpc<Details>('attendance', session, { sessionId: row.id })
      if (id === request.current) set(result)
    } catch {
      if (id === request.current) fail(true)
    }
  }
  return (
    <>
      <button
        type="button"
        className="approve"
        onClick={() => {
          modal.current?.showModal()
          void load()
        }}
      >
        <ScanFace aria-hidden />
        View attendance
      </button>
      <dialog
        className="shift-view"
        ref={modal}
        aria-label="Attendance details"
        onClose={() => {
          request.current++
          set(undefined)
          fail(false)
          expand(undefined)
        }}
      >
        <div className="shift-title">
          <h2>Attendance</h2>
          <button type="button" aria-label="Close attendance" onClick={() => modal.current?.close()}>
            <X />
          </button>
        </div>
        <strong>{String(row.user)}</strong>
        <p>
          {String(row.route)} · {String(row.warehouse)}
        </p>
        <div className="shift-duration">
          <Clock3 /> Working time · {String(row.hours)}
        </div>
        {failed ? (
          <p role="alert">
            Unable to load attendance.{' '}
            <button type="button" onClick={load}>
              Try again
            </button>
          </p>
        ) : !details ? (
          <p role="status">Loading attendance…</p>
        ) : (
          <div className="shift-grid">
            {(['checkin', 'checkout'] as const).map((kind) => {
              const label = kind === 'checkin' ? 'Check-in' : 'Check-out'
              const time = kind === 'checkin' ? row.startedAt : row.endedAt
              const { location, photo } = details[kind]
              if (zoom && zoom !== kind) return null
              return (
                <section key={kind}>
                  <h3>{label}</h3>
                  <p>{localTime(time)} · Sri Lanka</p>
                  {photo ? (
                    <button
                      className="portrait"
                      type="button"
                      aria-label={zoom ? 'Reduce photo' : 'Enlarge ' + label}
                      onClick={() => expand(zoom ? undefined : kind)}
                    >
                      <img className={zoom ? 'expanded' : ''} src={photo} alt={label + ' selfie'} />
                    </button>
                  ) : (
                    <div className="missing-photo">
                      <CameraOff />
                      {time ? 'No selfie attached' : 'Awaiting check-out'}
                    </div>
                  )}
                  {location ? (
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${location.join(',')}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <MapPin />
                      Google Maps ↗<small>{location.map((n) => n.toFixed(5)).join(', ')}</small>
                    </a>
                  ) : (
                    !!time && <p>Location unavailable</p>
                  )}
                </section>
              )
            })}
          </div>
        )}
      </dialog>
    </>
  )
}
