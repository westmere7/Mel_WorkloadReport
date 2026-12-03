import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts'
import { Card, CardHeader } from './ui/Card'
import { TrendDelta } from './ui/TrendDelta'
import { PanelExpand } from './PanelExpand'
import { PanelInfo } from './PanelInfo'
import { CHART_COLORS_DARK, CHART_COLORS_LIGHT, withFallback } from '../constants'
import { assetsByType, countByMulti } from '../lib/analytics'
import { applyChartGroups, expandChartSelection } from '../lib/chartGroups'
import { effortByAssetType, formatHours } from '../lib/effort'
import { cx } from '../lib/format'
import { useScrollFade } from '../lib/useScrollFade'
import { useTheme } from '../lib/theme'
import type { AppSettings, ChartGroup, Task } from '../types'

/**
 * The dashboard's "Mix" panel, with a 3-way switch — Assets (deliverables by type),
 * Work types (tasks by work type) and Effort (hours by asset type, from the output
 * rates). The total, ONE segmented bar of rounded pills (width = share), and the items
 * listed underneath — swatch, name, value and the share large on the right — scrolling
 * when they don't fit. (v0.14.0 used a half donut with the list beside it; it replaced
 * the separate Asset mix + Work type mix donuts.)
 *
 * Grouping follows the dashboard's chart groups: Assets and Effort use the asset
 * groups + the Asset-mix Group switch, Work types the work-type groups + its own
 * switch (`groupAssetMix` / `groupWorkTypeMix` prefs). The switch and the groups
 * gear for the CURRENT view come in through `controls`.
 */

export type MixView = 'assets' | 'types' | 'effort'
const VIEWS: [MixView, string][] = [
  ['assets', 'Assets'],
  ['types', 'Work types'],
  ['effort', 'Effort'],
]
/** Past this many items the smallest fold into one grey "Other" in the LIST (it scrolls). */
const MAX_ITEMS = 16
/** The BAR shows at most this many segments (the smallest fold into "Other"), so it
 *  reads the same however many items the list shows. */
const MAX_BAR = 8

interface Item {
  name: string
  value: number
  color: string
  /** Short context line — the "what this means" for the current view. */
  detail: string
  /** True for the folded "Other (n)" — not clickable (it spans several items). */
  folded?: boolean
}

interface Built {
  items: Item[]
  total: number
  unit: string
  fmt: (v: number) => string
}

