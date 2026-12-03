import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search } from 'lucide-react'
import { MIcon } from './MIcon'
import { MATERIAL_ICON_GROUPS, iconLabel, safeIcon } from '../../lib/materialIcons'
import { cx } from '../../lib/format'

/** A square button showing a Material icon; click opens a searchable grid to pick another. */
export function IconPicker({
  value,
  onChange,
  label = 'Icon',
  disabled,
  size = 'md',
}: {
  value: string
  onChange: (icon: string) => void
  label?: string
  disabled?: boolean
  /** 'sm': a 24px round button that sits inside a chip. */
  size?: 'md' | 'sm'
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const current = safeIcon(value)

  // Place the panel under the button (flips above / clamps when near the viewport edge).
  useLayoutEffect(() => {
    if (!open || !btn.current) return
    const place = () => {
      const r = btn.current!.getBoundingClientRect()
      const W = 328, H = 340
      const left = Math.max(8, Math.min(r.left, window.innerWidth - W - 8))
      const top = r.bottom + 6 + H > window.innerHeight && r.top - 6 - H > 8 ? r.top - 6 - H : r.bottom + 6
      setPos({ left, top })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => {
      const t = e.target as Node
      if (!pop.current?.contains(t) && !btn.current?.contains(t)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
        btn.current?.focus()
      }
    }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('mousedown', down)
      document.removeEventListener('keydown', key, true)
    }
  }, [open])

  const groups = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/\s+/g, '_')
    if (!s) return MATERIAL_ICON_GROUPS
    return MATERIAL_ICON_GROUPS.map((g) => ({ ...g, icons: g.icons.filter((i) => i.includes(s)) })).filter((g) => g.icons.length)
  }, [q])

  const pick = (icon: string) => {
    onChange(icon)
    setOpen(false)
    setQ('')
    btn.current?.focus()
  }

  return (
    <>
      <button
        ref={btn}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${iconLabel(current)} — change`}
        title={`${iconLabel(current)} — click to change`}
        className={cx(
          'flex shrink-0 items-center justify-center border text-ink transition disabled:opacity-50',
          size === 'sm' ? 'h-6 w-6 rounded-full' : 'h-9 w-9 rounded-lg',
          open
            ? 'border-brand-500 bg-brand-500/10 text-brand-600'
            : size === 'sm'
              ? 'border-transparent bg-subtle hover:border-ink/30'
              : 'border-line bg-subtle hover:border-ink/30',
        )}
      >
        <MIcon name={current} size={size === 'sm' ? 15 : 20} />
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={pop}
            role="dialog"
            aria-label="Pick an icon"
            style={{ left: pos.left, top: pos.top, width: 328 }}
            className="fixed z-[80] flex max-h-[340px] flex-col overflow-hidden rounded-xl border border-line bg-card shadow-lg"
          >
            <label className="flex items-center gap-2 border-b border-line px-3 py-2">
              <Search className="h-4 w-4 shrink-0 text-faint" />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search icons"
                aria-label="Search icons"
                className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-faint"
              />
            </label>
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {groups.length === 0 && <p className="px-1 py-6 text-center text-xs text-muted">No icon matches “{q}”.</p>}
              {groups.map((g) => (
                <div key={g.label} className="mb-2 last:mb-0">
                  <p className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-faint">{g.label}</p>
                  <div className="grid grid-cols-8 gap-0.5">
                    {g.icons.map((i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => pick(i)}
                        title={iconLabel(i)}
                        aria-label={iconLabel(i)}
                        aria-pressed={i === current}
                        className={cx(
                          'flex h-9 w-9 items-center justify-center rounded-lg transition',
                          i === current ? 'bg-brand-500 text-white' : 'text-ink hover:bg-subtle',
                        )}
                      >
                        <MIcon name={i} size={20} fill={i === current} />
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
