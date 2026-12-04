import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { useStore } from '../data/store'
import { newCategoryId } from '../constants'
import { toMessage } from '../lib/format'
import { IconPicker } from './ui/IconPicker'
import type { VideoCategory } from '../types'

/** How many videos (on tasks — drafts included — and added straight to the hub) use each category id. */
export function useCategoryUsage(): Map<string, number> {
  const { tasks, settings } = useStore()
  const hubVideos = settings.hubVideos
  return useMemo(() => {
    const m = new Map<string, number>()
    for (const t of tasks)
      for (const l of t.links?.lines ?? [])
        for (const v of l.videos) for (const c of v.categories ?? []) m.set(c, (m.get(c) ?? 0) + 1)
    // Videos added straight to the hub count too.
    for (const v of hubVideos ?? []) for (const c of v.categories) m.set(c, (m.get(c) ?? 0) + 1)
    return m
  }, [tasks, hubVideos])
}

/** Settings → Videos Hub: the hub's categories (name + Material icon), in sidebar order.
 *  Videos store category ids, so renaming or re-iconing never touches a task. */
export function VideoCategoriesEditor() {
  const { settings, saveSettings } = useStore()
  const list = settings.videoCategories ?? []
  const usage = useCategoryUsage()
  const [name, setName] = useState('')
  const [icon, setIcon] = useState('movie')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Names being edited, by id (saved on blur / Enter).
  const [drafts, setDrafts] = useState<Record<string, string>>({})

  const save = async (next: VideoCategory[]) => {
    setBusy(true)
    setError(null)
    try {
      await saveSettings({ ...settings, videoCategories: next })
      return true
    } catch (e) {
      setError(toMessage(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  const clash = (n: string, exceptId?: string) => list.some((c) => c.id !== exceptId && c.name.toLowerCase() === n.toLowerCase())

  const add = async () => {
    const n = name.trim()
    if (!n) return setError('Give the category a name.')
    if (clash(n)) return setError(`“${n}” is already a category.`)
    if (await save([...list, { id: newCategoryId(n, list), name: n, icon }])) {
      setName('')
      setIcon('movie')
    }
  }
  const commitName = async (c: VideoCategory) => {
    const raw = drafts[c.id]
    if (raw === undefined) return
    const n = raw.trim()
    const drop = () => setDrafts(({ [c.id]: _, ...rest }) => rest)
    if (!n || n === c.name) return drop()
    if (clash(n, c.id)) return setError(`“${n}” is already a category.`)
    if (await save(list.map((x) => (x.id === c.id ? { ...x, name: n } : x)))) drop()
  }
  const move = (i: number, d: -1 | 1) => {
    const next = [...list]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    void save(next)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <IconPicker value={icon} onChange={setIcon} label="New category icon" disabled={busy} />
        <input
          className="input min-w-0 flex-1 sm:max-w-xs"
          placeholder="New category, e.g. Alumni stories"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          aria-label="New category name"
          maxLength={40}
        />
        <button type="button" className="btn-primary whitespace-nowrap" onClick={add} disabled={busy}>
          <Plus className="h-4 w-4" /> Add
        </button>
      </div>
      {error && <p className="text-xs text-brand-600">{error}</p>}

      {list.length === 0 ? (
        <p className="text-xs text-muted">No categories yet — add one so videos can be filed in VideoView.</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {list.map((c, i) => {
            const used = usage.get(c.id) ?? 0
            return (
              <li key={c.id} className="flex items-center gap-2.5 px-2.5 py-2">
                <IconPicker
                  value={c.icon}
                  label={`${c.name} icon`}
                  disabled={busy}
                  onChange={(ic) => ic !== c.icon && void save(list.map((x) => (x.id === c.id ? { ...x, icon: ic } : x)))}
                />
                <input
                  className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-sm font-medium text-ink outline-none transition hover:border-line focus:border-brand-400 focus:bg-card"
                  value={drafts[c.id] ?? c.name}
                  onChange={(e) => setDrafts((d) => ({ ...d, [c.id]: e.target.value }))}
                  onBlur={() => commitName(c)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                    if (e.key === 'Escape') setDrafts(({ [c.id]: _, ...rest }) => rest)
                  }}
                  aria-label={`Rename ${c.name}`}
                  title="Click to rename"
                  maxLength={40}
                />
                <span className="w-20 shrink-0 text-right text-xs tabular-nums text-muted">
                  {used ? `${used} video${used === 1 ? '' : 's'}` : 'Unused'}
                </span>
                <div className="flex shrink-0 items-center">
                  <button
                    type="button"
                    onClick={() => move(i, -1)}
                    disabled={busy || i === 0}
                    aria-label={`Move ${c.name} up`}
                    title="Move up"
                    className="rounded-md p-1 text-muted transition hover:bg-subtle hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(i, 1)}
                    disabled={busy || i === list.length - 1}
                    aria-label={`Move ${c.name} down`}
                    title="Move down"
                    className="rounded-md p-1 text-muted transition hover:bg-subtle hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => save(list.filter((x) => x.id !== c.id))}
                    disabled={busy || used > 0}
                    aria-label={`Remove ${c.name}`}
                    title={used ? `In use by ${used} video${used === 1 ? '' : 's'} — take it off those first` : 'Remove'}
                    className="rounded-md p-1 text-muted transition hover:bg-subtle hover:text-brand-600 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-muted"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
