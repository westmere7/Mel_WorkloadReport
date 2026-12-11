import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { YT_STATE, bareVars, loadYouTubeApi, ytPoster, type YTPlayer } from '../../lib/youtube'
import { cx } from '../../lib/format'
import { Poster } from './Poster'

/**
 * A YouTube video with YouTube's interface removed — for the Videos Hub.
 *
 *  · fills its (positioned) parent like `object-fit: cover`, scaled up by `crop` so the
 *    edges where YouTube draws its title / logo fall outside the box — rendered at a
 *    fixed large size (`base`) and scaled, so that chrome stays small whatever the box;
 *  · never paused-then-resumed by the hub: a resumed YouTube player re-draws its whole
 *    interface for a few seconds, so callers re-mount (with `start`) instead;
 *  · takes no pointer input (no hover title bar, no click-through to YouTube) — the
 *    hub draws its own controls;
 *  · shows the video's poster until it is genuinely PLAYING, then fades the video in,
 *    so YouTube's loading spinner and start-up title never show.
 */
/** YouTube's caption layer is part of its interface — keep it off. */
function noCaptions(p: YTPlayer) {
  try {
    p.unloadModule?.('captions')
    p.unloadModule?.('cc')
  } catch {
    /* module not loaded */
  }
}

// ── Random start (the hub's cover) ──────────────────────────────────────────
// YouTube only says how long a video is once it's playing, so lengths are remembered per
// browser: the next time, the random start goes straight into the player (no seek).
const DUR_KEY = 'mwr.yt.durations'
function cachedDuration(id: string): number {
  try {
    const d = (JSON.parse(localStorage.getItem(DUR_KEY) || '{}') as Record<string, number>)[id]
    return typeof d === 'number' && d > 0 ? d : 0
  } catch {
    return 0
  }
}
function rememberDuration(id: string, seconds: number) {
  try {
    const all = JSON.parse(localStorage.getItem(DUR_KEY) || '{}') as Record<string, number>
    all[id] = Math.round(seconds)
    const keys = Object.keys(all)
    if (keys.length > 400) for (const k of keys.slice(0, keys.length - 400)) delete all[k]
    localStorage.setItem(DUR_KEY, JSON.stringify(all))
  } catch {
    /* storage full / off — just seek each time */
  }
}
/** A random point: past the intro (8% in, never before `base`), and at least `tail` seconds
 *  before the end. Too short for that → `base`. */
function pickStart(duration: number, tail: number, base: number) {
  const lo = Math.max(base, duration * 0.08)
  const hi = duration - tail
  return hi - lo < 5 ? base : Math.floor(lo + Math.random() * (hi - lo))
}

