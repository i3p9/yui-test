import { useState, useEffect, useRef, type ReactNode } from 'react';
import { plural, formatDuration, formatUploadDate } from '../utils/format';
import { useLocation, useNavigate } from 'react-router-dom';
import { searchAutocomplete, searchTranscripts, getChannelAvatarUrl, getThumbnailUrl, type TranscriptHit } from '../lib/api';
import { Snippet } from './TranscriptResults';
import { Chip } from './ui';

interface SearchResult {
  channels: Array<{ uploaderId: string; name: string; videoCount: number; thumbnailPath?: string; avatarPath?: string }>;
  videos: Array<{ videoId: string; title: string; uploader?: string; uploadDate?: string; durationSeconds?: number; thumbnailPath?: string; hasThumbnails?: boolean }>;
}

type Tab = 'all' | 'transcripts';
interface Row { key: string; to: string; heading?: string; thumb: ReactNode; title: string; meta: ReactNode }

function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

const at = (ms: number) => Math.floor(ms / 1000);

function VideoThumb({ videoId, show }: { videoId: string; show: boolean }) {
  return (
    <div className="aspect-video w-20 flex-shrink-0 bg-zinc-800 sm:w-24">
      {show && <img src={getThumbnailUrl(videoId, 'small')} alt="" loading="lazy" className="h-full w-full object-cover" />}
    </div>
  );
}

