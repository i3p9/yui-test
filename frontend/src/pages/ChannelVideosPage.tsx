import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { clearWatchProgress, getChannelBannerUrl, getChannelVideos } from '../lib/api'
import { VideoGrid, FeedFooter, gridClass } from '../components/VideoGrid'
import { VideoCardSkeleton, type VideoCardData } from '../components/VideoCard'
import { ChannelAvatar } from '../components/ChannelCard'
import { Page, PageHeader, ErrorBanner, EmptyState, Button, Chip, ChipRow, FadeImg, Toast } from '../components/ui'
import { useInfiniteScroll } from '../hooks/useInfiniteScroll'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import type { Channel } from '../types'
import { plural } from '../utils/format'

const HIDE_KEY = 'yui_hide_watched'
const SORTS = [['uploadDate', 'Latest'], ['title', 'A–Z'], ['durationSeconds', 'Longest']] as const

export function ChannelVideosPage() {
  const { uploaderId } = useParams<{ uploaderId: string }>()
  const [channel, setChannel] = useState<Channel | null>(null)
  const [videos, setVideos] = useState<VideoCardData[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [sort, setSort] = useState<string>('uploadDate')
  const [hideWatched, setHideWatched] = useState(() => localStorage.getItem(HIDE_KEY) === '1')
  const [hiddenNotice, setHiddenNotice] = useState<{ video: VideoCardData; index: number } | null>(null)
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const request = useRef(0)

  // Reset when navigating between channels.
  useEffect(() => {
    setChannel(null)
    setVideos([])
    setPage(1)
  }, [uploaderId])

  useEffect(() => {
    if (uploaderId) void loadVideos()
  }, [uploaderId, page, sort, hideWatched])

  useEffect(() => () => clearTimeout(noticeTimer.current), [])

  const loadVideos = async () => {
    if (!uploaderId) return
    const id = ++request.current
    try {
      setLoading(true)
      setError(null)
      const response = await getChannelVideos(uploaderId, { page, limit: 40, sort, hideWatched: hideWatched ? 1 : undefined })
      if (id !== request.current) return
      setChannel(response.channel)
      // Page 1 replaces the list (handles sort/channel changes); subsequent pages append
      setVideos((prev) => (page === 1 ? response.videos : [...prev, ...response.videos]))
      setHasMore(page < response.pagination.pages)
    } catch (err) {
      if (id === request.current) setError(err instanceof Error ? err.message : 'Failed to load channel videos')
    } finally {
      if (id === request.current) setLoading(false)
    }
  }

  useDocumentTitle(channel?.name)

  const sentinelRef = useInfiniteScroll(
    () => setPage((p) => p + 1),
    !loading && hasMore
  )

  const showAll = () => {
    localStorage.setItem(HIDE_KEY, '0')
    setHideWatched(false)
    setPage(1)
  }

  const handleWatchedChange = (video: VideoCardData, watched: boolean) => {
    if (!hideWatched || !watched) return false
    const index = videos.findIndex((v) => v.videoId === video.videoId)
    if (index === -1) return false
    setVideos((prev) => prev.filter((v) => v.videoId !== video.videoId))
    clearTimeout(noticeTimer.current)
    setHiddenNotice({ video, index })
    noticeTimer.current = setTimeout(() => setHiddenNotice(null), 4000)
    return true
  }

  const undoHidden = () => {
    if (!hiddenNotice) return
    clearTimeout(noticeTimer.current)
    const { video, index } = hiddenNotice
    setVideos((prev) => [...prev.slice(0, index), video, ...prev.slice(index)])
    setHiddenNotice(null)
    void clearWatchProgress(video.videoId).catch(() => {})
  }

  if (error) {
    return <Page><ErrorBanner onRetry={loadVideos}>{error}</ErrorBanner></Page>
  }

  if (!channel) {
    return (
      <Page>
        <div aria-busy="true" aria-label="Loading channel">
          <div className="mb-5 flex items-center gap-3">
            <div className="h-9 w-9 animate-pulse rounded-full bg-zinc-900 md:h-10 md:w-10" />
            <div className="space-y-1.5">
              <div className="h-6 w-48 animate-pulse bg-zinc-900" />
              <div className="h-3.5 w-20 animate-pulse bg-zinc-900" />
            </div>
          </div>
          <div className="mb-5 flex gap-2">
            {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-8 w-20 animate-pulse bg-zinc-900" />)}
          </div>
          <div className={gridClass}>{Array.from({ length: 12 }, (_, i) => <VideoCardSkeleton key={i} />)}</div>
        </div>
      </Page>
    )
  }

  return (
    <Page>
      {channel.bannerPath && (
        <div className="mb-5 aspect-[6/1] overflow-hidden bg-zinc-950">
          <FadeImg
            src={getChannelBannerUrl(channel.uploaderId)}
            alt=""
            className="h-full w-full object-cover"
          />
        </div>
      )}

      <PageHeader
        icon={<ChannelAvatar channelId={channel.uploaderId} hasImage={!!(channel.avatarPath || channel.thumbnailPath)} className="h-9 w-9 md:h-10 md:w-10" />}
        title={channel.name}
        meta={plural(channel.videoCount, 'video')}
      />
      <ChipRow label="Sort videos" className="mb-5">
        {SORTS.map(([value, label]) => (
          // page 1 replaces the list
          <Chip key={value} active={sort === value} onClick={() => { setSort(value); setPage(1) }}>{label}</Chip>
        ))}
        <Chip active={hideWatched} onClick={() => {
          localStorage.setItem(HIDE_KEY, hideWatched ? '0' : '1')
          setHideWatched(!hideWatched); setPage(1)
        }}>Hide watched</Chip>
      </ChipRow>

      <h2 className="sr-only">Videos</h2>
      <VideoGrid
        videos={videos}
        loading={loading}
        refreshing={loading && page === 1 && videos.length > 0}
        hideChannel
        onWatchedChange={handleWatchedChange}
        empty={hideWatched && channel.videoCount > 0 ? (
          <EmptyState title="All videos watched">
            <Button onClick={showAll}>Show watched</Button>
          </EmptyState>
        ) : undefined}
      />
      {hiddenNotice && <Toast action={{ label: 'Undo', onClick: undoHidden }}>Marked as watched</Toast>}
      <div ref={sentinelRef} />
      <FeedFooter loading={loading && page > 1} count={videos.length} />
    </Page>
  )
}
