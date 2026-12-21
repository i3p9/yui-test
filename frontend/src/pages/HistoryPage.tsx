import { useEffect, useRef, useState } from 'react'
import { clearWatchProgress, getHistory } from '../lib/api'
import { VideoGrid, FeedFooter } from '../components/VideoGrid'
import type { VideoCardData } from '../components/VideoCard'
import { Page, PageHeader, ErrorBanner, EmptyState, Input } from '../components/ui'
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
    setVideos((prev) => prev.filter((v) => v.videoId !== videoId))
    void clearWatchProgress(videoId).catch(() => {})
  }

  return (
    <Page>
      <PageHeader title="History"
        actions={<Input type="search" placeholder="Search watch history" aria-label="Search watch history"
          value={query} onChange={(e) => setQuery(e.target.value)} className="w-64" />} />
      {error ? (
        <ErrorBanner onRetry={loadVideos}>{error}</ErrorBanner>
      ) : (
        <VideoGrid videos={videos} loading={loading} onRemove={remove}
          empty={<EmptyState title={search ? 'No matches in your watch history' : 'Nothing watched yet'} />} />
      )}
      <div ref={sentinelRef} />
      <FeedFooter loading={loading} count={videos.length} />
    </Page>
  )
}
