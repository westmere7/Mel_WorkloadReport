import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Loader2, Plus } from 'lucide-react'
import { useStore } from '../data/store'
import { newCategoryId } from '../constants'
import { cx, toMessage } from '../lib/format'
import { MIcon } from './ui/MIcon'
import { IconPicker } from './ui/IconPicker'

const POP_W = 260

/**
 * A video's Videos Hub categories (Settings → Videos Hub) as ONE compact control: the
 * button names what's chosen; it opens a checklist (pick one or more) with
 * "New category" at the bottom — made on the spot and saved back to Settings.
 * At least one is required — `invalid` paints the button as missing.
 */
export function VideoCategoryPicker({
  value,
  onChange,
  invalid = false,
  disabled = false,
  label = 'Video categories',
  block = false,
}: {
  value: string[]
  onChange: (ids: string[]) => void
  invalid?: boolean
  disabled?: boolean
  label?: string
  /** Fill the width it's given (e.g. under a video's thumbnail). */
  block?: boolean
}) {
  const { settings } = useStore()
  const cats = settings.videoCategories ?? []
  const chosen = cats.filter((c) => value.includes(c.id))
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])

  useLayoutEffect(() => {
    if (!open || !btn.current) return
    const place = () => {
      const r = btn.current!.getBoundingClientRect()
      const H = Math.min(360, 64 + cats.length * 34)
      const left = Math.max(8, Math.min(r.left, window.innerWidth - POP_W - 8))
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
  }, [open, cats.length])

  useEffect(() => {
    if (!open) return
    // The icon grid (New category) is its own pop-up — clicks / Esc there aren't ours.
    const inIconPicker = (t: EventTarget | null) => t instanceof Element && !!t.closest('[aria-label="Pick an icon"]')
    const down = (e: MouseEvent) => {
      const t = e.target as Node
      if (!pop.current?.contains(t) && !btn.current?.contains(t) && !inIconPicker(e.target)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[aria-label="Pick an icon"]')) return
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

  return (
    <>
      <button
        ref={btn}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${chosen.length ? chosen.map((c) => c.name).join(', ') : 'none picked'}`}
        title={chosen.length ? chosen.map((c) => c.name).join(', ') : 'Pick a VideoView category'}
        className={cx(
          'h-8 min-w-0 max-w-full items-center gap-1.5 rounded-lg border bg-card pl-2 pr-1.5 text-xs transition disabled:opacity-50',
          block ? 'flex w-full' : 'inline-flex',
          invalid && !chosen.length ? 'border-rmit-red text-rmit-red' : open ? 'border-ink/40 text-ink' : 'border-line text-ink hover:border-ink/30',
        )}
      >
        {chosen.length ? (
          <>
            <MIcon name={chosen[0].icon} size={15} className="text-muted" />
            <span className="truncate font-medium">{chosen[0].name}</span>
            {chosen.length > 1 && <span className="shrink-0 rounded bg-subtle px-1 text-[10px] font-bold text-muted">+{chosen.length - 1}</span>}
          </>
        ) : (
          <span className={cx('truncate', invalid ? 'font-medium' : 'text-muted')}>Pick a category</span>
        )}
        <ChevronDown className={cx('h-3.5 w-3.5 shrink-0 text-faint transition-transform', block && 'ml-auto', open && 'rotate-180')} />
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={pop}
            role="dialog"
            aria-label={label}
            style={{ left: pos.left, top: pos.top, width: POP_W }}
            className="fixed z-[70] flex max-h-[360px] flex-col overflow-hidden rounded-xl border border-line bg-card py-1 shadow-lg"
          >
            <div className="min-h-0 flex-1 overflow-y-auto">
              {cats.map((c) => {
                const on = value.includes(c.id)
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={on}
                    onClick={() => toggle(c.id)}
                    className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm text-ink transition hover:bg-subtle"
                  >
                    <MIcon name={c.icon} size={18} className="text-muted" />
                    <span className={cx('min-w-0 flex-1 truncate', on && 'font-semibold')}>{c.name}</span>
                    <Check className={cx('h-4 w-4 shrink-0 text-rmit-red', !on && 'invisible')} strokeWidth={2.5} />
                  </button>
                )
              })}
            </div>
            <div className={cx(cats.length > 0 && 'mt-1 border-t border-line pt-1')}>
              <NewCategoryRow onCreated={(id) => !value.includes(id) && onChange([...value, id])} />
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}

/** Last row of the picker: "New category" → icon + name, saved to Settings → Videos Hub
 *  and picked straight away. A name that already exists just picks that category. */
function NewCategoryRow({ onCreated }: { onCreated: (id: string) => void }) {
  const { settings, saveSettings } = useStore()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [icon, setIcon] = useState('movie')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reset = () => {
    setEditing(false)
    setName('')
    setIcon('movie')
    setError(null)
  }
  const create = async () => {
    const n = name.trim()
    if (!n) return
    const cats = settings.videoCategories ?? []
    const existing = cats.find((c) => c.name.toLowerCase() === n.toLowerCase())
    if (existing) {
      onCreated(existing.id)
      return reset()
    }
    const id = newCategoryId(n, cats)
    setBusy(true)
    setError(null)
    try {
      await saveSettings({ ...settings, videoCategories: [...cats, { id, name: n, icon }] })
      onCreated(id)
      reset()
    } catch (e) {
      setError(toMessage(e))
    } finally {
      setBusy(false)
    }
  }

  if (!editing)
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm text-muted transition hover:bg-subtle hover:text-ink"
      >
        <Plus className="h-[18px] w-[18px]" />
        New category
      </button>
    )
  return (
    <div className="px-2 py-1">
      <div className="flex items-center gap-1.5">
        <IconPicker value={icon} onChange={setIcon} label="New category icon" size="sm" disabled={busy} />
        <input
          autoFocus
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError(null)
          }}
          onKeyDown={(e) => {
            // Enter / Esc act here only — never on the surrounding form or dialog.
            if (e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              void create()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              e.nativeEvent.stopImmediatePropagation()
              reset()
            }
          }}
          placeholder="Name, then Enter"
          aria-label="New category name"
          maxLength={40}
          disabled={busy}
          className="h-7 min-w-0 flex-1 rounded-md border border-line bg-surface px-2 text-sm text-ink outline-none focus:border-ink/40"
        />
        <button
          type="button"
          onClick={() => void create()}
          disabled={busy || !name.trim()}
          title="Add category"
          aria-label="Add category"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-rmit-navy text-white transition disabled:opacity-40 dark:bg-white dark:text-rmit-navy"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" strokeWidth={3} />}
        </button>
      </div>
      <p className={cx('mt-1 px-0.5 text-[11px]', error ? 'font-medium text-rmit-red' : 'text-faint')}>{error ?? 'Saved to Settings → VideoView'}</p>
    </div>
  )
}
