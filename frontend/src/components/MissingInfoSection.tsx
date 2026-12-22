import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  getChannelImageStatus,
  getCommentFetchStatus,
  getCommentStatus,
  getLikedOrderStatus,
  getMetadataFetchStatus,
  getMetadataStats,
  getMissingCaptionList,
  getMissingCommentList,
  getTranscriptStatus,
  importLikedOrder,
  retryChannelImagesFailed,
  retryCommentsSkipped,
  retryMetadataSkipped,
  retryTranscriptSkipped,
  startCaptionFetch,
  startChannelImageDownload,
  startCommentFetch,
  startMetadataFetch,
  startTranscribing,
  stopChannelImageDownload,
  stopCommentFetch,
  stopMetadataFetch,
  stopTranscriptWork,
  type CommentFetchStatus,
  type CommentStatus,
  type LikedOrderStatus,
  type TranscriptStatus,
} from '../lib/api'
import { saveText } from '../lib/save-text'
import type { ChannelImageStatus, FetchItemError, MetadataFetchStatus, MetadataStats } from '../types'
import { Button, Checkbox, cx, IconButton, ProgressBar, Section } from './ui'

const err = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback)
const formatHours = (seconds: number) => seconds < 3600 ? `${Math.max(1, Math.round(seconds / 60))} min` : `${Math.round(seconds / 3600)} h`

const UpToDate = () => <span className="text-[13px] text-zinc-500">Up to date</span>

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true"
      className={cx('h-4 w-4 transition-transform duration-150 ease-out', open && 'rotate-180')}>
      <path d="M5.5 7.5 10 12l4.5-4.5" strokeLinecap="square" />
    </svg>
  )
}

/** One row in Missing info: quiet at rest, inline progress when running, details on demand. */
function InfoRow({
  label,
  summary,
  currentItem,
  progress,
  actions,
  details,
  defaultOpen,
}: {
  label: string
  summary?: ReactNode
  currentItem?: string
  progress?: { value?: number; max?: number }
  actions: ReactNode
  details?: ReactNode
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(!!defaultOpen)
  const panelId = useId()

  return (
    <div>
      <div className="flex min-h-[54px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
        <div className="min-w-[min(12rem,100%)] flex-1 basis-0">
          <div className="font-medium text-white">{label}</div>
          {summary && <div className="mt-0.5 break-words text-xs leading-relaxed text-zinc-400 tabular-nums">{summary}</div>}
          {currentItem && <div className="mt-0.5 truncate text-xs text-zinc-500" title={currentItem}>{currentItem}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          {details && (
            <IconButton
              aria-label={`${label} details`}
              title={open ? 'Hide details' : 'Show details'}
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => setOpen((v) => !v)}
              className={cx(open && 'bg-zinc-900 text-white')}
            >
              <ChevronIcon open={open} />
            </IconButton>
          )}
        </div>
      </div>

      {progress && (
        <div className="px-4 pb-3">
          <ProgressBar label={`${label} progress`} value={progress.value} max={progress.max} />
        </div>
      )}

      {details && open && (
        <div id={panelId} className="yui-expand-in space-y-3 border-t border-zinc-800/80 bg-zinc-900/50 px-4 py-3 text-xs text-zinc-400">
          {details}
        </div>
      )}
    </div>
  )
}

/** Clean horizontal stat list inside a row's expanded details panel. */
function StatBreakdown({ items, goneCount }: { items: Array<[number, string]>; goneCount?: number }) {
  const visible = items.filter(([n]) => n > 0)
  if (visible.length === 0 && !goneCount) return null
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 tabular-nums">
      {visible.map(([n, text]) => (
        <span key={text}>
          <span className="font-medium text-zinc-200">{n.toLocaleString()}</span>{' '}
          <span className="text-zinc-500">{text}</span>
        </span>
      ))}
      {goneCount ? (
        <span>
          <span className="font-medium text-zinc-200">{goneCount.toLocaleString()}</span>{' '}
          <span className="text-zinc-500">gone from YouTube</span>
          <span className="mx-1.5 text-zinc-600">·</span>
          <Link to="/only-on-yui" className="text-zinc-300 underline decoration-zinc-600 underline-offset-2 hover:text-white hover:decoration-white">
            View
          </Link>
        </span>
      ) : null}
    </div>
  )
}

