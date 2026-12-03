-- Orbital Fabricator – migration 003
-- Recipes get an optional credit cost per run (e.g. station refinery fees).
-- Recipe amounts are stored exactly as the game shows them, so there is no
-- separate yield column; bonuses from skills/upgrades are applied on top.
--
-- Safe to run more than once. Also removes the yield_pct column from an
-- earlier draft of this migration, if it was already applied.
-- Run: Supabase Dashboard → SQL Editor → New query → paste → Run

alter table public.recipes add column if not exists cost_credits numeric check (cost_credits >= 0);
alter table public.recipes drop column if exists yield_pct;

update public.stats
set name = 'Processing yield',
    unit = '%',
    description = 'Bonus on recipe output amounts (smelting, refining, crafting), e.g. +10 % → 12 Silicon becomes 13.2'
where key = 'processing_yield';
