import { useEffect, useMemo, useRef, useState } from 'react'
import { DOT_COLS, DOT_LEFT, DOT_ROWS, DOT_STEP, DOT_TOP } from '../../lib/worldDots'

export interface MapCountry {
  country: string
  visitors: number
  views: number
}
export interface MapPlace {
  lat: number
  lon: number
  city: string | null
  country: string | null
  visitors: number
  views: number
}

const regionName = (() => {
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'region' })
    return (cc: string) => (cc ? (dn.of(cc) ?? cc) : 'Unknown')
  } catch {
    return (cc: string) => cc || 'Unknown'
  }
})()
export { regionName }

/**
 * Colours per theme. Countries: a sequential ramp in one hue (RMIT red) — light theme light → dark,
 * dark theme dim → bright. Land without visitors: faint dots in the theme's ink.
 */
export const MAP_THEME = {
  light: { base: 'rgba(0,0,84,0.12)', lo: [0xf6, 0xb8, 0xbd], hi: [0xb8, 0x0f, 0x22], glow: '230,30,42', core: '#c8102e', hover: 'rgba(0,0,84,0.85)' },
  dark: { base: 'rgba(150,160,255,0.18)', lo: [0x7a, 0x1f, 0x3c], hi: [0xff, 0x5a, 0x64], glow: '255,110,120', core: '#ffffff', hover: 'rgba(255,255,255,0.9)' },
}
const ramp = (lo: number[], hi: number[], t: number) => {
  const k = Math.max(0, Math.min(1, t))
  const c = lo.map((a, i) => Math.round(a + (hi[i] - a) * k))
  return `rgb(${c[0]},${c[1]},${c[2]})`
}
const mod = (a: number, n: number) => ((a % n) + n) % n

/** The land dots, parsed once (longitude of each dot's centre). */
const DOTS = (() => {
  const out: { lon: number; r: number; cc: string }[] = []
  DOT_ROWS.forEach((row, r) => {
    for (let c = 0; c < DOT_COLS; c++) {
      const cc = row.slice(c * 2, c * 2 + 2)
      if (cc !== '..') out.push({ lon: DOT_LEFT + DOT_STEP / 2 + c * DOT_STEP, r, cc })
    }
  })
  return out
})()
const ROWS = DOT_ROWS.length

/**
 * Insights' big "digital" map: the world as a grid of dots. Countries with visitors light up
 * (stronger = more visitors); cities glow with a soft pulse (bigger = more visitors). It wraps
 * round: drag it sideways (it coasts a little after) to turn the globe. Hover a country or city
 * for its numbers.
 *
 * Smoothness: the whole world is drawn ONCE into an off-screen image (when the data, size or
 * theme changes); panning just slides that image (copies either side for the wrap). Pulses and
 * the hover highlight are drawn on a second canvas each frame.
 */
