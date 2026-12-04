-- More detail for fitting: module size and power use, effects that only
-- work while a module is switched on (or on the target), the module's own
-- values (damage, range, cycle ...), slot sizes and base prices.
--
-- * modules.size          S / M / L (must match the slot size, e.g. a size L
--                         wiring harness slot only takes L harnesses)
-- * modules.power_kw      power the module draws, in kW
-- * modules.power_mode    'active'   = only while it is switched on
--                         'constant' = all the time
-- * modules.damage_type   weapons: Ion / Ballistic / Antimatter
-- * modules.base_price    and ships.base_price, in credits
-- * module_stats          values of the module itself, not changes to the
--                         ship: weapon damage, range, cycle, pulse ...
-- * effects.condition     'always' (default), 'active' (only while the module
--                         is switched on, e.g. afterburner) or 'target' (works
--                         on the locked target, e.g. stasis web)
-- * ship_slots.size       S / M / L

alter table public.modules
  add column if not exists size        text check (size in ('S', 'M', 'L')),
  add column if not exists power_kw    numeric check (power_kw >= 0),
  add column if not exists power_mode  text check (power_mode in ('active', 'constant')),
  add column if not exists damage_type text check (damage_type in ('Ion', 'Ballistic', 'Antimatter')),
  add column if not exists base_price  numeric check (base_price >= 0);

alter table public.ships
  add column if not exists base_price numeric check (base_price >= 0);

alter table public.ship_slots
  add column if not exists size text check (size in ('S', 'M', 'L'));

alter table public.effects
  add column if not exists condition text not null default 'always'
    check (condition in ('always', 'active', 'target'));

create table if not exists public.module_stats (
  module_id bigint not null references public.modules (id) on delete cascade,
  stat_key  text   not null references public.stats (key) on update cascade,
  value     numeric not null,
  primary key (module_id, stat_key)
);

alter table public.module_stats enable row level security;
drop policy if exists "Everyone can read" on public.module_stats;
drop policy if exists "Editors can insert" on public.module_stats;
drop policy if exists "Editors can update" on public.module_stats;
drop policy if exists "Editors can delete" on public.module_stats;
create policy "Everyone can read" on public.module_stats for select to anon, authenticated using (true);
create policy "Editors can insert" on public.module_stats for insert to authenticated with check ((select public.is_editor()));
create policy "Editors can update" on public.module_stats for update to authenticated using ((select public.is_editor())) with check ((select public.is_editor()));
create policy "Editors can delete" on public.module_stats for delete to authenticated using ((select public.is_editor()));
grant select on public.module_stats to anon, authenticated;
grant insert, update, delete on public.module_stats to authenticated;
drop trigger if exists log_change on public.module_stats;
create trigger log_change after insert or update or delete on public.module_stats
  for each row execute function public.log_change();
