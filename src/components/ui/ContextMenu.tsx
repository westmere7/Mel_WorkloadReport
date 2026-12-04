import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight } from 'lucide-react'
import { cx } from '../../lib/format'

export interface MenuItem {
  label: string
  icon: ReactNode
  onSelect: () => void
  /** Small right-aligned hint (a count, a shortcut). */
  hint?: string
  /** Destructive (red). */
  danger?: boolean
  /** The default action (what a plain click does) — shown in bold. */
  primary?: boolean
  /** Opens a submenu (beside the item) instead of acting; `onSelect` is then unused. */
  submenu?: MenuItem[]
}

/**
 * A right-click menu at the pointer. Portalled and fixed (above modals, so it works in
 * the dashboard's pop-up task list too), nudged back inside the viewport, and closed by
 * a click elsewhere, Escape, scrolling or resizing. ↑/↓ move between items, Enter picks.
 * `groups` are separated by a thin rule.
 */
export function ContextMenu({ x, y, title, groups, onClose }: { x: number; y: number; title?: string; groups: MenuItem[][]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })
  // The open submenu (its parent's label) and which side it opens on.
  const [sub, setSub] = useState<string | null>(null)
  const [subLeft, setSubLeft] = useState(false)

  // Keep it on screen: flip left / up when it would run past the edge.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const pad = 8
    const left = x + width + pad > window.innerWidth ? Math.max(pad, x - width) : x
    setPos({ left, top: y + height + pad > window.innerHeight ? Math.max(pad, y - height) : y })
    // A submenu opens to the right unless that would run off screen.
    setSubLeft(left + width + 200 + pad > window.innerWidth)
    // Focus the menu itself, not its first item — a focused item would look pre-selected.
    // ↓ / ↑ then step into the items.
    el.focus()
  }, [x, y])

  useEffect(() => {
    const close = () => onClose()
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault() // don't also close a modal underneath
        e.stopPropagation()
        onClose()
        return
      }
      const active = document.activeElement as HTMLElement | null
      // → / Enter on a submenu parent opens it (and steps in); ← steps back out.
      if ((e.key === 'ArrowRight' || e.key === 'Enter') && active?.dataset.submenu) {
        e.preventDefault()
        setSub(active.dataset.submenu)
        window.setTimeout(() => ref.current?.querySelector<HTMLButtonElement>('[data-sub-item]')?.focus(), 0)
        return
      }
      if (e.key === 'ArrowLeft' && active?.dataset.subItem !== undefined) {
        e.preventDefault()
        const parent = ref.current?.querySelector<HTMLButtonElement>(`[data-submenu="${sub}"]`)
        setSub(null)
        parent?.focus()
        return
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      // Within an open submenu, ↑/↓ stay in it; otherwise they move through the top level.
      const inSub = active?.dataset.subItem !== undefined
      const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>(inSub ? '[data-sub-item]' : '[role=menuitem]:not([data-sub-item])') ?? [])]
      const i = items.indexOf(document.activeElement as HTMLButtonElement)
      const next = e.key === 'ArrowDown' ? (i + 1) % items.length : i < 0 ? items.length - 1 : (i - 1 + items.length) % items.length
      items[next]?.focus()
    }
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [onClose, sub])

  return createPortal(
    <div
      ref={ref}
      role="menu"
      tabIndex={-1}
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
      // Set apart from the list by surface and border (lighter in dark mode, a firm edge
      // in light mode) with only a soft shadow — never reads as another table row.
      className="fixed z-[90] w-64 rounded-xl outline-none border border-line bg-card p-1 shadow-[0_6px_18px_-6px_rgba(0,0,40,0.22)] dark:border-white/[0.07] dark:bg-subtle dark:shadow-[0_6px_18px_-6px_rgba(0,0,0,0.45)]"
    >
      {title && <p className="truncate px-2.5 pb-1.5 pt-1 text-[11px] font-semibold text-muted">{title}</p>}
      {groups
        .filter((g) => g.length)
        .map((g, gi) => (
          <div key={gi}>
            {gi > 0 && <div className="mx-1.5 my-1 h-px bg-line dark:bg-white/10" />}
            {g.map((it) => (
              <div key={it.label} className="relative" onMouseEnter={() => setSub(it.submenu ? it.label : null)}>
              <button
                type="button"
                role="menuitem"
                aria-haspopup={it.submenu ? 'menu' : undefined}
                aria-expanded={it.submenu ? sub === it.label : undefined}
                data-submenu={it.submenu ? it.label : undefined}
                onClick={() => {
                  if (it.submenu) return setSub(sub === it.label ? null : it.label)
                  onClose()
                  it.onSelect()
                }}
                className={cx(
                  // Focus only paints for keyboard use (focus-visible): the first item is
                  // focused on open, and must not look pre-selected to a mouse user.
                  'group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[13px] outline-none transition',
                  it.primary ? 'font-bold' : 'font-medium',
                  it.danger
                    ? 'text-rmit-red hover:bg-rmit-red/10 focus-visible:bg-rmit-red/10'
                    : 'text-ink hover:bg-navy-50 focus-visible:bg-navy-50 dark:hover:bg-white/10 dark:focus-visible:bg-white/10',
                  it.submenu && sub === it.label && 'bg-navy-50 dark:bg-white/10',
                )}
              >
                <span
                  className={cx(
                    'flex h-4 w-4 shrink-0 items-center justify-center',
                    it.danger ? 'text-rmit-red' : it.primary ? 'text-ink' : 'text-muted group-hover:text-ink group-focus-visible:text-ink',
                  )}
                >
                  {it.icon}
                </span>
                {/* The label always shows in full; a long hint (a squad name) gives way. */}
                <span className="shrink-0">{it.label}</span>
                {it.hint && <span className="ml-auto min-w-0 truncate pl-2 text-right text-[11px] font-normal text-faint">{it.hint}</span>}
                {it.submenu && <ChevronRight className="ml-auto h-3.5 w-3.5 shrink-0 text-faint" />}
              </button>
              {it.submenu && sub === it.label && (
                <div
                  role="menu"
                  aria-label={it.label}
                  className={cx(
                    'absolute -top-1 z-10 w-48 rounded-xl border border-line bg-card p-1 shadow-[0_6px_18px_-6px_rgba(0,0,40,0.22)] dark:border-white/[0.07] dark:bg-subtle dark:shadow-[0_6px_18px_-6px_rgba(0,0,0,0.45)]',
                    subLeft ? 'right-full mr-1.5' : 'left-full ml-1.5',
                  )}
                >
                  {it.submenu.map((s2) => (
                    <button
                      key={s2.label}
                      type="button"
                      role="menuitem"
                      data-sub-item=""
                      onClick={() => {
                        onClose()
                        s2.onSelect()
                      }}
                      className="group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[13px] font-medium text-ink outline-none transition hover:bg-navy-50 focus-visible:bg-navy-50 dark:hover:bg-white/10 dark:focus-visible:bg-white/10"
                    >
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center text-muted group-hover:text-ink group-focus-visible:text-ink">{s2.icon}</span>
                      <span className="shrink-0">{s2.label}</span>
                      {s2.hint && <span className="ml-auto min-w-0 truncate pl-2 text-right text-[11px] font-normal text-faint">{s2.hint}</span>}
                    </button>
                  ))}
                </div>
              )}
              </div>
            ))}
          </div>
        ))}
    </div>,
    document.body,
  )
}
