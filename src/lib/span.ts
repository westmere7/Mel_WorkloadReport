import type { Half, Task } from '../types'
import { formatDate } from './format'

/**
 * A date window a dashboard click narrows the task list to, carried in the URL:
 *   · `?from=…&to=…` — tasks that STARTED in the window (a month on the workload
 *     chart, which adds tasks up by their start month), and
 *   · `?on=…` — tasks RUNNING on that day (a heatmap cell, which spreads each task
 *     over its start→end span, like the Calendar page).
 */
export type DateWindow = { kind: 'start'; from: string; to: string } | { kind: 'on'; day: string }

const ISO = /^\d{4}-\d{2}-\d{2}$/

export function readDateWindow(sp: URLSearchParams): DateWindow | null {
  const on = sp.get('on')
  if (on && ISO.test(on)) return { kind: 'on', day: on }
  const from = sp.get('from')
  const to = sp.get('to')
  if (from && to && ISO.test(from) && ISO.test(to)) return { kind: 'start', from, to }
  return null
}

/** True when the task falls in the window (see DateWindow for the two meanings). */
export function inDateWindow(t: Task, w: DateWindow): boolean {
  if (!t.startDate) return false
  if (w.kind === 'start') return t.startDate >= w.from && t.startDate <= w.to
  // Same span rule as lib/calendar taskDays: no (or an earlier) end date = the start day only.
  const end = t.endDate && t.endDate >= t.startDate ? t.endDate : t.startDate
  return t.startDate <= w.day && end >= w.day
}

/** Short label, e.g. "Started 1 Jul – 31 Jul 2026" or "Running on 28 Nov 2026". */
export function dateWindowLabel(w: DateWindow): string {
  if (w.kind === 'on') return `Running on ${formatDate(w.day)}`
  const a = formatDate(w.from)
  const b = formatDate(w.to)
  // Drop the repeated year from the first date when both share it.
  return `Started ${w.from.slice(0, 4) === w.to.slice(0, 4) ? a.replace(/ \d{4}$/, '') : a} – ${b}`
}

/** Time-span granularity used by the dashboard, task list, and backups. */
export type SpanMode = 'total' | 'year' | 'half'

/** Distinct years present in the tasks (by start date), most recent first. */
export function taskYears(tasks: Task[]): number[] {
  const set = new Set<number>()
  for (const t of tasks) if (t.startDate) set.add(Number(t.startDate.slice(0, 4)))
  return [...set].sort((a, b) => b - a)
}

/**
 * Filter tasks to a time span. `total` returns everything; `year`/`half` keep
 * only tasks in the given year (and half). Tasks without a start date fall out
 * of year/half views since they can't be placed on the calendar.
 */
export function filterBySpan(tasks: Task[], mode: SpanMode, year: number, half: Half): Task[] {
  if (mode === 'total') return tasks
  return tasks.filter((t) => {
    if (!t.startDate || Number(t.startDate.slice(0, 4)) !== year) return false
    return mode === 'half' ? t.half === half : true
  })
}

/** Short slug for filenames, e.g. "all", "2026", "2026-H1". */
export function spanSuffix(mode: SpanMode, year: number, half: Half): string {
  if (mode === 'total') return 'all'
  if (mode === 'year') return String(year)
  return `${year}-${half}`
}

/** Human label, e.g. "all tasks", "2026", "2026 · H1". */
export function spanLabel(mode: SpanMode, year: number, half: Half): string {
  if (mode === 'total') return 'all tasks'
  if (mode === 'year') return String(year)
  return `${year} · ${half}`
}
