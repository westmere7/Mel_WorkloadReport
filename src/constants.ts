import { normalizeLinks } from './lib/links'
import type { Squad, Size, AppSettings, AssetRate, AssetRates, FunctionConfig, FunctionData, FunctionEntry, ChartGroup, ChartGroups, RateLogEntry, RatePer, StandaloneVideo, VideoCategory, VideoHubPrefs, StandalonePublication, PublicationViewPrefs } from './types'

/**
 * Default squads (stakeholders). Editable in Settings like the other lists — this
 * just seeds the initial list. "Others" is the virtual fallback (see withFallback),
 * so it is NOT stored here.
 */
export const DEFAULT_SQUADS: string[] = [
  'INTON',
  'DOM',
  'Student Recruitment',
  'BPX',
  'RMIT VN',
  'Alumni',
  'Agent Management',
]

/** All squads including the "Others" fallback — handy for sample data / CSV defaults. */
export const SQUADS: Squad[] = [...DEFAULT_SQUADS, 'Others']

/** Friendly descriptions shown as tooltips / helper text. */
export const SQUAD_DESCRIPTIONS: Record<Squad, string> = {
  INTON: 'International On Shore',
  DOM: 'Domestic',
  'Student Recruitment': 'Student Recruitment',
  BPX: 'Business Partner',
  'RMIT VN': 'RMIT Vietnam',
  Alumni: 'Alumni',
  'Agent Management': 'Agent Management',
  Others: 'Other / ad-hoc requests',
}

/** Default campaigns — users can add/remove these in Settings. */
export const DEFAULT_CAMPAIGNS: string[] = [
  'BAU',
  'SEM1',
  'SEM2',
  'SEM3',
  'China Roadshow',
  'ISC Roadshow',
  'SEA Roadshow',
  'Open Day',
  'VTAC',
  'Change of Preference',
  'Always On',
]

/** Default work types — editable in Settings. */
export const DEFAULT_TYPES: string[] = [
  'Concept development',
  'Video editing',
  'Graphic design (static)',
  'Digital display',
  'Publication',
  'Motion graphic',
  'Tiktok',
]

/** Default people in the team — editable in Settings. */
export const DEFAULT_PEOPLE: string[] = [
  'Truc',
  'Tuyet',
  'Danh',
  'Eden',
  'Duc',
  'Trinh',
  'Tran',
]

/** Default asset (deliverable) types — editable in Settings. */
export const DEFAULT_ASSET_TYPES: string[] = ['Image', 'Video', 'Publication', 'HTML5 ad', 'GIF / Motion']

// ── Asset output rates (drive the dashboard's Effort view) ───────────────────

/** Time bases an output rate can be expressed against, in picker order. */
export const RATE_UNITS: RatePer[] = ['hour', 'day', 'week']

/** Singular/plural labels for the rate unit picker. */
export const RATE_UNIT_LABELS: Record<RatePer, { one: string; many: string }> = {
  hour: { one: 'hour', many: 'hours' },
  day: { one: 'day', many: 'days' },
  week: { one: 'week', many: 'weeks' },
}

/** The `per` unit pluralised for a span length, e.g. (2, 'day') → "days". */
export function rateUnitLabel(every: number, per: RatePer): string {
  return every === 1 ? RATE_UNIT_LABELS[per].one : RATE_UNIT_LABELS[per].many
}

/**
 * Working hours assumed in one working day when translating a per-day rate into
 * a per-unit time estimate. DISPLAY ONLY — it feeds the "≈ 40 min each" hint
 * next to a rate so a typo is obvious, and nothing else.
 */
export const HOURS_PER_WORKING_DAY = 8

/** Working days assumed in one week, for the same display-only translation. */
export const WORKING_DAYS_PER_WEEK = 5

/** Hours in one unit of each time base — display-only, see HOURS_PER_WORKING_DAY. */
const RATE_UNIT_HOURS: Record<RatePer, number> = {
  hour: 1,
  day: HOURS_PER_WORKING_DAY,
  week: HOURS_PER_WORKING_DAY * WORKING_DAYS_PER_WEEK,
}

/**
 * Coerce a stored asset-rates value into a clean map: name → { qty, every, per }.
 * Junk-tolerant like the other normalizers. Entries with a non-positive or
 * non-finite qty/every are DROPPED, so "not specified" has exactly one
 * representation (an absent key) and never a stored zero. A missing `every`
 * reads as 1, so rates written before the span was configurable still load.
 */
