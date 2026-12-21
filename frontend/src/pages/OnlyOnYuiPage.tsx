import { useEffect, useState } from 'react'
import { getLatestVideos } from '../lib/api'
import { VideoGrid, FeedFooter } from '../components/VideoGrid'
import type { VideoCardData } from '../components/VideoCard'
import { Page, PageHeader, ErrorBanner, EmptyState } from '../components/ui'
import { useInfiniteScroll } from '../hooks/useInfiniteScroll'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

// Videos YouTube no longer has (or whose channel is gone), newest first.
export function OnlyOnYuiPage() {
  useDocumentTitle('Only on yui')
  const [videos, setVideos] = useState<VideoCardData[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)

  const loadVideos = async () => {
    try {
      setLoading(true)
      setError(null)
      const response = await getLatestVideos({ page, limit: 40, gone: true })
      setVideos((prev) => (page === 1 ? response.videos : [...prev, ...response.videos]))
      setHasMore(page < response.pagination.pages)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load videos')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { loadVideos() }, [page])

  const sentinelRef = useInfiniteScroll(() => setPage((p) => p + 1), !loading && hasMore)

  return (
    <Page>
      <PageHeader title="Only on yui" />
      {error ? (
        <ErrorBanner onRetry={loadVideos}>{error}</ErrorBanner>
      ) : (
        <VideoGrid videos={videos} loading={loading} empty={<EmptyState title="Nothing here is gone from YouTube" />} />
      )}
      <div ref={sentinelRef} />
      <FeedFooter loading={loading} count={videos.length} />
    </Page>
  )
}