export function DotMap({
  countries,
  places,
  dark,
  focusLon = 125,
  focusX = 0.4,
  fill = 0.86,
  className,
  style,
}: {
  countries: MapCountry[]
  places: MapPlace[]
  dark: boolean
  /** The longitude placed at `focusX` (fraction of the width) when the map opens. */
  focusLon?: number
  focusX?: number
  /** How much of the height the map takes. */
  fill?: number
  /** Must position the box (absolute/fixed + a size); the canvases fill it. */
  className?: string
  style?: React.CSSProperties
}) {
  const th = MAP_THEME[dark ? 'dark' : 'light']
  const box = useRef<HTMLDivElement>(null)
  const base = useRef<HTMLCanvasElement>(null)
  const top = useRef<HTMLCanvasElement>(null)
  const world = useRef<HTMLCanvasElement | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [tip, setTip] = useState<{ x: number; y: number; title: string; v: number; n: number } | null>(null)
  const live = useRef({ pan: 0, vel: 0, dragging: false, lastX: 0, lastT: 0, hoverCc: '', dirty: true })
  const byCountry = useMemo(() => new Map(countries.filter((c) => c.country).map((c) => [c.country, c])), [countries])
  const maxVisitors = useMemo(() => Math.max(1, ...countries.map((c) => c.visitors)), [countries])
  const maxPlace = useMemo(() => Math.max(1, ...places.map((p) => p.visitors)), [places])

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Geometry: the map's height is `fill` of the box; its width follows (and wraps round).
  const cell = size.h ? (size.h * fill) / ROWS : 0
  const mapW = cell * DOT_COLS
  const oy = (size.h - cell * ROWS) / 2
  /** x of a longitude inside the world image (0 … mapW); the image starts at focusLon − 180. */
  const imgX = (lon: number) => mod(((lon - (focusLon - 180)) / 360) * mapW, mapW)
  /** Where the world image's left edge sits on screen (before wrapping). */
  const origin = () => focusX * size.w - mapW / 2 + live.current.pan

  // 1 · The world image (off screen), drawn when data / size / theme change.
  useEffect(() => {
    if (!cell) return
    const dpr = window.devicePixelRatio || 1
    const cv = (world.current ??= document.createElement('canvas'))
    cv.width = Math.ceil(mapW * dpr)
    cv.height = Math.ceil(size.h * dpr)
    const ctx = cv.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, mapW, size.h)
    const rad = Math.max(0.8, cell * 0.33)
    for (const d of DOTS) {
      const hit = byCountry.get(d.cc)
      ctx.fillStyle = hit ? ramp(th.lo, th.hi, Math.sqrt(hit.visitors / maxVisitors)) : th.base
      ctx.beginPath()
      ctx.arc(imgX(d.lon), oy + (d.r + 0.5) * cell, hit ? rad * 1.12 : rad, 0, Math.PI * 2)
      ctx.fill()
    }
    live.current.dirty = true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, cell, byCountry, maxVisitors, dark, focusLon])

  // 2 · The frame loop: slide the world image, coast after a drag, draw pulses + hover.
  useEffect(() => {
    const cvB = base.current
    const cvT = top.current
    if (!cvB || !cvT || !cell) return
    const dpr = window.devicePixelRatio || 1
    for (const cv of [cvB, cvT]) {
      cv.width = Math.round(size.w * dpr)
      cv.height = Math.round(size.h * dpr)
      cv.getContext('2d')!.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    const b = cvB.getContext('2d')!
    const t = cvT.getContext('2d')!
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const pts = places.slice(0, 150).map((p) => ({ ix: imgX(p.lon), y: oy + ((DOT_TOP - p.lat) / DOT_STEP + 0.5) * cell, r: 2.2 + Math.sqrt(p.visitors / maxPlace) * 7 }))
    const s = live.current
    s.dirty = true
    let raf = 0
    let prev = performance.now()
    /** Every on-screen copy of an image-x (the world repeats every mapW). */
    const copies = (x: number, pad: number, fn: (sx: number) => void) => {
      for (let sx = mod(origin() + x, mapW) - mapW; sx < size.w + pad; sx += mapW) if (sx > -pad) fn(sx)
    }
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - prev) / 1000)
      prev = now
      if (!s.dragging && Math.abs(s.vel) > 4) {
        s.pan += s.vel * dt
        s.vel *= Math.exp(-3.2 * dt)
        s.dirty = true
      }
      if (s.dirty && world.current) {
        s.dirty = false
        b.clearRect(0, 0, size.w, size.h)
        for (let x0 = mod(origin(), mapW) - mapW; x0 < size.w; x0 += mapW) b.drawImage(world.current, x0, 0, mapW, size.h)
      }
      t.clearRect(0, 0, size.w, size.h)
      if (s.hoverCc) {
        t.fillStyle = th.hover
        const rad = Math.max(0.8, cell * 0.36)
        for (const d of DOTS) {
          if (d.cc !== s.hoverCc) continue
          const y = oy + (d.r + 0.5) * cell
          copies(imgX(d.lon), 4, (x) => {
            t.beginPath()
            t.arc(x, y, rad, 0, Math.PI * 2)
            t.fill()
          })
        }
      }
      pts.forEach((q, i) =>
        copies(q.ix, 40, (x) => {
          const g = t.createRadialGradient(x, q.y, 0, x, q.y, q.r * 3.2)
          g.addColorStop(0, `rgba(${th.glow},0.5)`)
          g.addColorStop(1, `rgba(${th.glow},0)`)
          t.fillStyle = g
          t.beginPath()
          t.arc(x, q.y, q.r * 3.2, 0, Math.PI * 2)
          t.fill()
          if (!reduced) {
            const k = mod(now / 2400 + i * 0.137, 1)
            t.strokeStyle = `rgba(${th.glow},${(1 - k) * 0.7})`
            t.lineWidth = 1.2
            t.beginPath()
            t.arc(x, q.y, q.r + k * q.r * 2.6, 0, Math.PI * 2)
            t.stroke()
          }
          t.fillStyle = th.core
          t.beginPath()
          t.arc(x, q.y, Math.max(1.6, q.r * 0.42), 0, Math.PI * 2)
          t.fill()
        }),
      )
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, cell, places, maxPlace, dark, focusLon, focusX])

  /** What's under a screen point: a city (within its glow), else a country. */
  const pick = (x: number, y: number): { place?: MapPlace; cc?: string } => {
    let near: MapPlace | undefined
    let best = 14
    for (const p of places.slice(0, 150)) {
      const py = oy + ((DOT_TOP - p.lat) / DOT_STEP + 0.5) * cell
      const dx = mod(origin() + imgX(p.lon) - x + mapW / 2, mapW) - mapW / 2 // to the nearest copy
      const d = Math.hypot(dx, py - y)
      if (d < best) {
        best = d
        near = p
      }
    }
    if (near) return { place: near }
    const lon = mod(focusLon - 180 + (mod(x - origin(), mapW) / mapW) * 360 + 180, 360) - 180
    const c = Math.floor((lon - DOT_LEFT) / DOT_STEP)
    const r = Math.floor((y - oy) / cell)
    const cc = r >= 0 && r < ROWS && c >= 0 && c < DOT_COLS ? DOT_ROWS[r].slice(c * 2, c * 2 + 2) : '..'
    return cc !== '..' ? { cc } : {}
  }

  const onDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const s = live.current
    s.dragging = true
    s.lastX = e.clientX
    s.lastT = performance.now()
    s.vel = 0
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onMove = (e: React.PointerEvent) => {
    const s = live.current
    const rect = box.current!.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top
    if (s.dragging) {
      const now = performance.now()
      const dx = e.clientX - s.lastX
      s.pan += dx
      s.vel = s.vel * 0.6 + (dx / (Math.max(1, now - s.lastT) / 1000)) * 0.4
      s.lastX = e.clientX
      s.lastT = now
      s.dirty = true
      s.hoverCc = ''
      setTip(null)
      return
    }
    if (!cell) return
    const hit = pick(x, y)
    s.hoverCc = hit.cc ?? ''
    if (hit.place) {
      const pl = hit.place
      setTip({ x, y, title: [pl.city, pl.country && regionName(pl.country)].filter(Boolean).join(', ') || 'Somewhere', v: pl.visitors, n: pl.views })
    } else if (hit.cc) {
      const c = byCountry.get(hit.cc)
      setTip({ x, y, title: regionName(hit.cc), v: c?.visitors ?? 0, n: c?.views ?? 0 })
    } else setTip(null)
  }
  const onUp = () => {
    const s = live.current
    if (!s.dragging) return
    s.dragging = false
    s.vel = Math.max(-3000, Math.min(3000, s.vel))
    if (performance.now() - s.lastT > 80) s.vel = 0 // held still before letting go: no coast
  }

  return (
    <div
      ref={box}
      className={className}
      style={{ touchAction: 'pan-y', ...style }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onPointerLeave={() => {
        live.current.hoverCc = ''
        setTip(null)
      }}
    >
      <canvas ref={base} className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing" aria-hidden />
      <canvas ref={top} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />
      {tip && (
        <div
          className="pointer-events-none absolute z-10 min-w-[150px] rounded-lg bg-card px-3 py-2 text-xs text-ink shadow-xl ring-1 ring-line"
          style={{ left: Math.min(tip.x + 14, size.w - 170), top: Math.max(tip.y - 58, 4) }}
        >
          <p className="font-bold">{tip.title}</p>
          <p className="mt-0.5 tabular-nums">
            {tip.v.toLocaleString()} visitor{tip.v === 1 ? '' : 's'} · {tip.n.toLocaleString()} view{tip.n === 1 ? '' : 's'}
          </p>
        </div>
      )}
    </div>
  )
}
