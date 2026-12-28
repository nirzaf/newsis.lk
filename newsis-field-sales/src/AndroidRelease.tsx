import { App } from '@capacitor/app'
import { Download } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isAndroid } from '../plugins/native'

export function useInstalledVersion() {
  const [label, setLabel] = useState('')
  useEffect(() => {
    if (!isAndroid) return
    void App.getInfo().then(({ version, build }) => {
      setLabel('Version ' + version + ' (build ' + build + ')')
    }).catch(() => setLabel('See Android Settings → Apps → NEWSIS Sales Live'))
  }, [])
  return label
}

const root = '/assets/android/'

async function latestRelease() {
  const response = await fetch(root + 'latest.json', {
    cache: 'no-store', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new Error()
  const release = await response.json()
  if (release.package !== 'lk.newsis.sales.live' || !Number.isSafeInteger(release.versionCode) ||
      release.versionCode < 1 || typeof release.versionName !== 'string' || release.versionName.length > 32 ||
      !/^\d+(\.\d+){1,3}$/.test(release.versionName) ||
      typeof release.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(release.sha256)) throw new Error()
  if (!Number.isSafeInteger(release.size) || release.size < 1 || release.size > 80 * 1024 * 1024)
    throw new Error()
  return release
}

function releaseLabel(release: { versionName: string; publishedAt?: string }) {
  const version = 'Version ' + release.versionName
  const stamp = release.publishedAt
  if (!stamp || typeof stamp !== 'string' || !Number.isFinite(Date.parse(stamp))) return version
  const date = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Colombo',
  }).format(new Date(stamp))
  return version + ' · Released ' + date
}

export function AndroidRelease() {
  const installed = useInstalledVersion()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [label, setLabel] = useState('')
  useEffect(() => {
    if (isAndroid) return
    let active = true
    void latestRelease().then(release => {
      if (active) setLabel(current => current || releaseLabel(release))
    }).catch(() => {}) // The sign-in form remains usable offline.
    return () => { active = false }
  }, [])
  if (isAndroid) return <p className="app-version">{installed}</p>

  async function download() {
    setBusy(true)
    setError(false)
    try {
      const release = await latestRelease()
      setLabel(releaseLabel(release))
      const apk = await fetch(root + release.sha256 + '.apk', {
        redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(120000),
      })
      if (!apk.ok) throw new Error()
      const blob = await apk.blob()
      if (blob.size !== release.size) throw new Error()
      const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
      const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
      if (hex !== release.sha256) throw new Error()
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.href = url
      link.download = 'NEWSIS-Sales-Live-' + release.versionName + '.apk'
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="android-release">
      <button type="button" disabled={busy} onClick={download}>
        <Download aria-hidden="true" />
        {busy ? 'Downloading and verifying…' : 'Download Android app'}
      </button>
      {label && <p aria-live="polite">{label}</p>}
      {error ? <p role="alert">Could not verify the latest app. Check your connection and try again.</p>
        : <p>Latest signed APK · Android 8 or newer</p>}
    </div>
  )
}
