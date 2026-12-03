import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  Backpack,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clapperboard,
  FlaskConical,
  FolderOpen,
  GraduationCap,
  HandHeart,
  Heart,
  LayoutGrid,
  Mic,
  Moon,
  Palette,
  Play,
  Search,
  Sparkles,
  Sun,
  Users,
  Volume2,
  VolumeX,
  X,
  type LucideIcon,
} from 'lucide-react'
import { YtPlayer } from '../components/hub/YtPlayer'
import { VideoDetail } from '../components/hub/VideoDetail'
import { TASK_VIDEO_CATEGORY, byDate, useHubVideos, type HubVideo } from '../lib/hubVideos'
import { DEMO_CATEGORIES } from '../data/demoVideos'
import { loadYouTubeApi, ytPoster } from '../lib/youtube'
import { useTheme } from '../lib/theme'
import { linkHost } from '../lib/links'
import { cx, formatDate } from '../lib/format'

/**
 * Render size for the cover and previews. YouTube draws a pause button over the first ~3 s
 * of every playback at a FIXED pixel size; rendering the player this big and scaling it
 * down shrinks that button to a speck. It costs nothing extra: embeds stream at most the
 * video's own top quality (1080p for the team's videos; checked at 1280–5120px).
 */
const HUGE = 5120

/** Where previews start, past studio slates and rating cards. */
const PREVIEW_START = 10
const LATEST_COUNT = 12
const FEATURED_COUNT = 8
const RECENT_MAX = 4
const MENU_KEY = 'mwr.hub.menu'
const RECENT_KEY = 'mwr.hub.recent'

/** Sidebar icon per category (anything new falls back to a clapperboard). */
const CATEGORY_ICON: Record<string, LucideIcon> = {
  [TASK_VIDEO_CATEGORY]: Users,
  'Student life': Backpack,
  'Study at RMIT': GraduationCap,
  Research: FlaskConical,
  'Design & art': Palette,
  'Talks & events': Mic,
  'Community & impact': HandHeart,
  'Brand & culture': Heart,
}

/** Per-browser view memory (never shared, never required) — guarded for private windows. */
function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw == null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}
function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage unavailable — fine */
  }
}

const shuffle = <T,>(a: T[]) => {
  const r = [...a]
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[r[i], r[j]] = [r[j], r[i]]
  }
  return r
}

/**
 * GCMC Videos Hub — the team's recent video work, for stakeholders to watch and then
 * fetch the final files (each video's FA link: a SharePoint file or a folder several
 * videos share). A featured video plays in a large card at the top (step through the
 * featured set with the arrows); rows by category below play a preview on hover; a click
 * opens the video large with its details and FA link beside it.
 *
 * A dedicated page (route outside the app shell): its own sidebar — branding, Home, the
 * categories and the viewer's recently watched — and no app chrome. Follows the app's
 * light / dark theme (toggle in the top bar). Read-only — nothing here writes anywhere
 * except this browser's own "recently watched" list.
 */
