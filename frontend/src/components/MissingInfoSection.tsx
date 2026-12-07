import { useEffect, useRef, useState } from 'react'
import {
  getChannelImageStatus, getLikedOrderStatus, getMetadataFetchStatus, getMetadataStats, getTranscriptStatus, importLikedOrder,
  getMissingCaptionList, startCaptionFetch, startTranscribing, startChannelImageDownload, startMetadataFetch, stopTranscriptWork, type LikedOrderStatus, type TranscriptStatus,
} from '../lib/api'
import type { ChannelImageStatus, MetadataFetchStatus, MetadataStats } from '../types'
import { Button, Checkbox, Row, Section } from './ui'
import { saveText } from '../lib/save-text'

const err = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback)
const Missing = ({ n }: { n: number }) =>
  n ? <span className="text-sm text-amber-400 tabular-nums">{n.toLocaleString()} missing</span> : <span className="text-sm text-zinc-500">Complete</span>

export function MissingInfoSection() {
  return (
    <Section title="Missing info">
      <VideoDetailsRow />
      <ChannelArtRow />
      <TranscriptsRow />
      <LikedOrderRow />
    </Section>
  )
}

/** Titles, dates and thumbnails fetched from YouTube for videos without an .info.json. */
function VideoDetailsRow() {
  const [stats, setStats] = useState<MetadataStats | null>(null)
  const [run, setRun] = useState<MetadataFetchStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const running = !!run?.isRunning

  const load = () => getMetadataStats().then(setStats).catch((e) => setError(err(e, 'Could not load')))
  useEffect(() => { load(); getMetadataFetchStatus().then(setRun).catch(() => {}) }, [])
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => getMetadataFetchStatus().then((s) => { setRun(s); if (!s.isRunning) load() }).catch(() => {}), 1000)
    return () => clearInterval(timer)
  }, [running])

  const missing = stats ? stats.incompleteWithVideoId + stats.generatedThumbnailsCount : 0
  const start = async () => {
    setError(null)
    try {
      // Next to the video when the library allows it, so the details travel with the file.
      await startMetadataFetch(undefined, stats?.canWriteToLibraries ? 'with_video' : 'app_data')
      setRun(await getMetadataFetchStatus())
    } catch (e) { setError(err(e, 'Could not start')) }
  }

  return (
    <Row label="Video details" detail={error ? <span className="text-red-400">{error}</span>
      : running ? `${run.metadataFetched ?? 0} of ${run.metadataTotal ?? 0} fetched${run.metadataFailed ? ` · ${run.metadataFailed} failed` : ''}` : undefined}>
      {stats && !running && <Missing n={missing} />}
      <Button onClick={start} disabled={!stats || running || !missing}>{running ? 'Fetching…' : 'Fetch'}</Button>
    </Row>
  )
}

/** Captions from YouTube for videos without a subtitle file, for transcript search. */
function TranscriptsRow() {
  const [status, setStatus] = useState<TranscriptStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const running = !!status?.fetch.running || !!status?.whisper.state.running

  const load = () => getTranscriptStatus().then(setStatus).catch((e) => setError(err(e, 'Could not load')))
  useEffect(() => { load() }, [])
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
    : status && status.withText > 0 ? `${status.withText.toLocaleString()} searchable` : undefined

  const whisperDetail = error && ws?.running ? <span className="text-red-400">{error}</span>
    : ws?.error ? <span className="text-red-400">{ws.error}</span>
    : ws?.phase === 'model' ? `Downloading the speech model · ${ws.modelPercent ?? 0}%`
    : ws?.running ? `${ws.done.toLocaleString()} of ${ws.total.toLocaleString()}${ws.secondsLeft ? ` · about ${formatHours(ws.secondsLeft)} left` : ''}`
    : w && !w.modelReady ? `Runs on this server. Downloads a ${w.modelMB} MB model first.`
    : undefined

  return (
    <>
    <Row label="Transcripts" detail={ws?.running ? undefined : detail}>
      {status && !running && <Missing n={status.untried} />}
      {f?.running
        ? <Button onClick={() => act(stopTranscriptWork)}>Stop</Button>
        : <>
            <Button title="Videos still without captions, as a list for yt-dlp -a" disabled={!status?.untried}
              onClick={() => act(async () => saveText('missing-captions.txt', (await getMissingCaptionList()).content))}>List</Button>
            <Button title="Download YouTube's captions" onClick={() => act(startCaptionFetch)} disabled={running || !status?.untried}>Fetch</Button>
          </>}
    </Row>
    {w?.available && (
      <Row label="Transcribe the rest" detail={whisperDetail}>
        {!running && <Missing n={w.waiting} />}
        {ws?.running
          ? <Button onClick={() => act(stopTranscriptWork)}>Stop</Button>
          : <Button title="Make transcripts from the audio with Whisper" onClick={() => act(startTranscribing)} disabled={running || !w.waiting}>Transcribe</Button>}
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
      : <Checkbox className="mt-1.5 text-xs! text-zinc-400!" label="Include channels with under 5 videos" checked={all} onChange={(e) => setAll(e.target.checked)} />}>
      {status && !running && <Missing n={status.missingEither} />}
      <Button onClick={start} disabled={!status || running || !status.missingEither}>{running ? 'Downloading…' : 'Download'}</Button>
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
    : <span className="text-sm text-zinc-500">Not imported</span>

  return (
    <Row label="Liked order" detail={message && <span className={message.bad ? 'text-red-400' : 'text-emerald-400'}>{message.text}</span>}>
      {summary}
      <input ref={file} type="file" accept=".txt,text/plain" className="hidden" onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = '' }} />
      <Button onClick={() => file.current?.click()} disabled={busy} title="A .txt file with one “serial video_id” per line, 1 = oldest like">
        {busy ? 'Importing…' : status?.isImported ? 'Replace file' : 'Import file'}
      </Button>
    </Row>
  )
}
