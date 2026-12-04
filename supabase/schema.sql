-- =====================================================================
-- Orbital Fabricator · database schema
--
-- Run ONCE on the empty project:
--   Supabase Dashboard → SQL Editor → New query → paste everything → Run
--
-- Security model
--   * Everyone (also not logged in) may READ all game data.
--   * Only users listed in public.editors may INSERT / UPDATE / DELETE.
--   * Every change is written to public.change_log (who, when, old/new).
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Editors (team members who may change data)
--    Managed by the admin via the SQL Editor, not via the website.
-- ---------------------------------------------------------------------
create table public.editors (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  role         text not null default 'editor' check (role in ('editor', 'admin')),
  display_name text,
  created_at   timestamptz not null default now()
);

create function public.is_editor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.editors e where e.user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------
-- 2. Lookup lists (dropdown values, editable by editors)
-- ---------------------------------------------------------------------
create table public.item_categories (name text primary key, sort int not null default 0);
create table public.item_sources    (name text primary key, sort int not null default 0);
create table public.facility_types  (name text primary key, sort int not null default 0);
create table public.facility_places (name text primary key, sort int not null default 0);
create table public.slot_types      (name text primary key, sort int not null default 0);

-- Stats that ships/modules/skills can have or modify (cargo, mining yield, ...)
create table public.stats (
  key         text primary key check (key ~ '^[a-z][a-z0-9_]*$'),
  name        text not null,
  unit        text,
  description text,
  sort        int not null default 0
);

-- ---------------------------------------------------------------------
-- 3. Items, facilities, recipes
-- ---------------------------------------------------------------------
create table public.items (
  id         bigint generated always as identity primary key,
  name       text not null unique,
  category   text not null references public.item_categories (name) on update cascade,
  source     text references public.item_sources (name) on update cascade,  -- NULL = craftable only
  location   text,
  volume     numeric check (volume >= 0),
  note       text,
  created_at timestamptz not null default now()
);

create table public.facilities (
  id         bigint generated always as identity primary key,
  name       text not null unique,
  type       text not null references public.facility_types (name) on update cascade,
  place      text not null references public.facility_places (name) on update cascade,
  locations  text,
  note       text,
  created_at timestamptz not null default now()
);

create table public.recipes (
  id          bigint generated always as identity primary key,
  code        text not null unique,                      -- R001, R002, ...
  facility_id bigint not null references public.facilities (id),
  duration_s  numeric check (duration_s >= 0),           -- one run, seconds
  requirement text,
  note        text,
  created_at  timestamptz not null default now()
);
create index on public.recipes (facility_id);

create table public.recipe_lines (
  id        bigint generated always as identity primary key,
  recipe_id bigint not null references public.recipes (id) on delete cascade,
  direction text not null check (direction in ('IN', 'OUT')),
  item_id   bigint not null references public.items (id),
  amount    numeric check (amount > 0),                       -- per ONE run, NULL = unknown ("?")
  chance    numeric check (chance > 0 and chance <= 100),     -- %, NULL = always
  unique (recipe_id, direction, item_id),
  check (chance is null or direction = 'OUT')
);
create index on public.recipe_lines (item_id);

-- ---------------------------------------------------------------------
-- 4. Ships, modules, skills and their effects
-- ---------------------------------------------------------------------
create table public.ships (
  id         bigint generated always as identity primary key,
  name       text not null unique,
  ship_class text,
  note       text,
  created_at timestamptz not null default now()
);

-- Base values of a ship, e.g. cargo_capacity = 5000
create table public.ship_stats (
  ship_id  bigint not null references public.ships (id) on delete cascade,
  stat_key text   not null references public.stats (key) on update cascade,
  value    numeric not null,
  primary key (ship_id, stat_key)
);

-- How many module slots of each type a ship has
create table public.ship_slots (
  ship_id   bigint not null references public.ships (id) on delete cascade,
  slot_type text   not null references public.slot_types (name) on update cascade,
  count     int    not null check (count >= 0),
  primary key (ship_id, slot_type)
);

create table public.modules (
  id         bigint generated always as identity primary key,
  name       text not null unique,
  slot_type  text references public.slot_types (name) on update cascade,
  note       text,
  created_at timestamptz not null default now()
);

create table public.skills (
  id         bigint generated always as identity primary key,
  name       text not null unique,
  max_level  int check (max_level > 0),
  note       text,
  created_at timestamptz not null default now()
);

