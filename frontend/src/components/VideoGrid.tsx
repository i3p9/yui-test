import { VideoCard, VideoCardSkeleton, type VideoCardData } from './VideoCard'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { EmptyState, Spinner } from './ui'
import { getProgressFor } from '../lib/api'

interface VideoGridProps {
  videos: VideoCardData[]
  hideChannel?: boolean
  /** First load: show placeholder cards instead of the empty state. */
  loading?: boolean
  /** Replaces the default "No videos" state. */
  empty?: ReactNode
  /** History page: each card's menu removes it from watch history. */
  onRemove?: (videoId: string) => void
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

export function VideoGrid({ videos, hideChannel, loading, empty, onRemove }: VideoGridProps) {
  const [progress, setProgress] = useProgress(videos)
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
    <div className={gridClass}>
      {videos.map((video) => (
        <VideoCard key={video.videoId} video={video} progress={progress[video.videoId]} hideChannel={hideChannel}
          onProgressChange={(percent) => setProgress((p) => ({ ...p, [video.videoId]: percent }))}
          onRemove={onRemove && (() => onRemove(video.videoId))} />
      ))}
    </div>
  )
}

/** Below an infinitely scrolling grid: a spinner while the next page loads. */
export function FeedFooter({ loading, count }: { loading: boolean; count: number }) {
  return loading && count > 0 ? <Spinner /> : null
}
