-- Stock per storage, and the player's own ships.
--
-- * storage_locations: the game's fixed storages (trading posts, factories
--   in each system ...). Game data: everyone reads, editors maintain them.
-- * player_storages: storages a player adds (a station or a ship inventory
--   with their own name and a note).
-- * player_ships: the player's ships with their fitting; each can also show
--   up as a storage.
-- * player_inventory: amount per storage and item. Replaces the first
--   version (one amount per item), which was never released.
--
-- Player tables: each player only sees and changes their own rows.
-- Deleting the account removes all of it (on delete cascade).

-- ---------------------------------------------------------------------
-- Game data: fixed storage locations
-- ---------------------------------------------------------------------
create table if not exists public.storage_locations (
  id         bigint generated always as identity primary key,
  name       text not null unique,
  name_de    text,
  system     text,
  note       text,
  sort       int not null default 0,
  created_at timestamptz not null default now()
);

alter table public.storage_locations enable row level security;
drop policy if exists "Everyone can read" on public.storage_locations;
drop policy if exists "Editors can insert" on public.storage_locations;
drop policy if exists "Editors can update" on public.storage_locations;
drop policy if exists "Editors can delete" on public.storage_locations;
create policy "Everyone can read" on public.storage_locations for select to anon, authenticated using (true);
create policy "Editors can insert" on public.storage_locations for insert to authenticated with check ((select public.is_editor()));
create policy "Editors can update" on public.storage_locations for update to authenticated using ((select public.is_editor())) with check ((select public.is_editor()));
create policy "Editors can delete" on public.storage_locations for delete to authenticated using ((select public.is_editor()));
grant select on public.storage_locations to anon, authenticated;
grant insert, update, delete on public.storage_locations to authenticated;
grant usage on all sequences in schema public to authenticated;
drop trigger if exists log_change on public.storage_locations;
create trigger log_change after insert or update or delete on public.storage_locations
  for each row execute function public.log_change();

-- ---------------------------------------------------------------------
-- Player data
-- ---------------------------------------------------------------------
create table if not exists public.player_storages (
  id         uuid primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text not null default 'station' check (kind in ('station', 'ship')),
  name       text not null check (length(name) between 1 and 80),
  note       text check (length(note) <= 500),
  sort       int not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.player_ships (
  id         uuid primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  ship_id    bigint references public.ships (id) on delete set null,
  name       text not null check (length(name) between 1 and 80),
  note       text check (length(note) <= 500),
  modules    jsonb not null default '{}'::jsonb,   -- { "High": [moduleId, null, ...], ... }
  as_storage boolean not null default true,
  sort       int not null default 0,
  updated_at timestamptz not null default now()
);

-- storage: "loc:<storage_locations.id>", "own:<player_storages.id>" or "ship:<player_ships.id>"
drop table if exists public.player_inventory;
create table public.player_inventory (
  user_id    uuid   not null default auth.uid() references auth.users (id) on delete cascade,
  storage    text   not null check (storage ~ '^(loc|own|ship):[0-9a-f-]{1,40}$'),
  item_id    bigint not null references public.items (id) on delete cascade,
  qty        numeric not null check (qty >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, storage, item_id)
);

do $$
declare
  t text;
begin
  foreach t in array array['player_storages', 'player_ships', 'player_inventory'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists "Players see their own rows" on public.%I', t);
    execute format('drop policy if exists "Players add their own rows" on public.%I', t);
    execute format('drop policy if exists "Players change their own rows" on public.%I', t);
    execute format('drop policy if exists "Players delete their own rows" on public.%I', t);
    execute format('create policy "Players see their own rows" on public.%I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy "Players add their own rows" on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('create policy "Players change their own rows" on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create policy "Players delete their own rows" on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t);
  end loop;
end;
$$;
