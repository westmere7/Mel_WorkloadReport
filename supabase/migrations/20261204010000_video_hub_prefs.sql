-- Videos Hub display preferences (v0.17): Settings → Videos Hub.
-- { "titleSource": "youtube" | "asset" } — a video's hub title is its YouTube title
-- (default) or its asset line's name. Additive and safe to re-run.
alter table public.settings
  add column if not exists video_hub jsonb not null default '{"titleSource":"youtube"}'::jsonb;

-- Make the new column visible to the API straight away.
notify pgrst, 'reload schema';
