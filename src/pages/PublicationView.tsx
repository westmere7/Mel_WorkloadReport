import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, Download, FolderOpen, Moon, Sun } from 'lucide-react'
import { HubLockup, previewBrandVariant } from '../components/hub/HubBrand'
import { SiteFooter } from '../components/SiteFooter'
import { PublicationReader } from '../components/pub/PublicationReader'
import { useStore } from '../data/store'
import { hasChosenTheme, showTheme, useTheme } from '../lib/theme'
import { cx } from '../lib/format'
import { publicationsFromTasks, pubDownloadUrl, pubSize, pubUrl, type Publication } from '../lib/publications'
import type { PublicationFile } from '../types'

/**
 * GCMC PublicationView — the team's publications (PDFs).
 *
 * A publication is a task's asset line with PDFs (each a language version, the first the
 * default) — or, for now, an entry in the bucket's manifest.json that's on no task. The files
 * live in Cloudflare R2 behind a read-only Worker (workers/publications). Only the small covers
 * load with the page; a PDF is fetched when it's read or downloaded. A card opens the READER:
 * the PDF beside its details and the task it belongs to (like VideoView's full view).
 */

/** The bucket's list (publications added straight to PublicationView, before uploads exist). */
interface ManifestPub {
  id: string
  title: string
  audience?: string
  year: number | null
  description?: string
  otherLanguages?: string[]
  faUrl?: string
  variants: (PublicationFile & { id?: string })[]
}

