import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Customized,
  Legend,
  Pie,
  PieChart,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Sector,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { LineChart as LineChartIcon, Layers } from 'lucide-react'
import type { NamedCount } from '../lib/analytics'
import { STAKEHOLDER_GROUPS, stakeholderGroup } from '../lib/analytics'
import type { Squad, Task } from '../types'
import { CHART_COLORS_DARK, CHART_COLORS_LIGHT } from '../constants'
import { useTheme } from '../lib/theme'
import { TrendDelta } from './ui/TrendDelta'
import { cx } from '../lib/format'
import { useNameMarquee } from '../lib/useNameMarquee'
import { useIsPresented } from './CardPresenter'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { YearLoad } from '../lib/calendar'
import { MONTH_MID_FRAC, MONTH_START_FRAC, monthAtFrac, monthEndFrac } from '../lib/yearAxis'
import { DayHeatmap, HeatLegend, YoYLegend, type HeatCompare } from './DayHeatmap'

/** Donut ring: the dashboard size, the ceiling when a card is presented full
 *  screen, and the radii as a fraction of it (58/84 of 180, kept exactly). */
const RING = 180
const RING_MAX = 460
const RING_INNER = 58 / 180
const RING_OUTER = 84 / 180

/** True on narrow (mobile) viewports — Tailwind's `sm` breakpoint is 640px. */
function useIsMobile(): boolean {
  const query = '(max-width: 640px)'
  const [mobile, setMobile] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches,
  )
  useEffect(() => {
    const mq = window.matchMedia?.(query)
    if (!mq) return
    const on = () => setMobile(mq.matches)
    on() // resync in case the width changed between initial render and mount
    mq.addEventListener('change', on)
    // Also on plain resize — some environments don't fire matchMedia 'change'.
    window.addEventListener('resize', on)
    return () => {
      mq.removeEventListener('change', on)
      window.removeEventListener('resize', on)
    }
  }, [])
  return mobile
}

/** A comparison-mode baseline series: the source-year data + labels for both years. */
export interface CompareSeries {
  data: NamedCount[]
  /** Source-year label, e.g. "2025". */
  label: string
  /** Target-year label, e.g. "2026". */
  currentLabel: string
  /** Source-year tasks — scattered as small, non-interactive dots in compare mode. */
  tasks?: Task[]
}

/** Theme-aware categorical palette (re-renders on theme toggle). */
function useChartColors() {
  return useTheme().theme === 'dark' ? CHART_COLORS_DARK : CHART_COLORS_LIGHT
}

/**
 * Colour for a squad — by its stakeholder group (DOMESTIC / INTON / Other),
 * matching the workload dots and the demand-chart legend. Theme-aware.
 */
export function useSquadColor(): (squad: Squad) => string {
  const colors = useChartColors()
  return (squad) => colors[STAKEHOLDER_GROUPS.indexOf(stakeholderGroup(squad))] ?? colors[2]
}

const tooltipStyle = {
  borderRadius: 12,
  background: 'var(--card)',
  border: '1px solid var(--line)',
  boxShadow: '0 8px 24px rgba(0,0,84,0.18)',
  color: 'var(--ink)',
  fontSize: 12,
  padding: '8px 12px',
}

// Recharts colours item/label text from the series colour, which is undefined
// when bars are coloured via <Cell> (defaults to black → invisible on dark).
// Force both to the themed ink so tooltips stay readable in either theme.
const tooltipItemStyle = { color: 'var(--ink)' }
const tooltipLabelStyle = { color: 'var(--ink)', fontWeight: 600 }

const AXIS = { fontSize: 12, fill: 'var(--chart-axis)' }
const CURSOR = { fill: 'var(--chart-cursor)' }
/** The target-year workload line colour (RMIT red) — its peak matches it. */
const WORKLOAD_LINE = '#E61E2A'

/** Shown when there isn't enough data to render a meaningful chart. */
export function NotEnough({ message, height = 200 }: { message?: string; height?: number | string }) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line text-center"
      style={{ minHeight: height }}
    >
      <LineChartIcon className="h-6 w-6 text-faint" />
      <p className="text-sm font-semibold text-muted">Not enough data yet</p>
      <p className="max-w-[220px] text-xs text-faint">
        {message ?? 'Add more tasks to populate this chart.'}
      </p>
    </div>
  )
}

interface MixProps {
  data: NamedCount[]
  /** Keep the chart visible while a long legend scrolls within its card. */
  scrollLegend?: boolean
  height?: number
  minPoints?: number
  emptyMessage?: string
  /** Comparison baseline — legend rows get an up/down % vs this series. */
  compare?: NamedCount[]
  /** Clicking a legend row calls this with the row name (e.g. to open the filtered task list). */
  onSelect?: (name: string) => void
  /** Per-name count of relevant tasks — shown in the row's hover tooltip. */
  taskCounts?: Record<string, number>
  /** Source-year task counts (compare mode) — appended to the tooltip. */
  prevTaskCounts?: Record<string, number>
  /** Label for the source year, used in the compare tooltip. */
  sourceLabel?: string
}

/** Live size of an element, for a chart that has to fit a box on BOTH axes. */
function useContainerSize<T extends HTMLElement>(): [React.RefObject<T>, { w: number; h: number }] {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const r = el.getBoundingClientRect()
      setSize((s) => (Math.abs(s.w - r.width) < 1 && Math.abs(s.h - r.height) < 1 ? s : { w: r.width, h: r.height }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])
  return [ref, size]
}

/** Measure an element's live width for container-responsive layout — a
 *  ResizeObserver plus a window-resize fallback (the observer alone can miss
 *  viewport reflows in some engines). */
function useContainerWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setWidth(el.getBoundingClientRect().width)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])
  return [ref, width]
}

/** Shared category legend (name · value) used by both mix variants. `showShare`
 *  appends each row's % of the total. `active`/`setActive` sync hover with the
 *  chart (slice or bar segment). */
