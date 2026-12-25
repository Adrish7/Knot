import type { ThemeMode } from '../src/types'

const THEME = 'knot.theme'
const dark = matchMedia('(prefers-color-scheme: dark)')

function show(mode: ThemeMode) {
  const theme = mode === 'system' ? (dark.matches ? 'dark' : 'light') : mode
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = theme === 'dark' ? '#232326' : '#ffffff'
}

// Before anything is drawn, so a dark Knot doesn't open with a white flash.
export function showLastTheme() {
  let last: string | null = null
  try { last = localStorage.getItem(THEME) } catch { /* the phone's own then */ }
  show(last === 'dark' || last === 'light' ? last : 'system')
}

// Shows a theme and keeps to it. Returns what stops that.
export function followTheme(mode: ThemeMode) {
  try { localStorage.setItem(THEME, mode) } catch { /* not remembered */ }
  const apply = () => show(mode)
  apply()
  dark.addEventListener('change', apply)
  return () => dark.removeEventListener('change', apply)
}
