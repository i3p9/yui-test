import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { checkPath, getConfig, getScanStatus, startScan, updateConfig } from '../lib/api'
import type { Config } from '../types'
import { ScanProgressPanel, useScanStatus } from './ScanStatus'
import { Button, ErrorBanner, Field, Input, Logo, Select, Spinner } from './ui'

/** Shown on Home while the library is empty: add the first folder, or wait for the scan. */
export function Welcome({ onReady }: { onReady: () => void }) {
  const [config, setConfig] = useState<Config | null>(null)
  const scan = useScanStatus(onReady)
  useEffect(() => { getConfig().then(setConfig).catch(() => {}) }, [])
  const begin = async () => {
    await startScan({ mode: 'incremental' })
    if (!(await getScanStatus()).isRunning) onReady() // already done
    await scan.poll()
  }

  if (!config || !scan.status) return <div className="flex justify-center py-20"><Spinner /></div>
  if (scan.status.isRunning) return <div className="mx-auto max-w-xl py-16"><ScanProgressPanel status={scan.status} /></div>
  if (config.libraries.length === 0) return <AddFirstFolder config={config} onAdded={async (next) => { setConfig(next); await begin() }} />

  return (
    <div className="mx-auto max-w-md py-20 text-center">
      <h2 className="text-lg font-semibold">No videos found</h2>
      <p className="mt-1 break-all text-sm text-zinc-400">{config.libraries.filter((l) => !l.skip).map((l) => l.path).join(', ') || 'Every folder is turned off'}</p>
      <div className="mt-5 flex justify-center gap-2">
        <Button variant="primary" onClick={begin}>Scan again</Button>
        <Link to="/manage" className="inline-flex h-8 items-center px-3 text-[13px] font-medium text-zinc-200 hover:bg-zinc-800">Manage folders</Link>
      </div>
    </div>
  )
}

function AddFirstFolder({ config, onAdded }: { config: Config; onAdded: (config: Config) => Promise<void> }) {
  const [path, setPath] = useState('')
  const [mediaType, setMediaType] = useState('channel_archive')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const check = await checkPath(path)
      if (!check.ok) throw new Error(check.error)
      const name = path.replace(/\/+$/, '').split('/').pop() || 'Videos'
      const next = { ...config, libraries: [{ path, name, mediaType, skip: false }] }
      await updateConfig(next)
      await onAdded(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add the folder')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-md space-y-4 py-16">
      <div className="flex flex-col items-center gap-3 pb-2 text-center">
        <Logo className="h-10 w-10" />
        <h1 className="text-xl font-semibold">Where are your videos?</h1>
      </div>
      <Field label="Folder">
        <Input autoFocus required className="font-mono" placeholder="/media" value={path} onChange={(e) => setPath(e.target.value)} />
      </Field>
      <Field label="Contains">
        <Select className="w-full" value={mediaType} onChange={(e) => setMediaType(e.target.value)}>
          <option value="channel_archive">Channel folders</option>
          <option value="liked_videos">Liked videos</option>
        </Select>
      </Field>
      {error && <ErrorBanner>{error}</ErrorBanner>}
      <Button type="submit" variant="primary" className="w-full justify-center" disabled={busy || !path}>{busy ? 'Adding…' : 'Add and scan'}</Button>
    </form>
  )
}