export function normalizeAssetRates(raw: unknown): AssetRates {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: AssetRates = {}
  for (const [name, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!name.trim() || !v || typeof v !== 'object') continue
    const rec = v as Partial<AssetRate>
    const qty = Number(rec.qty)
    const every = rec.every === undefined ? 1 : Number(rec.every)
    if (!Number.isFinite(qty) || qty <= 0) continue
    if (!Number.isFinite(every) || every <= 0) continue
    const per = RATE_UNITS.includes(rec.per as RatePer) ? (rec.per as RatePer) : 'day'
    out[name] = { qty, every, per }
  }
  return out
}

/**
 * Coerce a stored output-rates log into clean entries (see `AppSettings.assetRatesLog`).
 * Junk-tolerant like the other normalizers: anything without a timestamp or with no
 * usable change lines is dropped, so the history view never renders an empty row.
 */
export function normalizeRateLog(raw: unknown): RateLogEntry[] {
  if (!Array.isArray(raw)) return []
  const out: RateLogEntry[] = []
  for (const v of raw) {
    if (!v || typeof v !== 'object') continue
    const rec = v as Partial<RateLogEntry>
    if (typeof rec.at !== 'string' || !rec.at.trim()) continue
    const changes = Array.isArray(rec.changes)
      ? rec.changes.filter((c): c is string => typeof c === 'string' && c.trim() !== '')
      : []
    if (!changes.length) continue
    out.push({ at: rec.at, by: typeof rec.by === 'string' ? rec.by : null, changes })
  }
  return out
}

/**
 * Hours ONE unit takes at this rate — the basis of every Effort figure, and of the
 * "≈ each" hint and relative-effort bars in Settings. Returns 0 for a
 * missing/invalid rate, so unrated types contribute nothing rather than a guess.
 */
export function hoursPerUnit(rate: AssetRate | undefined): number {
  if (!rate || rate.qty <= 0 || rate.every <= 0) return 0
  return (rate.every * RATE_UNIT_HOURS[rate.per]) / rate.qty
}

/**
 * The time ONE unit takes at this rate, as a friendly label ("≈ 40 min each").
 * A sanity check for the person typing the rate — display only, never a total.
 */
export function formatRatePerUnit(rate: AssetRate | undefined): string {
  if (!rate || rate.qty <= 0 || rate.every <= 0) return ''
  const hours = hoursPerUnit(rate)
  if (hours < 1 / 60) return '≈ under a minute each'
  if (hours < 1) return `≈ ${Math.round(hours * 60)} min each`
  if (hours <= HOURS_PER_WORKING_DAY) {
    const rounded = Math.round(hours * 10) / 10
    return `≈ ${rounded} ${rounded === 1 ? 'hour' : 'hours'} each`
  }
  const days = hours / HOURS_PER_WORKING_DAY
  if (days <= WORKING_DAYS_PER_WEEK) {
    const rounded = Math.round(days * 10) / 10
    return `≈ ${rounded} ${rounded === 1 ? 'day' : 'days'} each`
  }
  const weeks = Math.round((days / WORKING_DAYS_PER_WEEK) * 10) / 10
  return `≈ ${weeks} ${weeks === 1 ? 'week' : 'weeks'} each`
}

// ── GCMC functions (per-function workload slices) ────────────────────────────

/**
 * Function that owns every task recorded before functions existed. A task with
 * no `functionData` opens in the form with only this tab enabled, seeded from
 * its top-level fields; it's upgraded when saved. Renaming the function in
 * Settings rewrites task keys but legacy (null) tasks keep following the new
 * name via `AppSettings.functions` order — so this constant tracks the SEED
 * name only and must match DEFAULT_FUNCTIONS.
 */
export const LEGACY_FUNCTION = 'Vietnam Design'

/**
 * Preset function colours — vibrant, saturated hues (roughly the Tailwind-600
 * family). Text placed on a solid fill uses `readableOn`, which picks white or
 * dark per colour, so every fill stays perfectly legible in both themes (all are
 * white-text except the bright `gold`, which takes dark text). Rendered via
 * inline styles (dots, the panel outline, the filled active tab, the on-switch
 * track), a distinct family from the chart accents in tailwind.config.js.
 */
export interface FunctionColorSet {
  hex: string
}

