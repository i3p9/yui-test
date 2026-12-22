import { useEffect, useState } from 'react'
import { checkCookies, deleteCookies, getCookies, uploadCookies, type CookieStatus } from '../lib/api'
import { formatFullDate } from '../utils/format'
import { Button, Menu, Row } from './ui'

/** YouTube cookies, shared by downloads and the caption fetch. Checked when added, and on demand. */
export function CookiesRow({ onChange }: { onChange?: () => void }) {
  const [status, setStatus] = useState<CookieStatus | null>(null)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { getCookies().then(setStatus).catch((e) => setResult({ ok: false, message: e.message })) }, [])

  const run = async (action: () => Promise<void>) => {
    setBusy(true); setResult(null)
    try { await action() } catch (e) { setResult({ ok: false, message: e instanceof Error ? e.message : 'Request failed' }) }
    finally { setBusy(false) }
  }
  const check = () => run(async () => setResult(await checkCookies()))
  const upload = (file: File | undefined) => file && run(async () => {
    if (file.size > 1024 * 1024) throw new Error('Cookie file is over 1 MB')
    setStatus(await uploadCookies(await file.text()))
    onChange?.()
    setResult(await checkCookies())
  })

  const detail = busy ? 'Checking with YouTube…'
    : result ? <span className={result.ok ? 'text-emerald-400' : 'text-red-400'}>{result.message}</span>
    : status?.present ? `Added ${formatFullDate(status.modifiedAt)}${status.expiresAt ? ` · expire ${formatFullDate(status.expiresAt)}` : ''}`
    : 'For age-restricted videos, liked videos and private playlists'

  return (
    <Row label="YouTube cookies" detail={detail}>
      {status?.present && <Button disabled={busy} onClick={check}>Check</Button>}
      <label className="inline-flex h-8 cursor-pointer items-center border border-zinc-700 bg-zinc-900 px-3 text-[13px] font-medium text-zinc-200 transition duration-150 hover:border-zinc-500 active:scale-[0.98] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--accent)]">
        {status?.present ? 'Replace' : 'Add cookies.txt'}
        <input type="file" accept=".txt" className="sr-only" disabled={busy}
          onChange={(e) => { void upload(e.currentTarget.files?.[0]); e.currentTarget.value = '' }} />
      </label>
      {status?.present && <Menu label="Cookie options" items={[{ label: 'Remove cookies', danger: true,
        onSelect: () => run(async () => setStatus(await deleteCookies())) }]} />}
    </Row>
  )
}
