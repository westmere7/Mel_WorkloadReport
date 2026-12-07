-- PublicationView's own settings (v0.29): the page's title and description, and its
-- categories (in display order). { title?, description?, categories:[{ id, name }] }
-- Additive and safe to re-run.
alter table public.settings
  add column if not exists publication_view jsonb not null default '{}'::jsonb;

notify pgrst, 'reload schema';
