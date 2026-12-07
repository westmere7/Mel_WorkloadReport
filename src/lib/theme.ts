import { useCallback, useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

// Each part of the app remembers its own light / dark choice: the dashboard, VideoView
// (dark until chosen) and PublicationShelf (light until chosen). The index.html boot
// scripts use the same keys.
const APP_KEY = 'mwr.theme'
const storageKey = () => {
  const p = typeof location !== 'undefined' ? location.pathname : '/'
  return p.startsWith('/videos') ? 'mwr.theme.videos' : p.startsWith('/publications') ? 'mwr.theme.publications' : APP_KEY
}
const listeners = new Set<() => void>()

function snapshot(): Theme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

function apply(next: Theme) {
  document.documentElement.classList.toggle('dark', next === 'dark')
  try {
    localStorage.setItem(storageKey(), next)
  } catch {
    /* ignore storage errors */
  }
  listeners.forEach((l) => l())
}

/** True when the person picked a theme for THIS part of the app (the toggle saves one). */
export function hasChosenTheme(): boolean {
  try {
    return localStorage.getItem(storageKey()) !== null
  } catch {
    return false
  }
}

/** Show a theme WITHOUT saving it as the person's choice (a page's default). */
export function showTheme(next: Theme) {
  document.documentElement.classList.toggle('dark', next === 'dark')
  listeners.forEach((l) => l())
}

/** The device's own light / dark preference. */
export const deviceTheme = (): Theme => (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')

/** Show this part's saved theme, or `fallback` when none was picked here yet. */
export function showPageTheme(fallback: Theme) {
  let t: string | null = null
  try {
    t = localStorage.getItem(storageKey())
  } catch {
    /* fine */
  }
  showTheme(t === 'dark' || t === 'light' ? t : fallback)
}

/** Leaving VideoView / PublicationShelf in the same tab: put the dashboard's own theme back. */
export function restoreAppTheme() {
  let t: string | null = null
  try {
    t = localStorage.getItem(APP_KEY)
  } catch {
    /* fine */
  }
  showTheme(t === 'dark' || t === 'light' ? t : deviceTheme())
}

/**
 * Reactive theme hook backed by an external store, so every consumer
 * (top bar toggle, charts, etc.) re-renders together when the theme flips.
 * Initial value reflects the class set by the inline boot script in index.html.
 */
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, snapshot, () => 'light' as Theme)
  const setTheme = useCallback((t: Theme) => apply(t), [])
  const toggle = useCallback(() => apply(snapshot() === 'dark' ? 'light' : 'dark'), [])
  return { theme, setTheme, toggle }
}
