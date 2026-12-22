import { VideoCard, VideoCardSkeleton, type VideoCardData } from './VideoCard'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { EmptyState, Spinner, Toast, cx } from './ui'
import { clearWatchProgress, getProgressFor, markWatched } from '../lib/api'

interface VideoGridProps {
  videos: VideoCardData[]
  hideChannel?: boolean
  /** First load: show placeholder cards instead of the empty state. */
  loading?: boolean
  /** Replacing the current list (e.g. changing filter/sort): dim smoothly instead of flashing skeletons. */
  refreshing?: boolean
  /** Replaces the default "No videos" state. */
  empty?: ReactNode
  /** History page: each card's menu removes it from watch history. */
  onRemove?: (videoId: string) => void
  /** Optional hook when watched state is toggled from a card menu (returns true if caller shows its own toast). */
  onWatchedChange?: (video: VideoCardData, watched: boolean) => boolean | void
}

export const gridClass = 'grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5'

/** Percent watched for each video shown, fetched as more videos appear (e.g. infinite scroll). */
function useProgress(videos: VideoCardData[]) {
  const [progress, setProgress] = useState<Record<string, number>>({})
  const ids = videos.map((v) => v.videoId).filter((id) => !(id in progress))
  const key = ids.join(',')
  useEffect(() => {
    if (!key) return
    getProgressFor(key.split(','))
      .then((r) => setProgress((p) => ({ ...p, ...Object.fromEntries(key.split(',').map((id) => [id, r.progress[id] ?? 0])) })))
      .catch(() => {})
  }, [key])
  return [progress, setProgress] as const
}

export function VideoGrid({ videos, hideChannel, loading, refreshing, empty, onRemove, onWatchedChange }: VideoGridProps) {
  const [progress, setProgress] = useProgress(videos)
  const [notice, setNotice] = useState<{ videoId: string; prev: number; watched: boolean } | null>(null)
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(noticeTimer.current), [])

  const handleProgress = (video: VideoCardData, percent: number) => {
    const prev = progress[video.videoId] ?? 0
    setProgress((p) => ({ ...p, [video.videoId]: percent }))
    const watched = percent === 100
    if (onWatchedChange?.(video, watched)) return
    clearTimeout(noticeTimer.current)
    setNotice({ videoId: video.videoId, prev, watched })
    noticeTimer.current = setTimeout(() => setNotice(null), 4000)
  }

  const undoNotice = () => {
    if (!notice) return
    clearTimeout(noticeTimer.current)
    const { videoId, prev, watched } = notice
    setProgress((p) => ({ ...p, [videoId]: prev }))
    setNotice(null)
    void (watched ? clearWatchProgress(videoId) : markWatched(videoId)).catch(() => {})
  }

  if (loading && videos.length === 0) {
    return <div className={gridClass}>{Array.from({ length: 12 }, (_, i) => <VideoCardSkeleton key={i} />)}</div>
  }
  if (videos.length === 0) {
    if (empty) return <>{empty}</>
    return (
      <EmptyState
        title="No videos"
        icon={<svg fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3H3c-1.11 0-2 .89-2 2v12c0 1.1.89 2 2 2h5v2h8v-2h5c1.1 0 1.99-.9 1.99-2L23 5c0-1.11-.9-2-2-2zm0 14H3V5h18v12zm-5-6l-7 4V7z" /></svg>}
      >
        <Link to="/manage" className="inline-flex h-9 items-center bg-accent px-4 font-medium text-on-accent hover:brightness-110">Add a folder</Link>
      </EmptyState>
    )
  }
  return (
    <>
      <div className={cx(gridClass, 'transition-opacity duration-150', refreshing && 'pointer-events-none opacity-55')}>
        {videos.map((video) => (
          <VideoCard key={video.videoId} video={video} progress={progress[video.videoId]} hideChannel={hideChannel}
            onProgressChange={(percent) => handleProgress(video, percent)}
            onRemove={onRemove && (() => onRemove(video.videoId))} />
        ))}
      </div>
      {notice && (
        <Toast action={{ label: 'Undo', onClick: undoNotice }}>
          {notice.watched ? 'Marked as watched' : 'Marked as unwatched'}
        </Toast>
      )}
    </>
  )
}

/** Below an infinitely scrolling grid: a spinner while the next page loads. */
export function FeedFooter({ loading, count }: { loading: boolean; count: number }) {
  return loading && count > 0 ? <Spinner /> : null
}
