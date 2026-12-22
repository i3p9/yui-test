import { useEffect, useRef, useState } from 'react'
import { clearWatchProgress, getHistory } from '../lib/api'
import { VideoGrid, FeedFooter } from '../components/VideoGrid'
import type { VideoCardData } from '../components/VideoCard'
import { Page, PageHeader, ErrorBanner, EmptyState, Input, Toast } from '../components/ui'
import { useInfiniteScroll } from '../hooks/useInfiniteScroll'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

// Videos watched or started, last watched first.
export function HistoryPage() {
  useDocumentTitle('History')
  const [videos, setVideos] = useState<VideoCardData[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const request = useRef(0)

  // Removal waits 5 seconds before deleting so it can be undone, matching Continue watching.
  const [removed, setRemoved] = useState<{ item: VideoCardData; index: number } | null>(null)
  const removeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const commitRemove = useRef<() => void>(() => {})

  useEffect(() => {
    const t = setTimeout(() => { setSearch(query.trim()); setPage(1) }, 300)
    return () => clearTimeout(t)
  }, [query])

  const loadVideos = async () => {
    const id = ++request.current
    try {
      setLoading(true)
      setError(null)
      const response = await getHistory({ page, limit: 40, q: search })
      if (id !== request.current) return
      setVideos((prev) => (page === 1 ? response.videos : [...prev, ...response.videos]))
      setHasMore(page < response.pagination.pages)
    } catch (err) {
      if (id === request.current) setError(err instanceof Error ? err.message : 'Failed to load history')
    } finally {
      if (id === request.current) setLoading(false)
    }
  }
  useEffect(() => { loadVideos() }, [page, search])

  const sentinelRef = useInfiniteScroll(() => setPage((p) => p + 1), !loading && hasMore)

  const remove = (videoId: string) => {
    commitRemove.current()
    const index = videos.findIndex((v) => v.videoId === videoId)
    if (index === -1) return
    const item = videos[index]
    setVideos((prev) => prev.filter((v) => v.videoId !== videoId))
    setRemoved({ item, index })
    commitRemove.current = () => {
      clearTimeout(removeTimer.current)
      commitRemove.current = () => {}
      setRemoved(null)
      void clearWatchProgress(item.videoId).catch(() => {})
    }
    removeTimer.current = setTimeout(() => commitRemove.current(), 5000)
  }

  const undoRemove = () => {
    if (!removed) return
    clearTimeout(removeTimer.current)
    commitRemove.current = () => {}
    setVideos((prev) => [...prev.slice(0, removed.index), removed.item, ...prev.slice(removed.index)])
    setRemoved(null)
  }

  useEffect(() => () => commitRemove.current(), [])

  return (
    <Page>
      <PageHeader title="History"
        actions={<Input type="search" placeholder="Search watch history" aria-label="Search watch history"
          value={query} onChange={(e) => setQuery(e.target.value)} className="w-full sm:w-64" />} />
      {error ? (
        <ErrorBanner onRetry={loadVideos}>{error}</ErrorBanner>
      ) : (
        <VideoGrid videos={videos} loading={loading} refreshing={loading && page === 1 && videos.length > 0} onRemove={remove}
          empty={<EmptyState title={search ? 'No matches in your watch history' : 'Nothing watched yet'} />} />
      )}
      {removed && <Toast action={{ label: 'Undo', onClick: undoRemove }}>Removed from watch history</Toast>}
      <div ref={sentinelRef} />
      <FeedFooter loading={loading && page > 1} count={videos.length} />
    </Page>
  )
}
