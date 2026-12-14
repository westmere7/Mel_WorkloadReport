import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Plus, X } from 'lucide-react'
import { useStore } from '../data/store'
import { DEFAULT_SETTINGS } from '../constants'
import { cx } from '../lib/format'

// ─────────────────────────────────────────────────────────────────────────────
// Video "specs": the other versions of a video that sit in its FA folder but aren't
// uploaded — sizes ("9:16") and lengths ("15s"). Presets live in Settings → VideoView
// (dashboard and VideoView alike); each video picks from them.
// ─────────────────────────────────────────────────────────────────────────────

export interface Specs {
  sizes: string[]
  lengths: string[]
}

/** "16:9, 9:16 · 15s, 30s" — '' when none. */
export const specsText = (s: Partial<Specs>) => [s.sizes?.join(', '), s.lengths?.join(', ')].filter(Boolean).join(' · ')

function usePresets(): Specs {
  const { settings } = useStore()
  return settings.videoHub?.specs ?? DEFAULT_SETTINGS.videoHub.specs
}

/** One compact button ("Other versions ▾" / "16:9, 9:16 · 15s"); opens two checklists. */
export function VideoSpecsPicker({
  value,
  onChange,
  block = false,
  label = 'Other versions',
  emptyText = 'Other versions',
  bare = false,
  prefix,
}: {
  value: Specs
  onChange: (v: Specs) => void
  block?: boolean
  label?: string
  /** What the button says when nothing is picked (a list shows "—"). */
  emptyText?: string
  /** Plain text instead of a bordered button — one quiet line (for dense lists). */
  bare?: boolean
  /** Shown first on the line (e.g. the video's own size). */
  prefix?: React.ReactNode
}) {
  const presets = usePresets()
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const W = 260
  const text = specsText(value)

  useLayoutEffect(() => {
    if (!open || !btn.current) return
    const place = () => {
      const r = btn.current!.getBoundingClientRect()
      const H = 120 + (presets.sizes.length + presets.lengths.length) * 32
      const left = Math.max(8, Math.min(r.left, window.innerWidth - W - 8))
      const top = r.bottom + 4 + H > window.innerHeight && r.top - 4 - H > 8 ? r.top - 4 - H : r.bottom + 4
      setPos({ left, top })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, presets.sizes.length, presets.lengths.length])
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => {
      const t = e.target as Node
      if (!pop.current?.contains(t) && !btn.current?.contains(t)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation() // close this, not the dialog behind it
      setOpen(false)
      btn.current?.focus()
    }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('mousedown', down)
      document.removeEventListener('keydown', key, true)
    }
  }, [open])

  const toggle = (k: keyof Specs, item: string) =>
    onChange({ ...value, [k]: value[k].includes(item) ? value[k].filter((x) => x !== item) : presets[k].filter((p) => p === item || value[k].includes(p)) })
  const group = (k: keyof Specs, title: string) => (
    <div>
      <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[0.12em] text-faint">{title}</p>
      {presets[k].length === 0 && <p className="px-3 py-1 text-xs text-muted">None defined — add them in Settings → VideoView.</p>}
      {presets[k].map((item) => {
        const on = value[k].includes(item)
        return (
          <button
            key={item}
            type="button"
            role="menuitemcheckbox"
            aria-checked={on}
            onClick={() => toggle(k, item)}
            className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm text-ink transition hover:bg-subtle"
          >
            <span className={cx('flex h-4 w-4 shrink-0 items-center justify-center rounded border', on ? 'border-ink bg-ink text-card' : 'border-line')}>
              {on && <Check className="h-3 w-3" strokeWidth={3} />}
            </span>
            {item}
          </button>
        )
      })}
    </div>
  )

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${text || 'none'}`}
        title={text || 'Other sizes and lengths in the FA folder'}
        className={
          bare
            ? cx('-mx-1.5 inline-flex min-w-0 max-w-full items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 py-1 text-xs transition hover:bg-subtle', open && 'bg-subtle')
            : cx(
                'h-8 min-w-0 max-w-full items-center gap-1.5 rounded-lg border bg-card pl-2.5 pr-1.5 text-xs transition',
                block ? 'flex w-full' : 'inline-flex',
                open ? 'border-ink/40 text-ink' : 'border-line hover:border-ink/30',
              )
        }
      >
        {bare ? (
          <>
            {prefix}
            {text ? (
              <span className="truncate text-muted">
                {prefix ? '· ' : ''}
                {text}
              </span>
            ) : (
              !prefix && <span className="text-faint">{emptyText}</span>
            )}
          </>
        ) : (
          <>
            <span className={cx('truncate', text ? 'font-medium text-ink' : 'text-muted')}>{text || emptyText}</span>
            <ChevronDown className={cx('h-3.5 w-3.5 shrink-0 text-faint transition-transform', block && 'ml-auto', open && 'rotate-180')} />
          </>
        )}
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={pop}
            role="dialog"
            aria-label={label}
            style={{ left: pos.left, top: pos.top, width: W }}
            className="fixed z-[70] max-h-[380px] overflow-y-auto rounded-xl border border-line bg-card pb-1.5 shadow-lg"
          >
            <p className="border-b border-line px-3 py-2 text-[11px] text-muted">Also in the FA folder (not uploaded):</p>
            {group('sizes', 'Sizes')}
            {group('lengths', 'Lengths')}
          </div>,
          document.body,
        )}
    </>
  )
}

/** Settings → VideoView: one preset list (sizes or lengths) — add / remove. */
export function PresetList({
  title,
  placeholder,
  items,
  onChange,
  bare = false,
}: {
  title: string
  placeholder: string
  items: string[]
  onChange: (v: string[]) => void
  /** Inside another panel: no panel of its own. */
  bare?: boolean
}) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const v = draft.trim()
    if (!v || items.some((x) => x.toLowerCase() === v.toLowerCase())) return setDraft('')
    onChange([...items, v])
    setDraft('')
  }
  return (
    <div className={bare ? '' : 'rounded-xl bg-subtle px-4 py-3'}>
      <p className={bare ? 'text-[11px] font-bold uppercase tracking-[0.12em] text-faint' : 'text-sm font-bold text-ink'}>{title}</p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {items.map((x) => (
          <span key={x} className="inline-flex items-center gap-1.5 rounded-full bg-card py-1.5 pl-3.5 pr-1.5 text-sm font-semibold text-ink ring-1 ring-line">
            {x}
            <button type="button" onClick={() => onChange(items.filter((i) => i !== x))} aria-label={`Remove ${x}`} className="rounded-full p-0.5 text-faint transition hover:text-rmit-red">
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        ))}
        {items.length === 0 && <span className="text-xs text-muted">None yet.</span>}
      </div>
      <div className="mt-2.5 flex gap-1.5">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
          placeholder={placeholder}
          aria-label={`New ${title.toLowerCase().replace(/s$/, '')}`}
          maxLength={24}
          className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-card px-2.5 text-sm text-ink outline-none focus:border-ink/40"
        />
        <button type="button" onClick={add} disabled={!draft.trim()} className="inline-flex h-8 items-center gap-1 rounded-lg bg-ink px-2.5 text-xs font-semibold text-card transition disabled:opacity-40">
          <Plus className="h-3.5 w-3.5" /> Add
        </button>
      </div>
    </div>
  )
}