function MixLegend({
  data,
  colors,
  total,
  active,
  setActive,
  onSelect,
  taskCounts,
  prevTaskCounts,
  compare,
  sourceLabel,
  showShare,
  className,
  scrollable,
}: {
  data: NamedCount[]
  colors: string[]
  total: number
  active: number | null
  setActive: (i: number | null) => void
  onSelect?: (name: string) => void
  taskCounts?: Record<string, number>
  prevTaskCounts?: Record<string, number>
  compare?: NamedCount[]
  sourceLabel?: string
  showShare?: boolean
  /** Extra classes on the list — e.g. a width cap beside a donut. */
  className?: string
  scrollable?: boolean
}) {
  const prevByName = compare ? new Map(compare.map((d) => [d.name, d.value])) : null
  const clickable = Boolean(onSelect)
  // Category names that outgrow their half of the panel fade at the tail and
  // scroll on row hover, rather than truncating or widening the legend.
  const marqueeRef = useNameMarquee<HTMLUListElement>()
  return (
    <ul
      ref={marqueeRef}
      aria-label={scrollable ? 'Chart categories' : undefined}
      tabIndex={scrollable ? 0 : undefined}
      className={cx(
        'w-full min-w-0 space-y-1.5 sm:flex-1',
        scrollable && 'min-h-0 max-h-full flex-1 overflow-y-auto overscroll-contain px-1 py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rmit-red',
        className,
      )}
    >
      {data.map((d, i) => {
        const n = taskCounts?.[d.name]
        const p = prevTaskCounts?.[d.name]
        const tip =
          n == null
            ? undefined
            : `${n} task${n === 1 ? '' : 's'}${compare && p != null ? ` · ${p} in ${sourceLabel ?? 'source'}` : ''}`
        const share = total > 0 ? Math.round((d.value / total) * 100) : 0
        return (
          <li key={d.name}>
            <div
              className={cx(
                'marquee-host flex items-center gap-2 rounded-md -mx-1 px-1 py-0.5 transition-colors',
                scrollable ? 'text-xs' : 'text-sm',
                clickable && 'cursor-pointer',
                active === i && 'bg-subtle',
              )}
              title={tip}
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
              {...(clickable
                ? {
                    role: 'button',
                    tabIndex: 0,
                    onClick: () => onSelect!(d.name),
                    onKeyDown: (e: KeyboardEvent) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onSelect!(d.name)
                      }
                    },
                  }
                : {})}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: d.color ?? colors[i % colors.length] }}
                />
                <span className="name-marquee text-muted">
                  <span>{d.name}</span>
                </span>
                {d.isGroup && (
                  <span
                    className="shrink-0 text-faint"
                    title={`Group of ${d.groupItems?.length ?? 0}: ${(d.groupItems ?? []).join(', ')}`}
                  >
                    <Layers className="h-3 w-3" />
                  </span>
                )}
              </span>
              {/* Subtle leader line connecting the name to its value. */}
              <span aria-hidden="true" className="min-w-[0.75rem] flex-1 self-center border-b border-dotted border-line" />
              <span className="flex shrink-0 items-center gap-2">
                {prevByName && (
                  <TrendDelta
                    size="sm"
                    current={d.value}
                    previous={prevByName.get(d.name) ?? 0}
                    title={`${prevByName.get(d.name) ?? 0} → ${d.value}`}
                  />
                )}
                {showShare && <span className="text-xs text-faint">{share}%</span>}
                <span className="font-semibold text-ink">{d.value}</span>
              </span>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** Donut chart with a centered total and an external legend. */
export function DonutChart({
  data,
  scrollLegend,
  height = 240,
  minPoints = 1,
  emptyMessage,
  compare,
  onSelect,
  taskCounts,
  prevTaskCounts,
  sourceLabel,
}: MixProps) {
  const colors = useChartColors()
  // Index of the section currently hovered (via a slice or its legend row).
  const [active, setActive] = useState<number | null>(null)
  // Presenting a card full screen makes it much larger, but a fixed 180px ring
  // would just sit in the middle of the extra space — so the ring grows into it.
  const [ringBoxRef, ringBox] = useContainerSize<HTMLDivElement>()
  const presented = useIsPresented(ringBoxRef)
  const ring =
    presented && ringBox.w > 0 && ringBox.h > 0
      ? Math.max(RING, Math.min(ringBox.w - 24, ringBox.h - 24, RING_MAX))
      : RING
  const total = data.reduce((a, b) => a + b.value, 0)
  if (total === 0 || data.length < minPoints) return <NotEnough message={emptyMessage} height={height} />

  return (
    <div className={cx('flex items-center gap-4', scrollLegend ? 'h-full min-h-0 flex-row' : 'flex-col sm:flex-row')}>
      {/* The ring is shrink-0 inside a flexible, centring column: long category
          names used to squeeze the donut, because the legend's intrinsic width
          won and the ring was the only thing that could give. */}
      <div
        ref={ringBoxRef}
        // ⚠️ `self-stretch` when presented: the parent row is `items-center`, so this
        // column otherwise hugs its content — its measured height IS the ring's, and
        // the ring could never grow past the size it already had.
        className={cx(
          'flex items-center justify-center',
          presented && 'self-stretch',
          scrollLegend ? 'w-auto flex-1' : 'w-full sm:w-auto sm:flex-1',
        )}
      >
        <div className="relative shrink-0" style={{ width: ring, height: presented ? ring : height }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius={ring * RING_INNER}
              outerRadius={ring * RING_OUTER}
              paddingAngle={2}
              stroke="none"
              activeIndex={active ?? undefined}
              activeShape={(props: any) => (
                <Sector
                  cx={props.cx}
                  cy={props.cy}
                  innerRadius={props.innerRadius}
                  outerRadius={props.outerRadius + ring * 0.033}
                  startAngle={props.startAngle}
                  endAngle={props.endAngle}
                  fill={props.fill}
                />
              )}
              onMouseEnter={(_, i) => setActive(i)}
              onMouseLeave={() => setActive(null)}
            >
              {data.map((d, i) => (
                <Cell
                  key={i}
                  fill={d.color ?? colors[i % colors.length]}
                  fillOpacity={active == null || active === i ? 1 : 0.35}
                />
              ))}
            </Pie>
            <Tooltip
              contentStyle={tooltipStyle}
              itemStyle={tooltipItemStyle}
              labelStyle={tooltipLabelStyle}
            />
          </PieChart>
        </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            {/* The centre label tracks the ring so a grown donut isn't captioned in
                the same small type it had at 180px. */}
            <span className="font-bold text-ink" style={{ fontSize: ring * 0.155 }}>
              {total}
            </span>
            <span className="uppercase tracking-wide text-muted" style={{ fontSize: Math.max(11, ring * 0.058) }}>
              total
            </span>
          </div>
        </div>
      </div>
      <MixLegend
        data={data}
        colors={colors}
        total={total}
        active={active}
        setActive={setActive}
        onSelect={onSelect}
        taskCounts={taskCounts}
        prevTaskCounts={prevTaskCounts}
        compare={compare}
        sourceLabel={sourceLabel}
        // Half the panel at most — beyond that the names are eating the chart.
        className={scrollLegend ? 'max-w-[50%]' : 'sm:max-w-[50%]'}
        scrollable={scrollLegend}
      />
    </div>
  )
}

/**
 * A single 100%-stacked horizontal bar + a ranked legend below it — the compact,
 * width-friendly counterpart to the donut for the same part-to-whole data. The
 * bar (full width) never truncates, and the legend stacks vertically so long
 * category names get the whole row.
 */
export function StackedShareBar({
  data,
  scrollLegend,
  minPoints = 1,
  emptyMessage,
  compare,
  onSelect,
  taskCounts,
  prevTaskCounts,
  sourceLabel,
}: MixProps) {
  const colors = useChartColors()
  const [active, setActive] = useState<number | null>(null)
  const total = data.reduce((a, b) => a + b.value, 0)
  if (total === 0 || data.length < minPoints) return <NotEnough message={emptyMessage} height={160} />
  const clickable = Boolean(onSelect)

  return (
    <div className={scrollLegend ? 'flex h-full min-h-0 flex-col gap-3' : 'space-y-3'}>
      <div className="flex shrink-0 items-center justify-between">
        <span className="text-2xl font-bold text-ink">{total}</span>
        <span className="text-[11px] uppercase tracking-wide text-muted">total</span>
      </div>
      {/* The 100% stacked bar — segments in ranked order, coloured per category. */}
      <div className="flex h-4 w-full shrink-0 overflow-hidden rounded-full ring-1 ring-line">
        {data.map((d, i) => (
          <div
            key={d.name}
            className={cx('h-full transition-opacity', clickable && 'cursor-pointer')}
            style={{
              width: `${(d.value / total) * 100}%`,
              background: d.color ?? colors[i % colors.length],
              opacity: active == null || active === i ? 1 : 0.35,
            }}
            title={`${d.name}: ${d.value} (${Math.round((d.value / total) * 100)}%)`}
            onMouseEnter={() => setActive(i)}
            onMouseLeave={() => setActive(null)}
            {...(clickable ? { role: 'button', onClick: () => onSelect!(d.name) } : {})}
          />
        ))}
      </div>
      <MixLegend
        data={data}
        colors={colors}
        total={total}
        active={active}
        setActive={setActive}
        onSelect={onSelect}
        taskCounts={taskCounts}
        prevTaskCounts={prevTaskCounts}
        compare={compare}
        sourceLabel={sourceLabel}
        showShare
        scrollable={scrollLegend}
      />
    </div>
  )
}

/**
 * Responsive mix chart: the donut when the panel is wide enough for the ring +
 * side-by-side legend, otherwise a 100%-stacked bar (which reads fine in a
 * narrow column instead of truncating the legend).
 */
export function MixChart(props: MixProps) {
  const [ref, width] = useContainerWidth<HTMLDivElement>()
  // Donut needs ~180 (ring) + gap + a readable legend; below that the bar wins.
  const narrow = width > 0 && width < 380
  return (
    <div ref={ref} className={props.scrollLegend ? 'min-h-0 flex-1' : undefined}>
      {narrow ? <StackedShareBar {...props} /> : <DonutChart {...props} />}
    </div>
  )
}

/**
 * A ranked list of proportional bars — a lighter, axis-free alternative to the
 * recharts bar charts. Each row is a single line: label, a filled track, then the
 * value, so the list stays compact.
 *
 * `compare` only affects comparison mode; the single-year layout is untouched.
 * There each row shows a % trend delta before the value (mirroring the donut
 * legend), and a tall source-year marker on the track — sized on the same axis
 * as the bar, so when the target year is higher the marker sits inside the bar
 * yet still pokes above/below it to stay visible.
 */
export function RankedBars({
  data,
  minPoints = 2,
  emptyMessage,
  onSelect,
  compare,
  sourceLabel,
}: {
  data: NamedCount[]
  minPoints?: number
  emptyMessage?: string
  /** Clicking a row calls this with the row name (e.g. to open the filtered task list). */
  onSelect?: (name: string) => void
  /** Comparison baseline — rows gain a source-year bar marker + a % trend delta. */
  compare?: NamedCount[]
  /** Label for the source year, used in the marker/delta tooltips. */
  sourceLabel?: string
}) {
  const colors = useChartColors()
  if (data.length < minPoints) return <NotEnough message={emptyMessage} height={180} />
  const prevByName = compare ? new Map(compare.map((d) => [d.name, d.value])) : null
  // Shared scale so the target-year bar and the source-year marker line up. In
  // single-year mode this collapses to the largest value (the original behaviour).
  const max =
    Math.max(
      data.reduce((m, d) => Math.max(m, d.value), 0),
      compare ? compare.reduce((m, d) => Math.max(m, d.value), 0) : 0,
    ) || 1
  const clickable = Boolean(onSelect)
  return (
    // gap-1 rather than gap-2: with each row's own py-0.5 the bars still sit 8px
    // apart, but a full squad list reads as one block instead of a sparse column.
    <div className="flex flex-col gap-1">
      {data.map((d, i) => {
        const color = colors[i % colors.length]
        const prev = prevByName?.get(d.name) ?? 0
        return (
          <div
            key={d.name}
            className={cx(
              'flex items-center gap-2.5 rounded-md -mx-1 px-1 py-0.5 text-xs transition-colors',
              clickable && 'cursor-pointer hover:bg-subtle',
            )}
            title={clickable ? `View tasks in ${d.name}` : undefined}
            {...(clickable
              ? {
                  role: 'button',
                  tabIndex: 0,
                  onClick: () => onSelect!(d.name),
                  onKeyDown: (e: KeyboardEvent) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSelect!(d.name)
                    }
                  },
                }
              : {})}
          >
            <span className="w-28 shrink-0 truncate text-ink" title={d.name}>
              {d.name}
            </span>
            {compare ? (
              // No `overflow-hidden` here so the taller source-year marker can poke
              // above and below the track when it sits inside the target-year bar.
              <div className="relative h-2.5 flex-1 rounded-full bg-subtle">
                <div
                  className="absolute inset-y-0 left-0 rounded-full transition-[width]"
                  style={{ width: `${(d.value / max) * 100}%`, background: color }}
                />
                {prev > 0 && (
                  <span
                    className="absolute top-1/2 h-4 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
                    style={{ left: `${(prev / max) * 100}%`, background: 'var(--chart-axis-strong)' }}
                    title={`${sourceLabel ?? 'source'}: ${prev}`}
                  />
                )}
              </div>
            ) : (
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-subtle">
                <div
                  className="h-full rounded-full transition-[width]"
                  style={{ width: `${(d.value / max) * 100}%`, background: color }}
                />
              </div>
            )}
            {compare ? (
              <span className="flex shrink-0 items-center justify-end gap-1.5 tabular-nums">
                <TrendDelta size="sm" current={d.value} previous={prev} title={`${prev} → ${d.value}`} />
                <span className="w-9 text-right font-semibold text-muted">{d.value}</span>
              </span>
            ) : (
              <span className="w-7 shrink-0 text-right font-semibold tabular-nums text-muted">{d.value}</span>
            )}
          </div>
        )
      })}
    </div>
  )
}

/**
 * One squad against everyone else — the by-squad panels' squad-view layout. Two
 * rows, each a big figure + its share of the total over a thick bar, spread to fill
 * the card's height. Bars are measured against the TOTAL (squad + rest), so the two
 * always sum to the full track, unlike RankedBars' largest-row scale.
 *
 * `compare` adds a % trend delta per row and a tick at the source year's share.
 */
export function SquadVsRest({
  data,
  colors,
  emptyMessage,
  onSelect,
  compare,
  sourceLabel,
}: {
  /** Exactly the squad row then the rest row (see the dashboard's `vsRest`). */
  data: NamedCount[]
  /** Bar colour per row, same order as `data`. */
  colors: string[]
  /** Shown instead when nobody has any work in scope. */
  emptyMessage?: string
  onSelect?: (name: string) => void
  compare?: NamedCount[]
  sourceLabel?: string
}) {
  const total = data.reduce((a, d) => a + d.value, 0)
  if (!total) return <NotEnough message={emptyMessage} height={120} />
  const prevByName = compare ? new Map(compare.map((d) => [d.name, d.value])) : null
  const prevTotal = compare ? compare.reduce((a, d) => a + d.value, 0) : 0
  const pct = (v: number, of: number) => (of ? Math.round((v / of) * 100) : 0)
  return (
    <div className="flex flex-1 flex-col justify-around gap-3">
      {data.map((d, i) => {
        const prev = prevByName?.get(d.name) ?? 0
        const share = total ? (d.value / total) * 100 : 0
        const prevShare = prevTotal ? (prev / prevTotal) * 100 : 0
        return (
          <div
            key={d.name}
            className={cx('-mx-1.5 rounded-lg px-1.5 py-1 transition-colors', onSelect && 'cursor-pointer hover:bg-subtle')}
            title={onSelect ? `View tasks in ${d.name}` : undefined}
            {...(onSelect
              ? {
                  role: 'button',
                  tabIndex: 0,
                  onClick: () => onSelect(d.name),
                  onKeyDown: (e: KeyboardEvent) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSelect(d.name)
                    }
                  },
                }
              : {})}
          >
            {/* One line per row — label · bar · figure — so the stacked cards stay short. */}
            <div className="flex items-center gap-3">
            <span className="w-28 shrink-0 truncate text-sm font-semibold text-ink" title={d.name}>
              {d.name}
            </span>
            <div className="relative h-5 min-w-0 flex-1 rounded-full bg-subtle">
              <div
                className="absolute inset-y-0 left-0 rounded-full transition-[width]"
                style={{ width: `${share}%`, background: colors[i] }}
              />
              {compare && prev > 0 && (
                <span
                  className="absolute top-1/2 h-7 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
                  style={{ left: `${prevShare}%`, background: 'var(--chart-axis-strong)' }}
                  title={`${sourceLabel ?? 'source'}: ${prev.toLocaleString()} (${pct(prev, prevTotal)}%)`}
                />
              )}
            </div>
            <span className="flex shrink-0 items-baseline justify-end gap-1.5">
              {compare && (
                <TrendDelta size="sm" current={d.value} previous={prev} title={`${prev} → ${d.value}`} />
              )}
              <span className="min-w-[3.5rem] text-right text-xl font-bold tabular-nums leading-none text-ink">
                {d.value.toLocaleString()}
              </span>
              <span className="w-9 text-right text-xs font-semibold tabular-nums text-muted">{pct(d.value, total)}%</span>
            </span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** A category label broken into lines of ~12 characters (WrappedTick's rule). */
function wrapLabel(label: string): string[] {
  const lines: string[] = []
  let cur = ''
  for (const w of label.split(' ')) {
    const next = cur ? `${cur} ${w}` : w
    if (next.length > 12 && cur) {
      lines.push(cur)
      cur = w
    } else {
      cur = next
    }
  }
  if (cur) lines.push(cur)
  return lines
}

/** X-axis height that fits the tallest wrapped label — no more, so a chart whose
 *  labels take one or two lines doesn't leave an empty band under them. */
function wrappedAxisHeight(names: string[]): number {
  const lines = Math.max(1, ...names.map((n) => wrapLabel(n).length))
  return 8 + lines * 12
}

/** Y-axis width that fits the longest tick label ("1200" needs more than 28px). */
function yAxisWidthFor(max: number): number {
  return Math.max(24, 10 + String(Math.ceil(max * 1.1)).length * 7)
}

/** Horizontal category-axis tick that wraps long labels onto multiple lines. */
function WrappedTick(props: {
  x?: number
  y?: number
  payload?: { value?: string | number }
  /** Chart-group name → member items. Matching labels get the stack icon + tooltip. */
  groups?: Record<string, string[]>
}) {
  const { x = 0, y = 0, payload, groups } = props
  const label = String(payload?.value ?? '')
  const lines = wrapLabel(label)
  const members = groups?.[label]
  // Icon sits centred just under the last label line (11px font: ~8px to the
  // first baseline, ~11.5px per extra line).
  const iconY = y + 8 + (lines.length - 1) * 11.5 + 3
  return (
    <>
      <text x={x} y={y} textAnchor="middle" fontSize={11} fill="var(--chart-axis)">
        {lines.map((line, i) => (
          <tspan key={i} x={x} dy={i === 0 ? '0.72em' : '1.05em'}>
            {line}
          </tspan>
        ))}
      </text>
      {members && (
        <g>
          <title>{`Group of ${members.length}: ${members.join(', ')}`}</title>
          <Layers x={x - 6} y={iconY} width={12} height={12} stroke="var(--chart-axis)" strokeWidth={2} />
        </g>
      )}
    </>
  )
}

/**
 * Vertical bar chart — good for campaigns / sizes. Long labels wrap onto multiple lines.
 * With `compare`, each category splits into two half-columns — source year (faded)
 * left of target year — and categories missing from either year are hidden.
 */
export function VBarChart({
  data,
  height = 260,
  minPoints = 2,
  emptyMessage,
  colors,
  compare,
  onSelect,
}: {
  data: NamedCount[]
  height?: number | string
  minPoints?: number
  emptyMessage?: string
  colors?: string[]
  compare?: CompareSeries
  /** Clicking a bar calls this with the category name (e.g. to open the filtered task list). */
  onSelect?: (name: string) => void
}) {
  const themed = useChartColors()
  const palette = colors ?? themed
  const barClick = onSelect
    ? (d: { name?: string; payload?: { name?: string } }) => onSelect(String(d?.name ?? d?.payload?.name ?? ''))
    : undefined
  const barCursor = onSelect ? 'cursor-pointer' : undefined

  if (compare) {
    const prev = new Map(compare.data.map((d) => [d.name, d.value]))
    // Only categories that exist (non-zero) in BOTH years are comparable.
    const rows = data
      .filter((d) => d.value > 0 && (prev.get(d.name) ?? 0) > 0)
      .map((d) => ({ name: d.name, value: d.value, prev: prev.get(d.name) as number }))
    if (rows.length < minPoints) return <NotEnough message={emptyMessage} height={height} />
    return (
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={rows} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
          <XAxis
            dataKey="name"
            tick={<WrappedTick />}
            axisLine={false}
            tickLine={false}
            interval={0}
            height={wrappedAxisHeight(rows.map((r) => r.name))}
          />
          <YAxis allowDecimals={false} tick={AXIS} axisLine={false} tickLine={false} width={yAxisWidthFor(Math.max(0, ...rows.flatMap((r) => [r.value, r.prev])))} />
          <Tooltip
            cursor={CURSOR}
            contentStyle={tooltipStyle}
            itemStyle={tooltipItemStyle}
            labelStyle={tooltipLabelStyle}
          />
          <Bar
            dataKey="prev"
            name={compare.label}
            radius={[4, 4, 0, 0]}
            maxBarSize={32}
            fillOpacity={0.45}
            onClick={barClick}
            className={barCursor}
          >
            {rows.map((_, i) => (
              <Cell key={i} fill={palette[i % palette.length]} />
            ))}
          </Bar>
          <Bar
            dataKey="value"
            name={compare.currentLabel}
            radius={[4, 4, 0, 0]}
            maxBarSize={32}
            onClick={barClick}
            className={barCursor}
          >
            {rows.map((_, i) => (
              <Cell key={i} fill={palette[i % palette.length]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    )
  }

  if (data.length < minPoints) return <NotEnough message={emptyMessage} height={height} />
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
        <XAxis
          dataKey="name"
          tick={<WrappedTick />}
          axisLine={false}
          tickLine={false}
          interval={0}
          height={wrappedAxisHeight(data.map((d) => d.name))}
        />
        <YAxis allowDecimals={false} tick={AXIS} axisLine={false} tickLine={false} width={yAxisWidthFor(Math.max(0, ...data.map((d) => d.value)))} />
        <Tooltip
          cursor={CURSOR}
          contentStyle={tooltipStyle}
          itemStyle={tooltipItemStyle}
          labelStyle={tooltipLabelStyle}
        />
        <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={64} onClick={barClick} className={barCursor}>
          {data.map((_, i) => (
            <Cell key={i} fill={palette[i % palette.length]} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

/**
 * 100%-stacked bar chart. Each row is stacked across `keys`, normalised so every
 * bar fills the height. Colours come from the themed palette via `paletteIndices`.
 */
export function StackedBarChart({
  data,
  keys,
  paletteIndices,
  height = 300,
  minPoints = 1,
  emptyMessage,
  compare,
  onSelect,
  hideLegend,
  colors,
  keyLabels,
  showShare,
}: {
  // Rows may carry extra chart-group metadata (color/isGroup/groupItems) beyond
  // the numeric stack keys — tolerate those value types.
  data: Array<Record<string, string | number | boolean | string[] | undefined>>
  keys: string[]
  paletteIndices?: number[]
  height?: number | string
  minPoints?: number
  emptyMessage?: string
  /** Hide the built-in bottom legend (e.g. when rendering it in a card header). */
  hideLegend?: boolean
  /** Explicit colour per key (any CSS colour, incl. `var(--…)`) — overrides `paletteIndices`. */
  colors?: string[]
  /** Display name per key, for the tooltip/legend — lets `keys` stay fixed, path-safe ids. */
  keyLabels?: Record<string, string>
  /** Tooltip shows each segment as "n of total (p%)" of its own column. */
  showShare?: boolean
  /** Clicking a segment calls this with the category (x-axis) name and the stacked key (group). */
  onSelect?: (category: string, group: string) => void
  /** Comparison baseline rows (same key shape) — splits each column into two
      half-columns, source year (faded) beside target year; categories missing
      from either year are hidden. */
  compare?: {
    data: Array<Record<string, string | number | boolean | string[] | undefined>>
    label: string
    currentLabel: string
  }
}) {
  const themed = useChartColors()
  const colorAt = (i: number) => colors?.[i] ?? themed[(paletteIndices?.[i] ?? i) % themed.length]
  const labelOf = (k: string) => keyLabels?.[k] ?? k

  // In compare mode, inner-join rows on name and stash the baseline under prev_* keys.
  let rows = data
  if (compare) {
    const src = new Map(compare.data.map((r) => [String(r.name), r]))
    rows = data
      .filter((r) => src.has(String(r.name)))
      .map((r) => {
        const s = src.get(String(r.name))!
        const merged: Record<string, string | number> = { name: String(r.name) }
        for (const k of keys) {
          merged[k] = Number(r[k]) || 0
          merged[`prev_${k}`] = Number(s[k]) || 0
        }
        return merged
      })
  }
  if (rows.length < minPoints) return <NotEnough message={emptyMessage} height={height} />

  // Chart-group rows (merged by applyChartGroups) → axis labels get the stack icon.
  // Read from `data`, since compare mode rebuilds `rows` without the metadata.
  const axisGroups: Record<string, string[]> = {}
  for (const r of data) {
    if (r.isGroup) axisGroups[String(r.name)] = Array.isArray(r.groupItems) ? r.groupItems : []
  }
  const hasAxisGroups = Object.keys(axisGroups).length > 0

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} stackOffset="expand" margin={{ left: 0, right: 8, top: 8, bottom: 4 }}>
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis
          dataKey="name"
          tick={<WrappedTick groups={axisGroups} />}
          axisLine={false}
          tickLine={false}
          interval={0}
          // Extra room for the group icon rendered under grouped labels.
          height={hasAxisGroups ? 66 : 52}
        />
        <YAxis
          tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
          tick={AXIS}
          axisLine={false}
          tickLine={false}
          width={40}
        />
        <Tooltip
          cursor={CURSOR}
          contentStyle={tooltipStyle}
          itemStyle={tooltipItemStyle}
          labelStyle={tooltipLabelStyle}
          formatter={
            showShare
              ? (value: number, name: string, item: { dataKey?: unknown; payload?: Record<string, unknown> }) => {
                  // A segment's share of ITS column — source-year (prev_*) segments
                  // are measured against the source-year column.
                  const prefix = String(item.dataKey ?? '').startsWith('prev_') ? 'prev_' : ''
                  const total = keys.reduce((a, k) => a + (Number(item.payload?.[prefix + k]) || 0), 0)
                  const pct = total ? Math.round((Number(value) / total) * 100) : 0
                  return [`${Number(value).toLocaleString()} of ${total.toLocaleString()} (${pct}%)`, name]
                }
              : undefined
          }
        />
        {!hideLegend && (
          <Legend
            wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
            iconType="circle"
            // In compare mode both years share the same key colours — collapse the
            // legend to one entry per key instead of listing each year twice.
            payload={
              compare
                ? keys.map((k, i) => ({ value: labelOf(k), type: 'circle' as const, color: colorAt(i), id: k }))
                : undefined
            }
          />
        )}
        {/* Source-year half-columns (faded, left) — labelled per-key in the tooltip only. */}
        {compare &&
          keys.map((k, i) => (
            <Bar
              key={`prev_${k}`}
              dataKey={`prev_${k}`}
              name={`${labelOf(k)} (${compare.label})`}
              stackId="prev"
              fill={colorAt(i)}
              fillOpacity={0.45}
              legendType="none"
              maxBarSize={40}
            />
          ))}
        {keys.map((k, i) => (
          <Bar
            key={k}
            dataKey={k}
            name={compare ? `${labelOf(k)} (${compare.currentLabel})` : labelOf(k)}
            stackId={compare ? 'cur' : 'stack'}
            fill={colorAt(i)}
            maxBarSize={compare ? 40 : 64}
            onClick={
              onSelect
                ? (d: { name?: string; payload?: { name?: string } }) =>
                    onSelect(String(d?.name ?? d?.payload?.name ?? ''), k)
                : undefined
            }
            className={onSelect ? 'cursor-pointer' : undefined}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}

/**
 * Standalone legend for StackedBarChart — colours match the chart's themed
 * palette. Render it outside the plot (e.g. a card header) to save the vertical
 * space the built-in bottom legend would take.
 */
export function StackedLegend({
  keys,
  paletteIndices,
  colors,
  keyLabels,
  center,
}: {
  keys: string[]
  paletteIndices?: number[]
  /** Explicit colour per key — overrides `paletteIndices` (match the chart's `colors`). */
  colors?: string[]
  /** Display name per key (match the chart's `keyLabels`). */
  keyLabels?: Record<string, string>
  /** Centre the row — for a legend sitting under the chart instead of in the header. */
  center?: boolean
}) {
  const themed = useChartColors()
  const colorAt = (i: number) => colors?.[i] ?? themed[(paletteIndices?.[i] ?? i) % themed.length]
  return (
    <div
      className={cx(
        'flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-muted',
        center ? 'justify-center' : 'justify-end',
      )}
    >
      {keys.map((k, i) => (
        <span key={k} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: colorAt(i) }} />
          {keyLabels?.[k] ?? k}
        </span>
      ))}
    </div>
  )
}

/**
 * "Peak" caption drawn above a peak dot. Anchors inward at the line's ends
 * (leftmost month → text extends right, rightmost → extends left) so it never
 * clips off the chart edge. Handles either recharts viewBox shape.
 */
function PeakLabel(props: { viewBox?: any; color?: string; align?: 'start' | 'middle' | 'end' }) {
  const { viewBox, color, align = 'middle' } = props
  if (!viewBox) return null
  const cx = viewBox.cx != null ? viewBox.cx : (viewBox.x ?? 0) + (viewBox.width ?? 0) / 2
  const dotTop = viewBox.cy != null ? viewBox.cy - (viewBox.r ?? 5) : (viewBox.y ?? 0)
  return (
    <text x={cx} y={dotTop - 6} textAnchor={align} fontSize={11} fontWeight={700} fill={color}>
      Peak
    </text>
  )
}

/**
 * A "nice" y-axis for a [0, peak] range: rounds the top up to a round tick just
 * above the peak (peak ~310 → top 400) so gridlines stay uniformly spaced and
 * the peak sits comfortably below the top edge — no stray line pinned to the
 * exact peak. Returns the domain top and the full set of uniform ticks.
 */
function niceScale(peak: number): { top: number; ticks: number[] } {
  if (peak <= 0) return { top: 1, ticks: [0] }
  const rough = peak / 5
  const mag = Math.pow(10, Math.floor(Math.log10(rough)))
  const norm = rough / mag
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag
  let top = Math.ceil(peak / step) * step
  if (top <= peak) top += step // keep the peak strictly below the top gridline
  const ticks: number[] = []
  for (let v = 0; v <= top + step * 1e-6; v += step) ticks.push(v)
  return { top, ticks }
}

const DOT_R = 2.5 // task-dot radius in px (single-year mode)
const DOT_R_HOT = 5 // hovered task-dot radius
const DOT_R_COMPARE = 2.25 // smaller radius for the two overlaid year sets in compare mode
const COL_STAGGER_MS = 700 // total left→right entry-animation spread
const CYCLE_R = 44 // px radius of the Shift+wheel "cycle through nearby dots" pool
// The pointer has to be this close (px) to a dot to hover it; anywhere further away
// it hovers the MONTH under it instead, so the month can be read and clicked too.
const DOT_HIT_R = 10

/**
 * One dot per task, scattered under the workload line: x = the task's true
 * day-of-year, y = its asset count on the SAME y-axis as the line (a 300-asset
 * task sits at 300). Because height tracks the asset count, several tasks that
 * start on the same day still separate vertically instead of stacking into a
 * single bar. Each dot's fill comes from `colorFor` (by squad's stakeholder
 * group). Rendered via <Customized>,
 * which injects the plot `offset`; a transparent hit layer snaps a dashed
 * cursor + highlight to the nearest dot (2D, so stacked dots stay targetable).
 */
function TaskDotsLayer({
  offset,
  tasks = [],
  maxVal = 0,
  colorFor,
  hoveredId,
  onHover,
  onPick,
  onHoverMonth,
  onPickMonth,
  animKey = '',
  radius = DOT_R,
  interactive = true,
  xScaleMax = 1,
  taskValue = (t: Task) => t.assetTotal || 0,
}: {
  offset?: { left: number; top: number; width: number; height: number }
  tasks?: Task[]
  maxVal?: number
  /** The month under the pointer (0–11), or null on leave. `away` is true when no
   *  dot is close enough to hover — the chart then shows the month's tooltip; when
   *  a dot IS hovered its month is reported with `away` false (band only). */
  onHoverMonth?: (month: number | null, away: boolean) => void
  /** Click away from any dot: the month under the pointer. */
  onPickMonth?: (month: number) => void
  /** A task's value on the shared y-axis. Defaults to its asset count; the
   *  dashboard swaps in effort hours so the dots stay on the line's scale. */
  taskValue?: (task: Task) => number
  /** Fill colour for a task's dot (by squad, or by year in compare mode). */
  colorFor: (task: Task) => string
  hoveredId?: string | null
  onHover?: (task: Task | null) => void
  onPick?: (task: Task) => void
  /** Dataset signature — changing it remounts the dots so the L→R pop replays. */
  animKey?: string
  /** Dot radius in px. Compare mode uses a smaller value so the two years overlap cleanly. */
  radius?: number
  /** When false, dots are display-only: no hover highlight, cursor, or click hit-layer. */
  interactive?: boolean
  /** Upper bound of the x-fraction axis (matches the chart's domain). Dots remap
      their day-of-year fraction onto [0, xScaleMax] → full plot width. */
  xScaleMax?: number
}) {
  // Hooks must run before the early return below.
  const hitRef = useRef<SVGRectElement>(null)
  const ptrRef = useRef<{ x: number; y: number } | null>(null)
  // Latest render values for the native wheel listener (kept in a ref so the
  // listener is attached once instead of on every render).
  const liveRef = useRef<{
    candidatesAt: (x: number, y: number, box: DOMRect) => { t: Task }[]
    hoveredId: string | null | undefined
    onHover?: (task: Task | null) => void
  }>({ candidatesAt: () => [], hoveredId: null, onHover: undefined })

  // Shift + wheel steps through the dots under the pointer — the only way to reach
  // ones hidden beneath others. Plain wheel is left alone so the page still
  // scrolls (non-passive listener because we preventDefault only when cycling).
  useEffect(() => {
    const el = hitRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.shiftKey) return // plain scroll belongs to the page
      const p = ptrRef.current ?? { x: e.clientX, y: e.clientY }
      const cands = liveRef.current.candidatesAt(p.x, p.y, el.getBoundingClientRect())
      if (cands.length < 2) return // nothing to disambiguate — let the page scroll
      e.preventDefault()
      const dir = e.deltaY > 0 || e.deltaX > 0 ? 1 : -1
      const cur = cands.findIndex((c) => c.t.id === liveRef.current.hoveredId)
      const next = cands[(((cur < 0 ? 0 : cur + dir) % cands.length) + cands.length) % cands.length]
      if (next) liveRef.current.onHover?.(next.t)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [interactive])

  // No early-out on an empty task list: the hit layer still serves month hover/click.
  if (!offset || maxVal <= 0) return null
  const { left, top, width, height: plotH } = offset
  const minX = left + radius
  const maxX = left + width - radius
  // Each dot sits at its true day-of-year x (clamped to the plot edges) and a
  // y set by its asset count. Positions scale with the plot, so dots stay
  // aligned with the line and month ticks at any width. Sorted L→R for a tidy
  // staggered entry.
  const placed = tasks
    .map((t) => {
      const [y, mo, day] = (t.startDate as string).split('-').map(Number)
      if (!y || !mo) return null
      const doy = new Date(y, mo - 1, day || 1).getTime() - new Date(y, 0, 1).getTime()
      // Remap the raw day-of-year fraction onto the (possibly zoomed) [0, xScaleMax] axis.
      const frac = Math.min(1, Math.max(0, doy / 86400000 / 366) / xScaleMax)
      const val = taskValue(t)
      const cx = Math.max(minX, Math.min(maxX, left + frac * width))
      const cy = top + plotH - (val / maxVal) * plotH
      return { t, cx, cy, color: colorFor(t) }
    })
    .filter((c): c is { t: Task; cx: number; cy: number; color: string } => c !== null)
    .sort((a, b) => a.cx - b.cx)
  const hovered = placed.find((c) => c.t.id === hoveredId) ?? null

  /**
   * Pointer (client px) → chart user-space coordinates.
   *
   * ⚠️ `box` is the hit rect's CLIENT rect, so its size is in VISUAL pixels, while
   * `left/top/width/plotH` and every dot's `cx/cy` are in the chart's own user
   * space. Those are the same thing at 1:1 — but not when an ancestor is scaled.
   * Presenting a card full screen lays it out at a logical width and scales it up
   * with a transform (see lib/present.ts), which made every hit test miss by the
   * scale factor, increasingly so away from the rect's top-left corner (~200px at
   * the right-hand edge, so the wrong task was reported under the pointer).
   * Deriving the ratio from the rect itself is exact at any scale and a no-op at 1:1.
   */
  const toUser = (clientX: number, clientY: number, box: DOMRect) => {
    const sx = width > 0 && box.width > 0 ? box.width / width : 1
    const sy = plotH > 0 && box.height > 0 ? box.height / plotH : 1
    return { mx: left + (clientX - box.left) / sx, my: top + (clientY - box.top) / sy }
  }

  // Nearest dot by 2D distance so same-day dots (which differ only in y) can
  // each be picked out with the pointer — but only within DOT_HIT_R; further away
  // the pointer is on the month, not a dot.
  const nearest = (clientX: number, clientY: number, box: DOMRect) => {
    const { mx, my } = toUser(clientX, clientY, box)
    let best: (typeof placed)[number] | null = null
    let bestD = DOT_HIT_R * DOT_HIT_R
    for (const c of placed) {
      const d = (c.cx - mx) ** 2 + (c.cy - my) ** 2
      if (d <= bestD) {
        bestD = d
        best = c
      }
    }
    return best
  }
  /** Month (0–11) under a pointer position. */
  const monthAt = (clientX: number, clientY: number, box: DOMRect) => {
    const { mx } = toUser(clientX, clientY, box)
    return monthAtFrac(Math.max(0, Math.min(1, (mx - left) / Math.max(1, width))) * xScaleMax)
  }
  const monthOfTask = (t: Task) => Number((t.startDate as string).slice(5, 7)) - 1

  // Every dot within CYCLE_R of the pointer, nearest first — the pool Shift+wheel
  // steps through so dots buried under others are still reachable.
  const candidatesAt = (clientX: number, clientY: number, box: DOMRect) => {
    const { mx, my } = toUser(clientX, clientY, box)
    const R2 = CYCLE_R * CYCLE_R
    return placed
      .map((c) => ({ c, d: (c.cx - mx) ** 2 + (c.cy - my) ** 2 }))
      .filter((x) => x.d <= R2)
      .sort((a, b) => a.d - b.d)
      .map((x) => x.c)
  }
  // Keep the wheel listener reading this render's data.
  liveRef.current = { candidatesAt, hoveredId, onHover }

  return (
    <g>
      {placed.map(({ t, cx, cy, color }) => {
        const delay = Math.round(((cx - left) / Math.max(1, width)) * COL_STAGGER_MS)
        return (
          <circle
            key={`${animKey}-${t.id}`}
            cx={cx}
            cy={cy}
            r={radius}
            fill={color}
            fillOpacity={!interactive ? 0.75 : hovered ? (t.id === hoveredId ? 1 : 0.35) : 0.8}
            stroke="var(--card)"
            strokeWidth={1}
            className="workload-dot transition-[fill-opacity]"
            style={{ animationDelay: `${delay}ms` }}
          />
        )
      })}
      {hovered && (
        <>
          {/* Dashed date cursor + the hovered dot re-drawn on top, enlarged. */}
          <line
            x1={hovered.cx}
            x2={hovered.cx}
            y1={top}
            y2={top + plotH}
            stroke={hovered.color}
            strokeWidth={1}
            strokeDasharray="4 4"
            pointerEvents="none"
          />
          <circle
            cx={hovered.cx}
            cy={hovered.cy}
            r={DOT_R_HOT}
            fill={hovered.color}
            stroke="var(--card)"
            strokeWidth={2}
            pointerEvents="none"
          />
        </>
      )}
      {/* Transparent hit layer: follows the pointer and snaps to the nearest dot.
          Omitted for display-only (compare-mode) layers so they never intercept
          the pointer or the target-year layer's own hit testing. */}
      {interactive && (
        <rect
          ref={hitRef}
          x={left}
          y={top}
          width={width}
          height={plotH}
          fill="transparent"
          className="cursor-pointer"
          onMouseMove={(e) => {
            ptrRef.current = { x: e.clientX, y: e.clientY }
            const box = e.currentTarget.getBoundingClientRect()
            const c = nearest(e.clientX, e.clientY, box)
            if (c) {
              if (c.t.id !== hoveredId) onHover?.(c.t)
              onHoverMonth?.(monthOfTask(c.t), false)
            } else {
              if (hoveredId) onHover?.(null)
              onHoverMonth?.(monthAt(e.clientX, e.clientY, box), true)
            }
          }}
          onMouseLeave={() => {
            ptrRef.current = null
            onHover?.(null)
            onHoverMonth?.(null, false)
          }}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            const c = nearest(e.clientX, e.clientY, box)
            if (c) onPick?.(c.t)
            else onPickMonth?.(monthAt(e.clientX, e.clientY, box))
          }}
        />
      )}
    </g>
  )
}

// The workload chart shares ONE x-scale across the line, the task dots, the month
// band and the day strip below: day-of-year as a 0–1 fraction (lib/yearAxis).
// Each month's aggregate value sits at that month's mid-point, so the smooth curve
// peaks in the middle of a month's span; tick labels sit at month STARTS.

/** Shades the hovered month's span behind the line and dots. */
function MonthBandLayer({
  offset,
  month,
  xScaleMax = 1,
}: {
  offset?: { left: number; top: number; width: number; height: number }
  month: number | null
  xScaleMax?: number
}) {
  if (!offset || month == null) return null
  const { left, top, width, height } = offset
  const x0 = left + (MONTH_START_FRAC[month] / xScaleMax) * width
  const x1 = left + (Math.min(monthEndFrac(month), xScaleMax) / xScaleMax) * width
  return <rect x={x0} y={top} width={Math.max(0, x1 - x0)} height={height} rx={4} fill="var(--chart-cursor)" pointerEvents="none" />
}

/** Live LAYOUT width of an element (ResizeObserver contentRect — unaffected by the
 *  scale transform a presented card uses, so it matches the chart's own units).
 *  A callback ref, so it starts measuring whenever the element mounts — the chart
 *  can render its empty state first and the element only later. */
function useLayoutWidth<T extends HTMLElement>(): [(el: T | null) => void, number] {
  const [el, setEl] = useState<T | null>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    if (!el) return
    setWidth(el.clientWidth)
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? el.clientWidth
      setWidth((prev) => (Math.abs(prev - w) < 0.5 ? prev : w))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return [setEl, width]
}

/** Area chart of a value across the 12 months of the year. */
export function AreaTrendChart({
  data,
  height = 260,
  minMonths = 2,
  emptyMessage,
  nowMonth,
  compare,
  tasks,
  onTaskClick,
  onHoverTask,
  fillToNow,
  taskValue = (t: Task) => t.assetTotal || 0,
  hideYLabels,
  onMonthClick,
  formatValue = (v: number) => Math.round(v).toLocaleString(),
  heatmap,
}: {
  /** Click on a month (away from any dot) — 0–11 of the chart's year. */
  onMonthClick?: (month: number) => void
  /** How the month tooltip and day strip print a value (e.g. "1,234 h"). */
  formatValue?: (v: number) => string
  /** Per-day activity strip under the chart (GitHub style) — see DayHeatmap. */
  heatmap?: {
    load: YearLoad
    year: number
    /** ISO date — later days are drawn faded (planned work). */
    today: string
    onDayClick?: (day: string) => void
    /** Compare mode: colour each day by its change against the baseline year. */
    compare?: HeatCompare
  }
  data: NamedCount[]
  height?: number | string
  minMonths?: number
  emptyMessage?: string
  /** Index (0–11) of the current month to mark with a "Now" line; null to hide. */
  nowMonth?: number | null
  /** Comparison baseline — draws the source year as a second overlapping line. */
  compare?: CompareSeries
  /** Individual tasks scattered under the line as thin columns (height ∝ assets). */
  tasks?: Task[]
  /** Called when a task column is clicked — opens that task's info. */
  onTaskClick?: (task: Task) => void
  /** Called as the pointer moves across the columns — the nearest task, or null on leave. */
  onHoverTask?: (task: Task | null) => void
  /** With "match range" on the data only covers Jan→now, so zoom the x-axis to
      that span — the drawn range fills the width instead of leaving the rest of
      the year empty. Only takes effect when a "Now" month is in view. */
  fillToNow?: boolean
  /** How to value a task for its scatter dot — must match whatever `data` sums,
   *  since the dots share the line's y-axis. Defaults to the asset count. */
  taskValue?: (task: Task) => number
  /** Drop the y-axis tick labels — for a unit whose absolute value isn't the point. */
  hideYLabels?: boolean
}) {
  const colors = useChartColors()
  const squadColor = useSquadColor()
  const isMobile = useIsMobile()
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  // Month under the pointer (band), and whether it's hovered AWAY from any dot
  // (then the month's own tooltip shows). A heatmap day highlights its month too.
  const [hoverMonth, setHoverMonth] = useState<number | null>(null)
  const [monthAway, setMonthAway] = useState(false)
  const [hoverDay, setHoverDay] = useState<string | null>(null)
  const [wrapRef, wrapW] = useLayoutWidth<HTMLDivElement>()

  // Act on hover: highlight the column, snap the dashed cursor, update readout.
  const setHover = (t: Task | null) => {
    setHoveredId(t?.id ?? null)
    onHoverTask?.(t)
  }
  const onHoverMonthAt = (m: number | null, away: boolean) => {
    setHoverMonth(m)
    setMonthAway(m != null && away)
  }

  // One dot per task with a start date and assets. Outside compare mode these are
  // coloured by squad and fully interactive (hover/click). In compare mode we draw
  // two display-only sets instead — target vs source year — each in its own colour.
  const hasDot = (t: Task) => Boolean(t.startDate) && taskValue(t) > 0
  const scatterTasks = compare ? [] : (tasks ?? []).filter(hasDot)
  const targetDots = compare ? (tasks ?? []).filter(hasDot) : []
  const sourceDots = compare ? (compare.tasks ?? []).filter(hasDot) : []
  // Which dots belong to the SOURCE year — the merged compare layer colours by this.
  const sourceIds = new Set(sourceDots.map((t) => t.id))

  const monthsWithData = data.filter((d) => d.value > 0).length
  const compareMonths = compare ? compare.data.filter((d) => d.value > 0).length : 0
  if (Math.max(monthsWithData, compareMonths) < minMonths)
    return <NotEnough message={emptyMessage ?? 'Add tasks with start dates in different months.'} height={height} />

  // Merge the baseline series in by month index, and give every point its x on
  // the shared day-of-year scale (month mid-point) so both lines share the axis.
  const base = compare
    ? data.map((d, i) => ({ ...d, prev: compare.data[i]?.value ?? 0 }))
    : data
  const rows = base.map((d, i) => ({ ...d, x: MONTH_MID_FRAC[i] ?? 0, monthIndex: i }))
  const compareColor = colors[1]

  // "Now" marker — shown only when viewing the current calendar year. The target
  // line is cut off here: nothing (line, fill, or dot) is drawn past this month.
  const showNow = nowMonth != null && nowMonth >= 0 && nowMonth < data.length
  const nowFrac = showNow ? (MONTH_MID_FRAC[nowMonth as number] ?? 0) : 0
  const isFutureMonth = (r: { monthIndex?: number }) =>
    showNow && Number(r.monthIndex) > (nowMonth as number)

  // With "match range" on the data stops at "now", so zoom the x-axis to Jan→now
  // (xMax) instead of the whole year; the drawn range then fills the plot width.
  // The zoom ends at the END of the current month (not its mid-point), so every
  // month in view — and its block in the day strip below — keeps its full width.
  const eps = 1e-6
  const xMax = fillToNow && showNow ? monthEndFrac(nowMonth as number) : 1
  // Month starts inside the domain — grid lines and tick labels.
  const monthTicks = MONTH_START_FRAC.filter((f) => f < xMax - eps)
  const lastMonthInView = xMax < 1 ? (nowMonth as number) : 11
  // Month labels sit at the CENTRE of each month's span (the grid lines stay on the
  // month starts), so a name reads as the label of the band it sits under.
  const monthCentres = Array.from(
    { length: lastMonthInView + 1 },
    (_, m) => (MONTH_START_FRAC[m] + Math.min(monthEndFrac(m), xMax)) / 2,
  )
  // Plot geometry in layout px (margin.left 0 + y-axis, margin.right 12), shared
  // with the day strip and the month tooltip. The strip's weekday labels need a
  // wider gutter than the hidden y-axis labels do.
  const yAxisW = heatmap ? 30 : hideYLabels ? 8 : 32
  const plotLeft = yAxisW
  const plotW = Math.max(0, wrapW - yAxisW - 12)
  const fracToX = (f: number) => plotLeft + (Math.min(f, xMax) / xMax) * plotW

  // Flat end-caps at the range's edges so the area/line spans the full plot width
  // even though the monthly points sit at month mid-points. The caps repeat the
  // first/last month's value and are flagged `anchor` so they draw no dot.
  // Compare mode inherits them via `prev`.
  const first = rows[0]
  const last = rows[rows.length - 1]
  let areaRows: any[]
  if (xMax < 1) {
    // Zoomed to Jan→now: end-caps at Jan 1 and at the end of the current month,
    // and every month past now dropped.
    const inRange = rows.filter((r) => r.x <= xMax + eps)
    const lastIn = inRange[inRange.length - 1]
    areaRows = first
      ? [{ ...first, x: 0, anchor: true }, ...inRange, ...(lastIn ? [{ ...lastIn, x: xMax, anchor: true }] : [])]
      : inRange
  } else {
    const areaRowsFull =
      first && last
        ? [{ ...first, x: 0, anchor: true }, ...rows, { ...last, x: 1, anchor: true }]
        : rows
    // Drop the target value on future months so the line and fill end at "Now"
    // rather than trailing across the empty rest of the year.
    areaRows = showNow
      ? areaRowsFull.map((r) => (isFutureMonth(r) ? { ...r, value: null } : r))
      : areaRowsFull
  }

  // Peak of a series — optionally restricted to the drawn (non-cut-off) months.
  const peakOf = (getVal: (r: any) => number, skipFuture = false) => {
    let best = -1
    for (let i = 0; i < rows.length; i++) {
      if (skipFuture && isFutureMonth(rows[i])) continue
      if (best === -1 || getVal(rows[i]) > getVal(rows[best])) best = i
    }
    if (best === -1) return null
    const value = getVal(rows[best])
    return value > 0 ? { value, x: rows[best].x, idx: best } : null
  }

  // Scale the y-axis to a clean round top above the tallest point across ALL
  // months (including cut-off ones, so future task dots still fit), so gridlines
  // stay uniform. `yTop` also scales the task columns so they line up with the axis.
  const scaleMax = Math.max(
    peakOf((r) => Number(r.value) || 0)?.value ?? 0,
    compare ? peakOf((r) => Number(r.prev) || 0)?.value ?? 0 : 0,
  )
  const { top: yTop, ticks: yTicks } = niceScale(scaleMax)

  // Peak markers sit on the drawn curve, so the target peak ignores cut-off months.
  const peaks: Array<{ value: number; color: string; x: number; idx: number }> = []
  const targetPeak = peakOf((r) => Number(r.value) || 0, true)
  if (targetPeak) peaks.push({ ...targetPeak, color: WORKLOAD_LINE })
  if (compare) {
    const sourcePeak = peakOf((r) => Number(r.prev) || 0)
    if (sourcePeak) peaks.push({ ...sourcePeak, color: compareColor })
  }

  // One little dot per real month on the target line, in RMIT red.
  // Signature of the current dataset — changes on year / span / compare / ytd
  // switches but NOT on hover. Keying the areas by it remounts them so recharts
  // replays its left-to-right reveal, matching the task columns' L→R entrance.
  const animKey = [
    // Encode every mode that should re-trigger the entrance animation — entering/
    // leaving compare, the match-range request, and the resulting fitted scale —
    // so toggling any of them remounts the areas/dots and replays the L→R reveal
    // even when the underlying values happen to be unchanged.
    compare ? 'cmp' : 'one',
    fillToNow ? 'mr1' : 'mr0',
    xMax < 1 ? 'fit' : 'full',
    rows.map((r) => r.value).join(','),
    rows.map((r) => (r as { prev?: number }).prev ?? 0).join(','),
  ].join('|')

  // Legend entries. Compare mode: one per year, each showing its line + dot.
  // Single-year mode: the stakeholder-group colours used to paint the task dots.
  // Dot markers are dropped on mobile, where the scattered dots are hidden.
  const legendItems: Array<{ label: string; color: string; line: boolean; dot: boolean }> = compare
    ? [
        { label: compare.currentLabel, color: WORKLOAD_LINE, line: true, dot: !isMobile && targetDots.length > 0 },
        { label: compare.label, color: compareColor, line: true, dot: !isMobile && sourceDots.length > 0 },
      ]
    : isMobile
      ? [{ label: 'Workload', color: WORKLOAD_LINE, line: true, dot: false }]
      : STAKEHOLDER_GROUPS.filter((g) => scatterTasks.some((t) => stakeholderGroup(t.squad) === g)).map((g) => ({
          label: g,
          color: colors[STAKEHOLDER_GROUPS.indexOf(g)] ?? colors[2],
          line: false,
          dot: true,
        }))

  // The month to shade: the one under the pointer (a dot's month when a dot is
  // hovered), or a hovered day's month in the strip below.
  const bandMonth = hoverMonth ?? (hoverDay ? Number(hoverDay.slice(5, 7)) - 1 : null)

  // Month tooltip — only when the pointer is on a month AWAY from any dot (a
  // hovered dot has the card header's readout instead).
  let monthTip: React.ReactElement | null = null
  if (monthAway && hoverMonth != null && hoverMonth <= lastMonthInView && plotW > 0) {
    const m = hoverMonth
    const r = rows[m] as { name?: string; value?: number | null; prev?: number } | undefined
    const cur = Number(r?.value) || 0
    const prev = compare ? Number(r?.prev) || 0 : null
    const started = (tasks ?? []).filter((t) => t.startDate && Number(t.startDate.slice(5, 7)) - 1 === m).length
    const yearLabel = compare ? compare.currentLabel : heatmap ? String(heatmap.year) : ''
    const TIP_W = 210
    const x0 = fracToX(MONTH_START_FRAC[m])
    const x1 = fracToX(monthEndFrac(m))
    const left = x1 + 10 + TIP_W <= wrapW ? x1 + 10 : Math.max(0, x0 - 10 - TIP_W)
    const diff = prev != null ? cur - prev : 0
    monthTip = (
      <div
        className="pointer-events-none absolute z-20 rounded-xl border border-line bg-card px-3 py-2 text-xs shadow-card"
        style={{ left, top: 24, width: TIP_W }}
      >
        <div className="font-semibold text-ink">
          {r?.name} {yearLabel}
        </div>
        <div className="mt-1 flex items-center gap-1.5">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: WORKLOAD_LINE }} />
          <span className="font-semibold text-ink">{formatValue(cur)}</span>
          <span className="text-muted">{compare ? `in ${compare.currentLabel}` : 'of effort'}</span>
        </div>
        {compare && prev != null && (
          <>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: compareColor }} />
              <span className="font-semibold text-ink">{formatValue(prev)}</span>
              <span className="text-muted">in {compare.label}</span>
            </div>
            <div className="mt-1 inline-flex rounded-md bg-subtle px-1.5 py-0.5 text-[11px] font-semibold text-ink">
              {diff >= 0 ? '↗ +' : '↘ −'}
              {formatValue(Math.abs(diff))}
              {prev > 0 ? ` · ${diff >= 0 ? '+' : '−'}${Math.round(Math.abs(diff / prev) * 100)}%` : ''}
            </div>
          </>
        )}
        <div className="mt-1 text-muted">
          {started} {started === 1 ? 'task' : 'tasks'} started
        </div>
        {onMonthClick && <div className="mt-1 text-[11px] text-faint">Click for this month’s tasks</div>}
      </div>
    )
  }


  return (
    <div ref={wrapRef} className="flex w-full flex-col" style={{ height }}>
      {/* Series key (the years in Compare mode, else the dot colours) — directly
          under the card's title and description, above the chart. */}
      {heatmap && legendItems.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          {legendItems.map((it) => (
            <span key={it.label} className="inline-flex items-center gap-1.5 font-semibold" style={{ color: it.color }}>
              {it.line && <span className="inline-block h-0.5 w-3.5 rounded-full" style={{ backgroundColor: it.color }} />}
              {it.dot && <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: it.color }} />}
              {it.label}
            </span>
          ))}
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0">
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={areaRows} margin={{ left: 0, right: 12, top: 28, bottom: 4 }}>
        <defs>
          {/* RMIT red fill fading out toward the baseline */}
          <linearGradient id="workloadFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#E61E2A" stopOpacity={0.45} />
            <stop offset="60%" stopColor="#E61E2A" stopOpacity={0.14} />
            <stop offset="100%" stopColor="#E61E2A" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        {/* A subtle grid: a line per y tick plus one at each month start, so a dot or
            peak can be read against its month. Solid but faint, so it stays behind the data. */}
        <CartesianGrid
          stroke="var(--chart-grid)"
          strokeOpacity={0.6}
          verticalValues={monthTicks}
        />
        {/* Hovered-month band — before the areas so it sits behind the line. */}
        <Customized component={<MonthBandLayer month={bandMonth} xScaleMax={xMax} />} />
        <XAxis
          type="number"
          dataKey="x"
          domain={[0, xMax]}
          ticks={monthCentres}
          interval={0}
          tick={(props: { x?: number; y?: number; payload?: { value?: number } }) => {
            const { x = 0, y = 0, payload } = props
            const m = monthAtFrac(payload?.value ?? 0)
            const name = rows[m]?.name ?? ''
            // The hovered month (band, dot or strip day) lights its label up too.
            const on = m === bandMonth
            return (
              <g>
                {on && <rect x={x - 19} y={y + 1} width={38} height={18} rx={9} fill="var(--chart-cursor)" />}
                <text
                  x={x}
                  y={y}
                  dy={14}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={on ? 700 : 400}
                  fill={on ? 'var(--ink)' : 'var(--chart-axis)'}
                >
                  {name}
                </text>
              </g>
            )
          }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          allowDecimals={false}
          // Effort mode hides the numbers: weighted hours are a modelled figure,
          // and the point of the line is its SHAPE, not a readable total. The
          // gridline positions stay, so the profile is still legible. An EMPTY tick,
          // not `false`: with `false` recharts skips the ticks and the grid loses
          // every horizontal line but the top and bottom.
          tick={hideYLabels ? () => <g /> : AXIS}
          axisLine={false}
          tickLine={false}
          width={yAxisW}
          domain={scaleMax > 0 ? [0, yTop] : undefined}
          ticks={scaleMax > 0 ? yTicks : undefined}
        />
        {legendItems.length > 0 && !heatmap && (
          <Legend
            verticalAlign="bottom"
            content={() => (
              <ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs font-semibold mt-2">
                {legendItems.map((it, index) => (
                  <li key={`item-${index}`} className="flex items-center gap-1.5" style={{ color: it.color }}>
                    {it.line && (
                      <span className="inline-block h-0.5 w-3.5 rounded-full" style={{ backgroundColor: it.color }} />
                    )}
                    {it.dot && (
                      <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: it.color }} />
                    )}
                    <span>{it.label}</span>
                  </li>
                ))}
              </ul>
            )}
          />
        )}
        {/* Source year — drawn first so the target-year line sits on top of it. */}
        {compare && (
          <Area
            key={`prev-${animKey}`}
            className="workload-area"
            type="monotone"
            dataKey="prev"
            name={compare.label}
            stroke={compareColor}
            strokeWidth={3}
            fill={compareColor}
            fillOpacity={0.06}
            dot={false} // see the target-year line: month dots look like tasks
            activeDot={{ r: 4 }}
            // The L→R "draw" is a CSS clip wipe (see .workload-area); recharts'
            // own rise/morph animation is disabled so they don't fight.
            isAnimationActive={false}
          />
        )}
        <Area
          key={`value-${animKey}`}
          className="workload-area"
          type="monotone"
          dataKey="value"
          name={compare ? compare.currentLabel : 'Workload'}
          stroke="#E61E2A"
          strokeWidth={4}
          fill="url(#workloadFill)"
          // No month dots on the line — they read as individual tasks, which are
          // the scattered dots below. Hover still highlights the month (activeDot).
          dot={false}
          activeDot={{ r: 5 }}
          // L→R "draw" via CSS clip wipe (.workload-area); recharts' morph off.
          isAnimationActive={false}
        />
        {/* Task dots are hidden on mobile — too dense to target there, and
            there's no room for the hover readout. */}
        {!isMobile && !compare && (
          <Customized
            component={
              <TaskDotsLayer
                tasks={scatterTasks}
                maxVal={yTop}
                colorFor={(t) => squadColor(t.squad)}
                hoveredId={hoveredId}
                onHover={setHover}
                onPick={(t) => onTaskClick?.(t)}
                onHoverMonth={onHoverMonthAt}
                onPickMonth={onMonthClick}
                animKey={animKey}
                xScaleMax={xMax}
                taskValue={taskValue}
              />
            }
          />
        )}
        {/* Compare mode: BOTH years in one layer, each dot in its own year's colour.
            One layer (not two) because overlapping hit rects would let only the
            upper one receive the pointer — merged, either year's tasks can be
            hovered/clicked, and Shift+wheel cycles the whole overlapping pool. */}
        {!isMobile && compare && (
          <Customized
            component={
              <TaskDotsLayer
                tasks={[...sourceDots, ...targetDots]}
                maxVal={yTop}
                colorFor={(t) => (sourceIds.has(t.id) ? compareColor : WORKLOAD_LINE)}
                radius={DOT_R_COMPARE}
                hoveredId={hoveredId}
                onHover={setHover}
                onPick={(t) => onTaskClick?.(t)}
                onHoverMonth={onHoverMonthAt}
                onPickMonth={onMonthClick}
                animKey={`cmp-${animKey}`}
                xScaleMax={xMax}
                taskValue={taskValue}
              />
            }
          />
        )}
        {showNow && xMax >= 1 && (
          <ReferenceLine
            x={nowFrac}
            stroke="var(--chart-axis-strong)"
            strokeWidth={1.5}
            strokeDasharray="4 4"
            label={{
              value: 'Now',
              position: 'top',
              fontSize: 10,
              fontWeight: 600,
              fill: 'var(--chart-axis-strong)',
            }}
          />
        )}
        {peaks.map((p, idx) => {
          // Anchor the label inward at the range's ends so it never clips; the
          // rightmost visible month is `now` when zoomed, else December.
          const lastIdx = xMax < 1 ? (nowMonth as number) : rows.length - 1
          const align = p.idx === 0 ? 'start' : p.idx >= lastIdx ? 'end' : 'middle'
          return (
            <ReferenceDot
              key={`peak-${p.idx}-${idx}`}
              x={p.x}
              y={p.value}
              // Invisible anchor: the marker circle is hidden (it read as another
              // task dot and confused viewers) but r is kept so the "Peak" label
              // still sits the same distance above the curve.
              r={5}
              fill="none"
              stroke="none"
              isFront
              ifOverflow="visible"
              label={(labelProps: any) => (
                <PeakLabel viewBox={labelProps?.viewBox} color={p.color} align={align} />
              )}
            />
          )
        })}
      </AreaChart>
    </ResponsiveContainer>
        </div>
        {monthTip}
      </div>
      {heatmap && (
        <div className="mt-5 shrink-0">
          {!isMobile && (
            <DayHeatmap
              load={heatmap.load}
              year={heatmap.year}
              today={heatmap.today}
              lastMonth={lastMonthInView}
              plotLeft={plotLeft}
              plotWidth={plotW}
              xMax={xMax}
              width={wrapW}
              highlightMonth={bandMonth}
              hoverDay={hoverDay}
              onHoverDay={setHoverDay}
              onDayClick={heatmap.onDayClick}
              compare={heatmap.compare}
              formatValue={formatValue}
            />
          )}
          {/* The strip's own scale, under it on the left (the series key sits on top). */}
          {!isMobile && (
            <div className="mt-4 flex justify-start">
              {heatmap.compare ? <YoYLegend label={heatmap.compare.label} /> : <HeatLegend />}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
