// Display helpers shared by cards, the watch page, and lists.

/** 1:05 / 12:04 / 1:02:03 */
export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds) return '0:00'
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = Math.floor(seconds % 60)
  const mm = h ? String(m).padStart(2, '0') : String(m)
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`
}

// Upload dates are plain YYYY-MM-DD; read them as local calendar dates so they never shift a day.
function parseDay(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(value)
  return isNaN(d.getTime()) ? null : d
}

/** Full date, e.g. "May 6, 2017". */
export function formatFullDate(value: string | null | undefined): string {
  const d = value ? parseDay(value) : null
  return d ? d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : ''
}

/** "Today", "Yesterday", "3 days ago" within a week; the actual date after that. */
export function formatUploadDate(value: string | null | undefined): string {
  const d = value ? parseDay(value) : null
  if (!d) return ''
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const days = Math.round((today.getTime() - d.getTime()) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`
  return formatFullDate(value)
}

/** 522 GB, 1.4 TB */
export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes) return '0 B'
  const i = Math.min(4, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${(bytes / 1024 ** i).toFixed(i > 2 ? 1 : 0)} ${['B', 'KB', 'MB', 'GB', 'TB'][i]}`
}

/** "just now", "5 min ago", "3 h ago", "2 days ago", then the date. For timestamps, not upload days. */
export function timeAgo(value: string | null | undefined): string {
  if (!value) return ''
  const t = new Date(value).getTime()
  if (isNaN(t)) return ''
  const min = Math.round((Date.now() - t) / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  if (min < 24 * 60) return `${Math.round(min / 60)} h ago`
  const days = Math.round(min / 1440)
  if (days < 7) return days === 1 ? 'yesterday' : `${days} days ago`
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: days > 300 ? 'numeric' : undefined })
}

/** "4m 33s", "12s" */
export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000)), m = Math.floor(s / 60)
  return m ? `${m}m ${s % 60}s` : `${s}s`
}

/** "1 video", "3,781 videos" */
export const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`
