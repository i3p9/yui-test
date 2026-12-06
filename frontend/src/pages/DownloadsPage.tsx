import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getLibraries } from '../lib/api';
import { downloads, type DownloadRun, type DownloadSettings, type DownloadSource, type ImportInput,
  type ImportPreview, type Quality, type RunsResponse, type SourceInput } from '../lib/download-api';
import type { Library } from '../types';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { formatBytes, plural, timeAgo } from '../utils/format';
import { Button, Checkbox, Drawer, ErrorBanner, Field, IconButton, Input, Menu, Notice, Page, PageHeader, ProgressBar,
  Row, Section, Select, StatusBadge } from '../components/ui';

const activeStatuses = ['queued', 'running', 'cancelling'];
const formatDate = (value: string | null) => value
  ? new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
const kindLabel = { channel: 'Channel', playlist: 'Playlist', liked: 'Liked videos' } as const;
const qualityLabel = { '720p': '720p', '1080p': '1080p', best: 'Best' } as const;
const INTERVALS = [6, 12, 24, 48, 168];
const intervalLabel = (h: number) => h === 24 ? 'Daily' : h === 168 ? 'Weekly' : h % 24 === 0 ? `Every ${h / 24} days` : `Every ${h} hours`;

/** Last run as a short status; only unusual results get colour. */
function lastRunText(run: DownloadRun | null): { text: string; tone: 'neutral' | 'active' | 'success' | 'error' | 'warning' } {
  if (!run) return { text: 'Never run', tone: 'neutral' };
  if (activeStatuses.includes(run.status)) return { text: run.status === 'queued' ? 'Queued' : 'Running', tone: 'active' };
  const when = timeAgo(run.endedAt ?? run.createdAt);
  if (run.status === 'failed') return { text: `Failed · ${when}`, tone: 'error' };
  if (run.status === 'partial') return { text: `Partly failed · ${when}`, tone: 'warning' };
  if (run.publishedCount) return { text: `${run.publishedCount} new · ${when}`, tone: 'success' };
  return { text: `Up to date · ${when}`, tone: 'neutral' };
}

/** What a pasted link points at, mirroring the server's rules closely enough to pick a form. */
function readLink(input: string): { kind: 'video' | SourceInput['kind']; name: string } | null {
  let u: URL;
  try { u = new URL(input.trim()); } catch { return null; }
  if (!/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(u.hostname)) return null;
  const parts = u.pathname.split('/').filter(Boolean);
  if (u.hostname.endsWith('youtu.be') || parts[0] === 'watch' || ['shorts', 'live', 'embed'].includes(parts[0])) return { kind: 'video', name: '' };
  if (parts[0] === 'playlist') return u.searchParams.get('list') === 'LL' ? { kind: 'liked', name: 'Liked videos' } : { kind: 'playlist', name: '' };
  if (parts[0]?.startsWith('@')) return { kind: 'channel', name: decodeURIComponent(parts[0].slice(1)) };
  if (['channel', 'c', 'user'].includes(parts[0])) return { kind: 'channel', name: parts[0] === 'channel' ? '' : parts[1] ?? '' };
  return null;
}

function QualitySelect({ value, onChange }: { value: Quality; onChange: (q: Quality) => void }) {
  return <Field label="Quality"><Select className="w-full" value={value} onChange={e => onChange(e.target.value as Quality)}>
    <option value="720p">Up to 720p</option><option value="1080p">Up to 1080p</option><option value="best">Best available</option>
  </Select></Field>;
}
function Destination({ libraries, value, onChange, label = 'Save to' }: { libraries: Library[]; value: string; onChange: (path: string) => void; label?: string }) {
  return <Field label={label}><Select className="w-full" required value={value} onChange={e => onChange(e.target.value)}>
    <option value="">Choose a folder</option>{libraries.filter(l => !l.skip).map(l => <option key={l.path} value={l.path}>{l.name}</option>)}
  </Select></Field>;
}

