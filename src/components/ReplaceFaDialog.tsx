import { useState } from 'react'
import { Loader2, Replace } from 'lucide-react'
import { Modal } from './ui/Modal'
import { useStore } from '../data/store'
import { checkAssetUrl, linkHost } from '../lib/links'
import { faKey } from '../lib/faLinks'
import { cx, toMessage } from '../lib/format'
import type { AssetLine } from '../types'

/**
 * Re-point one FA link everywhere it's used — for when a shared folder moves. Other
 * tasks are saved straight away (each through the normal save, so their edit logs
 * record it); the task open in the form is updated in the form and saved with it.
 */
export function ReplaceFaDialog({
  fromUrl,
  taskId,
  localLines,
  onApplyLocal,
  onClose,
}: {
  fromUrl: string
  /** The task open in the form (undefined for a new task). */
  taskId?: string
  localLines: AssetLine[]
  onApplyLocal: (toUrl: string) => void
  onClose: () => void
}) {
  const { tasks, updateTask } = useStore()
  const key = faKey(fromUrl)
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const others = tasks
    .filter((t) => t.id !== taskId)
    .map((t) => ({ task: t, hits: (t.links?.lines ?? []).filter((l) => faKey(l.faUrl) === key) }))
    .filter((x) => x.hits.length)
  const here = localLines.filter((l) => faKey(l.faUrl) === key)
  const lineTotal = here.length + others.reduce((n, x) => n + x.hits.length, 0)

  const check = to.trim() ? checkAssetUrl(to) : null
  const same = check?.ok && faKey(check.url) === key
  const canApply = !!check?.ok && !same && !busy

  const apply = async () => {
    if (!check?.ok || same) return
    setError(null)
    setBusy({ done: 0, total: others.length })
    try {
      for (const [i, { task }] of others.entries()) {
        // From the task's CURRENT stored values, so nothing else on it changes.
        const live = tasks.find((t) => t.id === task.id) ?? task
        const { id, createdAt: _c, updatedAt: _u, createdBy: _b, ...input } = live
        const lines = (live.links?.lines ?? []).map((l) => (faKey(l.faUrl) === key ? { ...l, faUrl: check.url } : l))
        await updateTask(id, { ...input, links: { lines } })
        setBusy({ done: i + 1, total: others.length })
      }
      onApplyLocal(check.url)
      onClose()
    } catch (e) {
      setError(`${toMessage(e)} — tasks already updated keep the new link.`)
      setBusy(null)
    }
  }

  return (
    <Modal
      open
      onClose={busy ? () => {} : onClose}
      widthClass="max-w-lg"
      title={
        <span className="flex items-center gap-2">
          <Replace className="h-4 w-4 text-muted" /> Replace FA link everywhere
        </span>
      }
      footer={
        <>
          <button type="button" className="btn-outline" onClick={onClose} disabled={!!busy}>
            Cancel
          </button>
          <button type="button" className="btn-primary disabled:opacity-40" disabled={!canApply} onClick={() => void apply()}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {busy ? `Updating ${busy.done}/${busy.total}…` : `Replace on ${lineTotal} asset${lineTotal === 1 ? '' : 's'}`}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <p className="text-xs font-semibold text-ink">Current link</p>
          <p className="mt-1 break-all rounded-lg bg-subtle px-3 py-2 text-xs text-muted">
            <span className="mr-1.5 font-bold uppercase text-faint">{linkHost(fromUrl)}</span>
            {fromUrl}
          </p>
        </div>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-ink">New link</span>
          <input
            autoFocus
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="https://…sharepoint.com/…"
            aria-label="New FA link"
            className={cx('input', check && !check.ok && 'border-rmit-red')}
          />
          {check && (
            <p className={cx('text-[11px] font-medium', check.ok && !same ? 'text-emerald-600 dark:text-emerald-400' : 'text-rmit-red')}>
              {!check.ok ? check.reason : same ? 'That’s the same link.' : `✓ ${linkHost(check.url)} link`}
            </p>
          )}
        </label>
        <div>
          <p className="text-xs font-semibold text-ink">Changes {lineTotal} asset{lineTotal === 1 ? '' : 's'}</p>
          <ul className="mt-1.5 max-h-48 space-y-1 overflow-y-auto text-xs text-muted">
            {here.length > 0 && (
              <li>
                <b className="font-semibold text-ink">This task</b> — {here.map((l) => l.name || 'Untitled asset').join(', ')}{' '}
                <span className="text-faint">(saved when you save the task)</span>
              </li>
            )}
            {others.map(({ task, hits }) => (
              <li key={task.id} className="truncate">
                <b className="font-semibold text-ink">{task.name}</b> — {hits.map((l) => l.name).join(', ')}
              </li>
            ))}
          </ul>
          {others.length > 0 && <p className="mt-2 text-[11px] text-faint">Other tasks are saved straight away, and their edit logs record it.</p>}
        </div>
        {error && <p className="text-sm font-medium text-rmit-red">{error}</p>}
      </div>
    </Modal>
  )
}
