// ── Domain types for the RMIT Workload Report ──────────────────────────

/**
 * Requesting team (stakeholder). Editable in Settings, so it's a free string;
 * `DEFAULT_SQUADS` seeds the initial list and `stakeholderGroup()` still keys off
 * the "DOM"/"INTON" names for the demand chart.
 */
export type Squad = string

export type Half = 'H1' | 'H2'

/** T-shirt size representing the overall size/effort of a task. */
export type Size = 'XS' | 'S' | 'M' | 'L' | 'XL'

/** Breakdown of the total asset count, keyed by asset-type name (editable in Settings). */
export type AssetBreakdown = Record<string, number>

/** Time base a production rate is expressed against. */
export type RatePer = 'hour' | 'day' | 'week'

/**
 * Approximate production rate for ONE asset type — how many units the team
 * finishes per hour, per day, or per week.
 *
 * Drives the dashboard's Effort view, which weighs every deliverable by its
 * type's rate so slow, heavy work isn't read as unproductive next to quick,
 * high-volume work (a team might finish 300 photo edits a day but only 1 banner
 * every 2 days). Effort is DERIVED at render time: no task field, stored total or
 * export is affected, so editing a rate re-reads history rather than rewriting it.
 * Asset types with no rate contribute zero and are reported, never guessed.
 */
export interface AssetRate {
  /** Units finished in the `every` × `per` span. Always > 0 — an unset rate is an ABSENT key. */
  qty: number
  /** Length of the span, in `per` units — "3 assets per 2 days" is qty 3, every 2, per 'day'. Always > 0. */
  every: number
  per: RatePer
}

/**
 * Production rates keyed by asset-type NAME (matches `AppSettings.assetTypes`;
 * renames rewrite these keys and removals drop them, like the other name-keyed
 * maps in the app). An absent key means "not specified".
 */
export type AssetRates = Record<string, AssetRate>

/** One recorded change to the output rates (see `AppSettings.assetRatesLog`). */
export interface RateLogEntry {
  /** ISO timestamp of the save. */
  at: string
  /** Username that made the change; null when unknown. */
  by?: string | null
  /** Human-readable per-asset-type summaries — always at least one. */
  changes: string[]
}

/**
 * One GCMC function's slice of a task (Vietnam Design / Melbourne Design /
 * Production / Contents…). Work types, asset counts and an optional timeline are
 * captured per function; the task's top-level fields stay the COMBINED view so
 * every existing chart/export keeps working unchanged.
 */
export interface FunctionEntry {
  /** Work types this function performed on the task. */
  types: string[]
  /** This function's asset counts by asset-type name. */
  assetBreakdown: AssetBreakdown
  /** Sum of this function's breakdown (denormalized for convenience). */
  assetTotal: number
  /** Function-specific timeline — only meaningful when `timelineOn`. */
  timelineOn: boolean
  startDate: string | null
  endDate: string | null
}

/**
 * Per-function slices keyed by function NAME (matches `AppSettings.functions`;
 * renames rewrite these keys, like other name-keyed maps in the app).
 */
export type FunctionData = Record<string, FunctionEntry>

/** One entry in a task's edit log — appended on every create/edit, newest last.
 *  Lives ON the task row, so the log disappears with the task when it's deleted. */
export interface TaskLogEntry {
  /** ISO timestamp of the edit. */
  at: string
  /** Username that made the edit; null when unknown. */
  by?: string | null
  action: 'created' | 'updated' | 'imported'
  /** Human-readable field-level change summaries (empty for created/imported). */
  changes?: string[]
}

/** An image attached to a task (stored in Supabase Storage; `id` is the object name). */
export interface TaskImage {
  id: string
  url: string
  /** Pixel dimensions of the stored (compressed) image, for layout/aspect. */
  w: number
  h: number
}

/** A demo video, by link (YouTube or Vimeo) — never uploaded. Verified before it can be saved. */
/** A video's shape: tall (9:16 and the like), about square (1:1), or wide. */
export type VideoShape = 'vertical' | 'square' | 'landscape'

