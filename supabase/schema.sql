-- ════════════════════════════════════════════════════════════════
-- RMIT Workload Report — Supabase schema
-- Run this in the Supabase SQL Editor (Dashboard → SQL → New query).
-- ════════════════════════════════════════════════════════════════

create extension if not exists "pgcrypto";

-- ── Tasks ───────────────────────────────────────────────────────
create table if not exists public.tasks (
  id              uuid primary key default gen_random_uuid(),
  squad           text not null,
  campaign        text not null,
  code            text not null default '',
  name            text not null,
  types           text[] not null default '{}',
  asset_total     integer not null default 0,
  asset_breakdown jsonb not null default
                    '{"image":0,"video":0,"publication":0,"html5":0,"gif":0}'::jsonb,
  people          text[] not null default '{}',
  start_date      date,
  end_date        date,
  half            text not null default 'H1' check (half in ('H1', 'H2')),
  size            text not null default 'M' check (size in ('XS', 'S', 'M', 'L', 'XL')),
  note            text not null default '',
  images          jsonb not null default '[]'::jsonb,
  created_by      text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- Add the `size` column to pre-existing tables (idempotent).
alter table public.tasks
  add column if not exists size text not null default 'M'
  check (size in ('XS', 'S', 'M', 'L', 'XL'));

-- Add the `note` column to pre-existing tables (idempotent).
alter table public.tasks
  add column if not exists note text not null default '';

-- Add the `created_by` column to pre-existing tables (idempotent). Nullable —
-- tasks created before this migration have no recorded creator.
alter table public.tasks
  add column if not exists created_by text;

-- Add the `images` column to pre-existing tables (idempotent). JSON array of
-- { id, url, w, h } — the images themselves live in Supabase Storage.
alter table public.tasks
  add column if not exists images jsonb not null default '[]'::jsonb;

-- Per-function workload slices (idempotent). Map of function name →
-- { types, assetBreakdown, assetTotal, timelineOn, startDate, endDate }.
-- NULL = legacy task recorded before functions existed (treated as belonging
-- entirely to Vietnam Design; upgraded lazily when next edited). The task's
-- top-level types/asset_breakdown/asset_total/dates stay the COMBINED roll-up.
alter table public.tasks
  add column if not exists function_data jsonb;

-- Draft flag (idempotent). A draft was saved with only a name — required fields
-- still missing. Shown faded in the task list; contributes NOTHING to the
-- dashboard. Cleared automatically when the task is completed and re-saved.
alter table public.tasks
  add column if not exists draft boolean not null default false;

-- Starred flag (idempotent). A personal quick-filter marker; no effect on the
-- dashboard or reporting.
alter table public.tasks
  add column if not exists starred boolean not null default false;

-- Monday link URL (idempotent). Direct link to the item on monday.com
alter table public.tasks
  add column if not exists monday_url text;

-- Per-task edit log (idempotent). Array of { at, by, action, changes[] } entries,
-- appended by the app on create and on every field-changing edit. Lives on the
-- task row, so deleting the task deletes its log.
alter table public.tasks
  add column if not exists edit_log jsonb not null default '[]'::jsonb;

-- Asset links + showcase videos (idempotent). { assets: [{ id, url, label }],
-- videos: [{ id, url, provider, videoId, title?, thumb? }] } — LINKS only; the files
-- themselves stay where they live (SharePoint, YouTube…). Demo IMAGES stay in `images`.
alter table public.tasks
  add column if not exists links jsonb not null default '{}'::jsonb;

create index if not exists tasks_created_at_idx on public.tasks (created_at desc);
create index if not exists tasks_squad_idx      on public.tasks (squad);
create index if not exists tasks_campaign_idx   on public.tasks (campaign);
create index if not exists tasks_half_idx        on public.tasks (half);

-- ── Settings (single row holding the editable lists) ────────────
create table if not exists public.settings (
  id         text primary key default 'app',
  squads     text[] not null default
                array['INTON','DOM','Student Recruitment','BPX','RMIT VN','Alumni','Agent Management'],
  campaigns  text[] not null default '{}',
  types      text[] not null default '{}',
  people     text[] not null default '{}',
  asset_types text[] not null default
                array['Image','Video','Publication','HTML5 ad','GIF / Motion'],
  size_durations jsonb not null default
                '{"XS":7,"S":28,"M":42,"L":56,"XL":182}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Add the `asset_types` column to pre-existing tables (idempotent).
alter table public.settings
  add column if not exists asset_types text[] not null default
    array['Image','Video','Publication','HTML5 ad','GIF / Motion'];

-- Add the `squads` column to pre-existing tables (idempotent).
alter table public.settings
  add column if not exists squads text[] not null default
    array['INTON','DOM','Student Recruitment','BPX','RMIT VN','Alumni','Agent Management'];

-- Add the `size_durations` column to pre-existing tables (idempotent). Days each
-- task size adds to the start date when auto-filling the end date.
alter table public.settings
  add column if not exists size_durations jsonb not null default
    '{"XS":7,"S":28,"M":42,"L":56,"XL":182}'::jsonb;

-- Governance toggle: when false, group items in use by ≥1 task can't be removed.
alter table public.settings
  add column if not exists allow_remove_used boolean not null default false;

-- Map of person NAME → monday.com user id, for auto-filling "Persons in charge".
alter table public.settings
  add column if not exists people_monday jsonb not null default '{}'::jsonb;

-- monday.com board ids the New Task auto-fill searches (all at once). The mapped
-- columns are the same across these boards, so only the board id differs.
alter table public.settings
  add column if not exists monday_boards jsonb not null default '["1967557512","5026397227"]'::jsonb;

-- Optional friendly names per board id: { "<board id>": "<name>" }. Label only —
-- the auto-fill still searches by board id.
alter table public.settings
  add column if not exists monday_board_names jsonb not null default '{}'::jsonb;

-- Squad/Campaign auto-select keywords: { "<name>": ["keyword", …] }. When a task
-- name contains any of a squad/campaign's keywords, the task form auto-selects it.
alter table public.settings
  add column if not exists squad_keywords jsonb not null default '{}'::jsonb;
alter table public.settings
  add column if not exists campaign_keywords jsonb not null default '{}'::jsonb;

-- Dashboard chart display groups: { "asset": [group…], "type": [group…] } where a
-- group is { id, name, color, items[] }. Purely presentational — bundles asset /
-- work types into one slice on the dashboard mix + demand charts.
alter table public.settings
  add column if not exists chart_groups jsonb not null default '{"asset":[],"type":[]}'::jsonb;

-- Approximate output rate per asset type: { "<asset type>": { "qty": 12, "per": "day" } }
-- where `per` is 'hour' or 'day'. An absent key = not specified (never a stored 0).
-- Drives the dashboard's Effort view, which weighs every deliverable by its type's
-- rate (300 photo edits/day vs 2 banners/day) so slow work isn't read as
-- unproductive. Effort is derived at read time: stored totals and exports still
-- count every asset as 1, so editing a rate never rewrites history.
alter table public.settings
  add column if not exists asset_rates jsonb not null default '{}'::jsonb;

-- Edit log for the rates above: [{ at, by, changes[] }], oldest first. A rate is a
-- multiplier on every Effort figure the dashboard shows, so changing one silently
-- restates the past — this is the only place the OLD value survives, which is what
-- lets a shifted total be explained rather than just noticed. Append-only in the
-- app, capped at the most recent 100 entries (RATE_LOG_LIMIT in lib/rateLog.ts) so
-- the settings row can't grow without limit — every save reads and writes it.
alter table public.settings
  add column if not exists asset_rates_log jsonb not null default '[]'::jsonb;

-- Team-defined holidays / closures for the Calendar page (Settings → Holidays):
-- [{ id, name, start, end, scope: 'melbourne' | 'vietnam' | 'all' }]
alter table public.settings
  add column if not exists custom_holidays jsonb not null default '[]'::jsonb;

-- Videos Hub categories (Settings → Videos Hub): ordered [{ id, name, icon }], icon is a
-- Material Symbols name. Videos on task asset lines reference them by id.
alter table public.settings
  add column if not exists video_categories jsonb not null default '[]'::jsonb;

-- Videos Hub display preferences (Settings → Videos Hub): { titleSource: 'youtube' | 'asset' }.
alter table public.settings
  add column if not exists video_hub jsonb not null default '{"titleSource":"youtube"}'::jsonb;

-- Videos added straight to the Videos Hub (not on any task) — the hub's own Settings:
-- [{ id, url, videoId, title, categories:[category ids], addedAt, faUrl, description?, addedBy? }]
alter table public.settings
  add column if not exists hub_videos jsonb not null default '[]'::jsonb;

-- GCMC functions that record workload (task-form tabs). Array of
-- { name, color, workTypes, assetTypes }; order = tab order. The type lists are
-- INCLUSIONS (only listed types appear on that tab); the seed offers the full
-- default master lists. Newly added master types are NOT auto-added — the app
-- opts each function in. Legacy rows storing hiddenWorkTypes/hiddenAssetTypes
-- (exclusion model) are migrated to inclusion on read by normalizeFunctions().
alter table public.settings
  add column if not exists functions jsonb not null default '[
    {"name":"Vietnam Design","color":"red","workTypes":["Concept development","Video editing","Graphic design (static)","Digital display","Publication","Motion graphic","Tiktok"],"assetTypes":["Image","Video","Publication","HTML5 ad","GIF / Motion"]},
    {"name":"Melbourne Design","color":"teal","workTypes":["Concept development","Video editing","Graphic design (static)","Digital display","Publication","Motion graphic","Tiktok"],"assetTypes":["Image","Video","Publication","HTML5 ad","GIF / Motion"]},
    {"name":"Production","color":"gold","workTypes":["Concept development","Video editing","Graphic design (static)","Digital display","Publication","Motion graphic","Tiktok"],"assetTypes":["Image","Video","Publication","HTML5 ad","GIF / Motion"]},
    {"name":"Contents","color":"green","workTypes":["Concept development","Video editing","Graphic design (static)","Digital display","Publication","Motion graphic","Tiktok"],"assetTypes":["Image","Video","Publication","HTML5 ad","GIF / Motion"]}
  ]'::jsonb;

insert into public.settings (id, campaigns, types, people)
values (
  'app',
  array['BAU','SEM1','SEM2','SEM3','China Roadshow','ISC Roadshow',
        'SEA Roadshow','Open Day','VTAC','Change of Preference','Always On'],
  array['Concept development','Video editing','Graphic design (static)',
        'Digital display','Publication','Motion graphic','Tiktok'],
  array['Truc','Tuyet','Danh','Eden','Duc','Trinh','Tran']
)
on conflict (id) do nothing;

-- ── App users (sign-in that unlocks editing) ────────────────────
-- Anyone with the URL can browse; signing in unlocks editing. Passwords
-- are stored as SHA-256 hashes and verified client-side, so this is a
-- lightweight UX gate, NOT hard security — the anon key still has full
-- table access (see the RLS note below).
create table if not exists public.app_users (
  username      text primary key,
  password_hash text not null,
  created_at    timestamptz not null default now()
);

-- Default account: admin / gcmc2026. Change the password with e.g.
--   update public.app_users
--     set password_hash = encode(digest('new-password', 'sha256'), 'hex')
--     where username = 'admin';
-- Add more users the same way with an insert.
insert into public.app_users (username, password_hash)
values ('admin', '6f054b199406396d5fb19af352c7968a4494a4cfb73f218eae0b7095bd39dfad')
on conflict (username) do nothing;

alter table public.app_users enable row level security;
drop policy if exists "anon can read app_users" on public.app_users;
create policy "anon can read app_users" on public.app_users
  for select using (true);
-- Allows the in-app "Account" settings to change a username/password. The
-- client verifies the current password first; this is a UX gate, not a wall.
drop policy if exists "anon can update app_users" on public.app_users;
create policy "anon can update app_users" on public.app_users
  for update using (true) with check (true);

-- ── Row Level Security ──────────────────────────────────────────
-- The sign-in above is a client-side gate only. The policies below grant
-- the public anon key full read/write access — fine for an internal tool
-- behind a private URL, but TIGHTEN THESE (or add Supabase Auth) before
-- exposing the app publicly.
alter table public.tasks    enable row level security;
alter table public.settings enable row level security;

drop policy if exists "anon full access to tasks" on public.tasks;
create policy "anon full access to tasks" on public.tasks
  for all using (true) with check (true);

drop policy if exists "anon full access to settings" on public.settings;
create policy "anon full access to settings" on public.settings
  for all using (true) with check (true);

-- ── Realtime ────────────────────────────────────────────────────
-- Broadcast task changes to all connected clients so the dashboard and
-- task list update live. Idempotent: only adds the table if not already
-- in Supabase's realtime publication.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'tasks'
  ) then
    alter publication supabase_realtime add table public.tasks;
  end if;