export function VideosHubPage() {
  const videos = useHubVideos()
  const { theme, toggle: toggleTheme } = useTheme()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [open, setOpen] = useState<HubVideo | null>(null)
  const [coverMuted, setCoverMuted] = useState(true)
  const [menuOpen, setMenuOpen] = useState(() => readLocal<string>(MENU_KEY, 'shown') !== 'hidden')
  const toggleMenu = () =>
    setMenuOpen((o) => {
      writeLocal(MENU_KEY, o ? 'hidden' : 'shown')
      return !o
    })
  const searchRef = useRef<HTMLInputElement>(null)

  // Recently watched (this browser only).
  // Collapsed rail: an INSTANT label beside the hovered icon (the browser's title tip lags).
  // Drawn fixed on the page, since the rail's scrolling list would clip it.
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null)
  useEffect(() => setTip(null), [menuOpen])
  const railTip = (text: string) =>
    menuOpen
      ? {}
      : {
          onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
            const r = e.currentTarget.getBoundingClientRect()
            setTip({ text, top: r.top + r.height / 2, left: r.right + 12 })
          },
          onMouseLeave: () => setTip(null),
        }
  const [recentKeys, setRecentKeys] = useState<string[]>(() => readLocal<string[]>(RECENT_KEY, []))
  const openVideo = (v: HubVideo) => {
    setOpen(v)
    setRecentKeys((keys) => {
      const next = [v.key, ...keys.filter((k) => k !== v.key)].slice(0, RECENT_MAX)
      writeLocal(RECENT_KEY, next)
      return next
    })
  }
  // The last few only (lists saved by older versions may hold more).
  const recent = recentKeys.map((k) => videos.find((v) => v.key === k)).filter((v): v is HubVideo => !!v).slice(0, RECENT_MAX)

  // Warm up YouTube now, so the featured video and the first hover preview start straight
  // away: the player script, and connections to its hosts.
  useEffect(() => {
    void loadYouTubeApi().catch(() => {})
    const links = ['https://www.youtube-nocookie.com', 'https://www.youtube.com', 'https://i.ytimg.com'].map((href) => {
      const l = document.createElement('link')
      l.rel = 'preconnect'
      l.href = href
      l.crossOrigin = ''
      document.head.appendChild(l)
      return l
    })
    return () => links.forEach((l) => l.remove())
  }, [])
  useEffect(() => {
    const prev = document.title
    document.title = 'GCMC Videos Hub'
    return () => {
      document.title = prev
    }
  }, [])

  // Featured: a shuffled handful (fresh each visit), stepped through with ▲ / ▼.
  const [featuredKeys, setFeaturedKeys] = useState<string[]>([])
  const [featIdx, setFeatIdx] = useState(0)
  useEffect(() => {
    if (!featuredKeys.length || featuredKeys.some((k) => !videos.some((v) => v.key === k))) {
      setFeaturedKeys(shuffle(videos).slice(0, FEATURED_COUNT).map((v) => v.key))
      setFeatIdx(0)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videos])
  const featured = featuredKeys.map((k) => videos.find((v) => v.key === k)).filter((v): v is HubVideo => !!v)
  const cover = featured[featIdx] ?? null
  const step = (d: 1 | -1) => setFeatIdx((i) => (i + d + featured.length) % Math.max(1, featured.length))

  const categories = useMemo(() => {
    const count = new Map<string, number>()
    for (const v of videos) count.set(v.category, (count.get(v.category) ?? 0) + 1)
    const order = [TASK_VIDEO_CATEGORY, ...DEMO_CATEGORIES]
    const names = [...order.filter((c) => count.has(c)), ...[...count.keys()].filter((c) => !order.includes(c)).sort()]
    return names.map((name) => ({ name, count: count.get(name)!, icon: CATEGORY_ICON[name] ?? Clapperboard }))
  }, [videos])

  const q = query.trim().toLowerCase()
  const filtered = useMemo(
    () =>
      videos.filter(
        (v) =>
          (!category || v.category === category) &&
          (!q || [v.title, v.taskName, v.campaign, v.squad, v.category, ...v.people].some((s) => s.toLowerCase().includes(q))),
      ),
    [videos, category, q],
  )
  const gridMode = Boolean(category || q)
  const goHome = () => {
    setCategory(null)
    setQuery('')
  }
  // Esc in a category or a search → back to everything. (With a video open, Esc closes the
  // video instead — the detail view handles it first and marks the key as used.)
  useEffect(() => {
    if (!gridMode || open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      setCategory(null)
      setQuery('')
      searchRef.current?.blur()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [gridMode, open])

  return (
    <div className="hub flex h-screen gap-4 overflow-hidden bg-surface p-3 text-ink sm:gap-5 sm:p-5">
      {/* ── Sidebar card: brand · Home · categories · recently watched ── */}
      {/* Floating: no panel behind it — items sit on the page, the active one a red pill. */}
      {/* A click on its empty space collapses / expands it too (links and buttons keep their own). */}
      <aside
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a, button, input')) return
          toggleMenu()
        }}
        className={cx('group/side relative hidden shrink-0 cursor-pointer flex-col py-4 transition-[width] duration-300 md:flex', menuOpen ? 'w-[18.5rem] pl-1 pr-4' : 'w-[68px] px-1')}
      >
        <Link to="/" title={menuOpen ? 'GCMC Dashboard' : undefined} {...railTip('GCMC Dashboard')} className={cx('flex items-center gap-3 transition hover:opacity-80', menuOpen ? 'px-2' : 'justify-center')}>
          {menuOpen ? (
            <>
              <img src="/RMIT_full.svg" alt="RMIT" className="h-8 w-auto shrink-0 dark:hidden" />
              <img src="/RMIT_red.svg" alt="RMIT" className="hidden h-8 w-auto shrink-0 dark:block" />
            </>
          ) : (
            // Collapsed: just the RMIT pixel.
            <img src="/RMIT_pixel.svg" alt="RMIT" className="h-7 w-7 shrink-0" />
          )}
          {menuOpen && (
            <span className="min-w-0 leading-tight">
              <span className="block text-[15px] font-black tracking-tight">GCMC</span>
              <span className="block text-[13px] font-bold text-rmit-red">Videos Hub</span>
            </span>
          )}
        </Link>

        <nav className="hub-scroll mt-10 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
          {/* One list: "All" (everything — what Home was) first, then each category. */}
          {menuOpen && <SideHeading first>Categories</SideHeading>}
          <SideItem icon={LayoutGrid} label="All" count={videos.length} active={!category && !q} collapsed={!menuOpen} onClick={goHome} hover={railTip(`All · ${videos.length}`)} />
          {categories.map((c) => (
            <SideItem
              key={c.name}
              icon={c.icon}
              label={c.name}
              count={c.count}
              active={category === c.name}
              collapsed={!menuOpen}
              onClick={() => setCategory(category === c.name ? null : c.name)}
              hover={railTip(`${c.name} · ${c.count}`)}
            />
          ))}

          {menuOpen && recent.length > 0 && (
            <>
              <SideHeading>Recently watched</SideHeading>
              <div className="flex flex-col gap-2">
                {recent.map((v) => (
                  <button key={v.key} type="button" onClick={() => openVideo(v)} className="group flex items-center gap-3.5 rounded-2xl p-2 text-left transition hover:bg-card">
                    <img src={ytPoster(v.videoId)} alt="" loading="lazy" className="h-12 w-[4.5rem] shrink-0 rounded-xl object-cover" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{v.title}</span>
                      <span className="mt-0.5 block truncate text-xs text-muted">{v.category}</span>
                    </span>
                    <Play className="h-3.5 w-3.5 shrink-0 fill-current text-faint transition group-hover:text-rmit-red" />
                  </button>
                ))}
              </div>
            </>
          )}
        </nav>

        <div className="mt-6 flex flex-col gap-1.5 pt-2">
          <button
            type="button"
            onClick={toggleTheme}
            title={menuOpen ? (theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode') : undefined}
            {...railTip(theme === 'dark' ? 'Light mode' : 'Dark mode')}
            aria-label="Toggle theme"
            className={cx('flex items-center gap-3.5 rounded-2xl px-4 py-2.5 text-[15px] font-medium text-muted transition hover:text-ink', !menuOpen && 'justify-center')}
          >
            {theme === 'dark' ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
            {menuOpen && (theme === 'dark' ? 'Light mode' : 'Dark mode')}
          </button>
          <Link
            to="/"
            title={menuOpen ? 'Back to the GCMC Dashboard' : undefined}
            {...railTip('Back to dashboard')}
            className={cx('flex items-center gap-3.5 rounded-2xl px-4 py-2.5 text-[15px] font-medium text-muted transition hover:text-ink', !menuOpen && 'justify-center')}
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            {menuOpen && 'Back to dashboard'}
          </Link>
        </div>

        {/* Show / hide the menu: a hairline along the menu's right edge with a small round
            button on it, both shown only while the pointer is over the menu (or the button
            has keyboard focus). */}
        <button
          type="button"
          onClick={toggleMenu}
          title={menuOpen ? 'Hide menu' : 'Show menu'}
          aria-label={menuOpen ? 'Hide menu' : 'Show menu'}
          className="peer absolute -right-3 top-1/2 z-20 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border-2 border-line bg-surface text-faint opacity-0 transition hover:border-faint hover:text-ink focus-visible:opacity-100 group-hover/side:opacity-100"
        >
          {menuOpen ? <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2.5} /> : <ChevronRight className="h-3.5 w-3.5" strokeWidth={2.5} />}
        </button>
        <span
          aria-hidden
          className="pointer-events-none absolute -right-px bottom-4 top-4 w-0.5 rounded-full bg-line opacity-0 transition peer-focus-visible:opacity-100 group-hover/side:opacity-100"
        />
      </aside>

      {/* ── Content ── */}
      <main className="hub-scroll min-w-0 flex-1 overflow-y-auto rounded-3xl">
        <div className="mx-auto max-w-[104rem] pb-24 md:pb-10">
          {/* Top bar: brand (small screens) · search. (Theme sits in the sidebar / phone dock.) */}
          <div className="flex items-center gap-3">
            <Link to="/" className="flex shrink-0 items-center gap-2 md:hidden">
              <img src="/RMIT_full.svg" alt="RMIT" className="h-7 w-auto dark:hidden" />
              <img src="/RMIT_red.svg" alt="RMIT" className="hidden h-7 w-auto dark:block" />
            </Link>
            <label className="relative min-w-0 flex-1 sm:max-w-md">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search videos, campaigns, people…"
                aria-label="Search videos"
                // A firm outline + soft shadow so it reads against the near-white page; the
                // outline darkens on hover / focus.
                className="h-11 w-full rounded-full border border-navy-100 bg-card pl-11 pr-9 text-sm text-ink shadow-sm outline-none transition placeholder:text-muted hover:border-navy-200 focus:border-navy-300 dark:border-white/15 dark:hover:border-white/25 dark:focus:border-white/40"
              />
              {query && (
                <button type="button" onClick={() => setQuery('')} title="Clear" className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-0.5 text-faint hover:text-ink">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </label>
          </div>

          {/* Categories as chips on small screens (the sidebar holds them on desktop). */}
          <div className="hub-scroll mt-4 flex gap-2 overflow-x-auto md:hidden">
            <CatChip active={!category} onClick={() => setCategory(null)}>
              All
            </CatChip>
            {categories.map((c) => (
              <CatChip key={c.name} active={category === c.name} onClick={() => setCategory(category === c.name ? null : c.name)}>
                {c.name}
              </CatChip>
            ))}
          </div>

          {/* ── Featured card ── (taken down while a video is open, restarted fresh after — see YtPlayer) */}
          {cover && (
            <section className="relative mt-5 h-[clamp(340px,54vh,580px)] overflow-hidden rounded-3xl bg-black text-white">
              {open ? (
                <img src={ytPoster(cover.videoId, true)} alt="" className="absolute inset-0 h-full w-full object-cover" />
              ) : (
                <YtPlayer key={cover.key} videoId={cover.videoId} start={PREVIEW_START} muted={coverMuted} bigPoster base={HUGE} crop={1.2} />
              )}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/80 via-black/30 to-transparent" />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/60 to-transparent" />
              {/* The whole cover opens the hub's own full view — a click never reaches YouTube's player. */}
              <button type="button" onClick={() => openVideo(cover)} aria-label={`Watch ${cover.title}`} className="absolute inset-0 cursor-pointer" />

              {/* Text lets clicks through to the cover; its buttons take their own. */}
              <div className="pointer-events-none absolute inset-y-0 left-0 flex max-w-xl flex-col justify-end gap-3 p-6 sm:p-9">
                <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold backdrop-blur">
                  <Sparkles className="h-3.5 w-3.5 text-amber-300" /> Featured · {cover.category}
                  {cover.demo && <span className="text-white/55">· Demo</span>}
                </span>
                <h2 className="text-3xl font-black uppercase leading-[1.05] tracking-tight drop-shadow-lg sm:text-[2.6rem]">{cover.title}</h2>
                <p className="flex flex-wrap items-center gap-x-2 text-sm text-white/75">
                  {[formatDate(cover.date), cover.campaign, cover.squad].filter(Boolean).map((b, i) => (
                    <span key={i} className="flex items-center gap-2">
                      {i > 0 && <span className="h-1 w-1 rounded-full bg-white/50" />}
                      {b}
                    </span>
                  ))}
                </p>
                {cover.description && <p className="line-clamp-2 max-w-lg text-sm leading-relaxed text-white/80">{cover.description}</p>}
                <div className="pointer-events-auto mt-2 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => openVideo(cover)}
                    className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-[#0b0b22] transition hover:bg-white/85"
                  >
                    <Play className="h-4 w-4 fill-current" /> Watch
                  </button>
                  {cover.faUrl && (
                    <a
                      href={cover.faUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={cover.faUrl}
                      className="inline-flex items-center gap-2 rounded-full bg-white/15 px-5 py-2.5 text-sm font-semibold backdrop-blur transition hover:bg-white/25"
                    >
                      <FolderOpen className="h-4 w-4" /> Open FA folder
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setCoverMuted((m) => !m)}
                    title={coverMuted ? 'Sound on' : 'Sound off'}
                    aria-label={coverMuted ? 'Sound on' : 'Sound off'}
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 backdrop-blur transition hover:bg-white/25"
                  >
                    {coverMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Step through the featured set. */}
              {featured.length > 1 && (
                <div className="absolute right-5 top-1/2 flex -translate-y-1/2 flex-col items-center gap-2">
                  <RoundBtn onClick={() => step(-1)} title="Previous featured video">
                    <ChevronUp className="h-4 w-4" />
                  </RoundBtn>
                  <div className="flex flex-col items-center gap-1 py-1">
                    {featured.map((v, i) => (
                      <button
                        key={v.key}
                        type="button"
                        onClick={() => setFeatIdx(i)}
                        aria-label={`Featured ${i + 1}: ${v.title}`}
                        className={cx('w-1.5 rounded-full transition-all', i === featIdx ? 'h-5 bg-white' : 'h-1.5 bg-white/40 hover:bg-white/70')}
                      />
                    ))}
                  </div>
                  <RoundBtn onClick={() => step(1)} title="Next featured video">
                    <ChevronDown className="h-4 w-4" />
                  </RoundBtn>
                </div>
              )}
            </section>
          )}

          {/* ── Rows (browsing) or a grid (a category / search) ── */}
          {videos.length === 0 ? (
            <p className="mt-10 text-center text-sm text-muted">No videos yet — add YouTube links to tasks’ asset lines and they’ll appear here.</p>
          ) : gridMode ? (
            <section className="mt-7">
              <h3 className="text-xl font-bold">
                {category ?? 'Search'}
                <span className="ml-2 text-sm font-medium text-muted">
                  {filtered.length} video{filtered.length === 1 ? '' : 's'}
                  {q && <> matching “{query.trim()}”</>}
                </span>
              </h3>
              {filtered.length ? (
                <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-5 gap-y-6">
                  {filtered.map((v) => (
                    <VideoCard key={v.key} v={v} onOpen={openVideo} fluid />
                  ))}
                </div>
              ) : (
                <p className="py-10 text-center text-sm text-muted">Nothing matches.</p>
              )}
            </section>
          ) : (
            <div className="mt-3 space-y-2">
              <Row title="Latest" videos={videos.slice(0, LATEST_COUNT)} onOpen={openVideo} />
              {categories.map((c) => (
                <Row key={c.name} title={c.name} videos={videos.filter((v) => v.category === c.name).sort(byDate)} onOpen={openVideo} onSeeAll={() => setCategory(c.name)} />
              ))}
            </div>
          )}
        </div>
      </main>

      {tip && (
        <div
          role="tooltip"
          style={{ top: tip.top, left: tip.left }}
          className="pointer-events-none fixed z-50 -translate-y-1/2 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-xs font-semibold text-card shadow-lg"
        >
          {tip.text}
        </div>
      )}

      {/* Phones: a floating dock in place of the sidebar. */}
      <nav className="fixed inset-x-0 bottom-4 z-30 mx-auto flex w-fit items-center gap-1 rounded-full bg-[#0b0b22] p-1.5 shadow-xl md:hidden">
        <DockBtn active={!category && !q} label="All videos" onClick={goHome}>
          <LayoutGrid className="h-5 w-5" />
        </DockBtn>
        <DockBtn label="Search" onClick={() => searchRef.current?.focus()}>
          <Search className="h-5 w-5" />
        </DockBtn>
        <DockBtn label="Theme" onClick={toggleTheme}>
          {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </DockBtn>
        <Link to="/" aria-label="Back to dashboard" className="flex h-11 w-11 items-center justify-center rounded-full text-white/70 transition hover:text-white">
          <ArrowLeft className="h-5 w-5" />
        </Link>
      </nav>

      {open && <VideoDetail video={open} all={videos} onSwitch={openVideo} onClose={() => setOpen(null)} />}
    </div>
  )
}

// ── Pieces ──────────────────────────────────────────────────────────────────

function SideHeading({ children, first }: { children: React.ReactNode; first?: boolean }) {
  return <p className={cx('mb-3 px-4 text-base font-bold text-muted', first ? 'mt-0' : 'mt-10')}>{children}</p>
}

function SideItem({
  icon: Icon,
  label,
  count,
  active,
  collapsed,
  onClick,
  hover,
}: {
  icon: LucideIcon
  label: string
  count?: number
  active: boolean
  collapsed: boolean
  onClick: () => void
  /** Collapsed rail: show / hide the instant label (see railTip). */
  hover?: { onMouseEnter?: (e: React.MouseEvent<HTMLElement>) => void; onMouseLeave?: () => void }
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      {...hover}
      aria-label={collapsed ? label : undefined}
      aria-current={active ? 'page' : undefined}
      className={cx(
        'flex items-center gap-3.5 rounded-2xl px-4 py-3 text-left text-[15px] transition',
        collapsed && 'justify-center',
        // Floating menu: the active item is a solid red pill; the rest are plain text.
        active ? 'bg-rmit-red font-semibold text-white shadow-md shadow-rmit-red/25' : 'font-medium text-muted hover:text-ink',
      )}
    >
      <Icon className="h-5 w-5 shrink-0" />
      {!collapsed && <span className="min-w-0 flex-1 truncate">{label}</span>}
      {!collapsed && count !== undefined && (
        <span className={cx('shrink-0 text-xs font-semibold tabular-nums', active ? 'text-white/75' : 'text-faint')}>{count}</span>
      )}
    </button>
  )
}

function RoundBtn({ onClick, title, children }: { onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className="flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[#0b0b22] shadow transition hover:bg-white"
    >
      {children}
    </button>
  )
}

function CatChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx('shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition', active ? 'bg-rmit-red text-white' : 'bg-card text-muted hover:text-ink')}
    >
      {children}
    </button>
  )
}

function DockBtn({ active, label, onClick, children }: { active?: boolean; label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cx('flex h-11 w-11 items-center justify-center rounded-full transition', active ? 'bg-rmit-red text-white' : 'text-white/70 hover:text-white')}
    >
      {children}
    </button>
  )
}

/** One horizontally scrolling row, with arrow buttons on hover. */
function Row({ title, videos, onOpen, onSeeAll }: { title: string; videos: HubVideo[]; onOpen: (v: HubVideo) => void; onSeeAll?: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: true, end: false })
  const update = () => {
    const el = ref.current
    if (!el) return
    setEdges({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 })
  }
  useEffect(update, [videos])
  const scroll = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.85, behavior: 'smooth' })
  if (!videos.length) return null
  return (
    <section className="group/row relative">
      <div className="flex items-baseline justify-between px-1 pt-5">
        <h3 className="text-lg font-bold">{title}</h3>
        {onSeeAll && (
          <button type="button" onClick={onSeeAll} className="text-sm font-medium text-muted transition hover:text-rmit-red">
            See all
          </button>
        )}
      </div>
      {/* py/px leave room for a card to grow on hover inside the scroller. */}
      <div ref={ref} onScroll={update} className="hub-row -mx-1 flex snap-x gap-5 overflow-x-auto scroll-smooth px-1 py-3">
        {videos.map((v) => (
          <VideoCard key={v.key} v={v} onOpen={onOpen} />
        ))}
      </div>
      {!edges.start && <ArrowBtn side="left" onClick={() => scroll(-1)} />}
      {!edges.end && <ArrowBtn side="right" onClick={() => scroll(1)} />}
    </section>
  )
}

function ArrowBtn({ side, onClick }: { side: 'left' | 'right'; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={side === 'left' ? 'Scroll left' : 'Scroll right'}
      className={cx(
        // Centred on the thumbnails (heading ~48 px + row padding + half a 16:9 card), not the title below.
        'absolute top-[146px] z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-card text-ink opacity-0 shadow-lg ring-1 ring-line transition hover:text-rmit-red group-hover/row:opacity-100',
        side === 'left' ? '-left-3' : '-right-3',
      )}
    >
      {side === 'left' ? <ChevronLeft className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
    </button>
  )
}

/**
 * A video card: the video, then its title and date underneath (one line each, cut with an
 * ellipsis). Hovering plays a silent preview (rendered big and scaled down, so YouTube's
 * own interface is cropped away or shrunk to a speck) and, when the video has an FA link,
 * shows an "Open FA folder" pill over the bottom of the video — over it, never below, so
 * the card never changes size. Click → details.
 */
function VideoCard({ v, onOpen, fluid }: { v: HubVideo; onOpen: (v: HubVideo) => void; fluid?: boolean }) {
  const [preview, setPreview] = useState(false)
  const [showing, setShowing] = useState(false)
  const timer = useRef(0)
  // Start almost at once (a brush past a card shouldn't load a video); a thin line shows
  // while the player loads.
  const start = () => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setPreview(true), 150)
  }
  const stop = () => {
    window.clearTimeout(timer.current)
    setPreview(false)
    setShowing(false)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return (
    <div onMouseEnter={start} onMouseLeave={stop} className={cx('group shrink-0 snap-start', fluid ? 'w-full' : 'w-[270px] sm:w-[300px]')}>
      <div className="relative aspect-video overflow-hidden rounded-2xl bg-subtle transition duration-300 group-hover:-translate-y-1 group-hover:shadow-xl">
        {/* 16:9 crops away the bars YouTube's 4:3 thumbnails carry. */}
        <button
          type="button"
          onClick={() => onOpen(v)}
          aria-label={`Watch ${v.title}`}
          className="absolute inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rmit-red"
        >
          <img src={ytPoster(v.videoId)} alt="" loading="lazy" className="absolute inset-0 h-full w-full scale-[1.02] object-cover" />
          {preview && <YtPlayer videoId={v.videoId} start={PREVIEW_START} muted base={HUGE} crop={1.3} onShown={() => setShowing(true)} className="!bg-transparent" />}
          {preview && !showing && (
            <span className="absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden bg-white/10">
              <span className="hub-load block h-full w-1/3 bg-rmit-red" />
            </span>
          )}
        </button>
        {v.faUrl && (
          <a
            href={v.faUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={v.faUrl}
            className="absolute bottom-2.5 left-2.5 z-10 inline-flex translate-y-1 items-center gap-1.5 rounded-full bg-black/65 px-3 py-1.5 text-xs font-semibold text-white opacity-0 backdrop-blur transition duration-200 hover:bg-black/80 focus-visible:translate-y-0 focus-visible:opacity-100 group-hover:translate-y-0 group-hover:opacity-100"
          >
            <FolderOpen className="h-3.5 w-3.5" /> Open FA folder
            <span className="font-normal text-white/60">· {linkHost(v.faUrl)}</span>
          </a>
        )}
      </div>
      <button type="button" onClick={() => onOpen(v)} title={v.title} className="mt-2.5 block w-full px-0.5 text-left">
        <span className="block truncate text-[15px] font-semibold text-ink transition group-hover:text-rmit-red">{v.title}</span>
        <span className="mt-0.5 block truncate text-xs text-muted">{formatDate(v.date)}</span>
      </button>
    </div>
  )
}