export interface ShowcaseVideo {
  id: string
  /** The link as given (normalised). */
  url: string
  provider: 'youtube' | 'vimeo'
  /** The provider's video id (used for the thumbnail and the embed). */
  videoId: string
  /** Title when the provider reported one at verification (Vimeo). */
  title?: string
  /** Thumbnail URL the provider reported at verification (Vimeo; YouTube's is derived). */
  thumb?: string
  /** Videos Hub category ids (from `AppSettings.videoCategories`) — one or more, required
   *  when the video is added. Ids, not names, so renaming a category never touches tasks.
   *  Absent on videos saved before categories existed. */
  categories?: string[]
  /** When the video was added (ISO date) — its "upload date" in the Videos Hub. */
  addedAt?: string
  /** Optional short description shown in the Videos Hub. */
  description?: string
  /** Other versions in the FA folder (not uploaded): sizes like "9:16", lengths like "15s"
   *  — picked from the presets in Settings → VideoView. */
  sizes?: string[]
  lengths?: string[]
  /** Its shape, asked of YouTube / Vimeo when it was added (absent on older videos). */
  shape?: VideoShape
  /** Its exact proportions, width ÷ height (e.g. 1.778 for 16:9, 1.2 for 6:5) — from the
   *  official YouTube Data API when it was added. The player is sized to this: no black bars. */
  ratio?: number
}

/**
 * A video shown in the Videos Hub that ISN'T on any task — added in the hub's own
 * Settings (signed-in only). YouTube only (the hub plays YouTube).
 */
export interface StandaloneVideo {
  id: string
  url: string
  videoId: string
  /** Shown in the hub — YouTube's title when added, editable. */
  title: string
  /** Videos Hub category ids (one or more). */
  categories: string[]
  /** Upload date (ISO YYYY-MM-DD) — what the hub's time filters use. */
  addedAt: string
  /** Final-artwork link — '' when none. */
  faUrl: string
  description?: string
  /** Who added it (the signed-in username). */
  addedBy?: string
  /** Other versions in the FA folder (see ShowcaseVideo.sizes / lengths). */
  sizes?: string[]
  lengths?: string[]
  /** Its shape, asked of YouTube when it was added. */
  shape?: VideoShape
  /** Its exact proportions (width ÷ height) — see ShowcaseVideo.ratio. */
  ratio?: number
}

/** Videos Hub display preferences (Settings → Videos Hub). */
export interface VideoHubPrefs {
  /** What a video is called in the hub: its YouTube title (default) or its asset line's name. */
  titleSource: 'youtube' | 'asset'
  /** Theme VideoView opens in for visitors who haven't picked one (their own choice wins). */
  defaultTheme: 'dark' | 'light' | 'system'
  /** Spec presets: the sizes and lengths a video can say it also comes in (FA folder). */
  specs: { sizes: string[]; lengths: string[] }
  /** Hovering a card (mouse only): a bigger pop-up player with details, or a silent preview in the card. */
  hoverStyle: 'popup' | 'card'
  /** Pop-up only: how long (ms) the mouse rests on a video before its pop-up opens. */
  peekDelay: number
  /** How big the video cards are in VideoView's rows and grids (computers; phones keep theirs). */
  thumbSize: 'small' | 'medium' | 'large'
  /** Home's featured cover moves on to the next one every this many seconds (0 = never). */
  coverRotate: number
  /** Videos kept OFF the cover (their HubVideo keys). Stored as exclusions, so every video —
   *  new ones included — can be a cover unless it's unticked in VideoView settings. */
  coverExcluded: string[]
}

/** A Videos Hub category: a stable id, a name and a Material Symbols icon name (e.g. "school"). */
export interface VideoCategory {
  /** Stable — videos store this, so the name can change freely. */
  id: string
  name: string
  icon: string
}

/**
 * One deliverable on a task: what it is, where its final artwork (FA) lives, and
 * the demo material that shows it. A stakeholder looking at the demo always has
 * the source beside it. The app holds LINKS only — never the artwork itself.
 */
export interface AssetLine {
  id: string
  name: string
  /** Final-artwork link (SharePoint, OneDrive, Drive…) — verified http(s); '' = not given yet. */
  faUrl: string
  /** Demo images: ids into the task's `images` (the stored files live there). */
  imageIds: string[]
  /** Demo videos, by YouTube / Vimeo link. */
  videos: ShowcaseVideo[]
  /** PDFs (PublicationShelf): the line IS a publication and each PDF one of its language
   *  versions — the first is the default. Files live in Cloudflare R2 (workers/publications). */
  publications?: PublicationFile[]
  /** The publication's details, when the line has PDFs. */
  publication?: PublicationInfo
}

/** A publication added straight to PublicationShelf (not on any task). */
export interface StandalonePublication {
  id: string
  title: string
  /** SharePoint (final artwork) folder; '' = none. */
  faUrl: string
  info: PublicationInfo
  /** Its PDFs — one per language; the first is the default. */
  variants: PublicationFile[]
  addedAt: string
  /** Who added it (the signed-in username). */
  addedBy?: string
}

