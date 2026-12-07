import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { PUBLICATIONS_URL } from './publications'

/**
 * INSIGHTS — anonymous view tracking for the dashboard, VideoView and PublicationShelf.
 *
 * What's sent (to the publications Worker's POST /v, which adds a rough location from
 * Cloudflare — country, region, city, ~10 km — and stores it in Supabase's insight_events):
 *   view          a page was opened (path, where the visit came from, device, browser)
 *   time          seconds a page was actually on screen (only while the tab is visible)
 *   video_open / video_time     a video's full view in VideoView, and seconds open
 *   pub_open / pub_time / pub_download   a publication's reader in PublicationShelf, seconds, downloads
 * Visitors are a random id kept in this browser; a visit = one tab session. No names, no IP.
 * `team` marks events from a signed-in browser, so the team's own use can be left out.
 *
 * Off: in development (only the live site counts), for automated browsers, and for people
 * whose browser asks not to be tracked (Do Not Track / Global Privacy Control).
 */

type App = 'dash' | 'vv' | 'pv'
type Kind = 'view' | 'time' | 'video_open' | 'video_time' | 'pub_open' | 'pub_time' | 'pub_download'
interface InsightEvent {
  visitor: string
  session: string
  app: App
  kind: Kind
  path?: string
  item?: string
  title?: string
  seconds?: number
  referrer?: string
  device?: 'mobile' | 'tablet' | 'desktop'
  browser?: string
  team?: boolean
}

const ENDPOINT = `${PUBLICATIONS_URL}/v`

const enabled = (() => {
  if (typeof window === 'undefined' || !import.meta.env.PROD) return false
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean }
  if (nav.webdriver) return false
  if (nav.doNotTrack === '1' || nav.globalPrivacyControl === true) return false
  return !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)
})()

const rid = () => (crypto.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 32)
function stored(storage: Storage | undefined, key: string): string {
  try {
    const v = storage?.getItem(key)
    if (v) return v
    const n = rid()
    storage?.setItem(key, n)
    return n
  } catch {
    return rid()
  }
}
let ids: { visitor: string; session: string } | null = null
const getIds = () => (ids ??= { visitor: stored(window.localStorage, 'mwr.vid'), session: stored(window.sessionStorage, 'mwr.sid') })