end $$;

-- Also broadcast settings changes (editable lists + size durations) so the
-- dashboard/task form update live across clients. Idempotent.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'settings'
  ) then
    alter publication supabase_realtime add table public.settings;
  end if;
end $$;

-- ── Storage: task images ────────────────────────────────────────
-- A PUBLIC bucket for task images. Images are compressed to WebP client-side
-- and stored under an unguessable UUID filename ("<uuid>.webp"). Public read
-- means the URLs embed directly (used by the task list and task details). The anon key can upload/delete (consistent with the
-- app's open RLS above) — tighten with the rest before exposing publicly.
insert into storage.buckets (id, name, public)
values ('task-images', 'task-images', true)
on conflict (id) do nothing;

drop policy if exists "anon read task-images" on storage.objects;
create policy "anon read task-images" on storage.objects
  for select using (bucket_id = 'task-images');

drop policy if exists "anon upload task-images" on storage.objects;
create policy "anon upload task-images" on storage.objects
  for insert with check (bucket_id = 'task-images');

drop policy if exists "anon delete task-images" on storage.objects;
create policy "anon delete task-images" on storage.objects
  for delete using (bucket_id = 'task-images');

-- ── Year snapshots ──────────────────────────────────────────────
-- Frozen archives of the full workload state. The heavy JSON payload (incl.
-- base64 demo images) lives in the PRIVATE `snapshots` Storage bucket below;
-- this table holds only lightweight metadata for the Settings list.
create table if not exists public.snapshots (
  id           uuid primary key default gen_random_uuid(),
  year         integer not null,
  name         text not null default '',
  comment      text not null default '',
  created_by   text,
  task_count   integer not null default 0,
  image_count  integer not null default 0,
  bytes        bigint not null default 0,
  app_version  text,
  storage_path text not null,
  created_at   timestamptz not null default now()
);
create index if not exists snapshots_created_at_idx on public.snapshots (created_at desc);

-- Years a snapshot is tagged with (empty [] = "all years"); the single `year`
-- column above stays as the representative year for older rows + sorting.
alter table public.snapshots
  add column if not exists years jsonb not null default '[]'::jsonb;

alter table public.snapshots enable row level security;
drop policy if exists "anon full access to snapshots" on public.snapshots;
create policy "anon full access to snapshots" on public.snapshots
  for all using (true) with check (true);

-- ── Storage: snapshots (PRIVATE) ────────────────────────────────
-- Not public: the snapshot JSON is a full data export, so it's fetched via the
-- API (.download()) with the anon key + the select policy below rather than a
-- guessable public URL. Anon can read/write/delete (consistent with the app's
-- open RLS) — tighten before exposing publicly.
insert into storage.buckets (id, name, public)
values ('snapshots', 'snapshots', false)
on conflict (id) do nothing;

drop policy if exists "anon read snapshots" on storage.objects;
create policy "anon read snapshots" on storage.objects
  for select using (bucket_id = 'snapshots');

drop policy if exists "anon upload snapshots" on storage.objects;
create policy "anon upload snapshots" on storage.objects
  for insert with check (bucket_id = 'snapshots');

drop policy if exists "anon update snapshots" on storage.objects;
create policy "anon update snapshots" on storage.objects
  for update using (bucket_id = 'snapshots') with check (bucket_id = 'snapshots');

drop policy if exists "anon delete snapshots" on storage.objects;
create policy "anon delete snapshots" on storage.objects
  for delete using (bucket_id = 'snapshots');

-- ── Asset lines (monday "Assets" tab) ──────────────────────────────
-- One row per task: its asset lines (batches with a person in charge + status)
-- and user groups, as a jsonb board. Line totals always equal the task's asset
-- counts (the tab keeps them in step). Deleted with the task. Idempotent.
create table if not exists public.task_asset_lines (
  task_id     uuid primary key references public.tasks(id) on delete cascade,
  board       jsonb not null default '{"lines":[],"groups":[]}'::jsonb,
  updated_at  timestamptz not null default now()
);

alter table public.task_asset_lines enable row level security;
drop policy if exists "anon full access to task_asset_lines" on public.task_asset_lines;
create policy "anon full access to task_asset_lines" on public.task_asset_lines
  for all using (true) with check (true);

-- Broadcast changes so every open Assets tab updates live.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'task_asset_lines'
  ) then
    alter publication supabase_realtime add table public.task_asset_lines;
  end if;