function AgeNotice({ count }: { count: number }) {
  if (!count) return null
  return (
    <p className="text-zinc-400">
      Age-restricted videos need{' '}
      <a href="#youtube-cookies" className="text-zinc-200 underline decoration-zinc-500 underline-offset-2 hover:text-white hover:decoration-white">
        YouTube cookies
      </a>{' '}
      to fetch.
    </p>
  )
}

function RecentFailures({ items }: { items?: FetchItemError[] }) {
  if (!items?.length) return null
  return (
    <ul className="max-h-28 space-y-1 overflow-y-auto border-t border-zinc-800 pt-2 text-[11px] leading-relaxed">
      {items.map((item, i) => (
        <li key={`${item.id}-${i}`} className="flex gap-2 break-words">
          <span className="flex-shrink-0 font-mono text-zinc-500">{item.id}</span>
          <span className="min-w-0 text-zinc-400">{item.reason}</span>
        </li>
      ))}
    </ul>
  )
}

function AttentionParts({ missing, missingLabel = 'missing', ageRestricted = 0, failed = 0 }: {
  missing: number
  missingLabel?: string
  ageRestricted?: number
  failed?: number
}) {
  const parts: ReactNode[] = []
  if (missing > 0) parts.push(<span key="m" className="text-zinc-400">{missing.toLocaleString()} {missingLabel}</span>)
  if (ageRestricted > 0) parts.push(<span key="a" className="text-amber-400/90">{ageRestricted.toLocaleString()} need cookies</span>)
  if (failed > 0) parts.push(<span key="f" className="text-amber-400/90">{failed.toLocaleString()} failed</span>)
  if (!parts.length) return null
  return (
    <>
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 && <span className="mx-1.5 text-zinc-600">·</span>}
          {part}
        </span>
      ))}
    </>
  )
}

export function MissingInfoSection() {
  return (
    <Section title="Missing info" id="missing-info">
      <VideoDetailsRow />
      <ChannelArtRow />
      <TranscriptsRow />
      <CommentsRow />
      <LikedOrderRow />
    </Section>
  )
}

