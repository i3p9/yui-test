import { useEffect, useMemo, useState, useRef } from "react";
import { LinkedText } from "../components/LinkedText";
import { Comments } from "../components/Comments";
import { Chapters, withChapterMarks } from "../components/Chapters";
import { useParams, useSearchParams, useNavigate, Link } from "react-router-dom";
import Plyr from "plyr-react";
import "plyr-react/plyr.css";
import {
	getVideo,
	getStreamUrl,
	getSubtitleUrl,
	getTranscriptCaptionsUrl,
	getRelatedVideos,
	getVideoNavigation,
	updateWatchProgress,
	getWatchProgress,
	getProgressFor,
	markWatched,
	clearWatchProgress,
	getThumbnailUrl,
	getPreviewsUrl,
} from "../lib/api";
import { EmptyState, Button, FadeImg, Menu, Toast, buttonClass } from "../components/ui";
import type { VideoDetails } from "../types";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useMediaSession } from "../hooks/useMediaSession";
import { useSponsorSkip } from "../hooks/useSponsorSkip";
import { ChannelAvatar } from "../components/ChannelCard";
import { WatchedMenu } from "../components/WatchedMenu";
import { formatDuration, formatFullDate, formatUploadDate } from "../utils/format";

interface Video {
	videoId: string;
	title: string;
	uploader: string | null;
	uploadDate: string | null;
	durationSeconds: number | null;
	description: string | null;
	uploaderId: string | null;
	thumbnailPath: string | null;
	videoPath?: string | null;
	hasThumbnails?: boolean | null;
	thumbnailSource?: string | null;
}

// Types the browser can be told up front. Anything else (e.g. .mkv) is left
// untyped so the browser sniffs the stream instead of rejecting the source.
const SOURCE_TYPES: Record<string, string> = {
	mp4: "video/mp4",
	m4v: "video/mp4",
	webm: "video/webm",
	mov: "video/quicktime",
};

const PLYR_OPTIONS = {
	controls: [
		"play-large",
		"play",
		"progress",
		"current-time",
		"duration",
		"mute",
		"volume",
		"captions",
		"settings",
		"fullscreen",
	],
	captions: { active: false, language: "auto" },
	keyboard: { focused: true, global: true },
	autoplay: true,
};

const pulse = "bg-zinc-800 animate-pulse";

/** "en" → "English"; anything unrecognised stays as it is. */
function languageName(code: string | null): string {
	if (!code) return "Captions";
	try { return new Intl.DisplayNames(undefined, { type: "language" }).of(code) ?? code; } catch { return code; }
}

