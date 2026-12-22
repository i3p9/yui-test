import { Link } from 'react-router-dom'
import { clearWatchProgress, getThumbnailUrl, markWatched } from '../lib/api'
import { formatDuration, formatFullDate, formatUploadDate } from '../utils/format'
import { ChannelAvatar } from './ChannelCard'
import { FadeImg, Menu } from './ui'

export interface VideoCardData {
  videoId: string
  title: string
  uploader: string | null
  uploaderId?: string | null
  uploadDate: string | null
  durationSeconds: number | null
  thumbnailPath: string | null
  hasThumbnails?: boolean | null
  thumbnailSource?: string | null
}

interface VideoCardProps {
  video: VideoCardData
  progress?: number // 0-100 percentage
  hideChannel?: boolean // e.g. on a channel's own page
  /** Shows the "⋮" menu with Mark as watched / unwatched; gets the new percent. */
  onProgressChange?: (percent: number) => void
  /** On the History page: the menu offers removal instead. */
  onRemove?: () => void
}

export function VideoCard({ video, progress, hideChannel = false, onProgressChange, onRemove }: VideoCardProps) {
  // Backend falls back to the original image when no optimized thumbnail exists.
  const thumbnailUrl = video.hasThumbnails || video.thumbnailPath ? getThumbnailUrl(video.videoId, 'small') : null
  const showAvatar = !hideChannel && !!video.uploaderId

  const href = `/watch/${video.videoId}`
  const watched = progress === 100

  return (
    <div className="group min-w-0">
      <Link to={href} tabIndex={-1} aria-hidden="true" className="relative block aspect-video overflow-hidden bg-zinc-900">
        {thumbnailUrl ? (
          <FadeImg src={thumbnailUrl} alt="" loading="lazy"
            className="h-full w-full object-cover transition duration-200 ease-out group-hover:scale-[1.015] motion-reduce:group-hover:scale-100" />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <svg className="h-10 w-10 text-zinc-700" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
          </div>
        )}
        {!!video.durationSeconds && (
          <span className="absolute bottom-1.5 right-1.5 bg-[#000]/80 px-1 py-px text-xs text-[#fff] font-semibold tabular-nums">
            {formatDuration(video.durationSeconds)}
          </span>
        )}
        {progress !== undefined && progress > 0 && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-zinc-700/80">
            <div className="h-full bg-accent" style={{ width: `${progress}%` }} />
          </div>
        )}
      </Link>

      <div className="mt-2 flex items-start">
        <Link to={href} className="flex min-w-0 flex-1 gap-2.5">
          {showAvatar && <ChannelAvatar channelId={video.uploaderId!} className="mt-0.5 h-8 w-8" />}
          <div className="min-w-0">
            <h3 className="line-clamp-2 text-sm font-medium leading-snug group-hover:text-zinc-300" title={video.title}>
              {video.title}
            </h3>
            {!hideChannel && video.uploader && <p className="mt-0.5 truncate text-xs text-zinc-400">{video.uploader}</p>}
            {video.uploadDate && (
              <p className="mt-0.5 text-xs text-zinc-500" title={formatFullDate(video.uploadDate)}>{formatUploadDate(video.uploadDate)}</p>
            )}
          </div>
        </Link>
        {(onProgressChange || onRemove) && (
          <Menu label="More actions" className="-mr-2 flex-shrink-0" buttonClassName="h-9 w-9"
            icon={<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>}
            items={[onRemove
              ? { label: 'Remove from watch history', onSelect: onRemove }
              : watched
              ? { label: 'Mark as unwatched', onSelect: () => { onProgressChange?.(0); void clearWatchProgress(video.videoId).catch(() => {}) } }
              : { label: 'Mark as watched', onSelect: () => { onProgressChange?.(100); void markWatched(video.videoId).catch(() => {}) } }]} />
        )}
      </div>
    </div>
  )
}

/** Placeholder with the same footprint as a VideoCard. */
export function VideoCardSkeleton() {
  return (
    <div aria-hidden="true">
      <div className="aspect-video animate-pulse bg-zinc-900" />
      <div className="mt-2 flex gap-2.5">
        <div className="h-8 w-8 flex-shrink-0 animate-pulse rounded-full bg-zinc-900" />
        <div className="flex-1 space-y-1.5 pt-0.5">
          <div className="h-3.5 w-11/12 animate-pulse bg-zinc-900" />
          <div className="h-3 w-1/2 animate-pulse bg-zinc-900" />
        </div>
      </div>
    </div>
  )
}
