// Small shared UI pieces. Quiet and square: 1px hairlines, sentence case, one
// accent for the primary action and progress. See Conventions in docs/development.md.
import type { ButtonHTMLAttributes, ComponentPropsWithRef, InputHTMLAttributes, KeyboardEvent as ReactKeyboardEvent, ReactNode, SelectHTMLAttributes } from 'react'
import { cloneElement, forwardRef, isValidElement, useEffect, useId, useRef, useState } from 'react'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

export const label = 'text-[13px] text-zinc-400'

// ─── Layout ──────────────────────────────────────────────────────────────────

export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('px-4 py-4 md:px-6 md:py-5', className)}>{children}</div>
}

/** Page title, optional one-line meta, actions on the right. */
export function PageHeader({ title, meta, actions, icon }: {
  title: ReactNode; meta?: ReactNode; actions?: ReactNode; icon?: ReactNode
}) {
  return (
    <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        {icon}
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold tracking-tight md:text-2xl">{title}</h1>
          {meta && <p className="mt-0.5 text-sm text-zinc-400 tabular-nums">{meta}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

/** A filter or view switch, like YouTube's chips. Several sit in a ChipRow. */
export function Chip({ active, size = 'md', className, children, ...props }:
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & { active: boolean; size?: 'sm' | 'md' }) {
  return (
    <button type="button" aria-pressed={active} {...props}
      className={cx('flex-shrink-0 whitespace-nowrap px-3 text-sm font-medium transition-colors', size === 'sm' ? 'h-7' : 'h-8',
        active ? 'bg-white text-black' : 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700', className)}>
      {children}
    </button>
  )
}

/** One scrolling line of chips that runs edge to edge on small screens. */
export function ChipRow({ label: text, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div role="group" aria-label={text}
      className={cx('-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:-mx-6 md:px-6 [scrollbar-width:none]', className)}>
      {children}
    </div>
  )
}

/** A short message at the bottom of the screen, above the phone tab bar, with one action. */
export function Toast({ children, action }: { children: ReactNode; action?: { label: string; onClick: () => void } }) {
  return (
    <div role="status" className="fixed inset-x-4 bottom-20 z-50 mx-auto flex max-w-sm items-center justify-between gap-4 bg-zinc-100 px-4 py-3 text-sm text-black shadow-lg shadow-black/40 md:bottom-6">
      <span>{children}</span>
      {action && <button type="button" onClick={action.onClick} className="font-semibold text-accent hover:underline">{action.label}</button>}
    </div>
  )
}

/** A titled group of rows. The title sits above a single hairline panel. */
export function Section({ title, actions, children, className, id }: {
  title?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; id?: string
}) {
  const headingId = id ? `${id}-title` : undefined
  return (
    <section id={id} aria-labelledby={title ? headingId : undefined} className={className}>
      {(title || actions) && (
        <div className="mb-2 flex items-center justify-between gap-2">
          {title && <h2 id={headingId} className="text-[13px] font-semibold text-zinc-400">{title}</h2>}
          {actions && <div className="flex items-center gap-2 text-[13px] text-zinc-400">{actions}</div>}
        </div>
      )}
      <div className="divide-y divide-zinc-800 border border-zinc-800 bg-zinc-950">{children}</div>
    </section>
  )
}

/** One line in a Section: label (+ optional detail) on the left, controls on the right. */
export function Row({ label: text, detail, icon, children, className }: {
  label: ReactNode; detail?: ReactNode; icon?: ReactNode; children?: ReactNode; className?: string
}) {
  return (
    <div className={cx('flex min-h-[52px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-sm', className)}>
      {icon && <span className="flex-shrink-0 text-zinc-400 [&>svg]:h-5 [&>svg]:w-5">{icon}</span>}
      <div className="min-w-[min(12rem,100%)] flex-1 basis-0">
        <div>{text}</div>
        {detail && <div className="truncate text-xs text-zinc-500">{detail}</div>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-3">{children}</div>}
    </div>
  )
}

// ─── Controls ────────────────────────────────────────────────────────────────

const buttonVariants = {
  primary: 'border-accent bg-accent text-on-accent hover:brightness-110 disabled:border-zinc-800 disabled:bg-zinc-800 disabled:text-zinc-400 disabled:opacity-100',
  secondary: 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-zinc-500 hover:text-white',
  danger: 'border-zinc-700 bg-zinc-900 text-red-400 hover:border-red-700 hover:text-red-300',
  ghost: 'border-transparent text-zinc-300 hover:bg-zinc-900 hover:text-white',
}

export function Button({ variant = 'secondary', size = 'md', className, type = 'button', ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof buttonVariants; size?: 'md' | 'sm' }) {
  return (
    <button type={type} {...props} className={cx(buttonClass(variant, size), className)} />
  )
}

/** Button looks, for a link that acts like one. */
export const buttonClass = (variant: keyof typeof buttonVariants = 'secondary', size: 'md' | 'sm' = 'md') => cx(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap border text-[13px] font-medium transition',
  'disabled:pointer-events-none disabled:opacity-50',
  size === 'sm' ? 'h-7 px-2' : 'h-8 px-3',
  buttonVariants[variant])

/** Square icon-only button. Always pass aria-label. */
export function IconButton({ className, ...props }: ComponentPropsWithRef<'button'>) {
  return <button type="button" {...props} className={cx(
    'inline-flex h-8 w-8 flex-shrink-0 items-center justify-center text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-white disabled:pointer-events-none disabled:opacity-40 [&>svg]:h-[18px] [&>svg]:w-[18px]',
    className)} />
}

const control = 'w-full min-w-0 border border-zinc-700 bg-black px-2.5 text-sm text-white placeholder-zinc-500 transition-colors hover:border-zinc-600 focus:border-accent focus:outline-none disabled:opacity-50'

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    return <input ref={ref} {...props} className={cx(control, props.type === 'file' ? 'h-8 py-0.5 file:mr-3 file:h-full file:border-0 file:bg-zinc-800 file:px-2 file:text-xs file:text-zinc-200' : 'h-8', className)} />
  })

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(control.replace('w-full ', ''), 'h-8 cursor-pointer bg-zinc-900 pr-7', className)} />
}

export function Checkbox({ label: text, className, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode }) {
  return (
    <label className={cx('inline-flex cursor-pointer items-center gap-2 text-sm text-zinc-300', props.disabled && 'cursor-not-allowed opacity-50', className)}>
      <input type="checkbox" {...props} className="h-4 w-4 accent-[var(--accent)]" />
      {text}
    </label>
  )
}

/** Label + one control + optional hint. The label is linked to the control by id. */
export function Field({ label: text, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId()
  return (
    <div className={cx('min-w-0', className)}>
      <label htmlFor={id} className={cx(label, 'mb-1 block')}>{text}</label>
      {isValidElement<{ id?: string }>(children) ? cloneElement(children, { id }) : children}
      {hint && <p className="mt-1 text-xs text-zinc-500">{hint}</p>}
    </div>
  )
}

/** "⋯" button with a small popup list. Items run their action and close the menu. */
export function Menu({ label: text, items, className, icon, active, buttonClassName }: {
  label: string; className?: string; icon?: ReactNode; active?: boolean; buttonClassName?: string
  items: ({ label: ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean } | false | null | undefined)[]
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  // Keyboard like a native menu: focus goes in, arrows move, Escape returns to the button.
  const itemsIn = () => [...(box.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)') ?? [])]
  useEffect(() => { if (open) itemsIn()[0]?.focus() }, [open])
  const onMenuKey = (e: ReactKeyboardEvent) => {
    const list = itemsIn()
    const at = list.indexOf(document.activeElement as HTMLButtonElement)
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[e.key]
    if (to !== undefined) { e.preventDefault(); list[(to + list.length) % list.length]?.focus() }
    else if (e.key === 'Tab') setOpen(false)
  }
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus() } }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])
  return (
    <div ref={box} className={cx('relative', className)}>
      <IconButton ref={button} aria-label={text} title={text} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className={cx(active && 'bg-zinc-900 text-white', buttonClassName)}>
        {icon ?? <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>}
      </IconButton>
      {open && (
        <div role="menu" onKeyDown={onMenuKey} className="absolute right-0 top-full z-40 mt-1 min-w-44 border border-zinc-700 bg-zinc-900 py-1 shadow-xl shadow-black/50">
          {items.filter(Boolean).map((item, i) => item && (
            <button key={i} role="menuitem" type="button" tabIndex={-1} disabled={item.disabled}
              onClick={() => { setOpen(false); item.onSelect() }}
              className={cx('block w-full px-3 py-2 text-left text-sm hover:bg-zinc-800 disabled:opacity-40', item.danger ? 'text-red-400' : 'text-zinc-200')}>
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Feedback ────────────────────────────────────────────────────────────────

const toneText = {
  neutral: 'text-zinc-400',
  active: 'text-white',
  success: 'text-emerald-400',
  warning: 'text-amber-400',
  error: 'text-red-400',
}

/** Coloured status text. Use only for states worth noticing; normal is silent. */
export function StatusBadge({ tone = 'neutral', children }: { tone?: keyof typeof toneText; children: ReactNode }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap text-[13px]', toneText[tone])}>
      {tone === 'active' && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />}
      {children}
    </span>
  )
}

export function ErrorBanner({ children, onRetry, className }: { children: ReactNode; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={cx('flex items-center gap-3 border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-200', className)}>
      <div className="min-w-0 flex-1 break-words">{children}</div>
      {onRetry && <Button size="sm" variant="ghost" onClick={onRetry}>Retry</Button>}
    </div>
  )
}

/** Short green confirmation line. */
export function Notice({ children }: { children: ReactNode }) {
  return <p role="status" className="text-sm text-emerald-400">{children}</p>
}

export function EmptyState({ icon, title, children }: { icon?: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
      {icon && <div className="mb-4 text-zinc-700 [&>svg]:h-12 [&>svg]:w-12">{icon}</div>}
      <p className="text-base font-medium text-zinc-200">{title}</p>
      {children && <div className="mt-3 max-w-sm text-sm text-zinc-400">{children}</div>}
    </div>
  )
}

export function Spinner({ label: text, className }: { label?: string; className?: string }) {
  return (
    <div role="status" className={cx('flex items-center justify-center gap-3 py-10', className)}>
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-zinc-700 border-t-accent" />
      <span className={text ? 'text-sm text-zinc-400' : 'sr-only'}>{text ?? 'Loading'}</span>
    </div>
  )
}

// ─── Panels ──────────────────────────────────────────────────────────────────

/** Right-hand side panel. Escape or the backdrop closes it; focus returns to the opener. */
export function Drawer({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  // Read during the first render: an autoFocus field inside would otherwise take focus first.
  const [opener] = useState(() => document.activeElement as HTMLElement | null)
  useEffect(() => {
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); opener?.focus?.() }
  }, [opener])
  return (
    <div className="fixed inset-0 z-[60] flex justify-end">
      <div className="absolute inset-0 bg-[#000]/60" onClick={onClose} aria-hidden="true" />
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        className={cx('relative flex h-full w-full flex-col border-l border-zinc-800 bg-zinc-950 focus:outline-none', wide ? 'max-w-3xl' : 'max-w-md')}>
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800 py-2 pl-4 pr-2">
          <h2 id={titleId} className="text-base font-semibold">{title}</h2>
          <IconButton onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  )
}

/** Thin bar; pass `value`/`max`, or neither for an indeterminate pulse. */
export function ProgressBar({ value, max, label: text }: { value?: number; max?: number; label: string }) {
  const pct = max ? Math.min(100, Math.round(((value ?? 0) / max) * 100)) : null
  return (
    <div className="h-1 bg-zinc-800" role="progressbar" aria-label={text} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
      <div className={cx('h-full bg-accent transition-[width] duration-300', pct == null && 'w-1/3 animate-pulse')} style={pct == null ? undefined : { width: `${pct}%` }} />
    </div>
  )
}

// ─── Brand ───────────────────────────────────────────────────────────────────

/** The shelf mark: one accent bar over two light ones. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <rect y="1" width="24" height="6" fill="var(--accent)" />
      <rect y="9" width="24" height="6" fill="currentColor" />
      <rect y="17" width="24" height="6" fill="currentColor" />
    </svg>
  )
}
