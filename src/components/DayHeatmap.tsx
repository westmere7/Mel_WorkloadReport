import { heatColor, heatLevel, HEAT_STEPS, monthCells, type YearLoad } from '../lib/calendar'
import { addDays } from '../lib/holidays'
import { useTheme } from '../lib/theme'
import { MONTH_START_FRAC, monthEndFrac } from '../lib/yearAxis'

// ─────────────────────────────────────────────────────────────────────────────
// Per-day activity strip under the workload chart, GitHub style: a column per
// week, a row per weekday (Mon at the top), one block per month. Each block sits
// inside its month's span on the chart's own x-axis (lib/yearAxis), so a day cell
// lines up under the dots and the month it belongs to.
//
// The values are the Calendar page's (lib/calendar buildYearLoad, effort unit): a
// task's hours are spread evenly across its start→end dates, so the strip shows
// where the work SAT, while the line above adds tasks up by the month they started.
// Colours use the same rank-based ramp as the Calendar page.
// ─────────────────────────────────────────────────────────────────────────────

const GAP = 3 // px between cells
const PAD = 3 // px kept clear at each side of a month's span
const WEEKDAY_LABELS: Array<[number, string]> = [
  [0, 'Mon'],
  [2, 'Wed'],
  [4, 'Fri'],
]

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** "Fri 28 Nov 2026" for an ISO day. */
export function formatLongDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  return d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

// ── Year on year (Compare mode) ─────────────────────────────────────────────
// Each day is set against the SAME WEEKDAY in the baseline year — 52 weeks (364
// days) back per year of difference — so a Monday meets a Monday and weekends line
// up; calendar dates would put a busy Tuesday against a quiet Sunday. Busier days
// go red, quieter navy, in three shades each (rank-based, like the heat ramp).

/** Baseline for the strip's year-on-year colouring. */
export interface HeatCompare {
  /** A day's value in the baseline year's load (0 when nothing ran). */
  valueOn: (iso: string) => number
  /** Days back to the same weekday in the baseline year (364 × years apart). */
  shiftDays: number
  /** Baseline year label, e.g. "2025". */
  label: string
}

const UP = { light: ['#f8c4c8', '#ee6d77', '#E61E2A'], dark: ['#6e1f31', '#b83039', '#ff5a5a'] }
const DOWN = { light: ['#d3d6ef', '#8188d4', '#262c8c'], dark: ['#2c3274', '#4b58c9', '#8e9aff'] }

function yoyColor(level: number, dark: boolean): string {
  if (level === 0) return 'var(--chart-rest)'
  const ramp = (level > 0 ? UP : DOWN)[dark ? 'dark' : 'light']
  return ramp[Math.min(3, Math.abs(level)) - 1]
}

/** "Quieter than 2025 ▪▪▪ ▪▪▪ Busier" key for the year-on-year strip. */
export function YoYLegend({ label }: { label: string }) {
  const dark = useTheme().theme === 'dark'
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted">
      Quieter than {label}
      {[-3, -2, -1, 1, 2, 3].map((l) => (
        <span key={l} className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: yoyColor(l, dark) }} />
      ))}
      Busier
    </span>
  )
}

/** "Less ▪▪▪▪▪▪ More" key for the strip. */
export function HeatLegend() {
  const dark = useTheme().theme === 'dark'
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted">
      Less
      {Array.from({ length: HEAT_STEPS }, (_, i) => (
        <span key={i} className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: heatColor(i + 1, dark) ?? undefined }} />
      ))}
      More
    </span>
  )
}