export const FUNCTION_COLORS: Record<string, FunctionColorSet> = {
  // NB: no `red` — that hue is reserved for the app's own UI accents (RMIT red),
  // so functions can't pick it and clash with buttons/required cues.
  orange: { hex: '#EA580C' },
  gold: { hex: '#EAB308' },
  green: { hex: '#16A34A' },
  teal: { hex: '#0D9488' },
  blue: { hex: '#2563EB' },
  indigo: { hex: '#4F46E5' },
  plum: { hex: '#9333EA' },
  pink: { hex: '#DB2777' },
  slate: { hex: '#64748B' },
}

export const FUNCTION_COLOR_KEYS = Object.keys(FUNCTION_COLORS)

/** Look up a function's colour, falling back safely for unknown keys. */
export function functionColor(key: string | undefined): FunctionColorSet {
  return FUNCTION_COLORS[key ?? ''] ?? FUNCTION_COLORS.plum
}

/**
 * A broad, distinct palette for dashboard chart GROUPS — deliberately larger than
 * the function set so many groups can each keep a unique colour. Vibrant fills
 * that read on both themes; spans the hue wheel plus a couple of neutrals.
 */
export const CHART_GROUP_COLORS: string[] = [
  '#DC2626', // red
  '#EA580C', // orange
  '#D97706', // amber
  '#EAB308', // gold
  '#84CC16', // lime
  '#16A34A', // green
  '#059669', // emerald
  '#0D9488', // teal
  '#0891B2', // cyan
  '#0284C7', // sky
  '#2563EB', // blue
  '#4F46E5', // indigo
  '#7C3AED', // violet
  '#9333EA', // purple
  '#C026D3', // fuchsia
  '#DB2777', // pink
  '#E11D48', // rose
  '#78716C', // stone
  '#64748B', // slate
  '#475569', // dark slate
]

/**
 * Default functions. Type lists start seeded with the FULL master lists =
 * every tab offers everything out of the box; Settings trims per function by
 * un-checking. Newly added master types are NOT auto-added — users opt each
 * function in (inclusion model).
 */
export const DEFAULT_FUNCTIONS: FunctionConfig[] = [
  { name: 'Vietnam Design', color: 'blue', workTypes: [...DEFAULT_TYPES], assetTypes: [...DEFAULT_ASSET_TYPES] },
  { name: 'Melbourne Design', color: 'teal', workTypes: [...DEFAULT_TYPES], assetTypes: [...DEFAULT_ASSET_TYPES] },
  { name: 'Production', color: 'gold', workTypes: [...DEFAULT_TYPES], assetTypes: [...DEFAULT_ASSET_TYPES] },
  { name: 'Contents', color: 'green', workTypes: [...DEFAULT_TYPES], assetTypes: [...DEFAULT_ASSET_TYPES] },
]

/**
 * Which function owns tasks with NO functionData (recorded pre-functions).
 * The seed name if it still exists, else the first configured function — so a
 * rename of Vietnam Design keeps legacy tasks following it (order is stable).
 */
export function legacyOwnerName(functions: FunctionConfig[]): string {
  return functions.find((f) => f.name === LEGACY_FUNCTION)?.name ?? functions[0]?.name ?? LEGACY_FUNCTION
}

/**
 * Coerce a stored `functions` value into a valid FunctionConfig[] (defaults on junk).
 *
 * Type lists use the INCLUSION model. The master `types`/`assetTypes` lists are
 * passed in so we can (a) intersect stored include-lists with the current master
 * (dropping stale names) and (b) migrate legacy EXCLUSION data (`hiddenWorkTypes`
 * / `hiddenAssetTypes`) to inclusion — an empty hidden list becomes "all master".
 * A record with neither field seeds to the full master lists.
 */
