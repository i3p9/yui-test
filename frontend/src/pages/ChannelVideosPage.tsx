import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { getChannelBannerUrl, getChannelVideos } from '../lib/api'
import { VideoGrid, FeedFooter } from '../components/VideoGrid'
import { ChannelAvatar } from '../components/ChannelCard'
import { Page, PageHeader, Spinner, ErrorBanner, Chip, ChipRow } from '../components/ui'
import { useInfiniteScroll } from '../hooks/useInfiniteScroll'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import type { Channel } from '../types'
import { plural } from '../utils/format'

interface Video {
  videoId: string
  title: string
  uploader: string | null
  uploadDate: string | null
  durationSeconds: number | null
  thumbnailPath: string | null
  hasThumbnails?: boolean | null
  thumbnailSource?: string | null
}

const HIDE_KEY = 'yui_hide_watched'
const SORTS = [['uploadDate', 'Latest'], ['title', 'A–Z'], ['durationSeconds', 'Longest']] as const

export function ChannelVideosPage() {
  const { uploaderId } = useParams<{ uploaderId: string }>()
  const [channel, setChannel] = useState<Channel | null>(null)
  const [videos, setVideos] = useState<Video[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [sort, setSort] = useState<string>('uploadDate')
  const [hideWatched, setHideWatched] = useState(() => localStorage.getItem(HIDE_KEY) === '1')

  useEffect(() => {
    if (uploaderId) loadVideos()
  }, [uploaderId, page, sort, hideWatched])

  const loadVideos = async () => {
    if (!uploaderId) return

    try {
      setLoading(true)
      setError(null)
      const response = await getChannelVideos(uploaderId, { page, limit: 40, sort, hideWatched: hideWatched ? 1 : undefined })
      setChannel(response.channel)
      // Page 1 replaces the list (handles sort/channel changes); subsequent pages append
      setVideos((prev) => (page === 1 ? response.videos : [...prev, ...response.videos]))
      setHasMore(page < response.pagination.pages)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load channel videos')
    } finally {
      setLoading(false)
    }
  }

  useDocumentTitle(channel?.name)

  const sentinelRef = useInfiniteScroll(
    () => setPage((p) => p + 1),
    !loading && hasMore
  )

  if (error) {
    return <Page><ErrorBanner onRetry={loadVideos}>{error}</ErrorBanner></Page>
  }

  if (!channel) return <Page><Spinner label="Loading" /></Page>

  return (
    <Page>
      {channel.bannerPath && (
        <div className="mb-5 aspect-[6/1] overflow-hidden bg-zinc-950">
          <img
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
      <VideoGrid videos={videos} loading={loading} hideChannel />
      <div ref={sentinelRef} />
      <FeedFooter loading={loading} count={videos.length} />
    </Page>
  )
}
