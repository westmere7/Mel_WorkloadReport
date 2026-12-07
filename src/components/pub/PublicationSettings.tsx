import { createContext, useContext, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowLeft, ArrowUp, HardDrive, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react'
import { HubLockup, previewBrandVariant } from '../hub/HubBrand'
import { HubTaskModal } from '../hub/HubTaskModal'
import { Modal } from '../ui/Modal'
import { AddPdf } from './AddPdf'
import { useStore } from '../../data/store'
import { useAuth } from '../../lib/auth'
import { cx } from '../../lib/format'
import { checkAssetUrl } from '../../lib/links'
import { DEFAULT_PUBLICATION_VIEW } from '../../constants'
import { allPublications, pubSize, pubUrl, type Publication } from '../../lib/publications'
import { NeedsPasswordError, deleteFile, listFiles } from '../../lib/pubUpload'
import type { PublicationFile, PublicationInfo, PublicationViewPrefs, StandalonePublication } from '../../types'

/** The panels' look: cards on PublicationShelf's own Settings page, soft blocks inside the dashboard's Settings. */
const PanelClass = createContext('rounded-2xl bg-card ring-1 ring-line')
const usePanel = () => useContext(PanelClass)

/**
 * PublicationShelf Settings page (/publications/settings, signed in): its own top bar + the
 * settings themselves (`PublicationPrefs`, also shown in the dashboard's Settings → PublicationShelf).
 */
export function PublicationSettings() {
  const [brand] = useState(previewBrandVariant)
  return (
    <div className="min-h-screen bg-surface text-ink">
      <header className="mx-auto flex w-full max-w-6xl items-center gap-4 px-5 pt-6 sm:px-10 sm:pt-8">
        <Link to="/" title="GCMC Dashboard" className="transition hover:opacity-80">
          <HubLockup variant={brand} name="PublicationShelf" className="[&_img]:h-9" />
        </Link>
        <Link to="/publications" className="ml-auto inline-flex items-center gap-1.5 text-sm font-semibold text-muted transition hover:text-ink">
          <ArrowLeft className="h-4 w-4" /> Back to PublicationShelf
        </Link>
      </header>
      <main className="mx-auto w-full max-w-6xl px-5 pb-16 pt-8 sm:px-10">
        <h1 className="font-display text-[2rem] font-bold leading-tight">PublicationShelf settings</h1>
        <p className="mb-8 mt-1.5 text-sm text-muted">The page’s title and categories, every publication, and storage. Publications on tasks are edited on their task.</p>
        <PublicationPrefs />
      </main>
    </div>
  )
}

/**
 * PublicationShelf's settings: the page's title, description and categories; every publication
 * (a task's are edited on the task; ones added here, here); and storage clean-up (files in
 * Cloudflare that nothing uses any more). `embedded` = inside the dashboard's Settings.
 */
export function PublicationPrefs({ embedded = false }: { embedded?: boolean }) {
  const { tasks, settings, saveSettings } = useStore()
  const prefs = settings.publicationView ?? DEFAULT_PUBLICATION_VIEW
  const own = settings.publications ?? []
  const pubs = useMemo(() => allPublications(tasks, own), [tasks, own])
  const setPrefs = (patch: Partial<PublicationViewPrefs>) => void saveSettings({ ...settings, publicationView: { ...prefs, ...patch } })
  const setOwn = (list: StandalonePublication[]) => saveSettings({ ...settings, publications: list })

  const [editing, setEditing] = useState<StandalonePublication | 'new' | null>(null)
  const [removing, setRemoving] = useState<StandalonePublication | null>(null)
  const [taskId, setTaskId] = useState<string | null>(null)

  const panel = embedded ? 'rounded-xl bg-subtle' : 'rounded-2xl bg-card ring-1 ring-line'

  return (
    <PanelClass.Provider value={panel}>
      <div className={embedded ? 'space-y-5' : 'space-y-8'}>
        {/* ── The page ── */}
        <section className="grid gap-4 lg:grid-cols-2">
          <div className={cx('space-y-3 p-5', panel)}>
            <h2 className="text-base font-bold">Title and description</h2>
            <SavedInput label="Title" value={prefs.title} onSave={(title) => setPrefs({ title: title || DEFAULT_PUBLICATION_VIEW.title })} />
            <SavedInput label="Description" value={prefs.description} multiline onSave={(description) => setPrefs({ description })} />
          </div>
          <CategoriesEditor categories={prefs.categories} onChange={(categories) => setPrefs({ categories })} />
        </section>

        {/* ── Every publication ── */}
        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
            <p className="text-sm text-muted">
              {pubs.length} publication{pubs.length === 1 ? '' : 's'} · {pubs.filter((p) => p.task).length} on tasks · {own.length} added here
            </p>
            <button type="button" className="btn-primary shrink-0" onClick={() => setEditing('new')}>
              <Plus className="h-4 w-4" /> Add publication
            </button>
          </div>
          <ul className="divide-y divide-line">
            {pubs.map((p) => {
              const mine = p.task ? undefined : own.find((o) => `pv:${o.id}` === p.key)
              return (
                <li key={p.key} className="flex items-center gap-4 px-5 py-3.5">
                  <img src={pubUrl(p.variants[0].cover)} alt="" loading="lazy" className="h-16 w-[46px] shrink-0 rounded-md object-cover ring-1 ring-line" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{p.title}</p>
                    <p className="mt-0.5 truncate text-xs text-muted">
                      {[p.info.year, p.info.audience, prefs.categories.filter((c) => p.info.categories?.includes(c.id)).map((c) => c.name).join(', ') || 'No category', p.variants.map((v) => v.language).join(' · ')]
                        .filter(Boolean)
                        .join(' — ')}
                    </p>
                    <p className="mt-0.5 text-xs text-faint">
                      {p.task ? (
                        <button type="button" onClick={() => setTaskId(p.task!.id)} className="underline decoration-line underline-offset-2 hover:text-ink">
                          On task: {p.task.name}
                        </button>
                      ) : (
                        <>Added here{mine?.addedBy ? ` by ${mine.addedBy}` : ''}</>
                      )}
                    </p>
                  </div>
                  {p.task ? (
                    <button type="button" onClick={() => setTaskId(p.task!.id)} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-subtle">
                      <Pencil className="h-3.5 w-3.5" /> Edit on task
                    </button>
                  ) : (
                    mine && (
                      <span className="flex shrink-0 gap-1.5">
                        <button type="button" onClick={() => setEditing(mine)} className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-subtle">
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button type="button" onClick={() => setRemoving(mine)} aria-label={`Remove ${mine.title}`} className="rounded-lg border border-line p-1.5 text-muted hover:border-rmit-red/60 hover:text-rmit-red">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    )
                  )}
                </li>
              )
            })}
          </ul>
        </section>

        <StorageCleanup pubs={pubs} />
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add publication' : 'Edit publication'} widthClass="max-w-2xl" closeOnBackdrop={false}>
        {editing && (
          <PublicationForm
            key={editing === 'new' ? 'new' : editing.id}
            initial={editing === 'new' ? null : editing}
            categories={prefs.categories}
            onCancel={() => setEditing(null)}
            onSave={async (pub) => {
              const exists = own.some((o) => o.id === pub.id)
              await setOwn(exists ? own.map((o) => (o.id === pub.id ? pub : o)) : [...own, pub])
              setEditing(null)
            }}
          />
        )}
      </Modal>
      <RemoveDialog pub={removing} onClose={() => setRemoving(null)} onRemoved={(id) => setOwn(own.filter((o) => o.id !== id))} />
      <HubTaskModal taskId={taskId} startOn="assets" onClose={() => setTaskId(null)} />
    </PanelClass.Provider>
  )
}

/** A field saved when you leave it (or press Enter, single-line). */
function SavedInput({ label, value, onSave, multiline = false }: { label: string; value: string; onSave: (v: string) => void; multiline?: boolean }) {
  const [v, setV] = useState(value)
  const commit = () => v.trim() !== value && onSave(v.trim())
  const cls = 'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-ink/40'
  return (
    <label className="block text-xs font-semibold text-muted">
      {label}
      {multiline ? (
        <textarea value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} rows={3} className={cx(cls, 'mt-1 resize-y font-normal')} />
      ) : (
        <input value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} className={cx(cls, 'mt-1 font-normal')} />
      )}
    </label>
  )
}

