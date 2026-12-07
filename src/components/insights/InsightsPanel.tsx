import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Layers, Loader2, RefreshCw } from 'lucide-react'
import { getSupabase, isSupabaseConfigured } from '../../lib/supabaseClient'
import { useTheme } from '../../lib/theme'
import { cx } from '../../lib/format'
import { Switch } from '../ui/Switch'
import { TrendDelta } from '../ui/TrendDelta'
import { DotMap, MAP_THEME, regionName, type MapCountry, type MapPlace } from './DotMap'

/**
 * Settings → Insights: who looks at the dashboard, VideoView and PublicationShelf, and from
 * where — on ONE screen: the world map fills the card and runs on under the numbers, which
 * sit on its faded right edge. Pick a page (or All) and a period above it.
 * Data: anonymous events (lib/insights.ts) summarised by the database's insights_summary().
 * Nothing changes size with the data: the card fills the window; lists keep fixed rows.
 */

type AppKey = 'dash' | 'vv' | 'pv'
interface Summary {
  totals: { visitors: number; visits: number; views: number; seconds: number; videoOpens: number; pubOpens: number; downloads: number; videoSeconds: number; pubSeconds: number; countries: number }
  daily: { day: string; app: AppKey; views: number; visitors: number }[]
  apps: { app: AppKey; views: number; visitors: number }[]
  countries: MapCountry[]
  pages: { path: string; app: AppKey; views: number; seconds: number }[]
  videos: { item: string; title: string | null; opens: number; seconds: number }[]
  publications: { item: string; title: string | null; opens: number; seconds: number; downloads: number }[]
  places: MapPlace[]
}
const EMPTY: Summary = {
  totals: { visitors: 0, visits: 0, views: 0, seconds: 0, videoOpens: 0, pubOpens: 0, downloads: 0, videoSeconds: 0, pubSeconds: 0, countries: 0 },
  daily: [],
  apps: [],
  countries: [],
  pages: [],
  videos: [],
  publications: [],
  places: [],
}