export function YtPlayer({
  videoId,
  muted = true,
  loop = true,
  start = 0,
  reveal = 250,
  crop = 1.24,
  base = 1280,
  ratio,
  fit = 'cover',
  bigPoster = false,
  onPlayer,
  onState,
  onShown,
  className,
  randomStart,
}: {
  /** Start at a random point instead of `start`, leaving at least this many seconds before the
   *  end (the cover: its rotation time plus a margin). The jump happens before the video is
   *  shown; a video that reaches its end loops from the same point. */
  randomStart?: number
  videoId: string
  muted?: boolean
  loop?: boolean
  /** Seconds to start (and loop back) from — skips slates / rating cards. */
  start?: number
  /**
   * Ms after PLAYING before the video is shown (just enough to skip the first frame).
   * YouTube draws its title, "more videos", logo and a centre pause button for the first
   * ~3 s of EVERY playback (checked with a bare embed too). Rendering at `base` and
   * cropping pushes all of it out of view except that pause button, which a large `base`
   * (the hub uses 5120) shrinks to a speck — so the video can show at once.
   */
  reveal?: number
  /** Called once the video is actually showing. */
  onShown?: () => void
  /** Extra zoom beyond "cover", trimming YouTube's edge chrome. */
  crop?: number
  /** The video's exact proportions (width ÷ height). YouTube draws a non-16:9 video inside its
   *  16:9 frame with black bars; knowing this, the frame is enlarged so the video ITSELF covers
   *  the box — no bars. Unknown → treated as 16:9. */
  ratio?: number
  /** 'cover' (default): the video fills the box, cropped. 'contain': a video of another shape plays
   *  WHOLE in the middle of the box, with a blurred copy of its picture filling the rest (like
   *  YouTube's own stills) — for previews whose frame mustn't change. */
  fit?: 'cover' | 'contain'
  /**
   * The width the iframe is actually rendered at before being scaled to fit. YouTube
   * draws its title bar and logo at a fixed pixel size, so rendering big and scaling
   * down shrinks them into the cropped margin — even on a small card. (Also sets the
   * quality YouTube streams: 1280 → 720p, 1920 → 1080p.)
   */
  base?: number
  bigPoster?: boolean
  onPlayer?: (p: YTPlayer | null) => void
  onState?: (state: number) => void
  className?: string
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<YTPlayer | null>(null)
  const [shown, setShown] = useState(false)
  const [size, setSize] = useState({ w: 0, h: 0 })
  // 'contain': the area the video's picture takes inside the box (null = it fills the box).
  const [pic, setPic] = useState<{ w: number; h: number } | null>(null)
  const [posterSrc, setPosterSrc] = useState(ytPoster(videoId, bigPoster))
  // Latest callbacks/props without re-creating the player.
  const live = useRef({ onPlayer, onState, onShown, loop, start, muted, reveal, randomStart })
  live.current = { onPlayer, onState, onShown, loop, start, muted, reveal, randomStart }
  // The random start picked for this video (kept across loops; picked afresh for a new video).
  const chosen = useRef<{ id: string; at: number } | null>(null)
  // Bumped when a looping video ends: a FRESH player loops it (a resumed one would redraw YouTube's interface).
  const [cycle, setCycle] = useState(0)

  // Cover sizing: the video's picture (its own proportions, `ratio`) at least as big as the box on
  // both sides, inside YouTube's 16:9 frame — times `crop`.
  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const r = ratio && ratio > 0 ? ratio : 16 / 9
    const measure = () => {
      const { width, height } = el.getBoundingClientRect()
      // 'contain' with a differently shaped video: the picture fits inside the box, whole.
      const inside = fit === 'contain' && height > 0 && Math.abs(r - width / height) / (width / height) > 0.03
      const area = inside ? { w: Math.min(width, height * r), h: Math.min(width, height * r) / r } : null
      setPic(area)
      const bw = area ? area.w : width
      const bh = area ? area.h : height
      const ph = Math.max(bh, bw / r) // the picture's height when it covers its area
      // The 16:9 frame that holds a picture that size (narrower videos: same height; wider: same width).
      const w = (r <= 16 / 9 ? (ph * 16) / 9 : ph * r) * crop
      setSize({ w, h: (w * 9) / 16 })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [crop, ratio, fit])

  useEffect(() => {
    setShown(false)
    setPosterSrc(ytPoster(videoId, bigPoster))
    let cancelled = false
    let fadeTimer = 0
    const host = hostRef.current
    if (!host) return
    // The API replaces the element it's given — hand it a throwaway child, never a node React owns.
    const mount = document.createElement('div')
    host.appendChild(mount)
    // Random start: known length → straight in; unknown → start at `start`, then (still hidden)
    // read the length on the first PLAYING and jump.
    const tail = live.current.randomStart
    let startAt = live.current.start
    let needPick = false
    let seekingTo = -1
    let seekPoll = 0
    if (tail !== undefined) {
      if (chosen.current?.id !== videoId) {
        const d = cachedDuration(videoId)
        chosen.current = d ? { id: videoId, at: pickStart(d, tail, live.current.start) } : null
        needPick = !d
      }
      if (chosen.current) startAt = chosen.current.at
    }
    const reveal = () => {
      window.clearTimeout(fadeTimer)
      fadeTimer = window.setTimeout(() => {
        if (cancelled) return
        setShown(true)
        live.current.onShown?.()
      }, live.current.reveal)
    }
    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return
        const p = new YT.Player(mount, {
          videoId,
          host: 'https://www.youtube-nocookie.com',
          width: '100%',
          height: '100%',
          playerVars: bareVars(videoId, { muted: live.current.muted, loop: live.current.loop, start: startAt }),
          events: {
            onReady: (e) => {
              if (cancelled) return
              const f = e.target.getIframe()
              f.style.pointerEvents = 'none'
              f.setAttribute('tabindex', '-1')
              f.setAttribute('aria-hidden', 'true')
              if (live.current.muted) e.target.mute()
              noCaptions(e.target)
              // No playVideo() here: autoplay starts it, and a play call on a ready player counts as a resume.
              playerRef.current = e.target
              live.current.onPlayer?.(e.target)
            },
            onStateChange: (e) => {
              if (cancelled) return
              live.current.onState?.(e.data)
              if (e.data === YT_STATE.PLAYING) {
                noCaptions(e.target)
                // First play with an unknown length: learn it, pick, and jump — before showing.
                if (needPick) {
                  needPick = false
                  const d = e.target.getDuration()
                  if (d > 0 && tail !== undefined) {
                    rememberDuration(videoId, d)
                    const at = pickStart(d, tail, live.current.start)
                    chosen.current = { id: videoId, at }
                    if (at > startAt + 2) {
                      // Jump, then reveal once the clock has actually got there (YouTube can
                      // report PLAYING before it has) — or after 4 s whatever happens.
                      seekingTo = at
                      const p = e.target
                      const t0 = Date.now()
                      p.seekTo(at, true)
                      window.clearInterval(seekPoll)
                      seekPoll = window.setInterval(() => {
                        if (cancelled) return window.clearInterval(seekPoll)
                        let now = 0
                        let state = -1
                        try {
                          now = p.getCurrentTime()
                          state = p.getPlayerState()
                        } catch {
                          /* not ready */
                        }
                        if ((now >= at - 1 && state === YT_STATE.PLAYING) || Date.now() - t0 > 4000) {
                          window.clearInterval(seekPoll)
                          seekingTo = -1
                          reveal()
                        }
                      }, 150)
                      return
                    }
                  }
                }
                // On the way to the random point: the poll above reveals it.
                if (seekingTo >= 0) return
                reveal()
              }
              // Loop from `start` with a fresh player — never rest on YouTube's end screen.
              if (e.data === YT_STATE.ENDED && live.current.loop) {
                setShown(false)
                setCycle((c) => c + 1)
              }
            },
          },
        })
        playerRef.current = p
      })
      .catch(() => {
        /* poster stays — the hub still works as a gallery */
      })
    return () => {
      cancelled = true
      window.clearTimeout(fadeTimer)
      window.clearInterval(seekPoll)
      live.current.onPlayer?.(null)
      try {
        playerRef.current?.destroy()
      } catch {
        /* already gone */
      }
      playerRef.current = null
      host.innerHTML = ''
    }
  }, [videoId, bigPoster, cycle])

  // Follow `muted` after start-up.
  useEffect(() => {
    const p = playerRef.current
    if (!p) return
    try {
      if (muted) p.mute()
      else p.unMute()
    } catch {
      /* not ready yet */
    }
  }, [muted])

  return (
    <div ref={boxRef} className={cx('absolute inset-0 overflow-hidden bg-black', className)}>
      {/* 'contain': a blurred copy of the picture fills the box around the video (fades in with it). */}
      {pic && (
        <img
          src={posterSrc}
          alt=""
          aria-hidden
          className={cx('pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover blur-2xl brightness-75 transition-opacity duration-700', shown ? 'opacity-100' : 'opacity-0')}
        />
      )}
      {/* The video's own area: the whole box, or (contain) just the picture's, centred — clipping YouTube's frame to it. */}
      <div
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-hidden"
        style={pic ? { width: pic.w, height: pic.h } : { width: '100%', height: '100%' }}
      >
        <div
          ref={hostRef}
          aria-hidden
          className={cx('absolute left-1/2 top-1/2 origin-center transition-opacity duration-700', shown ? 'opacity-100' : 'opacity-0')}
          style={{ width: base, height: (base * 9) / 16, transform: `translate(-50%, -50%) scale(${size.w / base || 0})` }}
        />
      </div>
      <Poster
        videoId={videoId}
        ratio={ratio}
        src={posterSrc}
        loading="eager"
        onError={() => bigPoster && setPosterSrc(ytPoster(videoId))}
        // No 1280px still → YouTube serves a 120px grey placeholder instead of an error.
        onLoad={(e) => bigPoster && e.currentTarget.naturalWidth <= 120 && setPosterSrc(ytPoster(videoId))}
        className={cx('pointer-events-none transition-opacity duration-700', shown ? 'opacity-0' : 'opacity-100')}
      />
    </div>
  )
}
