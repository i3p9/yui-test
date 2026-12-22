import { useEffect, useState } from 'react'
import { getComments, type Comment } from '../lib/api'
import { LinkedText } from './LinkedText'

const PAGE = 20
const compact = new Intl.NumberFormat(undefined, { notation: 'compact' })

/** "3 weeks ago", as coarse as YouTube's own text: yt-dlp only knows the time that roughly. */
function ago(timestamp: number | null): string {
  if (!timestamp) return ''
  const days = (Date.now() / 1000 - timestamp) / 86400, months = Math.round(days / 30.44)
  const [n, unit] = months >= 12 ? [Math.round(months / 12), 'year'] : days >= 30 ? [Math.max(1, months), 'month']
    : days >= 7 ? [Math.floor(days / 7), 'week'] : days >= 1 ? [Math.floor(days), 'day'] : [0, '']
  return unit ? `${n} ${unit}${n === 1 ? '' : 's'} ago` : 'today'
}

/** Comments yt-dlp saved with the video (--write-comments). Hidden when there are none. */
export function Comments({ videoId, onSeek }: { videoId: string; onSeek: (seconds: number) => void }) {
  const [comments, setComments] = useState<Comment[] | null>(null)
  const [shown, setShown] = useState(PAGE)
  const [open, setOpen] = useState(false) // Phones start with a one-comment preview, like YouTube.
  useEffect(() => { getComments(videoId).then((r) => setComments(r.comments)).catch(() => setComments([])) }, [videoId])
  if (!comments?.length) return null
  const total = comments.reduce((n, c) => n + 1 + c.replies.length, 0)

  return (
    <section aria-labelledby="comments-heading" className="mt-6">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="comments-heading" className="text-lg font-semibold">
          Comments <span className="ml-1 font-normal text-zinc-400 tabular-nums">{total.toLocaleString()}</span>
        </h2>
        {open && (
          <button type="button" onClick={() => setOpen(false)} aria-expanded={true}
            className="text-sm font-medium text-zinc-400 transition-colors hover:text-white lg:hidden">
            Hide
          </button>
        )}
      </div>
      {!open && (
        <button type="button" onClick={() => setOpen(true)} aria-expanded={false}
          className="mt-3 flex w-full items-start gap-3 bg-zinc-900 px-3.5 py-3 text-left transition-colors duration-150 hover:bg-zinc-800 lg:hidden">
          <Avatar name={comments[0].author} small />
          <span className="line-clamp-2 min-w-0 text-sm text-zinc-200">{comments[0].text}</span>
        </button>
      )}
      <div className={open ? 'yui-expand-in lg:animate-none' : 'hidden lg:block'}>
        <ul className="mt-4 space-y-5">
          {comments.slice(0, shown).map((c) => <CommentItem key={c.id} comment={c} onSeek={onSeek} />)}
        </ul>
        {shown < comments.length && (
          <button type="button" onClick={() => setShown(shown + PAGE)}
            className="mt-5 h-9 border border-zinc-700 px-4 text-sm font-medium text-zinc-200 hover:border-zinc-500 hover:text-white">
            Show more comments
          </button>
        )}
      </div>
    </section>
  )
}

function Avatar({ name, small }: { name: string; small?: boolean }) {
  return (
    <span aria-hidden="true" className={`grid flex-shrink-0 place-items-center rounded-full bg-zinc-700 font-medium uppercase text-zinc-200 ${small ? 'h-6 w-6 text-xs' : 'h-10 w-10 text-sm'}`}>
      {name.replace(/^@/, '').charAt(0) || '?'}
    </span>
  )
}

function CommentItem({ comment: c, onSeek, reply }: { comment: Comment; onSeek: (seconds: number) => void; reply?: boolean }) {
  const [repliesOpen, setRepliesOpen] = useState(false)
  const [full, setFull] = useState(false)
  const long = c.text.length > 300 || c.text.split('\n').length > 4
  return (
    <li className="flex gap-3">
      <Avatar name={c.author} small={reply} />
      <div className="min-w-0 flex-1">
        {c.pinned && (
          <p className="mb-0.5 flex items-center gap-1 text-xs text-zinc-400">
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 3H8v2h1v6l-3 3v2h5v5h2v-5h5v-2l-3-3V5h1z" /></svg>
            Pinned
          </p>
        )}
        <p className="flex flex-wrap items-center gap-x-1.5 text-[13px]">
          <span className={c.byUploader ? 'rounded-full bg-zinc-700 px-2 py-0.5 font-medium text-zinc-100' : 'font-medium text-zinc-100'}>{c.author}</span>
          {c.verified && <svg className="h-3.5 w-3.5 text-zinc-400" viewBox="0 0 24 24" fill="currentColor" role="img" aria-label="Verified"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-1.5 14.5-4-4 1.4-1.4 2.6 2.6 5.6-5.6 1.4 1.4z" /></svg>}
          <span className="text-xs text-zinc-400">{ago(c.timestamp)}</span>
        </p>
        <div className={`mt-1 whitespace-pre-wrap break-words text-sm text-zinc-200 ${long && !full ? 'line-clamp-4' : ''}`}>
          <LinkedText text={c.text} onSeek={onSeek} />
        </div>
        {long && (
          <button type="button" onClick={() => setFull(!full)} className="mt-1 text-sm font-medium text-zinc-400 hover:text-white">
            {full ? 'Show less' : 'Read more'}
          </button>
        )}
        <div className="mt-1.5 flex items-center gap-3 text-xs text-zinc-400">
          <span className="flex items-center gap-1 tabular-nums">
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M7 10v11M2 11v9h5m0-10 4-8a3 3 0 0 1 3 3v4h5.5a2 2 0 0 1 2 2.3l-1.4 7A2 2 0 0 1 18 21H7" /></svg>
            <span className="sr-only">Likes:</span>{c.likes ? compact.format(c.likes) : ''}
          </span>
          {c.hearted && (
            <span className="flex items-center gap-1" title="Hearted by the creator">
              <svg className="h-3.5 w-3.5 text-red-500" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.6 4.5c2 0 3.5 1.1 5.4 3.2 1.9-2.1 3.4-3.2 5.4-3.2 3.6 0 5.7 3.9 4.2 7.3C19.5 16.4 12 21 12 21z" /></svg>
              <span className="sr-only">Hearted by the creator</span>
            </span>
          )}
        </div>
        {c.replies.length > 0 && (
          <>
            <button type="button" onClick={() => setRepliesOpen(!repliesOpen)} aria-expanded={repliesOpen}
              className="mt-2 flex items-center gap-1.5 text-sm font-medium text-zinc-100 hover:text-white">
              <svg className={`h-4 w-4 transition-transform ${repliesOpen ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              {c.replies.length === 1 ? '1 reply' : `${c.replies.length} replies`}
            </button>
            {repliesOpen && (
              <ul className="yui-expand-in mt-3 space-y-4">
                {c.replies.map((r) => <CommentItem key={r.id} comment={r} onSeek={onSeek} reply />)}
              </ul>
            )}
          </>
        )}
      </div>
    </li>
  )
}