end $$;

-- Insights: anonymous view tracking for the dashboard, VideoView and PublicationView.
--
-- One row per event. Visitors are a random id kept in their browser (no names, no IP
-- addresses); country / region / city come from Cloudflare (the Worker adds them).
-- Anyone may ADD an event (the Worker posts them); nobody can read the raw rows
-- through the API — the Insights tab reads totals via insights_summary().

create table if not exists public.insight_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  visitor text not null check (char_length(visitor) between 8 and 40),
  session text not null check (char_length(session) between 8 and 40),
  app text not null check (app in ('dash', 'vv', 'pv')),
  kind text not null check (kind in ('view', 'time', 'video_open', 'video_time', 'pub_open', 'pub_time', 'pub_download')),
  path text check (char_length(path) <= 200),
  item text check (char_length(item) <= 200),
  title text check (char_length(title) <= 200),
  seconds integer check (seconds between 0 and 86400),
  referrer text check (char_length(referrer) <= 200),
  device text check (device in ('mobile', 'tablet', 'desktop')),
  browser text check (char_length(browser) <= 40),
  country text check (char_length(country) <= 2),
  region text check (char_length(region) <= 80),
  city text check (char_length(city) <= 80),
  team boolean not null default false
);

create index if not exists insight_events_at_idx on public.insight_events (at);

