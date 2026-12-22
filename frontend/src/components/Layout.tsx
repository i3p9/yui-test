import { Link, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { useState, useEffect } from "react";
import { SearchInput } from "./SearchInput";
import { getHealth } from "../lib/api";
import { Logo, Menu } from "./ui";
import { THEMES, getTheme, setTheme } from "../lib/theme";

interface LayoutProps {
	children: React.ReactNode;
}

// ─── Icons ────────────────────────────────────────────────────────────────────
// 24px outline icons in one style; the active nav item gets the filled variant.

type IconProps = { className?: string; filled?: boolean }
const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const }

function HomeIcon({ className, filled }: IconProps) {
	return <svg className={className} viewBox="0 0 24 24" aria-hidden="true" {...stroke} fill={filled ? 'currentColor' : 'none'}>
		<path d="M4 10.5 12 4l8 6.5V20h-5.5v-5.5h-5V20H4z" />
	</svg>;
}
function ChannelsIcon({ className, filled }: IconProps) {
	return <svg className={className} viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
		<rect x="3" y="6" width="18" height="14" fill={filled ? 'currentColor' : 'none'} /><path d="M7 3h10" />
		<path d="m10 10 5 3-5 3z" fill={filled ? 'var(--color-black)' : 'currentColor'} stroke={filled ? 'var(--color-black)' : 'currentColor'} />
	</svg>;
}
function LikedIcon({ className, filled }: IconProps) {
	return <svg className={className} viewBox="0 0 24 24" aria-hidden="true" {...stroke} fill={filled ? 'currentColor' : 'none'}>
		<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.3 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" />
	</svg>;
}
function OnlyHereIcon({ className, filled }: IconProps) {
	return <svg className={className} viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
		<rect x="3" y="4" width="18" height="5" fill={filled ? 'currentColor' : 'none'} /><path d="M5 9v11h14V9M10 13h4" />
	</svg>;
}
function HistoryIcon({ className, filled }: IconProps) {
	return <svg className={className} viewBox="0 0 24 24" aria-hidden="true" {...stroke} strokeWidth={filled ? 2.6 : 1.8}>
		<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6M3.5 4v4h4M12 8v4.5l3 2" />
	</svg>;
}
function ManageIcon({ className, filled }: IconProps) {
	return <svg className={className} viewBox="0 0 24 24" aria-hidden="true" {...stroke} strokeWidth={filled ? 2.6 : 1.8}>
		<path d="M4 7h9m4 0h3M4 17h3m4 0h9" /><circle cx="15" cy="7" r="2" fill={filled ? 'currentColor' : 'none'} /><circle cx="9" cy="17" r="2" fill={filled ? 'currentColor' : 'none'} />
	</svg>;
}
function HamburgerIcon({ className }: { className?: string }) {
	return <svg className={className} viewBox="0 0 24 24" aria-hidden="true" {...stroke} strokeWidth={2}><path d="M4 6h16M4 12h16M4 18h16" /></svg>;
}

// ─── Nav items ────────────────────────────────────────────────────────────────

const NAV_ITEMS = [
	{ to: "/",          label: "Home",      Icon: HomeIcon,      exact: true  },
	{ to: "/channels",  label: "Channels",  Icon: ChannelsIcon,  exact: false },
	{ to: "/liked",     label: "Liked",     Icon: LikedIcon,     exact: false },
	{ to: "/only-on-yui", label: "Only on yui", Icon: OnlyHereIcon, exact: false },
	{ to: "/history",   label: "History",   Icon: HistoryIcon,   exact: false },
] as const;

// ─── Layout ───────────────────────────────────────────────────────────────────

