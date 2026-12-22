import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { searchFull, searchTranscripts, type TranscriptHit } from "../lib/api";
import { TranscriptResults } from "../components/TranscriptResults";
import { VideoGrid, gridClass } from "../components/VideoGrid";
import { VideoCardSkeleton } from "../components/VideoCard";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { ChannelCard, ChannelCardSkeleton } from "../components/ChannelCard";
import { Page, PageHeader, ErrorBanner, EmptyState, Button, Chip, ChipRow } from "../components/ui";

const SearchIcon = () => (
	<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
		<path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
	</svg>
);

const subheading = "mb-3 text-lg font-semibold";

interface SearchResults {
	query: string;
	results: {
		channels: {
			items: Array<{
				uploaderId: string;
				name: string;
				videoCount: number;
				thumbnailPath?: string;
				avatarPath?: string;
				lastUploadDate?: string;
			}>;
			total: number;
		};
		videos: {
			items: Array<{
				videoId: string;
				title: string;
				uploader: string | null;
				uploaderId?: string | null;
				uploadDate: string | null;
				durationSeconds: number | null;
				thumbnailPath: string | null;
				hasThumbnails: boolean | null;
				thumbnailSource?: string | null;
				description?: string;
			}>;
			total: number;
			pagination: {
				page: number;
				limit: number;
				pages: number;
			};
		};
	};
	totalResults: number;
}