export function SearchInput() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult | null>(null);
  const [spoken, setSpoken] = useState<TranscriptHit[] | null>(null);
  const [spokenTotal, setSpokenTotal] = useState(0);
  const [tab, setTab] = useState<Tab>('all');
  const [isOpen, setIsOpen] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const navigate = useNavigate();
  const location = useLocation();
  // Results open the dropdown only after typing, not when the box is filled from the URL.
  const typed = useRef(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const debouncedQuery = useDebounce(query, 300);

  // On the results page the box shows the search, so it can be refined.
  useEffect(() => {
    typed.current = false;
    setQuery(location.pathname === '/search' ? new URLSearchParams(location.search).get('q') ?? '' : '');
    setIsOpen(false);
  }, [location.pathname, location.search]);

  // "/" jumps to search, as on YouTube.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      e.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (debouncedQuery.length < 2) {
      setResults(null);
      setSpoken(null);
      setIsOpen(false);
      return;
    }
    let current = true;
    setIsLoading(true);
    Promise.all([searchAutocomplete(debouncedQuery), searchTranscripts(debouncedQuery).catch(() => null)])
      .then(([found, transcripts]) => {
        if (!current) return;
        setResults(found);
        setSpoken(transcripts?.items.slice(0, 6) ?? []);
        setSpokenTotal(transcripts?.total ?? 0);
        if (typed.current) setIsOpen(true);
        setSelectedIndex(-1);
      })
      .catch((error) => { console.error('Search failed:', error); if (current) setResults(null); })
      .finally(() => { if (current) setIsLoading(false); });
    return () => { current = false; };
  }, [debouncedQuery]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
        setSelectedIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const spokenRow = ({ video, matches }: TranscriptHit, heading?: string): Row => ({
    key: `t${video.videoId}`, to: `/watch/${video.videoId}?t=${at(matches[0].startMs)}`, heading,
    title: video.title, thumb: <VideoThumb videoId={video.videoId} show={!!(video.hasThumbnails || video.thumbnailPath)} />,
    meta: (
      <span className="flex gap-2">
        <span className="flex-shrink-0 text-zinc-300">{formatDuration(at(matches[0].startMs))}</span>
        <span className="truncate"><Snippet text={matches[0].snippet} /></span>
      </span>
    ),
  });
  // "All" matches the results page: titles and channels, then the top things said.
  const rows: Row[] = tab === 'all'
    ? [
        ...(results?.channels ?? []).map((c, i): Row => ({
          key: `c${c.uploaderId}`, to: `/channels/${c.uploaderId}`, heading: i === 0 ? 'Channels' : undefined,
          title: c.name, meta: plural(c.videoCount, 'video'),
          thumb: (
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-800">
              {(c.avatarPath || c.thumbnailPath) && <img src={getChannelAvatarUrl(c.uploaderId)} alt="" className="h-full w-full object-cover" />}
            </div>
          ),
        })),
        ...(results?.videos ?? []).map((v, i): Row => ({
          key: `v${v.videoId}`, to: `/watch/${v.videoId}`, heading: i === 0 && (results?.channels.length || spoken?.length) ? 'Videos' : undefined,
          title: v.title, thumb: <VideoThumb videoId={v.videoId} show={!!(v.hasThumbnails || v.thumbnailPath)} />,
          meta: [v.uploader, formatUploadDate(v.uploadDate), v.durationSeconds ? formatDuration(v.durationSeconds) : null].filter(Boolean).join(' • '),
        })),
        ...(spoken ?? []).slice(0, 2).map((hit, i) => spokenRow(hit, i === 0 ? 'Said in videos' : undefined)),
      ]
    : (spoken ?? []).map((hit) => spokenRow(hit));

  const close = () => {
    setIsOpen(false);
    setSelectedIndex(-1);
    inputRef.current?.blur();
  };
  const go = (to: string) => {
    navigate(to);
    close();
  };
  const viewAll = () => {
    navigate(`/search?q=${encodeURIComponent(query)}${tab === 'transcripts' ? '&type=transcripts' : ''}`);
    close();
  };
  const switchTab = (next: Tab) => {
    setTab(next);
    setSelectedIndex(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && query.length >= 2) {
      e.preventDefault();
      if (isOpen && rows[selectedIndex]) go(rows[selectedIndex].to);
      else viewAll();
      return;
    }
    if (!isOpen) return;
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && selectedIndex >= 0) {
      e.preventDefault();
      switchTab(e.key === 'ArrowLeft' ? 'all' : 'transcripts');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(i + 1, rows.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(i - 1, -1));
    } else if (e.key === 'Escape') {
      close();
    }
  };

  // Keep keyboard-highlighted rows visible inside the scrollable results list.
  const activeKey = isOpen && rows[selectedIndex] ? rows[selectedIndex].key : null;
  useEffect(() => {
    if (activeKey) document.getElementById(`search-${activeKey}`)?.scrollIntoView({ block: 'nearest' });
  }, [activeKey]);

  const clear = () => {
    typed.current = false;
    setQuery('');
    setResults(null);
    setSpoken(null);
    setIsOpen(false);
    setSelectedIndex(-1);
    inputRef.current?.focus();
  };

  return (
    <div ref={boxRef} className="relative w-full max-w-2xl">
      <div className="flex h-10 items-center gap-2 border border-zinc-800 bg-zinc-950 px-3 transition-colors duration-150 focus-within:border-accent">
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => { typed.current = true; setQuery(e.target.value); }}
          onKeyDown={handleKeyDown}
          onFocus={() => { setIsFocused(true); if (query.length >= 2 && results) setIsOpen(true); }}
          onBlur={() => setIsFocused(false)}
          placeholder="Search"
          className="min-w-0 flex-1 bg-transparent text-base placeholder-zinc-500 outline-none sm:text-sm"
          aria-label="Search videos, channels and transcripts"
          role="combobox"
          aria-expanded={isOpen && !!results}
          aria-controls="search-results"
          aria-autocomplete="list"
          aria-activedescendant={activeKey ? `search-${activeKey}` : undefined}
        />
        {query && !isLoading && (
          <button type="button" onClick={clear} aria-label="Clear search" title="Clear"
            className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center text-zinc-400 transition-colors hover:text-white active:scale-95">
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        )}
        {!query && !isFocused && !isLoading && (
          <kbd aria-hidden="true" className="hidden flex-shrink-0 items-center border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-sans text-[11px] font-medium leading-none text-zinc-500 sm:inline-flex">
            /
          </kbd>
        )}
        {isLoading ? (
          <div className="h-5 w-5 flex-shrink-0 animate-spin rounded-full border-2 border-zinc-600 border-t-accent" />
        ) : (
          <svg className="h-5 w-5 flex-shrink-0 text-zinc-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="square" strokeLinejoin="miter" strokeWidth={3} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
        )}
      </div>

      {isOpen && results && (
        // Phones: the full screen width just under the header, so titles have room.
        <div className="yui-menu-in fixed inset-x-0 top-14 z-50 border-y border-zinc-700 bg-zinc-900 shadow-xl shadow-black/50 sm:absolute sm:inset-x-0 sm:top-full sm:mt-2 sm:border-x">
          <div className="flex gap-2 border-b border-zinc-800 p-2" role="group" aria-label="Search in">
            {([['all', 'All'], ['transcripts', 'Transcripts']] as const).map(([key, label]) => (
              <Chip key={key} size="sm" active={tab === key} onMouseDown={(e) => e.preventDefault()} onClick={() => switchTab(key)}>
                {label}
                {key === 'transcripts' && spokenTotal > 0 && <span className="ml-1.5 tabular-nums opacity-60">{spokenTotal}</span>}
              </Chip>
            ))}
          </div>

          <div id="search-results" role="listbox" aria-label="Results" className="max-h-[60vh] overflow-y-auto sm:max-h-96">
            {rows.map((row, i) => (
              <div key={row.key}>
                {row.heading && <div className="px-4 pb-1 pt-3 text-xs font-medium text-zinc-500">{row.heading}</div>}
                <button
                  type="button"
                  id={`search-${row.key}`}
                  role="option"
                  aria-selected={selectedIndex === i}
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => go(row.to)}
                  onMouseEnter={() => setSelectedIndex(i)}
                  className={`flex w-full items-center gap-3 px-4 py-2 text-left ${selectedIndex === i ? 'bg-zinc-800' : ''}`}
                >
                  {row.thumb}
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 text-sm font-medium sm:truncate">{row.title}</div>
                    <div className="truncate text-xs tabular-nums text-zinc-400">{row.meta}</div>
                  </div>
                </button>
              </div>
            ))}
            {rows.length === 0 && (
              <div className="px-4 py-6 text-center text-sm text-zinc-400">
                {tab === 'transcripts' ? 'No transcripts mention this' : 'No results'}
              </div>
            )}
          </div>

          {rows.length > 0 && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={viewAll}
              className="w-full border-t border-zinc-800 px-4 py-3 text-center text-sm font-medium text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white"
            >
              View all results
            </button>
          )}
        </div>
      )}
    </div>
  );
}
