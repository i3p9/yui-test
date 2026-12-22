import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { getSegments, type Segment } from "../lib/api";

/**
 * Skips SponsorBlock segments in the video inside `box`, and returns a brief
 * "Skipped sponsor" notice to render anywhere (it portals into the player, so it
 * shows in fullscreen too). A segment that's undone isn't skipped again.
 */
export function useSponsorSkip(videoId: string | undefined, box: RefObject<HTMLElement | null>) {
	const segments = useRef<Segment[]>([]);
	const undone = useRef(new Set<Segment>());
	const [skipped, setSkipped] = useState<Segment | null>(null);

	useEffect(() => {
		segments.current = [];
		undone.current.clear();
		setSkipped(null);
		if (!videoId) return;
		let live = true;
		getSegments(videoId).then((r) => { if (live) segments.current = r.segments; }).catch(() => {});
		return () => { live = false; };
	}, [videoId]);

	useEffect(() => {
		const el = box.current;
		if (!el) return;
		const onTime = (e: Event) => {
			const v = e.target as HTMLVideoElement;
			const t = v.currentTime;
			const seg = segments.current.find((s) => t >= s.start && t < s.end - 0.5 && !undone.current.has(s));
			if (!seg) return;
			v.currentTime = seg.end;
			setSkipped(seg);
		};
		el.addEventListener("timeupdate", onTime, true);
		return () => el.removeEventListener("timeupdate", onTime, true);
	}, [box, videoId]);

	useEffect(() => {
		if (!skipped) return;
		const t = setTimeout(() => setSkipped(null), 5000);
		return () => clearTimeout(t);
	}, [skipped]);

	const target = skipped && box.current?.querySelector(".plyr");
	if (!skipped || !target) return null;
	const undo = () => {
		undone.current.add(skipped);
		const v = box.current?.querySelector("video");
		if (v) v.currentTime = skipped.start;
		setSkipped(null);
	};
	return createPortal(
		<div role='status' className='yui-toast-in absolute bottom-13 sm:bottom-16 left-3 z-10 flex items-center gap-3 border border-zinc-700/80 bg-[#000]/85 px-3 py-1.5 text-sm text-[#fff]'>
			Skipped {skipped.category}
			<button type='button' onClick={undo} className='font-medium text-[#fff]/80 transition-colors hover:text-[#fff]'>Undo</button>
		</div>,
		target,
	);
}
