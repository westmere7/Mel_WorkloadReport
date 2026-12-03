import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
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

  // Keep it on screen: flip left / up when it would run past the edge.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const pad = 8
    setPos({
      left: x + width + pad > window.innerWidth ? Math.max(pad, x - width) : x,
      top: y + height + pad > window.innerHeight ? Math.max(pad, y - height) : y,
    })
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
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]') ?? [])]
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
  }, [onClose])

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
              <button
                key={it.label}
                type="button"
                role="menuitem"
                onClick={() => {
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
              </button>
            ))}
          </div>
        ))}
    </div>,
    document.body,
  )
}