const catId = (name: string, taken: string[]) => {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'category'
  let id = base
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`
  return id
}

function CategoriesEditor({ categories, onChange }: { categories: { id: string; name: string }[]; onChange: (c: { id: string; name: string }[]) => void }) {
  const [draft, setDraft] = useState('')
  const move = (i: number, d: -1 | 1) => {
    const next = [...categories]
    const [c] = next.splice(i, 1)
    next.splice(i + d, 0, c)
    onChange(next)
  }
  const panel = usePanel()
  return (
    <div className={cx('p-5', panel)}>
      <h2 className="text-base font-bold">Categories</h2>
      <p className="mb-3 mt-0.5 text-xs text-muted">Across the top of the page, in this order. Renaming keeps every publication in it.</p>
      <ul className="space-y-1.5">
        {categories.map((c, i) => (
          <li key={c.id} className="flex items-center gap-1.5">
            <input
              defaultValue={c.name}
              onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== c.name && onChange(categories.map((x) => (x.id === c.id ? { ...x, name: e.target.value.trim() } : x)))}
              aria-label={`Category ${i + 1}`}
              className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 text-sm text-ink outline-none focus:border-ink/40"
            />
            <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up" className="rounded-md p-1.5 text-muted hover:text-ink disabled:opacity-30">
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <button type="button" disabled={i === categories.length - 1} onClick={() => move(i, 1)} aria-label="Move down" className="rounded-md p-1.5 text-muted hover:text-ink disabled:opacity-30">
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={() => onChange(categories.filter((x) => x.id !== c.id))} aria-label={`Remove ${c.name}`} className="rounded-md p-1.5 text-muted hover:text-rmit-red">
              <X className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex gap-1.5">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && draft.trim()) {
              onChange([...categories, { id: catId(draft, categories.map((c) => c.id)), name: draft.trim() }])
              setDraft('')
            }
          }}
          placeholder="New category"
          aria-label="New category"
          className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 text-sm text-ink outline-none focus:border-ink/40"
        />
        <button
          type="button"
          disabled={!draft.trim()}
          onClick={() => {
            onChange([...categories, { id: catId(draft, categories.map((c) => c.id)), name: draft.trim() }])
            setDraft('')
          }}
          className="btn-primary px-3 py-1.5 text-sm disabled:opacity-40"
        >
          Add
        </button>
      </div>
    </div>
  )
}

/** Add / edit a publication added straight to PublicationShelf. */
export function PublicationForm({
  initial,
  categories,
  onCancel,
  onSave,
}: {
  initial: StandalonePublication | null
  categories: { id: string; name: string }[]
  onCancel: () => void
  onSave: (p: StandalonePublication) => Promise<void>
}) {
  const { user } = useAuth()
  const [title, setTitle] = useState(initial?.title ?? '')
  const [info, setInfo] = useState<PublicationInfo>(initial?.info ?? {})
  const [faUrl, setFaUrl] = useState(initial?.faUrl ?? '')
  const [langs, setLangs] = useState((initial?.info.otherLanguages ?? []).join(', '))
  const [variants, setVariants] = useState<PublicationFile[]>(initial?.variants ?? [])
  const [saving, setSaving] = useState(false)
  const fa = faUrl.trim() ? checkAssetUrl(faUrl) : null
  const ok = title.trim() && variants.length > 0 && (!fa || fa.ok)
  const field = 'mt-1 h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-sm font-normal text-ink outline-none focus:border-ink/40'

  return (
    <div className="space-y-4">
      <label className="block text-xs font-semibold text-muted">
        Title
        <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus placeholder="e.g. 2028 International Course Guide" className={field} />
      </label>
      <div>
        <p className="text-xs font-semibold text-muted">Categories</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {categories.length === 0 && <span className="text-xs text-faint">None yet — add them in Categories.</span>}
          {categories.map((c) => {
            const on = info.categories?.includes(c.id) ?? false
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => setInfo((i) => ({ ...i, categories: on ? (i.categories ?? []).filter((x) => x !== c.id) : [...(i.categories ?? []), c.id] }))}
                className={cx('rounded-full px-3 py-1 text-xs font-semibold transition', on ? 'bg-ink text-card' : 'bg-subtle text-muted hover:text-ink')}
              >
                {c.name}
              </button>
            )
          })}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-[7rem_minmax(0,1fr)]">
        <label className="block text-xs font-semibold text-muted">
          Year
          <input type="number" value={info.year ?? ''} onChange={(e) => setInfo((i) => ({ ...i, year: e.target.value ? Number(e.target.value) : null }))} className={field} />
        </label>
        <label className="block text-xs font-semibold text-muted">
          Who it’s for
          <input value={info.audience ?? ''} onChange={(e) => setInfo((i) => ({ ...i, audience: e.target.value }))} placeholder="e.g. International" className={field} />
        </label>
      </div>
      <label className="block text-xs font-semibold text-muted">
        Description
        <textarea value={info.description ?? ''} onChange={(e) => setInfo((i) => ({ ...i, description: e.target.value }))} rows={2} className={cx(field, 'h-auto resize-y py-2')} />
      </label>
      <label className="block text-xs font-semibold text-muted">
        Other languages in the FA folder <span className="font-normal text-faint">(not uploaded — e.g. Vietnamese, Thai)</span>
        <input value={langs} onChange={(e) => setLangs(e.target.value)} className={field} />
      </label>
      <label className="block text-xs font-semibold text-muted">
        FA folder link <span className="font-normal text-faint">(SharePoint — optional)</span>
        <input value={faUrl} onChange={(e) => setFaUrl(e.target.value)} placeholder="https://…sharepoint.com/…" className={cx(field, fa && !fa.ok && 'border-rmit-red')} />
        {fa && !fa.ok && <span className="mt-1 block text-[11px] font-normal text-rmit-red">{fa.reason}</span>}
      </label>

      <div>
        <p className="text-xs font-semibold text-muted">PDFs — one per language; the first is the default</p>
        <div className="mt-2 flex flex-wrap items-start gap-3">
          {variants.map((v, i) => (
            <div key={v.id} className="w-[104px]">
              <div className="relative aspect-[640/906] overflow-hidden rounded-lg border border-line bg-subtle">
                <img src={pubUrl(v.cover)} alt="" className="h-full w-full object-cover" />
                <button type="button" onClick={() => setVariants((vs) => vs.filter((x) => x.id !== v.id))} aria-label={`Remove the ${v.language} PDF`} className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white">
                  <X className="h-3 w-3" />
                </button>
              </div>
              <input
                value={v.language}
                onChange={(e) => setVariants((vs) => vs.map((x) => (x.id === v.id ? { ...x, language: e.target.value } : x)))}
                aria-label={`Language of PDF ${i + 1}`}
                className="mt-1.5 h-8 w-full rounded-lg border border-line bg-subtle px-2 text-xs font-semibold text-ink outline-none"
              />
              <p className="mt-1 text-[10px] text-faint">
                {v.pages} pages · {pubSize(v.bytes)}
              </p>
            </div>
          ))}
          <AddPdf title={title} defaultLanguage={variants.length ? '' : 'English'} onAdded={(f) => setVariants((vs) => [...vs, f])} />
        </div>
      </div>

      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <button type="button" onClick={onCancel} className="rounded-lg border border-line px-4 py-2 text-sm font-semibold text-muted hover:text-ink">
          Cancel
        </button>
        <button
          type="button"
          disabled={!ok || saving}
          onClick={async () => {
            setSaving(true)
            const list = [...new Set(langs.split(',').map((x) => x.trim()).filter(Boolean))]
            const clean: PublicationInfo = { ...info, otherLanguages: list.length ? list : undefined }
            await onSave({
              id: initial?.id ?? crypto.randomUUID(),
              title: title.trim(),
              faUrl: fa?.ok ? fa.url : '',
              info: clean,
              variants,
              addedAt: initial?.addedAt ?? new Date().toISOString().slice(0, 10),
              ...((initial?.addedBy ?? user) ? { addedBy: initial?.addedBy ?? user! } : {}),
            })
            setSaving(false)
          }}
          className="btn-primary px-4 py-2 text-sm disabled:opacity-40"
        >
          {saving ? 'Saving…' : initial ? 'Save changes' : 'Add to PublicationShelf'}
        </button>
      </div>
    </div>
  )
}

/** Remove a publication added here — and its files from storage. */
function RemoveDialog({ pub, onClose, onRemoved }: { pub: StandalonePublication | null; onClose: () => void; onRemoved: (id: string) => Promise<void> }) {
  const { user } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <Modal open={!!pub} onClose={onClose} title="Remove publication" widthClass="max-w-md">
      {pub && (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Take <b className="font-semibold text-ink">{pub.title}</b> off PublicationShelf and delete its {pub.variants.length} PDF{pub.variants.length === 1 ? '' : 's'} from storage? This can’t be undone.
          </p>
          {error && <p className="text-xs font-medium text-rmit-red">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-lg border border-line px-4 py-2 text-sm font-semibold text-muted hover:text-ink">
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (!user) return
                setBusy(true)
                setError(null)
                try {
                  for (const v of pub.variants) {
                    await deleteFile(user, v.file)
                    await deleteFile(user, v.cover)
                  }
                  await onRemoved(pub.id)
                  onClose()
                } catch (e) {
                  setError(e instanceof NeedsPasswordError ? 'Confirm your password by uploading once (Add publication), then try again.' : e instanceof Error ? e.message : 'Couldn’t remove it.')
                } finally {
                  setBusy(false)
                }
              }}
              className="rounded-lg bg-rmit-red px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy ? 'Removing…' : 'Remove'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}

/** Files in storage that nothing uses any more (e.g. uploaded, then never saved). */
function StorageCleanup({ pubs }: { pubs: Publication[] }) {
  const { user } = useAuth()
  const [state, setState] = useState<'idle' | 'checking' | 'deleting'>('idle')
  const [unused, setUnused] = useState<{ key: string; size: number }[] | null>(null)
  const [total, setTotal] = useState<{ files: number; bytes: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const used = useMemo(() => new Set(pubs.flatMap((p) => p.variants.flatMap((v) => [v.file, v.cover]))), [pubs])

  const check = async () => {
    if (!user) return
    setState('checking')
    setError(null)
    try {
      const files = await listFiles(user)
      setTotal({ files: files.length, bytes: files.reduce((s, f) => s + f.size, 0) })
      setUnused(files.filter((f) => f.key !== 'manifest.json' && !used.has(f.key)))
    } catch (e) {
      setError(e instanceof NeedsPasswordError ? 'Confirm your password by uploading once (Add publication), then check again.' : e instanceof Error ? e.message : 'Couldn’t check.')
    } finally {
      setState('idle')
    }
  }
  const clean = async () => {
    if (!user || !unused?.length || !window.confirm(`Delete ${unused.length} unused file${unused.length === 1 ? '' : 's'} from storage? This can’t be undone.`)) return
    setState('deleting')
    try {
      for (const f of unused) await deleteFile(user, f.key)
      await check()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t delete them.')
      setState('idle')
    }
  }
  const panel = usePanel()
  return (
    <section className={cx('p-5', panel)}>
      <h2 className="flex items-center gap-2 text-base font-bold">
        <HardDrive className="h-4 w-4 text-muted" /> Storage
      </h2>
      <p className="mt-0.5 text-xs text-muted">Files on Cloudflare R2 (10 GB free; downloads are free). A PDF uploaded but never saved stays there until it’s cleaned up here.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <button type="button" onClick={() => void check()} disabled={state !== 'idle'} className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 font-semibold text-ink hover:bg-subtle disabled:opacity-50">
          {state === 'checking' && <Loader2 className="h-4 w-4 animate-spin" />} Check storage
        </button>
        {total && (
          <span className="text-muted">
            {total.files} files · {pubSize(total.bytes)} of 10 GB
          </span>
        )}
        {unused && (
          <span className="text-muted">
            {unused.length ? `${unused.length} unused (${pubSize(unused.reduce((s, f) => s + f.size, 0))})` : 'Nothing unused.'}
          </span>
        )}
        {!!unused?.length && (
          <button type="button" onClick={() => void clean()} disabled={state !== 'idle'} className="inline-flex items-center gap-1.5 rounded-lg bg-rmit-red px-3 py-1.5 font-semibold text-white disabled:opacity-50">
            {state === 'deleting' && <Loader2 className="h-4 w-4 animate-spin" />} Delete unused files
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-xs font-medium text-rmit-red">{error}</p>}
    </section>
  )
}
