// The workload chart's shared x-scale: day-of-year as a 0–1 fraction (day / 366).
// The line, the task dots, the hovered-month band and the per-day heatmap under
// the chart all place themselves on it, so they stay lined up at any width.

const DAY = 86400000
const frac = (m: number, d: number) => (new Date(2025, m, d).getTime() - new Date(2025, 0, 1).getTime()) / DAY / 366

/** Each month's aggregate point sits at its mid-point (the 15th). */
export const MONTH_MID_FRAC = Array.from({ length: 12 }, (_, m) => frac(m, 15))

/** Month tick labels, grid lines and band edges sit at each month's START. */
export const MONTH_START_FRAC = Array.from({ length: 12 }, (_, m) => frac(m, 1))

/** Where a month's span ends on the axis — the next month's start; December runs to 1. */
export const monthEndFrac = (m: number) => (m < 11 ? MONTH_START_FRAC[m + 1] : 1)

/** The month (0–11) whose span contains an axis fraction. */
export function monthAtFrac(f: number): number {
  let m = 0
  for (let i = 0; i < 12; i++) if (MONTH_START_FRAC[i] <= f + 1e-9) m = i
  return m
}

/** Index of the month START closest to an axis fraction (for tick labels). */
export function nearestMonthStartIndex(f: number): number {
  let best = 0
  let bestD = Infinity
  for (let i = 0; i < MONTH_START_FRAC.length; i++) {
    const d = Math.abs(MONTH_START_FRAC[i] - f)
    if (d < bestD) {
      bestD = d
      best = i
    }
  }
  return best
}
