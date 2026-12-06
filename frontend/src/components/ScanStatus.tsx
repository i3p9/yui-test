import { useEffect, useRef, useState } from 'react'
import { getScanStatus, startScan } from '../lib/api'
import type { ScanProgress } from '../types'
import { formatElapsed } from '../utils/format'
import { Button, ErrorBanner, Menu, ProgressBar } from './ui'

/** Polls the scan status (fast while running) and calls onFinished when a scan ends. */
export function useScanStatus(onFinished: () => void) {
  const [status, setStatus] = useState<ScanProgress | null>(null)
  const wasRunning = useRef(false)
  const finished = useRef(onFinished)
  finished.current = onFinished
  const running = !!status?.isRunning

  useEffect(() => {
    let active = true
    const poll = () => getScanStatus().then((s) => {
      if (!active) return
      setStatus(s)
      if (wasRunning.current && !s.isRunning) finished.current()
      wasRunning.current = s.isRunning
    }).catch(() => {})
    poll()
    const timer = setInterval(poll, running ? 1000 : 5000)
    return () => { active = false; clearInterval(timer) }
  }, [running])

  return { status, poll: () => getScanStatus().then(setStatus).catch(() => {}) }
}

export function ScanButton({ scan, onStarted }: { scan: ReturnType<typeof useScanStatus>; onStarted: () => void }) {
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = !!scan.status?.isRunning

  const start = async (mode: 'incremental' | 'full') => {
    setStarting(true)
    setError(null)
    try {
      await startScan({ mode })
      await scan.poll()
      onStarted()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the scan')
    } finally {
      setStarting(false)
    }
  }

  return (
    <>
      <Menu label="More scan options" items={[
        { label: 'Full rescan', onSelect: () => start('full'), disabled: running || starting },
      ]} />
      <Button variant="primary" onClick={() => start('incremental')} disabled={running || starting}>
        {running ? 'Scanning…' : 'Scan now'}
      </Button>
      {error && <ErrorBanner className="basis-full">{error}</ErrorBanner>}
    </>
  )
}

const phaseLabels: Record<string, string> = { scanning: 'Reading folders', thumbnails: 'Making thumbnails', metadata: 'Fetching details', complete: 'Finishing' }

export function ScanProgressPanel({ status }: { status: ScanProgress }) {
  const bar = status.phase === 'thumbnails' ? { value: status.thumbnailsGenerated, max: status.thumbnailsTotal }
    : status.phase === 'metadata' ? { value: status.metadataFetched, max: status.metadataTotal } : {}
  const counts = status.phase === 'thumbnails' ? `${status.thumbnailsGenerated ?? 0} of ${status.thumbnailsTotal ?? 0}`
    : status.phase === 'metadata' ? `${status.metadataFetched ?? 0} of ${status.metadataTotal ?? 0}`
    : `${status.videosScanned ?? 0} found · ${status.videosAdded ?? 0} new`
  const current = status.phase === 'scanning' ? status.currentLibrary : status.phase === 'thumbnails' ? status.currentThumbnail : status.currentMetadata
  const elapsed = status.startedAt ? Date.now() - new Date(status.startedAt).getTime() : 0

  return (
    <section aria-live="polite" aria-label="Scan progress" className="space-y-2.5 border border-zinc-800 bg-zinc-950 px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">{phaseLabels[status.phase ?? ''] ?? 'Scanning'}{status.mode === 'full' && ' · full rescan'}</span>
        <span className="text-sm text-zinc-400 tabular-nums">{counts} · {formatElapsed(elapsed)}</span>
      </div>
      <ProgressBar label="Scan progress" {...bar} />
      {current && <p className="truncate text-xs text-zinc-500" title={current}>{current}</p>}
      {status.errors.length > 0 && (
        <details className="text-xs text-red-300">
          <summary className="cursor-pointer">{status.errors.length} {status.errors.length === 1 ? 'problem' : 'problems'}</summary>
          <div className="mt-1 max-h-28 space-y-0.5 overflow-y-auto">
            {status.errors.slice(0, 20).map((e, i) => <p key={i} className="break-words">{e}</p>)}
          </div>
        </details>
      )}
    </section>
  )
}