-- One effect = one change to one stat, coming from exactly one ship, module or skill.
-- Optionally limited to one target (item category, item, facility or facility type).
--   operation 'add'     : stat + value        (e.g. cargo +500)
--   operation 'percent' : stat * (1 + value/100)  (e.g. mining yield +15 %)
--   per_level (skills)  : value is multiplied by the skill level
create table public.effects (
  id                   bigint generated always as identity primary key,
  ship_id              bigint references public.ships (id) on delete cascade,
  module_id            bigint references public.modules (id) on delete cascade,
  skill_id             bigint references public.skills (id) on delete cascade,
  stat_key             text not null references public.stats (key) on update cascade,
  operation            text not null check (operation in ('add', 'percent')),
  value                numeric not null,
  per_level            boolean not null default false,
  target_category      text   references public.item_categories (name) on update cascade,
  target_item_id       bigint references public.items (id) on delete cascade,
  target_facility_id   bigint references public.facilities (id) on delete cascade,
  target_facility_type text   references public.facility_types (name) on update cascade,
  note                 text,
  check (num_nonnulls(ship_id, module_id, skill_id) = 1),
  check (num_nonnulls(target_category, target_item_id, target_facility_id, target_facility_type) <= 1),
  check (not per_level or skill_id is not null)
);
create index on public.effects (ship_id);
create index on public.effects (module_id);
create index on public.effects (skill_id);
create index on public.effects (stat_key);

-- ---------------------------------------------------------------------
-- 5. Change log
-- ---------------------------------------------------------------------
create table public.change_log (
  id         bigint generated always as identity primary key,
  table_name text not null,
  action     text not null,
  old_data   jsonb,
  new_data   jsonb,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index on public.change_log (changed_at desc);

create function public.log_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.change_log (table_name, action, old_data, new_data, changed_by)
  values (
    tg_table_name,
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end,
    auth.uid()
  );
  return null;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Starting values for the lookup lists
-- ---------------------------------------------------------------------
insert into public.item_categories (name, sort) values
  ('Ore', 1), ('Salvage', 2), ('Refined', 3), ('Component', 4),
  ('Module', 5), ('Ammo', 6), ('Ship', 7), ('Misc', 99);

insert into public.item_sources (name, sort) values
  ('Mining', 1), ('Loot', 2), ('Buy', 3), ('Salvage', 4);

insert into public.facility_types (name, sort) values
  ('Smelter', 1), ('Refinery', 2), ('Manufacturing', 3), ('Recycling', 4);

insert into public.facility_places (name, sort) values
  ('Ship', 1), ('Station', 2), ('Planet', 3);

insert into public.stats (key, name, unit, description, sort) values
  ('cargo_capacity',    'Cargo capacity',    'm³',         'Cargo hold size', 1),
  ('mining_yield',      'Mining yield',      'units/cycle','Ore mined per mining cycle', 2),
  ('mining_cycle_time', 'Mining cycle time', 's',          'Duration of one mining cycle', 3),
  ('processing_yield',  'Processing yield',  '%',          'Bonus on recipe outputs (smelting, refining, crafting)', 4),
  ('processing_time',   'Processing time',   '%',          'Bonus on recipe duration', 5);

-- ---------------------------------------------------------------------
-- 7. Permissions: Row Level Security, grants, change-log triggers
-- ---------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant execute on function public.is_editor() to anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'item_categories', 'item_sources', 'facility_types', 'facility_places', 'slot_types', 'stats',
    'items', 'facilities', 'recipes', 'recipe_lines',
    'ships', 'ship_stats', 'ship_slots', 'modules', 'skills', 'effects'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "Everyone can read" on public.%I for select to anon, authenticated using (true)', t);
    execute format('create policy "Editors can insert" on public.%I for insert to authenticated with check ((select public.is_editor()))', t);
    execute format('create policy "Editors can update" on public.%I for update to authenticated using ((select public.is_editor())) with check ((select public.is_editor()))', t);
    execute format('create policy "Editors can delete" on public.%I for delete to authenticated using ((select public.is_editor()))', t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('create trigger log_change after insert or update or delete on public.%I for each row execute function public.log_change()', t);
  end loop;
end;
$$;

grant usage on all sequences in schema public to authenticated;

-- Editors: each logged-in user can see whether they are an editor themselves
alter table public.editors enable row level security;
create policy "Users can see their own editor entry" on public.editors
  for select to authenticated using (user_id = (select auth.uid()));
grant select on public.editors to authenticated;

-- Change log: only editors can read it, nobody can write it directly
alter table public.change_log enable row level security;
create policy "Editors can read the change log" on public.change_log
  for select to authenticated using ((select public.is_editor()));
grant select on public.change_log to authenticated;

commit;
