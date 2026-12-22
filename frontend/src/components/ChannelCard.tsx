import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getChannelAvatarUrl } from '../lib/api'
import { plural } from '../utils/format'
import { FadeImg } from './ui'

const PersonIcon = ({ className }: { className?: string }) => (
  <svg className={className} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z" />
  </svg>
)

/** Round channel avatar; falls back to a person icon when there is no image or it fails to load. */
export function ChannelAvatar({ channelId, hasImage = true, className }: { channelId: string; hasImage?: boolean; className: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <div className={`flex flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-800 ${className}`}>
      {hasImage && !failed
        ? <FadeImg src={getChannelAvatarUrl(channelId)} alt="" loading="lazy" onError={() => setFailed(true)} className="h-full w-full object-cover" />
        : <PersonIcon className="h-2/3 w-2/3 text-zinc-600" />}
    </div>
  )
}

export function ChannelCard({ channel }: {
  channel: { uploaderId: string; name: string; videoCount: number; avatarPath?: string | null; thumbnailPath?: string | null; lastUploadDate?: string | null }
}) {
  return (
    <Link to={`/channels/${channel.uploaderId}`} className="group flex min-w-0 flex-col items-center px-2 py-3 text-center">
      <ChannelAvatar channelId={channel.uploaderId} hasImage={!!(channel.avatarPath || channel.thumbnailPath)}
        className="h-24 w-24 transition-opacity group-hover:opacity-85 md:h-28 md:w-28" />
      <h3 className="mt-3 line-clamp-2 text-sm font-medium leading-snug group-hover:text-zinc-300">{channel.name}</h3>
      <p className="mt-0.5 text-xs text-zinc-500 tabular-nums">{plural(channel.videoCount, 'video')}</p>
    </Link>
  )
}

/** Placeholder matching the footprint of a ChannelCard. */
export function ChannelCardSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col items-center px-2 py-3">
      <div className="h-24 w-24 animate-pulse rounded-full bg-zinc-900 md:h-28 md:w-28" />
      <div className="mt-3 h-3.5 w-24 animate-pulse bg-zinc-900" />
      <div className="mt-1.5 h-3 w-14 animate-pulse bg-zinc-900" />
    </div>
  )
}