const RANGES = [
  { key: 7, label: '7 days' },
  { key: 30, label: '30 days' },
  { key: 90, label: '90 days' },
  { key: 365, label: '12 months' },
] as const
const APP_NAME: Record<AppKey, string> = { dash: 'Dashboard', vv: 'VideoView', pv: 'PublicationShelf' }
const APP_ORDER: AppKey[] = ['dash', 'vv', 'pv']
/** Categorical colours, one per page — validated (colour-blind separation + contrast) per theme. */
const APP_COLOR: Record<'light' | 'dark', Record<AppKey, string>> = {
  light: { dash: '#4F4FC8', vv: '#E61E2A', pv: '#D08C00' },
  dark: { dash: '#7B86F2', vv: '#D41F2C', pv: '#C49410' },
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-AU')
const dur = (s: number) => {
  s = Math.round(s)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`
  const h = Math.floor(m / 60)
  return `${h}h ${String(m % 60).padStart(2, '0')}m`
}

async function fetchSummary(from: Date, to: Date, app: AppKey | null, team: boolean): Promise<Summary> {
  const { data, error } = await getSupabase().rpc('insights_summary', { p_from: from.toISOString(), p_to: to.toISOString(), p_app: app, p_team: team })
  if (error) throw new Error(error.message)
  const d = (data ?? {}) as Partial<Summary>
  return { ...EMPTY, ...d, totals: { ...EMPTY.totals, ...(d.totals ?? {}) } }
}

/** The card fills the window below where it starts (so the page doesn't scroll). */
function useFillHeight(min = 520, below = 64) {
  const ref = useRef<HTMLDivElement>(null)
  const [h, setH] = useState(min)
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current
      if (!el) return
      setH(Math.max(min, Math.round(window.innerHeight - el.getBoundingClientRect().top - below)))
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [min, below])
  return [ref, h] as const
}

/**
 * Wide screens: the map is a layer across almost the whole content area — from just above the
 * Settings tabs down to the bottom of the Insights stage, edge to edge — behind the buttons.
 */
function useMapLayer(stage: React.RefObject<HTMLDivElement>, on: boolean) {
  const [rect, setRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  useLayoutEffect(() => {
    if (!on) return setRect(null)
    const fit = () => {
      const el = stage.current
      const main = el?.closest('main')
      if (!el || !main) return
      const m = main.getBoundingClientRect()
      const st = el.getBoundingClientRect()
      const tabs = document.querySelector('[aria-label="Settings area"]')?.getBoundingClientRect()
      const top = Math.max(m.top, (tabs?.top ?? st.top) + 24) // a little below the tabs' top: the map sits lower
      const left = m.left + 4
      const width = main.clientWidth - 8
      setRect({ left, top, width, height: st.bottom - top + 8 })
    }
    fit()
    const main = stage.current?.closest('main')
    const ro = new ResizeObserver(fit)
    if (main) ro.observe(main)
    if (stage.current) ro.observe(stage.current)
    window.addEventListener('resize', fit)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', fit)
    }
  }, [stage, on])
  return rect
}

export default function InsightsPanel() {
  const { theme } = useTheme()
  const dark = theme === 'dark'
  const colors = APP_COLOR[dark ? 'dark' : 'light']
  const [days, setDays] = useState<number>(30)
  const [app, setApp] = useState<AppKey | null>(null)
  const [team, setTeam] = useState(true)
  const [data, setData] = useState<{ now: Summary; prev: Summary } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [cardRef, cardH] = useFillHeight()
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 1024px)').matches)
  useEffect(() => {
    const m = window.matchMedia('(min-width: 1024px)')
    const on = () => setWide(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  // Short windows: a tighter stats column (so it always fits without scrolling).
  const short = wide && cardH < 700
  const layer = useMapLayer(cardRef, wide)

  useEffect(() => {
    if (!isSupabaseConfigured()) return setError('Insights need the cloud database.')
    let gone = false
    setBusy(true)
    setError(null)
    const to = new Date()
    const from = new Date(to.getTime() - days * 86400000)
    const prevFrom = new Date(from.getTime() - days * 86400000)
    Promise.all([fetchSummary(from, to, app, team), fetchSummary(prevFrom, from, app, team)])
      .then(([now, prev]) => !gone && setData({ now, prev }))
      .catch((e) => !gone && setError(e instanceof Error ? e.message : 'Couldn’t load insights.'))
      .finally(() => !gone && setBusy(false))
    return () => {
      gone = true
    }
  }, [days, app, team, tick])

  const s = data?.now ?? EMPTY
  const p = data?.prev ?? EMPTY
  const t = s.totals
  const empty = !!data && t.views === 0
  const perVisit = t.visits ? t.seconds / t.visits : 0
  const prevPerVisit = p.totals.visits ? p.totals.seconds / p.totals.visits : 0

  // The page's own list (3 rows).
  const list: { title: string; rows: { label: string; sub?: string; value: number; color?: string }[] } =
    app === 'vv'
      ? { title: 'Top videos', rows: s.videos.map((v) => ({ label: v.title || v.item, sub: `${dur(v.seconds)} watched`, value: v.opens, color: colors.vv })) }
      : app === 'pv'
        ? {
            title: 'Top publications',
            rows: s.publications.map((x) => ({ label: x.title || x.item, sub: `${fmt(x.downloads)} download${x.downloads === 1 ? '' : 's'}`, value: x.opens, color: colors.pv })),
          }
        : app === 'dash'
          ? { title: 'Top pages', rows: s.pages.map((pg) => ({ label: pg.path, sub: `${dur(pg.views ? pg.seconds / pg.views : 0)} each`, value: pg.views, color: colors.dash })) }
          : {
              title: 'By page',
              rows: APP_ORDER.map((k) => ({
                label: APP_NAME[k],
                sub: `${fmt(s.apps.find((a) => a.app === k)?.visitors ?? 0)} visitors`,
                value: s.apps.find((a) => a.app === k)?.views ?? 0,
                color: colors[k],
              })),
            }
  // The third small number depends on the page.
  const third =
    app === 'vv'
      ? { label: 'Watch time', value: dur(t.videoSeconds), now: t.videoSeconds, prev: p.totals.videoSeconds }
      : app === 'pv'
        ? { label: 'Downloads', value: fmt(t.downloads), now: t.downloads, prev: p.totals.downloads }
        : { label: 'Time per visit', value: dur(perVisit), now: perVisit, prev: prevPerVisit }

  return (
    <div className="space-y-4">
      {/* ── Which page · period · the team ── */}
      <div className="relative z-10 flex flex-wrap items-center gap-x-3 gap-y-2">
        <div role="tablist" aria-label="Which page" className="flex flex-wrap gap-1 rounded-xl bg-card p-1 ring-1 ring-line">
          {([null, ...APP_ORDER] as (AppKey | null)[]).map((k) => (
            <button
              key={k ?? 'all'}
              type="button"
              role="tab"
              aria-selected={app === k}
              onClick={() => setApp(k)}
              className={cx(
                'inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold transition',
                app === k ? 'bg-rmit-navy text-white dark:bg-navy-300' : 'text-muted hover:text-ink',
              )}
            >
              {k ? <span className="h-2.5 w-2.5 rounded-full ring-2 ring-white/60" style={{ background: colors[k] }} /> : <Layers className="h-4 w-4" />}
              {k ? APP_NAME[k] : 'All'}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Period" className="flex gap-1 rounded-xl bg-card p-1 ring-1 ring-line">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              aria-pressed={days === r.key}
              onClick={() => setDays(r.key)}
              className={cx('rounded-lg px-3 py-1.5 text-sm font-semibold transition', days === r.key ? 'bg-subtle text-ink' : 'text-muted hover:text-ink')}
            >
              {r.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-muted">
          <Switch checked={team} onChange={setTeam} label="Include the team" />
          Include the team
        </label>
        <button
          type="button"
          onClick={() => setTick((n) => n + 1)}
          title="Refresh"
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-muted transition hover:bg-card hover:text-ink"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Refresh
        </button>
      </div>

      {/* ── The map and the numbers ──
           Wide screens: no box — the map is a borderless layer across the content area (behind the
           buttons, fading out at its edges and under the numbers on the right); drag it to turn the
           world. The stage below fills the window so nothing scrolls. Phones: the map, then the numbers. */}
      {wide && layer && (
        <DotMap
          countries={s.countries}
          places={s.places}
          dark={dark}
          focusLon={128}
          focusX={0.33}
          fill={0.78}
          className="fixed z-[1]"
          style={{
            ...layer,
            maskImage: 'linear-gradient(90deg, transparent 0%, #000 6%, #000 46%, transparent 66%), linear-gradient(180deg, transparent 0%, transparent 6%, #000 30%, #000 90%, transparent 100%)',
            maskComposite: 'intersect',
            WebkitMaskImage:
              'linear-gradient(90deg, transparent 0%, #000 6%, #000 46%, transparent 66%), linear-gradient(180deg, transparent 0%, transparent 6%, #000 30%, #000 90%, transparent 100%)',
            WebkitMaskComposite: 'source-in',
          }}
        />
      )}
      <div ref={cardRef} style={wide ? { height: cardH } : undefined} className="pointer-events-none relative z-10">
        {!wide && (
          <div className="pointer-events-auto relative -mx-2 h-[240px]">
            <DotMap countries={s.countries} places={s.places} dark={dark} focusLon={128} focusX={0.5} fill={0.92} className="absolute inset-0" />
          </div>
        )}
        <div className="pointer-events-none absolute left-0 top-0 lg:top-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-faint">Where they are · drag to turn the world</p>
          {error && <p className="mt-1 text-sm text-rmit-red">{error}</p>}
          {empty && <p className="mt-1 max-w-sm text-sm text-muted">No visits recorded in this period yet — only the live site counts.</p>}
        </div>
        <div className="pointer-events-none absolute bottom-3 left-5 z-10 flex items-center gap-4 text-[11px] text-faint lg:bottom-2 lg:left-2">
          <span className="flex items-center gap-2">
            Fewer
            <span
              className="h-2 w-20 rounded-full"
              style={{ background: `linear-gradient(90deg, rgb(${MAP_THEME[dark ? 'dark' : 'light'].lo.join(',')}), rgb(${MAP_THEME[dark ? 'dark' : 'light'].hi.join(',')}))` }}
            />
            More visitors
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: MAP_THEME[dark ? 'dark' : 'light'].core, boxShadow: `0 0 8px 3px rgba(${MAP_THEME[dark ? 'dark' : 'light'].glow},0.5)` }} />{' '}
            A city
          </span>
        </div>

        {/* The numbers */}
        <aside className={cx('pointer-events-auto relative flex flex-col py-5 lg:ml-auto lg:h-full lg:w-[420px] lg:max-w-[42%] lg:py-2', short ? 'gap-3.5' : 'gap-5')}>
          <div>
            <p className="text-sm font-semibold text-muted">{app ? APP_NAME[app] : 'All pages'} · visitors</p>
            <div className="mt-1 flex items-end gap-3">
              <p className={cx('font-display font-bold leading-[0.9] tracking-tight tabular-nums', short ? 'text-[4.4rem]' : 'text-[6rem]')}>{fmt(t.visitors)}</p>
              <span className="mb-2.5">
                <TrendDelta current={t.visitors} previous={p.totals.visitors} size="md" title="Compared with the period before" />
              </span>
            </div>
            <p className="mt-1.5 text-xs text-faint">
              from {fmt(t.countries)} countr{t.countries === 1 ? 'y' : 'ies'} · compared with the {days === 365 ? '12 months' : `${days} days`} before
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <Small label="Visits" value={fmt(t.visits)} now={t.visits} prev={p.totals.visits} />
            <Small label="Page views" value={fmt(t.views)} now={t.views} prev={p.totals.views} />
            <Small label={third.label} value={third.value} now={third.now} prev={third.prev} />
          </div>

          <Rows title="Top countries" slots={short ? 4 : 5} rows={s.countries.filter((c) => c.country).map((c) => ({ label: regionName(c.country), value: c.visitors }))} barClass="bg-rmit-red" />
          <Rows title={list.title} slots={3} rows={list.rows} />

          <div className="mt-auto">
            <Spark daily={s.daily} days={days} apps={app ? [app] : APP_ORDER} height={short ? 36 : 56} />
          </div>
        </aside>
      </div>
    </div>
  )
}

function Small({ label, value, now, prev }: { label: string; value: string; now: number; prev: number }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[11px] font-semibold text-muted">{label}</p>
      <p className="mt-1 truncate font-display text-[2rem] font-bold leading-none tabular-nums">{value}</p>
      <TrendDelta current={now} previous={prev} size="sm" title="Compared with the period before" />
    </div>
  )
}

/** A short ranked list with bars; always `slots` rows tall. */
function Rows({ title, rows, slots, barClass }: { title: string; rows: { label: string; sub?: string; value: number; color?: string }[]; slots: number; barClass?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <div>
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-faint">{title}</p>
      <ol className="mt-2">
        {Array.from({ length: slots }, (_, i) => rows[i]).map((r, i) => (
          <li key={i} className="h-[30px]">
            {r && (
              <>
                <div className="flex items-baseline justify-between gap-3 text-[13px] leading-tight">
                  <span className="min-w-0 truncate" title={r.label}>
                    {r.label}
                    {r.sub && <span className="ml-1.5 text-[11px] text-faint">{r.sub}</span>}
                  </span>
                  <span className="shrink-0 tabular-nums text-muted">{fmt(r.value)}</span>
                </div>
                <div className="mt-1 h-1 rounded-full bg-subtle">
                  <div
                    className={cx('h-1 rounded-full transition-[width] duration-500', !r.color && (barClass ?? 'bg-ink'))}
                    style={{ width: `${(r.value / max) * 100}%`, ...(r.color ? { background: r.color } : {}) }}
                  />
                </div>
              </>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Page views per day (all the chosen pages together) — a small line, with a readout on hover. */
function Spark({ daily, days, apps, height }: { daily: Summary['daily']; days: number; apps: AppKey[]; height: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(320)
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const { dates, values } = useMemo(() => {
    const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' })
    const dates: string[] = []
    for (let i = days - 1; i >= 0; i--) dates.push(f.format(new Date(Date.now() - i * 86400000)))
    const sum = new Map<string, number>()
    for (const d of daily) if (apps.includes(d.app)) sum.set(d.day, (sum.get(d.day) ?? 0) + d.views)
    return { dates, values: dates.map((d) => sum.get(d) ?? 0) }
  }, [daily, days, apps])
  const H = height
  const max = Math.max(1, ...values)
  const x = (i: number) => (values.length < 2 ? 0 : (i / (values.length - 1)) * w)
  const y = (v: number) => 4 + (1 - v / max) * (H - 8)
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })
  return (
    <div>
      <div className="flex items-baseline justify-between text-[11px]">
        <span className="font-bold uppercase tracking-[0.14em] text-faint">Page views per day</span>
        <span className="tabular-nums text-muted">{hover !== null ? `${day(dates[hover])} · ${fmt(values[hover])}` : `peak ${fmt(max)}`}</span>
      </div>
      <div
        ref={box}
        className="relative mt-2"
        style={{ height: H }}
        onPointerMove={(e) => {
          const r = box.current!.getBoundingClientRect()
          setHover(Math.max(0, Math.min(values.length - 1, Math.round(((e.clientX - r.left) / r.width) * (values.length - 1)))))
        }}
        onPointerLeave={() => setHover(null)}
      >
        <svg width={w} height={H} className="block overflow-visible text-ink" role="img" aria-label="Page views per day">
          <path d={`${line}L${w},${H}L0,${H}Z`} className="fill-current opacity-[0.07]" />
          <path d={line} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {hover !== null && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="currentColor" strokeOpacity={0.35} strokeDasharray="3 3" />
              <circle cx={x(hover)} cy={y(values[hover])} r={4} fill="currentColor" className="stroke-card" strokeWidth={2} />
            </>
          )}
        </svg>
        <div className="sr-only">
          <table>
            <caption>Page views per day</caption>
            <tbody>
              {dates.map((d, i) => (
                <tr key={d}>
                  <td>{d}</td>
                  <td>{values[i]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-faint">
        <span>{day(dates[0])}</span>
        <span>{day(dates[dates.length - 1])}</span>
      </div>
    </div>
  )
}