alter table public.insight_events enable row level security;
drop policy if exists insight_events_insert on public.insight_events;
create policy insight_events_insert on public.insight_events for insert to anon, authenticated with check (true);
revoke all on public.insight_events from anon, authenticated;
grant insert on public.insight_events to anon, authenticated;

-- Totals for the Insights tab. p_app: 'dash' | 'vv' | 'pv' | null (all). p_team = false leaves
-- out visits by signed-in team members. Days are Melbourne days.
create or replace function public.insights_summary(p_from timestamptz, p_to timestamptz, p_app text default null, p_team boolean default true)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with e as (
    select * from public.insight_events
    where at >= p_from and at < p_to
      and (p_app is null or app = p_app)
      and (p_team or not team)
  ),
  v as (select * from e where kind = 'view'),
  -- A visit = one browser tab session; its first view says where it came from.
  firsts as (
    select distinct on (session) session, referrer from v order by session, at
  )
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'visitors', (select count(distinct visitor) from v),
      'visits', (select count(distinct session) from v),
      'views', (select count(*) from v),
      'seconds', (select coalesce(sum(seconds), 0) from e where kind = 'time'),
      'videoOpens', (select count(*) from e where kind = 'video_open'),
      'pubOpens', (select count(*) from e where kind = 'pub_open'),
      'downloads', (select count(*) from e where kind = 'pub_download')
    ),
    'daily', coalesce((
      select jsonb_agg(d order by d->>'day', d->>'app') from (
        select jsonb_build_object('day', to_char(at at time zone 'Australia/Melbourne', 'YYYY-MM-DD'), 'app', app, 'views', count(*), 'visitors', count(distinct visitor)) d
        from v group by to_char(at at time zone 'Australia/Melbourne', 'YYYY-MM-DD'), app
      ) x
    ), '[]'::jsonb),
    'apps', coalesce((
      select jsonb_agg(jsonb_build_object('app', app, 'views', n, 'visitors', u) order by n desc)
      from (select app, count(*) n, count(distinct visitor) u from v group by app) x
    ), '[]'::jsonb),
    'countries', coalesce((
      select jsonb_agg(jsonb_build_object('country', country, 'visitors', u, 'views', n) order by u desc, n desc)
      from (select coalesce(country, '') country, count(distinct visitor) u, count(*) n from v group by 1 order by 2 desc, 3 desc limit 12) x
    ), '[]'::jsonb),
    'cities', coalesce((
      select jsonb_agg(jsonb_build_object('city', city, 'region', region, 'country', country, 'visitors', u) order by u desc)
      from (select city, max(region) region, max(country) country, count(distinct visitor) u from v where city is not null and city <> '' group by city order by 4 desc limit 12) x
    ), '[]'::jsonb),
    'referrers', coalesce((
      select jsonb_agg(jsonb_build_object('referrer', referrer, 'visits', n) order by n desc)
      from (select coalesce(nullif(referrer, ''), '') referrer, count(*) n from firsts group by 1 order by 2 desc limit 12) x
    ), '[]'::jsonb),
    'devices', coalesce((
      select jsonb_agg(jsonb_build_object('device', device, 'visitors', u) order by u desc)
      from (select coalesce(device, 'desktop') device, count(distinct visitor) u from v group by 1) x
    ), '[]'::jsonb),
    'browsers', coalesce((
      select jsonb_agg(jsonb_build_object('browser', browser, 'visitors', u) order by u desc)
      from (select coalesce(browser, 'Other') browser, count(distinct visitor) u from v group by 1 order by 2 desc limit 8) x
    ), '[]'::jsonb),
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object('path', path, 'app', app, 'views', n, 'seconds', s) order by n desc)
      from (
        select p.path, p.app, p.n, coalesce(t.s, 0) s
        from (select path, app, count(*) n from v group by path, app order by 3 desc limit 12) p
        left join (select path, app, sum(seconds) s from e where kind = 'time' group by path, app) t using (path, app)
      ) x
    ), '[]'::jsonb),
    'videos', coalesce((
      select jsonb_agg(jsonb_build_object('item', item, 'title', title, 'opens', n, 'seconds', s) order by n desc, s desc)
      from (
        select item, max(title) title, count(*) filter (where kind = 'video_open') n, coalesce(sum(seconds) filter (where kind = 'video_time'), 0) s
        from e where kind in ('video_open', 'video_time') and item is not null group by item order by 3 desc, 4 desc limit 12
      ) x
    ), '[]'::jsonb),
    'publications', coalesce((
      select jsonb_agg(jsonb_build_object('item', item, 'title', title, 'opens', n, 'seconds', s, 'downloads', dl) order by n desc, dl desc)
      from (
        select item, max(title) title, count(*) filter (where kind = 'pub_open') n, coalesce(sum(seconds) filter (where kind = 'pub_time'), 0) s,
               count(*) filter (where kind = 'pub_download') dl
        from e where kind in ('pub_open', 'pub_time', 'pub_download') and item is not null group by item order by 3 desc, 5 desc limit 12
      ) x
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.insights_summary(timestamptz, timestamptz, text, boolean) from public;
grant execute on function public.insights_summary(timestamptz, timestamptz, text, boolean) to anon, authenticated;


-- Insights, more: map locations (rounded lat/lon from Cloudflare, ≈10 km), and the summary
-- gains returning visitors, one-page visits, watch/read time, weekday × hour, and map points.

alter table public.insight_events add column if not exists lat numeric(4, 1) check (lat between -90 and 90);
alter table public.insight_events add column if not exists lon numeric(4, 1) check (lon between -180 and 180);
create index if not exists insight_events_visitor_idx on public.insight_events (visitor, at);

-- Totals for the Insights tab. p_app: 'dash' | 'vv' | 'pv' | null (all). p_team = false leaves
-- out visits by signed-in team members. Days are Melbourne days.
create or replace function public.insights_summary(p_from timestamptz, p_to timestamptz, p_app text default null, p_team boolean default true)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with e as (
    select * from public.insight_events
    where at >= p_from and at < p_to
      and (p_app is null or app = p_app)
      and (p_team or not team)
  ),
  v as (select * from e where kind = 'view'),
  -- A visit = one browser tab session; its first view says where it came from.
  firsts as (
    select distinct on (session) session, referrer from v order by session, at
  )
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'visitors', (select count(distinct visitor) from v),
      'visits', (select count(distinct session) from v),
      'views', (select count(*) from v),
      'seconds', (select coalesce(sum(seconds), 0) from e where kind = 'time'),
      'videoOpens', (select count(*) from e where kind = 'video_open'),
      'pubOpens', (select count(*) from e where kind = 'pub_open'),
      'downloads', (select count(*) from e where kind = 'pub_download'),
      -- visitors first seen before this period (all-time, same filters)
      'returning', (select count(*) from (select distinct visitor from v) x where exists (
        select 1 from public.insight_events o where o.visitor = x.visitor and o.kind = 'view' and o.at < p_from
          and (p_app is null or o.app = p_app) and (p_team or not o.team))),
      -- visits that saw one page only
      'singlePage', (select count(*) from (select session from v group by session having count(*) = 1) x),
      'videoSeconds', (select coalesce(sum(seconds), 0) from e where kind = 'video_time'),
      'pubSeconds', (select coalesce(sum(seconds), 0) from e where kind = 'pub_time'),
      'countries', (select count(distinct country) from v where coalesce(country, '') <> '')
    ),
    -- when people come: Melbourne weekday (1 = Mon) × hour
    'hours', coalesce((
      select jsonb_agg(jsonb_build_object('dow', dow, 'hour', hr, 'views', n))
      from (select extract(isodow from at at time zone 'Australia/Melbourne')::int dow, extract(hour from at at time zone 'Australia/Melbourne')::int hr, count(*) n from v group by 1, 2) x
    ), '[]'::jsonb),
    -- map points: rounded locations (≈10 km), busiest first
    'places', coalesce((
      select jsonb_agg(jsonb_build_object('lat', lat, 'lon', lon, 'city', city, 'country', country, 'visitors', u, 'views', n) order by u desc)
      from (select lat, lon, max(city) city, max(country) country, count(distinct visitor) u, count(*) n from v where lat is not null and lon is not null group by lat, lon order by 5 desc limit 300) x
    ), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(d order by d->>'day', d->>'app') from (
        select jsonb_build_object('day', to_char(at at time zone 'Australia/Melbourne', 'YYYY-MM-DD'), 'app', app, 'views', count(*), 'visitors', count(distinct visitor)) d
        from v group by to_char(at at time zone 'Australia/Melbourne', 'YYYY-MM-DD'), app
      ) x
    ), '[]'::jsonb),
    'apps', coalesce((
      select jsonb_agg(jsonb_build_object('app', app, 'views', n, 'visitors', u) order by n desc)
      from (select app, count(*) n, count(distinct visitor) u from v group by app) x
    ), '[]'::jsonb),
    'countries', coalesce((
      select jsonb_agg(jsonb_build_object('country', country, 'visitors', u, 'views', n) order by u desc, n desc)
      from (select coalesce(country, '') country, count(distinct visitor) u, count(*) n from v group by 1 order by 2 desc, 3 desc limit 250) x
    ), '[]'::jsonb),
    'cities', coalesce((
      select jsonb_agg(jsonb_build_object('city', city, 'region', region, 'country', country, 'visitors', u) order by u desc)
      from (select city, max(region) region, max(country) country, count(distinct visitor) u from v where city is not null and city <> '' group by city order by 4 desc limit 12) x
    ), '[]'::jsonb),
    'referrers', coalesce((
      select jsonb_agg(jsonb_build_object('referrer', referrer, 'visits', n) order by n desc)
      from (select coalesce(nullif(referrer, ''), '') referrer, count(*) n from firsts group by 1 order by 2 desc limit 12) x
    ), '[]'::jsonb),
    'devices', coalesce((
      select jsonb_agg(jsonb_build_object('device', device, 'visitors', u) order by u desc)
      from (select coalesce(device, 'desktop') device, count(distinct visitor) u from v group by 1) x
    ), '[]'::jsonb),
    'browsers', coalesce((
      select jsonb_agg(jsonb_build_object('browser', browser, 'visitors', u) order by u desc)
      from (select coalesce(browser, 'Other') browser, count(distinct visitor) u from v group by 1 order by 2 desc limit 8) x
    ), '[]'::jsonb),
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object('path', path, 'app', app, 'views', n, 'seconds', s) order by n desc)
      from (
        select p.path, p.app, p.n, coalesce(t.s, 0) s
        from (select path, app, count(*) n from v group by path, app order by 3 desc limit 12) p
        left join (select path, app, sum(seconds) s from e where kind = 'time' group by path, app) t using (path, app)
      ) x
    ), '[]'::jsonb),
    'videos', coalesce((
      select jsonb_agg(jsonb_build_object('item', item, 'title', title, 'opens', n, 'seconds', s) order by n desc, s desc)
      from (
        select item, max(title) title, count(*) filter (where kind = 'video_open') n, coalesce(sum(seconds) filter (where kind = 'video_time'), 0) s
        from e where kind in ('video_open', 'video_time') and item is not null group by item order by 3 desc, 4 desc limit 12
      ) x
    ), '[]'::jsonb),
    'publications', coalesce((
      select jsonb_agg(jsonb_build_object('item', item, 'title', title, 'opens', n, 'seconds', s, 'downloads', dl) order by n desc, dl desc)
      from (
        select item, max(title) title, count(*) filter (where kind = 'pub_open') n, coalesce(sum(seconds) filter (where kind = 'pub_time'), 0) s,
               count(*) filter (where kind = 'pub_download') dl
        from e where kind in ('pub_open', 'pub_time', 'pub_download') and item is not null group by item order by 3 desc, 5 desc limit 12
      ) x
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.insights_summary(timestamptz, timestamptz, text, boolean) from public;
grant execute on function public.insights_summary(timestamptz, timestamptz, text, boolean) to anon, authenticated;

notify pgrst, 'reload schema';
