import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  getChannelImageStatus, getLikedOrderStatus, getMetadataFetchStatus, getMetadataStats, getTranscriptStatus, importLikedOrder,
  getMissingCaptionList, getMissingCommentList, getCommentFetchStatus, getCommentStatus, startCommentFetch, stopCommentFetch, startCaptionFetch, startTranscribing, startChannelImageDownload, startMetadataFetch, stopTranscriptWork, type CommentFetchStatus, type CommentStatus, type LikedOrderStatus, type TranscriptStatus,
} from '../lib/api'
import type { ChannelImageStatus, MetadataFetchStatus, MetadataStats } from '../types'
import { Button, Checkbox, Row, Section } from './ui'
import { saveText } from '../lib/save-text'

const err = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback)
// Plain grey stat line: parts with 0 are left out, and nothing is shown when every part is 0.
const stats = (...parts: [number, string][]) => parts.filter(([n]) => n > 0).map(([n, s]) => `${n.toLocaleString()} ${s}`).join(' · ')
const line = (text: string) => text ? <span className="block whitespace-normal tabular-nums">{text}</span> : undefined
// Nothing left to do: say so instead of showing a button that can't be pressed.
const Complete = () => <span className="text-sm text-zinc-400">Complete</span>

export function MissingInfoSection() {
  return (
    <Section title="Missing info">
      <VideoDetailsRow />
      <ChannelArtRow />
      <TranscriptsRow />
      <CommentsRow />
      <LikedOrderRow />
    </Section>
  )
}

/** Comments for videos saved without them. Finding them reads every info.json, so it's done on request. */
function CommentsRow() {
  const [detail, setDetail] = useState<ReactNode>(undefined)
  const [busy, setBusy] = useState(false)
  const [run, setRun] = useState<CommentFetchStatus | null>(null)
  const [cs, setCs] = useState<CommentStatus | null>(null)
  const [csError, setCsError] = useState<string>()
  const running = !!run?.running
  const checking = !!cs?.checking
  const known = !!run

  const loadStats = () => getCommentStatus().then((s) => { setCs(s); setCsError(s.error) }).catch((e) => setCsError(err(e, 'Could not check')))
  useEffect(() => { getCommentFetchStatus().then(setRun).catch(() => setRun({ running: false, total: 0, done: 0, found: 0 })) }, [])
  // Once the run status is known and whenever a run stops (the backend recounts after a run).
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
    setDetail(undefined)
    try { await action(); setRun(await getCommentFetchStatus()) } catch (e) { setDetail(<span className="text-red-400">{err(e, 'Could not start')}</span>) }
  }
  const save = async () => {
    setBusy(true); setDetail('Checking every video…')
    try {
      const list = await getMissingCommentList()
      if (list.count) saveText('missing-comments.txt', list.content)
      setDetail(undefined)
    } catch (e) { setDetail(<span className="text-red-400">{err(e, 'Could not make the list')}</span>) }
    finally { setBusy(false) }
  }
  const status = running ? run.note ?? `${run.done.toLocaleString()} of ${run.total.toLocaleString()} · ${run.found.toLocaleString()} saved`
    : run?.error ? <span className="text-red-400">{run.error}</span>
    : csError ? <span className="text-red-400">{csError}</span>
    : !cs ? undefined
    : checking ? 'Checking…'
    : line(stats([cs.saved, 'saved'], [cs.none, 'off or gone'], [cs.missing, 'missing']))
  return (
    <Row label="Comments" detail={detail ?? status}>
      {running
        ? <Button onClick={() => act(stopCommentFetch)}>Stop</Button>
        : cs && !checking && !csError && !cs.missing ? <Complete />
        : <>
            <Button disabled={busy || checking || (!cs && !csError)} onClick={save}>Save list for yt-dlp</Button>
            <Button disabled={busy || checking || (!cs && !csError)} onClick={() => act(startCommentFetch)}>Fetch {cs?.missing ? `${cs.missing.toLocaleString()} ` : ''}from YouTube</Button>
          </>}
    </Row>
  )
}

/** Titles, dates and thumbnails fetched from YouTube for videos without an .info.json. */
function VideoDetailsRow() {
  const [counts, setCounts] = useState<MetadataStats | null>(null)
  const [run, setRun] = useState<MetadataFetchStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const running = !!run?.isRunning

  const load = () => getMetadataStats().then(setCounts).catch((e) => setError(err(e, 'Could not load')))
  useEffect(() => { load(); getMetadataFetchStatus().then(setRun).catch(() => {}) }, [])
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => getMetadataFetchStatus().then((s) => { setRun(s); if (!s.isRunning) load() }).catch(() => {}), 1000)
    return () => clearInterval(timer)
  }, [running])

  const missing = counts?.toFetch ?? 0
  const start = async () => {
    setError(null)
    try {
      // Next to the video when the library allows it, so the details travel with the file.
      await startMetadataFetch(undefined, counts?.canWriteToLibraries ? 'with_video' : 'app_data')
      setRun(await getMetadataFetchStatus())
    } catch (e) { setError(err(e, 'Could not start')) }
  }

  return (
    <Row label="Video details" detail={error ? <span className="text-red-400">{error}</span>
      : running ? `${run.metadataFetched ?? 0} of ${run.metadataTotal ?? 0} fetched${run.metadataFailed ? ` · ${run.metadataFailed} failed` : ''}`
      : counts ? line(stats([counts.toFetch, 'missing'], [counts.gone, 'gone from YouTube'])) : undefined}>
      {counts && !running && !missing ? <Complete />
        : <Button onClick={start} disabled={!counts || running}>{running ? 'Fetching…' : `Fetch ${missing.toLocaleString()} from YouTube`}</Button>}
    </Row>
  )
}