export function SearchPage() {
	const [searchParams, setSearchParams] = useSearchParams();
	const [results, setResults] = useState<SearchResults | null>(null);
	const [spoken, setSpoken] = useState<{ items: TranscriptHit[]; total: number; pagination: { page: number; pages: number } } | null>(null);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const request = useRef(0);

	const query = searchParams.get("q") || "";
	const type =
		(searchParams.get("type") as "all" | "videos" | "channels" | "transcripts") ||
		"all";
	const page = parseInt(searchParams.get("page") || "1");
	const limit = 20;
	useDocumentTitle(query ? `Search: ${query}` : "Search");

	useEffect(() => {
		const performSearch = async () => {
			if (!query || query.length < 2) {
				setResults(null);
				setSpoken(null);
				return;
			}

			const id = ++request.current;
			setLoading(true);
			setError(null);

			try {
				// Both run every time so each tab can show its count.
				const onTranscripts = type === "transcripts";
				const [searchResults, transcriptResults] = await Promise.all([
					searchFull(query, { type: onTranscripts ? "all" : type, page: onTranscripts ? 1 : page, limit }),
					searchTranscripts(query, onTranscripts ? page : 1),
				]);
				if (id !== request.current) return;
				setResults(searchResults);
				setSpoken(transcriptResults);
			} catch (err) {
				if (id !== request.current) return;
				setError(
					err instanceof Error ? err.message : "Search failed"
				);
				setResults(null);
			} finally {
				if (id === request.current) setLoading(false);
			}
		};

		performSearch();
	}, [query, type, page]);

	const updateSearchParams = (
		newParams: Record<string, string | number>
	) => {
		const newSearchParams = new URLSearchParams(searchParams);

		Object.entries(newParams).forEach(([key, value]) => {
			if (value) {
				newSearchParams.set(key, String(value));
			} else {
				newSearchParams.delete(key);
			}
		});

		setSearchParams(newSearchParams);
	};

	const handleTypeChange = (
		newType: "all" | "videos" | "channels" | "transcripts"
	) => {
		updateSearchParams({ type: newType, page: 1 });
	};

	const handlePageChange = (newPage: number) => {
		updateSearchParams({ page: newPage });
	};

	if (!query || query.length < 2) {
		return (
			<Page>
				<EmptyState
					icon={<SearchIcon />}
					title={query ? "Query too short" : "Search your library"}
				>
					{query ? "Enter at least 2 characters." : null}
				</EmptyState>
			</Page>
		);
	}

	const tabs = [
		{ key: "all", label: "All", count: results && spoken ? results.totalResults + spoken.total : undefined },
		{ key: "channels", label: "Channels", count: results?.results.channels.total },
		{ key: "videos", label: "Videos", count: results?.results.videos.total },
		{ key: "transcripts", label: "Transcripts", count: spoken?.total },
	] as const;
	const pagination = type === "transcripts" ? spoken?.pagination : results?.results.videos.pagination;
	const pager = pagination && pagination.pages > 1 && (
		<div className='mt-6 flex items-center justify-center gap-3'>
			<Button size='sm' onClick={() => handlePageChange(page - 1)} disabled={page <= 1}>Prev</Button>
			<span className='tabular-nums text-xs text-zinc-400'>{pagination.page} / {pagination.pages}</span>
			<Button size='sm' onClick={() => handlePageChange(page + 1)} disabled={page >= pagination.pages}>Next</Button>
		</div>
	);

	return (
		<Page>
			<PageHeader title={<span className='normal-case'>&ldquo;{query}&rdquo;</span>} />
			<ChipRow label='Search in' className='mb-6'>
				{tabs.map((t) => (
					<Chip key={t.key} active={type === t.key} onClick={() => handleTypeChange(t.key)}>
						{t.label}
						{t.count !== undefined && <span className='ml-1.5 tabular-nums opacity-60'>{t.count}</span>}
					</Chip>
				))}
			</ChipRow>

			{loading && (
				<div aria-busy="true" aria-label="Searching">
					{type === "channels" ? (
						<div className='grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'>
							{Array.from({ length: 8 }, (_, i) => <ChannelCardSkeleton key={i} />)}
						</div>
					) : type === "transcripts" ? (
						<div className='space-y-6'>
							{Array.from({ length: 4 }, (_, i) => (
								<div key={i} className='grid grid-cols-[8rem_minmax(0,1fr)] gap-x-3 sm:grid-cols-[16rem_minmax(0,1fr)]'>
									<div className='aspect-video animate-pulse bg-zinc-900' />
									<div className='space-y-2 pt-1'>
										<div className='h-4 w-3/4 animate-pulse bg-zinc-900' />
										<div className='h-3 w-1/3 animate-pulse bg-zinc-900' />
										<div className='h-3 w-full animate-pulse bg-zinc-900' />
									</div>
								</div>
							))}
						</div>
					) : (
						<div className={gridClass}>{Array.from({ length: 8 }, (_, i) => <VideoCardSkeleton key={i} />)}</div>
					)}
				</div>
			)}
			{error && <ErrorBanner>{error}</ErrorBanner>}

			{results && !loading && (
				<div className='space-y-8'>
					{(type === "all" || type === "channels") &&
						results.results.channels.items.length > 0 && (
							<section>
								<h2 className={subheading}>Channels</h2>
								<div className='grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'>
									{results.results.channels.items.map((channel) => (
										<ChannelCard key={channel.uploaderId} channel={channel} />
									))}
								</div>
							</section>
						)}

					{(type === "all" || type === "videos") &&
						results.results.videos.items.length > 0 && (
							<section>
								<h2 className={subheading}>Videos</h2>
								<VideoGrid videos={results.results.videos.items} />
								{pager}
							</section>
						)}

					{type === "all" && spoken && spoken.items.length > 0 && (
						<section>
							<h2 className={subheading}>Said in videos</h2>
							<TranscriptResults items={spoken.items.slice(0, 3)} />
							{spoken.total > 3 && (
								<Button size='sm' className='mt-4' onClick={() => handleTypeChange("transcripts")}>
									See all {spoken.total}
								</Button>
							)}
						</section>
					)}

					{type === "transcripts" && spoken && (
						spoken.items.length > 0
							? <section><TranscriptResults items={spoken.items} />{pager}</section>
							: <EmptyState icon={<SearchIcon />} title='No transcripts mention this' />
					)}

					{type !== "transcripts" && results.totalResults === 0 && !(type === "all" && spoken?.total) && (
						<EmptyState icon={<SearchIcon />} title='No results' />
					)}
				</div>
			)}
		</Page>
	);
}

export default SearchPage;