export function normalizeFunctions(
  raw: unknown,
  masterWorkTypes: string[] = DEFAULT_TYPES,
  masterAssetTypes: string[] = DEFAULT_ASSET_TYPES,
): FunctionConfig[] {
  const cloneDefaults = () =>
    DEFAULT_FUNCTIONS.map((f) => ({ ...f, workTypes: [...f.workTypes], assetTypes: [...f.assetTypes], people: f.people ? [...f.people] : [] }))
  if (!Array.isArray(raw)) return cloneDefaults()
  const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string') : []
  /** Resolve one type list to an inclusion list against the master. */
  const resolve = (rec: Record<string, unknown>, incKey: string, hidKey: string, master: string[]): string[] => {
    if (Array.isArray(rec[incKey])) {
      const inc = new Set(strings(rec[incKey]))
      return master.filter((t) => inc.has(t)) // intersect with current master, master order
    }
    if (Array.isArray(rec[hidKey])) {
      const hid = new Set(strings(rec[hidKey])) // legacy exclusion → inclusion
      return master.filter((t) => !hid.has(t))
    }
    return [...master] // no info stored → offer everything
  }
  const out: FunctionConfig[] = []
  for (const f of raw) {
    if (!f || typeof f !== 'object') continue
    const rec = f as Record<string, unknown>
    const name = typeof rec.name === 'string' ? rec.name.trim() : ''
    if (!name || out.some((o) => o.name === name)) continue
    out.push({
      name,
      color: typeof rec.color === 'string' ? rec.color : 'plum',
      workTypes: resolve(rec, 'workTypes', 'hiddenWorkTypes', masterWorkTypes),
      assetTypes: resolve(rec, 'assetTypes', 'hiddenAssetTypes', masterAssetTypes),
      people: Array.isArray(rec.people) ? rec.people.filter((p): p is string => typeof p === 'string') : [],
    })
  }
  return out.length ? out : cloneDefaults()
}

/** Empty per-function slice. */
export function emptyFunctionEntry(): FunctionEntry {
  return { types: [], assetBreakdown: {}, assetTotal: 0, timelineOn: false, startDate: null, endDate: null }
}

/** Coerce a stored `function_data` value into a clean FunctionData (or null for legacy). */
export function normalizeFunctionData(raw: unknown): FunctionData | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const out: FunctionData = {}
  for (const [name, e] of Object.entries(raw as Record<string, unknown>)) {
    if (!name.trim() || !e || typeof e !== 'object') continue
    const entry = e as Partial<FunctionEntry>
    const breakdown = normalizeBreakdown(entry.assetBreakdown as Record<string, number> | undefined)
    out[name] = {
      types: Array.isArray(entry.types) ? entry.types.filter((t): t is string => typeof t === 'string') : [],
      assetBreakdown: breakdown,
      assetTotal: Object.values(breakdown).reduce((a, b) => a + b, 0),
      timelineOn: entry.timelineOn === true,
      startDate: typeof entry.startDate === 'string' ? entry.startDate : null,
      endDate: typeof entry.endDate === 'string' ? entry.endDate : null,
    }
  }
  return Object.keys(out).length ? out : null
}

/**
 * Reserved catch-all present in every editable list (campaigns/types/people/asset
 * types). It can't be edited or removed; deleting a list item that tasks still use
 * reassigns those tasks to this value so nothing is orphaned.
 */
export const FALLBACK_ITEM = 'Others'

/** Sort a list alphabetically (case-insensitive), leaving the original untouched. */
export function sortAlpha(items: string[]): string[] {
  return [...items].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
}

/**
 * Append the reserved "Others" fallback to an editable list (deduped, always last).
 * The real items are sorted alphabetically so the task form + charts list them A→Z.
 */
export function withFallback(items: string[]): string[] {
  return [...sortAlpha(items.filter((v) => v !== FALLBACK_ITEM)), FALLBACK_ITEM]
}

/** Default turnaround per size (days) — how far the end date auto-fills past the
 *  start date. Seeds the editable Settings value; existing tasks are never changed. */
export const DEFAULT_SIZE_DURATIONS: Record<Size, number> = {
  XS: 7,
  S: 28,
  M: 42,
  L: 56,
  XL: 182,
}

/**
 * monday.com boards the New Task auto-fill searches. Editable in Settings; seeded
 * with the RMIT Playground + the 2nd board. The mapped columns (timeline/size/…)
 * are the SAME ids across these boards, so only the board id differs.
 */
export const DEFAULT_MONDAY_BOARDS: string[] = ['1967557512', '5026397227']

/**
 * Coerce a stored keyword map (squad/campaign NAME → keyword[]) into a clean
 * shape: string keys → deduped, trimmed, non-empty string arrays. Junk-tolerant.
 */
export function normalizeKeywordMap(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, string[]> = {}
  for (const [name, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!name.trim() || !Array.isArray(list)) continue
    const kws: string[] = []
    for (const k of list) {
      const s = typeof k === 'string' ? k.trim() : ''
      if (s && !kws.some((x) => x.toLowerCase() === s.toLowerCase())) kws.push(s)
    }
    if (kws.length) out[name] = kws
  }
  return out
}

/** Split a comma-separated keyword string into a clean, deduped list. */
export function parseKeywords(raw: string): string[] {
  const out: string[] = []
  for (const part of raw.split(',')) {
    const s = part.trim()
    if (s && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s)
  }
  return out
}

