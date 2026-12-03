-- Videos added straight to the Videos Hub (v0.17) — not on any task; managed in the
-- hub's own Settings (signed-in only). YouTube only:
-- [{ id, url, videoId, title, categories:[category ids], addedAt, faUrl, description?, addedBy? }]
-- Additive and safe to re-run.
alter table public.settings
  add column if not exists hub_videos jsonb not null default '[]'::jsonb;

-- Make the new column visible to the API straight away.
notify pgrst, 'reload schema';
