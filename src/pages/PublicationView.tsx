import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowLeft, Check, LayoutGrid, Moon, Pencil, Search, Settings as SettingsIcon, Sun, X } from 'lucide-react'
import { HubLockup, previewBrandVariant } from '../components/hub/HubBrand'
import { SiteFooter } from '../components/SiteFooter'
import { PublicationReader } from '../components/pub/PublicationReader'
import { BookRow } from '../components/pub/BookRow'
import { PublicationSettings } from '../components/pub/PublicationSettings'
import { useStore } from '../data/store'
import { useAuth } from '../lib/auth'
import { restoreAppTheme, showPageTheme, useTheme } from '../lib/theme'
import { cx } from '../lib/format'
import { DEFAULT_PUBLICATION_VIEW } from '../constants'
import { allPublications, pubSize, pubUrl, type Publication } from '../lib/publications'

/**
 * GCMC PublicationView — the team's publications (PDFs).
 *
 * Desktop: the categories across the top, a big title + description, and a curved row of
 * covers that drifts on its own (drag it; hover a cover and the title becomes that
 * publication's). The red button opens "View all" — every cover in a grid, like VideoView's.
 * Phones: the same, sized for the screen (a compact row; tap a cover to read it).
 * A cover opens the READER (the PDF beside its details and its task). Light by default.
 * Search (top bar; "/" jumps to it) finds publications by title, description, audience, year,
 * category, language or task — results show as the grid.
 * Signed in: edit the title and description here; everything else in Settings
 * (/publications/settings).
 */

/** Everything a search can match on one publication (lower case). */
const searchText = (p: Publication, categories: { id: string; name: string }[]) =>
  [
    p.title,
    p.info.description,
    p.info.audience,
    p.info.year ? String(p.info.year) : '',
    ...(p.info.categories ?? []).map((id) => categories.find((c) => c.id === id)?.name ?? ''),
    ...p.variants.map((v) => v.language),
    ...(p.info.otherLanguages ?? []),
    p.task?.name,
  ]
    .filter(Boolean)
    .join(' \n ')
    .toLowerCase()

const useMedia = (query: string) => {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const m = window.matchMedia(query)
    const change = () => setOn(m.matches)
    m.addEventListener('change', change)
    return () => m.removeEventListener('change', change)
  }, [query])
  return on
}
const usePhone = () => useMedia('(max-width: 767px)')