export function PublicationViewPage() {
  const [brand] = useState(previewBrandVariant)
  const { theme, toggle } = useTheme()
  const { tasks, loading } = useStore()
  const [manifest, setManifest] = useState<ManifestPub[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState<{ key: string; variant: number } | null>(null)

  // Opens dark, like VideoView, until someone picks a theme with the toggle.
  useEffect(() => {
    if (!hasChosenTheme()) showTheme('dark')
  }, [])
  useEffect(() => {
    const prev = document.title
    document.title = 'GCMC PublicationView'
    return () => {
      document.title = prev
    }
  }, [])
  useEffect(() => {
    let alive = true
    fetch(pubUrl('manifest.json'))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((m: { publications: ManifestPub[] }) => alive && setManifest(m.publications ?? []))
      .catch(() => alive && (setFailed(true), setManifest([])))
    return () => {
      alive = false
    }
  }, [])

  // Tasks' publications first; then the bucket's own, unless a task already has that file.
  const pubs = useMemo<Publication[] | null>(() => {
    if (loading || manifest === null) return null
    const fromTasks = publicationsFromTasks(tasks)
    const onTasks = new Set(fromTasks.flatMap((p) => p.variants.map((v) => v.file)))
    const standalone: Publication[] = manifest
      .filter((m) => !m.variants.some((v) => onTasks.has(v.file)))
      .map((m) => ({
        key: m.id,
        title: m.title,
        info: { description: m.description, year: m.year, audience: m.audience, otherLanguages: m.otherLanguages },
        faUrl: m.faUrl ?? '',
        variants: m.variants.map((v, i) => ({ ...v, id: v.id ?? `${m.id}-${i}` })),
      }))
    // Newest year first; undated last.
    return [...fromTasks, ...standalone].sort((a, b) => (b.info.year ?? 0) - (a.info.year ?? 0) || a.title.localeCompare(b.title))
  }, [tasks, loading, manifest])

  const reading = open && pubs ? pubs.find((p) => p.key === open.key) : undefined

  return (
    <div className="flex min-h-screen flex-col bg-surface text-ink">
      <header className="mx-auto flex w-full max-w-[96rem] items-center justify-between gap-4 px-5 pt-6 sm:px-10 sm:pt-8">
        <Link to="/" title="GCMC Dashboard" className="transition hover:opacity-80">
          <HubLockup variant={brand} name="PublicationView" className="[&_img]:h-9" />
        </Link>
        <button
          type="button"
          onClick={toggle}
          title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="flex h-10 w-10 items-center justify-center rounded-full text-muted transition hover:bg-card hover:text-ink"
        >
          {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
        </button>
      </header>

      <main className="mx-auto w-full max-w-[96rem] flex-1 px-5 pb-10 pt-10 sm:px-10 sm:pt-14">
        <h1 className="font-display text-[2rem] font-bold leading-tight sm:text-[2.5rem]">Publications</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">Guides and course guides from RMIT GCMC — read them here or download the PDF.</p>
        {/* TEMPORARY: the page is a first draft while uploads, task publications and Settings are built. */}
        <div role="note" className="mt-5 flex max-w-2xl items-start gap-3 rounded-xl bg-card px-4 py-3 text-sm ring-1 ring-line">
          <span className="mt-0.5 shrink-0 rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] text-amber-600 dark:text-amber-300">Draft</span>
          <p className="text-muted">
            <span className="font-semibold text-ink">PublicationView is still in the works</span> — this is a rough first version. More publications, and ways to add them, are coming soon.
          </p>
        </div>

        {failed && pubs?.length === 0 ? (
          <p className="mt-12 text-sm text-muted">The publications couldn’t be loaded. Try again in a moment.</p>
        ) : (
          <div className="mt-8 grid grid-cols-2 gap-x-3 gap-y-9 sm:mt-10 sm:grid-cols-[repeat(auto-fill,minmax(200px,1fr))] sm:gap-x-7 sm:gap-y-12 lg:grid-cols-[repeat(auto-fill,minmax(230px,1fr))]">
            {pubs === null
              ? Array.from({ length: 5 }).map((_, i) => <CardSkeleton key={i} />)
              : pubs.map((p) => <PublicationCard key={p.key} p={p} onRead={(variant) => setOpen({ key: p.key, variant })} />)}
          </div>
        )}
        {pubs !== null && pubs.length === 0 && !failed && <p className="mt-12 text-sm text-muted">No publications yet.</p>}
      </main>

      <div className="mx-auto w-full max-w-[96rem] px-5 pb-6 sm:px-10">
        <SiteFooter compact />
      </div>

      {reading && <PublicationReader pub={reading} initialVariant={open!.variant} onClose={() => setOpen(null)} />}
    </div>
  )
}

/** One publication: the chosen version's cover, then its details, languages and actions. */
function PublicationCard({ p, onRead }: { p: Publication; onRead: (variant: number) => void }) {
  const [i, setI] = useState(0)
  const v = p.variants[i] ?? p.variants[0]
  if (!v) return null
  const meta = [p.info.year, p.info.audience].filter(Boolean).join(' · ')
  const fa = p.faUrl
  // Phones: full-width stacked buttons (two cards a row); bigger screens: side by side.
  const btn = 'inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-full px-4 text-[13px] transition sm:w-auto'
  return (
    <article className="flex min-w-0 flex-col">
      {/* The cover opens the reader. */}
      <button type="button" onClick={() => onRead(i)} title={`Read ${p.title} (${v.language})`} className="group block text-left">
        <div className="relative aspect-[640/906] overflow-hidden rounded-xl bg-card shadow-md ring-1 ring-line transition duration-300 group-hover:-translate-y-1 group-hover:shadow-xl sm:rounded-2xl">
          <img key={v.cover} src={pubUrl(v.cover)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        </div>
      </button>
      {meta && <p className="mt-3 text-[10px] font-bold uppercase tracking-[0.12em] text-faint sm:mt-4 sm:text-[11px]">{meta}</p>}
      <h2 className={cx('text-sm font-semibold leading-snug sm:text-base', meta ? 'mt-1' : 'mt-3 sm:mt-4')}>{p.title}</h2>
      {p.info.description && <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-muted sm:text-[13px]">{p.info.description}</p>}

      {/* Languages: the default shows; the rest a click away. */}
      {p.variants.length > 1 && (
        <div role="radiogroup" aria-label={`${p.title} — language`} className="mt-2.5 flex flex-wrap gap-1.5">
          {p.variants.map((x, k) => (
            <button
              key={x.id}
              type="button"
              role="radio"
              aria-checked={k === i}
              onClick={() => setI(k)}
              className={cx('inline-flex h-8 items-center rounded-full px-3 text-xs font-semibold transition', k === i ? 'bg-ink text-card' : 'bg-card text-muted ring-1 ring-line hover:text-ink')}
            >
              {x.language}
            </button>
          ))}
        </div>
      )}

      <p className="mt-2 text-xs text-muted">
        {p.variants.length === 1 && <>{v.language} · </>}
        {v.pages} pages · {pubSize(v.bytes)}
      </p>
      {/* Languages that exist but aren't uploaded here — in the FA folder (like VideoView's specs). */}
      {p.info.otherLanguages && p.info.otherLanguages.length > 0 && (
        <p className="mt-1 text-[11px] text-faint">Also in the FA folder: {p.info.otherLanguages.join(', ')}</p>
      )}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <a href={pubDownloadUrl(v, `${p.title} ${v.language}.pdf`)} className={cx(btn, 'bg-rmit-red font-bold text-white shadow-md shadow-rmit-red/25 hover:bg-rmit-red/90')}>
          <Download className="h-3.5 w-3.5" /> Download
        </a>
        <button type="button" onClick={() => onRead(i)} className={cx(btn, 'bg-card font-semibold text-ink ring-1 ring-line hover:bg-subtle')}>
          <BookOpen className="h-3.5 w-3.5" /> Read
        </button>
        {/* The SharePoint folder (final artwork), when there is one — like VideoView's FA links. */}
        {fa && (
          <a href={fa} target="_blank" rel="noopener noreferrer" title={fa} className={cx(btn, 'bg-card font-semibold text-ink ring-1 ring-line hover:bg-subtle')}>
            <FolderOpen className="h-3.5 w-3.5" /> FA folder
          </a>
        )}
      </div>
    </article>
  )
}

function CardSkeleton() {
  return (
    <div aria-hidden className="flex flex-col">
      <div className="aspect-[640/906] animate-pulse rounded-2xl bg-navy-50 dark:bg-subtle" />
      <span className="mt-4 h-2.5 w-24 animate-pulse rounded-full bg-navy-100 dark:bg-line" />
      <span className="mt-2.5 h-4 w-3/4 animate-pulse rounded-full bg-navy-100 dark:bg-line" />
      <span className="mt-3 h-9 w-40 animate-pulse rounded-full bg-navy-100 dark:bg-line" />
    </div>
  )
}
