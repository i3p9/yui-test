import { useEffect, useState } from 'react'
import { getScanSchedule, updateScanSchedule } from '../lib/api'
import type { ScanLog, ScanScheduleStatus } from '../types'
import { formatElapsed, timeAgo } from '../utils/format'
import { Button, Drawer, Row, Section, Select, StatusBadge } from './ui'

const INTERVALS = [6, 12, 24, 48, 168]
const intervalLabel = (h: number) => h === 24 ? 'Daily' : h === 168 ? 'Weekly' : h % 24 === 0 ? `Every ${h / 24} days` : `Every ${h} hours`

const added = (s: ScanLog) => `${s.videosAdded ?? 0} new`
const firstError = (errors: string) => { try { return JSON.parse(errors)[0] || 'Unknown error' } catch { return errors } }

export function ScanSection({ history, onRefresh }: { history: ScanLog[]; onRefresh: () => void }) {
  const [schedule, setSchedule] = useState<ScanScheduleStatus | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showHistory, setShowHistory] = useState(false)

  useEffect(() => { getScanSchedule().then(setSchedule).catch((e) => setError(e.message)) }, [])

  // Saves as soon as it changes.
  const change = async (value: string) => {
    if (!schedule) return
    const next = value === 'off' ? { enabled: false, intervalHours: schedule.intervalHours } : { enabled: true, intervalHours: Number(value) }
    setSaving(true)
    setError(null)
    try { setSchedule(await updateScanSchedule(next)) } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setSaving(false) }
  }

  const options = schedule && !INTERVALS.includes(schedule.intervalHours) ? [...INTERVALS, schedule.intervalHours].sort((a, b) => a - b) : INTERVALS
  const next = schedule?.enabled && schedule.nextRunAt && Date.parse(schedule.nextRunAt) > Date.now()
    ? `next ${new Date(schedule.nextRunAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : null
  const last = history.find((s) => s.status !== 'running')

  return (
    <Section title="Scanning">
      <Row label="Scan automatically" detail={error ?? schedule?.lastError ?? next}>
        <Select aria-label="Scan automatically" disabled={!schedule || saving}
          value={!schedule ? '' : schedule.enabled ? String(schedule.intervalHours) : 'off'}
          onChange={(e) => change(e.target.value)}>
          {!schedule && <option value="">…</option>}
          <option value="off">Off</option>
          {options.map((h) => <option key={h} value={h}>{intervalLabel(h)}</option>)}
        </Select>
      </Row>
      <Row label="Last scan" detail={last?.errors ? <span className="text-red-400">{firstError(last.errors)}</span> : undefined}>
        {last ? (
          <span className="text-sm text-zinc-400 tabular-nums">
            {last.status === 'failed' ? <StatusBadge tone="error">Failed</StatusBadge> : <>{timeAgo(last.endedAt ?? last.startedAt)} · {added(last)}</>}
          </span>
        ) : <span className="text-sm text-zinc-500">Never</span>}
        {history.length > 0 && <Button variant="ghost" onClick={() => { onRefresh(); setShowHistory(true) }}>History</Button>}
      </Row>

      {showHistory && (
        <Drawer title="Scan history" onClose={() => setShowHistory(false)}>
          <ul className="-my-2 divide-y divide-zinc-800">
            {history.map((s) => (
              <li key={s.id} className="py-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm">
                    {new Date(s.startedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                    {s.mode === 'full' && <span className="text-zinc-500"> · full</span>}
                  </span>
                  {s.status === 'completed'
                    ? <span className="text-sm text-zinc-400 tabular-nums">{added(s)} · {formatElapsed(new Date(s.endedAt!).getTime() - new Date(s.startedAt).getTime())}</span>
                    : <StatusBadge tone={s.status === 'running' ? 'active' : 'error'}>{s.status === 'running' ? 'Running' : 'Failed'}</StatusBadge>}
                </div>
                <p className="text-xs text-zinc-500 tabular-nums">{s.videosScanned ?? 0} checked · {s.videosUpdated ?? 0} updated{s.videosRemoved ? ` · ${s.videosRemoved} gone` : ''}</p>
                {s.errors && <p className="mt-1 break-words text-xs text-red-300">{firstError(s.errors)}</p>}
              </li>
            ))}
          </ul>
        </Drawer>
      )}
    </Section>
  )
}