function SourceForm({ initial, libraries, busy, onSave, onCancel }: {
  initial: Partial<SourceInput> & { id?: string }; libraries: Library[]; busy: boolean;
  onSave: (input: SourceInput, id?: string) => Promise<boolean>; onCancel: () => void;
}) {
  const [form, setForm] = useState<SourceInput>({
    name: '', url: '', kind: 'channel', quality: '1080p', libraryPath: libraries.find(l => !l.skip)?.path ?? '',
    enabled: true, useCookies: false, uploadedAfter: null, position: 0, ...initial,
  });
  const [dateFilter, setDateFilter] = useState(!!initial.uploadedAfter);
  const field = <K extends keyof SourceInput>(key: K, value: SourceInput[K]) => setForm(old => ({ ...old, [key]: value }));
  const liked = form.kind === 'liked';
  return <form className="space-y-4" onSubmit={async e => {
    e.preventDefault();
    if (await onSave({ ...form, useCookies: liked || form.useCookies, uploadedAfter: dateFilter && !liked ? form.uploadedAfter : null }, initial.id)) onCancel();
  }}>
    <Field label="Link"><Input required type="url" readOnly={liked} value={form.url} onChange={e => {
      const url = e.target.value, link = readLink(url);
      setForm(old => ({ ...old, url, ...(link && link.kind !== 'video' ? { kind: link.kind, name: old.name || link.name } : {}) }));
    }} /></Field>
    <Field label="Name"><Input autoFocus={!!form.url} required maxLength={200} value={form.name} onChange={e => field('name', e.target.value)} /></Field>
    <div className="grid gap-4 sm:grid-cols-2">
      <QualitySelect value={form.quality} onChange={q => field('quality', q)} />
      <Destination libraries={libraries} value={form.libraryPath} onChange={v => field('libraryPath', v)} />
    </div>
    {!liked && <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Which videos"><Select className="w-full" value={dateFilter ? 'date' : 'all'} onChange={e => setDateFilter(e.target.value === 'date')}>
        <option value="all">All</option><option value="date">Uploaded since…</option></Select></Field>
      {dateFilter && <Field label="Since"><Input required type="date" value={form.uploadedAfter ?? ''} onChange={e => field('uploadedAfter', e.target.value)} /></Field>}
    </div>}
    <div className="flex flex-col gap-2">
      <Checkbox label="Run on schedule" checked={form.enabled} onChange={e => field('enabled', e.target.checked)} />
      {!liked && <Checkbox label="Use YouTube cookies" checked={form.useCookies} onChange={e => field('useCookies', e.target.checked)} />}
    </div>
    <Field label="Run order (lower first)" className="w-40"><Input type="number" min={0} max={100000} value={form.position} onChange={e => field('position', Number(e.target.value))} /></Field>
    <div className="flex gap-2 pt-1"><Button type="submit" variant="primary" disabled={busy}>{initial.id ? 'Save' : 'Add source'}</Button><Button variant="ghost" onClick={onCancel}>Cancel</Button></div>
  </form>;
}

function VideoForm({ url, libraries, busy, onQueue, onCancel }: {
  url: string; libraries: Library[]; busy: boolean; onQueue: (input: Parameters<typeof downloads.video>[0]) => Promise<boolean>; onCancel: () => void;
}) {
  const [form, setForm] = useState({ url, quality: '1080p' as Quality, libraryPath: libraries.find(l => !l.skip)?.path ?? '', useCookies: false });
  return <form className="space-y-4" onSubmit={async e => { e.preventDefault(); if (await onQueue(form)) onCancel(); }}>
    <Field label="Link"><Input required type="url" value={form.url} onChange={e => setForm({ ...form, url: e.target.value })} /></Field>
    <div className="grid gap-4 sm:grid-cols-2">
      <QualitySelect value={form.quality} onChange={quality => setForm({ ...form, quality })} />
      <Destination libraries={libraries} value={form.libraryPath} onChange={libraryPath => setForm({ ...form, libraryPath })} />
    </div>
    <Checkbox label="Use YouTube cookies" checked={form.useCookies} onChange={e => setForm({ ...form, useCookies: e.target.checked })} />
    <div className="flex gap-2 pt-1"><Button type="submit" variant="primary" autoFocus disabled={busy}>Download</Button><Button variant="ghost" onClick={onCancel}>Cancel</Button></div>
  </form>;
}

type Panel = { type: 'source'; initial: Partial<SourceInput> & { id?: string } } | { type: 'video'; url: string }
  | { type: 'settings' } | { type: 'history' } | { type: 'log'; content: string };

