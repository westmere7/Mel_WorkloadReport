-- Asset lines on tasks (v0.16): each deliverable's name, FA (final artwork) link and
-- demo images / YouTube-Vimeo links, stored as jsonb { "lines": [...] }.
-- Additive and safe to re-run: existing rows get '{}' and nothing else changes.
alter table public.tasks add column if not exists links jsonb not null default '{}'::jsonb;

-- Make the new column visible to the API straight away.
notify pgrst, 'reload schema';