/**
 * First list item whose keywords appear (case-insensitive substring) in `name`.
 * `order` gives the items to scan, in priority order; returns null on no match.
 */
export function matchByKeywords(
  name: string,
  keywordMap: Record<string, string[]>,
  order: string[],
): string | null {
  const n = name.toLowerCase()
  if (!n.trim()) return null
  for (const item of order) {
    const kws = keywordMap[item]
    if (kws && kws.some((k) => k && n.includes(k.toLowerCase()))) return item
  }
  return null
}

/** Coerce a stored `chart_groups` value into a clean {asset, type} shape, keeping
 *  only well-formed groups (bad/legacy shapes fall away silently). */
export function normalizeChartGroups(raw: unknown): ChartGroups {
  const clean = (v: unknown): ChartGroup[] => {
    if (!Array.isArray(v)) return []
    return v.filter(
      (g): g is ChartGroup =>
        !!g &&
        typeof g === 'object' &&
        typeof (g as ChartGroup).id === 'string' &&
        typeof (g as ChartGroup).name === 'string' &&
        typeof (g as ChartGroup).color === 'string' &&
        Array.isArray((g as ChartGroup).items) &&
        (g as ChartGroup).items.every((i) => typeof i === 'string'),
    )
  }
  const rec = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return { asset: clean(rec.asset), type: clean(rec.type) }
}

/** Coerce a stored `monday_boards` value into a clean, deduped list of id strings. */
export function normalizeMondayBoards(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_MONDAY_BOARDS]
  const out: string[] = []
  for (const v of raw) {
    const id = String(v ?? '').trim()
    if (id && !out.includes(id)) out.push(id)
  }
  return out
}

/** The Videos Hub's starting categories (icons are Material Symbols names — see lib/materialIcons). */
export const DEFAULT_VIDEO_CATEGORIES: VideoCategory[] = [
  { id: 'student-life', name: 'Student life', icon: 'backpack' },
  { id: 'study-at-rmit', name: 'Study at RMIT', icon: 'school' },
  { id: 'research', name: 'Research', icon: 'science' },
  { id: 'design-art', name: 'Design & art', icon: 'palette' },
  { id: 'talks-events', name: 'Talks & events', icon: 'mic' },
  { id: 'community-impact', name: 'Community & impact', icon: 'volunteer_activism' },
  { id: 'brand-culture', name: 'Brand & culture', icon: 'favorite' },
]

/** A category id from its name ("Design & art" → "design-art"). */
export function categorySlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'category'
}

/** A new id for `name` that no category in `list` already uses. */
export function newCategoryId(name: string, list: VideoCategory[]): string {
  const base = categorySlug(name)
  let id = base
  for (let n = 2; list.some((c) => c.id === id); n++) id = `${base}-${n}`
  return id
}

export const DEFAULT_PUBLICATION_VIEW: PublicationViewPrefs = {
  title: 'Publications made by GCMC',
  description: 'Course guides, parent guides and more from RMIT’s Global Content Marketing & Creative team — read them here or take the PDF.',
  categories: [],
}

/** Coerce a stored `publication_view` value. */
export function normalizePublicationView(raw: unknown): PublicationViewPrefs {
  const r = (raw ?? {}) as Partial<PublicationViewPrefs>
  const cats: { id: string; name: string }[] = []
  if (Array.isArray(r.categories))
    for (const c of r.categories as { id?: unknown; name?: unknown }[])
      if (c && typeof c.id === 'string' && c.id && typeof c.name === 'string' && c.name.trim() && !cats.some((x) => x.id === c.id)) cats.push({ id: c.id, name: c.name.trim() })
  return {
    title: typeof r.title === 'string' && r.title.trim() ? r.title.trim() : DEFAULT_PUBLICATION_VIEW.title,
    description: typeof r.description === 'string' ? r.description.trim() : DEFAULT_PUBLICATION_VIEW.description,
    categories: cats,
  }
}

