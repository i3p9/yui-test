import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { clearWatchProgress, getChannelVideos, getChannels, getContinueWatching, getLatestVideos } from '../lib/api'
import { VideoGrid, FeedFooter } from '../components/VideoGrid'
import { VideoCard, type VideoCardData } from '../components/VideoCard'
import { useInfiniteScroll } from '../hooks/useInfiniteScroll'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { Page, ErrorBanner } from '../components/ui'
import { Welcome } from '../components/Welcome'
import type { Channel } from '../types'

const heading = 'mb-3 text-lg font-semibold'

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={`h-8 flex-shrink-0 whitespace-nowrap px-3 text-sm font-medium transition-colors ${
        active ? 'bg-white text-black' : 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700'}`}>
      {children}
    </button>
  )
}

export function HomePage() {
  useDocumentTitle(null)
  const [params, setParams] = useSearchParams()
  const channelId = params.get('channel')
  const [channels, setChannels] = useState<Channel[]>([])
  const [resume, setResume] = useState<{ video: VideoCardData; percent: number }[]>([])
  const [videos, setVideos] = useState<VideoCardData[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const request = useRef(0)

  const loadChannels = () => {
    getChannels()
      .then((r) => setChannels([...r.channels].sort((a, b) => (b.lastUploadDate ?? '').localeCompare(a.lastUploadDate ?? ''))))
      .catch(() => {})
    getContinueWatching(12).then((r) => setResume(r.items)).catch(() => {})
  }
  useEffect(loadChannels, [])

  // Switching the channel filter starts the list over.
  useEffect(() => { setVideos([]); setPage(1) }, [channelId])

  const loadVideos = async () => {
    const id = ++request.current // ignore responses from an older filter/page
    try {
      setLoading(true)
      setError(null)
      const response = channelId
        ? await getChannelVideos(channelId, { page, limit: 40, sort: 'uploadDate' })
        : await getLatestVideos({ page, limit: 40 })
      if (id !== request.current) return
      setVideos((prev) => (page === 1 ? response.videos : [...prev, ...response.videos]))
      setHasMore(page < response.pagination.pages)
    } catch (err) {
      if (id === request.current) setError(err instanceof Error ? err.message : 'Failed to load videos')
    } finally {
      if (id === request.current) setLoading(false)
    }
  }
  useEffect(() => { loadVideos() }, [page, channelId])

  const sentinelRef = useInfiniteScroll(() => setPage((p) => p + 1), !loading && hasMore)
  const selectChannel = (id: string | null) => setParams(id ? { channel: id } : {}, { replace: false })
  const selected = channels.find((c) => c.uploaderId === channelId)

  if (!channelId && !loading && !error && videos.length === 0) {
    return <Page><Welcome onReady={() => { loadChannels(); void loadVideos() }} /></Page>
  }

  return (
    <Page>
      {channels.length > 1 && (
        <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 md:-mx-6 md:px-6 [scrollbar-width:none]" role="toolbar" aria-label="Filter by channel">
          <Chip active={!channelId} onClick={() => selectChannel(null)}>All</Chip>
          {channels.map((c) => (
            <Chip key={c.uploaderId} active={c.uploaderId === channelId} onClick={() => selectChannel(c.uploaderId)}>{c.name}</Chip>
          ))}
        </div>
      )}

      {!channelId && resume.length > 0 && (
        <section className="mb-8" aria-labelledby="resume-title">
          <h2 id="resume-title" className={heading}>Continue watching</h2>
          <div className="-mx-4 flex gap-4 overflow-x-auto px-4 pb-2 md:-mx-6 md:px-6">
            {resume.map(({ video, percent }) => (
              <div key={video.videoId} className="group/resume relative w-64 flex-shrink-0 md:w-72">
                <VideoCard video={video} progress={percent} />
                <button type="button" aria-label={`Remove “${video.title}” from Continue watching`} title="Remove"
                  onClick={() => {
                    setResume((r) => r.filter((item) => item.video.videoId !== video.videoId))
                    void clearWatchProgress(video.videoId).catch(() => {})
                  }}
                  className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center bg-[#000]/75 text-[#fff] hover:bg-[#000] md:opacity-0 md:group-hover/resume:opacity-100 md:focus-visible:opacity-100">
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="latest-title">
        <h2 id="latest-title" className={heading}>{selected ? selected.name : 'Latest'}</h2>
        {error ? (
          <ErrorBanner onRetry={loadVideos}>{error}</ErrorBanner>
        ) : (
          <VideoGrid videos={videos} loading={loading} hideChannel={!!channelId} />
        )}
        <div ref={sentinelRef} />
        <FeedFooter loading={loading} hasMore={hasMore} count={videos.length} />
      </section>
    </Page>
  )
}
