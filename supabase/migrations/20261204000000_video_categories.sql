-- Videos Hub categories (v0.17): Settings → Videos Hub. Ordered list of
-- { id, name, icon } where icon is a Material Symbols name. Videos on task asset lines
-- reference categories by id (links.lines[].videos[].categories).
-- Additive and safe to re-run: seeds the starter set only while the list is empty.
alter table public.settings
  add column if not exists video_categories jsonb not null default '[]'::jsonb;

update public.settings
set video_categories = '[
  {"id":"student-life","name":"Student life","icon":"backpack"},
  {"id":"study-at-rmit","name":"Study at RMIT","icon":"school"},
  {"id":"research","name":"Research","icon":"science"},
  {"id":"design-art","name":"Design & art","icon":"palette"},
  {"id":"talks-events","name":"Talks & events","icon":"mic"},
  {"id":"community-impact","name":"Community & impact","icon":"volunteer_activism"},
  {"id":"brand-culture","name":"Brand & culture","icon":"favorite"}
]'::jsonb
where video_categories = '[]'::jsonb;

-- Make the new column visible to the API straight away.
notify pgrst, 'reload schema';