/** One PDF of a publication — a language version — stored in Cloudflare R2. */
export interface PublicationFile {
  id: string
  /** Shown on its chip: "English", "中文 Chinese"… */
  language: string
  /** R2 keys, served by the publications Worker. */
  file: string
  cover: string
  pages: number
  bytes: number
  /** The name it downloads as. */
  downloadName?: string
  /** ISO date it was added. */
  addedAt?: string
}

/** A publication's details (on its asset line). */
export interface PublicationInfo {
  description?: string
  /** The year it's for (the page shows the latest years); null = undated. */
  year?: number | null
  /** Who it's for: Domestic, International… */
  audience?: string
  /** Languages that exist in the FA folder but aren't uploaded here. */
  otherLanguages?: string[]
  /** PublicationShelf categories (ids). */
  categories?: string[]
}

/** A task's asset lines (stored in `tasks.links`). */
export interface TaskLinks {
  lines: AssetLine[]
}

export interface Task {
  id: string
  /** Requesting team — one of the fixed Squad values. */
  squad: Squad
  /** Campaign name (extensible list, managed in Settings). */
  campaign: string
  /** Task booking code, e.g. "26.0629.A" (YY.MMDD.<seq>). */
  code: string
  /** Human-readable task name, e.g. "2026 Open Day". */
  name: string
  /** Work types (multi-select, extensible). */
  types: string[]
  /** Total assets required. */
  assetTotal: number
  /** Per-type breakdown of assets. */
  assetBreakdown: AssetBreakdown
  /** People who worked on the task (multi-select, extensible). */
  people: string[]
  /** ISO date (yyyy-mm-dd) or null. */
  startDate: string | null
  /** ISO date (yyyy-mm-dd) or null — may be left blank. */
  endDate: string | null
  half: Half
  /** T-shirt size / effort of the task. */
  size: Size
  /** Uploaded demo images (max 10). Stored in Supabase Storage; asset lines reference them by id. */
  images: TaskImage[]
  /**
   * Asset lines — each deliverable's name, FA link and demo images / videos. Absent
   * on tasks saved before lines existed. ⚠️ A save that omits it leaves the stored
   * lines untouched (see mappers.taskInputToRow).
   */
  links?: TaskLinks
  /** Freeform note — shown on hover in the task list. Optional. */
  note?: string
  /**
   * Per-function workload slices. `null`/absent = legacy task recorded before
   * functions existed — treated as belonging entirely to the legacy function
   * (Vietnam Design) and upgraded lazily the next time it's edited & saved.
   * The top-level types/assetBreakdown/assetTotal/startDate/endDate are always
   * the combined roll-up across functions.
   */
  functionData?: FunctionData | null
  /**
   * Draft = saved with only a name (required fields still missing). Shows faded
   * in the task list and contributes NOTHING to the dashboard (not even task
   * count). Cleared automatically when the task is completed and re-saved.
   */
  draft?: boolean
  /** User-flagged "starred" task — a personal marker for quick filtering. */
  starred?: boolean
  /** Linked monday.com item URL (e.g. https://rmit.monday.com/pulses/12345). */
  mondayUrl?: string
  /** Per-task edit log (newest last). Deleted with the task. */
  log?: TaskLogEntry[]
  createdAt: string
  updatedAt: string
  /** Username that created the task; null for tasks created before this was tracked. */
  createdBy?: string | null
}

/** Fields supplied when creating/editing a task (no system fields). */
export type TaskInput = Omit<Task, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>

/**
 * A GCMC function (team) that records workload — e.g. Vietnam Design. Configured
 * in Settings; each task-form tab shows only the work/asset types checked here.
 */
export interface FunctionConfig {
  name: string
  /** Preset color key (see FUNCTION_COLORS in constants) — drives the tab tint. */
  color: string
  /**
   * Work types this function offers on its tab. INCLUSION list: only these
   * appear (intersected with the master list). Newly added master types do NOT
   * auto-appear — users opt each function in from Settings. Renaming a master
   * type rewrites this list; removing one drops it here.
   */
  workTypes: string[]
  /** Asset types this function offers on its tab (same inclusion semantics). */
  assetTypes: string[]
  /** Associated people (PICs). When selected in task form, auto-enables this function tab. */
  people?: string[]
}

