# GCMC Workload Report — Knowledge Base

A living reference for AI agents (and humans) working on this codebase. Read this
before making changes; it captures architecture, conventions, domain rules, and the
non-obvious gotchas that have bitten us. (This is the file some tools also look for as
`AGENTS.md` — it was renamed to `KNOWLEDGEBASE.md`; it's the single source of truth.)

---

## 1. What this app is

An internal **workload tracker for the RMIT Melbourne GCMC design team**, branded
**GCMC Dashboard** (formerly "Workload Report"). It records
"tasks" (design jobs), each with a booking code, campaign, requesting squad, work
types, an asset (deliverable) breakdown, assignees, dates, size, and a note. It
surfaces this as a **Dashboard** of charts, a filterable/sortable **Task List**, and a
**Settings** page for the editable reference lists.

Single-tenant. Runs against **Supabase** when configured, otherwise a
**localStorage** fallback so it works fully offline. Browsing is open to anyone
with the URL; a lightweight **username/password sign-in gates editing only**
(see §13).

---

## 2. Tech stack

- **React 18 + TypeScript**, built with **Vite**.
- **Tailwind CSS** (dark mode via the `class` strategy; semantic colors are CSS
  variables — see §9).
- **Recharts** for charts, **lucide-react** for icons.
- **React Router** (`/` dashboard, `/tasks` list, `/calendar`, `/help`, `/settings`, plus the
  chrome-free `/embed/item` monday Assets tab — see §26).
- **Supabase JS** for the cloud backend (realtime subscriptions included).

Run: `npm run dev`. Typecheck: `npx tsc --noEmit` (do this after every change — it's the
main safety net; there are no unit tests). Preview verification is done via the
`preview_*` tools.

---

## 3. Data layer & architecture

The app **only ever talks to a `Repository` interface** (`src/data/repository.ts`).
Two implementations:

- `LocalRepository` (`src/data/localRepository.ts`) — localStorage, seeds `SEED_TASKS`
  on first run, cross-tab sync via the `storage` event.
- `SupabaseRepository` (`src/data/supabaseRepository.ts`) — Postgres via supabase-js,
  realtime via `postgres_changes`.

`createRepository()` picks Supabase iff `isSupabaseConfigured()` (env vars present),
else Local. **Which backend is live matters for verification** — the preview usually
runs on Supabase, so writes hit the real DB.

`src/data/store.tsx` is a React Context (`useStore()`) that wraps the repo and holds
`tasks` + `settings` in state. All UI reads/writes go through it. It exposes:
`createTask, updateTask, deleteTask, deleteAllTasks, importTasks, populateSampleData,
saveSettings, renameListItem, removeListItem, refresh`, plus `live`/`backend`/`loading`.

`src/data/mappers.ts` converts between the Supabase row shape (snake_case) and the app
`Task` model (camelCase). **The `rowToTask` mapper is where breakdown normalization
happens** (see §6).

---

## 4. Domain model

`src/types.ts`:

- **`Task`** — `id, squad, campaign, code, name, types[], assetTotal, assetBreakdown,
  people[], startDate|null, endDate|null, half, size, images[], note?, functionData?,
  createdAt, updatedAt`. ⚠️ Since v0.3.0 the top-level types/assets/dates are the
  COMBINED roll-up across GCMC functions; the per-function slices live in
  `functionData` (null = legacy task, owned by Vietnam Design). See §19.
- **`TaskImage`** — `{ id, url, w, h }`. Up to 10 per task; the `id` is the Storage
  object name (`<id>.webp`), `url` is its public URL. See §15.
- **`TaskInput`** = `Task` without system fields (used for create/update).
- **`AppSettings`** — `{ squads[], campaigns[], types[], people[], assetTypes[],
  functions[], … }`. The user-editable reference lists. `Squad` is now just `string`
  (was a fixed union) — squads are editable like the others. `functions` is the
  GCMC-function config (see §19).
- **`AssetBreakdown`** = `Record<string, number>` — **keyed by asset-type NAME**
  (e.g. `{ "Image": 3, "Video": 1 }`), not fixed keys. See §6.

`src/constants.ts` holds the fixed/default data and helpers:

- **`DEFAULT_SQUADS`** — seeds `settings.squads` (INTON, DOM, Student Recruitment, BPX,
  RMIT VN, Alumni, Agent Management). **Squads are now user-editable** (add/rename/remove
  in Settings like the other lists; "Others" is the virtual fallback). `SQUADS` =
  `DEFAULT_SQUADS + 'Others'` (used by sample data / CSV default). `SQUAD_DESCRIPTIONS`
  is now just a best-effort tooltip lookup for the default squads (custom ones have none).
  ⚠️ `stakeholderGroup()` (demand chart) still keys off the literal names **"DOM"/"INTON"**
  — renaming those squads drops them into "Other Stakeholders".
- **`SIZES`** — `XS S M L XL`; `SIZE_COLORS` (heat scale), `SIZE_ORDER`, `SIZE_TONE`,
  `SIZE_DESCRIPTIONS`.
- **`SIZE_DURATION_DAYS` / `SIZE_DURATION_LABEL`** — turnaround per size from the GCMC
  T-shirt sizing guide (XS=1wk … XL=3–6mo). Drives end-date auto-fill.
- **`DEFAULT_CAMPAIGNS / DEFAULT_TYPES / DEFAULT_PEOPLE / DEFAULT_ASSET_TYPES`** and
  `DEFAULT_SETTINGS`.
- **`CHART_COLORS_LIGHT / CHART_COLORS_DARK`** — brand palette (RMIT red, navy, gold +
  tones). Index 0=red, 1=navy, 2=gold; dark variant lifts the navies so they don't
  vanish on the dark background.
- **`FALLBACK_ITEM = 'Others'`** and **`withFallback(list)`** — see §7.
- **`normalizeBreakdown` / `canonicalAssetName`** — legacy-key migration, see §6.

### Derived domain concepts

- **Task code**: `YY.MMDD.<seq>`, e.g. `26.0608.A`. `src/lib/taskCode.ts` parses it to
  an ISO date + sequence (`parseTaskCode`), builds it (`formatTaskCode`), and derives
  the **half** (`deriveHalf`: Jan–Jun = H1, else H2).
- **Legacy task code**: `VN<YY>-<DDMM>-<seq>`, e.g. `VN25-1802-A` → 2025-02-18
  (⚠️ date is **DD-then-MM**, the reverse of the current MMDD format). `parseTaskCode`
  detects it (`LEGACY_RE`) and returns `{ iso, seq, valid, legacy: true }`. It is
  **read-only** — used ONLY to auto-fill the start date (in the task form + paste-to-fill);
  we never build/rewrite/suggest legacy codes (`formatTaskCode`/`suggestCodeForDate` stay
  MMDD). When a legacy code is entered, TaskForm shows a small **"Legacy format"** badge
  under the code input next to "Booked {date}".
- **Stakeholder groups** (`src/lib/analytics.ts`): every squad maps to one of
  `DOMESTIC` (DOM), `INTON` (INTON), or `Other Stakeholders` (all the rest — incl. DOM SR /
  INTON SR, which are separate squads; see §28) via
  `stakeholderGroup()`. Used by the "Demand by stakeholders" chart.
- **Span** (`src/lib/span.ts`): `Total | By year | By half`. `filterBySpan(tasks, mode,
  year, half)` + `taskYears()` + `spanSuffix()`. Rendered by the shared
  `<SpanFilter>` component (used on Dashboard, Task List, and the backup modal).

---

## 5. Feature map (where things live)

- **Dashboard** (`src/pages/Dashboard.tsx`): span selector; a `lg:grid-cols-2
  xl:grid-cols-4` header row (2-up on `lg`, 4-up on `xl`) = 2 big hero StatCards
  (**Asset count** shows the **full** number via `toLocaleString()` with hint
  **"deliverables from {span}"** (`spanDesc`: "all time"/"2026"/"2026 H1"); **Task count**
  hint is a dynamic **"Across N campaigns"** = `summary.totalCampaigns` for the current
  span). Hero number size is responsive to the layout: `clamp(3rem,11vw,7rem)` at 2-up
  (`lg`) so it fills the wide cards, `xl:clamp(3rem,5vw,7rem)` at 4-up so full multi-digit
  numbers still fit the narrow cards. Both hero numbers use **`ui/AnimatedNumber`** — a
  true **odometer**: each digit is a vertical reel (0–9 stacked) that `translateY`s to the
  current digit with a **CSS transition**, so a value change rolls the digits vertically
  (with a top/bottom fade mask); commas render statically; container carries the
  `aria-label` (reels are `aria-hidden`). CSS transitions apply their end state even when
  the tab is hidden, so the value is never stale (but the roll is only visible in a
  visible browser — not in the hidden preview). Honours `prefers-reduced-motion`.
  Same-length changes roll; a digit-count change remounts the reels (keyed by length). Then a **Task sizes** headline card (`bySize` badges + bold counts +
  `Shirt` icon) + a **Tasks by squad** card. (Total campaigns was removed;
  the per-size breakdown moved out of the Task-count card into the Task-sizes card.) Then a
  row (`lg:grid-cols-2 xl:grid-cols-4`):
  Workload-across-the-year area chart + **Asset mix** donut + **Work type mix** donut
  (`countByMulti(filtered,'types')`, same `DonutChart` style as Asset mix) + optional
  **Tasks by person** (HBar); then Tasks-by-campaign + Asset-count-by-campaign stacked
  next to a tall **Demand by stakeholders** stacked bar. **Tasks by person is hidden by
  default** (`showTasksByPerson` pref); when hidden, the Workload card takes
  `lg:col-span-2 xl:col-span-2` so it gets the freed width. The chart display options
  (demand dimension Work/Asset type; hide Always On/BAU/Others in the campaign charts;
  show/hide Tasks by person) are NOT on the dashboard — they live in **Settings →
  Dashboard**, backed by `src/lib/dashboardPrefs.ts` (localStorage `mwr.dashboardPrefs`,
  reactive external store). Defaults: demand **Asset type**, common campaigns **hidden**,
  Tasks-by-person **hidden**.
- **Dashboard comparison mode**: the header "Compare" toggle swaps the span filter for
  **{target select} over {source select}** year pickers (defaults: target = latest data
  year, source = target − 1; source can never equal target) and the count reads
  "{target} vs {source} tasks". Everything is phrased **"{target} over {source}"** (e.g.
  "2026 over 2025") — stat-card labels ("Asset count · 2026 over 2025"), the workload-chart
  badge, and chart subtitles. Effects: hero StatCards get a `delta` (`ui/TrendDelta.tsx` —
  % vs source; "New" when no baseline). Sizes: `sm`/`md` use a single `animate-bounce`
  chevron; **`lg` is the prominent variant** (used on the Total-assets card) — an infinite
  **chevron escalator** (`animate-chevron-rise`/`-fall` keyframes in `index.css`,
  reduced-motion-guarded) that moves up for an increase / down for a decrease, with a
  24px % — while the card's `hint` keeps the full "{cur} vs {src} deliverables in {year}"
  numbers. Labels change to "Assets · {year}" etc.;
  the workload chart overlays the source year as a second line (themed navy, legend
  labels both years — `compare` prop on `AreaTrendChart`); the Asset-mix donut legend
  gets per-type deltas (`compare` prop). **Tasks/Assets-by-squad** (the `RankedBars` cards)
  now compare too: each row shows a % `TrendDelta` before the value + a thin source-year
  tick on the bar (subtitle "… (bar)", `squadCompareSuffix`); single-year mode is unchanged.
  Tasks-by-person is still unchanged. The two campaign VBarCharts and the demand
  StackedBarChart render **split columns** (source faded 0.45, left of target) and **hide
  categories not in both years** (inner join). **Match range** (`ytd`, default on) limits
  BOTH years to Jan 1→today for a fair same-period compare (drives `todayMD`); when on, the
  workload chart **zooms its x-axis to Jan→now** (`fillToNow`, hides the "Now" line) so the
  drawn range fills the width. ⚠️ Recharts gotcha: `legendType="none"` did NOT keep faded
  bars out of the Legend — the stacked chart passes an explicit `payload` to `<Legend>`.
- **Task List** (`src/pages/TaskList.tsx`): prominent search, span selector, four
  **multi-select** filters (squad/campaign/people/size), sortable columns, row → edit
  modal, per-row delete, a note **hover icon**, and the **Import & Backup** button.
  **Paginated at `PAGE_SIZE = 50`**: the `filtered` (filter+sort) result is sliced into
  pages and the `<Pagination>` footer shows only when `filtered.length > 50`. `page` resets
  to 1 on any filter/search/sort change (an effect keyed to those, NOT to `tasks`, so a live
  task update doesn't yank your page); `currentPage` is clamped to the page count so a
  shrinking result set never strands an empty page. Header reads "Showing X–Y of N",
  followed by two **filter-set roll-up pills** from a single `summary` memo over `filtered`
  (NOT `paged` — they must not move when you page): total **assets** (bold, tabular-nums)
  and the **date span** `earliest start → latest end` with a `CalendarRange` icon. The
  assets figure sums the same `t.assetTotal` the Assets column prints, so it always
  reconciles with the rows on screen and inherits the function-slice narrowing for free
  (`filtered` descends from `fnTasks`). Dates compare as ISO strings (yyyy-mm-dd = date
  order); null start/end are skipped, and the span pill is dropped entirely when the whole
  set has neither. Both pills sit inside the "no tasks" `else` branch, so an empty result
  shows just "No tasks".
  Signed out, rows still open — but as a **read-only `TaskDetails`** view
  (`src/components/TaskDetails.tsx`, modal titled "Task details"), not the editable form;
  the Actions column and Import & Backup are hidden. `TaskDetails` is a clean scannable
  layout (NOT a mirror of the form): identity header with heat-coloured size + squad +
  half badges, a subtle-boxed meta grid (campaign/start/end, plus a computed **Duration**
  cell when an end date is set), then divider-separated sections for work types, asset
  breakdown (chips + total pill), people, and the **note (only when present)**. See §13.
- **Task form** (`src/components/TaskForm.tsx`): shared by New Task (via
  `NewTaskModal`/`useNewTask`) and Edit (from Task List). Big feature surface — see §8.
- **Import & Backup** (`src/components/ImportBackupModal.tsx`): CSV import (clean-load vs
  merge) + span-scoped CSV backup.
- **Settings** (`src/pages/Settings.tsx`), top→bottom — every section a collapsible
  `CollapsibleSection` (open state in localStorage `mwr.settings.*Open`): **Groups** (open by
  default; a master `Card` whose nested editor cards use `className="bg-subtle"` so they
  read as tiles inside the panel), **Dashboard** (chart-display toggles + chart groups),
  **Holidays & closures**, **monday.com boards** (lookup builds only) and **Year snapshots**
  (§16; Create button inside the body) — the last two closed by default; then the
  **Version** card (current `v{__APP_VERSION__}` + a collapsed-by-default "What's new" toggle
  showing the latest release notes only — data in `src/lib/changelog.ts` `APP_VERSION`/`CHANGELOG`;
  to release, bump package.json + prepend an entry). Settings/controls render as tinted `PrefRow`s (`bg-subtle`, `font-medium` title)
  so they read as distinct from the bold `CardHeader`/section titles — don't restyle a setting
  to look like a heading. `PrefRow`/`Switch`/`CollapsibleSection` are the shared building blocks.
- **Groups section**: five `ListEditor`s (**squads**/campaigns/work types/asset types/people)
  with add/rename/remove + a locked **"Others"** fallback row, plus a locked Task-sizes card
  (`SizeDurationsCard`). Squads are rename/remove-locked for **DOM & INTON** (`locked` prop, since
  `stakeholderGroup()` in `lib/analytics.ts` keys the demand chart off those literal names) — BUT
  their auto-select **keywords stay editable**: `ListEditor`'s locked-row branch still renders the
  keyword Tag button (guarded by `onKeywords`), just not rename/remove. At the top of the section is the governance toggle
  **"Allow removing groups already associated with tasks"** (`settings.allowRemoveUsed`, default
  **off**): when off, `ListEditor.requestRemove` **blocks** removing an item with `usage>0` (shows
  a "can't remove — turn on the setting" modal); when on, removing a used item pops the
  reassign-to-"Others" confirm. **Removal ALWAYS confirms now — even a 0-task item** (the
  confirm modal's copy + button switch to a simple "no tasks use it" variant); nothing in the
  Settings lists is deleted without a warning. `MondayBoardsCard` removal likewise confirms. Items shown
  **alphabetically** (`sortAlpha`); `withFallback()` sorts (Others last) so the task form/charts
  list A→Z too. Every capped, scrollable list (`ListEditor`, `FunctionsCard`, `MondayBoardsCard`)
  gets a **bottom scroll-fade hint** via `useScrollFade` (a ref hook, top of Settings.tsx): it
  toggles the `.is-scroll-faded` mask (index.css) on the `<ul>` **only while more content sits below
  the fold** (recomputed on scroll + ResizeObserver + MutationObserver), so the last row is crisp at
  the bottom and unscrollable lists get no fade. The whole page requires sign-in. NOTE: the old **Data backend** card and
  **Developer/danger zone** were removed from the UI (`store.populateSampleData`/`deleteAllTasks`
  still exist, unsurfaced).
- **Charts** (`src/components/charts.tsx`): `AreaTrendChart, DonutChart, VBarChart,
  HBarChart, StackedBarChart`, **`RankedBars`** (axis-free inline list — each row is a
  single line: label · filled track · value; used for "Tasks by squad"), `NotEnough`, and
  the `WrappedTick` helper (wraps long x-axis labels onto multiple lines instead of
  angling them). The hero **StatCard `xl`** number is `text-[clamp(2.75rem,4.5vw,5rem)]`
  (deliberately kept modest so the top stats row stays short).
- **Layout/Sidebar** (`src/components/Layout.tsx`, `Sidebar.tsx`): sidebar holds brand
  + nav + the **New Task** button (sign-in only, under a subtle separator); header holds
  the page title, a current-year box, the theme toggle, and the **sign-in / account
  button** (signed in → opens the Account panel, see §13). Sidebar is **responsive**:
  icon-only 68px rail below `md`, full 240px at
  `md+` (labels/brand text `hidden md:*` — don't drop these classes; losing them once
  broke mobile). ⚠️ **Tailwind arbitrary-width gotcha**: the aside width toggles between
  `w-[68px]` and `md:w-60`; keep exactly ONE `md:w-*` per branch (see the ternary) —
  piling conflicting `md:w-*` into one className lets source-order decide and breaks
  unpredictably. **Collapse is desktop-only**: a small circular chevron
  (`ChevronLeft`/`ChevronRight`) straddles the sidebar edge, hidden below `md`
  (`hidden md:flex`); on mobile the sidebar is a fixed rail that **can't collapse** (the
  `collapsed` state only applies at `md+`). State lifted into Layout, persisted in
  localStorage `mwr.sidebar`. **Collapsed (desktop) = the 68px icon rail** (nav icons
  only, NOT width 0) — `collapsed` forces rail mode at all widths by dropping the `md:`
  "full panel" classes (the `railOnly()` helper + `hideLabel` in Sidebar). When collapsed
  the rail **drops its brand row** (logo + name) and the header shows them instead —
  a `{collapsed && …}` block in Layout renders the logo + "GCMC / Dashboard" before
  the page title (only at `md+`), so the brand never appears twice. The brand row's space
  is **reserved (`md:invisible`)** when collapsed so the nav icons don't shift up.
  **Clicking the sidebar background toggles collapse/expand** (the `<aside>` has
  `onClick={onToggle}` + `cursor-pointer`); nav links and the New Task button
  `stopPropagation` so they navigate/open without toggling. **Logo rule**: dark
  backgrounds → `RMIT_red.svg` (white+red), light backgrounds → `RMIT_full.svg` (red+navy).
  The sidebar sits on the dark `--sidebar` bg in both themes so it always uses
  `RMIT_red.svg`; the collapsed **header** brand swaps by theme
  (`RMIT_full` light / `RMIT_red` dark via `dark:hidden`/`hidden dark:block`).
  (`RMIT_white.svg` is unused.) The header also exposes a **header-slot context**
  (`useHeaderSlots()`): a page can inject `left`/`right` nodes into the header via an
  effect (clearing on unmount). The Dashboard uses it to render the **Live badge**
  (left) and the **span selector + task count** (right) in the header bar instead of a
  body row. The header is a **`flex-wrap` bar**: on wide screens it's one row (title left,
  slots + controls right via `order` + `ml-auto`); when space runs out it wraps the
  `slots.right` cluster (`order-3 w-full sm:order-2 sm:w-auto`) to a second full-width
  row. On mobile the year box and Live badge are hidden (`hidden sm:*`) to keep the top
  row compact. The sidebar's bottom-left footer (**expanded only**) shows **"RMIT GCMC
  Team"** and the app version below it.
- **App version**: `package.json`'s `version` is the single source of truth; `vite.config.ts`
  injects it via `define` as the global **`__APP_VERSION__`** (typed in `vite-env.d.ts`),
  rendered as `v{__APP_VERSION__}` in the sidebar footer. Bump `package.json` to change it
  (Vite config change → dev server auto-restarts).

---

## 6. Asset breakdown: name-keyed + legacy migration ⚠️

Asset types are **user-editable** (Settings → Asset types), so a task's
`assetBreakdown` is keyed by the asset-type **display name** (`{ "HTML5 ad": 4 }`), not
fixed keys.

**But older data (and the DB default) used fixed keys** (`image, video, publication,
html5, gif`). We migrate on read, not in place:

- `normalizeBreakdown(raw)` maps legacy keys → names (`html5` → `HTML5 ad`) and is
  applied in **`rowToTask`** (Supabase) and **`LocalRepository.listTasks`**. So the app
  always sees name keys, but **the DB may still hold legacy keys**.
- Because of that, **renaming/removing an asset type must match by canonical name**:
  `renameValue('assetBreakdown', …)` in both repos iterates every task and renames any
  key whose `canonicalAssetName(k)` equals the target (so it catches both `html5` and
  `HTML5 ad`), summing on collision. If you only checked `oldValue in breakdown`, legacy
  data silently fails to migrate and counts drop to 0. This bug bit us once — don't
  reintroduce it.

Analytics that iterate a fixed list (`assetsByType`, `demandByStakeholderAssetType`)
take the asset-type list as a param; the Dashboard passes `withFallback(settings.assetTypes)`.

---

## 7. The "Others" fallback

Every editable list (campaigns/types/people/assetTypes) has a **reserved, uneditable
`"Others"`** item (`FALLBACK_ITEM`). It is **not stored in the settings arrays** — it's
appended virtually by `withFallback()` (which **sorts the real items alphabetically** via
`sortAlpha` and keeps Others last) and rendered as a locked row (no edit/remove) in
Settings' `ListEditor`.

Purpose: **nothing gets orphaned on delete.** `store.removeListItem(key, value)`:
1. `renameValue(field, value, 'Others')` — reassigns every task using `value` to
   "Others" (scalar campaign; merges into arrays for types/people; merges breakdown keys
   for asset types).
2. Removes `value` from the settings list.

`"Others"` is also a selectable option in the task form (campaign select, type/people
multi-selects, and as an asset-breakdown field) and appears in charts when it has data.

---

## 8. Task form behaviors (`TaskForm.tsx`)

- **Combined code+name field** (`CodeNameField`, replaces the old two-box row): ONE box holds
  the code as a colour-coded **chip** (green valid / amber legacy / red error; × clears, click
  re-opens for edit) + the name. Typing/pasting `"[26.0608.A] Some name"` lifts the bracket into
  the chip **only when it's a real code** (`parseTaskCode` valid) — misc prefixes like
  `[2026 H2 BPX VE]` stay part of the name — and auto-fills the start date (+ half). The monday
  **auto-fill** button sits inline on the right of this field (see §18).
- **Code notices**: live "wrong format" / "duplicate code" errors; the code is **optional** (if
  present it must be valid & unique). Each field's label carries a red dot, turning **green** when
  auto-filled from monday (`.is-filled`, tracked by `filled: Set` in `TaskForm`; reverts on edit).
- **End-date auto-fill**: `startDate + SIZE_DURATION_DAYS[size]` fills the end date
  until the user edits it (`endDateTouched`). A green "Auto-set from {size}" note shows;
  a "⚡ Auto-set …" button re-applies it after a manual override.
- **Asset breakdown**: one input per `withFallback(settings.assetTypes)`; total is the
  live sum (shown in a pill). Each `AssetInput` offers three ways to change a value:
  type a number **or basic math** (e.g. `3+2`, evaluated on blur/Enter via `evalMath`);
  **mouse-wheel on hover** (no focus needed) via a **non-passive** wheel listener (React's
  `onWheel` is passive, so it couldn't `preventDefault` page scroll); and small **▲▼ stepper
  buttons** for ±1 (`tabIndex={-1}` + `onMouseDown` preventDefault so they don't grab focus
  or trigger the wrapping `<label>`; floored at 0). The number field keeps a fixed width so
  the steppers/label never squeeze the digits.
- **Validation guards** (`validate()`): everything required **except the end date**;
  **total assets must be > 0**. The submit button is disabled (greyed) until valid.
- **Delete** ("Remove task", bottom-left, edit mode only) routes through the shared
  delete-confirm modal.

---

## 9. Styling & theming

- **Semantic color tokens are CSS variables** in `src/index.css`, flipped by the `.dark`
  class: `--ink, --muted, --faint, --surface, --card, --subtle, --line, --sidebar`, and
  `--chart-*`. Tailwind maps them (`bg-card`, `text-ink`, `border-line`, …).
- **Brand colors**: `rmit-red #E61E2A`, `rmit-navy #000054`, plus `brand`/`navy` scales
  and `accent` (gold/teal/etc.) in `tailwind.config.js`.
- **Sidebar** uses `--sidebar` (light: `#000054`; dark: `#0b0b32`, a calm dark navy that
  harmonizes with the surface while a right `border-line` keeps it distinct).
- **Charts** are theme-aware via `useChartColors()` (returns the light/dark palette).
  Big hero StatCard numbers are `text-rmit-navy` in light, `text-ink` in dark.
- Reusable UI in `src/components/ui/` (Card/CardHeader, Modal, MultiSelect, StatCard,
  Badge). `Modal` closes on backdrop click and Escape. `MultiSelect` supports
  `overflowCollapse` (chips collapse to "+N" only when they don't fit).
- Helpers in `src/lib/format.ts`: `cx` (classnames), `compactNumber` (1.2k),
  `formatDate`, `addDaysISO`, `todayISO`, `toMessage` (readable errors incl. Supabase).

---

## 10. Supabase schema & migrations ⚠️

`supabase/schema.sql` is the source of truth; it's **idempotent** (`create table if not
exists`, `add column if not exists`). Two columns were added after the initial schema —
**an agent adding a new persisted field must add an idempotent `alter` and tell the user
to run it**, because a write including an unknown column fails:

- `settings.asset_types text[]` — for editable asset types.
- `settings.squads text[]` — for editable squads. **Guarded**: `SupabaseRepository.saveSettings`
  retries the upsert without `squads` if the column is missing (`isMissingSquadsColumn`),
  so editing the *other* lists never breaks pre-migration; squad edits just don't persist
  until `schema.sql` runs (reads fall back to `DEFAULT_SQUADS`).
- `tasks.note text` — for the task note. **Guarded**: `SupabaseRepository`
  create/update retry without `note` if the column is missing (see `isMissingNoteColumn`
  / `stripNote`), so task saves never hard-break pre-migration; the note just doesn't
  persist until the migration runs.
- `app_users` table — accounts for the sign-in gate (see §13). **Guarded**: signing in
  before the migration shows a friendly "run schema.sql" message (codes `42P01` /
  `PGRST205`), everything else keeps working.
- `tasks.images jsonb default '[]'` — task images (see §15). **Guarded**: create/update
  retry without `images` if the column is missing (`isMissingImagesColumn` / `stripImages`).
  Also adds a **Storage bucket + policies** (`task-images`) — re-running `schema.sql`
  creates them; until then uploads fail (surfaced inline in the form) but everything else
  saves.
- `settings.allow_remove_used boolean default false` — the Groups removal-guard toggle (§5).
  **Guarded**: `saveSettings` retries the upsert without it (`isMissingAllowRemoveColumn`), so
  saving other settings never breaks pre-migration; reads fall back to `false`.
- `snapshots` table + **private `snapshots` bucket** + policies + faithful restore — see §16.
  **Guarded**: `listSnapshots` returns `[]` on missing-table (`42P01`/`PGRST205`); creating
  shows a friendly "run schema.sql" message.
- ~~`showcases` table~~ — Showcase was removed (§17); `schema.sql` no longer creates it.

`asset_breakdown` is `jsonb`, so changing the breakdown shape needs no schema change.

---

## 11. CSV import/export (`src/lib/csv.ts`)

- **Export**: core columns + one column per asset type + a `Note` column. Filename is
  span-tagged (`gcmc-workload-2026-H1-<date>.csv`).
- **Import** (`parseTasksCsv`): validates the **core** headers only; **any non-core
  column is treated as an asset type** (so files with different asset sets still
  import), `Note` is optional (older backups without it still import). `assetTotal` is
  recomputed from the asset columns.
- Import modes via `store.importTasks(inputs, mode)`: `'replace'` (wipe then load) or
  `'merge'` (update matching codes, add new).

---

## 12. Gotchas & lessons learned

- **Legacy breakdown keys** — see §6. Match asset-type operations by `canonicalAssetName`.
- **Supabase column migrations** — see §10. New persisted fields need an idempotent
  `alter` + a heads-up to the user; guard writes if a hard-break is unacceptable.
- **Tailwind config changes don't hot-reload reliably** in the dev server. For a new
  color, prefer a **JIT arbitrary value** (`bg-[var(--sidebar)]`) which regenerates on
  source save, or restart the dev server for a new theme token.
- **React state batching in synthetic tests**: firing several `input`/`wheel`/`click`
  events in one `preview_eval` reads stale state (no re-render between them). Fire one
  event per eval, or accept that only the last applies. Real user interactions are fine.
- **`preview_screenshot` has been flaky** this project (timeouts even when the app is
  healthy). Verify via `preview_eval` DOM inspection when screenshots hang; the
  `<Layout>`/`<App>` error entries in `preview_console_logs` are usually **stale HMR
  artifacts** — check the module-hash timestamp, and confirm health by reloading and
  querying the DOM (cards render, no error-boundary fallback text).
- **The "Workload across the year" chart is intentionally decoupled from the span
  filter** — it always shows a full 12 months of ONE year, driven by `chartYear` (NOT
  `activeYear`): in **Total** mode `chartYear` = the latest data year (`years[0]`), so a
  year left sticky in `year` state from a prior "By year" pick doesn't leak in; in
  year/half/compare it follows the selected/target year. A header badge shows that year
  (or `{srcYear} vs {activeYear}` in compare mode). Fill is a red opacity-fade gradient.
  When viewing the current (incomplete) year the line is **cut off at "Now"** (nothing drawn
  past the current month). `fillToNow` (`compare ? ytd : true`) then **zooms the x-axis to
  Jan→now** (`xMax = nowFrac`, filtered ticks, task dots remapped via `xScaleMax`) and hides
  the redundant "Now" line, so the elapsed range fills the width. **`useToday()`** (in
  `Dashboard.tsx`, 60s poll) makes every "today"-relative view — match range, the "Now"
  month, the current-year default — refresh at **midnight without a reload** (kiosk-safe).
  `animKey` (compare / `fillToNow` / fitted-scale / data) remounts the areas + dots so their
  L→R entrance replays on any of those changes.
- **Long chart x-axis labels wrap** (via `WrappedTick`) rather than angling.

---

## 13. Sign-in gate (view-for-all, edit-for-users)

`src/lib/auth.tsx` (`AuthProvider` / `useAuth()` → `{ user, canEdit, signIn, signOut,
updateAccount }`):

- **Not real security** — the anon key still has full DB access; this is a UX gate for
  an internal tool. Passwords are SHA-256-hashed client-side (`crypto.subtle`) and
  matched against the **`app_users`** table (Supabase) or a **local fallback account**
  (localStorage `mwr.localAccount`, defaulting to the built-in one). Default credential
  either way: **admin / gcmc2026**.
- **Session** persists in localStorage `mwr.session` ({ username }) and is restored on
  load without re-verification.
- **Self-service account change** (`updateAccount`, surfaced in the **Account panel** —
  `src/components/AccountModal.tsx`, opened from the header account button, NOT on the
  Settings page): verifies the current password, then updates the username and/or
  password — in `app_users` (Supabase) or `mwr.localAccount` (local). It re-writes the
  session so you stay signed in. ⚠️ The Supabase update uses
  `.update(patch).eq(...).select()` and **throws if 0 rows come back**, because an
  RLS-blocked update returns no error but changes nothing — without the `.select()`
  check it would falsely report success. Requires the **`for update` RLS policy** on
  `app_users` (added to `schema.sql`); until the user re-runs it, the panel shows
  "account changes are blocked — re-run schema.sql".
- **What `canEdit` gates**: Settings nav item + `/settings` route (redirect to `/`),
  the sidebar **New Task** button, the dashboard empty-state CTA, the task-list Actions
  column + **Import & Backup**, and the task modal's mode (editable `TaskForm` vs
  read-only `TaskDetails`). Anonymous visitors can still browse the Dashboard (incl. the
  span selector) and the Task List (search/filters), and **open a task row to view its
  details read-only** — they just can't change anything.
- The header button after the theme toggle is the entry point: signed out → `LogIn`
  icon opens `LoginModal`; signed in → `UserCog` icon + username opens the **Account
  panel** (`AccountModal`), which holds the username/password form **and the Sign out
  button** (there is no separate sign-out button in the header).

## 14. Working conventions

- After edits, run `npx tsc --noEmit`. It catches missing lucide icon exports, prop
  mismatches, etc.
- Match the surrounding code style (Tailwind utility classes, `cx()` for conditional
  classes, small focused components in `components/ui/`).
- When a change is browser-observable, verify with the preview tools (start the `dev`
  server, reload, inspect the DOM / console). Don't rely on screenshots alone.
- Destructive/data-writing verification (create/import/delete) runs against the user's
  live Supabase — clean up test data afterward and don't populate/delete without cause.

## 15. Task images (Supabase Storage)

Tasks can carry up to **10 images** (`task.images: TaskImage[]`). (Originally groundwork
for Showcase mode, since removed — §17; images stand on their own.)

- **Storage, not the DB.** Images live in a **public** Supabase Storage bucket
  **`task-images`**; only `{ id, url, w, h }` descriptors are stored in the `tasks.images`
  jsonb column. Free-tier Storage (~1 GB) easily holds thousands of compressed images.
- **Client-side WebP compression** (`src/lib/image.ts` → `compressToWebP`): downscales to
  ≤1600px longest edge and re-encodes to WebP (q0.82), typically ~100–300 KB. Dependency-
  free (canvas). Animated GIFs are flattened to a static first frame.
- **Repository surface** (`Repository`): `readonly supportsImages` (Supabase `true`, Local
  `false`), `uploadImage(blob, w, h) → TaskImage`, `deleteImage(id)`. Supabase impl uses
  `storage.from('task-images')`; filenames are `crypto.randomUUID() + '.webp'`.
  **Supabase-only**: the local backend throws on upload; the form gates the UI on
  `store.supportsImages` and shows a "requires Supabase" hint instead.
- **UI**: to keep the busy form uncluttered, images live behind a **yellow "Demo Images"
  button in the Assets section header** (amber styling + amber count badge). Clicking it swaps the
  form body for a self-contained **Demo panel** (an `imagesOpen` view-swap *inside* the same
  modal, with "← Back to task" + "Done" buttons — NOT a nested modal, which would double-fire
  Escape): an "Add" tile + thumbnail grid with hover ×. Uploads happen immediately (path is
  UUID-based, so it works for unsaved/new tasks); the `images` array rides through the normal
  `TaskInput`/create/update path (mappers handle the column). **Clicking a thumbnail opens it
  in a full-screen `ui/ImageLightbox`** (z-[60] over the modal; Escape captured so it closes
  only the lightbox). `TaskList` shows the image-count icon **in the Assets column** (beside
  the asset total); the read-only `TaskDetails` shows a "Demo Images" gallery that opens the same
  lightbox.
- **Orphan cleanup (best-effort).** Storage deletes are **deferred to save/cancel** so
  cancelling truly discards changes. TaskForm tracks `sessionIds` (uploaded this session)
  + `initialIds`; on **save** it purges `(initial ∪ session) − final`, on **cancel/unmount**
  it purges all `sessionIds`. A `finalized` ref (set true up-front on submit, reset on
  failure) stops the modal-close unmount from deleting just-saved images. `store.deleteTask`
  / `deleteAllTasks` also purge the deleted tasks' images. A hard browser-close mid-edit
  can still orphan a file (rare; a periodic sweep could be added later).
- **CSV** carries only an image **count** column (images aren't in CSV); a **merge** import
  preserves each matched task's existing images (`store.importTasks` sets `images: match.images`).
- **Storage limits & the R2 escape hatch.** Supabase Free ≈ **1 GB storage + ~5 GB egress/mo**
  (DB is separate — we keep images out of it). With WebP compression, storage size won't be
  the first wall; **egress** (image views) is. When a limit is hit,
  new uploads just error inline in the Demo panel (task saves are unaffected) and Supabase
  restricts the Free project (no surprise bill; existing files kept). Watch **Reports → Usage**.
  If egress climbs, the escape hatch is **Cloudflare R2** (10 GB free, **$0 egress**,
  S3-compatible): keep Supabase for DB/auth/realtime, move only the images bucket — the
  `Repository.uploadImage/deleteImage` seam localises the change, but R2 needs a small Worker
  to mint presigned upload URLs (browser can't hold R2 secrets) + a custom domain for reads.
  Also note: Supabase Free **pauses a project after ~7 days idle** — a separate long-term
  concern that moving storage doesn't fix.

## 16. Year snapshots

> Snapshots also carry each task's Assets-tab board (`assetBoards`) — see §26 "Kept consistent".

Freeze the entire workload state — all tasks + settings + the tasks' demo images — into a
**self-contained JSON**, managed from a **"Year snapshots" card** at the bottom of Settings
(`SnapshotsCard` in `src/pages/Settings.tsx`). Per-year archive + rollback.

- **`src/lib/snapshot.ts`** — the types + helpers. `SnapshotMeta` (lightweight list row),
  `SnapshotImage { origId, w, h, dataUrl }` (base64), `SnapshotPayload { meta, tasks, settings,
  images }`. Helpers: `fetchAsDataUrl` (fetch→blob→FileReader base64), `dataUrlToBlob`,
  `downloadJson`, `snapshotFilename`, `formatBytes`, and **`buildPayload(tasks, settings, input,
  createdBy, onProgress)`** which embeds every task image (progress-reported; a failed fetch is
  skipped so the snapshot still saves). **`ADMIN_PASSWORD = '777776'`** lives here (client-side
  gate for revert, same posture as §13).
- **Images embedded (base64):** snapshots are self-contained and survive later deletions; the
  downloaded JSON is portable. Cost: each snapshot duplicates image bytes (+~33%) — ties into the
  §15 storage note; delete old ones.
- **Persistence (Repository, both impls):** `listSnapshots`, `saveSnapshot(payload)`,
  `loadSnapshot(id)`, `deleteSnapshot(id)`, plus **`restoreTasks(tasks: Task[])`** — a *faithful*
  replace-all that preserves `id/createdAt/createdBy` (via `mappers.taskToRow`), unlike the
  `TaskInput` create paths. Supabase: JSON blob in a **private `snapshots` bucket** (`<id>.json`,
  read via `.download()`) + a `snapshots` **metadata table** for the list. Local: `mwr.snapshots`
  (meta list) + `mwr.snapshot.<id>` (payload) in localStorage; no images (local has none).
- **Store:** `snapshots` state (loaded best-effort in `refresh`), `createSnapshot(input,
  onProgress)`, `revertSnapshot(id, onProgress)`, `deleteSnapshot(id)`, `downloadSnapshot(id)`.
  **Revert** = load payload → (Supabase) re-upload each embedded image via `uploadImage` → build
  `origId → TaskImage` map → remap `task.images` → `restoreTasks` + `saveSettings` → purge the
  old (replaced) tasks' images from storage.
- **UI:** "Create snapshot" opens a modal (year select from `taskYears()` + current year, name,
  comment) with a `Loader2` progress spinner ("Embedding images… 3/12"). Each saved snapshot row
  has **Revert** (opens an admin-password modal — `777776` — `closeOnBackdrop={false}`),
  **Download JSON**, and **Delete** (confirm). All gated by Settings' sign-in requirement.
- **Migration:** re-run `supabase/schema.sql` — adds the `snapshots` table + the **private**
  `snapshots` bucket + storage policies. **Guarded:** before migration `listSnapshots` swallows
  the missing-table error (`42P01`/`PGRST205`) and returns `[]`; creating shows a friendly
  "run schema.sql" message. So the rest of the app is unaffected until you migrate.

## 17. Showcase mode — REMOVED (v0.11.0)

The animated, shareable year-in-review (the 7-step wizard at `/showcase`, the public
player at `/showcase/:id`, the `src/showcase/` engine, `src/components/showcase/*`,
`src/lib/showcase.ts`, the `showcases` repository/store methods and the Clapperboard
sidebar item) was removed entirely in Nov 2026. `schema.sql` no longer creates
`public.showcases`; an existing table is left in place (harmless, unused) — drop it by
hand if wanted. Old `/showcase…` links fall through to the dashboard. Local-mode drafts
and links in `mwr.showcaseDraft.v1` / `mwr.showcases.v1` / `mwr.showcase.<id>` are
inert. `analytics.assetsByPerson()` (only fed its "Busiest people" stat) went with it.
**Task images (§15) stay** — they began as Showcase groundwork but are a feature in
their own right (task form, task details, snapshots). Old changelog entries still
mention Showcase (history).

## 18. monday.com task lookup (on-demand prefill, NOT sync)

Note: the auto-fill only prefills TASK-level fields (name, code, timeline → master dates,
size, people) — it never touches the per-function tabs (§19), so it's safe alongside the
function rework. `mondayEnabled = isMondayLookupEnabled()` in `TaskForm.tsx`.

An **"auto-fill" button** (monday.com logo, `public/monday.svg`) sits **inline on the right of the
combined code+name field** (`CodeNameField` in `TaskForm.tsx`). Clicking it searches the configured
board for **whatever's in the field (code + name)** and drops the matches **right under the box** —
each row shows name · code · timeline · size, plus loading / "no matches" states. Picking one
prefills **name, code (parsed from the name), timeline → start/end dates, and T-shirt size** (+
derives half). Manual, per-task — **no background sync**; every field stays editable after.

- **Green field dots:** the fields a pick populated get a **green** dot on their label
  (`.task-form .label.is-filled::before`) instead of the default **RMIT-red** dot; editing a field
  reverts its dot to red. Tracked by a `filled: Set<string>` in `TaskForm` (`identity`/`startDate`/
  `endDate`/`size`/`people`), set in `applyMondayHit` and cleared in each field's change handler.
  Optional fields carry a **grey** dot via `.label.is-optional` (Note uses it — it's not required).
- **Result rows** show name · code (only if the item HAS one — no "no code" placeholder) · timeline
  range · resolved people-in-charge (`resolvePeople` prop → `resolvePeopleFromMonday`) · size pill.
- **Submit surfaces missing input:** the Register/Save button is NOT disabled on invalid (only on
  `submitting`/`!dirty`); clicking runs `validate()` and shows the error summary at the top of the
  form ("Please fix the following before saving:"), scrolled into view via `errorsRef`. The old red
  "Use date from code" / "Auto-set from size" apply-buttons under the date inputs were removed (dates
  still auto-fill; the amber "extended" + green "auto-set" notes remain).
- **Never calls monday from the browser** (token exposure + monday blocks browser CORS). The client
  (`src/lib/monday.ts` `searchMonday`) calls a **Supabase Edge Function** `monday-search`
  (`supabase/functions/monday-search/index.ts`, Deno, entry file **`index.ts`**) via
  `getSupabase().functions.invoke`. The function holds the token + board config as **secrets** and
  returns normalized hits `{ id, name, code, startDate, endDate, size }`. Deno → **not** covered by
  the app's `tsc` (`@ts-nocheck`).
- **Matching (function):** tokenizes the query and scores each item by how many tokens appear in
  `name + code`, returning the top ~15 ranked (most tokens matched, then shorter name). ⚠️ Changing
  this file needs a **redeploy** (paste into the Dashboard editor → Deploy).
- **Gating:** the button shows only when `isMondayLookupEnabled()` = Supabase configured **and**
  `VITE_MONDAY_LOOKUP=1` (set it in Vercel env + redeploy for production). Degrades gracefully:
  function unset → `{configured:false}` → `MondayNotConfiguredError`; transport error → readable
  message in the dropdown (never throws). Size labels map to the app enum in `normalizeSize`.
- **Code comes from the item NAME, not a column.** monday item names are prefixed like
  `[26.0716.A] VTAC Social vids…` (the app's own `[code] name` convention). `monday.ts`
  `splitCodeFromName` pulls the bracketed code out and returns the cleaned name, so the board needs
  **no code column** — leave `MONDAY_COL_CODE` unset. (`GCMC & Media Demand Tracker`, board
  `1967557512`: `MONDAY_COL_TIMELINE=timeline__1`, `MONDAY_COL_SIZE=label_mkmfh8ew`, T-shirt labels
  are single letters `M`/etc.)
- **Workload entry confirmation (Report Assets):** `monday-workload` defaults to
  board `1967557512`, column `color_mm72eqm4` (**Report Assets**), target label
  `Entered` (asset input done); `TBC` means not yet entered. `Media NA` is not
  considered entered. This is separate from `status__1` (**Project Status**).
  The archived board is not mapped. The button requires the deployed function
  and frontend `VITE_MONDAY_WORKLOAD=1`; until enabled it shows Setup pending.
  See `supabase/functions/monday-workload/README.md` for deployment and access model.
- **"Persons in charge" auto-fill (person mapping).** The board's Project-team people column
  (`people7__1`, secret `MONDAY_COL_PEOPLE`) returns monday **user ids**; the function parses the
  column `value` (`personsAndTeams`, kind `person`) → `mondayPeopleIds`. Each app person is mapped
  to their monday user id in **Settings → Groups → People** (`MondayIdInput` per person: local edit
  with explicit Save ✓/Enter, Discard ↩/Esc, Clear ×, and a monday.com logo linking to
  `https://rmit.monday.com/users/<id>` for preview), stored in `settings.peopleMondayIds` (name→id,
  new column `people_monday`
  jsonb, guarded write; the store keeps it aligned on rename/remove). `applyMondayHit` reverse-maps
  ids→names via `resolvePeopleFromMonday` (only names still in `settings.people`) and fills the
  People field + green dot. ⚠️ Needs BOTH: re-run `schema.sql` (adds `people_monday`) AND redeploy
  the function with `MONDAY_COL_PEOPLE=people7__1`; before the schema migration the IDs won't persist
  (guarded-dropped on write, read back empty).
- **Setup (all provided by the operator — Claude never handles the token). Either the Supabase
  Dashboard (Edge Functions → create `monday-search` in the editor + add Secrets — no CLI/Docker) or
  the CLI:**
  1. `supabase secrets set MONDAY_TOKEN=… MONDAY_BOARD_ID=… MONDAY_COL_TIMELINE=… MONDAY_COL_SIZE=…`
     (code column omitted — parsed from the name; get column ids from the board via the API playground).
  2. `supabase functions deploy monday-search` (default JWT verify is fine — `functions.invoke` sends
     the anon key, a valid JWT).
  3. Set `VITE_MONDAY_LOOKUP=1` in the app build and restart.
- The function fetches EACH board, filters by name/code substring, returns ≤15 hits ranked across
  all boards; Timeline `value` JSON gives `from`/`to`.
  ⚠️ The query uses `boards(ids: …, state: all)` so **archived (read-only) boards are included** —
  `boards()` defaults to `state: active` and silently drops an archived board + all its items (this
  bit the 2025 archived board: results showed but its tasks were missing). Requires a redeploy.
- **Speed (make it snappy):** three levers, all in `fetchBoardItems`. (1) `PAGE_LIMIT = 500` —
  monday's `items_page` max, so a board is normally ONE request, not five 100-item pages (was the
  main latency). (2) boards fetched **CONCURRENTLY** via `Promise.allSettled` (was a sequential
  `for` loop); a single board's failure no longer sinks the search — it only errors if EVERY board
  fails. (3) a module-level warm-instance **cache** (`boardCache`, TTL `MONDAY_CACHE_TTL` ms, default
  60000, 0 = off) so repeat lookups skip monday entirely while the Edge instance stays warm. Scoring
  is unchanged (tiered code-hit / all-tokens / partial). ⚠️ **Needs a redeploy** to take effect.
- **Multiple boards (added later):** the boards to search are configured in the app —
  `AppSettings.mondayBoardIds` (`monday_boards` jsonb column; seeded `['1967557512','5026397227']`;
  `normalizeMondayBoards` + guarded write; edited in Settings → **monday.com boards** card, shown
  only when `isMondayLookupEnabled()`). `searchMonday(query, boardIds)` sends them in the request
  body; the Edge Function fetches each board (own cursor, in parallel) and merges results. `MONDAY_BOARD_ID` is now
  just a comma-separated FALLBACK when the request omits `boardIds`. ⚠️ **Column ids must be the SAME
  across the searched boards** (they're one shared secret set). Two operator actions to enable
  2-board search: (1) redeploy `monday-search` (else it ignores `boardIds` and uses the secret's
  board); (2) re-run `schema.sql` for `monday_boards` so board-list EDITS persist (until then the
  client still sends the DEFAULT two boards, so search works — only editing the list doesn't stick).

---

## 19. GCMC functions (per-function workload slices) ⚠️ v0.3.0

The big task-input revision: each GCMC function — **Vietnam Design, Melbourne Design,
Production, Contents** — records its OWN work types, asset counts and (optional)
timeline on a task, via colour-coded tabs in the task form.

### The load-bearing design decision

Per-function data rides **alongside** the existing top-level fields, not instead of
them. On save, the form recomputes the top-level `types` (union), `assetBreakdown` /
`assetTotal` (merged sums) and `startDate`/`endDate` (envelope) from the enabled tabs.
Every chart / CSV / snapshot consumer keeps reading the top-level fields —
**the dashboard shows everything combined and needed ZERO changes.** Per-function
dashboard views (incl. the "VN+Mel = one Design team, with isolate" rule) are a
LATER phase; the data is already captured for it.

### Data model

- `Task.functionData?: FunctionData | null` — `Record<functionName, FunctionEntry>`;
  `FunctionEntry = { types[], assetBreakdown, assetTotal, timelineOn, startDate, endDate }`
  (`src/types.ts`). **`null`/absent = LEGACY task** recorded before functions existed —
  treated as belonging entirely to the legacy owner (see below) and **upgraded lazily**:
  it only gains `functionData` when someone edits AND saves it. No backfill ever runs.
- `AppSettings.functions: FunctionConfig[]` — `{ name, color, workTypes[],
  assetTypes[] }`. ⚠️ The type lists are **INCLUSIONS** ("offered on this tab") — only
  listed types appear (intersected with the live master list). **Newly added master types
  do NOT auto-appear** on any tab; the user opts each function in from Settings. (This
  replaced an earlier EXCLUSION model — users wanted to assign new types themselves.) To
  keep inclusion lists from drifting: `normalizeFunctions(raw, masterWorkTypes,
  masterAssetTypes)` intersects stored lists with the master on every read AND migrates
  legacy `hiddenWorkTypes`/`hiddenAssetTypes` (empty hidden → all master); the store's
  `renameListItem`/`removeListItem` rewrite/drop the renamed-or-removed type inside every
  function's inclusion list; `renameFunction`'s merge-on-collision UNIONS the two lists.
  A new function (Settings) seeds `workTypes`/`assetTypes` from the CURRENT master lists.
- `LEGACY_FUNCTION = 'Vietnam Design'` + `legacyOwnerName(functions)` (constants):
  legacy tasks belong to the function named Vietnam Design, falling back to the first
  configured function if it was renamed. `functionColor()` / `FUNCTION_COLORS` map the
  stored color key (red/teal/gold/green/plum) to dot/tab/ring Tailwind classes.
- Normalizers: `normalizeFunctions` (settings), `normalizeFunctionData` (task column) —
  both junk-tolerant, applied at every read.

### Persistence

- `tasks.function_data jsonb` (null = legacy) + `settings.functions jsonb` — both
  idempotent alters in `schema.sql` (§10 pattern) with guarded-write strip-and-retry
  (`isMissingFunctionDataColumn` / `isMissingFunctionsColumn`) in create / createMany /
  update / restoreTasks / saveSettings, so the app works before the migration runs.
- Renames stay linked EVERYWHERE: `repo.renameValue` gained `'functionData'` (function
  rename → rewrites the map key on every task, merging entries on collision), and the
  existing `'types'` / `'assetBreakdown'` renames ALSO rewrite the nested per-function
  entries (`src/lib/functionData.ts` holds the pure transforms, shared by both repos).
- Store: `renameFunction` / `removeFunction` / `functionUsage(name)` (legacy tasks count
  toward the legacy owner). **Removal is ALWAYS blocked while a function has task data**
  (no fallback exists for per-function data) — independent of the Groups toggle.
- CSV merge-import: rows carry no slices, so a matched task KEEPS its `functionData` when
  the import didn't change its combined types/assets; otherwise the slices are dropped
  (task reverts to legacy). Replace-mode imports are all legacy.

### Task form (`TaskForm.tsx`)

- Fixed sections: identity + squad/campaign/size (size stays whole-task), Assignment,
  master Timeline. **Demo Images moved to the footer, left of "Remove task"** (task-level,
  not per-function).
- "Workload by function" section: **filled-tab tabs over a clean rounded-rectangle panel.**
  The panel is an untouched `rounded-xl border-2 bg-card` rectangle outlined in the active
  function's colour (`functionColor().outline`). The ACTIVE tab is a **solid chip filled with
  the function's colour** (inline `backgroundColor/borderColor: functionColor().hex`, text/knob
  colour via `readableOn(hex)` so gold gets dark text) that rides the panel's top edge
  (`-mb-0.5` 2px overlap, `z-10`, `rounded-t-lg`); because the chip fill and the panel border
  are the SAME colour, the overlap is seamless — there is NO shared-outline junction to glitch
  (this replaced an earlier Chrome-shoulder/fillet attempt that glitched at the corners).
  Inactive tabs are neutral pills (`border-line bg-subtle`), no dots. The per-function on/off
  **switch carries the function's colour** when on for inactive tabs (`functionColor().dot`);
  on the active (already-coloured) chip the switch track/knob use a translucent `readableOn`
  colour so they stay legible. **Disabled tabs can't be selected** — the name button is
  `disabled`, only the switch works — and there is NO disabled/dashed "not recording" panel.
  `FUNCTION_COLORS` (constants) is **hex-only** — one deliberately DARKENED/subdued hex per key
  (red `#C41E2A`, teal `#0E7C99`, gold `#B7791F`, green `#3F8E3A`, plum `#7A4E91`; all luminance
  < 0.6 so `readableOn` → white on every fill), rendered everywhere via INLINE styles (function
  dots in Settings + the dashboard filter, the panel border, the filled chip, the on-switch
  track) — decoupled from the brighter `accent-*` chart palette. Section dividers: the task
  form's `Section` takes `divider={false}` (keeps top spacing, drops the border line) — used on
  Assignment and Timeline so there's no separator after Workload-by-function or before Timeline.
  **When no function is enabled the panel is hidden — only the bare tab pills show.** `activeFn`
  invariant: only ever an ENABLED function or `''`; `disableFn()` reassigns it when the active
  one is switched off; enabling a function selects it. **Single row, no wrap/scroll:** the strip
  is `flex items-end px-3` and every tab is `flex-1 min-w-0`, so tabs share the row evenly and
  shrink to fit — they never overflow the modal or wrap to a 2nd line (earlier tries at wrapping
  + moving the active chip to the bottom row, and at horizontal scrolling, were both scrapped for
  this). Each tab's name sits in a `.tab-marquee` slot (`index.css`): clipped with a soft right
  fade and **auto-scrolls on hover** to reveal the tail — a per-tab `--marquee-shift` CSS var
  (= `min(0, slotWidth − textWidth)`, set by a ResizeObserver effect on the strip via
  `tabStripRef`) drives the scroll distance, so it adapts to the dynamic slot width and only
  scrolls when actually clipped. The on/off switch is a `shrink-0` sibling — always visible.
  `FUNCTION_COLORS` is `hex`-only (raw colour for inline fills).
  Per-tab state lives in `fnDrafts: Record<string, FnDraft>`; disabled drafts KEEP their
  values in form state (re-enable restores) but are stripped at submit. **Toggling OFF a
  tab with values opens a confirm modal.** Per tab: work-type badges + asset counters
  (the function's INCLUSION lists intersected with the live master lists, plus any values
  the task already has), a per-tab total chip, and a timeline switch (off = follows the
  master timeline).
- **Inline "+ Add" type (from the task form)**: each tab's Work-type and Asset rows end with
  an `AddTypeInline` combobox — PICK a master type this tab doesn't offer yet, or type a
  brand-new name to CREATE one. Both call `saveSettings` immediately (independent of the task
  submit): a new name is appended to the master list (`settings.types`/`assetTypes`) AND the
  active function is opted into it (`FunctionConfig.workTypes`/`assetTypes`), so it PROPAGATES
  to Settings without leaving the form. Work types are also selected on the draft; assets just
  gain a 0-count counter. Candidates = master types minus what the tab already shows (fallback
  excluded); a name that already exists shows "Already on this tab" instead of a create option.
  Needs `saveSettings` from the store (added to TaskForm's `useStore`). Existing tasks are
  never touched — this only grows the offered lists.
- **"+ Add" also surfaces what "Hide unused" is hiding** ⚠️ — otherwise a type the tab
  DOES offer is invisible in both places at once (filtered out of the pills, and excluded
  from the candidates because the tab already has it), so a user can't tell "hidden" from
  "doesn't exist" and re-creates a duplicate. `AddTypeInline` takes a second list,
  `hiddenOnTab` = `tabTypes/tabAssets` minus `shownTypes/shownAssets`, rendered FIRST under
  a "Hidden on this tab" header with an `EyeOff` icon, then a hairline, then the ordinary
  master candidates. Enter picks from the hidden group first (`firstHit`). Because the
  hidden list is derived by subtracting the *shown* list, it collapses to `[]` when the
  switch is OFF — the picker is then exactly the old master-minus-tab list, no special
  casing. Picking a hidden entry writes NOTHING to Settings (the tab already offers it);
  both add handlers now compare `nextTypes`/`nextFns` by identity and skip `saveSettings`
  when nothing changed. Un-hiding happens through the existing mechanisms: a work type is
  toggled onto the draft (so it counts as used), an asset gets `pinnedAsset` (shown +
  focused at 0, released on blur). Note the fallback "Others" can itself be hidden, and is
  listed here — otherwise it becomes unreachable while the switch is on.
- **Master-timeline envelope**: the Start/End inputs display
  `effectiveStart/effectiveEnd` = the entered dates extended by any enabled function
  timeline that reaches outside them; extended inputs get an amber ring + "Extended to
  cover X's timeline" note. The ENVELOPE is what's saved. Validation and the dirty
  signature both use the effective dates; `taskSignature` gained a `functions` field
  (via `functionDataSignature`), and a legacy task's initial signature uses
  `legacyFunctionData()` so opening one is NOT dirty.
- Validation additions: ≥1 enabled tab; each enabled tab needs ≥1 work type; a
  switched-on function timeline needs both dates in order.
- **Duplicate code**: was already blocked; now `dupTask` also renders an "Edit the
  existing task instead — …" button (prop `onOpenExisting`). `NewTaskProvider`
  (`NewTaskModal.tsx`) implements the handoff with its own edit modal.
- **monday auto-fill is enabled** and only fills task-level fields (§18) — it never
  touches the function tabs, so it composes with the rework.
- Function-name display: prose/status **messages, tooltips and validation** append
  " Team" to the function name (e.g. "Production Team isn't recording…", "Enable VN
  Design Team", "Extended to cover … Team's timeline"); the compact tab chips and
  "— {function}" field labels stay the short raw name.

### Dashboard function filter (added later the same day)

- The top-bar's static year badge (Layout) and the "Live" badge (Dashboard's left header
  slot) were REMOVED; the left slot now holds **`FunctionFilter`** (bottom of
  `Dashboard.tsx`) — a dropdown of toggleable function items with **"All GCMC"** on top.
  All GCMC = empty selection = the landing default; while active the function items render
  greyed (`opacity-50`, still clickable → switches to that one function). Toggling
  functions multi-selects; deselecting the last one or selecting ALL of them snaps back to
  All GCMC. Button shows selected functions' colour dots + label.
- Filtering is done by **`sliceTasksByFunctions(tasks, selected, functions)`**
  (`src/lib/functionData.ts`): empty selection returns tasks untouched (combined view);
  otherwise each task is projected to the SUM of only the selected functions' slices
  (types union, breakdown/total summed) — so shared tasks count a function's real
  contribution, not the whole task. Legacy tasks follow the legacy owner. A slice's own
  timeline (when on) drives the projected dates. Applied ONCE as `fnTasks` at the top of
  the Dashboard pipeline — `filtered`, `sourceTasks`, `byMonth`, `chartYearTasks`,
  `srcByMonth` all read it, so span/compare/match-range compose with it untouched. `years`
  stays on ALL tasks (stable year selector).
- Empty-data messaging: when a selection is active, every chart's `emptyMessage` becomes
  "No workload recorded for {fn} Team in this view yet." (`fnEmpty` overrides the generic
  "add tasks" nudges) — functions without data yet show that instead of blank charts.

### Settings (`Settings.tsx`)

- **Functions card**: add (picks the first unused colour) / rename (via
  `store.renameFunction`) / remove (blocked-with-modal while in use, else a confirm modal);
  expanding a row reveals the colour picker + `TypePicker` chip grids (**checked = INCLUDED/
  offered on the tab**; `TypePicker` takes `included` + `on = included.includes(t)`). Legacy
  count shows on the legacy owner (e.g. "185 tasks" = the whole pre-function history).
- Work types and Asset types share ONE 2-tabbed **"Types"** card (`TypesCard`, tabs "Work types"
  / "Asset types"), each tab rendering a `ListEditor` with the `bare` + `hideHeading` props
  (renders without its own Card wrapper). All Settings list panels are height-capped +
  scrollable (`max-h-*` + `overflow-y-auto`).

### Squad / Campaign auto-select keywords

- **Data**: `AppSettings.squadKeywords` / `campaignKeywords` = `Record<name, string[]>`
  (`squad_keywords` / `campaign_keywords` jsonb columns; `normalizeKeywordMap` +
  `parseKeywords` in constants; guarded write via `isMissingKeywordsColumn` strips BOTH
  keys and retries). Store `renameListItem`/`removeListItem` carry/drop a squad/campaign's
  keyword entry alongside the rename/remove (mirrors `peopleMondayIds`).
- **Settings UI**: `ListEditor` gained `keywords` + `onKeywords`; each squad/campaign row shows
  a **Tag button** (green dot when set) opening a modal that edits a comma-separated list
  (`parseKeywords` → deduped array; empty = entry removed). Wired only on the Squads & Campaigns
  cards (`setKeywords('squadKeywords'|'campaignKeywords', …)` in `SettingsPage`).
- **Task form**: two effects call `matchByKeywords(name, map, orderList)` (constants — first
  list item whose keyword is a case-insensitive substring of the name; null on no match) and
  `setSquad`/`setCampaign` on a hit. They ONLY set on a match (never clear — "ignore if no
  match"), and stop once the user picks by hand: `squadTouched`/`campaignTouched` start
  `Boolean(initial)` (editing = pre-touched so a saved value is never overridden) and flip
  true in the selects' `onChange`.
- **Persistence**: the `squad_keywords` / `campaign_keywords` jsonb columns are MIGRATED (operator
  ran `schema.sql`) — keywords now persist across reloads (verified: a set keyword survived a full
  reload). The guarded-write strip + `isMissingKeywordsColumn` stays as a safety net for any
  un-migrated environment. Auto-select verified end-to-end: a name containing a keyword selects the
  squad/campaign and sticks (the effect only sets on a match, never clears).

### Testing gotchas (browser evals)

- The tab-strip switches and the in-tab timeline switch are both `role="switch"` —
  exclude the tab body via `closest('div.rounded-xl.border.p-4')` to hit the strip.
- `aria-checked` reads STALE in the same eval tick as the click (React re-render) —
  read it in a separate eval.
- The Browser-pane console buffer persists across reloads AND dev-server restarts —
  old HMR errors linger; verify with a live `window.__errCount` probe instead.

## 20. Asset output rates & Effort mode ⚠️ v0.8.0–0.11.0

### The problem it solves

Counting assets flatters whoever makes the quickest ones: 300 photo edits and 10
banners read as a 30:1 difference in output even when the banners took longer.
Effort re-weights every deliverable by how long its **asset type** takes.

### Data model

- `AssetRate = { qty, every, per: 'hour'|'day'|'week' }` — "qty assets per `every`
  `per`", e.g. `{qty:1, every:2, per:'week'}` = 1 per 2 weeks.
- `AppSettings.assetRates: Record<assetTypeName, AssetRate>` — **name-keyed**, so
  renames rewrite keys and removals drop them (`store.tsx` rename/remove paths,
  mirroring `chartGroups` / `peopleMondayIds`).
- **An unset rate is an ABSENT key, never a stored 0.** `normalizeAssetRates()`
  drops non-positive/non-finite entries, so "not specified" has one representation.
- Column: `settings.asset_rates jsonb default '{}'` + an
  `isMissingAssetRatesColumn` retry guard in `supabaseRepository`, following the
  established pre-migration strip-and-retry pattern.

### Effort is DERIVED, never stored ⚠️

`src/lib/effort.ts` computes at render time — `taskEffortHours`,
`effortByAssetType`, `unratedTypesWithVolume`, `formatHours`. No task field,
stored total, CSV column or snapshot is affected, so editing a rate **re-reads**
history rather than rewriting it. Unrated types contribute **0** and are reported,
never guessed. `FALLBACK_ITEM` ("Others") is deliberately excluded from the
unrated warning — it's a mixed bag by definition, so a rate for it is meaningless.

### The measurement switch — REMOVED (v0.11.0)

The dashboard is now **Effort-only**: the header Assets ↔ Effort switch, its "?"
explainer button, the "N unrated" flag and `dashboardPrefs.workloadUnit` are gone
(a stale `workloadUnit` in localStorage is inert). With no rates set, the workload
chart shows "Set output rates in Settings → Timing & effort…" instead of a line.
Unrated types still count 0 but are no longer flagged on the dashboard (the rates
editor still sorts them last). `EffortInfoModal` is now unreferenced.

### What Effort does

1. **Workload chart** → weighted hours. `AreaTrendChart` gained `taskValue` (the
   scatter dots share the line's y-axis, so they must be valued the same way) and
   `hideYLabels` (hours are modelled, so the shape is the story, not the height).
   `analytics.valueByMonth(tasks, value)` / `valueBySize(tasks, value)` are the
   parameterized versions; `assetsByMonth` / `countBySize` are thin wrappers, so
   Assets mode is provably the same code path as before.
2. **Hero cards** → `VolumeCompactCard` + `EffortSummaryCard` (`EffortStats.tsx`).
   Volume keeps the counts (demoted, side by side, with an assets-by-task-size
   bar); Effort leads with total hours, hours per asset, and a **Top 3 time
   consumers** list. Grid becomes `2xl:grid-cols-[1.4fr_1.05fr_1fr_1fr]`.
3. Everything else — by-squad, mixes, demand, campaign, exports — still counts
   each asset as 1.

### Layout gotchas learned here ⚠️

- **`container-type: size` implies `contain: size`** — the card then ignores its
  own content when sizing, so a short grid row **clips** the content instead of
  growing. Use `inline-size` and width-based `cqw` only.
- `clamp()`'s **maximum** silently caps container-query sizing — figures looked
  small because of a 6rem cap, not the `cqw` factor.
- cq units resolve against the **content box**, and a side-by-side figure only
  gets half of it → ~17cqw is the ceiling for a 5-glyph number.
- Aligning figures across two cards needs a **fixed** header box, not `min-h`: the
  narrower card's subtitle wraps to 2 lines and pushes everything below it down.
  `HEADER_BOX = 'h-[3.75rem] [&>div>p]:line-clamp-2'`.
- ⚠️ That clamp was originally `[&_p]` — a **descendant** selector, which also
  clamped the paragraphs of the `PanelInfo` modal, because `PanelInfo` renders its
  dialog **inside** the card header (as part of `action`). Scope to `[&>div>p]`.
- `flex-1` on a list without a `max-h` lets it grow to full content height. Panels
  align via grid stretch + `flex-1` **and** `max-h-[34rem]` together.

## 21. Per-panel help & the Help guide ⚠️ v0.8.0–0.9.0

- **`components/PanelInfo.tsx`** — a `?` in a card header opening a dialog with
  **What this shows / What it means for the team / For example / Keep in mind**.
  All copy lives in one `PANEL_INFO` registry so the 9 panels stay consistent;
  a panel needs one line: `action={<PanelInfo panel="assetMix" />}`.
  Section bodies accept a string, or labelled `{lead, text}` bullets for the long
  ones (workload, effort) so they scan instead of walling up.
- **`components/EffortInfoModal.tsx`** — ⚠️ unreferenced since the switch was removed
  (§20, §27). Was a *separate*, richer dialog for the **switch** (Assets vs Effort side by side, the to-scale rate comparison, and an
  "Edit output rates" button). The Effort **panel** uses the standard `PanelInfo`;
  the header **switch** uses this one. Don't conflate them.
- **`pages/Help.tsx`** (`/help`, public, bottom of the sidebar, `BookOpen` icon) —
  the full manual, laid out as docs: 3 part **tabs**, a sticky **scroll-spy** TOC
  (`[data-toc]` + `IntersectionObserver`), anchored subsections, and inline
  **cross-links** that switch tabs then scroll (`ANCHOR_PART` maps anchor → part).
  `#hash` deep links open the right tab on mount.
- **Screenshots**: `public/help/*.png`, generated by **`scripts/capture-help.mjs`**
  (Playwright, headless, drives the *running* dev server, signs in via a seeded
  `mwr.session` localStorage entry). Element crops at 2× DPR, not viewport grabs.
  Re-run after a visual redesign: `node scripts/capture-help.mjs [origin]` (default origin
  `http://localhost:5199`; pass `http://localhost:5173` for the usual dev server). Read-only —
  it opens the rates editor (from Settings) and the New Task form and cancels both.
  Multi-card shots (`effort-panels`, `compare-panels`, `header-scope`) are a clip of the
  union of the cards' boxes (`shotUnion`). `header-scope` spans BOTH header slots:
  `[data-help="header-scope"]` (function filter, left) and `[data-help="header-span"]`
  (span filter + Compare, right).
  `data-help="…"` attributes in `TaskForm`/`Dashboard` are **stable capture
  anchors** — don't remove them.

## 22. Removed: "Tasks by person" ⚠️ v0.9.0

The dashboard panel, its `showTasksByPerson` pref, the Settings toggle and the
now-orphaned `HBarChart` (+ its `AXIS_STRONG` const) are **gone**. Per-person data
is still tracked: `people` on tasks, the task-list person filter and `?person=`
deep links, and the CSV `People` column. (`analytics.assetsByPerson()`, which fed the
Showcase's "Busiest people" stat, was removed with Showcase — §17.) A stale
`showTasksByPerson: true` in localStorage is inert.

## 23. Advisor — REMOVED

The Advisor (generated plain-English briefing: `pages/Advisor.tsx`, `lib/advisor/*`,
`components/advisor/*`, the `advisor` Edge Function, Settings → Advisor brief, the
dashboard's `window.__advisor` hook, `advisorPrompt` setting, advisor cache repo methods,
WIP-bar CSS) was removed entirely. `schema.sql` no longer creates `advisor_cache` or
`settings.advisor_prompt`; existing DB objects are left in place (harmless, unused) — drop
them by hand if wanted. The deployed `advisor` Edge Function + its secrets can be deleted
in the Supabase dashboard. `/advisor` falls through to the dashboard. Old changelog
entries still mention it (history).

## 24. Per-card full screen ⚠️

`src/components/CardPresenter.tsx` + `PanelExpand.tsx`, geometry in `src/lib/present.ts`.

- **What it is**: hovering a dashboard card reveals a small full-screen control beside
  the "?"; clicking it lifts that card out of the grid onto the whole content column
  under its own title (no sub-caption). Escape, the Close button or the backdrop puts
  it back. The card stays LIVE — same React tree, charts still hoverable — because
  `presentCards()` moves and scales the existing DOM node with inline styles and a
  `transform`, not a re-render.
- **⚠️ It fills first, then magnifies.** The card is laid out at
  `min(column, APP_MAX_LW)` (1120 ≈ a full-width card on a 1440 screen) so it is 1:1
  there and scaled up on anything wider — ~1.5x at 2000px. Uncapped, a 1680px layout
  left 12px legend text at 12px and the container-query stat figures resolved to
  ~400px tall, pushing the card past its area. `isFitCard()` (by panel title: Volume,
  Asset count, Effort, Task count, Tasks/Assets by squad) marks the content-sized cards
  that shrink-wrap and centre instead of stretching into a tall, empty box.
- **⚠️ A `fit` card's height must be re-measured, not taken once.** Its content is
  still moving when it arrives: its `cqw` figures re-resolve at the new width, and a
  presented panel may show more rows than it did in the grid. Freezing the first measurement left content spilling out of the card — up
  to 1483px on a 2000px screen. `presentCards` keeps a ResizeObserver and re-applies
  scale and top from `offsetHeight`, which ignores transforms, so it can't feed back.
  `allowShrink` lets such a card go below 1:1 rather than overflow.
- **Panels show MORE when presented, not just bigger**: `useIsPresented(ref)` (true
  when the ref sits inside the presented card) drives it — the Effort card lists 12
  time consumers instead of 3, and `DonutChart` grows its ring from the fixed 180px up
  to `RING_MAX` 460 with the centre label tracking it. ⚠️ The ring's column must get
  `self-stretch` when presented: its parent row is `items-center`, so it otherwise
  hugs its content and the measured height IS the ring's — it could never grow.
- **⚠️ `Modal` is portalled to `<body>`** (`ui/Modal.tsx`). `PanelInfo` renders its
  dialog inside the card, and `position: fixed` resolves against the nearest
  TRANSFORMED ancestor — so a card that is scaled (on hover, or presented) would trap
  its own dialog inside itself. React events still bubble through
  the React tree, so callers are unaffected.
- **Hover affordances**: every header control — the "?", the full-screen button, the
  Group switch, the demand chart's type tabs — carries `.panel-action` and is hidden
  until the card is hovered or something inside it is focused (always visible where
  there is no hover, i.e. touch). Cards lift by `scale(1.008)` on hover, scoped to
  `main[data-page='/']`: it means "this opens full screen", so the task list's filter
  panel and table — cards too — must not move.
- **⚠️ Scaled cards and pointer maths.** Anything that converts client pixels into a
  chart's own coordinate space must divide by the measured scale, or it is wrong by the
  scale factor and increasingly so away from the element's top-left corner.
  `TaskDotsLayer` (`charts.tsx`) hit-tests the workload dots this way; on a presented
  card it was picking the wrong task by up to ~200px at the right-hand edge. `toUser()`
  derives the ratio from the hit rect itself — `sx = box.width / width`, where `box` is
  the client rect (visual px) and `width` is the rect's user-space width — which is
  exactly 1 on the unscaled dashboard (a mathematical no-op there) and equals the card
  scale when presented. Prefer that ratio over reading the ancestor's `transform`: it
  also absorbs page zoom and any future wrapper. `ResponsiveContainer` and
  `useContainerWidth` are NOT affected — they measure the layout box via
  ResizeObserver/`getBoundingClientRect`, and recharts lays the SVG out in logical px.
- **Removed (Sep 2026): Demo mode.** A click-through presentation of the live dashboard
  (`lib/demo.tsx`, `components/demo/*`, the `html[data-demo]` CSS, the sidebar's Demo
  button and its Space/→/Esc shortcuts, `previewTheme()`/`storedTheme()` in theme.ts,
  `isAnyModalOpen()` in Modal.tsx, and the grow-from-zero intro hooks in charts,
  EffortStats and AnimatedNumber) was built for a one-off presentation and taken out
  once it was over. The per-card full screen above is what survives of it: the
  `presentCards()` geometry, `.present-card`, `toUser()` and the Modal portal were all
  lessons from the demo. Advisor and Showcase went back into the sidebar nav (their slot
  had been the Demo button) — both have since been removed (§23, §17).


## 25. Calendar page & holidays ⚠️

`src/pages/Calendar.tsx` (route `/calendar`, nav item between Task List and Settings),
`src/lib/calendar.ts` (per-day load), `src/lib/holidays.ts` (public holidays), and the
**Holidays & closures** card in Settings (`HolidaysCard`).

- **What it shows**: a year as 12 month grids, one cell per day, coloured by the work
  active that day — Tasks (count), Assets or Effort (only when rates exist). A task's
  assets/effort are spread EVENLY across its span, so the calendar shows where the work
  sat, not when it was booked. Drafts are excluded, like the dashboard. Hover a day →
  the side panel lists its holidays and tasks (heaviest first); hover a task → every day
  of its span rings in navy; hovering a day alone rings the union of its tasks' spans
  faintly; click a day to pin it; click a task → the Task details modal.
- **Colour**: an orange→red ramp (`HEAT` in calendar.ts), pale orange tint → RMIT
  orange `#F58220` → RMIT red `#E61E2A`, dark ink on the orange steps and white once it
  turns red. ⚠️ Hue AND lightness change between steps on purpose — a red-only ramp was
  tried first and neighbouring shades could not be told apart on a 20px cell; a brown
  top step separated but read as off-brand. Six steps, not more: with the Tasks unit
  the values are small integers, so more bands than distinct values just sit empty.
  ⚠️ **Dark mode has its own ramp** (`HEAT_DARK`), not the light one dimmed: deep maroon
  a step above the navy card → bright coral `#ff5a5a`, so quiet days sink into the
  background and busy ones glow. The light ramp's pale tints go washed-out pink on
  navy, and a dark low end would read backwards on white — so `heatColor(level, dark)`
  / `heatInk(level, dark)` take the theme from `useTheme()`. ⚠️ Toggling the `dark`
  class on `<html>` directly (e.g. in a test) does NOT switch the ramp — the theme
  store only notifies through `apply()`; use the header toggle.
  ⚠️ Levels are RANK-based (quantile bands), not proportional: tasks run for weeks, so
  most days sit near the maximum and a proportional scale came out one solid colour; a
  square-root scale made it WORSE (it lifts low values). Integer ties can still merge a
  band, so 5 of 6 shades in use is expected. Days after today are faded to 18% — a plan,
  not a record — and return to full strength when highlighted, hovered or pinned. The
  date number is deliberately small (0.34 of the cell): the colour is the data. Holiday
  markers avoid the ramp and are **clipped corners** of the cell (`HolidayCorner`, a
  `clip-path` triangle 0.4 of the cell, min 5 px; the cell is `overflow-hidden` so it
  follows the rounded edge): top-LEFT gold = Vietnam, top-RIGHT navy = Melbourne — the
  side alone tells them apart, and both can show on one day. Dashed navy outline = RMIT
  closure. (Replaced the earlier pair of 5 px dots, which were hard to see and merged
  when both regions fell on one day.)
- **Weeks start Monday** (`WEEKDAYS` Mon→Sun; `monthCells` places the 1st by
  `(getUTCDay() + 6) % 7`). A **Fade weekends** toggle in the header (remembered in
  `mwr.calendar.fadeWeekends`) drops Saturday and Sunday cells — and their column
  labels — to 35% opacity, gentler than the 18% future fade so they stay readable but
  secondary. ⚠️ Fade, not hide: a first cut removed the two columns, which also
  removed the weekend-only holidays (Saturday before Easter, the folded-in Tết weekend
  days) and reshaped every month; fading keeps the grid's shape and all 365 days. A
  faded cell returns to full strength when highlighted, hovered or pinned, same as a
  future day.
- **Fits the viewport instead of scrolling** (`useFitCells`): at `xl` and up the page is
  one viewport tall, the card fills it, and the day-cell size is computed from BOTH the
  grid's width and height, subtracting gaps and month headers, so all twelve months fit.
  ⚠️ It tries 4, 3 and 2 month columns and keeps whichever gives the LARGEST cell — a
  width breakpoint alone chose 3 columns (4 rows) at 1440×900, where height was the
  binding constraint, and drove the cells to the 16px floor; 4 columns fits at 21px.
  When cells would fall below 21px it drops the weekday label row to buy them height
  (`fit.weekdays`). Measured: 21px at 1440×900, 32px at 1920×1080, 16px at 1280×800 —
  all without scrolling. Below `xl` the calendar stacks above the panel and only width
  constrains, so it scrolls; cells never drop below 16px because scrolling beats an
  illegible calendar. The side panel is 300px at `xl`, 340px at `2xl`. ⚠️ The spacing
  constants at the top of Calendar.tsx must match the JSX gaps or the fit is off by a
  few pixels and the last row scrolls.
- **⚠️ The hovered day must survive the pointer leaving the grid.** The first cut reset
  it on the grid's `mouseleave`, which fired the moment you moved toward the side
  panel — so a task row could never be hovered without pinning first. The day now stays
  until another is hovered; only the hovered TASK clears on leaving the list.
- **Holidays**: Victoria is computed by RULE (nth weekday, Easter algorithm, weekend
  substitutes for New Year / Australia Day, additional days for Christmas/Boxing Day —
  cross-checked against RMIT's page: Boxing Day additional = Mon 28 Dec 2026). The one
  gazetted-by-year VIC holiday, Grand Final Friday, is a TABLE (2023–26) with a
  last-Friday-of-September fallback flagged provisional. Vietnam's lunar holidays can't
  be computed, so `VIETNAM` is a table of the official announced PERIODS (whole break
  incl. folded weekends) for 2024–26, with 2027 = the Ministry's proposal, flagged
  provisional; off-table years get fixed-date holidays only. RMIT closure = 25 Dec–1 Jan
  (published for 2025 & 2026; assumed thereafter, flagged). Sources are in the file
  header. ⚠️ Add a row to `VIETNAM` and `GRAND_FINAL_FRIDAY` each autumn when the next
  year is gazetted — `vietnamConfirmed()` drives the "(provisional)" legend note.
- **Team holidays** (`AppSettings.customHolidays`, column `settings.custom_holidays`
  jsonb): any day or run of days, scoped Whole team / Melbourne / Vietnam, added and
  removed in Settings → Holidays & closures. `normalizeCustomHolidays()` (holidays.ts)
  is the single validator used by BOTH repositories — it drops malformed rows and
  repairs `end < start` rather than letting one bad entry take the calendar down.
  Follows the usual migration pattern: `isMissingCustomHolidaysColumn` retries the
  upsert without it, and `saveSettings` falls back to the in-memory value so a holiday
  added before the column exists stays on screen (it won't persist until
  `schema.sql` is re-run — the ALTER is in there).

---

## 26. monday.com Item View (`/embed/item`) — "Assets" tab ⚠️ DEMO ON REAL DATA

The "Assets" tab of a monday item: the task's asset LINES, live and shared. Still a demo
until IT approves the private monday app (Item View feature) — meanwhile it runs on the
REAL database via plain monday Embed widgets. `src/pages/MondayItemView.tsx` +
`mondayItemView.css`, logic in `src/lib/assetLines.ts`; routed in `App.tsx` OUTSIDE the
app shell, inside `StoreProvider` only (live tasks, no Layout).

- **Two links.** GENERIC `/embed/item` → "Show a task's assets": a task LOOKUP — monday
  item ID or link, exact task code, or part of the code/name (live suggestions, codes
  first, max 8); Enter opens the exact/only match; "Recent" (`mwr.itemAssets.recent`, by
  task id; older entries by item id). ANY task opens — 231 of 400 tasks had no monday
  link, and boards are keyed by task id anyway. TASK-SPECIFIC links via `assetsTabUrl(
  mondayUrl, taskId)`: `?itemId=<monday id>` when linked, else `?task=<task id>` (task
  form footer `ListChecks` icon — any saved task; ⋯ → Copy link). ⋯ → Change task returns
  to the lookup (not when monday's app context supplies the item). `&theme=dark|black`.
- **monday link from the tab:** unlinked tasks show "Not linked to monday.com · Link it";
  ⋯ → Link / Change monday.com link (+ Open in monday.com when linked). `MondayLinkSheet`
  takes a pasted item link (kept as-is) or a bare ID (→ `https://rmit.monday.com/pulses/<id>`),
  refuses an item already linked to another task, and saves `mondayUrl` on the dashboard
  task via `store.updateTask` (edit log: "monday.com link updated/removed"); Unlink clears it.
  `MondayMark` (monday logo, colour = linked, greyed = not) sits in the task bar and on every
  lookup/Recent row.
- **Plain Embed widget ≠ app:** an embed never gets monday's SDK context (no item id /
  theme) — hence the ID box. The installed app will supply `itemId` + `theme` itself.
- **Storage:** table `task_asset_lines` (task_id PK → tasks ON DELETE CASCADE, `board`
  jsonb, realtime publication). Board = `{ lines, groups, tracker, basis, fromBasis, rev, by }`.
  Repository: `getTask`, `getAssetBoard`, `saveAssetBoardIf` (compare-and-swap on
  `board->>rev`; insert for the first save, 23505 = lost the race), `subscribeAssetBoard`
  (Local: `mwr.assetBoards` + storage events — NOT atomic across tabs, so concurrency
  can only be tested on Supabase). Missing table → `AssetLinesNotSetUpError` → READ-ONLY
  banner. Editing is off until the board has loaded. Not in year snapshots.
- **Invariant: Σ line qty per (function, type) === the task's dashboard count.**
  - **Tab edits are LITERAL** — adding a 4-asset line adds 4 to the dashboard; editing /
    deleting changes it too. After the board save, `store.updateTask` writes
    `countsFromLines` (function slices + combined roll-up, TaskForm's rule) → edit log.
  - **Function per line** (picker lists every configured function): a line in a function
    the task doesn't have adds that slice (`emptyFunctionEntry`); `withFunctions` gives
    unset lines a concrete function once the task has/gets function data (legacy task →
    legacy owner, keeping its work types). A legacy task stays legacy otherwise.
  - **Unassigned pool** = `pool` lines (no one in charge yet). A task nobody has touched
    shows its package as pool lines (deterministic `pool:` ids, no row until an edit).
    Assigning / renaming / ticking a pool line makes it a real line.
  - **Dashboard edits** are absorbed by `reconcile` (more → pool grows; fewer → pool
    first, then not-started, in progress, done last) — DISPLAY ONLY; never auto-saved
    (auto-saving raced other viewers). `linesFor(board, task)` = saved lines when
    `basis` or `fromBasis` equals the task's signature, else reconciled.
  - `fromBasis` = the task's signature when the board was saved: a board AHEAD of the
    task (its saver's count update not landed yet) is NOT stale — re-balancing it deleted
    the other person's new line before this fix.
- **Concurrent editing (several viewers):** every edit is a `BoardOp` (pure function of
  `{lines, groups, tracker}` by line id). `apply(op)` shows it at once, then loops: fresh
  `getTask` + `getAssetBoard` → op on `linesFor(server board, server task)` →
  `saveAssetBoardIf(rev)`; retry ≤ 6 on conflict. Sheet saves send only CHANGED FIELDS
  (`patchLine`), so two people editing different fields of one line both win. Verified on
  Supabase: different lines, same line/different fields, simultaneous adds (36+4+2 → 42).
  Realtime echo of own saves dropped via `rev`/`by` (per-page `CLIENT_ID`).
- **Lines:** asset type (= the line's title; there's no separate name — `name` is kept equal
  to the type) · function · people in charge (`owners: string[]`, legacy `owner` read as
  `[owner]`) · asset count (grey ×N badge) · status (Not started / In progress / Done —
  "Stuck" retired, reads as In progress) · due (calendar chip, red when overdue) · notes.
  FLAT list in stored order; `#` = position. User groups are blind (free names/colours).
- **Select + bulk:** a square tick box per line (`.mv-pick` — NOT `.mv-select`, which is the
  dropdown style; reusing it broke both) → sticky bulk bar: N selected · Move to… · Status… ·
  Delete (two taps) · All/None · ✕. Each bulk action is one `apply` op over the selection.
- **Drag the whole line** (no handle): mouse after 5px movement (a click still opens the
  editor — a drag swallows the following click); touch after a 400ms hold (an earlier move
  = scroll; `touchmove` is preventDefault'ed while dragging; long-press callout off).
  Dragging a ticked line while several are ticked moves the whole selection into the
  target group. Insertion line, group highlight, edge auto-scroll as before.
- **Editor sheet** (kept calm — no explanatory text): Asset name; Asset type + Function;
  Person in charge = small toggle chips, multi-select (task people + "+N more"); Asset
  count stepper (no native spinners) + Status dropdown filled with the status colour
  (DARK text `#323338` on status fills, pills too — white was ~1.6–2.2:1, now ≥5.7:1);
  Due date; Notes hidden behind a sticky-note-with-plus icon in the footer (open when a
  note exists). Footer: Delete · note icon · Cancel · Save. (Split was built and removed.)
- **Task bar = one row:** task name (always, 17px Poppins) over monday mark · code · short dates
  ("15 Sep – 2 Nov"); a prominent **Asset tracker** button (opens `board.tracker`, an
  https link to e.g. the online Excel tracker; dashed "+ Asset tracker" when unset); ⋯
  menu: Copy link, Edit asset tracker link, Change task.
- **monday avatars + names:** people mapped to a monday user (`settings.peopleMondayIds`,
  Settings → People) show their monday photo and full name on avatars, PIC chips and the
  who's-doing-what list. `fetchMondayProfiles` (`lib/monday.ts`) calls `monday-search` in
  PROFILES MODE (`{ users: [ids] }` → `{ users: [{ id, name, photo }] }`, token server-side,
  warm cache `MONDAY_USERS_TTL`); cached per browser for 24h (`mwr.mondayProfiles`); if the
  deployed function predates profiles mode it backs off for 1h. Lines still store the app's
  short names (dashboard keys) — only the DISPLAY changes. Fallback = initials + short names.
  Needs `VITE_MONDAY_LOOKUP=1` + the redeployed function.
- **Theme switch:** a small Light/Dark (sun/moon) switch in the page footer; the pick is
  per viewer (`mwr.itemAssets.theme`) and wins over monday's context / `?theme=`.
- **Embedded inset:** inside an iframe (monday widget) the root gets `is-embedded` → `.mv-body`
  padding 20px 24px (monday's widget panel gives no inset of its own).
- **Look:** monday light/dark/night variable sets (`mv-theme-*`), Figtree + Poppins,
  compact summary + Details (package per type, who's doing what — a shared line counts for
  each owner); rows show stacked avatars (2, then +N), status pill, type, function when
  several are in play, due/overdue; round check-off.
- **Kept consistent with the dashboard (audit fixes):**
  - **Snapshots** carry `assetBoards` (by task id); revert re-puts them after `restoreTasks`
    (whose delete cascades the boards away). Old snapshots without them keep each restored
    task's CURRENT board. Repo: `listAssetBoards` (paged) / `putAssetBoards` (upsert).
  - **Settings renames/removals** rewrite lines via `store.rewriteAssetLines` (CAS per board):
    asset type rename → `type`/`name`; removal → "Others"; person rename → `owners`; person
    removal → dropped from `owners`; function rename → `fn`. (Function removal is blocked
    while used, so no line can reference a removed function.)
  - **Task form conflict guard:** on save, if the live task differs from the one the form
    opened (`diffTask`, starring ignored) it shows what changed and needs a second Save to
    overwrite — the form saves whole records, so it would otherwise undo tab edits.
  - **Import "Clean & load all"** warns that asset lines go too.
  - **Tab can't empty a task** (form requires > 0 assets): checked optimistically and again
    on the fresh board.
  - **New function slice from the tab** gets work types: the task's types that function
    allows, else its first allowed type (`countsFromLines(…, workTypesFor)`), and the
    top-level `types` roll-up includes them.
  - Verified end-to-end on the LOCAL backend (revert/renames rewrite every task — never test
    those against the real database).
- ⚠️ **No sign-in gate here** — anyone with the link can edit lines and, through them, the
  task's asset counts. Same permissive RLS as the rest of the app.
- Don't use `crypto.randomUUID` (undefined in non-secure frames); a plain `.mv button`
  reset overrides component colours — use `:where(.mv button)`.

---

## 27. v0.11.0 — GCMC Dashboard, Effort-only, Showcase removed

- **Rebrand:** the app is **"GCMC Dashboard"** (`<title>`, sidebar/header brand line,
  `package.json` description). The dashboard route has no page title of its own — the
  header goes straight to the brand + scope controls. Repo/folder names are unchanged.
- **Effort-only dashboard:** the Assets ↔ Effort switch and `dashboardPrefs.workloadUnit`
  are gone (§20). The dashboard always reads the workload chart in effort hours and shows
  the Volume + Effort hero panels.
- **Showcase removed:** see §17.
- **Known leftovers (not yet cleaned up):** `components/EffortInfoModal.tsx` and
  `components/ui/StatCard.tsx` are no longer rendered anywhere; `analytics.countBySize`,
  `assetsByMonth` and `topRequestType` have no callers.
- **Help screenshots regenerated** for the Effort-only dashboard (capture script rewritten,
  §21). `effort-workload.png` (now identical to `dashboard-workload`) and
  `effort-explainer.png` were dropped; the rates editor's intro no longer mentions a switch.

---

## 28. Squad filter & share of demand ⚠️ v0.12.0

Squads (DOM, INTON especially) want their own numbers. The dashboard header's left slot now
holds a **`SquadFilter`** (`components/SquadFilter.tsx`) beside the function filter:
**All squads**, then DOM + INTON pinned, then every other squad (`withFallback(settings.squads)`,
so "Others" is pickable and last). Single-select on purpose.

- **Squads are their own things.** DOM SR / INTON SR (SR = Student Recruitment) are separate
  squads, NOT part of Domestic / INTON — `stakeholderGroup()` matching only the literal
  "DOM"/"INTON" is correct. Don't "fix" it.
- **State lives in the URL** — `/?squad=DOM` (`useSearchParams`, `replace: true`), so a
  squad can bookmark / be sent its own view. An unknown name (stale link after a rename) is
  ignored → All squads, never an empty dashboard. The function filter is still NOT in the URL.
- **Pipeline:** `tasks → fnTasks (function slices) → squadTasks (squad) → inSpan / inSource`.
  `filtered` / `sourceTasks` / `byMonth` / `chartYearTasks` / `srcByMonth` all read
  `squadTasks`, so every panel, span, Compare and match-range compose untouched.
  `filteredAll` / `sourceAll` are the same scope over EVERY squad (=== filtered/sourceTasks
  when no squad is picked) — only the share panels read them. `years` stays on all tasks.
- **By-squad panels** (titles unchanged — `isFitCard()` keys off them) become the squad vs
  `REST_SQUADS` = "All other squads" (`vsRest()`), from `filteredAll`, rendered by
  **`SquadVsRest`** (charts.tsx): one line per row — label · thick bar · figure · % — bars
  measured against the TOTAL (squad + rest), compare adds a delta + a source-share tick. The two
  cards STACK in one column (header grid 3 cols, `2xl:[1.4fr_1.05fr_1.15fr]`) — measured: the
  header row stays ~344px, same as the default view. Clicking the rest row opens the task list
  with every OTHER squad as `squad` params.
- **Lower layout differs by mode.** The four lower panels are built once as consts
  (`workloadCard`, `campaignCard`, `mixesRow`, `demandCard`) and laid out per mode: default =
  the original two columns (workload over campaign | mixes over demand); squad view = workload |
  mixes on top, then campaign ⅓ | share of demand ⅔ (a squad's campaign chart is a few bars).
- **Demand panel → share of demand.** Title "{squad}’s share of demand"; per type,
  `analytics.demandShareForSquad(tasks, squad, dim, names)` → `{ name, squad, rest }` (same
  counting rules as the stakeholder version: asset dim = breakdown counts, work-type dim =
  task asset total per type). Chart groups apply. Types the squad never requested are dropped
  and counted in the subtitle ("· N not requested"); columns sorted by the squad's share.
  Rendered with `StackedBarChart`'s new optional props: `colors` (explicit per key — the
  squad keeps `useSquadColor()`, the rest uses the new **`--chart-rest`** token, light
  `#c3c6d4` / dark `#3b3f7e`), `keyLabels` (stack keys stay the fixed, path-safe ids
  `squad`/`rest` — a squad name with a `.` would break recharts' `dataKey`), and
  `showShare` (tooltip "n of total (p%)" per column; `prev_*` segments measured against the
  source column). `StackedLegend` takes the same `colors`/`keyLabels`. All default-off, so
  the all-squads chart is unchanged. Help copy: `PANEL_INFO.demandShare`.
- **Deep links carry the scope:** `goTasks` appends `squad=<selected>` unless the click
  already names squads.
- **Verified** (Playwright, live data): the all-squads dashboard text + bar counts are
  identical before/after in year / total / half / compare; DOM view = 2,163 assets / 56
  tasks = DOM's rows in the all-squads ranking; rest rows reconcile (166 − 56); the rest row
  opens a task list of exactly that count; unknown `?squad=` falls back; both themes; no
  console errors. Not done: the Task List and Calendar don't read `?squad=` from the
  dashboard (the Task List has its own squad filter; clicks carry it).

### Same release (v0.12.0) — dashboard follow-ups

- **Drill-down pop-up.** `goTasks` no longer navigates: it sets `drill` (the filter
  `URLSearchParams`) and a near-full-screen `Modal` (`widthClass="max-w-[96vw] min-h-[88vh]"`)
  renders the REAL `TaskList` with `seed={drill} embedded`. `TaskList({ seed, embedded })`:
  `seed` replaces `useSearchParams()` as the source of starting filters (it only ever READS
  the URL, so it never touches the dashboard's `?squad=`); `embedded` drops the sticky page
  surround and Import & Backup. Keyed by the query so each click re-seeds. Title from
  `drillTitle()` ("DOM · Videos · 2026 H1") + an "Open in Task List" button (navigates to
  `/tasks?<same query>`). Nested modals (task details / edit form) stack correctly — Esc
  closes the top one only (Modal's `openModals` stack). Verified: counts equal the clicked
  figure, URL / filters / span / scroll / card text unchanged after closing, signed in + out.
- **Hero figure cap (wide screens).** `FIGURE_ROW` is a fixed 88px row; the Volume/Effort
  figures are cqw-sized and reached 192px on 2560px+ screens, spilling up into the header
  (measured 67px overlap at 4K in the DEFAULT view, 80px in the squad view). The font is now
  `clamp(…, var(--figure-max-volume|effort, 6.75rem))` = 108px → 86px glyphs, inside the row;
  `html[data-present] .figure-row` restores 12rem / 10rem, so full screen is unchanged (77px →
  184px presented). Measured 0 overlap 1280–3840, both views; ≤1920 sizes unchanged.
- **Filter labels.** `FunctionFilter` / `SquadFilter` buttons carry a tiny uppercase label
  ("Function" / "Squad") shown from **1360px** (`min-[1360px]:inline`): measured, with labels
  the header wraps its controls onto a 2nd row at ≤1320px; without them it is one row ≥1240px.
- **Workload grid.** `AreaTrendChart`'s `CartesianGrid` now draws month-start verticals
  (`verticalValues`) and every y tick, solid at `strokeOpacity 0.6`. ⚠️ The y-axis tick is an
  EMPTY render function, not `false`, when labels are hidden — with `tick={false}` recharts
  skips tick generation and the grid kept only its top and bottom lines (`horizontalValues`
  did not help: it needs the axis ticks too).
- **Span switch** (`SpanFilter`'s new `Segmented`): a bordered `bg-subtle` track with a
  hairline between unselected neighbours, so Total / By year / By half (and H1 / H2) read as one
  pick-one control. Also used by the Task List. (A red-tinted Compare button was tried and
  reverted — Compare stays neutral at rest, solid navy while on.)
- **About dialog** (`components/AboutModal.tsx`): clicking the RMIT logo — the sidebar brand
  (a button now; `stopPropagation` so it doesn't also collapse the sidebar), the header brand
  when the sidebar is collapsed, or the mobile header logo — opens it. Logo block + purpose, then
  a deliberately SMALL facts block (3 lines, text-xs): version · release date · title (from
  `CHANGELOG`), backend (Supabase / local) · live status, recorded tasks (drafts apart). State lives in `Layout` (`aboutOpen`), passed to
  `Sidebar` as `onAbout`.

### v0.13.0 — the squad scope on every page

- **`useSquadParam()`** (`components/SquadFilter.tsx`) is the single owner of `?squad=`:
  `{ squad, setSquad, options }`, validated against `withFallback(settings.squads)` (unknown →
  null). Dashboard and Calendar read it; `SQUAD_SCOPED_PATHS = ['/', '/tasks', '/calendar']`.
- **Sidebar carry:** `useSquadCarry()` in `Sidebar.tsx` rewrites the nav links of the scoped
  pages to keep `?squad=<one squad>` (desktop rail + `MobileNav`). Several squads are not
  carried.
- **Calendar:** `SquadFilter` leads the header's left slot; `tasks` = non-draft AND that squad;
  `years` still from every squad (stable selector). Holidays are never filtered. ⚠️ No divider
  after the filter: at 1280px with the sidebar open the header had 3px to spare (measured).
- **Task List:** its `squads` state stays the source of truth (multi-select). It is mirrored
  into `?squad=` (repeatable) and shown as the header `SquadFilter` (`selected` when exactly
  one, `summary="N squads"` when several; picking in the header sets `[squad]`). Both are
  skipped when `embedded` (the dashboard pop-up must not touch the dashboard's URL/header).
- **Verified:** Dashboard DOM → Task List (129 = 128 + 1 draft; the list shows drafts) →
  INTON (116) → Calendar keeps INTON (15 May: 18 tasks all / 4 INTON / 5 DOM) → Dashboard
  still DOM; pop-up keeps `/?squad=DOM`; two squads → "2 squads", not carried; headers one
  row at 1280/1366/1440; default dashboard identical to the baseline; no console errors.
- **"All" rows get a bullet too:** All GCMC / All squads carry a NEUTRAL dot (`bg-muted`) so
  they read as one of the choices rather than a heading. (A multi-colour split dot was tried
  and dropped — the user wanted it plain.)

---

## 29. The Mix panel (one bar, three readings) ⚠️ v0.14.0

The dashboard's **Asset mix** and **Work type mix** donuts were replaced by ONE panel,
`components/MixPanel.tsx` (title "Mix"), chosen on the `/lab/mix` demo page.

- **Switch:** Assets (deliverables by asset type) · Work types (tasks by work type — a task
  with several types counts in each, so the total reads "work-type tags") · Effort (hours by
  asset type from `settings.assetRates`, via `effortByAssetType`; unrated types drop out).
  The view is local component state (not a pref).
- **Display:** a HALF DONUT (180°, slices tween on a switch via a small rAF `useTween`,
  reduced-motion respected) with the total + unit in the centre, % labels inside slices ≥7%,
  a 5%-tick percentage scale outside (labels at 25/50/75%), a dashed inner hairline, and the
  hovered slice lifting 6px. The view switch is in the card HEADER, styled like the Squads
  demand tabs (always visible). (An in-arch `foreignObject` switch was tried and dropped.) The items sit to its RIGHT,
  left-aligned, one per line in faint `color-mix(--subtle 55%)` boxes, scrolling (with the
  `useScrollFade` mask) when they don't fit; `[justify-content:safe_center]` keeps a short list
  centred but a long one top-aligned and fully scrollable. The svg is `h-full w-full` with the
  "meet" aspect, so it fits BOTH dimensions (width-only sizing overflowed in full screen), and
  `xMaxYMid` so on wide screens — height-bound — the arch hugs the list instead of leaving a
  gap. Chart:list columns are 1.2:1 (1.1:1 at 2xl); at 2xl each row shows its full detail
  ("24% of tasks · 2,080 assets"), below that just the %. Past `MAX_ITEMS` (16) the smallest fold into a grey, non-clickable
  "Other (n)". (A segmented bar was the first version; the half donut replaced it the same
  day — see `/lab/mix` option M.)
- **Grouping kept, per reading:** Assets + Effort use the asset chart groups and the
  `groupAssetMix` switch; Work types uses the type groups + `groupWorkTypeMix`. The Dashboard
  passes the active groups and the right `groupControls(...)` for the current view through
  the `controls` prop, so the Group switch + gear always match what's shown.
- **Compare:** each row gets a `TrendDelta` vs the baseline year, and the baseline shows as a
  thin faded ring just outside the donut (same items, same colours).
- **Click-through:** a slice or row opens the tasks pop-up with `asset=` (Assets/Effort) or
  `type=` (Work types) for every member of a group (`expandChartSelection`).
- **Colour follows the item** (its group colour, or its index in the Settings list), never its
  rank. ⚠️ The 9-colour brand palette still repeats across 13 work types — same as the old
  donut; unresolved.
- **Height:** the panel and the workload card opposite are both `480px` (was 376px), written
  as literal classes in three places in Dashboard.tsx — Tailwind can't see a class built from
  a constant at runtime, so keep them in step by hand.
- `PANEL_INFO.effortMix` is the "?" copy for the Effort reading (Assets/Work types reuse
  `assetMix` / `workTypeMix`). `MixChart` in charts.tsx is no longer used by the dashboard.
- **Verified:** every OTHER panel identical before/after on the same data (28 readings across
  year/total/half/compare); fits 420px in all readings incl. compare (1440/1920, both themes);
  Group switch 7 → 10 rows; click-through counts; squad view; no console errors. ⚠️ Cards
  scale 1.008× on hover, so a hovered card measures ~423px — not a layout bug.
- **`/lab/mix`** (hidden demo, `src/pages/MixLab*.tsx`) still holds the alternatives,
  including set 4 — animated non-boxy charts (bubbles, racetrack, rose, sliding pills) fed by
  `buildMix`. Delete it once a direction is final.
- **Squads demand → Effort tab (v0.14.0):** `DemandDim` gained `'effort'` = WORK TYPES weighted
  by each task's effort hours (`demandByStakeholder(…, value)` / `demandShareForSquad(…, value)`
  take an optional per-task value; rows rounded for tooltips via `roundRows`). Not "effort by
  asset type": one rate per type means that would split exactly like the asset counts. Uses
  the work-type chart groups and click-through filters by `type`.

## 30. Day strip, month clicks, two-ring Mix, no data-driven sizing ⚠️ v0.15.0

- **Workload card → per-day strip** (`components/DayHeatmap.tsx`, rendered by
  `AreaTrendChart`'s `heatmap` prop). GitHub-style: a column per week, Mon at the top, one
  block per month placed inside that month's span on the chart's own x-axis. The shared
  axis maths lives in `lib/yearAxis.ts` (`MONTH_START_FRAC`, `monthEndFrac`, `monthAtFrac` —
  day-of-year / 366). Values are the Calendar page's (`buildYearLoad(…, 'effort')`: a task's
  hours spread evenly over start→end), so the strip shows where work SAT while the line adds
  tasks up by START month. Same rank-based heat ramp as the Calendar. Future days faded.
  - **Compare mode:** each day is coloured by its change vs the SAME WEEKDAY in the baseline
    year (364 days × years apart, so Monday meets Monday) — red busier, navy quieter, three
    rank-based steps each way (`HeatCompare`, `YoYLegend`). Two baseline loads (srcYear and
    srcYear+1) because 52 weeks back from late December lands in the following year.
  - Weekday labels need a 30px y-axis gutter (`yAxisW`), so the plot is a little narrower
    when the strip is on.
- **Hover / click on the workload chart:** a dot is only hovered within `DOT_HIT_R` (10px);
  anywhere else the MONTH is hovered (band behind the line via `MonthBandLayer`, tooltip with
  hours / last year / change / tasks started). Clicking a month opens the tasks that STARTED in
  it; clicking a day opens the tasks RUNNING that day. Month labels sit at the CENTRE of each
  month's span and light up (bold + pill) with the hovered month/dot/day.
  - Zoom (Jan→now) now ends at the END of the current month, not its mid-point, so every month
    in view keeps its full width (and its strip block fits).
- **Task List date window** (`lib/span.ts` `DateWindow`): `?from=&to=` = tasks that STARTED in
  the window, `?on=` = tasks RUNNING that day. Shown as a clearable chip; also used by the
  drill-down pop-up title. Dashboard month/day drills pass `{ ownWindow: true }` to `goTasks`
  so the span filter (year/half) isn't added on top.
- **Mix panel** is now a two-ring donut (outer = this view's split, inner = last year in
  Compare, otherwise a faint echo) with the list beside it. The donut ALWAYS uses the
  configured chart groups (`barAssetGroups` / `barTypeGroups`) and at most `MAX_BAR` (8)
  segments — the Group switch only affects the LIST. Hover links both ways (row ⇄ the segment
  holding it). Rows are roomy when they all fit, compact otherwise, then the list scrolls with
  the `useScrollFade` fade.
- **Layout:** the panel row uses the SAME column grid as the stat cards (`rowCols`), so edges
  line up: workload spans Volume+Effort; Mix over Asset count by campaign spans the two
  by-squad columns, as two equal rows. The Squads demand panel is hidden
  (`SHOW_SQUADS_DEMAND = false`), code kept. A `fit` screen (Tailwind raw screen: xl AND
  ≥900px tall, `tailwind.config.js`) makes the page exactly one viewport tall so 16:9/16:10
  screens don't scroll; below it the panels keep min heights and the page scrolls.
- ⚠️ **No panel may change size because of its data/view/Compare.** Charts and scrolling lists
  are `absolute inset-0` inside layout-sized boxes (a chart that measures its box must never
  also size it — the Mix panel used to grow when ungrouped and never shrink back); header
  lines that vary by view are one line; Compare deltas sit in a reserved fixed-height line in
  the Volume/Effort cards. Verified by measuring every card across grouped/ungrouped, each Mix
  view, Compare and a squad view at 1440×800, 1920×860, 1920×1050, 2560×1300 — identical.
- **Pop-ups over full view:** `Modal` is `z-[70]` (above the full-screen card, z 60–62), the
  image lightbox `z-[80]`. A modal marks Escape `preventDefault()` and `CardPresenter` ignores
  a handled Escape (`isModalOpen()` alone isn't enough — React closes the modal before the
  window listener runs), so the first Escape closes the pop-up and the second leaves full view.
- **Task details** pop-up is compact (`max-w-3xl`, tags in one row, a facts strip with people,
  one line per function's types + assets).
- Testing gotcha: Playwright's `hover()` on a donut segment aims at the arc's bounding-box
  centre, which is the hole — hover a point on the path (`getPointAtLength`) instead.
- Lab pages `/lab/demand` (Squads demand alternatives) and `/lab/side` (15 candidate panels)
  are LOCAL ONLY, like `/lab/mix` — uncommitted, routes not in the release.

## 31. Asset lines, shared FA links, task-list context menu, Videos Hub ⚠️ v0.16.0

- **Asset lines** (`tasks.links` jsonb `{ lines: AssetLine[] }`, `types.ts`): one line per
  deliverable — `name` (required, unique per task, auto "Asset n"), `faUrl` (final-artwork
  link, optional, must pass `checkAssetUrl`), `imageIds` (into the task's existing `images`
  — storage + orphan cleanup unchanged) and `videos` (YouTube / Vimeo only, verified before
  adding: YouTube via the thumbnail's natural width, Vimeo via its CORS oEmbed). Helpers in
  `lib/links.ts` (`normalizeLinks` also reads the short-lived `{assets, videos}` shape;
  `withLooseImages` shows images on no line as a "Demo images" line with a fixed id, so
  opening an old task is never "dirty").
  - ⚠️ `taskInputToRow` includes `links` ONLY when the input carries it — partial-input
    callers (CSV merge, monday sync) never wipe lines. Pre-migration strip-and-retry guards in
    `supabaseRepository` (a save WITH lines throws a clear message). **Migration APPLIED
    2026-12-03** via the Supabase CLI (`supabase/migrations/20261203000000_task_asset_lines.sql`).
  - Editor: `components/TaskAssetsEditors.tsx` (collapsible lines, `LineSummary` shared with
    `TaskDetails`). The task form's Assets panel saves ON ITS OWN (`saveAssets`: built on the
    task's CURRENT stored values; the saved task becomes the form's `baseline`, so a later
    "Save changes" neither sees assets as dirty nor warns "changed elsewhere"). Typed-but-
    unadded video links and bad lines block Done / Save. The monday "Assets tab" footer icon
    is hidden (`SHOW_ASSETS_TAB_LINK = false`, code kept).
- **Shared FA links** (`lib/faLinks.ts`, `components/FaLinkInput.tsx`): lines still store
  plain URLs; the field suggests links used on this task's other lines, then other tasks
  (search matches decoded URLs, task and asset names), shows "Shared with …", and
  `ReplaceFaDialog` re-points a link everywhere (other tasks saved immediately through
  `updateTask`, so their logs record it; the open task in the form).
- **Task List right-click menu** (`components/ui/ContextMenu.tsx`): Edit / View details ·
  Add asset… (`QuickAddAsset.tsx` — name, FA link via `FaLinkInput`, a video checked live) /
  Assets (opens the form on the panel via `initialPanel`) · Star, only this campaign / squad
  · copy code / name, monday · history · delete. Focus goes to the MENU on open (a focused
  first item looks pre-selected); focus styles are `focus-visible` only.
- **GCMC Videos Hub** (`/videos`, `pages/VideosHub.tsx`): a standalone public route OUTSIDE
  the app shell (store only; own floating sidebar with categories, recently watched (per
  browser), theme switch; linked from the app sidebar above Help). Real entries = YouTube
  videos on asset lines (`lib/hubVideos.ts`); `SHOW_DEMO_VIDEOS = true` adds 46 RMIT
  channel videos + the GCMC showreel from `data/demoVideos.ts` (categories / FA folders made
  up). Read-only.
  - YouTube with its interface off (`components/hub/YtPlayer.tsx`, IFrame API, nocookie
    host, pointer-events none, captions unloaded). YouTube draws its title / pause / logo for
    ~3 s of EVERY playback (verified on a bare embed) and redraws it all on RESUME — so
    players are never paused-then-resumed (re-mount instead), and they render at 5120 px and
    are scaled down + cropped, which pushes the chrome out of view and shrinks the centre
    pause button to a speck. Embeds stream at most the video's own top quality (1080p for
    these — checked at 1280–5120 px), so the large render costs no bandwidth. The full view
    (`VideoDetail`) uses YouTube's NORMAL player with controls, per the user.
  - Videos stream from YouTube; Vercel only serves the app bundle.

## 32. Video categories, real hub data, hub Settings ⚠️ v0.17.0

**Categories.** `settings.video_categories` jsonb — ordered `[{ id, name, icon }]`
(migration `20261204000000_video_categories.sql`, seeded with 7). Videos store category
**ids** (`ShowcaseVideo.categories`), so renaming in Settings never touches tasks; a
category in use can't be removed (`useCategoryUsage` counts task videos + hub videos).
Icons are **Material Symbols Rounded** from Google Fonts, subset to `MATERIAL_ICONS`
(`lib/materialIcons.ts`, injected once by `ensureMaterialIcons`); `MIcon` renders one and
falls back to `movie` for unknown names so ligature text never shows. Picker:
`components/ui/IconPicker.tsx`. Editor: `components/VideoCategoriesEditor.tsx`
(Settings → Videos Hub tab). Video category control: `VideoCategoryPicker`
(`components/VideoCategoryChips.tsx`) — one button + checklist, with "New category" that
saves straight back to Settings. Required: `lineProblems` flags a video without one;
`linesSignature` includes categories (else edits wouldn't save).

**Titles.** `settings.video_hub` jsonb `{ titleSource: 'youtube' | 'asset' }` (migration
`20261204010000`). `verifyVideo` now returns the YouTube title (public oEmbed, CORS-OK);
`makeVideo` stores it plus `addedAt` (the hub's upload date). Videos saved before that are
looked up by the hub and cached per browser (`mwr.hub.ytTitles`) — the hub never writes.

**Real data.** The 47 demo videos were written onto 47 random live video-type tasks as
one asset line each (links column ONLY — checksum of every other column unchanged);
`SHOW_DEMO_VIDEOS = false`. The demo showreel line was later removed (the team's own
"GCMC Showreel" task holds it).

**Hub Settings** — `/videos/settings` (route `/videos/*`; signed-in only, else redirected).
Videos not on any task live in `settings.hub_videos` jsonb (`StandaloneVideo[]`, migration
`20261204020000`, YouTube only), shown via `videosFromHub`. Page: `components/hub/HubSettings.tsx`
(add form + overview table of every hub video; edit/remove for "Added here" rows only).

**Tasks from the hub.** `components/hub/HubTaskModal.tsx` — details for everyone;
signed in: Edit task / Edit assets (`TaskDetails.onEditAssets`, `TaskForm initialPanel`).
Opened from a card's "Open task" pill, the video view's Task row and the Settings table.

**Video view** (`VideoDetail`): hub lockup on top, Museo title, a label/value facts list
(incl. YouTube), FA card with copy-link. The panel has `lg:[contain:size]` so it never
sets the dialog's height — long lists scroll inside. Esc closes a pop-up over it first
(`isModalOpen`).

**Other.** Settings page is tabbed (Dashboard / Calendar / Videos Hub, remembered,
`#videos-hub` / `#holidays` deep links) with the version in the header via `useHeaderSlots`.
Task List: no-match search + Enter → New task named after the search
(`useNewTask().openNewTaskNamed`). Hub logo type options are still being chosen:
`components/hub/HubBrand.tsx` previews them with `?brand=a…e` (temporary).

## 33. PublicationView (draft) and Cloudflare R2 ⚠️ v0.27.0

**What.** `/publications` (`src/pages/PublicationView.tsx`, own HTML entry `publications/index.html`,
vite input `publicationview`, vercel rewrite) — the team's PDFs as cover cards, newest year first.
One card per **publication**; its **variants** are language versions (first = default, others a
chip away). Open (inline) / Download (attachment, readable filename) / optional **FA folder**
(SharePoint, `faUrl` on the publication or a variant). Lockup: `HubLockup name="PublicationView"`
(HubBrand's wordmark now takes a `name`). Dark by default like VideoView. A "Draft" note is
TEMPORARY until uploads exist.

**Where the files live.** Cloudflare **R2** bucket `gcmc-publications` in the **RMIT** Cloudflare
account (`8e3349d81fd0ed72370d3b9905d7b332`, danh.nguyen15@rmit.edu.vn) — free tier: 10 GB stored,
**downloads free**. Served by the read-only Worker `workers/publications`
(`https://gcmc-publications.danh-nguyen15.workers.dev`): `/manifest.json`, `/covers/<slug>.jpg`,
`/pdf/<slug>.pdf` (`?download=<name>` → attachment). Range requests pass through (R2 always
reports a `range` object — only honour it when the request had a `Range` header).
Only covers load with the page; a PDF is fetched on Open / Download.

**Deploying / uploading (for now, by CLI).** Wrangler uses a SEPARATE sign-in for the RMIT
account so the personal one (neest, 7note) is untouched:
`XDG_CONFIG_HOME='E:\WORK_OFFLINE\apps\App_data_temp\.wrangler-rmit' CLOUDFLARE_ACCOUNT_ID=8e3349d81fd0ed72370d3b9905d7b332 npx wrangler …`
(`deploy` from `workers/publications`; `r2 object put gcmc-publications/<key> --file … --remote`).
`manifest.json` is the list — rebuild + re-upload it when files change.

**Next (planned).** Uploads from PublicationView and from a task's Assets tab (asset lines hold
images, videos **and** PDFs; one line = one publication, its PDFs = languages), gated by a Supabase
function that checks the sign-in and issues a short-lived signed upload pass the Worker verifies;
covers made in the browser with pdf.js; direct uploads stored in settings (new column).

## 34. Publications on tasks, the reader, nav ⚠️ v0.28.0

**Data.** `AssetLine.publications?: PublicationFile[]` (R2 keys `file` / `cover`, language,
pages, bytes, downloadName, addedAt) + `AssetLine.publication?: PublicationInfo` (description,
year — null = undated, absent = the task's end/start year — audience, otherLanguages = in the
FA folder, not uploaded). A line with PDFs IS a publication; the first PDF is the default.
`normalizeLinks` keeps both (cleaned), `lineIsEmpty` and `linesSignature` count them — older
builds dropped unknown line fields on save, so data like this must only be written once the
reading code is live.

**Where it shows.** `lib/publications.ts`: `pubUrl`, `pubSize`, `pubDownloadUrl`,
`publicationsFromTasks`. PublicationView (now inside `StoreProvider`) lists tasks' publications,
then the bucket's `manifest.json` entries whose files are on no task. `components/pub/PublicationReader.tsx`
= the reader (like VideoDetail): the PDF in the browser's viewer (touch: cover + "Open the PDF"),
languages, facts, Task (opens HubTaskModal), Final artwork card, Download / Open in new tab.
Task Assets: `PublicationPanel` in TaskAssetsEditors (rename languages, Make default, remove,
details); LineSummary counts "n PDFs"; TaskDetails shows the covers. Adding PDFs from a task
waits for the upload gatekeeper (see §33 "Next").

**Nav.** Sidebar: the book is PublicationView (`/publications`), Help moved to a button in the
Settings header; VideoView and PublicationView open in a new tab (`newTab`, phone label
"Publications").

**Data placed (2026-12-07).** The 5 publications were put on tasks (Adult Learner Guide, COP
Parents guide, 2026 Publications ×2, International Guide paid social video brief); backup of
those tasks before: `App_data_temp/backups/tasks-before-publications-2026-12-07.json`.

## 35. PublicationView main interface, uploads, separate themes ⚠️ v0.29.0

**Uploads (gatekeeper).** Supabase Edge Function `publication-upload`: `action:'session'` takes
username + password (hashed and checked on the server against app_users) and returns a 30-day
HMAC token (browser: localStorage `mwr.pubToken`, fetched quietly at sign-in, cleared at
sign-out); `action:'pass'` (op put / delete / list) returns `{exp, sig}` valid 15 min. The Worker
checks `X-Pass-Exp` / `X-Pass-Sig` over `${op}
${key}
${size}
${type}
${exp}`; writable keys
only `pdf/<slug>.pdf` and `covers/<slug>.jpg`, ≤100 MB. Secret = `PUBS_UPLOAD_SECRET` (Supabase)
= `UPLOAD_SECRET` (Worker). `lib/pubUpload.ts`: covers made in the browser with pdfjs-dist
(dynamic import), `uploadPublicationPdf`, `deleteFile`, `listFiles`. `components/pub/AddPdf.tsx`
is the upload tile (asks for the password once if the token is missing).

**Settings data.** `settings.publications` (StandalonePublication[] — added in PV Settings, key
`pv:<id>`) and `settings.publication_view` ({title, description, categories[{id,name}]});
`PublicationInfo.categories` holds category ids. Columns: migrations 20261207000000 / 010000.
`components/pub/PublicationSettings.tsx` (/publications/settings): title/description,
categories, all publications (task ones → "Edit on task"), storage cleanup (unreferenced R2 files).

**The row (`components/pub/BookRow.tsx`).** Covers on the inside of a cylinder whose axis is the
camera: perspective = R, x = R·sinφ, z = R·(1−cosφ), rotateY(−φ) — equal gaps along the arc,
side covers larger and angled. ONE rAF loop writes transforms (no React renders); the list
repeats to fill; covers past the edge are skipped (visibility hidden). Arrival: starts ~1100 px/s
(700 phone) and eases to the 34 px/s drift (k = 1.25 for 2.6 s). Drag 1:1 + coast; hover stops.
The row box is clipped only sideways (overflow-x clip); `main` has overflow-clip so the big side
covers never add page scroll.

**Page fit.** Cover width = (window height − everything else) / 1.7 (1.61 phones), clamped
120–280 (phones 120–190); `short` (≤820 px tall) tightens the heading and spacing. Header is a
3-column grid from 1280 px so the categories sit at the true centre; below that they get their
own centred row. Search is ONE input that stays mounted in every mode (keeps focus) — under the
description in the row, at the top of the grid while searching / in View all.

**Themes per part.** `lib/theme.ts` stores the toggle per part: `mwr.theme` (dashboard),
`mwr.theme.videos`, `mwr.theme.publications`; `showPageTheme(fallback)` on entry,
`restoreAppTheme()` on leaving. The three index.html boot scripts use the same keys (VideoView
falls back to `mwr.hub.defaultTheme` then dark; PublicationView to light).

**Formatting note.** Project style ≈ `prettier --no-semi --single-quote --print-width 200`
(there is no prettier config — plain `npx prettier` rewrites files with semicolons/double quotes).

**v0.29.1.** `PublicationPrefs` (in `components/pub/PublicationSettings.tsx`) holds the settings;
the /publications/settings page wraps it, and the dashboard's Settings has a PublicationView tab
(`#publications`) with `<PublicationPrefs embedded />` (panels switch to bg-subtle blocks via a
small context). The background pixel was tried and removed.

**v0.29.2.** Reader: signed in, "Edit details" replaces "Open in new tab" (visitors keep it) —
a task's publication opens `HubTaskModal` on `startOn="assets"`; a standalone one opens the
exported `PublicationForm` in a Modal and saves `settings.publications`. Link preview:
`public/og-publicationview.jpg` (1200×630, same template as VideoView's: navy #060726, lockup,
headline, tilted covers) + og/twitter tags in `publications/index.html`.

## 36. Insights (anonymous view tracking) ⚠️ v0.30.0

**Collecting.** `lib/insights.ts` — `<InsightsTracker/>` (in main.tsx, inside the router) sends a
`view` per route and its on-screen `time` (visible seconds only); `useItemInsights('video'|'pub', …)`
in VideosHub (full view) and PublicationView (reader) sends `*_open` / `*_time`; the reader's
Download sends `pub_download`. Visitor id = localStorage `mwr.vid`, visit = sessionStorage
`mwr.sid`; `team` = a signed-in browser. OFF in dev, for `navigator.webdriver`, and with Do Not
Track / Global Privacy Control. Batched; sent with sendBeacon as text/plain (no preflight).

**Pipeline.** POST `https://gcmc-publications…workers.dev/v` (the publications Worker): validates,
adds Cloudflare's country / region / city / lat-lon (rounded 0.1° ≈ 10 km; never the IP), inserts
into Supabase `insight_events` with the anon key (Worker secrets SUPABASE_URL, SUPABASE_ANON_KEY).
RLS: anon/authenticated may INSERT only; no SELECT. Reading = `insights_summary(p_from, p_to,
p_app, p_team)` (security definer → jsonb: totals incl. returning / one-page / watch & read time,
daily per app, countries, cities, referrers, devices, browsers, pages, videos, publications,
weekday×hour, map places). Migrations 20261207020000 / 030000 (applied live).

**The tab.** Settings → Insights (lazy-loaded `components/insights/InsightsPanel.tsx`): page switch
(All / Dashboard / VideoView / PublicationView), period (7/30/90 days, 12 months, compared with the
period before), include-the-team switch. Wide screens: no box — `DotMap` is a fixed layer across
the content area behind the buttons (CSS mask fades the top and right), the stats sit on the
right; the stage fills the window (no scrolling). `DotMap`: `lib/worldDots.ts` (generated dot grid,
1.5°, ISO alpha-2 per dot, Natural Earth via world-atlas — script kept in the scratchpad only),
drawn once to an off-screen canvas; drag pans + wraps (coast after release); pulses/hover on a
second canvas. App colours validated with the dataviz validator (light #4F4FC8/#E61E2A/#D08C00,
dark #7B86F2/#D41F2C/#C49410). Gotcha: an `sr-only` TABLE still lays out its rows — wrap it in a
`div.sr-only`.

**v0.30.1 — renamed PublicationView → PublicationShelf** (everything people see, plus comments).
Unchanged on purpose: the address `/publications`, code names (`PublicationViewPage`,
`PublicationViewPrefs`, `settings.publicationView` / column `publication_view`, the file
`pages/PublicationView.tsx`), storage keys, the Worker / bucket names, and past changelog entries.
Sections 33–36 above still say "PublicationView" — same thing.

**v0.30.2 — Insights stats column redesigned.** Visitors (big, Inter semibold) + `Delta` (↑/↓ % in
emerald/red, or "No earlier data" / "No change"); a 2×2 hairline `<dl>`: Visits, Page views, Avg.
visit, Total time; `Table` (name + two right-aligned columns, faint currentColor share bar behind
each row, fixed `slots`) for Countries (visitors · share) and the page's own table (All: pages;
VideoView: opens · watched; PublicationShelf: opens · downloads; Dashboard: views · avg time).
`short` (stage < 720px) tightens; `tiny` (< 600px) hides the trend. No uppercase tracked labels.

**v0.30.3 — task editor tabs.** `TaskForm` opens with a "Details · Assets (n)" tab strip
(`role=tablist aria-label="Task"`); it replaces the old footer "Assets" button and the "Back to
task" links (leaving Assets still runs `closeAssets` checks; a new task's Assets footer says "Back
to details"). The Modal no longer narrows for `.task-assets-panel` (the panel centres itself at
max-w-6xl), and wide modals sit at 6vh from the top on desktop instead of centring, so switching
tabs never moves the header.

## 37. Video shape (vertical / landscape) ⚠️ v0.30.4

**How it's known.** `links.youtubeShape(id)` asks YouTube's public oEmbed for the **Shorts form**
of the link (`youtube.com/shorts/<id>`): it answers 113×200 for a vertical video, 200×113 for a
wide one. (The `watch?v=` form is useless here — always ~16:9, once 4:3 for a Short. Other
signals checked: `/shorts/<id>` answers 200 for Shorts vs 303 → watch for normal videos, and
`i.ytimg.com/vi/<id>/oardefault.jpg` exists only for some Shorts — server-side only, not used.)
CORS allows the app's origin. Vimeo: its oEmbed width/height.

**Stored.** `verifyVideo` returns `shape`; `makeVideo` / the hub's `VideoForm` save it as
`ShowcaseVideo.shape` / `StandaloneVideo.shape` (`normalizeHubVideos` keeps it; task lines keep
whole video objects). `HubVideo.shape`: stored, else `useYoutubeShapes` looks it up once per
browser (localStorage `mwr.hub.ytShapes`) — never written back. All 47 videos as of 2026-12-11
are landscape. No layout uses it yet (planned: blurred fill, a vertical row, a tall player).

**Seen in.** VideoView settings → All videos → "Shape" toggle (off by default; localStorage
`mwr.hub.showShape`) adds a last column (desktop table only).

**v0.30.5.** `VideoDetail`: `video.shape === 'vertical'` → the dialog is `(100vh−2.5rem)·9/16 + 420px`
wide and the player `aspect-[9/16]` (phones: 62vh tall, centred). Tested on "Studio life in
Architectural Design" (player 512×910 at 1600×950). Shape detection notes for 1:1: hqdefault
thumbnails of Shorts are cropped full-frame (no bars) and dark footage fools bar-measuring, so
YouTube's free signals can't tell square reliably.

**v0.31.0 — exact proportions, no black bars.** Source: the official **YouTube Data API v3**
(`videos?part=player&maxWidth=1000&maxHeight=1000` → `embedWidth/embedHeight` keep the video's
proportions) through the publications Worker: `GET /yt?id=<id>` → `{width,height}` (cached 30
days). Secret `YOUTUBE_API_KEY` — Google Cloud project **GCMC VideoView** (`gcmc-videoview`),
key "VideoView video sizes", restricted to the YouTube Data API v3 (no app restriction: it's used
server-side). Free quota 10k units/day; 1 unit per lookup. (Watch-page reading from the Worker is
refused by YouTube; oEmbed only gives buckets — e.g. 4:3 for a 6:5 video.)

`links.youtubeRatio` / `shapeOfRatio` (vertical < 0.9 < square < 1.1 < landscape) / `cleanRatio`;
`verifyVideo` returns `ratio` (+ shape; oEmbed-Shorts shape only as a fallback); stored as
`ShowcaseVideo.ratio` / `StandaloneVideo.ratio`; `useYoutubeRatios` fills older videos once per
browser (localStorage `mwr.hub.ytRatios`). Display: `VideoDetail` sizes the dialog to
`(100vh−2.5rem)·ratio + 420px` (CSS var `--vr`) and the player `aspect-ratio: ratio`; `YtPlayer`
takes `ratio` and enlarges its 16:9 frame so the PICTURE covers the box; `components/hub/Poster.tsx`
draws stills: with a known ratio it checks (canvas, ytimg allows CORS) whether bars are really in
the still where they'd be, and zooms just past them (Shorts' stills are often cropped edge to edge
or blurred-sided — left alone). Shape column: "Landscape 6:5" etc.

**v0.32.0 — masonry grid.** VideosHub grid mode (category / search / filters) renders `<Masonry>`:
column count = floor((width + gap) / (300·thumbScale + gap)) (phones ≥ 2), each video goes to the
shortest column by its tile height (colW ÷ ratio, 16:9 until known). `VideoCard tile`: box
`aspect-ratio: ratio`, no caption under it on hover devices — a bottom gradient overlay shows title,
category · date and FA / Task pills on hover; touch devices keep a small caption. Home's rows are
unchanged (16:9 cards).

**v0.32.1 — Home rows.** Row cards are tiles too (`VideoCard tile inRow`): height = a 16:9 card of the
row width (`--cw × 9/16`), width = that × the video's ratio; hover overlay as in the masonry (tall
tiles: 3-line title, smaller text).

**v0.32.2 — Home = one masonry.** The Latest + per-category sideways rows are gone (`Row`,
`useDragScroll`, `ArrowBtn`, `LATEST_COUNT` removed); Home shows the cover, then "All videos (n)"
in `<Masonry>`, newest first. Categories stay in the sidebar / phone chips.

**v0.32.3.** Home's masonry uses `shuffled` — a seeded order by video key (seed picked once per page
load), so it mixes shapes each visit but never jumps while browsing. Tiles always have a small caption
under them (13px title, 11px "category · date", 6px below the tile; 26px gap to the next tile —
16px on phones); the hover overlay now only carries the FA folder / Task pills. Note: the white pixel
on some stills is RMIT's logo inside YouTube's own thumbnails, not the app.

**v0.32.4 — bigger tiles, feature tiles.** `Masonry` is now absolutely positioned: columns ≈ 380px ×
thumbScale (phones 2); ~26% of wide/square videos (hash of the key, so the same ones) span two columns
when two neighbouring columns end within 20% of a column width of each other (no real holes); tall
videos never span. Caption height 40px is part of every tile's slot.

**v0.32.5 — layout experiment undone.** `pages/VideosHub.tsx` restored to its v0.31.0 version
(commit 1d84442): Home rows, 16:9 cards, the original grid. The masonry work (v0.32.0–0.32.4:
masonry grid, shaped row tiles, one-wall Home, mixed order + captions, bigger + two-column feature
tiles) lives in git history (a092792 … ce1cce7) if wanted again. Exact proportions, `Poster`,
ratio-aware `YtPlayer` and the full view (v0.31.0) are unchanged.

**v0.32.6 — previews fit inside.** `YtPlayer fit="contain"` (card preview + hover pop-up): when the
video's ratio differs from the box by >3%, the player is clipped to the picture's own area (centred,
whole) and a blurred, dimmed copy of the still (`blur-2xl brightness-75 scale-125`) fills the box,
fading in with the video. The Home cover keeps `fit="cover"`.

**v0.32.7 — landscape-only cover.** `hubVideos.coverEligible(v)` = shape unknown or 'landscape'.
`isCoverVideo` is false for others; the MIN_COVER_VIDEOS rule counts landscape videos only;
`coverPool` picks from ticked landscape videos (falls back to all landscape, then all — never empty).
VideoView settings: a non-landscape video's cover tick is greyed (dashed, 40%), `aria-disabled`,
with the tooltip "Only landscape videos can be the cover — a vertical/square video would be cropped…".

**v0.32.8 — edit in the All videos list.** `HubSettings` `saveVideo(v, patch)`: standalone videos →
`settings.hubVideos`; task videos → `updateTask` built from the task's current values, patching the
line (`faUrl`; `name` when titles come from asset names on a one-video line) and the video (`title`,
`categories` ids, `sizes`, `lengths`, `addedAt`). Cells: `InlineText` (title, FA link — validated with
`checkAssetUrl`, Enter/blur saves, Esc cancels), `VideoCategoryPicker` (never saves an empty list),
`VideoSpecsPicker`, `InlineDate`. Save failures show a line above the table. Column order: Video,
Categories, Specs, Cover, Source, Final artwork, Uploaded. **Fix:** `linesSignature` now includes each
video's `title` and `addedAt` — before, `updateTask`'s "nothing changed" check (taskLog.diffTask)
silently skipped title/date-only edits.

**v0.32.9.** All videos list: the name is no longer renamed in place — it opens the edit panel (own video
→ `VideoForm`; task video → `HubTaskModal` on Assets), like the row's pencil. `VideoSpecsPicker`
gained `emptyText` (the list passes "—").

**v0.33.0 — move videos; own size in specs.** `hubVideos.ratioLabel / ownSize / allSizes` (own size
first, then `sizes` minus it). Used by the size filter + facets (label "Sizes"), `VideoDetail` (`SizeList`,
▶ marks the playing size), the All videos Specs cell (▶ own size, then `VideoSpecsPicker` over the OTHER
sizes — saving drops a stored duplicate of the own size) and the phone list line.
Source column → "Move video" (`MovePanel`, searchable tasks + "Not on a task"); `moveVideo` ADDS to the
target first (task: new asset line — or the whole line when the video was alone on it, keeping name +
FA link; VideoView: a `StandaloneVideo` with categories/specs/date/shape/ratio/FA link), THEN removes it
from where it was (a failure leaves a duplicate, never a loss). The ↗ beside the task still opens it.

**v0.33.1.** `VideoSpecsPicker bare prefix={…}`: a borderless one-line trigger (prefix = ▶ own size, then
"· other versions"; nothing extra when empty). Used by the All videos Specs cell.

## 38. Real VideoView videos + own descriptions ⚠️ v0.34.0

**Import (2026-12-21).** Source: SharePoint "Production Team Content.xlsx" → sheet "VideoView data"
(task, type, Source LINK = FA, title, description, YouTube link, green-marked categories). The 46
placeholder video lines (every task video line except "GCMC Showreel") were removed and 16 real
videos added, in one transaction (backup: `App_data_temp/backups/videos-before-sheet-import-2026-12-21-1544.json`,
all tasks' `links` + `hub_videos`):
- 10 on their tasks, one asset line each (name = title, FA = the sheet's Source LINK): VCE Careers
  Expos, Open Day 2025 Production, Liz Wang ×3, My Open Day short form (sheet said "homepage video"),
  Graduation Videos 2025 ×2, VTAC Timely, Change of Preference.
- 6 WIL in Design student shorts → `settings.hub_videos` (no task "[INTON H1 and H2] WIL in Design
  video" exists yet — move them from All videos → Source when it does).
- Skipped: sheet rows without a YouTube link; "Meet 2025 graduate Melody (part 2)" has the same link
  as part 1 (80MOLBuRqiA) — needs the right link.
- **Types = the sheet's columns I–R** (green = applies; a video can have several): CoVE→`cove`,
  STEM→`stem`, DSC→`dsc`, CoBL→`cobl`, Grad→`graduation`, Openday→`open-day-roadshows`,
  Brand→`brand-ad`, INTON→`international`, Domestic→`domestic`, Alumni→`alumni` (names and
  order are exactly the sheet's headers, then Showreels; ids kept from before; Alumni added
  2026-12-21, icon `diversity_3`). Showreels (`showcase`) = the GCMC showreel only. Videos with no
  marks have no type (VideoView's "Uncategorised" row). `addedAt` = YouTube publish date.
- The sheet's VideoView column (H) is ticked for every video in the app; column S "Note" says what's
  missing (no task, no FA, no YouTube link, duplicate link).

**Descriptions.** `ShowcaseVideo.description` / `StandaloneVideo.description` = the video's OWN
description (a stakeholder's wording) and always wins. Without one, VideoView shows **YouTube's**
description: Worker `GET /yt` now asks `part=player,snippet` and returns
`{width,height,title,description,publishedAt}` (cache key `yt-info-v2`); `links.youtubeInfo` tidies
it (`tidyYoutubeDescription` drops hashtag-only lines). `hubVideos.useYoutubeInfo` looks up videos
missing a ratio or description once per browser (localStorage `mwr.hub.ytInfo`, replaces
`mwr.hub.ytRatios`) — never written back, so YouTube edits show up for new browsers. `HubVideo.customDescription`
marks an own description. The task note is no longer used as a description. Editing: task Assets →
"Own description" under each video (empty = YouTube's); VideoView's own videos: edit panel →
Description. `linesSignature` includes the description so description-only edits save.

**v0.34.1.** Task Assets → each video: `VideoDescription` is a picker-style button (“YouTube description”
muted / “Own description” bold, same h-8 style as the category and versions pickers) opening a 420px
portal editor: textarea (YouTube’s text as placeholder via `youtubeInfo`), “Edit YouTube’s” copies it in,
“Use YouTube’s” clears the own one. Focuses the box only when an own description exists (the red
focus ring read as an error on open).

**v0.35.0 — one Edit video pop-up.** `HubSettings.EditVideoModal({video: HubVideo})` edits ANY video:
VideoView's own → its `StandaloneVideo`; a task video → `VideoForm` with `onSubmit` that rewrites that
entry (url/videoId/title/categories/sizes/lengths/addedAt/description/shape/ratio) + the line's `faUrl`
via `updateTask` (title goes on the line name when titleSource = asset and the line has one video).
Used by VideosHub `cardActions.edit` (cards, peek, VideoDetail) and the settings list. `VideoForm` got
`selfKey` (skip self in the duplicate check), `onSubmit`, `submitLabel`; categories required only when
adding; the description box shows YouTube's text as placeholder (`youtubeInfo`). ⚠️ `VideoForm`'s
submit calls `stopPropagation`: opened from inside TaskForm (task Assets → tile), React bubbles the
submit through the portal and would submit + close the task. In task Assets the tile (thumbnail +
title + types) opens the same form with `submitLabel="Apply"`, writing into the line DRAFT only.
`TaskDetails` redesigned (eyebrow, facts row, workload total + split bar, function rows with Work text
and an asset name/count grid; Overview | Assets tabs when it has asset lines). `VideoDetail.ClampedText`:
~8 lines (172px) with a mask fade + Show more.
⚠️ Vite dev server once served a stale `?t=` module after a mid-edit save ("ClampedText is not
defined"); re-saving the files fixed it.

**v0.35.1.** `CodeNameField searchOnOpen` (= new task opened with `initialName`, e.g. Task List search →
Enter): the opening name is NOT treated as "already looked up" (`autoFilledQueryRef` starts null) and
`runSearch()` opens the monday matches on mount. Existing tasks still open without a search. A
background exact single match that auto-fills now also closes the list.

**v0.35.2.** Workload chart hover readout is an ABSOLUTE overlay on the card header (`workloadCard` in
Dashboard.tsx), not part of `CardHeader`'s `action`. In flow it squeezed the subtitle onto another line,
pushed the plot ~15px down and hovered a different dot. The subtitle goes `invisible` while it shows (keeps
its space); an invisible copy of the title reserves its width, and a long name wraps to its own line.
⚠️ When measuring this in a test, move onto the card first: `.card:hover` on the dashboard scales 1.008.
