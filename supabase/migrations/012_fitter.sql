-- Fitter: modules of a saved ship can be switched off.
--
-- * player_ships.module_off: same shape as modules, true = switched off,
--   e.g. { "High": [false, true, false], "Mid": [true] }. A switched-off
--   module still takes CPU and power grid, but has no effect and draws no power.
-- * as_storage keeps its meaning and gets a name in the app:
--   true  = ship    (its cargo hold counts as a storage)
--   false = fitting (a plan; its cargo hold does not count)
--
-- Run this before the new version of the app is pushed: the app reads
-- module_off when a player logs in.

alter table public.player_ships
  add column if not exists module_off jsonb not null default '{}'::jsonb;

alter table public.player_ships drop constraint if exists player_ships_module_off_object;
alter table public.player_ships
  add constraint player_ships_module_off_object check (jsonb_typeof(module_off) = 'object');

comment on column public.player_ships.module_off is 'Switched-off modules, same shape as modules: { "High": [false, true] }';
comment on column public.player_ships.as_storage is 'true = ship (cargo counts as storage), false = fitting (cargo does not count)';