/** The items for one view (exported for the /lab/mix demos). */
export function buildMix(view: MixView, tasks: Task[], settings: AppSettings, palette: string[], assetGroups: ChartGroup[], typeGroups: ChartGroup[]): Built {
  const assetList = withFallback(settings.assetTypes)
  const typeList = withFallback(settings.types)
  // Colour follows the item (its place in the Settings list, or its group's colour),
  // never its rank — so switching year or filter never repaints anything.
  const colorFor = (row: { name: string; color?: string }, list: string[]) => {
    if (row.color) return row.color
    const i = list.indexOf(row.name)
    return i < 0 ? 'var(--chart-axis)' : palette[i % palette.length]
  }
  const pct = (v: number, total: number) => (total ? Math.round((v / total) * 100) : 0)
  const fold = (rows: Item[]): Item[] => {
    if (rows.length <= MAX_ITEMS) return rows
    const rest = rows.slice(MAX_ITEMS - 1)
    return [
      ...rows.slice(0, MAX_ITEMS - 1),
      {
        name: `Other (${rest.length})`,
        value: rest.reduce((a, r) => a + r.value, 0),
        color: 'var(--chart-axis)',
        detail: rest.map((r) => r.name).join(', '),
        folded: true,
      },
    ]
  }
  const byValue = (a: Item, b: Item) => b.value - a.value

  if (view === 'assets') {
    const rows = applyChartGroups(assetsByType(tasks, assetList), assetGroups)
    const total = rows.reduce((a, r) => a + r.value, 0)
    const items = rows
      .map((r) => {
        const members = expandChartSelection(assetGroups, r.name)
        const n = tasks.filter((t) => members.some((m) => (Number(t.assetBreakdown[m]) || 0) > 0)).length
        return { name: r.name, value: r.value, color: colorFor(r, assetList), detail: `${pct(r.value, total)}% · ${n} task${n === 1 ? '' : 's'}` }
      })
      .sort(byValue)
    return { items: fold(items), total, unit: 'assets', fmt: (v) => Math.round(v).toLocaleString() }
  }

  if (view === 'types') {
    const rows = applyChartGroups(countByMulti(tasks, 'types'), typeGroups)
    const items = rows
      .map((r) => {
        const members = expandChartSelection(typeGroups, r.name)
        const assets = tasks.filter((t) => t.types.some((ty) => members.includes(ty))).reduce((a, t) => a + (t.assetTotal || 0), 0)
        return {
          name: r.name,
          value: r.value,
          color: colorFor(r, typeList),
          detail: `${pct(r.value, tasks.length)}% of tasks · ${assets.toLocaleString()} assets`,
        }
      })
      .sort(byValue)
    // A task with several work types counts once per type — the bar is tags, not tasks.
    const tags = items.reduce((a, s) => a + s.value, 0)
    return { items: fold(items), total: tags, unit: 'work-type tags', fmt: (v) => Math.round(v).toLocaleString() }
  }

  const rates = settings.assetRates ?? {}
  const hours = applyChartGroups(effortByAssetType(tasks, rates), assetGroups)
  const counts = new Map(applyChartGroups(assetsByType(tasks, assetList), assetGroups).map((r) => [r.name, r.value]))
  const total = hours.reduce((a, r) => a + r.value, 0)
  const items = hours
    .map((r) => {
      const n = counts.get(r.name) ?? 0
      return {
        name: r.name,
        value: r.value,
        color: colorFor(r, assetList),
        detail: `${pct(r.value, total)}% · ${n ? formatHours(r.value / n) : '—'} per asset`,
      }
    })
    .sort(byValue)
  return { items: fold(items), total, unit: 'hours', fmt: (v) => formatHours(v).replace(' h', '') }
}

const SUBTITLE: Record<MixView, string> = {
  assets: 'Deliverables by type',
  types: 'Tasks by work type — a task with several types counts in each',
  effort: 'Hours by asset type, from the output rates',
}
const INFO: Record<MixView, 'assetMix' | 'workTypeMix' | 'effortMix'> = {
  assets: 'assetMix',
  types: 'workTypeMix',
  effort: 'effortMix',
}

