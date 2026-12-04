import { useCallback, useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'mwr.theme'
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
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    /* ignore storage errors */
  }
  listeners.forEach((l) => l())
}

/** True when this browser has a theme the person picked (the toggle saves one). */
export function hasChosenTheme(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== null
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
