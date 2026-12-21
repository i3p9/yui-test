import { useEffect, useState } from 'react'
import { clearWatchProgress, getWatchProgress, markWatched } from '../lib/api'
import { Menu } from './ui'

/** "⋯" on the watch page with Mark as watched / unwatched. */
export function WatchedMenu({ videoId }: { videoId: string }) {
  const [watched, setWatched] = useState(false)
  useEffect(() => {
    setWatched(false)
    getWatchProgress(videoId).then((r) => setWatched(!!r.progress?.completed)).catch(() => {})
  }, [videoId])
  const toggle = () => {
    setWatched(!watched)
    void (watched ? clearWatchProgress(videoId) : markWatched(videoId)).catch(() => setWatched(watched))
  }
  return <Menu label="More actions" buttonClassName="h-9 w-9"
    items={[{ label: watched ? 'Mark as unwatched' : 'Mark as watched', onSelect: toggle }]} />
}