/** Titles, dates and thumbnails fetched from YouTube for videos without an .info.json. */
function VideoDetailsRow() {
  const [counts, setCounts] = useState<MetadataStats | null>(null)
  const [run, setRun] = useState<MetadataFetchStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const running = !!run?.isRunning

  const load = () => getMetadataStats().then(setCounts).catch((e) => setError(err(e, 'Could not load')))
  useEffect(() => { load(); getMetadataFetchStatus().then(setRun).catch(() => {}) }, [])
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => {
      getMetadataFetchStatus().then((s) => {
        setRun(s)
        if (!s.isRunning) load()
      }).catch(() => {})
    }, 1000)
    return () => clearInterval(timer)
  }, [running])

  const start = async () => {
    setError(null)
    setBusy(true)
    try {
      // Next to the video when the library allows it, so the details travel with the file.
      await startMetadataFetch(undefined, counts?.canWriteToLibraries ? 'with_video' : 'app_data')
      setRun(await getMetadataFetchStatus())
    } catch (e) { setError(err(e, 'Could not start')) }
    finally { setBusy(false) }
  }

  const stop = async () => {
    setError(null)
    try { await stopMetadataFetch(); setRun(await getMetadataFetchStatus()) }
    catch (e) { setError(err(e, 'Could not stop')) }
  }

  const retrySkipped = async () => {
    setError(null)
    setBusy(true)
    try {
      await retryMetadataSkipped()
      await load()
      setRun(await getMetadataFetchStatus())
    } catch (e) { setError(err(e, 'Could not reset skipped videos')) }
    finally { setBusy(false) }
  }

  const missing = counts?.toFetch ?? 0
  const age = counts?.ageRestricted ?? 0
  const failed = counts?.failed ?? 0
  const skipped = age + failed
  const runError = error || (!running ? run?.error : undefined)
  const total = run?.metadataTotal ?? 0
  const done = (run?.metadataFetched ?? 0) + (run?.metadataFailed ?? 0)

  const summary = running
    ? `${done.toLocaleString()} of ${total.toLocaleString()}${run?.metadataFailed ? ` · ${run.metadataFailed.toLocaleString()} skipped` : ''}`
    : runError ? <span className="text-red-400">{runError}</span>
    : counts ? <AttentionParts missing={missing} ageRestricted={age} failed={failed} />
    : undefined

  const details = counts && (
    <>
      <StatBreakdown
        items={[
          [counts.complete, 'complete'],
          [missing, 'missing'],
          [age, 'age-restricted'],
          [failed, 'failed'],
        ]}
        goneCount={counts.gone}
      />
      <AgeNotice count={age} />
      <RecentFailures items={run?.recentErrors} />
      {skipped > 0 && !running && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={retrySkipped} disabled={busy}>
            Retry {skipped.toLocaleString()} skipped
          </Button>
        </div>
      )}
    </>
  )

  return (
    <InfoRow
      label="Video details"
      summary={summary}
      currentItem={running ? run?.currentMetadata : undefined}
      progress={running ? { value: done, max: total || undefined } : undefined}
      details={details}
      actions={
        running ? <Button onClick={stop}>Stop</Button>
        : counts && !missing ? (skipped > 0 ? null : <UpToDate />)
        : <Button onClick={start} disabled={!counts || busy}>Fetch {missing ? missing.toLocaleString() : ''}</Button>
      }
    />
  )
}

/** Channel avatars and banners. By default only channels with 5+ videos, so stray liked uploaders don't flood it. */
function ChannelArtRow() {
  const [status, setStatus] = useState<ChannelImageStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const running = !!status?.isRunning

  const load = () => getChannelImageStatus(all).then(setStatus).catch((e) => setError(err(e, 'Could not load')))
  useEffect(() => { load() }, [all])
  useEffect(() => {
    if (!running) return
    const timer = setInterval(load, 1000)
    return () => clearInterval(timer)
  }, [running, all])

  const start = async () => {
    setError(null)
    setBusy(true)
    try { await startChannelImageDownload(all); await load() }
    catch (e) { setError(err(e, 'Could not start')) }
    finally { setBusy(false) }
  }

  const stop = async () => {
    setError(null)
    try { await stopChannelImageDownload(); await load() }
    catch (e) { setError(err(e, 'Could not stop')) }
  }

  const retryFailed = async () => {
    setError(null)
    setBusy(true)
    try { await retryChannelImagesFailed(); await load() }
    catch (e) { setError(err(e, 'Could not reset failed channels')) }
    finally { setBusy(false) }
  }

  const missing = status?.missingEither ?? 0
  const failed = status?.failed ?? 0
  const runError = error || (!running ? status?.error : undefined)
  const recentErrors: FetchItemError[] = (status?.errors ?? []).map((line, i) => {
    const sep = line.indexOf(': ')
    return sep > 0 ? { id: line.slice(0, sep), reason: line.slice(sep + 2) } : { id: `#${i + 1}`, reason: line }
  })

  const summary = running
    ? `${status.processed.toLocaleString()} of ${status.totalEligible.toLocaleString()}`
    : runError ? <span className="text-red-400">{runError}</span>
    : status ? <AttentionParts missing={missing} failed={failed} />
    : undefined

  const details = status && (
    <>
      <StatBreakdown
        items={[
          [status.completeChannels, 'complete'],
          [missing, 'missing'],
          [failed, 'failed'],
          [status.gone, 'gone from YouTube'],
        ]}
      />
      <RecentFailures items={recentErrors} />
      <Checkbox
        className="text-xs! text-zinc-300!"
        label="Include channels with under 5 videos"
        checked={all}
        disabled={running}
        onChange={(e) => setAll(e.target.checked)}
      />
      {failed > 0 && !running && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={retryFailed} disabled={busy}>
            Retry {failed.toLocaleString()} failed
          </Button>
        </div>
      )}
    </>
  )

  return (
    <InfoRow
      label="Channel art"
      summary={summary}
      currentItem={running ? status?.currentChannel : undefined}
      progress={running ? { value: status?.processed, max: status?.totalEligible || undefined } : undefined}
      details={details}
      actions={
        running ? <Button onClick={stop}>Stop</Button>
        : status && !missing ? (failed > 0 ? null : <UpToDate />)
        : <Button onClick={start} disabled={!status || busy}>Fetch {missing ? missing.toLocaleString() : ''}</Button>
      }
    />
  )
}