/** The window's height (for sizing the covers). */
const useViewportHeight = () => {
  const [h, setH] = useState(() => (typeof window !== 'undefined' ? window.innerHeight : 900))
  useEffect(() => {
    const on = () => setH(window.innerHeight)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return h
}

export function PublicationViewPage() {
  const [brand] = useState(previewBrandVariant)
  const { theme, toggle } = useTheme()
  const { tasks, settings, loading, saveSettings } = useStore()
  const { canEdit } = useAuth()
  const { pathname } = useLocation()
  const phone = usePhone()
  const vh = useViewportHeight()
  // Below 1280px wide the top bar takes a second row (the categories): less height for the row.
  const wide = useMedia('(min-width: 1280px)')
  // Short windows (laptops): a tighter heading and spacing.
  const short = useMedia('(max-height: 820px)') && !phone
  // Covers fill the height that's left once everything else has its place, so the page never
  // scrolls: top bar + heading + search + "View all" + footer + padding (px), then the row
  // (its box is ~1.7 × the cover's width tall; ~1.6 on phones).
  const chrome = phone ? 108 + 192 + 100 + 100 + 77 + 32 : (wide ? 68 : 112) + (short ? 192 : 248) + (short ? 92 : 96) + (short ? 80 : 100) + 56 + (short ? 16 : 48)
  const coverW = phone ? Math.round(Math.min(190, Math.max(120, (vh - chrome - 8) / 1.61))) : Math.round(Math.min(280, Math.max(120, (vh - chrome - 8) / 1.7)))
  const inSettings = pathname.startsWith('/publications/settings')
  const prefs = settings.publicationView ?? DEFAULT_PUBLICATION_VIEW

  const [category, setCategory] = useState<string | null>(null)
  const [mode, setMode] = useState<'row' | 'all'>('row')
  const [hovered, setHovered] = useState<Publication | null>(null)
  const [open, setOpen] = useState<{ key: string; variant: number } | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState({ title: '', description: '' })
  const [query, setQuery] = useState('')
  const searchBox = useRef<HTMLInputElement>(null)
  // "/" jumps to the search box (unless typing somewhere already).
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || t?.closest('input, textarea, [contenteditable=true]')) return
      e.preventDefault()
      searchBox.current?.focus()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  // Its own theme: light by default; anyone can switch (remembered for PublicationView only).
  useEffect(() => {
    showPageTheme('light')
    return () => restoreAppTheme()
  }, [])
  useEffect(() => {
    const prev = document.title
    document.title = 'GCMC PublicationView'
    return () => {
      document.title = prev
    }
  }, [])

  const pubs = useMemo(() => (loading ? null : allPublications(tasks, settings.publications ?? [])), [tasks, settings.publications, loading])
  const cats = useMemo(() => prefs.categories.filter((c) => pubs?.some((p) => p.info.categories?.includes(c.id))), [prefs.categories, pubs])
  const shown = useMemo(() => (pubs ?? []).filter((p) => !category || p.info.categories?.includes(category)), [pubs, category])
  // Search: every word must match somewhere (within the chosen category, if any).
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const searching = terms.length > 0
  const found = useMemo(
    () =>
      searching
        ? shown.filter((p) => {
            const hay = searchText(p, prefs.categories)
            return terms.every((t) => hay.includes(t))
          })
        : shown,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shown, query, prefs.categories],
  )
  const catName = category ? prefs.categories.find((c) => c.id === category)?.name : undefined
  // The showcase (title · search · curved row) — or, while searching / in View all, the grid.
  const rowMode = mode === 'row' && !searching
  const reading = open && pubs ? pubs.find((p) => p.key === open.key) : undefined

  const onHover = useCallback((p: Publication | null) => setHovered(p), [])
  const onOpen = useCallback((p: Publication) => setOpen({ key: p.key, variant: 0 }), [])

  const saveText = () => {
    void saveSettings({
      ...settings,
      publicationView: {
        ...prefs,
        title: draft.title.trim() || DEFAULT_PUBLICATION_VIEW.title,
        description: draft.description.trim(),
      },
    })
    setEditing(false)
  }

  if (inSettings) {
    if (!canEdit) return <SignInFirst />
    return <PublicationSettings />
  }

  // The heading: the page's own, or the hovered publication's.
  const head =
    hovered && !editing
      ? {
          title: hovered.title,
          text: hovered.info.description ?? '',
          meta: [hovered.info.year, hovered.info.audience].filter(Boolean).join(' · '),
        }
      : null

  return (
    <div className="relative isolate flex min-h-screen flex-col bg-surface text-ink">
      {/* A big, very faint navy RMIT pixel behind the page (whole: never cut by the top or bottom). */}
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 flex items-center justify-center overflow-hidden">
        <svg viewBox="0 0 52.1 50.1" className="h-[78vh] max-w-none text-rmit-navy opacity-[0.045] dark:text-white dark:opacity-[0.03]">
          <path fill="currentColor" d="M26.2,0h-6.7v5.4h-11.1v11.3H0v16.6h8.4v11.3h11.1v5.4h5.9c13.8,0,25.9-11.1,25.9-25S40,0,26.2,0" />
        </svg>
      </div>
      {/* ── Top: lockup · categories · theme / settings ── */}
      {/* Wide screens: three columns (logo | categories | search + icons) with the categories in the
          page's true centre, above the title. Narrower: logo · search · icons, categories centred below. */}
      <header className="mx-auto flex w-full max-w-[96rem] flex-wrap items-center gap-x-6 gap-y-3 px-5 pt-5 sm:px-10 sm:pt-7 xl:grid xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <Link to="/" title="GCMC Dashboard" className="order-1 shrink-0 transition hover:opacity-80 xl:order-none xl:justify-self-start">
          <HubLockup variant={brand} name="PublicationView" className="[&_img]:h-8 sm:[&_img]:h-9" />
        </Link>
        <nav
          aria-label="Categories"
          className="order-4 -mx-5 flex w-[calc(100%+2.5rem)] gap-1.5 overflow-x-auto px-5 pb-1 md:mx-0 md:w-full md:justify-center md:overflow-visible md:px-0 md:pb-0 xl:order-none xl:w-auto"
        >
          {[{ id: null as string | null, name: 'All' }, ...cats].map((c) => (
            <button
              key={c.id ?? 'all'}
              type="button"
              onClick={() => setCategory(c.id)}
              aria-pressed={category === c.id}
              className={cx('shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition', category === c.id ? 'bg-ink text-card' : 'text-muted hover:bg-card hover:text-ink')}
            >
              {c.name}
            </button>
          ))}
        </nav>
        <div className="order-2 ml-auto flex shrink-0 items-center gap-1 xl:order-none xl:ml-0 xl:justify-self-end">
          {canEdit && (
            <Link
              to="/publications/settings"
              title="Settings"
              aria-label="PublicationView settings"
              className="flex h-10 w-10 items-center justify-center rounded-full text-muted transition hover:bg-card hover:text-ink"
            >
              <SettingsIcon className="h-[18px] w-[18px]" />
            </Link>
          )}
          <button
            type="button"
            onClick={toggle}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="flex h-10 w-10 items-center justify-center rounded-full text-muted transition hover:bg-card hover:text-ink"
          >
            {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
          </button>
        </div>
      </header>

      {/* overflow-clip: the big side covers of the curve never reach past the footer (no stray scroll). */}
      <main className={cx('flex flex-1 flex-col overflow-clip', rowMode && 'justify-center')}>
        <div className={cx('flex flex-col', rowMode ? cx('justify-center', short ? 'py-2' : 'py-4 sm:py-6') : 'pt-8 sm:pt-12')}>
          {/* ── The heading (fixed height, so nothing below jumps when it swaps) ── */}
          {rowMode && (
            <section className={cx('mx-auto flex max-w-4xl flex-col items-center justify-end px-6 text-center', short ? 'h-[12rem]' : 'h-[12rem] sm:h-[15.5rem]')}>
              {editing ? (
                <div className="w-full max-w-2xl space-y-2">
                  <input
                    value={draft.title}
                    onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                    aria-label="Page title"
                    className="w-full rounded-xl border border-line bg-card px-4 py-2 text-center font-display text-2xl font-bold text-ink outline-none focus:border-ink/40 sm:text-4xl"
                  />
                  <textarea
                    value={draft.description}
                    onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                    rows={2}
                    aria-label="Page description"
                    className="w-full resize-none rounded-xl border border-line bg-card px-4 py-2 text-center text-sm text-muted outline-none focus:border-ink/40 sm:text-base"
                  />
                  <div className="flex justify-center gap-2">
                    <button type="button" onClick={saveText} className="btn-primary inline-flex items-center gap-1.5 px-4 py-1.5 text-sm">
                      <Check className="h-4 w-4" /> Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-line px-4 py-1.5 text-sm font-semibold text-muted hover:text-ink"
                    >
                      <X className="h-4 w-4" /> Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div key={head ? hovered!.key : 'page'} className="hub-fade-in group/head relative">
                  {head?.meta && <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-faint">{head.meta}</p>}
                  <h1
                    className={cx(
                      'line-clamp-2 font-display text-[2.1rem] font-bold leading-[1.05] tracking-tight text-rmit-navy [text-wrap:balance] dark:text-ink',
                      short ? 'text-[2.8rem]' : 'sm:text-[3.6rem] lg:text-[4.2rem]',
                    )}
                  >
                    {head ? head.title : prefs.title}
                  </h1>
                  <p className={cx('mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-muted [text-wrap:balance] sm:text-[17px]', short ? 'line-clamp-2' : 'line-clamp-3 sm:mt-5')}>
                    {head ? head.text : prefs.description}
                  </p>
                  {canEdit && !head && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraft({ title: prefs.title, description: prefs.description })
                        setEditing(true)
                      }}
                      // Only while the pointer is over the title / description (always on touch screens).
                      className="absolute -top-9 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold text-faint opacity-0 transition hover:bg-card hover:text-ink focus-visible:opacity-100 group-hover/head:opacity-100 [@media(hover:none)]:opacity-100"
                    >
                      <Pencil className="h-3.5 w-3.5" /> Edit title and description
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {/* ── Search (under the description; at the top of the grid while searching / in View all) ── */}
          <div className={cx('mx-auto w-full px-5', rowMode ? (phone ? 'pb-8 pt-5' : short ? 'pb-7 pt-4' : 'pb-6 pt-6') : 'max-w-[96rem] sm:px-10')}>
            <label
              className={cx(
                'flex h-12 w-full items-center gap-3 rounded-full border border-line bg-card px-5 text-ink shadow-sm transition focus-within:border-ink/40 focus-within:shadow-md',
                rowMode ? 'mx-auto max-w-sm' : 'max-w-md',
              )}
            >
              <Search className="h-[18px] w-[18px] shrink-0 text-faint" />
              <input
                ref={searchBox}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setQuery('')
                    e.currentTarget.blur()
                  }
                }}
                placeholder={catName ? `Search in ${catName}…` : 'Search by title, topic, language…'}
                aria-label="Search publications"
                className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="-mr-1.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-line/60 hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : (
                <kbd className="hidden shrink-0 rounded border border-line px-1.5 text-[11px] font-semibold text-faint md:block">/</kbd>
              )}
            </label>
          </div>

          {rowMode ? (
            <>
              {/* ── The row ── */}
              {pubs === null ? (
                <div className="flex justify-center gap-6 overflow-hidden px-6" aria-hidden>
                  {Array.from({ length: phone ? 3 : 6 }).map((_, i) => (
                    <div key={i} style={{ width: coverW }} className="aspect-[640/906] shrink-0 animate-pulse rounded-2xl bg-line/60" />
                  ))}
                </div>
              ) : shown.length ? (
                <BookRow key={`${category}-${phone}-${coverW}`} pubs={shown} compact={phone} size={coverW} onHover={onHover} onOpen={onOpen} />
              ) : (
                <p className="py-16 text-center text-sm text-muted">Nothing in this category yet.</p>
              )}

              <div className={cx('flex justify-center px-6', phone ? 'pb-5 pt-8' : short ? 'pb-3 pt-5' : 'pb-6 pt-7')}>
                <button
                  type="button"
                  onClick={() => setMode('all')}
                  className="inline-flex h-12 items-center gap-2 rounded-full bg-rmit-red px-7 text-[15px] font-bold text-white shadow-lg shadow-rmit-red/30 transition hover:bg-rmit-red/90"
                >
                  <LayoutGrid className="h-4 w-4" /> View all publications
                </button>
              </div>
            </>
          ) : (
            /* ── View all / search results: every cover in a grid (like VideoView's thumbnails) ── */
            <section className="mx-auto w-full max-w-[96rem] px-5 pb-14 pt-8 sm:px-10">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('')
                      setMode('row')
                    }}
                    className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted transition hover:text-ink"
                  >
                    <ArrowLeft className="h-4 w-4" /> Back
                  </button>
                  <h1 className="font-display text-[2rem] font-bold leading-tight text-rmit-navy dark:text-ink sm:text-[2.6rem]">
                    {searching ? <>Results for “{query.trim()}”</> : (catName ?? 'All publications')}
                  </h1>
                  {searching && catName && <p className="mt-1 text-sm text-muted">In {catName}</p>}
                </div>
                <p className="text-sm text-muted">
                  {found.length} publication{found.length === 1 ? '' : 's'}
                </p>
              </div>
              {found.length ? (
                <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-9 sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))] sm:gap-x-7 sm:gap-y-12">
                  {found.map((p) => (
                    <GridCard key={p.key} p={p} categories={prefs.categories} onOpen={() => onOpen(p)} />
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3 py-24 text-center">
                  <p className="text-base font-semibold">
                    No publications match “{query.trim()}”{catName ? ` in ${catName}` : ''}.
                  </p>
                  <div className="flex gap-2">
                    {catName && (
                      <button type="button" onClick={() => setCategory(null)} className="rounded-full border border-line px-4 py-1.5 text-sm font-semibold text-muted transition hover:text-ink">
                        Search all categories
                      </button>
                    )}
                    <button type="button" onClick={() => setQuery('')} className="rounded-full border border-line px-4 py-1.5 text-sm font-semibold text-muted transition hover:text-ink">
                      Clear search
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      </main>

      <div className="mx-auto w-full max-w-[96rem] px-5 pb-6 sm:px-10">
        <SiteFooter compact />
      </div>

      {reading && <PublicationReader pub={reading} initialVariant={open!.variant} onClose={() => setOpen(null)} />}
    </div>
  )
}

/** One cover in "View all": the cover, then category · year, title and a line of facts. */
function GridCard({ p, categories, onOpen }: { p: Publication; categories: { id: string; name: string }[]; onOpen: () => void }) {
  const v = p.variants[0]
  if (!v) return null
  const cat = categories.find((c) => p.info.categories?.includes(c.id))?.name
  const meta = [cat, p.info.year].filter(Boolean).join(' · ')
  return (
    <button type="button" onClick={onOpen} className="group flex min-w-0 flex-col text-left">
      <span className="relative block aspect-[640/906] overflow-hidden rounded-xl bg-card shadow-md ring-1 ring-line transition duration-300 group-hover:-translate-y-1 group-hover:shadow-xl sm:rounded-2xl">
        <img src={pubUrl(v.cover)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
      </span>
      {meta && <span className="mt-3 text-[10px] font-bold uppercase tracking-[0.12em] text-faint sm:text-[11px]">{meta}</span>}
      <span className={cx('text-sm font-semibold leading-snug transition group-hover:text-rmit-red sm:text-base', meta ? 'mt-1' : 'mt-3')}>{p.title}</span>
      <span className="mt-1 text-xs text-muted">
        {p.variants.length > 1 ? `${p.variants.length} languages` : v.language} · {v.pages} pages · {pubSize(v.bytes)}
      </span>
    </button>
  )
}

function SignInFirst() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-surface px-6 text-center text-ink">
      <p className="text-lg font-semibold">Sign in to manage PublicationView.</p>
      <Link to="/publications" className="text-sm font-semibold text-muted underline underline-offset-4 hover:text-ink">
        Back to PublicationView
      </Link>
    </div>
  )
}
