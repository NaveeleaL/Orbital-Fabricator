-- Orbital Fabricator – migration 003
-- Recipes get a base yield (how much of the material the process recovers)
-- and an optional credit cost per run.
-- Run once: Supabase Dashboard → SQL Editor → New query → paste → Run

alter table public.recipes
  add column yield_pct numeric not null default 100 check (yield_pct > 0 and yield_pct <= 100),
  add column cost_credits numeric check (cost_credits >= 0);

update public.stats
set name = 'Processing yield',
    unit = '% points',
    description = 'Added to the base yield of recipes, e.g. 70 % base + 5 = 75 %'
where key = 'processing_yield';
