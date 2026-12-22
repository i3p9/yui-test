import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { clearWatchProgress, getChannelVideos, getChannels, getContinueWatching, getLatestVideos } from '../lib/api'
import { VideoGrid, FeedFooter } from '../components/VideoGrid'
import { VideoCard, type VideoCardData } from '../components/VideoCard'
import { useInfiniteScroll } from '../hooks/useInfiniteScroll'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { Page, ErrorBanner, Chip, ChipRow, ScrollShelf, Toast } from '../components/ui'
import { Welcome } from '../components/Welcome'
import type { Channel } from '../types'

const heading = 'mb-3 text-lg font-semibold'
// Channel chips on Home: the most recently active few; the rest are a click away on Channels.
const CHIP_LIMIT = 12

export function HomePage() {
  useDocumentTitle(null)
  const [params, setParams] = useSearchParams()
  const channelId = params.get('channel')
  const [channels, setChannels] = useState<Channel[]>([])
  const [resume, setResume] = useState<{ video: VideoCardData; percent: number }[]>([])
  const [videos, setVideos] = useState<VideoCardData[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feed, setFeed] = useState<{ channelId: string | null; page: number }>({ channelId, page: 1 })
  const [hasMore, setHasMore] = useState(false)
  const request = useRef(0)

  const loadChannels = () => {
    getChannels()
      .then((r) => setChannels([...r.channels].sort((a, b) => (b.lastUploadDate ?? '').localeCompare(a.lastUploadDate ?? ''))))
      .catch(() => {})
    getContinueWatching(12).then((r) => setResume(r.items)).catch(() => {})
  }
  useEffect(loadChannels, [])

  // Switching the channel filter starts at page 1 while keeping the current grid calmly dimmed until results arrive.
  useEffect(() => {
    setFeed((f) => (f.channelId === channelId ? f : { channelId, page: 1 }))
  }, [channelId])

  const loadVideos = async (target = feed) => {
    const id = ++request.current // ignore responses from an older filter/page
    try {
      setLoading(true)
      setError(null)
      const response = target.channelId
        ? await getChannelVideos(target.channelId, { page: target.page, limit: 40, sort: 'uploadDate' })
        : await getLatestVideos({ page: target.page, limit: 40 })
      if (id !== request.current) return
      setVideos((prev) => (target.page === 1 ? response.videos : [...prev, ...response.videos]))
      setHasMore(target.page < response.pagination.pages)
    } catch (err) {
      if (id === request.current) setError(err instanceof Error ? err.message : 'Failed to load videos')
    } finally {
      if (id === request.current) setLoading(false)
    }
  }
  useEffect(() => { void loadVideos(feed) }, [feed])

  const sentinelRef = useInfiniteScroll(() => setFeed((f) => ({ ...f, page: f.page + 1 })), !loading && hasMore)
  const selectChannel = (id: string | null) => setParams(id ? { channel: id } : {}, { replace: false })
  const selected = channels.find((c) => c.uploaderId === channelId)
  const chipChannels = channels.filter((c, i) => i < CHIP_LIMIT || c.uploaderId === channelId)

  // Removing from Continue watching waits a few seconds so it can be undone.
  const [removed, setRemoved] = useState<{ item: { video: VideoCardData; percent: number }; index: number } | null>(null)
  const removeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const commitRemove = useRef<() => void>(() => {})
  const remove = (index: number) => {
    commitRemove.current()
    const item = resume[index]
    setResume((r) => r.filter((_, i) => i !== index))
    setRemoved({ item, index })
    commitRemove.current = () => {
      clearTimeout(removeTimer.current)
      commitRemove.current = () => {}
      setRemoved(null)
      void clearWatchProgress(item.video.videoId).catch(() => {})
    }
    removeTimer.current = setTimeout(() => commitRemove.current(), 5000)
  }
  const undoRemove = () => {
    if (!removed) return
    clearTimeout(removeTimer.current)
    commitRemove.current = () => {}
    setResume((r) => [...r.slice(0, removed.index), removed.item, ...r.slice(removed.index)])
    setRemoved(null)
  }
  // Leaving the page keeps the removal.
  useEffect(() => () => commitRemove.current(), [])

  if (!channelId && !loading && !error && videos.length === 0) {
    return <Page><Welcome onReady={() => { loadChannels(); void loadVideos() }} /></Page>
  }

  return (
    <Page>
      <h1 className="sr-only">Home</h1>
      {channels.length > 1 && (
        <ChipRow label="Filter by channel" className="mb-5">
          <Chip active={!channelId} onClick={() => selectChannel(null)}>All</Chip>
          {chipChannels.map((c) => (
            <Chip key={c.uploaderId} active={c.uploaderId === channelId} onClick={() => selectChannel(c.uploaderId)}>{c.name}</Chip>
          ))}
          {channels.length > chipChannels.length && (
            <Link to="/channels" className="flex h-8 flex-shrink-0 items-center whitespace-nowrap px-3 text-sm font-medium text-zinc-300 hover:text-white">
              All channels
            </Link>
          )}
        </ChipRow>
      )}

      {!channelId && resume.length > 0 && (
        <section className="mb-8" aria-labelledby="resume-title">
          <h2 id="resume-title" className={heading}>Continue watching</h2>
          <ScrollShelf label="Continue watching">
            {resume.map(({ video, percent }, index) => (
              <div key={video.videoId} className="group/resume relative w-64 flex-shrink-0 md:w-72">
                <VideoCard video={video} progress={percent} />
                <button type="button" aria-label={`Remove “${video.title}” from Continue watching`} title="Remove"
                  onClick={() => remove(index)}
                  className="absolute right-0 top-0 flex h-10 w-10 items-center justify-center bg-[#000]/75 text-[#fff] transition duration-150 hover:bg-[#000] active:scale-95 md:opacity-0 md:group-hover/resume:opacity-100 md:focus-visible:opacity-100">
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </div>
            ))}
          </ScrollShelf>
        </section>
      )}

      {removed && <Toast action={{ label: 'Undo', onClick: undoRemove }}>Removed from Continue watching</Toast>}

      <section aria-labelledby="latest-title">
        <h2 id="latest-title" className={heading}>{selected ? selected.name : 'Latest'}</h2>
        {error ? (
          <ErrorBanner onRetry={() => loadVideos(feed)}>{error}</ErrorBanner>
        ) : (
          <VideoGrid videos={videos} loading={loading} refreshing={loading && feed.page === 1 && videos.length > 0} hideChannel={!!channelId} />
        )}
        <div ref={sentinelRef} />
        <FeedFooter loading={loading && feed.page > 1} count={videos.length} />
      </section>
    </Page>
  )
}