/** Captions from YouTube and optional local Whisper transcription, folded into one row. */
function TranscriptsRow() {
  const [status, setStatus] = useState<TranscriptStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const f = status?.fetch
  const w = status?.whisper
  const ws = w?.state
  const running = !!f?.running || !!ws?.running

  const load = () => getTranscriptStatus().then(setStatus).catch((e) => setError(err(e, 'Could not load')))
  useEffect(() => { load() }, [running])
  useEffect(() => {
    if (!running) return
    const timer = setInterval(load, 2000)
    return () => clearInterval(timer)
  }, [running])

  const act = async (action: () => Promise<unknown>) => {
    setError(null)
    setBusy(true)
    try { await action(); await load() }
    catch (e) { setError(err(e, 'Action failed')) }
    finally { setBusy(false) }
  }

  const untried = status?.untried ?? 0
  const age = status?.ageRestricted ?? 0
  const failed = (status?.failed ?? 0) + (w?.failed ?? 0)
  const skipped = age + failed
  const canTranscribe = !!w?.available && (w?.waiting ?? 0) > 0
  const transcribeIsPrimary = !running && !!status && untried === 0 && canTranscribe
  const runError = error || (!running ? (f?.error || ws?.error) : undefined)

  const summary = f?.running
    ? f.note
      ? <span className="text-amber-400">{f.note}</span>
      : `Fetching captions · ${f.done.toLocaleString()} of ${f.total.toLocaleString()} · ${f.found.toLocaleString()} found`
    : ws?.running
      ? ws.phase === 'model'
        ? `Downloading speech model · ${ws.modelPercent ?? 0}%`
        : `Transcribing · ${ws.done.toLocaleString()} of ${ws.total.toLocaleString()}${ws.secondsLeft ? ` · about ${formatHours(ws.secondsLeft)} left` : ''}`
    : runError ? <span className="text-red-400">{runError}</span>
    : status
      ? untried > 0
        ? <AttentionParts missing={untried} ageRestricted={age} failed={failed} />
        : canTranscribe
          ? <AttentionParts missing={w!.waiting} missingLabel="without text" ageRestricted={age} failed={failed} />
          : <AttentionParts missing={0} ageRestricted={age} failed={failed} />
    : undefined

  const progress = f?.running
    ? { value: f.done, max: f.total || undefined }
    : ws?.running
      ? ws.phase === 'model'
        ? { value: ws.modelPercent ?? 0, max: 100 }
        : { value: ws.done, max: ws.total || undefined }
      : undefined

  const recentErrors = [...(f?.recentErrors ?? []), ...(ws?.recentErrors ?? [])].slice(-10)

  const details = status && (
    <>
      <StatBreakdown
        items={[
          [status.withText, 'searchable'],
          [status.none, 'none on YouTube'],
          [untried, 'not tried'],
          [age, 'age-restricted'],
          [failed, 'failed'],
        ]}
        goneCount={status.gone}
      />
      <AgeNotice count={age} />
      {canTranscribe && !w?.modelReady && (
        <p className="text-zinc-500">
          Server transcription downloads a {w!.modelMB} MB English speech model on first run and works at low priority.
        </p>
      )}
      <RecentFailures items={recentErrors} />
      {!running && (untried > 0 || (canTranscribe && !transcribeIsPrimary) || skipped > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {canTranscribe && !transcribeIsPrimary && (
            <Button size="sm" onClick={() => act(startTranscribing)} disabled={busy}>
              Transcribe {w!.waiting.toLocaleString()} on server
            </Button>
          )}
          {untried > 0 && (
            <Button size="sm" onClick={() => act(async () => saveText('missing-captions.txt', (await getMissingCaptionList()).content))} disabled={busy}>
              Save list for yt-dlp
            </Button>
          )}
          {skipped > 0 && (
            <Button size="sm" onClick={() => act(() => retryTranscriptSkipped('all'))} disabled={busy}>
              Retry {skipped.toLocaleString()} skipped
            </Button>
          )}
        </div>
      )}
    </>
  )

  return (
    <InfoRow
      label="Transcripts"
      summary={summary}
      currentItem={f?.running ? f.current : ws?.running ? ws.current : undefined}
      progress={progress}
      details={details}
      actions={
        running ? <Button onClick={() => act(stopTranscriptWork)}>Stop</Button>
        : !status ? <Button disabled>Fetch</Button>
        : untried > 0 ? <Button onClick={() => act(startCaptionFetch)} disabled={busy}>Fetch {untried.toLocaleString()}</Button>
        : canTranscribe ? <Button onClick={() => act(startTranscribing)} disabled={busy}>Transcribe {w!.waiting.toLocaleString()}</Button>
        : skipped > 0 ? null : <UpToDate />
      }
    />
  )
}

