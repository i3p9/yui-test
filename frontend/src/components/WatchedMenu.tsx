import { useEffect, useRef, useState } from 'react'
import { clearWatchProgress, getWatchProgress, markWatched } from '../lib/api'
import { Menu, Toast } from './ui'

/** "⋯" on the watch page with Mark as watched / unwatched and an Undo toast. */
export function WatchedMenu({ videoId }: { videoId: string }) {
  const [watched, setWatched] = useState(false)
  const [notice, setNotice] = useState<boolean | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    setWatched(false)
    setNotice(null)
    clearTimeout(timer.current)
    let live = true
    getWatchProgress(videoId).then((r) => { if (live) setWatched(!!r.progress?.completed) }).catch(() => {})
    return () => { live = false }
  }, [videoId])

  useEffect(() => () => clearTimeout(timer.current), [])

  const apply = (next: boolean, showToast: boolean) => {
    setWatched(next)
    void (next ? markWatched(videoId) : clearWatchProgress(videoId)).catch(() => setWatched(!next))
    clearTimeout(timer.current)
    if (showToast) {
      setNotice(next)
      timer.current = setTimeout(() => setNotice(null), 4000)
    } else {
      setNotice(null)
    }
  }

  return (
    <>
      <Menu label="More actions" buttonClassName="h-9 w-9"
        items={[{ label: watched ? 'Mark as unwatched' : 'Mark as watched', onSelect: () => apply(!watched, true) }]} />
      {notice !== null && (
        <Toast action={{ label: 'Undo', onClick: () => apply(!notice, false) }}>
          {notice ? 'Marked as watched' : 'Marked as unwatched'}
        </Toast>
      )}
    </>
  )
}
