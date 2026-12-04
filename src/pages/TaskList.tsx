import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  ArrowDownUp,
  ImagePlus,
  Video,
  CalendarRange,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  DatabaseBackup,
  Eye,
  EyeOff,
  FilePen,
  Filter,
  History,
  Paperclip,
  Plus,
  Search,
  Star,
  StickyNote,
  Trash2,
  Type,
  Users,
  X,
} from 'lucide-react'
import { Card } from '../components/ui/Card'
import { Badge, toneForLabel } from '../components/ui/Badge'
import { Modal } from '../components/ui/Modal'
import { MultiSelect } from '../components/ui/MultiSelect'
import { SpanFilter } from '../components/SpanFilter'
import { SquadFilter } from '../components/SquadFilter'
import { useHeaderSlots } from '../components/Layout'
import { ImportBackupModal } from '../components/ImportBackupModal'
import { TaskForm } from '../components/TaskForm'
import { useNewTask } from '../components/NewTaskModal'
import { TaskDetails } from '../components/TaskDetails'
import { TaskStar } from '../components/TaskStar'
import { ContextMenu, type MenuItem } from '../components/ui/ContextMenu'
import { TaskLogModal } from '../components/TaskLogModal'
import { QuickAddAssetModal } from '../components/QuickAddAsset'
import { withLooseImages } from '../lib/links'
import { useStore } from '../data/store'
import { useAuth } from '../lib/auth'
import { SIZES, SIZE_ORDER, SIZE_TONE, withFallback } from '../constants'
import { cx, formatDate } from '../lib/format'
import { useNameMarquee } from '../lib/useNameMarquee'
import { sliceTasksByFunctions } from '../lib/functionData'
import { dateWindowLabel, filterBySpan, inDateWindow, readDateWindow, taskYears, type DateWindow, type SpanMode } from '../lib/span'
import { addedOrderMap } from '../lib/analytics'
import type { Half, Task, TaskInput } from '../types'

type SortKey = 'no' | 'code' | 'name' | 'squad' | 'campaign' | 'assetTotal' | 'startDate' | 'half' | 'size'

/** Rows per page in the task list. */
const PAGE_SIZE = 50

// ── Optional columns ────────────────────────────────────────────────────────
// Columns that can be switched off from the table header. `width` is that
// column's measured width at a typical desktop size — it's what the table's
// min-width gives back when the column is hidden, so the remaining columns
// (the name most of all) don't have to fight for room.

type OptionalCol = 'code' | 'types' | 'people' | 'half'
type ColVisibility = Record<OptionalCol, boolean>

const OPTIONAL_COLS: { key: OptionalCol; label: string; width: number }[] = [
  { key: 'code', label: 'Code', width: 72 },
  { key: 'types', label: 'Types', width: 320 },
  { key: 'people', label: 'People', width: 188 },
  { key: 'half', label: 'Half', width: 65 },
]

/** Table min-width with every optional column shown (Actions column removed). */
const BASE_TABLE_MIN = 1000

/** Name-cell cap with every optional column shown, and the width the removed
 *  Actions column hands straight to it. NAME_MAX_WIDTH is the ceiling once
 *  columns start switching off — set above the longest name currently in the data
 *  (~615px) so hiding columns is never what truncates a name, while still stopping
 *  the column from crowding out whatever is left switched on. */
const NAME_BASE_WIDTH = 260
const ACTIONS_RECLAIMED = 84
const NAME_MAX_WIDTH = 780

/** localStorage only — a per-browser VIEW preference. It is deliberately not part
 *  of AppSettings, so switching a column off never touches anyone else's screen. */
const COLS_KEY = 'mwr.taskCols'

function loadCols(): ColVisibility {
  const all: ColVisibility = { code: true, types: true, people: true, half: true }
  try {
    const raw = localStorage.getItem(COLS_KEY)
    if (raw) return { ...all, ...(JSON.parse(raw) as Partial<ColVisibility>) }
  } catch {
    /* fall through to showing everything */
  }
  return all
}

/**
 * The task list page. `seed` + `embedded` let the dashboard show the SAME list in a
 * pop-up over itself (see Dashboard's drill-down), so closing it returns to the
 * dashboard exactly as it was: `seed` replaces the URL query as the source of the
 * starting filters, and `embedded` drops the page-only chrome (the sticky page
 * surround and Import & Backup).
 */