export function WatchPage() {
	const { videoId } = useParams<{ videoId: string }>();
	// ?t=seconds, e.g. from a transcript search result
	const [searchParams] = useSearchParams();
	const startParam = searchParams.get("t");
	const playerRef = useRef<any>(null);
	// Where to start: an explicit ?t= (always honoured) or saved progress (skipped near the ends).
	const startAt = useRef<{ at: number; explicit: boolean } | null>(null);
	const lastSaved = useRef(0);

	const [video, setVideo] = useState<VideoDetails | null>(null);
	const [relatedVideos, setRelatedVideos] = useState<Video[]>([]);
	const [relatedProgress, setRelatedProgress] = useState<Record<string, number>>({});
	const [sidebarNotice, setSidebarNotice] = useState<{ videoId: string; prev: number; watched: boolean } | null>(null);
	const sidebarTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const [prevVideo, setPrevVideo] = useState<Video | null>(null);
	const [nextVideo, setNextVideo] = useState<Video | null>(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [showFullDescription, setShowFullDescription] =
		useState(false);
	const [activeChapter, setActiveChapter] = useState(-1);
	const activeChapterRef = useRef(-1);
	const chaptersRef = useRef(video?.chapters);
	chaptersRef.current = video?.chapters;
	const videoReq = useRef(0);
	const relatedReq = useRef(0);
	const navReq = useRef(0);

	useEffect(() => () => clearTimeout(sidebarTimer.current), []);

	useEffect(() => {
		if (videoId) {
			// Pause the outgoing video right away, but keep the page in place until the next video loads.
			playerRef.current?.plyr?.pause?.();
			startAt.current = null;
			setError(null);
			setLoading(true);
			setShowFullDescription(false);
			activeChapterRef.current = -1;
			setActiveChapter(-1);
			loadVideo();
			loadRelated();
			loadNavigation();
		}
	}, [videoId]);

	const loadVideo = async () => {
		if (!videoId) return;
		const id = ++videoReq.current;

		try {
			setLoading(true);
			setError(null);
			// Fetch saved progress first: the player is only created once `video`
			// is set, so the position is ready when its metadata loads.
			const [data, progressData] = await Promise.all([
				getVideo(videoId),
				getWatchProgress(videoId).catch(() => ({ progress: null })),
			]);
			if (id !== videoReq.current) return;
			const saved = progressData.progress;
			startAt.current = startParam !== null ? { at: Math.max(0, Number(startParam) || 0), explicit: true }
				: saved && !saved.completed ? { at: saved.positionSeconds, explicit: false } : null;
			setVideo(data);
		} catch (err) {
			if (id !== videoReq.current) return;
			setVideo(null);
			setError(
				err instanceof Error ? err.message : "Failed to load video"
			);
		} finally {
			if (id === videoReq.current) setLoading(false);
		}
	};

	const loadRelated = async () => {
		if (!videoId) return;
		const id = ++relatedReq.current;
		try {
			const data = await getRelatedVideos(videoId, 20);
			if (id !== relatedReq.current) return;
			setRelatedVideos(data.videos);
			const ids = data.videos.map((v) => v.videoId);
			if (ids.length) {
				getProgressFor(ids)
					.then((r) => {
						if (id !== relatedReq.current) return;
						setRelatedProgress(Object.fromEntries(ids.map((vid) => [vid, r.progress[vid] ?? 0])));
					})
					.catch(() => {});
			} else {
				setRelatedProgress({});
			}
		} catch (err) {
			console.error("Failed to load related videos:", err);
		}
	};

	const loadNavigation = async () => {
		if (!videoId) return;
		const id = ++navReq.current;
		try {
			const data = await getVideoNavigation(videoId);
			if (id !== navReq.current) return;
			setPrevVideo(data.prev);
			setNextVideo(data.next);
		} catch (err) {
			console.error("Failed to load navigation:", err);
		}
	};

	const toggleRelatedWatched = (targetId: string, nextWatched: boolean) => {
		const prev = relatedProgress[targetId] ?? 0;
		setRelatedProgress((p) => ({ ...p, [targetId]: nextWatched ? 100 : 0 }));
		void (nextWatched ? markWatched(targetId) : clearWatchProgress(targetId)).catch(() => {});
		clearTimeout(sidebarTimer.current);
		setSidebarNotice({ videoId: targetId, prev, watched: nextWatched });
		sidebarTimer.current = setTimeout(() => setSidebarNotice(null), 4000);
	};

	const undoSidebarNotice = () => {
		if (!sidebarNotice) return;
		clearTimeout(sidebarTimer.current);
		const { videoId: targetId, prev, watched } = sidebarNotice;
		setRelatedProgress((p) => ({ ...p, [targetId]: prev }));
		setSidebarNotice(null);
		void (watched ? clearWatchProgress(targetId) : markWatched(targetId)).catch(() => {});
	};

	const saveProgress = async () => {
		const id = video?.videoId;
		if (!id || !playerRef.current?.plyr) return;
		const player = playerRef.current.plyr;
		try {
			await updateWatchProgress(
				id,
				Math.floor(player.currentTime),
				Math.floor(player.duration || 0)
			);
		} catch (err) {
			console.error("Failed to save progress:", err);
		}
	};

	// timeupdate fires several times a second; save at most every 5 seconds.
	const handleTimeUpdate = () => {
		const now = Date.now();
		if (now - lastSaved.current < 5000) return;
		lastSaved.current = now;
		saveProgress();
	};

	// Some browsers (Safari especially) ignore a seek made as soon as metadata loads, so
	// this runs again on canplay and playing until the position has actually taken.
	const applyStart = () => {
		const player = playerRef.current?.plyr;
		const start = startAt.current;
		if (!player || !start) return;
		if (!start.explicit && !(start.at > 5 && start.at < (player.duration || Infinity) - 10)) startAt.current = null;
		else if (Math.abs(player.currentTime - start.at) < 2) startAt.current = null;
		else player.currentTime = start.at;
	};

	// plyr-react rebuilds the player whenever `source` changes identity, so it
	// must stay the same object across re-renders (e.g. expanding the description).
	const loadedId = video?.videoId;
	const videoPath = video?.videoPath;
	const subtitles = video?.subtitles;
	const transcript = video?.transcript;
	const source = useMemo(() => {
		if (!loadedId) return null;
		const type = SOURCE_TYPES[videoPath?.split(".").pop()?.toLowerCase() ?? ""];
		return {
			type: "video" as const,
			sources: [{ src: getStreamUrl(loadedId), ...(type && { type }) }],
			tracks: [
				...(subtitles ?? []).filter((s) => s.kind === "vtt" || s.kind === "srt").map((s) => ({
					kind: "captions" as const,
					label: languageName(s.language),
					srclang: s.language || "und",
					src: getSubtitleUrl(s.id),
				})),
				// Captions yui fetched from YouTube itself (only when there's no subtitle file).
				...(transcript && transcript.source !== "subtitle" && transcript.source !== "none" ? [{
					kind: "captions" as const,
					label: `${languageName(transcript.language?.replace(/-orig$/, "") ?? "en")} (auto)`,
					srclang: transcript.language?.replace(/-orig$/, "") || "en",
					src: getTranscriptCaptionsUrl(loadedId),
				}] : []),
			],
		};
	}, [loadedId, videoPath, subtitles, transcript]);
	const chapters = video?.chapters;
	const previews = video?.previews ? video.videoId : undefined;
	const options = useMemo(() => ({
		...withChapterMarks(PLYR_OPTIONS, chapters),
		...(previews && { previewThumbnails: { enabled: true, src: getPreviewsUrl(previews) } }),
	}), [chapters, previews]);

	// Update the highlighted chapter only when playback crosses a chapter boundary.
	const syncChapter = () => {
		const list = chaptersRef.current;
		const p = playerRef.current?.plyr;
		if (!list?.length || !p) return;
		const t = p.currentTime;
		let idx = -1;
		for (let i = list.length - 1; i >= 0; i--) {
			if (t >= list[i].start - 0.25) { idx = i; break; }
		}
		if (idx !== activeChapterRef.current) {
			activeChapterRef.current = idx;
			setActiveChapter(idx);
		}
	};

	// Plyr swaps in its own <video> element when it loads a source, so React's
	// media props never fire. Media events don't bubble, but they do pass through
	// ancestors in the capture phase, so listen on the box we own.
	const handlers = useRef({ handleTimeUpdate, applyStart, saveProgress, syncChapter });
	handlers.current = { handleTimeUpdate, applyStart, saveProgress, syncChapter };
	const playerBox = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const box = playerBox.current;
		if (!box) return;
		const listeners: [string, () => void][] = [
			["timeupdate", () => { handlers.current.handleTimeUpdate(); handlers.current.syncChapter(); }],
			["seeked", () => handlers.current.syncChapter()],
			...(["loadedmetadata", "canplay", "playing"] as const).map((type): [string, () => void] => [type, () => { handlers.current.applyStart(); handlers.current.syncChapter(); }]),
			["pause", () => handlers.current.saveProgress()],
			// Remember mute between videos, so a muted viewer isn't surprised by sound.
			["volumechange", () => { const p = playerRef.current?.plyr; if (p) localStorage.setItem("yui_muted", p.muted ? "1" : "0"); }],
			["loadedmetadata", () => { const p = playerRef.current?.plyr; if (p && localStorage.getItem("yui_muted") === "1") p.muted = true; }],
		];
		listeners.forEach(([type, fn]) => box.addEventListener(type, fn, true));
		return () => listeners.forEach(([type, fn]) => box.removeEventListener(type, fn, true));
	}, [loading]);

	const sponsorNotice = useSponsorSkip(loadedId, playerBox);
	useDocumentTitle(video?.title);
	const navigate = useNavigate();
	useMediaSession(playerBox, {
		title: video?.title, artist: video?.uploader, artwork: loadedId && getThumbnailUrl(loadedId, "large"),
		onPrev: prevVideo ? () => navigate(`/watch/${prevVideo.videoId}`) : undefined,
		onNext: nextVideo ? () => navigate(`/watch/${nextVideo.videoId}`) : undefined,
	});

	if (!loading && (error || !video || !videoId)) {
		const notFound = !error || /not found|404/i.test(error);
		return (
			<EmptyState title={notFound ? "Video not found" : "Couldn't load this video"}>
				{notFound ? "It may have been moved or deleted." : null}
				<div className='mt-4 flex justify-center gap-2'>
					{!notFound && <Button onClick={loadVideo}>Try again</Button>}
					<Link to='/' className={buttonClass()}>Go home</Link>
				</div>
			</EmptyState>
		);
	}

	const seek = (seconds: number) => {
		const player = playerRef.current?.plyr;
		if (!player) return;
		player.currentTime = seconds;
		void Promise.resolve(player.play?.()).catch(() => {});
		window.scrollTo({ top: 0, behavior: "smooth" });
	};

	const sameChannel = !!video?.uploader && relatedVideos[0]?.uploader === video.uploader;
	const navLinks = [
		{ v: prevVideo, label: "Older", d: "M15 6l-6 6 6 6" },
		{ v: nextVideo, label: "Newer", d: "M9 6l6 6-6 6" },
	];

	return (
		<div className='lg:flex'>
			{/* Main column */}
			<div className='lg:flex-1 lg:min-w-0'>
				{/* Player: box is sized before the video is known, so no jump */}
				<div className='watch-column md:px-6 md:pt-4 md:box-content'>
					<div ref={playerBox} className='watch-player bg-[#000]'>
						{/* Plyr wraps its <video> inside .plyr, so give it a keyed wrapper React owns. */}
						{video && source ? (
							<div key='player' className='w-full h-full'>
								<Plyr ref={playerRef} source={source} options={options} />
							</div>
						) : (
							<div key='skeleton' className={`w-full h-full ${pulse}`} />
						)}
						{sponsorNotice}
					</div>

					<div className='px-4 md:px-0 pt-3 pb-8'>
						{video ? (
							<>
								<h1 className='text-xl font-semibold leading-snug line-clamp-2'>{video.title}</h1>
								<div className='mt-3 flex items-center gap-2'>
									{video.uploader && (
										<Link
											to={video.uploaderId ? `/channels/${video.uploaderId}` : "#"}
											className='mr-auto flex min-w-0 items-center gap-2.5 font-semibold hover:text-zinc-300'
										>
											{video.uploaderId && <ChannelAvatar channelId={video.uploaderId} className='h-10 w-10' />}
											<span className='truncate'>{video.uploader}</span>
										</Link>
									)}
									{navLinks.map(({ v, label, d }, i) => v && (
										<Link key={label} to={`/watch/${v.videoId}`} aria-label={`${label} video: ${v.title}`} title={v.title}
											className={`flex h-9 flex-shrink-0 items-center gap-1 border border-zinc-700 bg-zinc-900 text-sm font-medium text-zinc-300 hover:border-zinc-500 hover:text-white ${i === 0 ? "pl-2 pr-3" : "flex-row-reverse pl-3 pr-2"}`}>
											<svg className='h-[18px] w-[18px]' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' aria-hidden='true'><path d={d} /></svg>
											{label}
										</Link>
									))}
									<WatchedMenu videoId={video.videoId} />
								</div>

								{(video.uploadDate || video.description) && (
									<div className='mt-4 bg-zinc-900 px-3.5 py-3 text-sm leading-relaxed'>
										{video.uploadDate && <p className='font-semibold'>{formatFullDate(video.uploadDate)}{video.goneFromYoutube && <span className='font-normal text-zinc-400'> · Not on YouTube</span>}</p>}
										{video.description && (
											<>
												<div className={`mt-1 whitespace-pre-wrap break-words text-zinc-300 ${showFullDescription ? "" : "line-clamp-3"}`}>
													<LinkedText text={video.description} onSeek={seek} />
												</div>
												{(video.description.length > 200 || video.description.split("\n").length > 3) && (
													<button type="button" onClick={() => setShowFullDescription(!showFullDescription)} className='mt-1 font-semibold transition-colors hover:text-zinc-300'>
														{showFullDescription ? "Show less" : "Show more"}
													</button>
												)}
											</>
										)}
									</div>
								)}
								<Chapters chapters={video.chapters} activeIndex={activeChapter} onSeek={seek} />
								<Comments key={video.videoId} videoId={video.videoId} onSeek={seek} />
							</>
						) : (
							<>
								<div className={`h-6 w-3/4 ${pulse}`} />
								<div className='mt-3 flex items-center gap-3'>
									<div className={`w-10 h-10 rounded-full ${pulse}`} />
									<div className={`h-4 w-32 ${pulse}`} />
								</div>
							</>
						)}
					</div>
				</div>
			</div>

			{/* More videos: below the info on narrow screens, sidebar on lg+ */}
			<aside className='lg:w-[25rem] lg:flex-shrink-0 border-t border-zinc-800 lg:border-t-0'>
				<div className='p-4 lg:pl-1'>
					<h2 className='mb-3 font-semibold'>{sameChannel ? `More from ${video!.uploader}` : "Up next"}</h2>
					<div className='space-y-3'>
						{relatedVideos.length === 0 && loading
							? Array.from({ length: 6 }).map((_, i) => (
									<div key={i} className='flex gap-3'>
										<div className={`w-40 aspect-video flex-shrink-0 ${pulse}`} />
										<div className='flex-1 space-y-2'>
											<div className={`h-4 w-full ${pulse}`} />
											<div className={`h-3 w-1/2 ${pulse}`} />
										</div>
									</div>
							  ))
							: relatedVideos.map((rv) => {
									const pct = relatedProgress[rv.videoId] ?? 0;
									const watched = pct === 100;
									return (
										<div key={rv.videoId} className='group flex items-start gap-2'>
											<Link to={`/watch/${rv.videoId}`} className='flex min-w-0 flex-1 gap-3'>
												<div className='relative w-40 aspect-video flex-shrink-0 overflow-hidden bg-zinc-900'>
													{rv.hasThumbnails || rv.thumbnailPath ? (
														<FadeImg src={getThumbnailUrl(rv.videoId, "small")} alt='' loading='lazy' className='h-full w-full object-cover transition duration-200 ease-out group-hover:scale-[1.015] motion-reduce:group-hover:scale-100' />
													) : (
														<div className='w-full h-full flex items-center justify-center'>
															<svg className='w-8 h-8 text-zinc-700' fill='currentColor' viewBox='0 0 24 24' aria-hidden='true'><path d='M8 5v14l11-7z' /></svg>
														</div>
													)}
													{!!rv.durationSeconds && (
														<span className='absolute bottom-1 right-1 bg-[#000]/80 px-1 text-[11px] text-[#fff] font-semibold tabular-nums'>
															{formatDuration(rv.durationSeconds)}
														</span>
													)}
													{pct > 0 && (
														<div className='absolute inset-x-0 bottom-0 h-1 bg-zinc-700/80'>
															<div className='h-full bg-accent' style={{ width: `${pct}%` }} />
														</div>
													)}
												</div>
												<div className='flex-1 min-w-0'>
													<h3 className='text-sm font-medium leading-snug line-clamp-2 group-hover:text-zinc-300'>{rv.title}</h3>
													{!sameChannel && rv.uploader && <p className='mt-1 text-xs text-zinc-400 truncate'>{rv.uploader}</p>}
													{rv.uploadDate && (
														<p className='mt-0.5 text-xs text-zinc-500' title={formatFullDate(rv.uploadDate)}>{formatUploadDate(rv.uploadDate)}</p>
													)}
												</div>
											</Link>
											<Menu label='More actions' className='-mr-2 flex-shrink-0' buttonClassName='h-8 w-8'
												icon={<svg viewBox='0 0 24 24' fill='currentColor' aria-hidden='true'><circle cx='12' cy='5' r='1.8' /><circle cx='12' cy='12' r='1.8' /><circle cx='12' cy='19' r='1.8' /></svg>}
												items={[watched
													? { label: 'Mark as unwatched', onSelect: () => toggleRelatedWatched(rv.videoId, false) }
													: { label: 'Mark as watched', onSelect: () => toggleRelatedWatched(rv.videoId, true) }]} />
										</div>
									);
							  })}
					</div>
				</div>
			</aside>
			{sidebarNotice && (
				<Toast action={{ label: 'Undo', onClick: undoSidebarNotice }}>
					{sidebarNotice.watched ? 'Marked as watched' : 'Marked as unwatched'}
				</Toast>
			)}
		</div>
	);
}
