// Light or dark, picked in Manage → Appearance. "system" follows the OS.
// CSS reads <html data-theme="light">. Dark stays the default, as yui was built dark.
export const THEMES = [
  { id: 'system', label: 'System' },
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
] as const
export type Theme = (typeof THEMES)[number]['id']

const KEY = 'yui_theme'
const prefersLight = window.matchMedia('(prefers-color-scheme: light)')

export function getTheme(): Theme {
  const saved = localStorage.getItem(KEY)
  return THEMES.some((t) => t.id === saved) ? (saved as Theme) : 'dark'
}

export function setTheme(theme: Theme): void {
  localStorage.setItem(KEY, theme)
  applyTheme()
}

export function applyTheme(): void {
  const theme = getTheme()
  const light = theme === 'light' || (theme === 'system' && prefersLight.matches)
  if (light) document.documentElement.dataset.theme = 'light'
  else delete document.documentElement.dataset.theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#ffffff' : '#0e0e10')
}

prefersLight.addEventListener('change', applyTheme)