export function DownloadsPage() {
  useDocumentTitle('Downloads');
  const [sources, setSources] = useState<DownloadSource[]>([]), [libraries, setLibraries] = useState<Library[]>([]);
  const [settings, setSettings] = useState<DownloadSettings | null>(null);
  const [activity, setActivity] = useState<RunsResponse | null>(null), [page, setPage] = useState(1);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [link, setLink] = useState(''), [linkError, setLinkError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null), [notice, setNotice] = useState<string | null>(null), [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const [s, a, prefs, libs] = await Promise.all([downloads.sources(), downloads.runs(page), downloads.settings(), getLibraries()]);
    setSources(s); setActivity(a); setSettings(prefs); setLibraries(libs);
  }, [page]);
  useEffect(() => { void refresh().catch(e => setError(e.message)); }, [refresh]);
  const isActive = !!activity?.activeRun || !!activity?.queuedCount || activity?.runs.some(r => r.scanStatus === 'running');
  useEffect(() => {
    const timer = setInterval(() => { void refresh().catch(e => setError(e.message)); }, isActive ? 2000 : 10000);
    return () => clearInterval(timer);
  }, [isActive, refresh]);

  async function act(action: () => Promise<unknown>, success?: string): Promise<boolean> {
    setBusy(true); setError(null); setNotice(null);
    try { await action(); if (success) setNotice(success); await refresh(); return true; }
    catch (e) { setError(e instanceof Error ? e.message : 'Request failed'); return false; }
    finally { setBusy(false); }
  }
  const close = useCallback(() => setPanel(null), []);

  const addLink = (e: React.FormEvent) => {
    e.preventDefault();
    const found = readLink(link);
    if (!found) { setLinkError('Paste a YouTube channel, playlist or video link'); return; }
    setLinkError(null);
    setPanel(found.kind === 'video' ? { type: 'video', url: link.trim() }
      : { type: 'source', initial: { url: found.kind === 'liked' ? 'https://www.youtube.com/playlist?list=LL' : link.trim(), kind: found.kind, name: found.name } });
  };

  const sourceInput = (s: DownloadSource): SourceInput => ({ name: s.name, url: s.url, kind: s.kind, quality: s.quality, libraryPath: s.libraryPath,
    enabled: s.enabled, useCookies: s.useCookies, uploadedAfter: s.uploadedAfter, position: s.position });
  const running = activity?.activeRun;
  const writable = libraries.some(l => !l.skip);
  const meta = settings && (settings.scheduleEnabled && settings.nextRunAt
    ? `Next run ${new Date(settings.nextRunAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`
    : 'Runs when you start them');

  return <Page className="mx-auto max-w-3xl">
    <PageHeader title="Downloads" meta={meta} actions={<>
      <Button disabled={busy || !sources.some(s => s.enabled)} onClick={() => act(downloads.runAll, 'Queued')}>Run all</Button>
      <IconButton aria-label="Download settings" title="Download settings" onClick={() => setPanel({ type: 'settings' })}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 7h9m4 0h3M4 17h3m4 0h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>
      </IconButton>
    </>} />

    <div className="space-y-6">
      {settings && !writable && <ErrorBanner>Include a writable folder in <Link className="underline" to="/manage">Manage</Link> to download.</ErrorBanner>}
      {error && <ErrorBanner onRetry={() => act(refresh)}>{error}</ErrorBanner>}
      {notice && <Notice>{notice}</Notice>}

      <form onSubmit={addLink}>
        <div className="flex gap-2">
          <label className="flex h-11 min-w-0 flex-1 items-center gap-2.5 border border-zinc-700 bg-zinc-950 px-3 text-zinc-500 focus-within:border-accent">
            <svg className="h-[18px] w-[18px] flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>
            <input aria-label="YouTube link" value={link} onChange={e => { setLink(e.target.value); setLinkError(null); }}
              placeholder="Paste a channel, playlist or video link" className="min-w-0 flex-1 bg-transparent text-[15px] text-white placeholder-zinc-500 focus:outline-none" />
          </label>
          <Button type="submit" variant="primary" className="h-11 px-5" disabled={!link.trim() || !writable}>Add</Button>
        </div>
        {linkError && <p className="mt-1.5 text-sm text-red-400">{linkError}</p>}
      </form>

      {running && <section aria-live="polite" aria-label="Current download" className="space-y-2.5 border border-zinc-800 bg-zinc-950 px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="min-w-0 flex-1 truncate font-medium">{running.status === 'cancelling' ? 'Stopping' : 'Downloading'} · {running.settings.name}</span>
          {running.progress && <span className="text-sm text-zinc-400 tabular-nums">
            {formatBytes(running.progress.downloadedBytes)}{running.progress.totalBytes ? ` of ${formatBytes(running.progress.totalBytes)}` : ''}
            {running.progress.speed != null ? ` · ${formatBytes(running.progress.speed)}/s` : ''}
          </span>}
          <Button disabled={busy || running.status === 'cancelling'} onClick={() => act(() => downloads.action(running.id, 'cancel'))}>Stop</Button>
        </div>
        <ProgressBar label="Download progress" value={running.progress?.downloadedBytes ?? undefined} max={running.progress?.totalBytes ?? undefined} />
        <p className="truncate text-xs text-zinc-500">{running.progress?.item ?? running.phase}{activity?.queuedCount ? ` · ${activity.queuedCount} queued` : ''}</p>
      </section>}
      {!running && activity?.waitingReason && <p className="text-sm text-zinc-400">{activity.waitingReason}</p>}

      <Section title="Sources">
        {!sources.length && <p className="px-4 py-4 text-sm text-zinc-500">Paste a link above to add a channel or playlist.</p>}
        {sources.map(source => {
          const last = lastRunText(source.lastRun);
          const detail = [kindLabel[source.kind], qualityLabel[source.quality], source.uploadedAfter && `since ${source.uploadedAfter}`,
            libraries.length > 1 && libraries.find(l => l.path === source.libraryPath)?.name].filter(Boolean).join(' · ');
          return <Row key={source.id} label={<span className={source.enabled ? 'font-medium' : 'text-zinc-500'}>{source.name}</span>} detail={detail}>
            {!source.enabled && <span className="text-sm text-zinc-500">Paused</span>}
            <StatusBadge tone={last.tone}>{last.text}</StatusBadge>
            <IconButton aria-label={`Run ${source.name} now`} title="Run now" disabled={busy} onClick={() => act(() => downloads.runSource(source.id), 'Queued')}>
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
            </IconButton>
            <Menu label={`${source.name} options`} items={[
              { label: 'Edit', onSelect: () => setPanel({ type: 'source', initial: { ...sourceInput(source), id: source.id } }) },
              { label: source.enabled ? 'Pause schedule' : 'Resume schedule', onSelect: () => act(() => downloads.saveSource({ ...sourceInput(source), enabled: !source.enabled }, source.id)) },
              { label: 'Remove', danger: true, onSelect: () => confirm(`Remove ${source.name}? Downloaded videos stay.`) && act(() => downloads.removeSource(source.id)) },
            ]} />
          </Row>;
        })}
      </Section>

      {!!activity?.pagination.total && <Section>
        <button type="button" onClick={() => setPanel({ type: 'history' })} className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-zinc-900">
          <span className="flex-1">History</span>
          <span className="text-sm text-zinc-400">{activity.pagination.total} runs ›</span>
        </button>
      </Section>}
    </div>

    {panel?.type === 'source' && <Drawer title={panel.initial.id ? 'Edit source' : 'Add source'} onClose={close}>
      <SourceForm initial={panel.initial} libraries={libraries} busy={busy} onCancel={close}
        onSave={(data, id) => act(() => downloads.saveSource(data, id), id ? 'Saved' : 'Source added').then(ok => { if (ok && !id) setLink(''); return ok; })} />
    </Drawer>}
    {panel?.type === 'video' && <Drawer title="Download video" onClose={close}>
      <VideoForm url={panel.url} libraries={libraries} busy={busy} onCancel={close}
        onQueue={input => act(() => downloads.video(input), 'Video queued').then(ok => { if (ok) setLink(''); return ok; })} />
    </Drawer>}
    {panel?.type === 'settings' && <Drawer title="Download settings" onClose={close}>
      <SettingsPanel settings={settings} libraries={libraries} onSaved={() => void refresh()} />
    </Drawer>}
    {panel?.type === 'history' && activity && <Drawer wide title="History" onClose={close}>
      <HistoryList activity={activity} page={page} setPage={setPage} busy={busy} act={act}
        showLog={async id => { const data = await downloads.log(id); setPanel({ type: 'log', content: data.content }); }} />
    </Drawer>}
    {panel?.type === 'log' && <Drawer wide title="Log" onClose={() => setPanel({ type: 'history' })}>
      <pre className="whitespace-pre-wrap break-all font-mono text-xs text-zinc-300">{panel.content || 'No output yet.'}</pre>
    </Drawer>}
  </Page>;
}