/**
 * A display-only bundle of chart items (asset types OR work types): its members
 * collapse into ONE named, coloured slice/column on the dashboard charts. Purely
 * presentational — tasks and the reference lists are untouched; clicking a
 * grouped slice still filters the task list by the member items.
 */
export interface ChartGroup {
  id: string
  name: string
  /** Hex fill for the group's slice + legend dot. */
  color: string
  /** Member item NAMES (asset-type or work-type names). */
  items: string[]
}

/** Dashboard chart display groups, split by the dimension they apply to. */
export interface ChartGroups {
  /** Groups for ASSET-TYPE charts (Asset mix, demand-by-asset). */
  asset: ChartGroup[]
  /** Groups for WORK-TYPE charts (Work type mix, demand-by-type). */
  type: ChartGroup[]
}

/** Who a team-defined holiday applies to. */
export type HolidayScope = 'melbourne' | 'vietnam' | 'all'

/**
 * A day (or run of days) the team is away that isn't a public holiday — a team
 * retreat, an office closure. Shown on the Calendar alongside the built-in
 * Melbourne / Vietnam public holidays and RMIT's Christmas closure.
 */
export interface CustomHoliday {
  id: string
  name: string
  /** ISO dates, inclusive. `end` >= `start`; a single day repeats `start`. */
  start: string
  end: string
  scope: HolidayScope
}

/** User-editable lists + app preferences. */
export interface AppSettings {
  squads: string[]
  campaigns: string[]
  types: string[]
  people: string[]
  assetTypes: string[]
  /**
   * Approximate production rate per asset type (Settings → Asset types → Output
   * rates) — see `AssetRate`. Empty by default; the dashboard's Effort view is
   * only offered once at least one rate exists.
   */
  assetRates: AssetRates
  /**
   * Edit log for `assetRates`, oldest first, capped at the most recent
   * `RATE_LOG_LIMIT`. Rates silently re-scale every hours figure on the dashboard,
   * so each save records who changed which rate and what it was before (see
   * lib/rateLog.ts). Absent on settings saved before this existed.
   */
  assetRatesLog?: RateLogEntry[]
  /** GCMC functions that record workload (task-form tabs). Order = tab order. */
  functions: FunctionConfig[]
  /** Days each task size adds to the start date when auto-filling the end date. */
  sizeDurations: Record<Size, number>
  /** When false, a group item (squad/campaign/type/asset-type/person) used by ≥1 task can't be removed. */
  allowRemoveUsed: boolean
  /** Map each person NAME → their monday.com user id (string). Used to auto-fill
   *  the "Persons in charge" from a monday item's Project-team column. */
  peopleMondayIds: Record<string, string>
  /** monday.com board ids the New Task auto-fill searches (all at once). Editable
   *  in Settings; the columns mapped are shared across boards (set via secrets). */
  mondayBoardIds: string[]
  /** Optional friendly NAME per board id (label only — the lookup still keys off ids). */
  mondayBoardNames: Record<string, string>
  /** Squad NAME → keyword list. When a task name contains any of a squad's keywords,
   *  the task form auto-selects that squad (first match wins; ignored if no match). */
  squadKeywords: Record<string, string[]>
  /** Campaign NAME → keyword list (same auto-select-on-name-match behaviour). */
  campaignKeywords: Record<string, string[]>
  /** Dashboard chart display groups (bundle asset / work types into one slice). */
  chartGroups: ChartGroups
  /** Team-defined holidays and closures (Settings → Holidays). See CustomHoliday. */
  customHolidays: CustomHoliday[]
  /** Videos Hub categories, in display order (Settings → Videos Hub). Videos pick one or
   *  more of these when they're added to a task's asset line. */
  videoCategories: VideoCategory[]
  /** Videos Hub display preferences (Settings → Videos Hub). */
  videoHub: VideoHubPrefs
  /** Videos added straight to the hub (not on a task) — the hub's own Settings. */
  hubVideos: StandaloneVideo[]
  /** Publications added straight to PublicationShelf (not on a task) — its own Settings. */
  publications: StandalonePublication[]
  /** PublicationShelf's title, description and categories (its Settings). */
  publicationView: PublicationViewPrefs
}

/** PublicationShelf's own settings. */
export interface PublicationViewPrefs {
  /** The big heading on the page ('' = the default). */
  title: string
  description: string
  /** In display order; publications pick from these. */
  categories: { id: string; name: string }[]
}

/** Empty breakdown helper. */
export const EMPTY_BREAKDOWN: AssetBreakdown = {}