/** Comments for videos saved without them. Finding them reads every info.json, so it's cached in memory. */
function CommentsRow() {
  const [actionError, setActionError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [run, setRun] = useState<CommentFetchStatus | null>(null)
  const [cs, setCs] = useState<CommentStatus | null>(null)
  const [csError, setCsError] = useState<string>()
  const running = !!run?.running
  const checking = !!cs?.checking
  const known = !!run

  const loadStats = () => getCommentStatus().then((s) => { setCs(s); setCsError(s.error) }).catch((e) => setCsError(err(e, 'Could not check')))
  useEffect(() => { getCommentFetchStatus().then(setRun).catch(() => setRun({ running: false, total: 0, done: 0, found: 0 })) }, [])
  useEffect(() => { if (known && !running) loadStats() }, [known, running])
  useEffect(() => {
    if (!running && !checking) return
    const timer = setInterval(() => {
      if (running) getCommentFetchStatus().then(setRun).catch(() => {})
      else loadStats()
    }, 2000)
    return () => clearInterval(timer)
  }, [running, checking])

  const act = async (action: () => Promise<unknown>) => {
    setActionError(null)
    setBusy(true)
    try { await action(); setRun(await getCommentFetchStatus()) }
    catch (e) { setActionError(err(e, 'Action failed')) }
    finally { setBusy(false) }
  }

  const save = async () => {
    setActionError(null)
    setBusy(true)
    try {
      const list = await getMissingCommentList()
      if (list.count) saveText('missing-comments.txt', list.content)
    } catch (e) { setActionError(err(e, 'Could not make the list')) }
    finally { setBusy(false) }
  }

  const retrySkipped = async () => {
    setActionError(null)
    setBusy(true)
    try {
      await retryCommentsSkipped()
      setRun(await getCommentFetchStatus())
      await loadStats()
    } catch (e) { setActionError(err(e, 'Could not reset skipped videos')) }
    finally { setBusy(false) }
  }

  const missing = cs?.missing ?? 0
  const age = cs?.ageRestricted ?? 0
  const failed = cs?.failed ?? 0
  const skipped = age + failed
  const runError = actionError || (!running ? run?.error : undefined) || csError

  const summary = running
    ? run.note
      ? <span className={run.note.includes('limiting') ? 'text-amber-400' : 'text-zinc-400'}>{run.note}</span>
      : `${run.done.toLocaleString()} of ${run.total.toLocaleString()} · ${run.found.toLocaleString()} saved`
    : runError ? <span className="text-red-400">{runError}</span>
    : checking ? 'Checking videos…'
    : cs ? <AttentionParts missing={missing} ageRestricted={age} failed={failed} />
    : undefined

  const details = cs && !checking && (
    <>
      <StatBreakdown
        items={[
          [cs.saved, 'saved'],
          [cs.none, 'off or none'],
          [missing, 'missing'],
          [age, 'age-restricted'],
          [failed, 'failed'],
        ]}
        goneCount={cs.gone}
      />
      <AgeNotice count={age} />
      <RecentFailures items={run?.recentErrors} />
      {!running && (missing > 0 || skipped > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {missing > 0 && (
            <Button size="sm" onClick={save} disabled={busy}>
              Save list for yt-dlp
            </Button>
          )}
          {skipped > 0 && (
            <Button size="sm" onClick={retrySkipped} disabled={busy}>
              Retry {skipped.toLocaleString()} skipped
            </Button>
          )}
        </div>
      )}
    </>
  )

  return (
    <InfoRow
      label="Comments"
      summary={summary}
      progress={running ? { value: run.total ? run.done : undefined, max: run.total || undefined } : undefined}
      details={details}
      actions={
        running ? <Button onClick={() => act(stopCommentFetch)}>Stop</Button>
        : cs && !checking && !csError && !missing ? (skipped > 0 ? null : <UpToDate />)
        : <Button disabled={busy || checking || (!cs && !csError)} onClick={() => act(startCommentFetch)}>
            Fetch {missing ? missing.toLocaleString() : ''}
          </Button>
      }
    />
  )
}

/** YouTube doesn't expose like dates; a "serial video_id" file per line (1 = oldest) restores the order. */
function LikedOrderRow() {
  const [status, setStatus] = useState<LikedOrderStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null)
  const file = useRef<HTMLInputElement>(null)

  useEffect(() => { getLikedOrderStatus().then(setStatus).catch(() => {}) }, [])

  const importFile = async (f: File | undefined) => {
    if (!f) return
    setBusy(true)
    setMessage(null)
    try {
      const r = await importLikedOrder(await f.text())
      setMessage({ text: `${r.updated.toLocaleString()} sorted${r.notFound ? ` · ${r.notFound.toLocaleString()} not in library` : ''}` })
      setStatus(await getLikedOrderStatus())
    } catch (e) { setMessage({ text: err(e, 'Import failed'), bad: true }) }
    finally { setBusy(false) }
  }

  const summary = message
    ? <span className={message.bad ? 'text-red-400' : 'text-emerald-400'}>{message.text}</span>
    : status?.isImported
      ? `${status.withOrder.toLocaleString()} of ${status.totalLiked.toLocaleString()} sorted`
      : status && status.totalLiked > 0
        ? `${status.totalLiked.toLocaleString()} liked videos unsorted`
        : undefined

  return (
    <InfoRow
      label="Liked videos order"
      summary={summary}
      details={
        <p className="text-zinc-400">
          Import a <code className="font-mono text-[11px] text-zinc-200">.txt</code> file with{' '}
          <code className="font-mono text-[11px] text-zinc-200">number video_id</code> on each line (1 for your oldest like).
        </p>
      }
      actions={
        <>
          <input ref={file} type="file" accept=".txt,text/plain" className="hidden"
            onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = '' }} />
          <Button onClick={() => file.current?.click()} disabled={busy}>
            {busy ? 'Importing…' : status?.isImported ? 'Replace file' : 'Import file'}
          </Button>
        </>
      }
    />
  )
}
