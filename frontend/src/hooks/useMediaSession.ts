import { useEffect, useRef, type RefObject } from 'react'

interface Options {
  title?: string
  artist?: string | null
  artwork?: string
  onPrev?: () => void
  onNext?: () => void
}

/**
 * Lock screen / notification controls for the video inside `box`. Media events
 * are caught in the capture phase, since Plyr swaps in its own <video> element.
 */
export function useMediaSession(box: RefObject<HTMLElement | null>, opts: Options) {
  const latest = useRef(opts)
  latest.current = opts
  const { title, artist, artwork, onPrev, onNext } = opts
  const hasPrev = !!onPrev
  const hasNext = !!onNext

  useEffect(() => {
    const el = box.current
    if (!('mediaSession' in navigator) || !el || !title) return
    const ms = navigator.mediaSession
    const media = () => el.querySelector('video')
    // Plyr writes its own (empty) metadata when it builds, so set ours again on load and play.
    const setMeta = () => {
      ms.metadata = new MediaMetadata({
        title,
        artist: artist ?? '',
        artwork: artwork ? [{ src: new URL(artwork, location.href).href }] : [],
      })
    }
    const setPosition = () => {
      const v = media()
      if (v && Number.isFinite(v.duration) && v.duration > 0) {
        ms.setPositionState({ duration: v.duration, playbackRate: v.playbackRate, position: Math.min(v.currentTime, v.duration) })
      }
    }
    const seekBy = (s: number) => {
      const v = media()
      if (v) v.currentTime = Math.max(0, Math.min(v.currentTime + s, v.duration || Infinity))
    }
    const actions: [MediaSessionAction, MediaSessionActionHandler | null][] = [
      ['play', () => void media()?.play().catch(() => {})],
      ['pause', () => media()?.pause()],
      ['seekbackward', (d) => seekBy(-(d.seekOffset || 10))],
      ['seekforward', (d) => seekBy(d.seekOffset || 10)],
      ['seekto', (d) => { const v = media(); if (v && d.seekTime != null) v.currentTime = d.seekTime }],
      ['previoustrack', hasPrev ? () => latest.current.onPrev?.() : null],
      ['nexttrack', hasNext ? () => latest.current.onNext?.() : null],
    ]
    for (const [action, fn] of actions) {
      try { ms.setActionHandler(action, fn) } catch { /* action not supported */ }
    }
    const events: [string, () => void][] = [
      ['loadedmetadata', () => { setMeta(); setPosition() }],
      ['play', setMeta],
      ['playing', () => { ms.playbackState = 'playing'; setPosition() }],
      ['pause', () => { ms.playbackState = 'paused'; setPosition() }],
      ['seeked', setPosition],
      ['ratechange', setPosition],
    ]
    setMeta()
    events.forEach(([type, fn]) => el.addEventListener(type, fn, true))
    return () => {
      events.forEach(([type, fn]) => el.removeEventListener(type, fn, true))
      for (const [action] of actions) {
        try { ms.setActionHandler(action, null) } catch { /* action not supported */ }
      }
      ms.metadata = null
    }
  }, [box, title, artist, artwork, hasPrev, hasNext])
}
