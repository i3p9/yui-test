import { formatDuration } from '../utils/format'

type Chapter = { start: number; title: string }

// Plyr writes marker labels into its tooltip as HTML.
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** Plyr options with the chapters as marks on the seek bar. */
export const withChapterMarks = <T extends object>(options: T, chapters?: Chapter[]) =>
  chapters?.length ? { ...options, markers: { enabled: true, points: chapters.map((c) => ({ time: c.start, label: escape(c.title) })) } } : options

/** The video's chapters, like YouTube's list under the description. Hidden when there are none. */
export function Chapters({ chapters, activeIndex = -1, onSeek }: { chapters?: Chapter[]; activeIndex?: number; onSeek: (seconds: number) => void }) {
  if (!chapters?.length) return null
  const current = activeIndex >= 0 ? chapters[activeIndex] : null
  return (
    <section aria-labelledby="chapters-heading" className="mt-4">
      <div className="flex items-baseline gap-2">
        <h2 id="chapters-heading" className="flex-shrink-0 text-base font-semibold">Chapters</h2>
        {current && <span className="truncate text-sm text-zinc-400">· {current.title}</span>}
      </div>
      <ol className="mt-2 -mx-2">
        {chapters.map((c, i) => {
          const active = i === activeIndex
          return (
            <li key={c.start}>
              <button type="button" onClick={() => onSeek(c.start)} aria-current={active ? 'true' : undefined}
                className={`flex w-full items-baseline gap-3 px-2 py-1.5 text-left text-sm transition-colors duration-150 ${
                  active ? 'bg-zinc-900 text-white' : 'hover:bg-zinc-900'
                }`}>
                <span className={`w-14 flex-shrink-0 font-medium tabular-nums ${active ? 'text-accent' : 'text-white'}`}>
                  {formatDuration(c.start)}
                </span>
                <span className={`min-w-0 ${active ? 'font-medium text-white' : 'text-zinc-300'}`}>{c.title}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