/** Captions from YouTube for videos without a subtitle file, for transcript search. */
function TranscriptsRow() {
  const [status, setStatus] = useState<TranscriptStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const running = !!status?.fetch.running || !!status?.whisper.state.running

  const load = () => getTranscriptStatus().then(setStatus).catch((e) => setError(err(e, 'Could not load')))
  // On load and once more when a run stops, so the numbers and buttons update.
  useEffect(() => { load() }, [running])
  useEffect(() => {
    if (!running) return
    const timer = setInterval(load, 2000)
    return () => clearInterval(timer)
  }, [running])

  const act = async (action: () => Promise<unknown>) => {
    setError(null)
    try { await action(); await load() } catch (e) { setError(err(e, 'Could not start')) }
  }
  const f = status?.fetch
  const w = status?.whisper
  const ws = w?.state
  const detail = (error && !ws?.running) || f?.error ? <span className="text-red-400">{error || f?.error}</span>
    : f?.running ? f.note ?? `${f!.done.toLocaleString()} of ${f!.total.toLocaleString()} · ${f!.found.toLocaleString()} found`
    : status ? line(stats([status.withText, 'searchable'], [status.none, 'none on YouTube'], [status.untried, 'not tried'])) : undefined

  const whisperDetail = error && ws?.running ? <span className="text-red-400">{error}</span>
    : ws?.error ? <span className="text-red-400">{ws.error}</span>
    : ws?.phase === 'model' ? `Downloading the speech model · ${ws.modelPercent ?? 0}%`
    : ws?.running ? `${ws.done.toLocaleString()} of ${ws.total.toLocaleString()}${ws.secondsLeft ? ` · about ${formatHours(ws.secondsLeft)} left` : ''}`
    : w ? line([stats([w.waiting, 'videos without any text']), !w.modelReady && w.waiting > 0 ? `Runs on this server. Downloads a ${w.modelMB} MB model first.` : ''].filter(Boolean).join(' · '))
    : undefined

  return (
    <>
    <Row label="Transcripts" detail={ws?.running ? undefined : detail}>
      {f?.running
        ? <Button onClick={() => act(stopTranscriptWork)}>Stop</Button>
        : status && !status.untried ? <Complete />
        : <>
            <Button disabled={!status} onClick={() => act(async () => saveText('missing-captions.txt', (await getMissingCaptionList()).content))}>
              Save list for yt-dlp
            </Button>
            <Button onClick={() => act(startCaptionFetch)} disabled={!status || running}>Fetch {status?.untried.toLocaleString() ?? ''} from YouTube</Button>
          </>}
    </Row>
    {w?.available && (
      <Row label="Transcribe the rest" detail={whisperDetail}>
        {ws?.running
          ? <Button onClick={() => act(stopTranscriptWork)}>Stop</Button>
          : !w.waiting ? <Complete />
          : <Button onClick={() => act(startTranscribing)} disabled={running}>Transcribe {w.waiting.toLocaleString()}</Button>}
      </Row>
    )}
    </>
  )
}

const formatHours = (seconds: number) => seconds < 3600 ? `${Math.max(1, Math.round(seconds / 60))} min` : `${Math.round(seconds / 3600)} h`

/** Avatars and banners. By default only channels with 5+ videos, so one-off liked uploaders don't flood it. */
function ChannelArtRow() {
  const [status, setStatus] = useState<ChannelImageStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [all, setAll] = useState(false)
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
    try { await startChannelImageDownload(all); load() } catch (e) { setError(err(e, 'Could not start')) }
  }

  return (
    <Row label="Channel avatars and banners" detail={error ? <span className="text-red-400">{error}</span>
      : running ? `${status.processed} of ${status.totalEligible}${status.currentChannel ? ` · ${status.currentChannel}` : ''}`
      : <>{status && line([status.eligibleChannels > 0 ? `${status.completeChannels.toLocaleString()} of ${status.eligibleChannels.toLocaleString()}` : '', stats([status.missingEither, 'missing'], [status.gone, 'gone'])].filter(Boolean).join(' · '))}<Checkbox className="mt-1.5 text-xs! text-zinc-400!" label="Include channels with under 5 videos" checked={all} onChange={(e) => setAll(e.target.checked)} /></>}>
      {status && !running && !status.missingEither ? <Complete />
        : <Button onClick={start} disabled={!status || running}>{running ? 'Downloading…' : `Get ${status?.missingEither.toLocaleString() ?? ''} from YouTube`}</Button>}
    </Row>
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
      setMessage({ text: `${r.updated} sorted${r.notFound ? ` · ${r.notFound} not in library` : ''}` })
      setStatus(await getLikedOrderStatus())
    } catch (e) { setMessage({ text: err(e, 'Import failed'), bad: true }) } finally { setBusy(false) }
  }

  const summary = !status ? null : status.isImported
    ? <span className="text-sm text-zinc-400 tabular-nums">{status.withOrder.toLocaleString()} of {status.totalLiked.toLocaleString()} sorted</span>
    : null

  return (
    <Row label="Liked videos order" detail={message ? <span className={message.bad ? 'text-red-400' : 'text-emerald-400'}>{message.text}</span>
      : 'A .txt file with “number video_id” on each line, 1 for your oldest like'}>
      {summary}
      <input ref={file} type="file" accept=".txt,text/plain" className="hidden" onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = '' }} />
      <Button onClick={() => file.current?.click()} disabled={busy}>
        {busy ? 'Importing…' : status?.isImported ? 'Replace file' : 'Import file'}
      </Button>
    </Row>
  )
}
