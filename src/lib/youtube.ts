// ─────────────────────────────────────────────────────────────────────────────
// YouTube IFrame Player API — loaded once, on demand (only the Videos Hub uses it).
// The hub plays YouTube videos with YouTube's own interface switched off: no
// controls, no keyboard, no annotations, no related videos, no pointer access (so
// no hover title bar), and the app draws its own controls on top.
// ─────────────────────────────────────────────────────────────────────────────

/** The few player methods the app calls (the API has no bundled types). */
export interface YTPlayer {
  playVideo(): void
  pauseVideo(): void
  mute(): void
  unMute(): void
  isMuted(): boolean
  seekTo(seconds: number, allowSeekAhead: boolean): void
  getCurrentTime(): number
  getDuration(): number
  getPlayerState(): number
  getIframe(): HTMLIFrameElement
  destroy(): void
  /** Undocumented but long-standing: unloadModule('captions') turns subtitles off. */
  unloadModule?(name: string): void
}

/** Player states (YT.PlayerState). */
export const YT_STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } as const

interface YTNamespace {
  Player: new (
    el: HTMLElement,
    opts: {
      videoId: string
      host?: string
      width?: string | number
      height?: string | number
      playerVars?: Record<string, string | number>
      events?: {
        onReady?: (e: { target: YTPlayer }) => void
        onStateChange?: (e: { data: number; target: YTPlayer }) => void
        onError?: (e: { data: number; target: YTPlayer }) => void
      }
    },
  ) => YTPlayer
}

declare global {
  interface Window {
    YT?: YTNamespace & { loaded?: number }
    onYouTubeIframeAPIReady?: () => void
  }
}

let loading: Promise<YTNamespace> | null = null

/** The IFrame API, loaded on first use. */
export function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (!loading)
    loading = new Promise((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady
      window.onYouTubeIframeAPIReady = () => {
        prev?.()
        resolve(window.YT!)
      }
      const s = document.createElement('script')
      s.src = 'https://www.youtube.com/iframe_api'
      s.async = true
      s.onerror = () => {
        loading = null
        reject(new Error('Couldn’t load the YouTube player.'))
      }
      document.head.appendChild(s)
    })
  return loading
}

/** Player settings that strip YouTube's own interface. */
export function bareVars(videoId: string, opts: { muted: boolean; loop: boolean; start?: number }): Record<string, string | number> {
  return {
    autoplay: 1,
    mute: opts.muted ? 1 : 0,
    controls: 0, // no control bar
    disablekb: 1, // no YouTube keyboard shortcuts
    fs: 0, // no fullscreen button (the app has its own)
    iv_load_policy: 3, // no annotations / cards
    cc_load_policy: 0,
    cc_lang_pref: 'zxx', // a "no linguistic content" language → no caption track to show
    rel: 0, // related videos only from the same channel (YouTube no longer allows none)
    playsinline: 1,
    modestbranding: 1,
    ...(opts.loop ? { loop: 1, playlist: videoId } : {}),
    ...(opts.start ? { start: Math.floor(opts.start) } : {}),
    origin: window.location.origin,
  }
}

/** Poster image: the 1280px still when YouTube has one, else the 480px one. */
export const ytPoster = (id: string, big = false) => `https://i.ytimg.com/vi/${id}/${big ? 'maxresdefault' : 'hqdefault'}.jpg`

export const fmtTime = (s: number) => {
  if (!Number.isFinite(s) || s < 0) return '0:00'
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${String(sec).padStart(2, '0')}`
}
