import { useEffect, useRef, useState } from 'react'
import { ytPoster } from '../../lib/youtube'
import { cx } from '../../lib/format'

/**
 * A YouTube video's still, filling its box with NO black bars.
 *
 * YouTube's stills are 16:9 (or 4:3) pictures. A video of another shape (9:16, 1:1, 6:5…) is
 * sometimes drawn into them with black bars at the sides or top and bottom — and sometimes
 * cropped edge to edge instead (most vertical Shorts). Knowing the video's exact proportions
 * (`ratio`, width ÷ height), this looks where bars WOULD be once the still has loaded; if they're
 * really there (near-black), it zooms the picture just enough for the video itself to cover the
 * box. No ratio, or no bars → an ordinary `object-cover` still.
 *
 * The `<img>` is absolutely positioned to fill its parent (give the parent a size, `relative`
 * and `overflow-hidden`); `className` adds to it.
 */
export function Poster({
  videoId,
  ratio,
  big = false,
  src: srcOverride,
  className,
  onLoad,
  onError,
  loading = 'lazy',
}: {
  videoId: string
  ratio?: number
  big?: boolean
  /** Use this still instead (YtPlayer falls back to the smaller one when the big one is missing). */
  src?: string
  className?: string
  onLoad?: (e: React.SyntheticEvent<HTMLImageElement>) => void
  onError?: () => void
  loading?: 'lazy' | 'eager'
}) {
  const img = useRef<HTMLImageElement>(null)
  // The video's picture inside the still, as fractions of the still (1 = no bars that way).
  const [content, setContent] = useState<{ fw: number; fh: number } | null>(null)
  const [box, setBox] = useState<{ w: number; h: number } | null>(null)
  const src = srcOverride ?? ytPoster(videoId, big)

  useEffect(() => {
    const el = img.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const measure = (el: HTMLImageElement) => {
    const nw = el.naturalWidth
    const nh = el.naturalHeight
    if (!ratio || !nw || !nh || nw <= 120) return setContent(null)
    const T = nw / nh
    if (Math.abs(ratio - T) / T < 0.04) return setContent(null) // same shape: nothing to fix
    try {
      const c = document.createElement('canvas')
      c.width = nw
      c.height = nh
      const ctx = c.getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(el, 0, 0)
      // Average brightness of a 3-pixel-wide column / row.
      const lum = (x: number, y: number, w: number, h: number) => {
        const d = ctx.getImageData(x, y, w, h).data
        let sum = 0
        for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114
        return sum / (d.length / 4)
      }
      const DARK = 22
      if (ratio < T) {
        // Narrower video: bars would be at the sides.
        const fw = ratio / T
        const bar = ((1 - fw) / 2) * nw
        if (bar < 3) return setContent(null)
        const x = Math.max(0, Math.floor(bar / 2) - 1)
        const barred = lum(x, Math.floor(nh * 0.1), 3, Math.floor(nh * 0.8)) < DARK && lum(nw - x - 3, Math.floor(nh * 0.1), 3, Math.floor(nh * 0.8)) < DARK
        setContent(barred ? { fw, fh: 1 } : null)
      } else {
        // Wider video: bars would be at the top and bottom.
        const fh = T / ratio
        const bar = ((1 - fh) / 2) * nh
        if (bar < 3) return setContent(null)
        const y = Math.max(0, Math.floor(bar / 2) - 1)
        const barred = lum(Math.floor(nw * 0.1), y, Math.floor(nw * 0.8), 3) < DARK && lum(Math.floor(nw * 0.1), nh - y - 3, Math.floor(nw * 0.8), 3) < DARK
        setContent(barred ? { fw: 1, fh } : null)
      }
    } catch {
      setContent(null) // pixels unreadable — keep the plain still
    }
  }

  // A new still or newly known proportions: check again (now, if the still has already loaded).
  useEffect(() => {
    const el = img.current
    if (el?.complete && el.naturalWidth) measure(el)
    else setContent(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, ratio])

  // Zoom (on top of object-cover) so the video's own picture covers the box.
  let zoom = 1
  if (content && box && img.current) {
    const nw = img.current.naturalWidth
    const nh = img.current.naturalHeight
    const s0 = Math.max(box.w / nw, box.h / nh) // what object-cover already does
    zoom = Math.max(1, box.w / (nw * content.fw * s0), box.h / (nh * content.fh * s0))
  }

  return (
    <img
      ref={img}
      src={src}
      alt=""
      crossOrigin="anonymous"
      loading={loading}
      decoding="async"
      onLoad={(e) => {
        measure(e.currentTarget)
        onLoad?.(e)
      }}
      onError={onError}
      style={zoom > 1.001 ? { transform: `scale(${(zoom * 1.01).toFixed(4)})` } : undefined}
      className={cx('absolute inset-0 h-full w-full object-cover', className)}
    />
  )
}
