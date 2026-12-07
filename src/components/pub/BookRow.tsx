import { memo, useEffect, useRef } from 'react'
import { pubUrl, type Publication } from '../../lib/publications'

/**
 * PublicationShelf's showcase row: covers on a curve WRAPPED AROUND THE VIEWER — the inside of a
 * cylinder whose axis is the camera. Every cover is the same distance away and turned to face
 * the camera, evenly spaced along the curve (so the gaps are all the same); on screen the side
 * ones come out larger and angled. It drifts on its own while idle, follows a drag 1:1 (mouse or
 * finger) and coasts on after it, then settles back into the drift. On arrival it comes in fast
 * and slows smoothly into that drift.
 *
 * Smoothness: ONE requestAnimationFrame loop moves every cover by writing its transform
 * directly (no React renders while it runs). The list repeats to fill the row, so it never
 * runs out; a slot that leaves one side re-enters on the other.
 */
export const BookRow = memo(function BookRow({
  pubs,
  compact = false,
  size,
  onHover,
  onOpen,
}: {
  pubs: Publication[]
  /** Cover width in px (the page sizes it from the screen's height). */
  size?: number
  /** Phones: smaller covers and a softer curve. */
  compact?: boolean
  onHover: (p: Publication | null) => void
  onOpen: (p: Publication) => void
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const slots = useRef<(HTMLDivElement | null)[]>([])
  // Live state for the loop (never triggers renders).
  const st = useRef({ offset: 0, vel: 0, dragging: false, lastX: 0, lastT: 0, moved: 0, hovering: false, idleAt: 0, width: 1200 })
  const cardW = size ?? (compact ? 150 : 236)
  const gap = Math.round(cardW * 0.07)
  const stride = cardW + gap
  const cardH = Math.round((cardW * 906) / 640)
  const auto = compact ? 26 : 34 // px per second while idle
  const reduced = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  // How many slots: enough to cover the row plus a cover either side, in whole runs of the list.
  const n = Math.max(1, pubs.length)
  // Enough covers to fill the curve even on very wide screens (the visible arc is ~1.25 × width).
  const need = Math.ceil(4000 / stride) + 2
  const copies = Math.max(1, Math.ceil(need / n))
  const count = n * copies

  useEffect(() => {
    const el = wrap.current
    if (!el || !pubs.length) return
    const s = st.current
    const measure = () => (s.width = el.clientWidth)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)

    let raf = 0
    let prev = performance.now()
    const total = count * stride
    // The cylinder: radius R = the camera's distance (perspective), so the camera sits on its
    // axis. R is set so the row's edges are ~`edge` radians round the curve.
    const edge = compact ? 0.62 : 0.78
    const radius = () => Math.max(400, s.width / 2 / Math.tan(edge))
    // Arrival: start quick and glide down to the drift (a long, gentle ease — no snap).
    const introEnd = prev + 2600
    if (!reduced) s.vel = compact ? 700 : 1100
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - prev) / 1000)
      prev = now
      if (!s.dragging) {
        // Coast after a drag (friction), then ease into the drift — or to a stop while hovered.
        const idle = !s.hovering && (s.idleAt === 0 || now - s.idleAt > 900) && !reduced
        const target = idle ? auto : 0
        const intro = now < introEnd && !s.hovering && s.idleAt === 0
        const k = intro ? 1.25 : Math.abs(s.vel) > Math.abs(target) + 30 ? 2.6 : 1.8 // stronger braking at speed
        s.vel += (target - s.vel) * (1 - Math.exp(-k * dt))
        s.offset += s.vel * dt
      }
      const R = radius()
      if (el.style.perspective !== `${R.toFixed(0)}px`) el.style.perspective = `${R.toFixed(0)}px`
      for (let i = 0; i < count; i++) {
        const node = slots.current[i]
        if (!node) continue
        // Where this cover is along the curve (arc length from the centre), wrapped so covers
        // leaving one side come round again on the other.
        const a = ((((i * stride - s.offset) % total) + total) % total) - total / 2
        const phi = a / R // its angle round the viewer
        // Off screen past the edge (a cover's half-width beyond it): skip it entirely.
        if (Math.abs(phi) > edge + (cardW / 2 + gap) / R + 0.04) {
          if (node.style.visibility !== 'hidden') node.style.visibility = 'hidden'
          continue
        }
        if (node.style.visibility === 'hidden') node.style.visibility = ''
        // On the cylinder: across by R·sinφ, towards the viewer by R·(1−cosφ), turned to face them.
        const x = R * Math.sin(phi)
        const z = R * (1 - Math.cos(phi))
        node.style.transform = `translate3d(${x.toFixed(2)}px,0,${z.toFixed(2)}px) rotateY(${(-phi * 180 / Math.PI).toFixed(3)}deg)`
        node.style.zIndex = String(1000 - Math.round(Math.abs(phi) * 500))
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [count, stride, cardW, gap, compact, auto, reduced, pubs.length])

  // ── Drag (mouse or touch): 1:1 while held, then a coast at the release speed. ──
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const s = st.current
    s.dragging = true
    s.lastX = e.clientX
    s.lastT = performance.now()
    s.moved = 0
    s.vel = 0
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const s = st.current
    if (!s.dragging) return
    const now = performance.now()
    const dx = e.clientX - s.lastX
    s.offset -= dx
    s.moved += Math.abs(dx)
    const dt = Math.max(1, now - s.lastT) / 1000
    // Smoothed release speed (px/s), so one jittery frame doesn't fling it.
    s.vel = s.vel * 0.6 + (-dx / dt) * 0.4
    s.lastX = e.clientX
    s.lastT = now
  }
  const endDrag = (e: React.PointerEvent) => {
    const s = st.current
    if (!s.dragging) return
    s.dragging = false
    s.idleAt = performance.now()
    // A short hold-and-release (no real move) is a click: open what's under the pointer.
    if (s.moved < 6) {
      s.vel = 0
      const hit = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest('[data-pub]') as HTMLElement | null
      const p = hit ? pubs[Number(hit.dataset.pub)] : undefined
      if (p) onOpen(p)
    } else {
      s.vel = Math.max(-4000, Math.min(4000, s.vel))
    }
  }

  if (!pubs.length) return null
  return (
    <div
      ref={wrap}
      role="list"
      aria-label="Publications"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerEnter={() => (st.current.hovering = true)}
      onPointerLeave={() => {
        st.current.hovering = false
        st.current.idleAt = performance.now()
        onHover(null)
      }}
      onWheel={(e) => {
        // A sideways trackpad swipe moves the row too.
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
          st.current.offset += e.deltaX
          st.current.idleAt = performance.now()
        }
      }}
      className="relative w-full cursor-grab select-none overflow-x-clip overflow-y-visible active:cursor-grabbing"
      // Clipped only at the sides: the larger side covers (and their shadows) may reach above and below.
      style={{ height: Math.round(cardH * (compact ? 1.14 : 1.2)), touchAction: 'pan-y', transformStyle: 'preserve-3d' }}
    >
      {Array.from({ length: count }, (_, i) => {
        const p = pubs[i % n]
        const v = p.variants[0]
        return (
          <div
            key={i}
            ref={(el) => (slots.current[i] = el)}
            role="listitem"
            data-pub={i % n}
            onPointerEnter={() => onHover(p)}
            className="group absolute left-1/2 top-1/2 will-change-transform"
            style={{ width: cardW, height: cardH, marginTop: -cardH / 2, marginLeft: -cardW / 2, transform: `translate3d(${(i - count / 2) * stride}px,0,0)` }}
          >
            <img
              src={pubUrl(v.cover)}
              alt={p.title}
              draggable={false}
              loading={i < n ? 'eager' : 'lazy'}
              decoding="async"
              // The hovered cover grows a little (mouse only — no sticky hover on touch screens).
              className="h-full w-full rounded-2xl object-cover shadow-[0_18px_40px_-12px_rgba(0,0,0,0.35)] ring-1 ring-black/5 transition-[transform,box-shadow] duration-300 ease-out dark:ring-white/10 [@media(hover:hover)]:group-hover:scale-[1.05] [@media(hover:hover)]:group-hover:shadow-[0_26px_50px_-14px_rgba(0,0,0,0.45)]"
            />
          </div>
        )
      })}
    </div>
  )
})