/** Coerce a stored `publications` value (PublicationShelf's own): entries with at least one PDF. */
export function normalizeStandalonePublications(raw: unknown): StandalonePublication[] {
  if (!Array.isArray(raw)) return []
  const out: StandalonePublication[] = []
  for (const r of raw as Partial<StandalonePublication>[]) {
    if (!r || typeof r.id !== 'string' || out.some((o) => o.id === r.id)) continue
    // Reuse the asset-line reader for the PDFs and details (same shapes).
    const line = normalizeLinks({ lines: [{ id: r.id, name: r.title, faUrl: r.faUrl, imageIds: [], videos: [], publications: r.variants, publication: r.info }] }).lines[0]
    if (!line?.publications?.length) continue
    out.push({
      id: r.id,
      title: typeof r.title === 'string' && r.title.trim() ? r.title.trim() : 'Untitled publication',
      faUrl: typeof r.faUrl === 'string' ? r.faUrl : '',
      info: line.publication ?? {},
      variants: line.publications,
      addedAt: typeof r.addedAt === 'string' ? r.addedAt : new Date().toISOString().slice(0, 10),
      ...(typeof r.addedBy === 'string' && r.addedBy ? { addedBy: r.addedBy } : {}),
    })
  }
  return out
}

/** Coerce a stored `hub_videos` value: well-formed YouTube entries only (bad rows dropped). */
export function normalizeHubVideos(raw: unknown): StandaloneVideo[] {
  if (!Array.isArray(raw)) return []
  const out: StandaloneVideo[] = []
  for (const r of raw as Partial<StandaloneVideo>[]) {
    if (!r || typeof r.id !== 'string' || typeof r.videoId !== 'string' || !r.videoId) continue
    if (out.some((o) => o.id === r.id)) continue
    out.push({
      id: r.id,
      url: typeof r.url === 'string' && r.url ? r.url : `https://www.youtube.com/watch?v=${r.videoId}`,
      videoId: r.videoId,
      title: typeof r.title === 'string' ? r.title : '',
      categories: Array.isArray(r.categories) ? r.categories.filter((c): c is string => typeof c === 'string') : [],
      addedAt: typeof r.addedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(r.addedAt) ? r.addedAt.slice(0, 10) : new Date().toISOString().slice(0, 10),
      faUrl: typeof r.faUrl === 'string' ? r.faUrl : '',
      ...(typeof r.description === 'string' && r.description ? { description: r.description } : {}),
      ...(typeof r.addedBy === 'string' && r.addedBy ? { addedBy: r.addedBy } : {}),
      ...(cleanList(r.sizes).length ? { sizes: cleanList(r.sizes) } : {}),
      ...(cleanList(r.lengths).length ? { lengths: cleanList(r.lengths) } : {}),
      ...(r.shape === 'vertical' || r.shape === 'landscape' || r.shape === 'square' ? { shape: r.shape } : {}),
      ...(typeof r.ratio === 'number' && Number.isFinite(r.ratio) && r.ratio > 0.2 && r.ratio < 5 ? { ratio: r.ratio } : {}),
    })
  }
  return out
}

/** Coerce a stored `video_hub` value (anything unknown → the defaults: YouTube titles). */
/** The spec presets VideoView starts with (Settings → VideoView → Available specs). */
export const DEFAULT_VIDEO_SPECS = {
  sizes: ['16:9', '9:16', '1:1', '4:5'],
  lengths: ['6s', '15s', '30s', '60s', 'Full length'],
}

/** Unique, trimmed, non-empty strings (order kept). */
export const cleanList = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const x of raw) if (typeof x === 'string' && x.trim() && !out.some((o) => o.toLowerCase() === x.trim().toLowerCase())) out.push(x.trim())
  return out
}

/** Settings → VideoView → Hover preview (Pop-up): the wait before a pop-up opens, in ms. */
export const DEFAULT_PEEK_DELAY = 700
export const MAX_PEEK_DELAY = 3000
/** Settings → VideoView → Cover rotation, in seconds (0 = off; otherwise MIN_COVER_ROTATE–MAX_COVER_ROTATE). */
export const DEFAULT_COVER_ROTATE = 12
export const MIN_COVER_ROTATE = 5
export const MAX_COVER_ROTATE = 120

