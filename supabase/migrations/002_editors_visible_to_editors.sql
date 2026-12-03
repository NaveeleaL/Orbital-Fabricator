-- Orbital Fabricator – migration 002
-- Lets editors see the names of all other editors (needed for the change log).
-- Run once: Supabase Dashboard → SQL Editor → New query → paste → Run

create policy "Editors can see all editors" on public.editors
  for select to authenticated using ((select public.is_editor()));