export function DayHeatmap({
  load,
  year,
  today,
  lastMonth,
  plotLeft,
  plotWidth,
  xMax,
  width,
  highlightMonth,
  hoverDay,
  onHoverDay,
  onDayClick,
  formatValue,
  compare,
}: {
  /** Compare mode: colour each day by its change against the baseline year. */
  compare?: HeatCompare
  load: YearLoad
  year: number
  /** ISO date; later days are drawn faded (planned work, not done yet). */
  today: string
  /** Last month (0–11) in view — the chart may be zoomed to Jan→now. */
  lastMonth: number
  /** The chart's plot area, in layout px from the container's left edge. */
  plotLeft: number
  plotWidth: number
  /** Upper bound of the chart's x-axis domain (see lib/yearAxis). */
  xMax: number
  /** Container width in layout px. */
  width: number
  /** Month to shade behind its block — the month hovered on the chart. */
  highlightMonth: number | null
  hoverDay: string | null
  onHoverDay: (day: string | null) => void
  onDayClick?: (day: string) => void
  formatValue: (v: number) => string
}) {
  const dark = useTheme().theme === 'dark'
  if (width <= 0 || plotWidth <= 0) return null

  const toX = (f: number) => plotLeft + (Math.min(f, xMax) / xMax) * plotWidth
  const blocks = Array.from({ length: lastMonth + 1 }, (_, m) => {
    const cells = monthCells(year, m)
    return { m, cells, cols: Math.ceil(cells.length / 7), x0: toX(MONTH_START_FRAC[m]), x1: toX(monthEndFrac(m)) }
  })
  // One cell size for every month, set by the tightest month, so the columns read
  // as one grid. Square cells, capped at 12px so the strip stays short.
  const cellW = clamp(Math.floor(Math.min(...blocks.map((b) => (b.x1 - b.x0 - PAD * 2 + GAP) / b.cols - GAP))), 4, 12)
  const cellH = clamp(cellW, 6, 12)
  const height = 7 * (cellH + GAP) - GAP
  const showWeekdays = plotLeft >= 24

  // Year on year: change per day up to today, cut into three shades each way by
  // rank of its size. Later days aren't compared (the year isn't there yet).
  const prevOf = (day: string) => (compare ? compare.valueOn(addDays(day, -compare.shiftDays)) : 0)
  let yoyCuts: [number, number] = [0, 0]
  if (compare) {
    const sizes: number[] = []
    for (const b of blocks)
      for (const day of b.cells) {
        if (!day || day > today) continue
        const d = Math.abs((load.days.get(day)?.value ?? 0) - prevOf(day))
        if (d > 0.05) sizes.push(d)
      }
    sizes.sort((a, z) => a - z)
    const q = (f: number) => sizes[Math.min(sizes.length - 1, Math.floor(sizes.length * f))] ?? Infinity
    yoyCuts = [q(1 / 3), q(2 / 3)]
  }
  const yoyLevel = (cur: number, prev: number) => {
    const d = cur - prev
    const a = Math.abs(d)
    if (a <= 0.05) return 0
    const step = a >= yoyCuts[1] ? 3 : a >= yoyCuts[0] ? 2 : 1
    return d > 0 ? step : -step
  }

  type HoverCell = { day: string; cx: number; cy: number; value: number; tasks: number; prev: number }
  let hover: HoverCell | null = null

  const svgBlocks = blocks.map((b) => {
    const blockW = b.cols * (cellW + GAP) - GAP
    const bx = b.x0 + Math.max(0, (b.x1 - b.x0 - blockW) / 2)
    return (
      <g key={b.m}>
        {highlightMonth === b.m && (
          <rect x={bx - 3} y={0} width={blockW + 6} height={height + 6} rx={5} fill="var(--chart-cursor)" pointerEvents="none" />
        )}
        {b.cells.map((day, i) => {
          if (!day) return null
          const x = bx + Math.floor(i / 7) * (cellW + GAP)
          const y = 3 + (i % 7) * (cellH + GAP)
          const dayLoad = load.days.get(day)
          const value = dayLoad?.value ?? 0
          const level = heatLevel(value, load.thresholds)
          const future = day > today
          const prev = compare ? prevOf(day) : 0
          // Compare: nothing in either year = empty; a future day isn't compared.
          const fill = compare
            ? future || (value <= 0 && prev <= 0)
              ? 'var(--subtle)'
              : yoyColor(yoyLevel(value, prev), dark)
            : (heatColor(level, dark) ?? 'var(--subtle)')
          if (day === hoverDay) hover = { day, cx: x + cellW / 2, cy: y, value, tasks: dayLoad?.tasks.length ?? 0, prev }
          return (
            <rect
              key={day}
              x={x}
              y={y}
              width={cellW}
              height={cellH}
              rx={Math.min(3, cellW / 3)}
              fill={fill}
              fillOpacity={future ? 0.35 : 1}
              stroke={day === hoverDay ? 'var(--ink)' : day === today ? 'var(--chart-axis-strong)' : 'none'}
              strokeWidth={day === hoverDay ? 1.5 : 1}
              className={value > 0 && onDayClick ? 'cursor-pointer' : undefined}
              onMouseEnter={() => onHoverDay(day)}
              onClick={value > 0 && onDayClick ? () => onDayClick(day) : undefined}
            />
          )
        })}
      </g>
    )
  })
  const h = hover as HoverCell | null

  return (
    <div className="relative" style={{ height: height + 6 }}>
      <svg width={width} height={height + 6} className="block overflow-visible" onMouseLeave={() => onHoverDay(null)}>
        {showWeekdays &&
          WEEKDAY_LABELS.map(([row, label]) => (
            <text
              key={label}
              x={plotLeft - 6}
              y={3 + row * (cellH + GAP) + cellH / 2}
              dy="0.35em"
              textAnchor="end"
              fontSize={9}
              fill="var(--chart-axis)"
            >
              {label}
            </text>
          ))}
        {svgBlocks}
      </svg>
      {h && (
        <div
          className="pointer-events-none absolute z-20 w-max max-w-[16rem] -translate-x-1/2 -translate-y-full rounded-xl border border-line bg-card px-3 py-2 text-xs shadow-card"
          style={{ left: clamp(h.cx, 90, width - 90), top: h.cy - 8 }}
        >
          <div className="font-semibold text-ink">{formatLongDay(h.day)}</div>
          {compare && h.day <= today && (h.value > 0 || h.prev > 0) && (
            <div className="mt-1 space-y-0.5">
              <div className="text-muted">
                <span className="font-semibold text-ink">≈ {formatValue(h.value)}</span> this year
              </div>
              <div className="text-muted">
                <span className="font-semibold text-ink">≈ {formatValue(h.prev)}</span> on{' '}
                {formatLongDay(addDays(h.day, -compare.shiftDays))}
              </div>
              <div className="inline-flex rounded-md bg-subtle px-1.5 py-0.5 text-[11px] font-semibold text-ink">
                {h.value >= h.prev ? '↗ +' : '↘ −'}
                {formatValue(Math.abs(h.value - h.prev))}
                {h.prev > 0 ? ` · ${h.value >= h.prev ? '+' : '−'}${Math.round(Math.abs((h.value - h.prev) / h.prev) * 100)}%` : ''}
              </div>
            </div>
          )}
          {compare && h.day <= today ? (
            h.value > 0 && (
              <div className="mt-1 text-[11px] text-faint">
                {h.tasks} {h.tasks === 1 ? 'task' : 'tasks'} running · click for these tasks
              </div>
            )
          ) : h.value > 0 ? (
            <>
              <div className="mt-0.5 text-muted">
                <span className="font-semibold text-ink">≈ {formatValue(h.value)}</span> across {h.tasks}{' '}
                {h.tasks === 1 ? 'task' : 'tasks'} running
              </div>
              <div className="mt-1 text-[11px] text-faint">{h.day > today ? 'Planned · ' : ''}Click for these tasks</div>
            </>
          ) : (
            <div className="mt-0.5 text-muted">No work recorded</div>
          )}
        </div>
      )}
    </div>
  )
}