export function MixPanel({
  tasks,
  sourceTasks,
  compare,
  settings,
  assetGroups,
  typeGroups,
  barAssetGroups,
  barTypeGroups,
  emptyMessage,
  onSelect,
  controls,
  className,
}: {
  tasks: Task[]
  /** Baseline-year tasks — only read in compare mode. */
  sourceTasks: Task[]
  compare: { on: boolean; activeYear: number; srcYear: number }
  settings: AppSettings
  /** The groups ACTIVE for each dimension (empty when that panel's Group switch is off) — the LIST. */
  assetGroups: ChartGroup[]
  typeGroups: ChartGroup[]
  /** The CONFIGURED groups, whatever the Group switch says — the BAR always uses these, so
   *  ungrouping the list never splits the bar into slivers. */
  barAssetGroups: ChartGroup[]
  barTypeGroups: ChartGroup[]
  emptyMessage?: string
  /** Click-through: the view and the item's member names (a group expands to its items). */
  onSelect: (view: MixView, members: string[]) => void
  /** The Group switch + groups gear for the current view. */
  controls: (view: MixView) => ReactNode
  className?: string
}) {
  const dark = useTheme().theme === 'dark'
  const palette = dark ? CHART_COLORS_DARK : CHART_COLORS_LIGHT
  const [view, setView] = useState<MixView>('assets')
  const [hover, setHover] = useState<string | null>(null)
  const listRef = useScrollFade<HTMLUListElement>()
  // The list's own height (it fills its cell), to pick roomy or compact rows.
  const [listH, setListH] = useState(0)
  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setListH(el.clientHeight))
    ro.observe(el)
    setListH(el.clientHeight)
    return () => ro.disconnect()
  }, [listRef])
  const data = useMemo(
    () => buildMix(view, tasks, settings, palette, assetGroups, typeGroups),
    [view, tasks, settings, palette, assetGroups, typeGroups],
  )
  const src = useMemo(
    () => (compare.on ? buildMix(view, sourceTasks, settings, palette, assetGroups, typeGroups) : null),
    [compare.on, view, sourceTasks, settings, palette, assetGroups, typeGroups],
  )
  const srcByName = useMemo(() => new Map((src?.items ?? []).map((i) => [i.name, i.value])), [src])

  const sum = data.items.reduce((a, s) => a + s.value, 0) || 1
  const rows = data.items.map((s) => ({ ...s, share: s.value / sum }))
  const groupsFor = view === 'types' ? typeGroups : assetGroups
  const barGroups = view === 'types' ? barTypeGroups : barAssetGroups

  // ── The bar: always grouped by the configured groups, at most MAX_BAR segments ──
  // Its own build (the list may be ungrouped); each segment knows its member items so
  // hover can link a segment to its rows and back.
  const toBar = (built: Built | null) => {
    if (!built) return []
    const segs = built.items.map((it) => ({
      ...it,
      members: it.folded ? [] : expandChartSelection(barGroups, it.name),
    }))
    if (segs.length <= MAX_BAR) return segs
    const rest = segs.slice(MAX_BAR - 1)
    return [
      ...segs.slice(0, MAX_BAR - 1),
      {
        name: `Other (${rest.length})`,
        value: rest.reduce((a, r) => a + r.value, 0),
        color: 'var(--chart-axis)',
        detail: rest.map((r) => r.name).join(', '),
        folded: true,
        members: rest.flatMap((r) => r.members),
      },
    ]
  }
  const barBuilt = useMemo(
    () => buildMix(view, tasks, settings, palette, barAssetGroups, barTypeGroups),
    [view, tasks, settings, palette, barAssetGroups, barTypeGroups],
  )
  const barSrcBuilt = useMemo(
    () => (compare.on ? buildMix(view, sourceTasks, settings, palette, barAssetGroups, barTypeGroups) : null),
    [compare.on, view, sourceTasks, settings, palette, barAssetGroups, barTypeGroups],
  )
  const bar = toBar(barBuilt)
  const barSum = bar.reduce((a, s) => a + s.value, 0) || 1
  const segs = bar.map((s) => ({ ...s, share: s.value / barSum }))
  const srcSegs = toBar(barSrcBuilt)
  /** Roomy rows (~34px) when they all fit in the list's height; compact ones otherwise
   *  (a long, ungrouped list, or a short panel) — and past that the list scrolls. */
  const compactList = rows.length > 8 || (listH > 0 && rows.length * 34 > listH)

  // ── Hover, linked both ways (list row ⇄ the bar segment that holds it) ──
  const rowMembers = (name: string) => expandChartSelection(groupsFor, name)
  const hoverRow = rows.find((r) => r.name === hover) ?? null
  const hoverSeg = hoverRow ? null : (segs.find((s) => s.name === hover) ?? null)
  const segHolds = (seg: { members: string[] }, rowName: string) =>
    rowMembers(rowName).some((m) => seg.members.includes(m))
  const rowOn = (r: Item) => (hoverRow ? hoverRow.name === r.name : hoverSeg ? !r.folded && segHolds(hoverSeg, r.name) : false)
  const segOn = (s: (typeof segs)[number]) =>
    hoverSeg ? hoverSeg.name === s.name : hoverRow ? !hoverRow.folded && segHolds(s, hoverRow.name) : false
  const anyHover = Boolean(hoverRow || hoverSeg)
  // Headline: the hovered row or segment, else the total.
  const active = hoverRow ?? hoverSeg
  const select = (r: Item) => {
    if (!r.folded) onSelect(view, rowMembers(r.name))
  }
  const selectSeg = (s: (typeof segs)[number]) => {
    if (s.members.length) onSelect(view, s.members)
  }

  return (
    <Card className={cx('flex min-h-0 min-w-0 flex-col gap-3', className)}>
      <CardHeader
        title="Mix"
        // One-line subtitle (it changes with the view), so switching views never
        // changes the header's height — and with it the panel's.
        className="shrink-0 [&_p]:line-clamp-1"
        subtitle={compare.on ? `${SUBTITLE[view]} — ${compare.activeYear} over ${compare.srcYear}` : SUBTITLE[view]}
        action={
          <div className="flex shrink-0 flex-nowrap items-center justify-end gap-2">
            {/* Group switch + gear first, then the view tabs. */}
            {controls(view)}
            <span className="panel-action h-4 w-px shrink-0 bg-line" aria-hidden="true" />
            {/* View tabs — same look as the Squads demand chart's dimension tabs. */}
            <div className="inline-flex items-center gap-0.5 rounded-lg bg-subtle p-0.5" role="group" aria-label="What the chart measures">
              {VIEWS.map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => {
                    setView(v)
                    setHover(null)
                  }}
                  aria-pressed={view === v}
                  className={cx(
                    'rounded-md px-2 py-0.5 text-[11px] font-semibold transition',
                    view === v ? 'bg-rmit-navy text-white dark:bg-navy-300' : 'text-muted hover:text-ink',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <PanelExpand />
            <PanelInfo panel={INFO[view]} />
          </div>
        }
      />

      {rows.length === 0 && (
        <p className="flex flex-1 items-center justify-center text-center text-sm text-muted">
          {view === 'effort' && !Object.keys(settings.assetRates ?? {}).length
            ? 'Set output rates in Settings → Timing & effort to see effort.'
            : emptyMessage ?? 'Nothing recorded in this view yet.'}
        </p>
      )}
      {/* A two-ring donut on the left — the outer ring this view's split (grouped, at
          most MAX_BAR segments), the inner ring last year's split in compare mode or a
          faint echo of the outer one otherwise — and the items listed on the right
          (scrolling when they don't fit). Kept mounted even when empty so the
          scroll-fade hook has its element from the first render. */}
      <div
        className={cx(
          // One row held to the card's height, so a long list scrolls (with its fade)
          // instead of growing the card.
          'grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]',
          rows.length === 0 && 'hidden',
        )}
      >
        {/* ⚠️ The donut is ABSOLUTELY positioned too: a chart that measures its box must
            never also size that box, or the panel only ever grows. */}
        <div className="relative h-full min-h-[170px] w-full">
          <div className="absolute inset-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              {/* Inner ring: last year (compare) or a faint echo of this view. */}
              <Pie
                data={barSrcBuilt ? srcSegs : segs}
                dataKey="value"
                nameKey="name"
                startAngle={90}
                endAngle={-270}
                innerRadius="52%"
                outerRadius="64%"
                stroke="var(--card)"
                strokeWidth={2}
                animationDuration={700}
                isAnimationActive
              >
                {(barSrcBuilt ? srcSegs : segs).map((it) => (
                  <Cell
                    key={it.name}
                    fill={it.color}
                    fillOpacity={(barSrcBuilt ? 0.55 : 0.35) * (anyHover && !segs.some((s) => s.name === it.name && segOn(s)) ? 0.4 : 1)}
                  />
                ))}
              </Pie>
              {/* Outer ring: this view's split. */}
              <Pie
                data={segs}
                dataKey="value"
                nameKey="name"
                startAngle={90}
                endAngle={-270}
                innerRadius="70%"
                outerRadius="96%"
                paddingAngle={1.5}
                cornerRadius={5}
                stroke="var(--card)"
                strokeWidth={3}
                animationDuration={900}
                onMouseEnter={(_: unknown, i: number) => setHover(segs[i]?.name ?? null)}
                onMouseLeave={() => setHover(null)}
                onClick={(_: unknown, i: number) => segs[i] && selectSeg(segs[i])}
              >
                {segs.map((s) => (
                  <Cell
                    key={s.name}
                    fill={s.color}
                    fillOpacity={anyHover && !segOn(s) ? 0.3 : 1}
                    className={cx('transition-opacity', s.members.length > 0 && 'cursor-pointer')}
                  />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          </div>
          {/* Centre: the total, or the hovered item's share. */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-xl font-bold leading-none tabular-nums text-ink">
              {active ? `${Math.round(active.share * 100)}%` : data.fmt(data.total)}
            </span>
            <span className="mt-1 max-w-[7.5rem] truncate text-center text-[10px] font-semibold uppercase tracking-wide text-muted">
              {active ? active.name : data.unit}
            </span>
          </div>
        </div>


        {/* The items, biggest first: swatch, name, the value, then the share large on the
            right (the context line is in the row's tooltip). Scrolls when it doesn't fit. */}
        {/* Fills its cell's height (self-stretch) and centres its rows when they fit
            ("safe center" — top-aligned, so fully scrollable, when they don't); the
            scroll-fade hook fades the bottom edge while there's more below. A short list
            gets roomier rows. */}
        {/* ⚠️ The list is ABSOLUTELY positioned in its cell: it takes the cell's size and
            scrolls inside it, and can never size the cell — so ungrouping (16 rows instead
            of 7) or any other data change never grows the panel. A panel's size comes from
            the layout, never from its data. */}
        <div className="relative h-full min-h-0 self-stretch">
        <ul
          ref={listRef}
          className="absolute inset-0 flex flex-col gap-0.5 overflow-y-auto pr-1 [justify-content:safe_center]"
        >
          {rows.map((r) => (
            <li
              key={r.name}
              onMouseEnter={() => setHover(r.name)}
              onMouseLeave={() => setHover(null)}
              onClick={() => select(r)}
              title={r.folded ? r.detail : `${r.detail} — click to see these tasks`}
              className={cx(
                'flex min-w-0 shrink-0 items-center rounded-md text-left transition',
                compactList ? 'gap-2.5 px-1.5 py-1 text-xs' : 'gap-3 px-2 py-1.5 text-sm',
                !r.folded && 'cursor-pointer',
                rowOn(r) ? 'bg-subtle' : cx('hover:bg-subtle', anyHover && 'opacity-40'),
              )}
            >
              <span
                className={cx('shrink-0', compactList ? 'h-2.5 w-2.5 rounded-[3px]' : 'h-3 w-3 rounded-[4px]')}
                style={{ background: r.color }}
              />
              <span className="min-w-0 flex-1 truncate text-ink">{r.name}</span>
              {src && !r.folded && (
                <TrendDelta
                  size="sm"
                  current={r.value}
                  previous={srcByName.get(r.name) ?? 0}
                  title={`${compare.srcYear}: ${src.fmt(srcByName.get(r.name) ?? 0)} → ${compare.activeYear}: ${data.fmt(r.value)}`}
                />
              )}
              <span className="shrink-0 font-semibold tabular-nums text-muted">
                {data.fmt(r.value)}
                {data.unit === 'hours' ? ' h' : ''}
              </span>
              <span className={cx('shrink-0 text-right font-semibold tabular-nums text-ink', compactList ? 'w-9' : 'w-11')}>
                {Math.round(r.share * 100)}%
              </span>
            </li>
          ))}
        </ul>
        </div>
      </div>
    </Card>
  )
}
