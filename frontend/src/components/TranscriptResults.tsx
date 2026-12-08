import { Link } from 'react-router-dom'
import { getThumbnailUrl, type TranscriptHit } from '../lib/api'
import { formatDuration } from '../utils/format'

/** "…the \u0001battery\u0002 dies…" → text with the match highlighted. */
export function Snippet({ text }: { text: string }) {
  return (
    <>
      {text.split('\u0001').map((part, i) => {
        if (i === 0) return part
        const [hit, rest = ''] = part.split('\u0002')
        return <span key={i}><mark className="bg-transparent font-semibold text-white">{hit}</mark>{rest}</span>
      })}
    </>
  )
}

export function TranscriptResults({ items }: { items: TranscriptHit[] }) {
  return (
    <ul className="space-y-6">
      {items.map(({ video, matches }) => (
        <li key={video.videoId} className="flex flex-col gap-3 sm:flex-row">
          <Link to={`/watch/${video.videoId}?t=${Math.floor(matches[0].startMs / 1000)}`} className="w-full flex-shrink-0 sm:w-64">
            <div className="aspect-video bg-zinc-900">
              {(video.hasThumbnails || video.thumbnailPath) && (
                <img src={getThumbnailUrl(video.videoId, 'small')} alt="" loading="lazy" className="h-full w-full object-cover" />
              )}
            </div>
          </Link>
          <div className="min-w-0">
            <Link to={`/watch/${video.videoId}`} className="line-clamp-2 font-medium hover:text-zinc-300">{video.title}</Link>
            {video.uploader && <p className="mt-0.5 text-xs text-zinc-400">{video.uploader}</p>}
            <ul className="mt-2 space-y-1.5">
              {[...matches].sort((a, b) => a.startMs - b.startMs).map((m) => (
                <li key={m.startMs}>
                  <Link to={`/watch/${video.videoId}?t=${Math.floor(m.startMs / 1000)}`} className="group flex gap-3 text-sm text-zinc-400">
                    <span className="w-12 flex-shrink-0 tabular-nums text-accent group-hover:underline">{formatDuration(Math.floor(m.startMs / 1000))}</span>
                    <span className="min-w-0 group-hover:text-zinc-200"><Snippet text={m.snippet} /></span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </li>
      ))}
    </ul>
  )
}
