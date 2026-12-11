import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowRightLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  FolderOpen,
  Settings,
  House,
  Moon,
  Pencil,
  Play,
  Search,
  Sun,
  Volume2,
  VolumeX,
  X,
  type LucideIcon,
  CalendarDays,
  CalendarRange,
  Clock,
  SlidersHorizontal,
  Tags,
  Trash2,
} from 'lucide-react'
import { YtPlayer } from '../components/hub/YtPlayer'
import { VideoDetail } from '../components/hub/VideoDetail'
import { UNCATEGORISED, byDate, coverPool, useHubVideos, type HubVideo } from '../lib/hubVideos'
import { useStore } from '../data/store'
import type { VideoHubPrefs } from '../types'
import { MIcon } from '../components/ui/MIcon'
import { isModalOpen } from '../components/ui/Modal'
import { HubTaskModal } from '../components/hub/HubTaskModal'
import { HubSettings, VideoForm } from '../components/hub/HubSettings'
import { RemoveVideoDialog } from '../components/hub/RemoveVideoDialog'
import { Modal } from '../components/ui/Modal'
import { useAuth } from '../lib/auth'
import { BrandDivider, HubLockup, HubWordmark, previewBrandVariant } from '../components/hub/HubBrand'
import { loadYouTubeApi } from '../lib/youtube'
import { Poster } from '../components/hub/Poster'
import { deviceTheme, restoreAppTheme, showPageTheme, useTheme } from '../lib/theme'
import { useItemInsights } from '../lib/insights'
import { cx, formatDate } from '../lib/format'
import { specsText } from '../components/VideoSpecs'
import { SiteFooter } from '../components/SiteFooter'

/**
 * Render size for the cover and previews. YouTube draws a pause button over the first ~3 s
 * of every playback at a FIXED pixel size; rendering the player this big and scaling it
 * down shrinks that button to a speck. It costs nothing extra: embeds stream at most the
 * video's own top quality (1080p for the team's videos; checked at 1280–5120px).
 */
const HUGE = 5120

/**
 * Touch devices (phones, tablets) get NO live players in the browse view: a 5120px-wide
 * YouTube iframe blows past iOS Safari's per-page memory limit and crashes the tab ("A
 * problem repeatedly occurred"). There the cover shows its poster and cards skip hover
 * previews (which touch never had anyway). Tapping still opens the full player.
 */
const TOUCH = typeof window !== 'undefined' && !!window.matchMedia?.('(hover: none), (pointer: coarse)').matches

/** Where previews start, past studio slates and rating cards. */
const PREVIEW_START = 10
const LATEST_COUNT = 12
const FEATURED_COUNT = 8
const RECENT_MAX = 4
const MENU_KEY = 'mwr.hub.menu'
const RECENT_KEY = 'mwr.hub.recent'

const MODE_KEY = 'mwr.hub.mode'

// ── Time filters (by upload date) ──
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const isoDaysAgo = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return isoDay(d)
}
type TimeKey = 'month' | 'year' | 'custom'
const TIME_OPTIONS: { key: TimeKey; label: string; icon: LucideIcon }[] = [
  { key: 'month', label: 'Last month', icon: CalendarDays },
  { key: 'year', label: 'Last year', icon: CalendarRange },
  { key: 'custom', label: 'Custom span', icon: SlidersHorizontal },
]
/** Upload-date window for a time option, inclusive ISO days. Rolling: the last 30 / 365 days. */
function timeWindow(key: TimeKey, span: { from: string; to: string }): [string, string] {
  const today = isoDay(new Date())
  if (key === 'month') return [isoDaysAgo(30), today]
  if (key === 'year') return [isoDaysAgo(365), today]
  return span.from <= span.to ? [span.from, span.to] : [span.to, span.from]
}
const inWindow = (v: HubVideo, [a, b]: [string, string]) => !!v.date && v.date >= a && v.date <= b

/** Opens a task's details over the hub (the cards' "Open task"). */
const OpenTaskContext = createContext<(taskId: string) => void>(() => {})

/** Signed-in actions on a card: edit / remove the video (null when signed out). */
const CardActionsContext = createContext<{ edit: (v: HubVideo) => void; remove: (v: HubVideo) => void } | null>(null)

