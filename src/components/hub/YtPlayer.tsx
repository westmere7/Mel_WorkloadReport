import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { YT_STATE, bareVars, loadYouTubeApi, ytPoster, type YTPlayer } from '../../lib/youtube'
import { cx } from '../../lib/format'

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

export function YtPlayer({
  videoId,
  muted = true,
  loop = true,
  start = 0,
  reveal = 250,
  crop = 1.24,
  base = 1280,
  bigPoster = false,
  onPlayer,
  onState,
  onShown,
  className,
}: {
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
  const [posterSrc, setPosterSrc] = useState(ytPoster(videoId, bigPoster))
  // Latest callbacks/props without re-creating the player.
  const live = useRef({ onPlayer, onState, onShown, loop, start, muted, reveal })
  live.current = { onPlayer, onState, onShown, loop, start, muted, reveal }
  // Bumped when a looping video ends: a FRESH player loops it (a resumed one would redraw YouTube's interface).
  const [cycle, setCycle] = useState(0)

  // Cover sizing: a 16:9 frame at least as big as the box on both sides, times `crop`.
  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const measure = () => {
      const { width, height } = el.getBoundingClientRect()
      const w = Math.max(width, (height * 16) / 9) * crop
      setSize({ w, h: (w * 9) / 16 })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [crop])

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
    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return
        const p = new YT.Player(mount, {
          videoId,
          host: 'https://www.youtube-nocookie.com',
          width: '100%',
          height: '100%',
          playerVars: bareVars(videoId, { muted: live.current.muted, loop: live.current.loop, start: live.current.start }),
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
                window.clearTimeout(fadeTimer)
                fadeTimer = window.setTimeout(() => {
                  if (cancelled) return
                  setShown(true)
                  live.current.onShown?.()
                }, live.current.reveal)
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
      <div
        ref={hostRef}
        aria-hidden
        className={cx('pointer-events-none absolute left-1/2 top-1/2 origin-center transition-opacity duration-700', shown ? 'opacity-100' : 'opacity-0')}
        style={{ width: base, height: (base * 9) / 16, transform: `translate(-50%, -50%) scale(${size.w / base || 0})` }}
      />
      <img
        src={posterSrc}
        alt=""
        onError={() => bigPoster && setPosterSrc(ytPoster(videoId))}
        // No 1280px still → YouTube serves a 120px grey placeholder instead of an error.
        onLoad={(e) => bigPoster && e.currentTarget.naturalWidth <= 120 && setPosterSrc(ytPoster(videoId))}
        className={cx('pointer-events-none absolute inset-0 h-full w-full scale-[1.02] object-cover transition-opacity duration-700', shown ? 'opacity-0' : 'opacity-100')}
      />
    </div>
  )
}
