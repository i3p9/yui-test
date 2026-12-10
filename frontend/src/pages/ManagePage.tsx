import { useCallback, useEffect, useState } from 'react'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { getScanHistory, getVideoStats } from '../lib/api'
import { ACCENTS, getAccent, setAccent, type Accent } from '../lib/accent'
import { THEMES, getTheme, setTheme, type Theme } from '../lib/theme'
import type { ScanLog, VideoStats } from '../types'
import { LibraryManager } from '../components/LibraryManager'
import { ScanButton, ScanProgressPanel, useScanStatus } from '../components/ScanStatus'
import { ScanSection } from '../components/ScanSection'
import { MissingInfoSection } from '../components/MissingInfoSection'
import { ResetRow } from '../components/ResetRow'
import { buttonClass, cx, Page, PageHeader, Row, Section, Select } from '../components/ui'
import { formatBytes, plural, timeAgo } from '../utils/format'

export function ManagePage() {
  useDocumentTitle('Manage')
  const [stats, setStats] = useState<VideoStats | null>(null)
  const [history, setHistory] = useState<ScanLog[]>([])
  const [refreshKey, setRefreshKey] = useState(0)

  const refresh = useCallback(() => {
    getVideoStats().then(setStats).catch(() => {})
    getScanHistory().then(setHistory).catch(() => {})
    setRefreshKey((k) => k + 1)
  }, [])
  useEffect(refresh, [refresh])

  const scan = useScanStatus(refresh)
  const lastDone = history.find((s) => s.status !== 'running')
  const meta = stats && [
    plural(stats.totalVideos, 'video'),
    formatBytes(stats.totalSizeBytes),
    lastDone?.endedAt && `scanned ${timeAgo(lastDone.endedAt)}`,
  ].filter(Boolean).join(' · ')

  return (
    <Page className="mx-auto max-w-3xl">
      <PageHeader title="Manage" meta={meta} actions={<>
        <a href="https://github.com/i3p9/yui-test/tree/main/docs" target="_blank" rel="noopener noreferrer" className={buttonClass('ghost')}>Help</a>
        <ScanButton scan={scan} onStarted={refresh} />
      </>} />

      <div className="space-y-7">
        {scan.status?.isRunning && <ScanProgressPanel status={scan.status} />}
        <LibraryManager onChange={refresh} />
        <ScanSection history={history} onRefresh={refresh} />
        <MissingInfoSection key={refreshKey} />
        <Section title="Appearance">
          <Row label="Theme"><ThemePicker /></Row>
          <Row label="Accent colour"><AccentPicker /></Row>
        </Section>
        <Section><ResetRow onReset={refresh} /></Section>
      </div>
    </Page>
  )
}

function ThemePicker() {
  const [theme, set] = useState<Theme>(getTheme)
  return (
    <Select aria-label="Theme" value={theme} onChange={(e) => { const t = e.target.value as Theme; setTheme(t); set(t) }}>
      {THEMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
    </Select>
  )
}

function AccentPicker() {
  const [accent, set] = useState<Accent>(getAccent)
  return (
    <div role="radiogroup" aria-label="Accent colour" className="flex gap-2">
      {ACCENTS.map((a) => (
        <button key={a.id} type="button" role="radio" aria-checked={accent === a.id} aria-label={a.label} title={a.label}
          onClick={() => { setAccent(a.id); set(a.id) }}
          className={cx('h-7 w-7 border-2 transition', accent === a.id ? 'border-white' : 'border-transparent hover:border-zinc-600')}>
          <span className="block h-full w-full" style={{ background: a.color }} />
        </button>
      ))}
    </div>
  )
}
