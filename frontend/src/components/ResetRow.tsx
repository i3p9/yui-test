import { useEffect, useState } from 'react'
import { getDangerStats, resetDatabase } from '../lib/api'
import type { DangerStats } from '../types'
import { Button, Checkbox, Drawer, ErrorBanner, Field, Input, Row, Spinner } from './ui'

/** Clears the library index and watch progress; files on disk, folders and download sources are kept. */
export function ResetRow({ onReset }: { onReset: () => void }) {
  const [open, setOpen] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  return (
    <>
      <Row label="Reset library index" detail={done && <span className="text-emerald-400">{done}</span>}>
        <Button variant="danger" onClick={() => { setDone(null); setOpen(true) }}>Reset…</Button>
      </Row>
      {open && <ResetDrawer onClose={() => setOpen(false)} onDone={(msg) => { setOpen(false); setDone(msg); onReset() }} />}
    </>
  )
}

function ResetDrawer({ onClose, onDone }: { onClose: () => void; onDone: (message: string) => void }) {
  const [stats, setStats] = useState<DangerStats | null>(null)
  const [thumbs, setThumbs] = useState(false)
  const [metadata, setMetadata] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { getDangerStats().then(setStats).catch((e) => setError(e.message)) }, [])

  const reset = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await resetDatabase({ removeThumbnails: thumbs, removeMetadata: metadata })
      onDone(result.message)
    } catch (e) { setError(e instanceof Error ? e.message : 'Reset failed') } finally { setBusy(false) }
  }

  return (
    <Drawer title="Reset library index" onClose={onClose}>
      {!stats ? (error ? <ErrorBanner>{error}</ErrorBanner> : <Spinner />) : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (confirm === 'RESET') void reset() }}>
          <p className="text-sm text-zinc-300">
            Forgets {stats.database.videos.toLocaleString()} videos, {stats.database.channels.toLocaleString()} channels
            and {stats.database.watchProgress.toLocaleString()} watch positions. Your video files, folders and download
            sources stay. Scan again afterwards.
          </p>
          <div className="flex flex-col gap-2">
            {stats.thumbnails.count > 0 && <Checkbox label={`Also delete ${stats.thumbnails.count.toLocaleString()} generated thumbnails`} checked={thumbs} onChange={(e) => setThumbs(e.target.checked)} />}
            {stats.metadata.count > 0 && <Checkbox label={`Also delete ${stats.metadata.count.toLocaleString()} fetched detail files`} checked={metadata} onChange={(e) => setMetadata(e.target.checked)} />}
          </div>
          <Field label="Type RESET to confirm" className="max-w-xs">
            <Input autoFocus value={confirm} placeholder="RESET" onChange={(e) => setConfirm(e.target.value.toUpperCase())} />
          </Field>
          {error && <ErrorBanner>{error}</ErrorBanner>}
          <div className="flex gap-2">
            <Button type="submit" variant="danger" disabled={confirm !== 'RESET' || busy}>{busy ? 'Resetting…' : 'Reset'}</Button>
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
          </div>
        </form>
      )}
    </Drawer>
  )
}