export function TaskList({ seed, embedded = false }: { seed?: URLSearchParams; embedded?: boolean } = {}) {
  const { tasks, settings, updateTask, deleteTask, toggleStar } = useStore()
  const { canEdit } = useAuth()
  const { openNewTaskNamed } = useNewTask()

  // Long task names are clipped in their column and auto-scroll on row hover.
  const marqueeRef = useNameMarquee<HTMLDivElement>()

  // Quick column visibility (per-browser). The name column is `w-full`, so it
  // soaks up whatever these give back; the table's min-width drops to match so
  // hiding a column also buys back horizontal scroll on narrow screens.
  const [cols, setCols] = useState<ColVisibility>(loadCols)
  const toggleCol = (key: OptionalCol) => {
    setCols((prev) => {
      const next = { ...prev, [key]: !prev[key] }
      try {
        localStorage.setItem(COLS_KEY, JSON.stringify(next))
      } catch {
        /* preference just won't persist */
      }
      return next
    })
  }
  const hiddenWidth = OPTIONAL_COLS.reduce((sum, c) => (cols[c.key] ? sum : sum + c.width), 0)
  const tableMinWidth = Math.max(640, BASE_TABLE_MIN - hiddenWidth)
  // What actually gives the name its space. Starts at the old 260 plus the width
  // the removed Actions column freed, then grows by each hidden column's width.
  // Capped in turn so the name can't crowd out everything still switched on.
  const nameMaxWidth = Math.min(NAME_MAX_WIDTH, NAME_BASE_WIDTH + ACTIONS_RECLAIMED + hiddenWidth)
  // No. · name · squad · campaign · assets · start · end · size = 8 always-on.
  const colCount = 8 + OPTIONAL_COLS.filter((c) => cols[c.key]).length

  // Filters seed from the URL query so dashboard charts can deep-link here
  // (e.g. /tasks?squad=DOM&asset=Image). Keys may repeat for multi-value filters.
  const [urlParams, setUrlParams] = useSearchParams()
  const searchParams = seed ?? urlParams
  const [query, setQuery] = useState('')
  // Span also seeds from the URL so a dashboard deep-link lands on the same
  // time window it counted (?year=2026 → By year; +&half=H2 → that half).
  const seedYear = searchParams.get('year')
  const seedHalf = searchParams.get('half')
  const [spanMode, setSpanMode] = useState<SpanMode>(seedYear ? (seedHalf ? 'half' : 'year') : 'total')
  const [spanYear, setSpanYear] = useState<number | null>(seedYear ? Number(seedYear) : null)
  const [spanHalf, setSpanHalf] = useState<Half>(seedHalf === 'H2' ? 'H2' : 'H1')
  const [squads, setSquads] = useState<string[]>(() => searchParams.getAll('squad'))
  // The squad choice is also the PAGE scope shared with the Dashboard and Calendar:
  // mirrored into `?squad=` (so the sidebar carries it, and a squad's link works here
  // too) and shown as the header Squad dropdown. The filter-card multi-select below
  // edits the same state, so picking several squads still works — the header then
  // reads "N squads". Never in the dashboard pop-up (`embedded`): that must not
  // touch the dashboard's URL or header.
  useEffect(() => {
    if (embedded) return
    setUrlParams(
      (prev) => {
        const sp = new URLSearchParams(prev)
        if (sp.getAll('squad').join('\u0000') === squads.join('\u0000')) return prev
        sp.delete('squad')
        for (const sq of squads) sp.append('squad', sq)
        return sp
      },
      { replace: true },
    )
  }, [embedded, squads, setUrlParams])
  const setHeaderSlots = useHeaderSlots()
  const squadOptions = useMemo(() => withFallback(settings.squads), [settings.squads])
  useEffect(() => {
    if (embedded) return
    setHeaderSlots({
      left: (
        <SquadFilter
          squads={squadOptions}
          selected={squads.length === 1 ? squads[0] : null}
          summary={squads.length > 1 ? `${squads.length} squads` : undefined}
          onChange={(next) => setSquads(next ? [next] : [])}
        />
      ),
    })
    return () => setHeaderSlots({})
  }, [embedded, setHeaderSlots, squadOptions, squads])
  const [campaigns, setCampaigns] = useState<string[]>(() => searchParams.getAll('campaign'))
  const [people, setPeople] = useState<string[]>(() => searchParams.getAll('person'))
  const [sizes, setSizes] = useState<string[]>(() => searchParams.getAll('size'))
  const [types, setTypes] = useState<string[]>(() => searchParams.getAll('type'))
  const [assetTypes, setAssetTypes] = useState<string[]>(() => searchParams.getAll('asset'))
  const [fnFilter, setFnFilter] = useState<string[]>(() => searchParams.getAll('function'))
  // A month or day picked on the dashboard's workload chart (see lib/span DateWindow).
  // Seed-only: shown as a chip above the table and cleared with its ×.
  const [dateWin, setDateWin] = useState<DateWindow | null>(() => readDateWindow(searchParams))
  const [draftsOnly, setDraftsOnly] = useState(false)
  const [starredOnly, setStarredOnly] = useState(false)
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'no', dir: 'desc' })

  const draftCount = useMemo(() => tasks.filter((t) => t.draft).length, [tasks])
  const starredCount = useMemo(() => tasks.filter((t) => t.starred).length, [tasks])

  const [editing, setEditing] = useState<Task | null>(null)
  // Edit modal opened from the right-click "Assets" item → start on the Assets panel.
  const [editAssets, setEditAssets] = useState(false)
  const closeEditing = () => {
    setEditing(null)
    setEditAssets(false)
    setAssetAction(null)
  }
  const [menu, setMenu] = useState<{ task: Task; x: number; y: number } | null>(null)
  const [quickAdd, setQuickAdd] = useState<{ task: Task; focus?: 'video' } | null>(null)
  // The Assets panel can open straight on "add an image": a new asset line, file picker open.
  const [assetAction, setAssetAction] = useState<'image' | null>(null)
  const openAssets = (t: Task, action: 'image' | null = null) => {
    setAssetAction(action)
    setEditAssets(true)
    setEditing(t)
  }
  const [viewing, setViewing] = useState<Task | null>(null) // read-only details (menu → View details)
  const [logTask, setLogTask] = useState<Task | null>(null) // edit history (menu)
  const [deleting, setDeleting] = useState<Task | null>(null)
  const [ioOpen, setIoOpen] = useState(false)
  const [page, setPage] = useState(1)

  const years = useMemo(() => taskYears(tasks), [tasks])
  const activeYear = spanYear ?? years[0] ?? 0

  // "No." = the add/update order (earliest = 1); editing a task bumps it to the end.
  const addedOrder = useMemo(() => addedOrderMap(tasks), [tasks])
  const taskNo = (t: Task) => addedOrder.get(t.id) ?? 0

  // Project to the selected functions' slices first (same as the dashboard filter):
  // narrows to tasks touching those functions and counts only their share.
  const fnTasks = useMemo(
    () => sliceTasksByFunctions(tasks, fnFilter, settings.functions),
    [tasks, fnFilter, settings.functions],
  )

  const filtered = useMemo(() => {
    // Ignore square brackets so a code pasted as "[26.0202.A] …" still matches —
    // we strip brackets from new tasks, but users paste them from other trackers.
    const strip = (s: string) => s.replace(/[[\]]/g, '')
    // Word-based search: split into terms and require EVERY term to appear
    // somewhere in the code+name — so it's case-insensitive and order-agnostic
    // ("wrap fleet" matches "Fleet Car Wrap").
    const terms = strip(query.trim().toLowerCase()).split(/\s+/).filter(Boolean)
    const rows = filterBySpan(fnTasks, spanMode, activeYear, spanHalf).filter((t) => {
      if (draftsOnly && !t.draft) return false
      if (starredOnly && !t.starred) return false
      if (dateWin && !inDateWindow(t, dateWin)) return false
      if (terms.length) {
        const hay = strip(`${t.code} ${t.name}`.toLowerCase())
        if (!terms.every((term) => hay.includes(term))) return false
      }
      if (squads.length && !squads.includes(t.squad)) return false
      if (campaigns.length && !campaigns.includes(t.campaign)) return false
      if (sizes.length && !sizes.includes(t.size)) return false
      if (people.length && !t.people.some((p) => people.includes(p))) return false
      if (types.length && !t.types.some((ty) => types.includes(ty))) return false
      if (assetTypes.length && !assetTypes.some((a) => (Number(t.assetBreakdown[a]) || 0) > 0)) return false
      return true
    })
    const dir = sort.dir === 'asc' ? 1 : -1
    return rows.sort((a, b) => {
      if (sort.key === 'no') return (taskNo(a) - taskNo(b)) * dir
      if (sort.key === 'assetTotal') return (a.assetTotal - b.assetTotal) * dir
      if (sort.key === 'size') return (SIZE_ORDER[a.size] - SIZE_ORDER[b.size]) * dir
      const av = a[sort.key]
      const bv = b[sort.key]
      return String(av ?? '').localeCompare(String(bv ?? '')) * dir
    })
  }, [fnTasks, query, spanMode, activeYear, spanHalf, squads, campaigns, people, sizes, types, assetTypes, dateWin, draftsOnly, starredOnly, sort, addedOrder])
  // A search that finds nothing can become a new task (Enter in the search, or the empty-state link).
  const canAddFromSearch = canEdit && !embedded && query.trim().length > 0 && filtered.length === 0

  // Roll-up for the current filter set, computed over EVERY filtered row rather
  // than the visible page, so paging never moves these numbers.
  //   · assets — the Assets column summed; same values as the column, so it
  //     always reconciles with what's on screen (function slices included,
  //     since `filtered` descends from fnTasks).
  //   · span — the two extreme points: earliest start, latest end. Dates are
  //     ISO (yyyy-mm-dd), so string compare is date order. Blanks are skipped —
  //     end dates in particular are optional.
  const summary = useMemo(() => {
    let assets = 0
    let start: string | null = null
    let end: string | null = null
    for (const t of filtered) {
      assets += t.assetTotal
      if (t.startDate && (!start || t.startDate < start)) start = t.startDate
      if (t.endDate && (!end || t.endDate > end)) end = t.endDate
    }
    return { assets, start, end }
  }, [filtered])

  // Pagination — filter/sort first, then slice into pages of PAGE_SIZE.
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  // Clamp so a shrinking result set (e.g. a live update) never strands us on an empty page.
  const currentPage = Math.min(page, pageCount)
  const pageStart = (currentPage - 1) * PAGE_SIZE
  const paged = filtered.slice(pageStart, pageStart + PAGE_SIZE)

  // Jump back to page 1 whenever the filters/search/sort change (but not when the
  // underlying tasks update — that would yank you off your current page).
  useEffect(() => {
    setPage(1)
  }, [query, spanMode, activeYear, spanHalf, squads, campaigns, people, sizes, types, assetTypes, fnFilter, dateWin, draftsOnly, starredOnly, sort])

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }))

  const handleUpdate = async (input: TaskInput) => {
    if (!editing) return
    await updateTask(editing.id, input)
    closeEditing()
  }

  const confirmDelete = async () => {
    if (!deleting) return
    await deleteTask(deleting.id)
    setDeleting(null)
    closeEditing()
  }

  // Right-click menu for a row, in small groups: open · assets · mark & narrow the
  // list · copy & links · history · delete. Viewers (signed out) only get what
  // doesn't change anything.
  const menuGroups = (t: Task): MenuItem[][] => {
    const lineCount = withLooseImages(t.links?.lines ?? [], t.images ?? []).length
    const ic = 'h-4 w-4'
    const copy = (text: string) => void navigator.clipboard?.writeText(text)
    const only = <T,>(cond: unknown, item: T): T[] => (cond ? [item] : [])
    return [
      [
        { label: canEdit ? 'Edit task' : 'View task', primary: true, icon: canEdit ? <FilePen className={ic} /> : <Eye className={ic} />, onSelect: () => setEditing(t) },
        ...only(canEdit, { label: 'View details', icon: <Eye className={ic} />, onSelect: () => setViewing(t) }),
      ],
      canEdit
        ? [
            {
              label: 'Add asset',
              icon: <Plus className={ic} />,
              onSelect: () => {},
              submenu: [
                // An image is uploaded in the Assets panel (a new asset line, file picker open).
                { label: 'Add image', icon: <ImagePlus className={ic} />, onSelect: () => openAssets(t, 'image') },
                // A video: the quick add, its video link field ready to fill.
                { label: 'Add video', icon: <Video className={ic} />, onSelect: () => setQuickAdd({ task: t, focus: 'video' }) },
              ],
            },
            {
              label: 'Assets',
              hint: lineCount ? String(lineCount) : undefined,
              icon: <Paperclip className={ic} />,
              onSelect: () => {
                setEditAssets(true)
                setEditing(t)
              },
            },
          ]
        : [],
      [
        ...only(canEdit, { label: t.starred ? 'Unstar' : 'Star', icon: <Star className={cx(ic, t.starred && 'fill-current text-amber-400')} />, onSelect: () => void toggleStar(t.id) }),
        ...only(t.campaign, { label: 'Only this campaign', hint: t.campaign, icon: <Filter className={ic} />, onSelect: () => setCampaigns([t.campaign]) }),
        ...only(t.squad, { label: 'Only this squad', hint: t.squad, icon: <Users className={ic} />, onSelect: () => setSquads([t.squad]) }),
      ],
      [
        ...only(t.code, { label: 'Copy code', hint: t.code, icon: <Copy className={ic} />, onSelect: () => copy(t.code) }),
        { label: 'Copy name', icon: <Type className={ic} />, onSelect: () => copy(t.name) },
        ...only(t.mondayUrl, { label: 'Open in monday.com', icon: <img src="/monday.svg" alt="" className={ic} />, onSelect: () => window.open(t.mondayUrl, '_blank', 'noopener,noreferrer') }),
      ],
      [...only(canEdit, { label: 'Edit history', hint: t.log?.length ? String(t.log.length) : undefined, icon: <History className={ic} />, onSelect: () => setLogTask(t) })],
      [...only(canEdit, { label: 'Delete task…', icon: <Trash2 className={ic} />, danger: true, onSelect: () => setDeleting(t) })],
    ]
  }

  const clearFilters = () => {
    setQuery('')
    setSpanMode('total')
    setSpanYear(null)
    setSpanHalf('H1')
    setSquads([])
    setCampaigns([])
    setPeople([])
    setSizes([])
    setTypes([])
    setAssetTypes([])
    setFnFilter([])
    setDateWin(null)
    setDraftsOnly(false)
    setStarredOnly(false)
  }

  const hasFilters =
    query ||
    dateWin ||
    spanMode !== 'total' ||
    draftsOnly ||
    starredOnly ||
    squads.length ||
    campaigns.length ||
    people.length ||
    sizes.length ||
    types.length ||
    assetTypes.length ||
    fnFilter.length

  return (
    <div className="flex flex-col">
      {/* The opaque surround covers the gaps and rounded corners as rows scroll behind it. */}
      <div className={embedded ? 'pb-4' : 'sticky top-0 z-20 -mx-6 -mt-4 bg-surface px-6 py-4'}>
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[260px] flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
            <input
              className="input h-12 pl-12 pr-11 text-base shadow-soft placeholder:text-muted focus:shadow-none"
              placeholder="Search code or task name…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                // Nothing found → Enter starts a new task with the search as its name.
                if (e.key === 'Enter' && canAddFromSearch) {
                  e.preventDefault()
                  openNewTaskNamed(query.trim())
                }
              }}
              aria-describedby={canAddFromSearch ? 'search-add-hint' : undefined}
            />
            {canAddFromSearch && (
              <span
                id="search-add-hint"
                className="pointer-events-none absolute right-11 top-1/2 hidden -translate-y-1/2 items-center gap-1.5 text-xs text-muted sm:flex"
              >
                No match — press
                <kbd className="rounded-md border border-line bg-subtle px-1.5 py-0.5 font-sans text-[11px] font-semibold text-ink">Enter</kbd>
                to add it as a new task
              </span>
            )}
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                title="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted transition-colors hover:bg-subtle hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Starred quick-filter — sits right after the search field. */}
          <button
            type="button"
            onClick={() => setStarredOnly((v) => !v)}
            aria-pressed={starredOnly}
            title={starredOnly ? 'Showing starred only — click to show all' : 'Show only starred tasks'}
            className={cx(
              'inline-flex h-12 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold transition',
              starredOnly
                ? 'border-amber-400 bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300'
                : 'border-line text-muted hover:border-faint hover:text-ink',
            )}
          >
            <Star className={cx('h-3.5 w-3.5', starredOnly && 'fill-current')} strokeWidth={1.5} />
            {starredCount > 0 && <span className="text-xs font-bold">{starredCount}</span>}
          </button>

          <SpanFilter
            mode={spanMode}
            year={activeYear}
            half={spanHalf}
            years={years}
            onMode={setSpanMode}
            onYear={setSpanYear}
            onHalf={setSpanHalf}
            hideHalf
          />

          <button
            type="button"
            onClick={() => setDraftsOnly((v) => !v)}
            aria-pressed={draftsOnly}
            title={draftsOnly ? 'Showing drafts only — click to show all tasks' : 'Show only draft tasks'}
            className={cx(
              'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-semibold transition',
              draftsOnly
                ? 'border-rmit-red bg-brand-50 text-rmit-red dark:bg-brand-500/15 dark:text-brand-300'
                : 'border-line text-muted hover:border-faint hover:text-ink',
            )}
          >
            <FilePen className="h-4 w-4" />
            Drafts
            {draftCount > 0 && (
              <span
                className={cx(
                  'rounded-full px-1.5 text-[10px] font-bold leading-4',
                  draftsOnly ? 'bg-rmit-red text-white' : 'bg-subtle text-muted',
                )}
              >
                {draftCount}
              </span>
            )}
          </button>

          {canEdit && !embedded && (
            <button className="btn-outline ml-auto" onClick={() => setIoOpen(true)}>
              <DatabaseBackup className="h-4 w-4" /> Import &amp; Backup
            </button>
          )}
        </div>

        <div className="flex items-start gap-2">
          <div className="grid flex-1 gap-2 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
            {/* Functions first: it re-scopes what every other filter is counting,
                since a shared task contributes only the selected functions' slice. */}
            <MultiSelect
              options={settings.functions.map((f) => f.name)}
              value={fnFilter}
              onChange={setFnFilter}
              placeholder="All functions"
              overflowCollapse
            />
            <MultiSelect options={withFallback(settings.squads)} value={squads} onChange={setSquads} placeholder="All squads" overflowCollapse />
            <MultiSelect
              options={settings.campaigns}
              value={campaigns}
              onChange={setCampaigns}
              placeholder="All campaigns"
              overflowCollapse
            />
            <MultiSelect
              options={withFallback(settings.types)}
              value={types}
              onChange={setTypes}
              placeholder="All work types"
              overflowCollapse
            />
            <MultiSelect
              options={withFallback(settings.assetTypes)}
              value={assetTypes}
              onChange={setAssetTypes}
              placeholder="All asset types"
              overflowCollapse
            />
            <MultiSelect
              options={settings.people}
              value={people}
              onChange={setPeople}
              placeholder="All people"
              overflowCollapse
            />
            <MultiSelect options={SIZES} value={sizes} onChange={setSizes} placeholder="All sizes" overflowCollapse />
          </div>
          {hasFilters ? (
            <button
              type="button"
              className="btn-ghost h-11 shrink-0 self-start whitespace-nowrap"
              onClick={clearFilters}
            >
              Clear filters
            </button>
          ) : null}
        </div>
      </Card>
      </div>

      {/* Table */}
      <Card className="p-0">
        <div className="flex items-center justify-between px-5 py-3 text-xs text-muted">
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            {dateWin && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-rmit-navy py-1 pl-2.5 pr-1 text-[11px] font-semibold text-white dark:bg-navy-300"
                title={
                  dateWin.kind === 'on'
                    ? 'Tasks whose start → end dates include this day'
                    : 'Tasks that started in this window'
                }
              >
                {dateWindowLabel(dateWin)}
                <button
                  type="button"
                  onClick={() => setDateWin(null)}
                  className="rounded-full p-0.5 hover:bg-white/20"
                  aria-label="Clear the date window"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {filtered.length === 0 ? (
              <>No tasks</>
            ) : (
              <>
                <span>
                  Showing{' '}
                  <strong className="text-ink">
                    {pageStart + 1}–{pageStart + paged.length}
                  </strong>{' '}
                  of <strong className="text-ink">{filtered.length}</strong>
                  {filtered.length !== tasks.length ? ` (filtered from ${tasks.length})` : ''} tasks
                </span>
                <span
                  className="rounded-full border border-line bg-subtle px-2.5 py-1 text-xs font-bold tabular-nums text-ink dark:bg-card"
                  title="Total assets across every task in this filter set (all pages)"
                >
                  {summary.assets.toLocaleString()}{' '}
                  <span className="font-semibold text-muted">assets</span>
                </span>
                {(summary.start || summary.end) && (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-subtle px-2.5 py-1 text-[11px] font-semibold text-muted dark:bg-card"
                    title="Earliest start and latest end across every task in this filter set (all pages)"
                  >
                    <CalendarRange className="h-3.5 w-3.5 shrink-0 text-faint" strokeWidth={1.75} />
                    <span className="text-ink">{formatDate(summary.start)}</span>
                    <span className="text-faint">→</span>
                    <span className="text-ink">{formatDate(summary.end)}</span>
                  </span>
                )}
              </>
            )}
          </span>
          {/* Quick column visibility. Everything switched off here is width the
              task-name column takes back (see nameColSpace). */}
          <span className="hidden items-center gap-1.5 sm:inline-flex">
            <span className="text-faint">Columns</span>
            {OPTIONAL_COLS.map(({ key, label }) => {
              const on = cols[key]
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => toggleCol(key)}
                  aria-pressed={on}
                  title={on ? `Hide the ${label} column` : `Show the ${label} column`}
                  className={cx(
                    'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition',
                    on
                      ? 'border-line bg-subtle text-ink hover:border-faint'
                      : 'border-dashed border-line text-faint hover:text-muted',
                  )}
                >
                  {on ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                  {label}
                </button>
              )
            })}
          </span>
        </div>
        <div className="overflow-x-auto" ref={marqueeRef}>
          <table className="w-full border-collapse text-sm" style={{ minWidth: tableMinWidth }}>
            <thead>
              <tr className="border-y border-line bg-subtle/60 text-left text-xs uppercase tracking-wide text-muted">
                <Th
                  label="No."
                  k="no"
                  sort={sort}
                  onSort={toggleSort}
                  hint="Edit order, not a fixed ID — tasks are numbered by when they were last changed, so editing one moves its number and shifts the others. Use Code to refer to a specific task."
                />
                {cols.code && <Th label="Code" k="code" sort={sort} onSort={toggleSort} />}
                {/* No w-full here: making this the slack-absorbing column pools all
                    the table's spare width behind the name's cap, which reads as a
                    dead gap before Squad. Spare width spreads across every column as
                    usual; nameMaxWidth is what actually grows the name. */}
                <Th label="Task name" k="name" sort={sort} onSort={toggleSort} />
                <Th label="Squad" k="squad" sort={sort} onSort={toggleSort} />
                <Th label="Campaign" k="campaign" sort={sort} onSort={toggleSort} />
                {cols.types && <th className="px-3 py-2.5 font-semibold">Types</th>}
                {cols.people && <th className="px-3 py-2.5 font-semibold">People</th>}
                <Th label="Assets" k="assetTotal" sort={sort} onSort={toggleSort} align="right" />
                <Th label="Start" k="startDate" sort={sort} onSort={toggleSort} />
                <th className="px-3 py-2.5 font-semibold">End</th>
                {cols.half && <Th label="Half" k="half" sort={sort} onSort={toggleSort} />}
                <Th label="Size" k="size" sort={sort} onSort={toggleSort} />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {paged.map((t) => (
                <tr
                  key={t.id}
                  className={cx(
                    'group marquee-host cursor-pointer transition-colors hover:bg-subtle',
                    // Drafts sit faded in the list — visible, but clearly not "real" yet.
                    t.draft && 'opacity-45 hover:opacity-90',
                  )}
                  onClick={() => setEditing(t)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    setMenu({ task: t, x: e.clientX, y: e.clientY })
                  }}
                  title={
                    t.draft
                      ? 'Draft — required fields missing (not counted anywhere). Click to complete.'
                      : canEdit
                        ? 'Click to edit · right-click for more'
                        : 'Click to view · right-click for more'
                  }
                >
                  <td className="whitespace-nowrap px-3 py-3 text-xs tabular-nums text-faint">{taskNo(t)}</td>
                  {cols.code && <CodeCell code={t.code} />}
                  <td className="px-3 py-3 font-medium text-ink">
                    <div className="flex items-center gap-1.5" style={{ maxWidth: nameMaxWidth }}>
                      {t.starred && (
                        <Star className="h-3 w-3 shrink-0 fill-current text-amber-400" strokeWidth={1.5} aria-label="Starred" />
                      )}
                      <span className="name-marquee" title={t.name}>
                        <span>{t.name}</span>
                      </span>
                      {t.draft && (
                        <span className="shrink-0 rounded border border-dashed border-faint px-1 text-[9px] font-bold uppercase tracking-wide text-faint">
                          Draft
                        </span>
                      )}
                      {t.note ? (
                        <span title={t.note} className="shrink-0 cursor-help text-faint">
                          <StickyNote className="h-3.5 w-3.5" />
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <Badge tone={toneForLabel(t.squad)}>{t.squad}</Badge>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-muted">{t.campaign}</td>
                  {cols.types && (
                    <td className="px-3 py-3">
                      <div className="flex flex-nowrap items-center gap-1">
                        {t.types.slice(0, 2).map((ty) => (
                          <Badge key={ty} tone="gray" className="whitespace-nowrap">{ty}</Badge>
                        ))}
                        {t.types.length > 2 && <Badge tone="gray">+{t.types.length - 2}</Badge>}
                      </div>
                    </td>
                  )}
                  {cols.people && (
                    <td className="px-3 py-3">
                      <div className="flex flex-nowrap items-center gap-1">
                        {t.people.slice(0, 2).map((p) => (
                          <Badge key={p} tone="navy" className="whitespace-nowrap">{p}</Badge>
                        ))}
                        {t.people.length > 2 && <Badge tone="navy">+{t.people.length - 2}</Badge>}
                      </div>
                    </td>
                  )}
                  <td className="px-3 py-3">
                    <div className="flex items-center justify-end gap-1.5">
                      {(() => {
                        const n = withLooseImages(t.links?.lines ?? [], t.images ?? []).length
                        return n ? (
                          <span title={`${n} asset line${n === 1 ? '' : 's'} (FA links / demos)`} className="inline-flex items-center gap-0.5 text-faint">
                            <Paperclip className="h-3.5 w-3.5" />
                            <span className="text-[11px] tabular-nums">{n}</span>
                          </span>
                        ) : null
                      })()}
                      <span className="font-semibold text-ink">{t.assetTotal}</span>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-muted">{formatDate(t.startDate)}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-muted">{formatDate(t.endDate)}</td>
                  {cols.half && (
                    <td className="px-3 py-3">
                      <span
                        className={cx(
                          'chip',
                          t.half === 'H1'
                            ? 'bg-navy-50 text-navy-600 dark:bg-white/10 dark:text-navy-100'
                            : 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300',
                        )}
                      >
                        {t.half}
                      </span>
                    </td>
                  )}
                  <td className="px-3 py-3">
                    <Badge tone={SIZE_TONE[t.size]}>{t.size}</Badge>
                  </td>
                  {/* No Actions column — the edit log and Delete both live inside the
                      row's edit modal, and the width is better spent on the name. */}
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={colCount} className="px-3 py-12 text-center text-sm text-muted">
                    {canAddFromSearch ? (
                      <>
                        No task matches “{query.trim()}”.{' '}
                        <button type="button" onClick={() => openNewTaskNamed(query.trim())} className="font-semibold text-ink underline underline-offset-2 hover:text-rmit-red">
                          Add it as a new task
                        </button>{' '}
                        <span className="text-faint">(or press Enter in the search)</span>
                      </>
                    ) : (
                      'No tasks match your filters.'
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {pageCount > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3">
            <span className="text-xs text-muted">
              Page <strong className="text-ink">{currentPage}</strong> of {pageCount}
            </span>
            <Pagination page={currentPage} pageCount={pageCount} onPage={setPage} />
          </div>
        )}
      </Card>

      {/* Edit modal — read-only details for signed-out viewers, editable form otherwise */}
      {menu && <ContextMenu x={menu.x} y={menu.y} groups={menuGroups(menu.task)} onClose={() => setMenu(null)} />}
      <Modal open={Boolean(viewing)} onClose={() => setViewing(null)} title="Task details" wide>
        {viewing && (
          <TaskDetails
            task={tasks.find((x) => x.id === viewing.id) ?? viewing}
            onClose={() => setViewing(null)}
            onEdit={() => {
              const t = viewing
              setViewing(null)
              setEditing(t)
            }}
          />
        )}
      </Modal>
      <TaskLogModal task={logTask ? (tasks.find((x) => x.id === logTask.id) ?? logTask) : null} open={Boolean(logTask)} onClose={() => setLogTask(null)} />
      {quickAdd && (
        <QuickAddAssetModal
          key={quickAdd.task.id}
          task={quickAdd.task}
          focus={quickAdd.focus}
          onClose={() => setQuickAdd(null)}
          onOpenFull={() => {
            const t = tasks.find((x) => x.id === quickAdd.task.id) ?? quickAdd.task
            setQuickAdd(null)
            openAssets(t)
          }}
        />
      )}

      <Modal
        open={Boolean(editing)}
        onClose={closeEditing}
        title={
          <span className="flex items-center gap-2">
            {canEdit ? 'Edit task' : 'Task details'}
            {editing && canEdit && <TaskStar id={editing.id} />}
          </span>
        }
        wide
      >
        {editing &&
          (canEdit ? (
            <TaskForm
              initial={editing}
              submitLabel="Save changes"
              onSubmit={handleUpdate}
              onCancel={closeEditing}
              onDelete={() => setDeleting(editing)}
              initialPanel={editAssets ? 'assets' : undefined}
              initialAssetAction={editAssets ? (assetAction ?? undefined) : undefined}
            />
          ) : (
            <TaskDetails task={editing} onClose={closeEditing} />
          ))}
      </Modal>

      {/* Delete confirm */}
      <Modal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete task"
        footer={
          <>
            <button className="btn-outline" onClick={() => setDeleting(null)}>
              Cancel
            </button>
            <button className="btn-primary" onClick={confirmDelete}>
              Delete
            </button>
          </>
        }
      >
        <p className="text-sm text-muted">
          Delete <strong className="text-ink">{deleting?.name}</strong>
          {deleting?.code ? ` (${deleting.code})` : ''}? This cannot be undone.
        </p>
      </Modal>

      {/* Import & backup */}
      <ImportBackupModal open={ioOpen} onClose={() => setIoOpen(false)} />
    </div>
  )
}

/** Task-code cell: a chip you can click to copy the code (shows "Copied" briefly). */
function CodeCell({ code }: { code: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  if (!code) {
    return (
      <td className="whitespace-nowrap px-3 py-3">
        <span className="font-mono text-xs text-faint">—</span>
      </td>
    )
  }

  const copy = (e: React.MouseEvent) => {
    e.stopPropagation() // don't open the row's edit modal
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 1200)
    })
  }

  return (
    <td className="whitespace-nowrap px-3 py-3">
      <button
        type="button"
        onClick={copy}
        title={copied ? 'Copied!' : 'Click to copy code'}
        className={cx(
          'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-xs transition-colors',
          copied
            ? 'border-accent-green/50 bg-green-50 text-accent-green dark:bg-green-500/15'
            : 'border-line bg-subtle text-muted hover:border-faint hover:text-ink',
        )}
      >
        {copied ? (
          <>
            <Check className="h-3 w-3" /> Copied
          </>
        ) : (
          code
        )}
      </button>
    </td>
  )
}

function Th({
  label,
  k,
  sort,
  onSort,
  align = 'left',
  className,
  hint,
}: {
  label: string
  k: SortKey
  sort: { key: SortKey; dir: 'asc' | 'desc' }
  onSort: (k: SortKey) => void
  align?: 'left' | 'right'
  /** Extra classes on the <th> — e.g. `w-full` to make a column absorb slack. */
  className?: string
  /** Hover explanation for a column whose meaning isn't obvious from its label. */
  hint?: string
}) {
  const active = sort.key === k
  return (
    <th className={cx('px-3 py-2.5 font-semibold', align === 'right' && 'text-right', className)}>
      <button
        className={cx('inline-flex items-center gap-1 hover:text-ink', active && 'text-ink')}
        onClick={() => onSort(k)}
        title={hint}
      >
        {label}
        {active ? (
          sort.dir === 'asc' ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )
        ) : (
          <ArrowDownUp className="h-3 w-3 opacity-40" />
        )}
      </button>
    </th>
  )
}