export function normalizeVideoHubPrefs(raw: unknown): VideoHubPrefs {
  const r = (raw ?? {}) as Partial<VideoHubPrefs>
  const specs = (r.specs ?? {}) as Partial<VideoHubPrefs['specs']>
  return {
    titleSource: r.titleSource === 'asset' ? 'asset' : 'youtube',
    defaultTheme: r.defaultTheme === 'light' || r.defaultTheme === 'system' ? r.defaultTheme : 'dark',
    hoverStyle: r.hoverStyle === 'card' ? 'card' : 'popup',
    thumbSize: r.thumbSize === 'small' || r.thumbSize === 'large' ? r.thumbSize : 'medium',
    coverRotate:
      typeof r.coverRotate === 'number' && Number.isFinite(r.coverRotate)
        ? r.coverRotate <= 0
          ? 0
          : Math.round(Math.min(MAX_COVER_ROTATE, Math.max(MIN_COVER_ROTATE, r.coverRotate)))
        : DEFAULT_COVER_ROTATE,
    coverExcluded: Array.isArray(r.coverExcluded) ? [...new Set(r.coverExcluded.filter((k): k is string => typeof k === 'string' && !!k))] : [],
    peekDelay: typeof r.peekDelay === 'number' && Number.isFinite(r.peekDelay) ? Math.round(Math.min(MAX_PEEK_DELAY, Math.max(0, r.peekDelay))) : DEFAULT_PEEK_DELAY,
    // Never saved yet → the starting presets; an emptied list stays empty.
    specs: {
      sizes: Array.isArray(specs.sizes) ? cleanList(specs.sizes) : [...DEFAULT_VIDEO_SPECS.sizes],
      lengths: Array.isArray(specs.lengths) ? cleanList(specs.lengths) : [...DEFAULT_VIDEO_SPECS.lengths],
    },
  }
}

/** Coerce a stored `video_categories` value: unique non-empty names, each with an icon.
 *  Not a list at all (column missing / never saved) → the defaults; an empty list stays empty. */
export function normalizeVideoCategories(raw: unknown): VideoCategory[] {
  if (!Array.isArray(raw)) return DEFAULT_VIDEO_CATEGORIES.map((c) => ({ ...c }))
  const out: VideoCategory[] = []
  for (const c of raw as Partial<VideoCategory>[]) {
    const name = typeof c?.name === 'string' ? c.name.trim() : ''
    if (!name || out.some((o) => o.name.toLowerCase() === name.toLowerCase())) continue
    const id = typeof c.id === 'string' && c.id && !out.some((o) => o.id === c.id) ? c.id : newCategoryId(name, out)
    out.push({ id, name, icon: typeof c.icon === 'string' && c.icon ? c.icon : 'movie' })
  }
  return out
}

export const DEFAULT_SETTINGS: AppSettings = {
  squads: DEFAULT_SQUADS,
  campaigns: DEFAULT_CAMPAIGNS,
  types: DEFAULT_TYPES,
  people: DEFAULT_PEOPLE,
  assetTypes: DEFAULT_ASSET_TYPES,
  // No rates out of the box — every asset type starts "not specified".
  assetRates: {},
  assetRatesLog: [],
  functions: DEFAULT_FUNCTIONS.map((f) => ({
    ...f,
    workTypes: [...f.workTypes],
    assetTypes: [...f.assetTypes],
  })),
  sizeDurations: { ...DEFAULT_SIZE_DURATIONS },
  allowRemoveUsed: false,
  peopleMondayIds: {},
  mondayBoardIds: [...DEFAULT_MONDAY_BOARDS],
  mondayBoardNames: {},
  squadKeywords: {},
  campaignKeywords: {},
  chartGroups: { asset: [], type: [] },
  customHolidays: [],
  videoCategories: DEFAULT_VIDEO_CATEGORIES.map((c) => ({ ...c })),
  videoHub: { titleSource: 'youtube', defaultTheme: 'dark', hoverStyle: 'popup', peekDelay: DEFAULT_PEEK_DELAY, thumbSize: 'medium', coverRotate: DEFAULT_COVER_ROTATE, coverExcluded: [], specs: { sizes: [...DEFAULT_VIDEO_SPECS.sizes], lengths: [...DEFAULT_VIDEO_SPECS.lengths] } },
  hubVideos: [],
  publications: [],
  publicationView: { ...DEFAULT_PUBLICATION_VIEW },
}

/** Legacy fixed breakdown keys → their default display names, for migrating old data. */
const LEGACY_ASSET_KEYS: Record<string, string> = {
  image: 'Image',
  video: 'Video',
  publication: 'Publication',
  html5: 'HTML5 ad',
  gif: 'GIF / Motion',
}

/** Canonical display name for a stored breakdown key (maps legacy fixed keys to names). */
export function canonicalAssetName(key: string): string {
  return LEGACY_ASSET_KEYS[key] ?? key
}

/** Normalise a stored asset breakdown to name-keyed form (migrates legacy fixed keys). */
export function normalizeBreakdown(raw: Record<string, number> | null | undefined): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(raw ?? {})) {
    const key = LEGACY_ASSET_KEYS[k] ?? k
    out[key] = (out[key] ?? 0) + (Number(v) || 0)
  }
  return out
}