export const appOf = (path: string): App => (path.startsWith('/videos') ? 'vv' : path.startsWith('/publications') ? 'pv' : 'dash')
const signedIn = () => {
  try {
    return !!localStorage.getItem('mwr.session')
  } catch {
    return false
  }
}
const device = (): InsightEvent['device'] => {
  const coarse = window.matchMedia?.('(pointer: coarse)').matches
  const w = Math.min(window.screen?.width || window.innerWidth, window.innerWidth)
  return coarse ? (w < 768 ? 'mobile' : 'tablet') : 'desktop'
}
const browser = () => {
  const ua = navigator.userAgent
  if (/Edg\//.test(ua)) return 'Edge'
  if (/OPR\/|Opera/.test(ua)) return 'Opera'
  if (/SamsungBrowser/.test(ua)) return 'Samsung Internet'
  if (/Firefox\//.test(ua)) return 'Firefox'
  if (/Teams\//.test(ua)) return 'Teams'
  if (/Chrome\/|CriOS/.test(ua)) return 'Chrome'
  if (/Safari\//.test(ua)) return 'Safari'
  return 'Other'
}

// ── Sending: batched, flushed after a moment and whenever the tab is hidden or closed. ──
let queue: InsightEvent[] = []
let timer: ReturnType<typeof setTimeout> | undefined
function flush() {
  clearTimeout(timer)
  timer = undefined
  if (!queue.length) return
  const body = JSON.stringify(queue.splice(0, 25))
  // text/plain = a "simple" request: no CORS preflight, and sendBeacon survives the page closing.
  const sent = navigator.sendBeacon?.(ENDPOINT, new Blob([body], { type: 'text/plain' }))
  if (!sent) void fetch(ENDPOINT, { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => {})
  if (queue.length) flush()
}
function send(e: Omit<InsightEvent, 'visitor' | 'session' | 'team'>) {
  if (!enabled) return
  queue.push({ ...getIds(), team: signedIn(), ...e })
  if (queue.length >= 20) flush()
  else if (!timer) timer = setTimeout(flush, 4000)
}

/** Seconds something was on screen, counting only while the tab is visible. */
function visibleClock() {
  let total = 0
  let since: number | null = document.visibilityState === 'visible' ? performance.now() : null
  const on = () => {
    if (document.visibilityState === 'visible') since ??= performance.now()
    else if (since !== null) {
      total += performance.now() - since
      since = null
    }
  }
  document.addEventListener('visibilitychange', on)
  return {
    /** Seconds so far, and reset (so a hidden-then-closed tab doesn't count twice). */
    take() {
      if (since !== null) {
        total += performance.now() - since
        since = document.visibilityState === 'visible' ? performance.now() : null
      }
      const s = total / 1000
      total = 0
      return s
    },
    stop() {
      document.removeEventListener('visibilitychange', on)
    },
  }
}

/** Where a visit came from: the referring site's host (not our own pages), or nothing (direct). */
function referrerHost(): string | undefined {
  try {
    if (!document.referrer) return undefined
    const h = new URL(document.referrer).hostname.replace(/^www\./, '')
    return h && h !== location.hostname ? h : undefined
  } catch {
    return undefined
  }
}

let firstView = true
/** Page tracking: a `view` per page and its on-screen `time` when you leave it. Mount once. */
export function InsightsTracker() {
  const { pathname } = useLocation()
  useEffect(() => {
    if (!enabled) return
    const path = pathname.replace(/\/+$/, '') || '/'
    const app = appOf(path)
    send({ app, kind: 'view', path, referrer: firstView ? referrerHost() : undefined, device: device(), browser: browser() })
    firstView = false
    const clock = visibleClock()
    const report = () => {
      const s = clock.take()
      if (s >= 1) send({ app, kind: 'time', path, seconds: s })
    }
    // Hidden / closing: report the time so far and send everything now.
    const away = () => {
      if (document.visibilityState === 'hidden') {
        report()
        flush()
      }
    }
    const closing = () => {
      report()
      flush()
    }
    document.addEventListener('visibilitychange', away)
    window.addEventListener('pagehide', closing)
    return () => {
      report()
      clock.stop()
      document.removeEventListener('visibilitychange', away)
      window.removeEventListener('pagehide', closing)
    }
  }, [pathname])
  return null
}

/**
 * Track one thing being open (a video's full view, a publication's reader): `*_open` now, and
 * `*_time` (seconds on screen) when it closes. Use in an effect keyed on the item.
 */
export function useItemInsights(what: 'video' | 'pub', item: { key: string; title: string } | null | undefined) {
  const key = item?.key
  useEffect(() => {
    if (!enabled || !item) return
    const app: App = what === 'video' ? 'vv' : 'pv'
    send({ app, kind: what === 'video' ? 'video_open' : 'pub_open', item: item.key, title: item.title })
    const clock = visibleClock()
    const report = () => {
      const s = clock.take()
      if (s >= 1) send({ app, kind: what === 'video' ? 'video_time' : 'pub_time', item: item.key, title: item.title, seconds: s })
    }
    const away = () => document.visibilityState === 'hidden' && (report(), flush())
    document.addEventListener('visibilitychange', away)
    window.addEventListener('pagehide', report)
    return () => {
      report()
      clock.stop()
      document.removeEventListener('visibilitychange', away)
      window.removeEventListener('pagehide', report)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [what, key])
}

/** A publication was downloaded. */
export const trackDownload = (item: string, title: string) => send({ app: 'pv', kind: 'pub_download', item, title })
