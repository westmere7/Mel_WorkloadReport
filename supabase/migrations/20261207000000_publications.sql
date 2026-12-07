-- Publications added straight to PublicationView (v0.29) — not on any task; managed in its
-- own Settings (signed-in only). PDFs live in Cloudflare R2 (workers/publications):
-- [{ id, title, faUrl, info:{ description?, year?, audience?, otherLanguages? },
--    variants:[{ id, language, file, cover, pages, bytes, downloadName?, addedAt? }], addedAt, addedBy? }]
-- Additive and safe to re-run.
alter table public.settings
  add column if not exists publications jsonb not null default '[]'::jsonb;

-- Make the new column visible to the API straight away.
notify pgrst, 'reload schema';