function HistoryList({ activity, page, setPage, busy, act, showLog }: {
  activity: RunsResponse; page: number; setPage: (p: number) => void; busy: boolean;
  act: (action: () => Promise<unknown>, success?: string) => Promise<boolean>; showLog: (id: string) => void;
}) {
  const pages = Math.max(1, activity.pagination.pages);
  return <>
    <ul className="-my-2 divide-y divide-zinc-800">{activity.runs.map(run => {
      const last = lastRunText(run);
      return <li key={run.id} className="flex items-center gap-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{run.settings.name}</p>
          <p className="text-xs text-zinc-500 tabular-nums">{formatDate(run.createdAt)} · {qualityLabel[run.settings.quality]}{run.scanStatus === 'failed' ? ' · scan failed' : ''}</p>
          {(run.error || run.scanError) && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-red-300">{run.error ?? run.scanError}</p>}
        </div>
        <StatusBadge tone={last.tone}>{last.text.split(' · ')[0]}</StatusBadge>
        <Menu label={`${run.settings.name} run options`} items={[
          activeStatuses.includes(run.status)
            ? { label: 'Stop', disabled: busy || run.status === 'cancelling', onSelect: () => act(() => downloads.action(run.id, 'cancel')) }
            : { label: 'Retry', disabled: busy, onSelect: () => act(() => downloads.action(run.id, 'retry'), 'Retry queued') },
          run.finalized && ['failed', 'pending'].includes(run.scanStatus) && { label: 'Retry scan', onSelect: () => act(() => downloads.action(run.id, 'retry-scan')) },
          { label: 'View log', onSelect: () => showLog(run.id) },
        ]} />
      </li>;
    })}</ul>
    {pages > 1 && <div className="mt-4 flex items-center justify-center gap-3">
      <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</Button>
      <span className="text-sm text-zinc-500 tabular-nums">{page} / {pages}</span>
      <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Older</Button>
    </div>}
  </>;
}

/** Schedule, cookies, tools and import: set once, rarely touched. */
function SettingsPanel({ settings, libraries, onSaved }: { settings: DownloadSettings | null; libraries: Library[]; onSaved: () => void }) {
  const [cookies, setCookies] = useState<{ present: boolean; modifiedAt: string | null } | null>(null);
  const [tools, setTools] = useState<Awaited<ReturnType<typeof downloads.tools>> | null>(null);
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [archive, setArchive] = useState<{ count: number; content: string } | null>(null);
  useEffect(() => {
    downloads.archive().then(setArchive).catch(e => setError(e.message));
    downloads.cookies().then(setCookies).catch(e => setError(e.message));
    downloads.tools().then(setTools).catch(e => setError(e.message));
  }, []);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await action(); onSaved(); } catch (e) { setError(e instanceof Error ? e.message : 'Request failed'); } finally { setBusy(false); }
  };
  const schedule = (value: string) => settings && run(() => downloads.saveSettings(value === 'off'
    ? { scheduleEnabled: false, intervalHours: settings.intervalHours } : { scheduleEnabled: true, intervalHours: Number(value) }));
  const uploadCookies = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 1024 * 1024) { setError('Cookie file is over 1 MB'); return; }
    const content = await file.text();
    await run(async () => { await downloads.uploadCookies(content); setCookies(await downloads.cookies()); });
  };
  const options = settings && !INTERVALS.includes(settings.intervalHours) ? [...INTERVALS, settings.intervalHours].sort((a, b) => a - b) : INTERVALS;

  return <div className="space-y-6">
    {error && <ErrorBanner>{error}</ErrorBanner>}
    <Section>
      <Row label="Run sources">
        <Select aria-label="Run sources" disabled={!settings || busy} value={!settings ? '' : settings.scheduleEnabled ? String(settings.intervalHours) : 'off'} onChange={e => schedule(e.target.value)}>
          <option value="off">Manually</option>{options.map(h => <option key={h} value={h}>{intervalLabel(h)}</option>)}
        </Select>
      </Row>
      <Row label="YouTube cookies" detail={cookies?.present ? `Added ${formatDate(cookies.modifiedAt)}` : 'For liked videos and private playlists'}>
        <label className="inline-flex h-8 cursor-pointer items-center border border-zinc-700 bg-zinc-900 px-3 text-[13px] font-medium text-zinc-200 hover:border-zinc-500">
          {cookies?.present ? 'Replace' : 'Add'}
          <input type="file" accept=".txt" className="sr-only" disabled={busy} onChange={e => { void uploadCookies(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
        </label>
        {cookies?.present && <Menu label="Cookie options" items={[{ label: 'Remove cookies', danger: true, onSelect: () => run(async () => { await downloads.deleteCookies(); setCookies(await downloads.cookies()); }) }]} />}
      </Row>
      <Row label="yt-dlp" detail={tools && `ffmpeg ${tools.ffmpeg?.match(/version (\S+)/)?.[1] ?? tools.ffmpeg ?? 'missing'} · Node ${tools.node}`}>
        {tools && <StatusBadge tone={tools.ready ? 'success' : 'error'}>{tools.ytDlp ?? 'Missing'}</StatusBadge>}
        <Button variant="ghost" disabled={busy} onClick={() => run(async () => setTools(await downloads.tools()))}>Check</Button>
      </Row>
      <Row label="archive.txt" detail={archive && plural(archive.count, 'video')}>
        <Button disabled={!archive?.count} onClick={() => archive && saveText('archive.txt', archive.content)}>Download</Button>
      </Row>
    </Section>
    {showImport ? <ImportForm libraries={libraries} onDone={onSaved} />
      : <Button variant="ghost" onClick={() => setShowImport(true)}>Import from yt-dlp lists…</Button>}
  </div>;
}

function saveText(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

function ImportForm({ libraries, onDone }: { libraries: Library[]; onDone: () => void }) {
  const [files, setFiles] = useState<Partial<Record<Quality | 'archive', string>>>({});
  const [path, setPath] = useState(''), [cookies, setCookies] = useState(false), [liked, setLiked] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null), [result, setResult] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const body = (): ImportInput => ({
    groups: (['best', '1080p', '720p'] as Quality[]).filter(q => files[q]).map(q => ({ content: files[q]!, quality: q, libraryPath: path, useCookies: cookies })),
    archive: files.archive ?? '', ...(liked ? { liked: { libraryPath: path, quality: 'best' as Quality } } : {}),
  });
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : 'Request failed'); } finally { setBusy(false); }
  };
  const reset = () => setPreview(null);
  return <div className="space-y-4">
    <h3 className="text-sm font-semibold">Import from yt-dlp lists</h3>
    <p className="text-sm text-zinc-400">Adds sources without downloading. Stop other downloaders writing to the same folder first.</p>
    <Destination libraries={libraries} value={path} onChange={p => { setPath(p); reset(); }} />
    {(['best', '1080p', '720p', 'archive'] as const).map(key => <Field key={key} label={key === 'archive' ? 'archive.txt' : `${qualityLabel[key]} URL list`}>
      <Input type="file" accept=".txt" onChange={async e => {
        const f = e.currentTarget.files?.[0];
        if (f && f.size > (key === 'archive' ? 8_000_000 : 2_000_000)) { setError('File is too large'); return; }
        const content = f ? await f.text() : ''; setFiles(old => ({ ...old, [key]: content })); reset();
      }} /></Field>)}
    <div className="flex flex-col gap-2">
      <Checkbox label="Use cookies for these sources" checked={cookies} onChange={e => { setCookies(e.target.checked); reset(); }} />
      <Checkbox label="Also add my liked videos" checked={liked} onChange={e => { setLiked(e.target.checked); reset(); }} />
    </div>
    {error && <ErrorBanner>{error}</ErrorBanner>}
    {preview && <div className="space-y-1 text-sm" role="status">
      <p>{preview.sources.length} new · {preview.skipped} already added · {preview.archive.validCount} archive entries</p>
      {preview.archive.invalidLines.length > 0 && <p className="text-red-300">Bad archive lines: {preview.archive.invalidLines.join(', ')}</p>}
      {preview.conflicts.map((c, i) => <p className="break-all text-red-300" key={i}>{c}</p>)}
    </div>}
    {result && <Notice>{result}</Notice>}
    <div className="flex gap-2">
      <Button disabled={busy || !path} onClick={() => run(async () => setPreview(await downloads.previewImport(body())))}>Preview</Button>
      <Button variant="primary" disabled={busy || !preview || !!preview.conflicts.length || !!preview.archive.invalidLines.length} onClick={() => run(async () => {
        const r = await downloads.import(body()); setPreview(null); setResult(`Added ${r.imported} sources and ${r.archiveEntries} archive entries`); onDone();
      })}>Import</Button>
    </div>
  </div>;
}