/** Fixed T-shirt sizes (effort/size scale), smallest → largest. */
export const SIZES: Size[] = ['XS', 'S', 'M', 'L', 'XL']

/** Sort order index for sizes. */
export const SIZE_ORDER: Record<Size, number> = { XS: 0, S: 1, M: 2, L: 3, XL: 4 }

export const SIZE_DESCRIPTIONS: Record<Size, string> = {
  XS: 'Very small / quick turnaround',
  S: 'Small',
  M: 'Medium',
  L: 'Large',
  XL: 'Very large / major effort',
}

/** Compact one-word size labels — for tight spots like the task-form size line. */
export const SIZE_SHORT: Record<Size, string> = {
  XS: 'Extra small',
  S: 'Small',
  M: 'Medium',
  L: 'Large',
  XL: 'Extra large',
}

/** Format a day count into a friendly turnaround label (e.g. 42 → "6 weeks"). */
export function formatDurationDays(days: number): string {
  const d = Math.max(0, Math.round(days))
  if (d === 0) return 'same day'
  if (d % 7 === 0) {
    const w = d / 7
    return `${w} week${w === 1 ? '' : 's'}`
  }
  return `${d} day${d === 1 ? '' : 's'}`
}

/** Coerce a stored size-durations value into a complete numeric map (defaults fill gaps). */
export function normalizeSizeDurations(raw: unknown): Record<Size, number> {
  const out: Record<Size, number> = { ...DEFAULT_SIZE_DURATIONS }
  if (raw && typeof raw === 'object') {
    for (const s of SIZES) {
      const v = (raw as Record<string, unknown>)[s]
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[s] = Math.round(v)
    }
  }
  return out
}

/** Heat-scale colours for sizes (cool → hot), used in charts. */
export const SIZE_COLORS: Record<Size, string> = {
  XS: '#94a3b8',
  S: '#00A9CE',
  M: '#FFB81C',
  L: '#F58220',
  XL: '#E61E2A',
}

/**
 * Heat colour for a per-unit effort, reusing the size heat scale (cool → hot).
 * Bands are ABSOLUTE durations, not relative to the other rates, so a bar keeps
 * its colour while a different asset type is being edited. Display only.
 */
export function effortHeatColor(hours: number): string {
  if (hours < 0.25) return SIZE_COLORS.XS // under 15 minutes
  if (hours < 1) return SIZE_COLORS.S // under an hour
  if (hours < HOURS_PER_WORKING_DAY) return SIZE_COLORS.M // under a day
  if (hours < HOURS_PER_WORKING_DAY * 3) return SIZE_COLORS.L // under three days
  return SIZE_COLORS.XL
}

/** Badge tone per size (matches Badge `Tone` values). */
export const SIZE_TONE: Record<Size, 'gray' | 'teal' | 'gold' | 'orange' | 'red'> = {
  XS: 'gray',
  S: 'teal',
  M: 'gold',
  L: 'orange',
  XL: 'red',
}

/**
 * Brand chart palette — RMIT red + navy with yellow as the third colour, then
 * tones of the same three families. Ordered so the first three are the brand
 * trio (red, navy, yellow) and adjacent entries alternate warm/cool. Light mode.
 */
export const CHART_COLORS_LIGHT = [
  '#E61E2A', // rmit red
  '#000054', // rmit navy
  '#FFB81C', // gold / yellow
  '#F1757F', // soft red (brand-300)
  '#4D4D8F', // mid navy (navy-300)
  '#94121B', // deep red (brand-700)
  '#26266F', // deep navy (navy-400)
  '#FFD37A', // light gold
  '#8080AF', // light navy (navy-200)
]

/**
 * Dark-mode palette: same red/navy/yellow families, but the near-black navies
 * are lightened so bars/slices don't blend into the dark navy background.
 */
export const CHART_COLORS_DARK = [
  '#FF4D58', // brighter red
  '#6C7BF0', // lifted navy → indigo
  '#FFC72C', // brighter gold
  '#F58AA0', // pink-red
  '#9AA0E0', // light indigo
  '#E61E2A', // rmit red
  '#7B7BC0', // mid indigo
  '#FFDE95', // light gold
  '#B3B3CF', // pale navy
]

/** Default palette (kept for any direct importers; light variant). */
export const CHART_COLORS = CHART_COLORS_LIGHT
