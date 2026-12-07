import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, ExternalLink, FolderOpen, Moon, Sun } from 'lucide-react'
import { HubLockup, previewBrandVariant } from '../components/hub/HubBrand'
import { SiteFooter } from '../components/SiteFooter'
import { hasChosenTheme, showTheme, useTheme } from '../lib/theme'
import { cx } from '../lib/format'

/**
 * GCMC PublicationView — the team's publications (PDFs), a simple first version.
 *
 * The files live in Cloudflare R2 and are served by a small read-only Worker
 * (workers/publications): /manifest.json lists the publications, each with its language
 * VARIANTS; the page shows one card per publication — its default variant (the first) —
 * with the others a click away. Only the small covers load with the page; a PDF is fetched
 * only when it's opened or downloaded.
 */

/** Where the publications Worker serves from. */
export const PUBLICATIONS_URL = (import.meta.env.VITE_PUBLICATIONS_URL as string | undefined) ?? 'https://gcmc-publications.danh-nguyen15.workers.dev'

interface Variant {
  language: string
  file: string
  cover: string
  pages: number
  bytes: number
  downloadName: string
  /** This version's own SharePoint (final artwork) link, if it differs from the publication's. */
  faUrl?: string
}
interface Publication {
  id: string
  title: string
  audience: string
  year: number | null
  /** The SharePoint (final artwork) folder — like VideoView's FA links. Optional. */
  faUrl?: string
  variants: Variant[]
}

const mb = (b: number) => `${(b / 1048576).toFixed(1)} MB`
const url = (key: string) => `${PUBLICATIONS_URL}/${key}`

export function PublicationViewPage() {
  const [brand] = useState(previewBrandVariant)
  const { theme, toggle } = useTheme()
  const [pubs, setPubs] = useState<Publication[] | null>(null)
  const [failed, setFailed] = useState(false)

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
    fetch(url('manifest.json'))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((m: { publications: Publication[] }) => alive && setPubs(m.publications ?? []))
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [])

  // Newest first; undated ones last.
  const sorted = useMemo(() => [...(pubs ?? [])].sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.title.localeCompare(b.title)), [pubs])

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

        {failed ? (
          <p className="mt-12 text-sm text-muted">The publications couldn’t be loaded. Try again in a moment.</p>
        ) : (
          <div className="mt-8 grid grid-cols-2 gap-x-3 gap-y-9 sm:mt-10 sm:grid-cols-[repeat(auto-fill,minmax(200px,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(230px,1fr))] sm:gap-x-7 sm:gap-y-12">
            {pubs === null
              ? Array.from({ length: 5 }).map((_, i) => <CardSkeleton key={i} />)
              : sorted.map((p) => <PublicationCard key={p.id} p={p} />)}
          </div>
        )}
        {pubs !== null && pubs.length === 0 && <p className="mt-12 text-sm text-muted">No publications yet.</p>}
      </main>

      <div className="mx-auto w-full max-w-[96rem] px-5 pb-6 sm:px-10">
        <SiteFooter compact />
      </div>
    </div>
  )
}

/** One publication: the chosen variant's cover, then its details, languages and actions. */
function PublicationCard({ p }: { p: Publication }) {
  const [i, setI] = useState(0)
  const v = p.variants[i] ?? p.variants[0]
  if (!v) return null
  const meta = [p.year, p.audience].filter(Boolean).join(' · ')
  const fa = v.faUrl || p.faUrl
  // Phones: full-width stacked buttons (two cards a row); bigger screens: side by side.
  const btn = 'inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-full px-4 text-[13px] transition sm:w-auto'
  return (
    <article className="flex min-w-0 flex-col">
      {/* The cover opens the PDF in the browser (fetched only now). */}
      <a href={url(v.file)} target="_blank" rel="noopener noreferrer" title={`Open ${p.title} (${v.language})`} className="group block">
        <div className="relative aspect-[640/906] overflow-hidden rounded-xl bg-card shadow-md sm:rounded-2xl ring-1 ring-line transition duration-300 group-hover:-translate-y-1 group-hover:shadow-xl">
          <img key={v.cover} src={url(v.cover)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        </div>
      </a>
      <p className="mt-3 text-[10px] font-bold uppercase tracking-[0.12em] text-faint sm:mt-4 sm:text-[11px]">{meta}</p>
      <h2 className="mt-1 text-sm font-semibold leading-snug sm:text-base">{p.title}</h2>

      {/* Languages: the default shows; the rest a click away. */}
      {p.variants.length > 1 && (
        <div role="radiogroup" aria-label={`${p.title} — language`} className="mt-2.5 flex flex-wrap gap-1.5">
          {p.variants.map((x, k) => (
            <button
              key={x.file}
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
        {v.pages} pages · {mb(v.bytes)}
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <a
          href={url(`${v.file}?download=${encodeURIComponent(v.downloadName)}`)}
          className={cx(btn, 'bg-rmit-red font-bold text-white shadow-md shadow-rmit-red/25 hover:bg-rmit-red/90')}
        >
          <Download className="h-3.5 w-3.5" /> Download
        </a>
        <a href={url(v.file)} target="_blank" rel="noopener noreferrer" className={cx(btn, 'bg-card font-semibold text-ink ring-1 ring-line hover:bg-subtle')}>
          <ExternalLink className="h-3.5 w-3.5" /> Open
        </a>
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
