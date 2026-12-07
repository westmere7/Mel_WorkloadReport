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

notify pgrst, 'reload schema';