/** Page numbers to show: all when ≤7, else 1 … around-current … N. */
function pageItems(page: number, total: number): (number | 'gap')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const items: (number | 'gap')[] = [1]
  const start = Math.max(2, page - 1)
  const end = Math.min(total - 1, page + 1)
  if (start > 2) items.push('gap')
  for (let i = start; i <= end; i++) items.push(i)
  if (end < total - 1) items.push('gap')
  items.push(total)
  return items
}

function Pagination({
  page,
  pageCount,
  onPage,
}: {
  page: number
  pageCount: number
  onPage: (p: number) => void
}) {
  const go = (p: number) => onPage(Math.min(pageCount, Math.max(1, p)))
  const arrow =
    'rounded-lg border border-line p-1.5 text-muted transition hover:border-navy-300 hover:text-ink disabled:opacity-40 disabled:hover:border-line disabled:hover:text-muted'
  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => go(page - 1)} disabled={page <= 1} className={arrow} aria-label="Previous page">
        <ChevronLeft className="h-4 w-4" />
      </button>
      {pageItems(page, pageCount).map((it, i) =>
        it === 'gap' ? (
          <span key={`gap-${i}`} className="px-1 text-xs text-faint">
            …
          </span>
        ) : (
          <button
            key={it}
            type="button"
            onClick={() => go(it)}
            aria-current={it === page}
            className={cx(
              'min-w-[2rem] rounded-lg px-2 py-1.5 text-xs font-semibold transition',
              it === page
                ? 'bg-rmit-navy text-white dark:bg-navy-300'
                : 'border border-line text-muted hover:border-navy-300 hover:text-ink',
            )}
          >
            {it}
          </button>
        ),
      )}
      <button type="button" onClick={() => go(page + 1)} disabled={page >= pageCount} className={arrow} aria-label="Next page">
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  )
}
