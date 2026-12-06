// Accent colour picked in Manage → Appearance. Stored per browser; CSS reads
// <html data-accent>, so nothing else needs to know about it.
export const ACCENTS = [
  { id: 'red', label: 'Red', color: '#d4282d' },
  { id: 'amber', label: 'Amber', color: '#f5a524' },
  { id: 'green', label: 'Green', color: '#3fb37f' },
] as const
export type Accent = (typeof ACCENTS)[number]['id']

const KEY = 'yui_accent'

export function getAccent(): Accent {
  const saved = localStorage.getItem(KEY)
  return ACCENTS.some((a) => a.id === saved) ? (saved as Accent) : 'red'
}

export function setAccent(accent: Accent): void {
  localStorage.setItem(KEY, accent)
  applyAccent()
}

export function applyAccent(): void {
  const accent = getAccent()
  if (accent === 'red') delete document.documentElement.dataset.accent
  else document.documentElement.dataset.accent = accent
}