export function Layout({ children }: LayoutProps) {
	const location = useLocation();
	const isWatchPage = location.pathname.startsWith("/watch");

	// Desktop rail: shown by default, hidden on the watch page; the hamburger toggles it.
	const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(isWatchPage);

	// Hide the Downloads tab when the server runs with DOWNLOADS_ENABLED=false.
	const [downloadsEnabled, setDownloadsEnabled] = useState(true);
	useEffect(() => {
		getHealth().then((h) => setDownloadsEnabled(h.downloadsEnabled !== false)).catch(() => {});
	}, []);
	const navigate = useNavigate();
	// Setting up the library is for whoever runs yui, so it sits in a menu, not the main nav.
	const adminActive = /^\/(manage|downloads)/.test(location.pathname);
	// Theme is for everyone, so it lives here too, not only in Manage.
	const [theme, setThemeState] = useState(getTheme);
	const nextTheme = THEMES[(THEMES.findIndex((t) => t.id === theme) + 1) % THEMES.length];
	const adminMenu = (
		<Menu label="Settings" active={adminActive} buttonClassName="h-10! w-10! text-zinc-300 [&>svg]:h-6! [&>svg]:w-6!" icon={<ManageIcon className="h-6 w-6" filled={adminActive} />}
			items={[
				{ label: `Theme: ${THEMES.find((t) => t.id === theme)?.label}`, onSelect: () => { setTheme(nextTheme.id); setThemeState(nextTheme.id); } },
				downloadsEnabled && { label: "Downloads", onSelect: () => navigate("/downloads") },
				{ label: "Manage library", onSelect: () => navigate("/manage") },
			]} />
	);

	useEffect(() => {
		setIsSidebarCollapsed(isWatchPage);
	}, [isWatchPage]);

	// A new page or video starts at the top; Back and Forward keep their place.
	const navigationType = useNavigationType();
	useEffect(() => {
		if (navigationType !== "POP") window.scrollTo(0, 0);
	}, [location.pathname, location.search]);

	const isActive = (to: string, exact: boolean) =>
		exact ? location.pathname === to : location.pathname.startsWith(to);

	return (
		<div className="min-h-screen bg-black text-white flex flex-col">

			{/* ── Header ─────────────────────────────────────────────────────── */}
			<header className="sticky top-0 z-50 border-b border-zinc-800 bg-black">
				<div className="flex h-14 items-center gap-2 px-3 md:gap-4 md:px-4">
					<button
						onClick={() => setIsSidebarCollapsed((c: boolean) => !c)}
						className="hidden h-10 w-10 flex-shrink-0 items-center justify-center text-zinc-300 transition duration-150 hover:bg-zinc-900 hover:text-white active:scale-95 md:flex"
						aria-label={isSidebarCollapsed ? "Show navigation" : "Hide navigation"}
						aria-expanded={!isSidebarCollapsed}
					>
						<HamburgerIcon className="h-6 w-6" />
					</button>

					<Link to="/" className="flex flex-shrink-0 items-center gap-2 px-1" aria-label="yui home">
						<Logo className="h-[22px] w-[22px] text-zinc-200" />
						<span className="hidden text-lg font-bold tracking-tight sm:inline">yui</span>
					</Link>

					<div className="flex min-w-0 flex-1 justify-center">
						<SearchInput />
					</div>
					{/* Same width as the hamburger + logo, so the search box stays centred */}
					<div className="flex flex-shrink-0 justify-end lg:w-[5.5rem]">{adminMenu}</div>
				</div>
			</header>

			{/* ── Body ───────────────────────────────────────────────────────── */}
			<div className="flex flex-1 min-h-0">

				{/* Rail — desktop only, YouTube-style icon over label */}
				{!isSidebarCollapsed && (
					<nav aria-label="Main" className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-[4.5rem] flex-shrink-0 flex-col gap-1 bg-black px-1 py-2 md:flex">
						{NAV_ITEMS.map(({ to, label, Icon, exact }) => {
							const active = isActive(to, exact);
							return (
								<Link
									key={to}
									to={to}
									aria-current={active ? "page" : undefined}
									className={`flex flex-col items-center gap-1 py-3.5 text-[11px] font-medium transition-colors duration-150 active:bg-zinc-800 ${active ? "bg-zinc-900 text-white" : "text-zinc-400 hover:bg-zinc-900 hover:text-white"}`}
								>
									<Icon className="h-6 w-6" filled={active} />
									<span className="text-center leading-tight">{label}</span>
								</Link>
							);
						})}
					</nav>
				)}

				{/* Main content — extra bottom padding on mobile for the bottom nav */}
				<main className={`flex-1 min-w-0 ${isWatchPage ? "" : "pb-20 md:pb-0"}`}>
					{children}
				</main>
			</div>

			{/* ── Mobile bottom nav (hidden on the watch page) ───────────────── */}
			{!isWatchPage && (
				<nav
					aria-label="Main"
					className="md:hidden fixed bottom-0 left-0 right-0 z-50 border-t border-zinc-800 bg-black"
					style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
				>
					<div className="flex">
						{NAV_ITEMS.map(({ to, label, Icon, exact }) => {
							const active = isActive(to, exact);
							return (
								<Link
									key={to}
									to={to}
									aria-current={active ? "page" : undefined}
									className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 py-2 text-[10px] font-medium transition-colors duration-150 active:bg-zinc-900 sm:text-[11px] ${
										active ? "text-white" : "text-zinc-500 hover:text-zinc-300"
									}`}
								>
									<Icon className="h-6 w-6 flex-shrink-0" filled={active} />
									<span className="max-w-full truncate whitespace-nowrap leading-tight">{label}</span>
								</Link>
							);
						})}
					</div>
				</nav>
			)}
		</div>
	);
}