/** Sidebar glyph: a lucide icon, or a category's Material icon (Settings → Videos Hub). */
type IconLike = LucideIcon | ((p: { className?: string }) => React.ReactElement)
const glyphCache = new Map<string, IconLike>()
const materialGlyph = (name: string): IconLike => {
  let g = glyphCache.get(name)
  if (!g) {
    g = ({ className }: { className?: string }) => <MIcon name={name} size={18} className={className} />
    glyphCache.set(name, g)
  }
  return g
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
  // The menu's edge toggle (hairline + round button) shows while the pointer MOVES over
  // the menu, and fades after 1 s without movement (or when it leaves).
  const [edgeAwake, setEdgeAwake] = useState(false)
  const edgeTimer = useRef(0)
  const wakeEdge = () => {
    setEdgeAwake(true)
    window.clearTimeout(edgeTimer.current)
    edgeTimer.current = window.setTimeout(() => setEdgeAwake(false), 1000)
  }
  useEffect(() => () => window.clearTimeout(edgeTimer.current), [])
  // /videos/settings — the hub's own Settings, for signed-in team members only.
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { canEdit } = useAuth()
  const inSettings = /^\/videos\/settings\/?$/.test(pathname)
  useEffect(() => {
    if (inSettings && !canEdit) navigate('/videos', { replace: true })
  }, [inSettings, canEdit, navigate])
  // A task's details, opened from a card's "Open task" (read-only, over the page).
  const [taskId, setTaskId] = useState<string | null>(null)
  // How it opens: its details, or (from VideoView Settings' edit button) straight on its Assets.
  const [taskStartOn, setTaskStartOn] = useState<'details' | 'assets'>('details')
  const openTaskOn = (id: string, on: 'details' | 'assets' = 'details') => {
    setTaskStartOn(on)
    setTaskId(id)
  }
  // Signed-in card actions: edit (a task video opens its task's Assets; one added in
  // VideoView opens its form) and remove (see RemoveVideoDialog).
  const [removing, setRemoving] = useState<HubVideo | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const cardActions = useMemo(
    () => ({
      edit: (v: HubVideo) => (v.standaloneId ? setEditingId(v.standaloneId) : v.taskId && openTaskOn(v.taskId, 'assets')),
      remove: (v: HubVideo) => setRemoving(v),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  const [brandVariant] = useState(previewBrandVariant)
  const { theme, toggle: toggleTheme } = useTheme()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  // Browse by category OR by time (upload date) — one at a time; the mode is remembered per browser.
  const [filterMode, setFilterMode] = useState<'category' | 'time'>(() => (readLocal<string>(MODE_KEY, 'category') === 'time' ? 'time' : 'category'))
  const [timeRange, setTimeRange] = useState<TimeKey | null>(null)
  const [span, setSpan] = useState(() => ({ from: isoDaysAgo(90), to: isoDay(new Date()) }))
  const [open, setOpen] = useState<HubVideo | null>(null)
  // Insights: a video's full view (opens + seconds on screen).
  useItemInsights('video', open)
  const [coverMuted, setCoverMuted] = useState(true)
  const [menuOpen, setMenuOpen] = useState(() => readLocal<string>(MENU_KEY, 'shown') !== 'hidden')
  const toggleMenu = () =>
    setMenuOpen((o) => {
      writeLocal(MENU_KEY, o ? 'hidden' : 'shown')
      return !o
    })
  const searchRef = useRef<HTMLInputElement>(null)
  /** Computers: the search box in the sidebar, under the logo. */
  const sideSearchRef = useRef<HTMLInputElement>(null)
  // Phones: the search box is closed until the dock's Search opens it (it stays open while a search is on).
  const [searchOpen, setSearchOpen] = useState(false)
  const openSearch = () => {
    setSearchOpen(true)
    window.setTimeout(() => searchRef.current?.focus(), 0)
  }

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
    document.title = 'GCMC VideoView'
    return () => {
      document.title = prev
    }
  }, [])

  const { settings, loading } = useStore()
  // Featured: a shuffled handful (fresh each visit) of the videos allowed on the cover
  // (VideoView settings → the Cover ticks), stepped through with ▲ / ▼.
  const [featuredKeys, setFeaturedKeys] = useState<string[]>([])
  const [featIdx, setFeatIdx] = useState(0)
  const coverExcluded = settings.videoHub?.coverExcluded ?? []
  const pool = useMemo(() => coverPool(videos, coverExcluded), [videos, coverExcluded])
  useEffect(() => {
    if (!featuredKeys.length || featuredKeys.some((k) => !pool.some((v) => v.key === k))) {
      setFeaturedKeys(shuffle(pool).slice(0, FEATURED_COUNT).map((v) => v.key))
      setFeatIdx(0)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool])
  const featured = featuredKeys.map((k) => videos.find((v) => v.key === k)).filter((v): v is HubVideo => !!v)
  const cover = featured[featIdx] ?? null
  const step = (d: 1 | -1) => setFeatIdx((i) => (i + d + featured.length) % Math.max(1, featured.length))

  // Categories in Settings order (only those with videos); a video counts in each of its categories.
  const editingVideo = editingId ? (settings.hubVideos ?? []).find((v) => v.id === editingId) : undefined
  // A video that's gone (removed from its card or its own view) closes its view.
  useEffect(() => {
    if (open && !loading && !videos.some((v) => v.key === open.key)) setOpen(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videos])
  // Default theme (Settings → VideoView) for people who haven't picked one; remembered so
  // the next visit's first paint already uses it (index.html reads mwr.hub.defaultTheme).
  const defaultTheme = settings.videoHub?.defaultTheme ?? 'dark'
  useEffect(() => {
    if (loading) return
    try {
      localStorage.setItem('mwr.hub.defaultTheme', defaultTheme)
    } catch {
      /* fine */
    }
    showPageTheme(defaultTheme === 'system' ? deviceTheme() : defaultTheme)
  }, [defaultTheme, loading])
  // Leaving VideoView (back to the dashboard): VideoView's theme mustn't stick there.
  useEffect(() => () => restoreAppTheme(), [])
  const categoryIcon = (name: string) =>
    settings.videoCategories?.find((c) => c.name === name)?.icon ?? (name === UNCATEGORISED ? 'category' : 'movie')
  const categories = useMemo(() => {
    const count = new Map<string, number>()
    for (const v of videos) for (const c of v.categories) count.set(c, (count.get(c) ?? 0) + 1)
    const defined = (settings.videoCategories ?? []).filter((c) => count.has(c.name))
    const list = defined.map((c) => ({ name: c.name, count: count.get(c.name)!, icon: materialGlyph(c.icon) }))
    // Names not in Settings — demo videos (local testing) and "Uncategorised" (always last).
    const extra = [...count.keys()]
      .filter((n) => !defined.some((c) => c.name === n))
      .sort((a, b) => Number(a === UNCATEGORISED) - Number(b === UNCATEGORISED) || a.localeCompare(b))
    return [...list, ...extra.map((name) => ({ name, count: count.get(name)!, icon: materialGlyph(name === UNCATEGORISED ? 'category' : 'movie') }))]
  }, [videos, settings.videoCategories])

  const q = query.trim().toLowerCase()
  const phoneSearch = searchOpen || !!query
  const win = timeRange ? timeWindow(timeRange, span) : null
  // Advanced search (the Filters panel under the search box): every group narrows further.
  const [adv, setAdv] = useState<AdvFilters>(NO_FILTERS)
  const [advOpen, setAdvOpen] = useState(false)
  const advCount =
    (adv.cats.length ? 1 : 0) + (adv.campaigns.length ? 1 : 0) + (adv.squads.length ? 1 : 0) + (adv.people.length ? 1 : 0) +
    (adv.sizes.length ? 1 : 0) + (adv.lengths.length ? 1 : 0) +
    (adv.from || adv.to ? 1 : 0) + (adv.fa !== 'any' ? 1 : 0) + (adv.source !== 'any' ? 1 : 0)
  const filtered = useMemo(
    () =>
      videos.filter(
        (v) =>
          (!category || v.categories.includes(category)) &&
          (!win || inWindow(v, win)) &&
          (!q || [v.title, v.taskName, v.campaign, v.squad, v.description ?? '', ...v.categories, ...v.people].some((s) => s.toLowerCase().includes(q))) &&
          (!adv.cats.length || v.categories.some((c) => adv.cats.includes(c))) &&
          (!adv.campaigns.length || adv.campaigns.includes(v.campaign)) &&
          (!adv.squads.length || adv.squads.includes(v.squad)) &&
          (!adv.people.length || v.people.some((pp) => adv.people.includes(pp))) &&
          (!adv.sizes.length || v.sizes.some((x) => adv.sizes.includes(x))) &&
          (!adv.lengths.length || v.lengths.some((x) => adv.lengths.includes(x))) &&
          (!adv.from || (!!v.date && v.date >= adv.from)) &&
          (!adv.to || (!!v.date && v.date <= adv.to)) &&
          (adv.fa === 'any' || (adv.fa === 'yes' ? !!v.faUrl : !v.faUrl)) &&
          (adv.source === 'any' || (adv.source === 'hub' ? !!v.standaloneId : !v.standaloneId)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [videos, category, q, win?.[0], win?.[1], adv],
  )
  // What the Filters panel offers (only values that some video has), with counts.
  const facets = useMemo(() => {
    const tally = (pick: (v: HubVideo) => string[]) => {
      const m = new Map<string, number>()
      for (const v of videos) for (const k of pick(v)) if (k) m.set(k, (m.get(k) ?? 0) + 1)
      return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    }
    const presets = settings.videoHub?.specs ?? { sizes: [], lengths: [] }
    const inPresetOrder = (list: [string, number][], order: string[]) =>
      [...list].sort((a, b) => {
        const ia = order.indexOf(a[0]), ib = order.indexOf(b[0])
        return (ia < 0 ? 1e6 : ia) - (ib < 0 ? 1e6 : ib) || a[0].localeCompare(b[0])
      })
    return {
      campaigns: tally((v) => [v.campaign]),
      squads: tally((v) => [v.squad]),
      people: tally((v) => v.people),
      sizes: inPresetOrder(tally((v) => v.sizes), presets.sizes),
      lengths: inPresetOrder(tally((v) => v.lengths), presets.lengths),
    }
  }, [videos, settings.videoHub?.specs])
  const timeCounts = useMemo(
    () => Object.fromEntries(TIME_OPTIONS.map((o) => [o.key, videos.filter((v) => inWindow(v, timeWindow(o.key, span))).length])) as Record<TimeKey, number>,
    [videos, span],
  )
  // What the page is narrowed to — shown as the search chip and the grid title.
  const activeLabel =
    category ??
    (timeRange
      ? timeRange === 'custom'
        ? `${formatDate(timeWindow('custom', span)[0])} – ${formatDate(timeWindow('custom', span)[1])}`
        : TIME_OPTIONS.find((o) => o.key === timeRange)!.label
      : null)
  const clearFilter = () => {
    setCategory(null)
    setTimeRange(null)
  }
  const switchMode = (m: 'category' | 'time') => {
    setFilterMode(m)
    writeLocal(MODE_KEY, m)
    clearFilter()
  }
  const gridMode = Boolean(category || timeRange || q || advCount)

  // ── Cover rotation ─────────────────────────────────────────────────────────
  // Two FIXED layers: the cover on show, and the next one loading hidden beneath it (a few
  // seconds early). Once the next one is actually playing it fades in over the current one,
  // which then unloads — so a change never waits on YouTube. Fixed layers, because moving a
  // playing iframe in the page would reload it. Every Settings → VideoView → Cover rotation
  // seconds (0 = off); it holds while the cover is hovered, has its sound on, a video is open,
  // or the tab is in the background.
  const [layers, setLayers] = useState<[CoverLayer, CoverLayer]>([null, null])
  const [cur, setCur] = useState<0 | 1>(0)
  const [outgoing, setOutgoing] = useState<0 | 1 | null>(null)
  const [coverHover, setCoverHover] = useState(false)
  const [pageHidden, setPageHidden] = useState(() => typeof document !== 'undefined' && document.hidden)
  useEffect(() => {
    const vis = () => setPageHidden(document.hidden)
    document.addEventListener('visibilitychange', vis)
    return () => document.removeEventListener('visibilitychange', vis)
  }, [])
  const other = (1 - cur) as 0 | 1
  const target = cover?.key ?? null
  const rotateEvery = settings.videoHub?.coverRotate ?? 0
  // The cover to show: first load into the current layer; a new pick loads into the other one.
  useEffect(() => {
    if (!target || outgoing !== null) return
    if (!layers[cur]) return setLayers((ls) => withLayer(ls, cur, { key: target, ready: false }))
    if (layers[cur]!.key === target || layers[other]?.key === target) return
    setLayers((ls) => withLayer(ls, other, { key: target, ready: false }))
  }, [target, layers, cur, other, outgoing])
  // Fade it in once it's playing; the old one unloads after the fade.
  useEffect(() => {
    if (outgoing !== null || !target || layers[other]?.key !== target || !layers[other]!.ready) return
    setOutgoing(cur)
    setCur(other)
  }, [layers, cur, other, outgoing, target])
  useEffect(() => {
    if (outgoing === null) return
    const t = window.setTimeout(() => {
      setLayers((ls) => withLayer(ls, outgoing, null))
      setOutgoing(null)
    }, COVER_FADE_MS)
    return () => window.clearTimeout(t)
  }, [outgoing])
  // The timer: preload the next one, then move on.
  const rotating =
    rotateEvery > 0 && featured.length > 1 && !gridMode && !open && !coverHover && coverMuted && !pageHidden && outgoing === null && !!layers[cur]?.ready && layers[cur]?.key === target
  useEffect(() => {
    if (!rotating) return
    const nextIdx = (featIdx + 1) % featured.length
    const nextKey = featured[nextIdx].key
    const ms = rotateEvery * 1000
    const pre = window.setTimeout(
      () => setLayers((ls) => (ls[other] ? ls : withLayer(ls, other, { key: nextKey, ready: false }))),
      Math.max(0, ms - COVER_PRELOAD_MS),
    )
    const go = window.setTimeout(() => setFeatIdx(nextIdx), ms)
    return () => {
      window.clearTimeout(pre)
      window.clearTimeout(go)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rotating, featIdx, rotateEvery, other, featured.length])
  /** The cover the text describes: the one on show (it changes with the fade). */
  const hero = (layers[cur] && videos.find((v) => v.key === layers[cur]!.key)) || cover
  useEffect(() => {
    if (inSettings && (category || timeRange || query.trim())) navigate('/videos')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, timeRange, query])
  const goHome = () => {
    if (inSettings) navigate('/videos')
    clearFilter()
    setQuery('')
    setAdv(NO_FILTERS)
  }
  // Esc in a category or a search → back to everything. (With a video open, Esc closes the
  // video instead — the detail view handles it first and marks the key as used.)
  useEffect(() => {
    if (!gridMode || open) return
    // (A pop-up over the page — a task's details — takes Esc first.)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isModalOpen()) return
      e.preventDefault()
      setCategory(null)
      setTimeRange(null)
      setQuery('')
      setAdv(NO_FILTERS)
      setAdvOpen(false)
      searchRef.current?.blur()
      sideSearchRef.current?.blur()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [gridMode, open])

  /**
   * The search box: in phones' top bar (side=false — opened from the dock) or, on computers,
   * outlined in the sidebar under the logo (side=true). Inside: icon · the category being searched
   * as a removable chip (×, or Backspace in an empty field, searches every category) · the field ·
   * clear · advanced search.
   */
  const searchBox = (side: boolean) => (
        <label
          className={cx(
            'group/search h-11 min-w-0 cursor-text items-center gap-2 rounded-full pl-4 pr-3 transition',
            side
              ? // Sidebar (computers): outlined, on the page.
                'mx-1 flex ring-1 ring-line hover:ring-faint focus-within:ring-2 focus-within:ring-ink/40'
              : // Phones' top bar: opened from the dock.
                cx('flex-1 bg-card shadow-sm hover:shadow focus-within:shadow-md sm:max-w-md md:hidden', phoneSearch ? 'flex' : 'hidden'),
          )}
        >
          <Search className="pointer-events-none h-4 w-4 shrink-0 text-muted" />
          {/* Phones: the category as a removable chip. The sidebar is too narrow — it just says "Search <category>". */}
          {activeLabel && !side && (
            <span className="inline-flex max-w-[45%] shrink-0 items-center gap-1 rounded-full bg-rmit-red/10 py-0.5 pl-2.5 pr-1 text-xs font-semibold text-rmit-red dark:bg-rmit-red/25 dark:text-red-200">
              <span className="truncate">{activeLabel}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault()
                  clearFilter()
                  ;(side ? sideSearchRef : searchRef).current?.focus()
                }}
                title="Search all videos"
                aria-label={`Remove ${activeLabel} — search all videos`}
                className="rounded-full p-0.5 transition hover:bg-rmit-red/15"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
          <input
            ref={side ? sideSearchRef : searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Backspace' && !query && activeLabel && !side) {
                e.preventDefault()
                clearFilter()
              }
            }}
            placeholder={activeLabel ? (side ? `Search ${activeLabel}…` : `Search in ${activeLabel}…`) : side ? 'Search videos…' : 'Search videos, campaigns, people…'}
            aria-label={activeLabel ? `Search ${activeLabel}` : 'Search videos'}
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} title="Clear" className="shrink-0 rounded p-0.5 text-faint hover:text-ink">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          {/* Advanced search: a small icon in the bar (a red dot when filters are on). */}
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault()
              setAdvOpen((o) => !o)
            }}
            aria-expanded={advOpen}
            aria-label={advCount ? `Advanced search — ${advCount} filter${advCount === 1 ? '' : 's'} on` : 'Advanced search'}
            title="Advanced search"
            className={cx(
              'relative -mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition',
              advOpen ? 'bg-subtle text-ink' : advCount ? 'text-ink hover:bg-subtle' : 'text-faint hover:bg-subtle hover:text-ink',
            )}
          >
            <SlidersHorizontal className="h-4 w-4" />
            {advCount > 0 && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-rmit-red ring-2 ring-card" />}
          </button>
        </label>
  )

  return (
    <OpenTaskContext.Provider value={openTaskOn}>
    <CardActionsContext.Provider value={canEdit ? cardActions : null}>
    <div
      // --thumb: Settings → VideoView → Thumbnail size, scaling every card width (rows, grids, skeletons) on computers.
      style={{ '--thumb': THUMB_SCALE[settings.videoHub?.thumbSize ?? 'medium'] } as React.CSSProperties}
      className="hub flex h-screen gap-4 overflow-hidden bg-surface p-3 pb-0 text-ink sm:gap-5 sm:p-5 sm:pb-0"
    >
      {/* ── Sidebar card: brand · Home · categories · recently watched ── */}
      {/* Floating: no panel behind it — items sit on the page, the active one a red pill. */}
      {/* A click on its empty space collapses / expands it too (links and buttons keep their own). */}
      <aside
        onMouseMove={wakeEdge}
        onMouseLeave={() => {
          window.clearTimeout(edgeTimer.current)
          setEdgeAwake(false)
        }}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a, button, input, label, [data-keep-open]')) return
          toggleMenu()
        }}
        className={cx('group/side relative hidden shrink-0 cursor-pointer flex-col pb-9 pt-4 transition-[width] duration-300 md:flex', menuOpen ? 'w-[19.25rem] pl-4 pr-4' : 'w-[68px] px-1')}
      >
        <Link to="/" title={menuOpen ? 'GCMC Dashboard' : undefined} {...railTip('GCMC Dashboard')} className={cx('flex items-center gap-3 transition hover:opacity-80', menuOpen ? 'px-2' : 'justify-center')}>
          {menuOpen ? (
            <>
              <img src="/RMIT_full.svg" alt="RMIT" className="h-10 w-auto shrink-0 dark:hidden" />
              <img src="/RMIT_red.svg" alt="RMIT" className="hidden h-10 w-auto shrink-0 dark:block" />
            </>
          ) : (
            // Collapsed: just the RMIT pixel.
            <img src="/RMIT_pixel.svg" alt="RMIT" className="h-8 w-8 shrink-0" />
          )}
          {menuOpen && (
            <>
              <BrandDivider className="h-10" />
              <HubWordmark variant={brandVariant} size="lg" />
            </>
          )}
        </Link>

        {menuOpen ? (
          <div className="mt-9">{searchBox(true)}</div>
        ) : (
          <button
            type="button"
            onClick={() => {
              toggleMenu()
              window.setTimeout(() => sideSearchRef.current?.focus(), 320)
            }}
            aria-label="Search videos"
            {...railTip('Search')}
            className="mx-auto mt-9 flex h-11 w-11 items-center justify-center rounded-full text-muted ring-1 ring-line transition hover:text-ink hover:ring-faint"
          >
            <Search className="h-4 w-4" />
          </button>
        )}

        {/* Advanced search (computers): opens down the sidebar, in place of the list. */}
        {advOpen && menuOpen ? (
          <AdvancedSearch
            side
            value={adv}
            onChange={setAdv}
            onClose={() => setAdvOpen(false)}
            results={filtered.length}
            categories={(settings.videoCategories ?? []).filter((c) => videos.some((v) => v.categories.includes(c.name)))}
            facets={facets}
          />
        ) : (
        <nav className="hub-scroll mt-9 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
          {/* Browse by: Category | Time (upload date). Collapsed, one button flips it. */}
          {menuOpen ? (
            // The list's own heading — CATEGORY · TIME in small capitals, the one in use underlined —
            // so it reads as a label for the list, not a control competing with Home.
            <div role="tablist" aria-label="Browse by" className="mb-3 flex items-center gap-5 px-4">
              {(['category', 'time'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={filterMode === m}
                  onClick={() => switchMode(m)}
                  className={cx(
                    'border-b-[1.5px] pb-1 text-[11px] font-bold uppercase tracking-[0.14em] transition',
                    filterMode === m ? 'border-ink text-ink' : 'border-transparent text-faint hover:text-muted',
                  )}
                >
                  {m === 'category' ? 'Category' : 'Time'}
                </button>
              ))}
            </div>
          ) : (
            <SideItem
              icon={filterMode === 'category' ? Clock : Tags}
              label={filterMode === 'category' ? 'Browse by time' : 'Browse by category'}
              active={false}
              collapsed
              onClick={() => switchMode(filterMode === 'category' ? 'time' : 'category')}
              hover={railTip(filterMode === 'category' ? 'Browse by time' : 'Browse by category')}
            />
          )}
          {/* One list: "Home" first, then each category — or each time span. */}
          <SideItem
            icon={House}
            label="Home"
            count={loading && !videos.length ? undefined : videos.length}
            active={!inSettings && !category && !timeRange && !q}
            collapsed={!menuOpen}
            onClick={goHome}
            hover={railTip(`Home · ${videos.length}`)}
          />
          {filterMode === 'time' &&
            TIME_OPTIONS.map((o) => (
              <div key={o.key} className="flex flex-col">
                <SideItem
                  icon={o.icon}
                  label={o.label}
                  count={timeCounts[o.key]}
                  active={timeRange === o.key}
                  collapsed={!menuOpen}
                  onClick={() => {
                    setTimeRange(timeRange === o.key ? null : o.key)
                    // The custom dates need the full menu.
                    if (o.key === 'custom' && !menuOpen && timeRange !== 'custom') toggleMenu()
                  }}
                  hover={railTip(`${o.label} · ${timeCounts[o.key]}`)}
                />
                {o.key === 'custom' && timeRange === 'custom' && menuOpen && (
                  <div className="mx-2 mt-2 grid grid-cols-2 gap-2">
                    {(['from', 'to'] as const).map((k) => (
                      <label key={k} className="block cursor-default text-[11px] font-semibold uppercase tracking-wide text-faint">
                        {k === 'from' ? 'From' : 'To'}
                        <input
                          type="date"
                          value={span[k]}
                          max={k === 'from' ? span.to : isoDay(new Date())}
                          min={k === 'to' ? span.from : undefined}
                          onChange={(e) => e.target.value && setSpan((sp) => ({ ...sp, [k]: e.target.value }))}
                          className="mt-1 w-full rounded-xl border border-line bg-card px-2.5 py-2 text-xs font-medium normal-case tracking-normal text-ink outline-none [color-scheme:light] focus:border-faint dark:[color-scheme:dark]"
                        />
                      </label>
                    ))}
                  </div>
                )}
              </div>
            ))}
          {filterMode === 'category' && loading && !videos.length && <SideSkeleton collapsed={!menuOpen} />}
          {filterMode === 'category' && categories.map((c) => (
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
                    <span className="relative h-12 w-[4.5rem] shrink-0 overflow-hidden rounded-xl">
                      <Poster videoId={v.videoId} ratio={v.ratio} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{v.title}</span>
                      <span className="mt-0.5 block truncate text-xs text-muted">{v.category}</span>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </nav>
        )}

        <div className="mt-6 flex flex-col gap-1 pt-2">
          {canEdit && (
            <Link
              to="/videos/settings"
              title={menuOpen ? 'Add videos and see every video in VideoView' : undefined}
              {...railTip('Settings')}
              aria-current={inSettings ? 'page' : undefined}
              className={cx(
                'flex items-center gap-4 rounded-2xl px-4 py-2.5 text-sm transition',
                inSettings ? 'font-semibold text-rmit-red' : 'font-medium text-muted hover:text-ink',
                !menuOpen && 'justify-center',
              )}
            >
              <Settings className="h-[18px] w-[18px] shrink-0" />
              {menuOpen && 'Settings'}
            </Link>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            title={menuOpen ? (theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode') : undefined}
            {...railTip(theme === 'dark' ? 'Light mode' : 'Dark mode')}
            aria-label="Toggle theme"
            className={cx('flex items-center gap-4 rounded-2xl px-4 py-2.5 text-sm font-medium text-muted transition hover:text-ink', !menuOpen && 'justify-center')}
          >
            {theme === 'dark' ? <Sun className="h-[18px] w-[18px] shrink-0" /> : <Moon className="h-[18px] w-[18px] shrink-0" />}
            {menuOpen && (theme === 'dark' ? 'Light mode' : 'Dark mode')}
          </button>
        </div>

        {/* Show / hide the menu: a hairline along the menu's right edge with a small round
            button on it, both shown only while the pointer is over the menu (or the button
            has keyboard focus). */}
        <button
          type="button"
          onClick={toggleMenu}
          title={menuOpen ? 'Hide menu' : 'Show menu'}
          aria-label={menuOpen ? 'Hide menu' : 'Show menu'}
          className={cx(
            'peer absolute -right-3 top-1/2 z-20 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-surface text-faint transition duration-300 hover:border-faint hover:text-ink hover:opacity-100 focus-visible:opacity-100',
            edgeAwake ? 'opacity-100' : 'opacity-0',
          )}
        >
          {menuOpen ? <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2.5} /> : <ChevronRight className="h-3.5 w-3.5" strokeWidth={2.5} />}
        </button>
        <span
          aria-hidden
          className={cx(
            'pointer-events-none absolute bottom-4 right-0 top-4 w-px bg-line transition duration-300 peer-hover:opacity-100 peer-focus-visible:opacity-100',
            edgeAwake ? 'opacity-100' : 'opacity-0',
          )}
        />
      </aside>

      {/* ── Content ── */}
      {/* Desktop: 20px of room each side (margin out, padding in — nothing moves) so a row's
          scroll arrow can sit centred on the row's cut-off edge without being clipped. */}
      <main className="hub-scroll relative min-w-0 flex-1 overflow-y-auto rounded-t-3xl md:-mx-5 md:-mt-5 md:rounded-none md:px-5 md:pt-5">
        {/* At least the screen's height, so the footer sits at the bottom however few videos there are. */}
        <div className="flex min-h-full flex-col [--cover-h:clamp(560px,84vh,920px)]">
        <div className="flex-1">
        {inSettings && canEdit ? (
          <HubSettings videos={videos} onOpenVideo={openVideo} onOpenTask={openTaskOn} />
        ) : (
        <div className="mx-auto max-w-[104rem]">
          {/* Top bar: brand (small screens) · search. (Theme sits in the sidebar / phone dock.)
              Phones show the full lockup here; the search box appears only once it's opened
              from the dock (or while a search is on), with Cancel to close it. */}
          <div className="relative z-10 flex items-center gap-3">
            {!phoneSearch && (
              <Link to="/" className="flex shrink-0 items-center md:hidden">
                <HubLockup variant={brandVariant} className="h-9" />
              </Link>
            )}
            {searchBox(false)}
            {phoneSearch && (
              <button
                type="button"
                onClick={() => {
                  setQuery('')
                  setAdv(NO_FILTERS)
                  setAdvOpen(false)
                  setSearchOpen(false)
                }}
                className="shrink-0 text-sm font-semibold text-muted transition hover:text-ink md:hidden"
              >
                Cancel
              </button>
            )}
          </div>

          {/* Floats over the page (a dropdown): opening it never pushes the cover or the rows. */}
          {advOpen && (
            <div className="relative z-30 md:hidden">
            <div className="absolute inset-x-0 top-0">
            <AdvancedSearch
              value={adv}
              onChange={setAdv}
              onClose={() => setAdvOpen(false)}
              results={filtered.length}
              categories={(settings.videoCategories ?? []).filter((c) => videos.some((v) => v.categories.includes(c.name)))}
              facets={facets}
            />
            </div>
            </div>
          )}

          {/* Phones: the sidebar's browse list as one chip row — a Category / Time switch first,
              then the categories or the time spans (a custom span adds two date fields). */}
          <div className="hub-scroll mt-4 flex items-center gap-2 overflow-x-auto md:hidden">
            <button
              type="button"
              onClick={() => switchMode(filterMode === 'category' ? 'time' : 'category')}
              aria-label={filterMode === 'category' ? 'Browse by time' : 'Browse by category'}
              title={filterMode === 'category' ? 'Browse by time' : 'Browse by category'}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-line py-1.5 pl-2.5 pr-3 text-xs font-semibold text-ink transition"
            >
              {filterMode === 'category' ? <Tags className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
              {filterMode === 'category' ? 'Category' : 'Time'}
              <ArrowRightLeft className="h-3 w-3 text-faint" />
            </button>
            <span aria-hidden className="h-5 w-px shrink-0 bg-line" />
            <CatChip active={!category && !timeRange} onClick={() => clearFilter()}>
              Home
            </CatChip>
            {filterMode === 'category'
              ? categories.map((c) => (
                  <CatChip key={c.name} active={category === c.name} onClick={() => setCategory(category === c.name ? null : c.name)}>
                    {c.name}
                  </CatChip>
                ))
              : TIME_OPTIONS.map((o) => (
                  <CatChip key={o.key} active={timeRange === o.key} onClick={() => setTimeRange(timeRange === o.key ? null : o.key)}>
                    {o.label}
                  </CatChip>
                ))}
          </div>
          {filterMode === 'time' && timeRange === 'custom' && (
            <div className="mt-3 grid grid-cols-2 gap-2 md:hidden">
              {(['from', 'to'] as const).map((k) => (
                <label key={k} className="block text-[11px] font-semibold uppercase tracking-wide text-faint">
                  {k === 'from' ? 'From' : 'To'}
                  <input
                    type="date"
                    value={span[k]}
                    max={k === 'from' ? span.to : isoDay(new Date())}
                    min={k === 'to' ? span.from : undefined}
                    onChange={(e) => e.target.value && setSpan((sp) => ({ ...sp, [k]: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-line bg-card px-2.5 py-2 text-sm font-medium normal-case tracking-normal text-ink outline-none [color-scheme:light] focus:border-faint dark:[color-scheme:dark]"
                  />
                </label>
              ))}
            </div>
          )}

          {/* ── Featured card ── (taken down while a video is open, restarted fresh after — see YtPlayer) */}
          {!cover && loading && !gridMode && <CoverSkeleton />}
          {/* Phones: a boxed card. Computers: IMMERSIVE — the video fills the top of the page to the
              screen's edges, fading into the page at the bottom (the first row overlaps the fade)
              and at the left; the text sits on the faded side in the theme's own colours. */}
          {cover && hero && !gridMode && (
            <section
              onMouseEnter={() => setCoverHover(true)}
              onMouseLeave={() => setCoverHover(false)}
              className="relative mt-5 h-[clamp(340px,54vh,580px)] overflow-hidden rounded-3xl bg-black text-white md:absolute md:inset-x-0 md:top-0 md:mt-0 md:h-[var(--cover-h)] md:rounded-none md:bg-transparent md:text-ink"
            >
              {/* The two layers: on show (on top), and the next one loading unseen — or the one fading out. */}
              {([0, 1] as const).map((i) => {
                const L = layers[i]
                const v = L && videos.find((x) => x.key === L.key)
                if (!v) return null
                const markReady = () => setLayers((ls) => (ls[i]?.key === v.key && !ls[i]!.ready ? withLayer(ls, i, { key: v.key, ready: true }) : ls))
                return (
                  <div
                    key={i}
                    aria-hidden={i !== cur}
                    style={{ transitionDuration: `${COVER_FADE_MS}ms` }}
                    className={cx('absolute inset-0 transition-opacity ease-in-out', i === cur ? 'z-[1] opacity-100' : i === outgoing ? 'z-0 opacity-100' : 'z-0 opacity-0')}
                  >
                    {open || TOUCH ? (
                      <Poster key={v.key} videoId={v.videoId} ratio={v.ratio} big loading="eager" onLoad={markReady} />
                    ) : (
                      <YtPlayer
                        key={v.key}
                        videoId={v.videoId}
                        start={PREVIEW_START}
                        // A random point each time it comes round, ending well clear of the outro.
                        randomStart={(rotateEvery || 20) + COVER_TAIL_S}
                        muted={i === cur ? coverMuted : true}
                        bigPoster
                        base={HUGE}
                        crop={1.2}
                        ratio={v.ratio}
                        onShown={markReady}
                      />
                    )}
                  </div>
                )
              })}
              <div className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-r from-black/80 via-black/30 to-transparent md:hidden" />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-1/2 bg-gradient-to-t from-black/60 to-transparent md:hidden" />
              {/* Immersive fades (computers): into the page at the left and the bottom; the top stays all video. */}
              <div className="pointer-events-none absolute inset-0 z-[2] hidden bg-[linear-gradient(to_right,var(--surface)_0%,color-mix(in_srgb,var(--surface)_82%,transparent)_22%,color-mix(in_srgb,var(--surface)_35%,transparent)_45%,transparent_68%)] md:block" />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] hidden h-[55%] bg-[linear-gradient(to_top,var(--surface)_0%,var(--surface)_12%,color-mix(in_srgb,var(--surface)_70%,transparent)_40%,transparent_100%)] md:block" />
              {/* The whole cover opens the hub's own full view — a click never reaches YouTube's player. */}
              <button type="button" onClick={() => openVideo(hero)} aria-label={`Watch ${hero.title}`} className="absolute inset-0 z-[2] cursor-pointer" />

              {/* Text lets clicks through to the cover; its buttons take their own. */}
              <div key={hero.key} className="hub-fade-in pointer-events-none absolute inset-y-0 left-0 z-[2] flex max-w-2xl flex-col justify-end p-5 sm:p-11 md:left-[calc(1.25rem_+_max(0px,_(100%_-_106.5rem)_/_2))] md:pb-[17.5rem] md:pl-1">
                {/* Badge: white Material icons — featured, then the video's category. */}
                <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-white/15 py-1.5 pl-2.5 pr-3.5 text-xs font-semibold text-white backdrop-blur md:bg-card md:text-ink md:shadow-sm">
                  <MIcon name="auto_awesome" size={16} fill />
                  Featured
                  <span className="mx-1 h-1 w-1 rounded-full bg-white/60 md:bg-faint" />
                  <MIcon name={categoryIcon(hero.category)} size={16} />
                  {hero.category}
                  {hero.demo && <span className="text-white/55">· Demo</span>}
                </span>
                <h2 className="mt-4 line-clamp-3 font-display text-[1.6rem] font-bold leading-[1.12] drop-shadow-lg sm:mt-5 sm:text-[2.75rem] md:text-[3.25rem] md:drop-shadow-none">{hero.title}</h2>
                <p className="mt-4 flex flex-wrap items-center gap-x-2.5 text-sm text-white/75 md:text-muted">
                  {[formatDate(hero.date), hero.campaign, hero.squad].filter(Boolean).map((b, i) => (
                    <span key={i} className="flex items-center gap-2">
                      {i > 0 && <span className="h-1 w-1 rounded-full bg-white/50 md:bg-faint" />}
                      {b}
                    </span>
                  ))}
                </p>
                {hero.description && <p className="mt-3 line-clamp-2 max-w-lg text-[15px] leading-relaxed text-white/80 md:text-muted [@media(max-height:760px)]:hidden">{hero.description}</p>}
                <div className="pointer-events-auto mt-5 flex flex-wrap items-center gap-2 sm:mt-7 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => openVideo(hero)}
                    className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-[13px] font-bold text-[#0b0b22] transition hover:bg-white/85 sm:px-5 sm:py-2.5 sm:text-sm md:bg-rmit-red md:text-white md:shadow-md md:shadow-rmit-red/25 md:hover:bg-rmit-red/90"
                  >
                    <Play className="h-4 w-4 fill-current" /> Watch
                  </button>
                  {hero.faUrl && (
                    <a
                      href={hero.faUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={hero.faUrl}
                      className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-[13px] font-semibold backdrop-blur transition hover:bg-white/25 sm:px-5 sm:py-2.5 sm:text-sm md:bg-card md:text-ink md:shadow-sm md:hover:bg-subtle"
                    >
                      <FolderOpen className="h-4 w-4" /> Open FA folder
                    </a>
                  )}
                  {!TOUCH && (
                  <button
                    type="button"
                    onClick={() => setCoverMuted((m) => !m)}
                    title={coverMuted ? 'Sound on' : 'Sound off'}
                    aria-label={coverMuted ? 'Sound on' : 'Sound off'}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 backdrop-blur transition hover:bg-white/25 sm:h-10 sm:w-10 md:bg-card md:text-ink md:shadow-sm md:hover:bg-subtle"
                  >
                    {coverMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  </button>
                  )}
                </div>
              </div>

              {/* Step through the featured set. */}
              {featured.length > 1 && (
                <div className="absolute right-4 top-4 z-[3] flex items-center gap-2 sm:right-5 sm:top-1/2 sm:-translate-y-1/2 sm:flex-col md:right-[calc(1.25rem_+_max(0px,_(100%_-_106.5rem)_/_2))] md:top-[40%] md:gap-1.5 md:opacity-70 md:transition md:hover:opacity-100">
                  <RoundBtn onClick={() => step(-1)} title="Previous featured video">
                    <ChevronLeft className="h-3.5 w-3.5 sm:hidden" />
                    <ChevronUp className="hidden h-3.5 w-3.5 sm:block" />
                  </RoundBtn>
                  <div className="flex items-center gap-1 px-1 drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)] sm:flex-col sm:px-0 sm:py-1">
                    {featured.map((v, i) => (
                      <button
                        key={v.key}
                        type="button"
                        onClick={() => setFeatIdx(i)}
                        aria-label={`Featured ${i + 1}: ${v.title}`}
                        className={cx('rounded-full transition-all', i === featIdx ? 'h-1 w-4 bg-white/90 sm:h-4 sm:w-1' : 'h-1 w-1 bg-white/35 hover:bg-white/70')}
                      />
                    ))}
                  </div>
                  <RoundBtn onClick={() => step(1)} title="Next featured video">
                    <ChevronRight className="h-3.5 w-3.5 sm:hidden" />
                    <ChevronDown className="hidden h-3.5 w-3.5 sm:block" />
                  </RoundBtn>
                </div>
              )}
            </section>
          )}
          {/* Computers: room for the immersive cover above the rows (the first row overlaps its fade). */}
          {cover && !gridMode && <div aria-hidden className="hidden h-[calc(var(--cover-h)-15rem)] md:block" />}

          {/* ── Rows (browsing) or a grid (a category / search) ── */}
          {videos.length === 0 ? (
            loading ? (
              <RowsSkeleton />
            ) : (
              <p className="mt-10 text-center text-sm text-muted">No videos yet — add YouTube links to tasks’ asset lines and they’ll appear here.</p>
            )
          ) : gridMode ? (
            <section className="mt-9">
              <h3 className="text-2xl font-semibold tracking-tight">
                {activeLabel ?? (q ? 'Search' : 'Filtered')}
                <span className="ml-2 text-sm font-medium text-muted">
                  {filtered.length} video{filtered.length === 1 ? '' : 's'}
                  {q && <> matching “{query.trim()}”</>}
                  {advCount > 0 && (
                    <>
                      {' '}· {advCount} filter{advCount === 1 ? '' : 's'}{' '}
                      <button type="button" onClick={() => setAdv(NO_FILTERS)} className="font-semibold text-ink underline decoration-line underline-offset-4 hover:decoration-ink">
                        clear
                      </button>
                    </>
                  )}
                </span>
              </h3>
              {filtered.length ? (
                <Masonry videos={filtered} onOpen={openVideo} scale={THUMB_SCALE[settings.videoHub?.thumbSize ?? 'medium']} />
              ) : (
                <p className="py-10 text-center text-sm text-muted">Nothing matches.</p>
              )}
            </section>
          ) : (
            <div className="relative z-10 mt-8 space-y-12">
              <Row title="Latest" videos={videos.slice(0, LATEST_COUNT)} onOpen={openVideo} />
              {categories.map((c) => (
                <Row key={c.name} title={c.name} videos={videos.filter((v) => v.categories.includes(c.name)).sort(byDate)} onOpen={openVideo} onSeeAll={() => setCategory(c.name)} />
              ))}
            </div>
          )}
        </div>
        )}
        </div>
        {/* Phones: clear of the dock. */}
        <SiteFooter compact className="mb-28 mt-10 md:mb-4" />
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
        <DockBtn active={!inSettings && !category && !timeRange && !q} label="Home" onClick={goHome}>
          <House className="h-5 w-5" />
        </DockBtn>
        <DockBtn label="Search" onClick={openSearch}>
          <Search className="h-5 w-5" />
        </DockBtn>
        {canEdit && (
          <Link
            to="/videos/settings"
            aria-label="Settings"
            className={cx('flex h-11 w-11 items-center justify-center rounded-full transition', inSettings ? 'bg-white/15 text-white' : 'text-white/70 hover:text-white')}
          >
            <Settings className="h-5 w-5" />
          </Link>
        )}
        <DockBtn label="Theme" onClick={toggleTheme}>
          {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </DockBtn>
      </nav>

      {open && <VideoDetail video={open} all={videos} onSwitch={openVideo} onClose={() => setOpen(null)} actions={canEdit ? cardActions : null} />}
      <HubTaskModal taskId={taskId} startOn={taskStartOn} onClose={() => setTaskId(null)} />
      <RemoveVideoDialog video={removing} onClose={() => setRemoving(null)} />
      <Modal open={!!editingVideo} onClose={() => setEditingId(null)} title="Edit video" widthClass="max-w-2xl">
        {editingVideo && <VideoForm key={editingVideo.id} all={videos} initial={editingVideo} onDone={() => setEditingId(null)} />}
      </Modal>
    </div>
    </CardActionsContext.Provider>
    </OpenTaskContext.Provider>
  )
}

// ── Pieces ──────────────────────────────────────────────────────────────────

function SideHeading({ children, first }: { children: React.ReactNode; first?: boolean }) {
  return <p className={cx('mb-3 px-4 text-base font-bold text-muted', first ? 'mt-0' : 'mt-12')}>{children}</p>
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
  icon: IconLike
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
        'flex items-center gap-4 rounded-2xl px-4 py-2.5 text-left text-sm transition',
        collapsed && 'justify-center',
        // The active item is just red (text and icon) — no pill; the rest are plain text.
        active ? 'font-semibold text-rmit-red' : 'font-medium text-muted hover:text-ink',
      )}
    >
      <Icon className="h-[18px] w-[18px] shrink-0" />
      {!collapsed && <span className="min-w-0 flex-1 truncate">{label}</span>}
      {!collapsed && count !== undefined && (
        <span className={cx('shrink-0 text-xs font-semibold tabular-nums', active ? 'text-rmit-red' : 'text-faint')}>{count}</span>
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
      className="flex h-7 w-7 items-center justify-center rounded-full bg-black/25 text-white/85 ring-1 ring-white/20 backdrop-blur transition hover:bg-black/45 hover:text-white"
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
  const drag = useDragScroll(ref)
  const scroll = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.85, behavior: 'smooth' })
  if (!videos.length) return null
  return (
    // --cw: the card width (rows only) — the arrows centre on it.
    <section className="group/row relative [--cw:58vw] sm:[--cw:calc(340px*var(--thumb,1))] xl:[--cw:calc(380px*var(--thumb,1))] [@media(min-width:1900px)]:[--cw:calc(420px*var(--thumb,1))]">
      <div className="flex items-baseline justify-between px-1">
        <h3 className="text-2xl font-semibold tracking-tight">{title}</h3>
        {onSeeAll && (
          <button type="button" onClick={onSeeAll} className="text-[15px] font-medium text-muted transition hover:text-rmit-red">
            See all
          </button>
        )}
      </div>
      {/* py leaves room for a card to lift on hover inside the scroller. */}
      <div ref={ref} onScroll={update} {...drag} className="hub-row mt-1 flex snap-x gap-4 overflow-x-auto scroll-smooth py-4 sm:gap-7">
        {videos.map((v) => (
          <VideoCard key={v.key} v={v} onOpen={onOpen} tile inRow />
        ))}
      </div>
      {!edges.start && <ArrowBtn side="left" onClick={() => scroll(-1)} />}
      {!edges.end && <ArrowBtn side="right" onClick={() => scroll(1)} />}
    </section>
  )
}

/**
 * Drag a row sideways with the mouse (touch already swipes natively). Snapping and smooth
 * scrolling pause while dragging; a drag of more than a few px swallows the click that
 * ends it, so letting go over a card never opens it.
 */
function useDragScroll(ref: React.RefObject<HTMLDivElement>) {
  const st = useRef<{ x: number; left: number; moved: boolean; id: number } | null>(null)
  const end = () => {
    const el = ref.current
    const s = st.current
    st.current = null
    if (!el || !s) return
    el.style.cursor = ''
    if (s.moved) {
      // Settle on the nearest card, so a row never rests with a card cut in half
      // (browsers don't re-snap on their own when snapping is switched back on).
      const cards = [...el.children] as HTMLElement[]
      const base = cards[0]?.offsetLeft ?? 0
      const nearest = cards.reduce((best, c) => (Math.abs(c.offsetLeft - base - el.scrollLeft) < Math.abs(best - el.scrollLeft) ? c.offsetLeft - base : best), 0)
      el.style.scrollBehavior = ''
      el.scrollTo({ left: nearest, behavior: 'smooth' })
      window.setTimeout(() => (el.style.scrollSnapType = ''), 450)
    } else {
      el.style.scrollSnapType = ''
      el.style.scrollBehavior = ''
    }
    if (s.moved) {
      // Swallow the click this drag ends with (fires right after pointerup).
      const stop = (e: MouseEvent) => {
        e.stopPropagation()
        e.preventDefault()
      }
      el.addEventListener('click', stop, { capture: true, once: true })
      window.setTimeout(() => el.removeEventListener('click', stop, { capture: true }), 0)
    }
  }
  return {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || !ref.current) return
      st.current = { x: e.clientX, left: ref.current.scrollLeft, moved: false, id: e.pointerId }
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const el = ref.current
      const s = st.current
      if (!el || !s) return
      const dx = e.clientX - s.x
      if (!s.moved && Math.abs(dx) < 6) return
      if (!s.moved) {
        s.moved = true
        el.setPointerCapture(s.id)
        el.style.scrollSnapType = 'none'
        el.style.scrollBehavior = 'auto'
        el.style.cursor = 'grabbing'
      }
      el.scrollLeft = s.left - dx
    },
    onPointerUp: end,
    onPointerCancel: end,
    // Images and links would otherwise start the browser's own drag-and-drop.
    onDragStart: (e: React.DragEvent) => e.preventDefault(),
  }
}

interface AdvFilters {
  /** Specs: the other sizes / lengths a video lists (any one picked matches). */
  sizes: string[]
  lengths: string[]
  cats: string[]
  campaigns: string[]
  squads: string[]
  people: string[]
  from: string
  to: string
  fa: 'any' | 'yes' | 'no'
  source: 'any' | 'task' | 'hub'
}
const NO_FILTERS: AdvFilters = { cats: [], campaigns: [], squads: [], people: [], sizes: [], lengths: [], from: '', to: '', fa: 'any', source: 'any' }

/** Advanced search: narrow by category, campaign, squad, people, upload date, FA link and source. */
function AdvancedSearch({
  value,
  onChange,
  onClose,
  results,
  categories,
  facets,
  side = false,
}: {
  /** In the sidebar (computers): stacked, scrolling, in place of the list. */
  side?: boolean
  value: AdvFilters
  onChange: (v: AdvFilters) => void
  onClose: () => void
  results: number
  categories: { name: string; icon: string }[]
  facets: { campaigns: [string, number][]; squads: [string, number][]; people: [string, number][]; sizes: [string, number][]; lengths: [string, number][] }
}) {
  const toggle = (key: 'cats' | 'campaigns' | 'squads' | 'people' | 'sizes' | 'lengths', k: string) =>
    onChange({ ...value, [key]: value[key].includes(k) ? value[key].filter((x) => x !== k) : [...value[key], k] })
  const chip = (on: boolean) =>
    cx(
      'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition',
      on ? 'bg-ink text-card' : 'bg-subtle text-muted hover:text-ink',
    )
  const Group = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div className={cx('grid gap-2', !side && 'sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-4')}>
      <p className={cx('text-[11px] font-bold uppercase tracking-[0.12em] text-faint', !side && 'pt-1.5')}>{label}</p>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  )
  const list = (key: 'campaigns' | 'squads' | 'people' | 'sizes' | 'lengths', items: [string, number][]) =>
    items.map(([k, n]) => (
      <button key={k} type="button" aria-pressed={value[key].includes(k)} onClick={() => toggle(key, k)} className={chip(value[key].includes(k))}>
        {k}
        <span className="font-medium opacity-60">{n}</span>
      </button>
    ))
  const seg = <T extends string>(key: 'fa' | 'source', opts: [T, string][]) =>
    opts.map(([k, label]) => (
      <button key={k} type="button" aria-pressed={value[key] === k} onClick={() => onChange({ ...value, [key]: k })} className={chip(value[key] === k)}>
        {label}
      </button>
    ))
  return (
    <section
      aria-label="Advanced search"
      data-keep-open
      className={cx(side ? 'mt-9 flex min-h-0 flex-1 cursor-default flex-col' : 'mt-3 space-y-4 rounded-3xl bg-card p-5 shadow-sm ring-1 ring-line sm:p-6')}
    >
      {side && <p className="mb-4 px-2 text-base font-bold text-ink">Filters</p>}
      <div className={cx(side ? 'hub-scroll min-h-0 flex-1 space-y-5 overflow-y-auto px-2 pb-2' : 'space-y-4')}>
        <Group label="Category">
          {categories.map((c) => (
            <button key={c.name} type="button" aria-pressed={value.cats.includes(c.name)} onClick={() => toggle('cats', c.name)} className={chip(value.cats.includes(c.name))}>
              <MIcon name={c.icon} size={14} />
              {c.name}
            </button>
          ))}
        </Group>
        {facets.campaigns.length > 0 && <Group label="Campaign">{list('campaigns', facets.campaigns)}</Group>}
        {/* Specs: the other versions in the FA folder (only those some video lists). */}
        {facets.sizes.length > 0 && <Group label="Other sizes">{list('sizes', facets.sizes)}</Group>}
        {facets.lengths.length > 0 && <Group label="Other lengths">{list('lengths', facets.lengths)}</Group>}
        <Group label="Uploaded">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <input
              type="date"
              value={value.from}
              max={value.to || undefined}
              onChange={(e) => onChange({ ...value, from: e.target.value })}
              aria-label="Uploaded from"
              className="rounded-xl border border-line bg-surface px-2.5 py-1.5 text-xs text-ink outline-none [color-scheme:light] focus:border-faint dark:[color-scheme:dark]"
            />
            to
            <input
              type="date"
              value={value.to}
              min={value.from || undefined}
              onChange={(e) => onChange({ ...value, to: e.target.value })}
              aria-label="Uploaded to"
              className="rounded-xl border border-line bg-surface px-2.5 py-1.5 text-xs text-ink outline-none [color-scheme:light] focus:border-faint dark:[color-scheme:dark]"
            />
          </div>
        </Group>
        <Group label="Final artwork">
          {seg('fa', [
            ['any', 'Any'],
            ['yes', 'Has FA link'],
            ['no', 'No FA link'],
          ])}
        </Group>
        <Group label="Source">
          {seg('source', [
            ['any', 'Any'],
            ['task', 'On tasks'],
            ['hub', 'Added here'],
          ])}
        </Group>
      </div>
      <div className={cx('flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4', side && 'mx-2 shrink-0')}>
        <button type="button" onClick={() => onChange(NO_FILTERS)} className="mr-auto text-sm font-semibold text-muted transition hover:text-ink">
          Clear all
        </button>
        <span className="text-sm text-muted">
          {results} video{results === 1 ? '' : 's'}
        </span>
        <button type="button" onClick={onClose} className="btn-primary px-4 py-2">
          Done
        </button>
      </div>
    </section>
  )
}

/** Loading placeholders — the same shapes and sizes as the real cover, rows and menu,
 *  so nothing jumps when the videos arrive. */
const SKEL = 'animate-pulse rounded-full bg-navy-100 dark:bg-line'

function CoverSkeleton() {
  return (
    <div aria-hidden className="relative mt-5 h-[clamp(340px,54vh,580px)] animate-pulse overflow-hidden rounded-3xl bg-navy-50 dark:bg-subtle">
      <div className="absolute inset-y-0 left-0 flex w-full max-w-2xl flex-col justify-end gap-4 p-7 sm:p-11">
        <span className="h-7 w-44 rounded-full bg-navy-100 dark:bg-line" />
        <span className="h-10 w-4/5 rounded-xl bg-navy-100 dark:bg-line" />
        <span className="h-4 w-56 rounded-full bg-navy-100 dark:bg-line" />
        <span className="mt-4 h-11 w-32 rounded-full bg-navy-100 dark:bg-line" />
      </div>
    </div>
  )
}

function RowsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading videos" className="mt-8 space-y-12">
      {[0, 1].map((r) => (
        <section key={r} className="[--cw:58vw] sm:[--cw:calc(340px*var(--thumb,1))] xl:[--cw:calc(380px*var(--thumb,1))] [@media(min-width:1900px)]:[--cw:calc(420px*var(--thumb,1))]">
          <span className={cx(SKEL, 'ml-1 block h-7 w-40 rounded-lg')} />
          <div className="mt-1 flex gap-4 overflow-hidden px-1 py-4 sm:gap-7">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="w-[var(--cw)] shrink-0">
                <div className="aspect-video animate-pulse rounded-[1.6rem] bg-navy-50 dark:bg-subtle" />
                <span className={cx(SKEL, 'mt-4 block h-4 w-3/4')} />
                <span className={cx(SKEL, 'mt-2 block h-3 w-1/3')} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

function SideSkeleton({ collapsed }: { collapsed: boolean }) {
  return (
    <div aria-hidden className="flex flex-col gap-1">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className={cx('flex h-10 items-center gap-4 px-4', collapsed && 'justify-center')}>
          <span className="h-[18px] w-[18px] shrink-0 animate-pulse rounded-md bg-navy-100 dark:bg-line" />
          {!collapsed && <span className={cx(SKEL, 'h-3.5')} style={{ width: `${55 + ((i * 17) % 35)}%` }} />}
        </div>
      ))}
    </div>
  )
}

function ArrowBtn({ side, onClick }: { side: 'left' | 'right'; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={side === 'left' ? 'Scroll left' : 'Scroll right'}
      className={cx(
        // Centred on the thumbnails (heading + row padding + half a 16:9 card), not the title below,
        // and on the row's cut-off edge (the section's edge; half the 40px button outside it).
        'absolute top-[calc(2rem+0.25rem+1rem+var(--cw)*9/32)] z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-card text-ink opacity-0 shadow-[0_6px_20px_rgba(0,0,0,0.35)] ring-2 ring-line transition hover:bg-ink hover:text-card group-hover/row:opacity-100',
        side === 'left' ? '-left-5' : '-right-5',
      )}
    >
      {side === 'left' ? <ChevronLeft className="h-5 w-5" strokeWidth={2.5} /> : <ChevronRight className="h-5 w-5" strokeWidth={2.5} />}
    </button>
  )
}

/**
 * A video card: the video, then its title and date underneath (one line each, cut with an
 * ellipsis). With a mouse, resting on a card for a moment fades in a PEEK over it — a bigger
 * player with the video's details (see VideoPeek). Touch has no hover: a tap opens the full
 * view. The FA / task pills and edit / remove icons on the card stay for keyboard users.
 * Click → details.
 */
/** The hover icon buttons on a card's top corners (edit, remove — signed in). */
const CARD_ICON =
  'absolute top-2.5 z-10 flex h-8 w-8 -translate-y-1 items-center justify-center rounded-full bg-black/65 text-white opacity-0 backdrop-blur transition duration-200 hover:bg-black/85 focus-visible:translate-y-0 focus-visible:opacity-100 group-hover:translate-y-0 group-hover:opacity-100'

/** The hover pills on a card (FA folder, task). */
const CARD_PILL =
  'absolute bottom-2.5 z-10 inline-flex translate-y-1 items-center gap-1.5 rounded-full bg-black/65 px-3 py-1.5 text-xs font-semibold text-white opacity-0 backdrop-blur transition duration-200 hover:bg-black/80 focus-visible:translate-y-0 focus-visible:opacity-100 group-hover:translate-y-0 group-hover:opacity-100'

/** Settings → VideoView → Thumbnail size: how much the card widths are scaled (phones keep theirs). */
const THUMB_SCALE: Record<VideoHubPrefs['thumbSize'], number> = { small: 0.8, medium: 1, large: 1.2 }

/** A cover layer: the video in it, and whether it's playing yet (only then may it fade in). */
type CoverLayer = { key: string; ready: boolean } | null
const withLayer = (ls: [CoverLayer, CoverLayer], i: 0 | 1, v: CoverLayer): [CoverLayer, CoverLayer] => (i === 0 ? [v, ls[1]] : [ls[0], v])
/** The cover crossfade, and how early the next cover starts loading (hidden). */
const COVER_FADE_MS = 1200
const COVER_PRELOAD_MS = 6000
/** A cover's random start leaves its rotation time plus this many seconds before the video's end. */
const COVER_TAIL_S = 12

/** How long the pointer rests on a card before its peek opens (a brush past never does). */
const PEEK_DELAY = 700
/** The in-card preview starts almost at once (Settings → VideoView → Hover preview: In card). */
const INLINE_DELAY = 150

/**
 * The grid views (a category, a search, filters) as MASONRY: equal-width columns, each tile
 * shaped exactly like its video (its `ratio`; 16:9 until known), dropped into the shortest
 * column so the columns stay level — every size shows whole, no gaps, no crops. Column width
 * follows the Thumbnail size setting (~340px at Medium).
 */
function Masonry({ videos, onOpen, scale }: { videos: HubVideo[]; onOpen: (v: HubVideo) => void; scale: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const GAP = TOUCH ? 14 : 22
  const cols = width ? Math.max(TOUCH && width < 600 ? 2 : 1, Math.floor((width + GAP) / (300 * scale + GAP))) : 1
  const colW = width ? (width - GAP * (cols - 1)) / cols : 0
  const columns = useMemo(() => {
    const out: HubVideo[][] = Array.from({ length: cols }, () => [])
    const heights = Array<number>(cols).fill(0)
    for (const v of videos) {
      let c = 0
      for (let i = 1; i < cols; i++) if (heights[i] < heights[c] - 1) c = i
      out[c].push(v)
      // Tile height (+ the caption phones show under it) + the gap.
      heights[c] += colW / (v.ratio ?? 16 / 9) + (TOUCH ? 44 : 0) + GAP
    }
    return out
  }, [videos, cols, colW, GAP])
  return (
    <div ref={ref} className="mt-6 flex items-start" style={{ gap: GAP }}>
      {columns.map((col, i) => (
        <div key={i} className="flex min-w-0 flex-1 flex-col" style={{ gap: GAP }}>
          {col.map((v) => (
            <VideoCard key={v.key} v={v} onOpen={onOpen} tile />
          ))}
        </div>
      ))}
    </div>
  )
}

/** Small actions inside a masonry tile's hover caption. */
const TILE_PILL =
  'pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur transition hover:bg-white/30'

function VideoCard({ v, onOpen, fluid, tile, inRow }: { v: HubVideo; onOpen: (v: HubVideo) => void; fluid?: boolean; tile?: boolean; inRow?: boolean }) {
  const openTask = useContext(OpenTaskContext)
  const actions = useContext(CardActionsContext)
  const { settings } = useStore()
  const inCard = settings.videoHub?.hoverStyle === 'card'
  const box = useRef<HTMLDivElement>(null)
  const [peek, setPeek] = useState<DOMRect | null>(null)
  // In-card mode: a silent preview inside the card, with a thin line while it loads.
  const [preview, setPreview] = useState(false)
  const [showing, setShowing] = useState(false)
  const timer = useRef(0)
  const start = () => {
    if (TOUCH) return
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(
      () => {
        if (inCard) setPreview(true)
        else if (box.current && !isModalOpen()) setPeek(box.current.getBoundingClientRect())
      },
      inCard ? INLINE_DELAY : settings.videoHub?.peekDelay ?? PEEK_DELAY,
    )
  }
  const cancel = () => window.clearTimeout(timer.current)
  const stop = () => {
    cancel()
    setPreview(false)
    setShowing(false)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return (
    // Pressing (to drag the row) cancels a pending peek.
    <div
      onMouseEnter={start}
      onMouseLeave={stop}
      onPointerDown={cancel}
      // In a row, every tile is as tall as a 16:9 card of the row's width (--cw) and as wide as its video's shape makes it.
      style={tile && inRow ? { width: `calc(var(--cw) * ${((9 / 16) * (v.ratio ?? 16 / 9)).toFixed(4)})` } : undefined}
      className={cx('group shrink-0', tile ? (inRow ? 'snap-start' : 'w-full') : cx('snap-start', fluid ? 'w-full' : 'w-[var(--cw)]'))}
    >
      <div
        ref={box}
        // Tiles take the video's own shape (masonry); row cards are 16:9.
        style={tile ? { aspectRatio: v.ratio ?? 16 / 9 } : undefined}
        className={cx(
          'relative overflow-hidden bg-subtle transition duration-300 group-hover:-translate-y-1 group-hover:shadow-xl',
          tile ? 'rounded-[1.2rem]' : 'aspect-video rounded-[1.6rem]',
        )}
      >
        {/* 16:9 crops away the bars YouTube's 4:3 thumbnails carry. */}
        <button
          type="button"
          onClick={() => onOpen(v)}
          aria-label={`Watch ${v.title}`}
          className="absolute inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rmit-red"
        >
          <Poster videoId={v.videoId} ratio={v.ratio} />
          {preview && <YtPlayer videoId={v.videoId} ratio={v.ratio} start={PREVIEW_START} muted base={HUGE} crop={1.3} onShown={() => setShowing(true)} className="!bg-transparent" />}
          {preview && !showing && (
            <span className="absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden bg-white/10">
              <span className="hub-load block h-full w-1/3 bg-rmit-red" />
            </span>
          )}
        </button>
        {/* Signed in, on hover: edit (top-left) and remove (top-right). */}
        {actions && (
          <>
            <button
              type="button"
              onClick={() => actions.edit(v)}
              title={v.standaloneId ? 'Edit video' : 'Edit on its task (opens the task’s assets)'}
              aria-label={`Edit ${v.title}`}
              className={cx(CARD_ICON, 'left-2.5')}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={() => actions.remove(v)} title="Remove…" aria-label={`Remove ${v.title}`} className={cx(CARD_ICON, 'right-2.5 hover:!bg-rmit-red')}>
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </>
        )}
        {/* Tiles: the title, date and links appear only on hover, over a soft shade at the bottom. */}
        {tile && !TOUCH && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] bg-gradient-to-t from-black/80 via-black/40 to-transparent px-4 pb-3.5 pt-14 opacity-0 transition duration-300 group-hover:opacity-100">
            <p className={cx('font-semibold leading-snug text-white', (v.ratio ?? 16 / 9) < 0.8 ? 'line-clamp-3 text-[13px]' : 'line-clamp-2 text-[15px]')}>{v.title}</p>
            <p className="mt-0.5 truncate text-xs text-white/70">
              {v.category} · {formatDate(v.date)}
            </p>
            {(v.faUrl || v.taskId) && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {v.faUrl && (
                  <a href={v.faUrl} target="_blank" rel="noopener noreferrer" title={v.faUrl} className={TILE_PILL}>
                    <FolderOpen className="h-3.5 w-3.5" /> FA folder
                  </a>
                )}
                {v.taskId && (
                  <button type="button" onClick={() => openTask(v.taskId!)} title={`Open task: ${v.taskName}`} className={TILE_PILL}>
                    <ClipboardList className="h-3.5 w-3.5" /> Task
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {/* On hover: the FA folder (left) and the task it came from (right). */}
        {!tile && v.faUrl && (
          <a href={v.faUrl} target="_blank" rel="noopener noreferrer" title={v.faUrl} className={cx(CARD_PILL, 'left-2.5')}>
            <FolderOpen className="h-3.5 w-3.5" /> Open FA folder
          </a>
        )}
        {!tile && v.taskId && (
          <button type="button" onClick={() => openTask(v.taskId!)} title={`Open task: ${v.taskName}`} className={cx(CARD_PILL, 'right-2.5')}>
            <ClipboardList className="h-3.5 w-3.5" /> Open task
          </button>
        )}
      </div>
      {/* Row cards: the title and date underneath. Tiles show them on hover — except on touch
          screens (no hover), where a short caption stays under the tile. */}
      {(!tile || TOUCH) && (
        <button type="button" onClick={() => onOpen(v)} title={v.title} className={cx('block w-full px-1 text-left', tile ? 'mt-2' : 'mt-3.5')}>
          <span className={cx('block truncate font-semibold text-ink transition group-hover:text-rmit-red', tile ? 'text-[13px]' : 'text-base')}>{v.title}</span>
          <span className={cx('block truncate text-muted', tile ? 'text-[11px]' : 'mt-1 text-sm')}>{formatDate(v.date)}</span>
        </button>
      )}
      {peek && <VideoPeek v={v} anchor={peek} onOpen={onOpen} onClose={() => setPeek(null)} />}
    </div>
  )
}

const PEEK_BTN = 'inline-flex h-9 items-center gap-1.5 rounded-full bg-subtle px-3.5 text-[13px] font-semibold text-ink transition hover:bg-line'
const PEEK_ICON = 'flex h-9 w-9 items-center justify-center rounded-full bg-subtle text-muted transition hover:bg-line hover:text-ink'

/**
 * The hover peek (mouse only): a player about 1.5× the card, centred on it and kept on
 * screen, fading in with a slight grow — muted with a sound switch, then the title, date,
 * categories, description, other versions and the video's actions. It fades out once the
 * pointer leaves it, and on scroll, resize or Escape. Click the video → full view.
 */
function VideoPeek({ v, anchor, onOpen, onClose }: { v: HubVideo; anchor: DOMRect; onOpen: (v: HubVideo) => void; onClose: () => void }) {
  const openTask = useContext(OpenTaskContext)
  const actions = useContext(CardActionsContext)
  const ref = useRef<HTMLDivElement>(null)
  const [muted, setMuted] = useState(true)
  const [showing, setShowing] = useState(false)
  const [phase, setPhase] = useState<'enter' | 'open' | 'leave'>('enter')
  const vw = window.innerWidth
  const vh = window.innerHeight
  const W = Math.min(vw - 16, Math.max(440, Math.min(anchor.width * 1.5, 720)))
  const vidH = (W * 9) / 16
  const left = Math.max(8, Math.min(anchor.left + anchor.width / 2 - W / 2, vw - W - 8))
  const [top, setTop] = useState(anchor.top + anchor.height / 2 - vidH / 2)
  const [height, setHeight] = useState(vidH)
  const closing = useRef(false)
  const close = useRef(() => {})
  close.current = () => {
    if (closing.current) return
    closing.current = true
    setPhase('leave')
    window.setTimeout(onClose, 200)
  }

  // Keep it on screen, then fade in (two frames later, so the transition runs).
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? vidH
    setHeight(h)
    setTop((t) => Math.max(8, Math.min(t, vh - h - 8)))
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => setPhase((p) => (p === 'enter' ? 'open' : p)))
    })
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    // Hit-test the settled box (not the growing one), so the pointer that opened it counts as inside.
    const move = (e: MouseEvent) => {
      if (e.clientX < left || e.clientX > left + W || e.clientY < top || e.clientY > top + height) close.current()
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close.current()
    const away = () => close.current()
    document.addEventListener('mousemove', move)
    document.addEventListener('keydown', key)
    document.documentElement.addEventListener('mouseleave', away)
    window.addEventListener('scroll', away, true)
    window.addEventListener('resize', away)
    window.addEventListener('blur', away)
    return () => {
      document.removeEventListener('mousemove', move)
      document.removeEventListener('keydown', key)
      document.documentElement.removeEventListener('mouseleave', away)
      window.removeEventListener('scroll', away, true)
      window.removeEventListener('resize', away)
      window.removeEventListener('blur', away)
    }
  }, [left, top, W, height])

  const act = (fn: () => void) => () => {
    fn()
    close.current()
  }
  const meta = [formatDate(v.date), v.taskName].filter(Boolean).join(' · ')
  const specs = specsText(v)
  return createPortal(
    <div
      ref={ref}
      role="group"
      aria-label={`${v.title} — preview`}
      // The wheel passes through to what's underneath (the page, or a row sideways), and the
      // pop-up fades away — its card is moving.
      onWheel={(e) => {
        const el = ref.current
        if (!el) return
        el.style.pointerEvents = 'none'
        const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY)
        const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1
        let n = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null
        while (n && n !== document.body) {
          const cs = getComputedStyle(n)
          if (sideways ? /auto|scroll/.test(cs.overflowX) && n.scrollWidth > n.clientWidth : /auto|scroll/.test(cs.overflowY) && n.scrollHeight > n.clientHeight) break
          n = n.parentElement
        }
        if (n && n !== document.body) n.scrollBy({ left: e.deltaX * scale, top: e.deltaY * scale })
        close.current()
      }}
      style={{ left, top, width: W, transformOrigin: `${anchor.left + anchor.width / 2 - left}px ${anchor.top + anchor.height / 2 - top}px` }}
      className={cx(
        'fixed z-[60] overflow-hidden rounded-[1.6rem] bg-card shadow-[0_24px_70px_rgba(0,0,0,0.55)] ring-1 ring-line transition duration-300 ease-out',
        phase === 'open' ? 'scale-100 opacity-100' : 'scale-[0.94] opacity-0',
        phase === 'leave' && 'pointer-events-none duration-200',
      )}
    >
      <div className="relative aspect-video bg-black">
        <button type="button" onClick={act(() => onOpen(v))} aria-label={`Watch ${v.title}`} className="absolute inset-0 focus-visible:outline-none">
          <YtPlayer videoId={v.videoId} ratio={v.ratio} start={PREVIEW_START} muted={muted} base={HUGE} crop={1.3} onShown={() => setShowing(true)} />
          {!showing && (
            <span className="absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden bg-white/10">
              <span className="hub-load block h-full w-1/3 bg-rmit-red" />
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setMuted((m) => !m)}
          title={muted ? 'Sound on' : 'Sound off'}
          aria-label={muted ? 'Sound on' : 'Sound off'}
          className="absolute bottom-3 right-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur transition hover:bg-black/75"
        >
          {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>
      </div>
      <div className="space-y-2.5 px-5 pb-5 pt-4">
        <div className="flex items-center gap-2">
          <button type="button" onClick={act(() => onOpen(v))} className="inline-flex h-9 items-center gap-2 rounded-full bg-rmit-red px-4 text-[13px] font-bold text-white shadow-md shadow-rmit-red/25 transition hover:bg-rmit-red/90">
            <Play className="h-3.5 w-3.5 fill-current" /> Watch
          </button>
          {v.faUrl && (
            <a href={v.faUrl} target="_blank" rel="noopener noreferrer" title={v.faUrl} className={PEEK_BTN}>
              <FolderOpen className="h-3.5 w-3.5" /> FA folder
            </a>
          )}
          {v.taskId && (
            <button type="button" onClick={act(() => openTask(v.taskId!))} title={`Open task: ${v.taskName}`} className={PEEK_BTN}>
              <ClipboardList className="h-3.5 w-3.5" /> Task
            </button>
          )}
          {actions && (
            <div className="ml-auto flex gap-1.5">
              <button type="button" onClick={act(() => actions.edit(v))} title={v.standaloneId ? 'Edit video' : 'Edit on its task'} aria-label={`Edit ${v.title}`} className={PEEK_ICON}>
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={act(() => actions.remove(v))} title="Remove…" aria-label={`Remove ${v.title}`} className={cx(PEEK_ICON, 'hover:!bg-rmit-red hover:!text-white')}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
        <div>
          <p className="line-clamp-2 text-lg font-semibold leading-snug text-ink">{v.title}</p>
          {meta && <p className="mt-0.5 truncate text-sm text-muted">{meta}</p>}
        </div>
        {v.categories.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {v.categories.map((c) => (
              <span key={c} className="rounded-full bg-subtle px-2.5 py-0.5 text-xs font-semibold text-muted">
                {c}
              </span>
            ))}
          </div>
        )}
        {v.description && <p className="line-clamp-2 text-sm text-muted">{v.description}</p>}
        {specs && <p className="text-xs text-faint">Also in the FA folder: {specs}</p>}
      </div>
    </div>,
    document.body,
  )
}
