-- Public fittings: players can publish a fitting for everyone to see.
--
-- * player_profiles: the display name a player chooses after the first
--   login and publishes under. One per account, unique (not
--   case-sensitive). Others can only read it once the player has a public
--   fitting; the name shown on a public fitting is always the current one.
-- * public_fittings: a copy of a player's fitting at the time of publishing
--   (ship, modules, which ones are switched off, description, cargo).
--   Changes to the player's own fitting only show up here after they
--   update the publication.
--
-- Everyone (also without login) can read the public fittings and the display
-- names of their authors. Publishing needs a login and a display name;
-- players only change and remove their own fittings. Editors can remove any public fitting (moderation); that is
-- written to the change log, so it can be looked up and restored.
-- Deleting the account removes the display name, all public fittings and
-- those change-log copies.
--
-- Run this before the new version of the app is pushed.

-- ---------------------------------------------------------------------
-- Display names
-- ---------------------------------------------------------------------
create table if not exists public.player_profiles (
  user_id      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  display_name text not null,
  created_at   timestamptz not null default now(),
  constraint player_profiles_display_name_length check (char_length(display_name) between 2 and 32),
  constraint player_profiles_display_name_trimmed check (display_name = btrim(display_name)),
  constraint player_profiles_display_name_printable check (display_name !~ '[[:cntrl:]]')
);

create unique index if not exists player_profiles_display_name_unique
  on public.player_profiles (lower(display_name));

alter table public.player_profiles enable row level security;
revoke all on public.player_profiles from anon, authenticated;
grant select on public.player_profiles to anon, authenticated;
grant insert, update (display_name) on public.player_profiles to authenticated;
drop policy if exists "Everyone can read display names" on public.player_profiles;
drop policy if exists "Display names of authors are public" on public.player_profiles;
drop policy if exists "Players add their own display name" on public.player_profiles;
drop policy if exists "Players change their own display name" on public.player_profiles;
-- (the policy is created further down, after public_fittings exists)
create policy "Players add their own display name" on public.player_profiles
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Players change their own display name" on public.player_profiles
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- Public fittings
-- ---------------------------------------------------------------------
create table if not exists public.public_fittings (
  id          uuid primary key default gen_random_uuid(),
  -- the author; needs a display name first (and goes with it)
  user_id     uuid not null default auth.uid() references public.player_profiles (user_id) on delete cascade,
  -- the player's own fitting (player_ships.id or a fitting only in the browser)
  source_id   uuid,
  ship_id     bigint references public.ships (id) on delete set null,
  name        text not null check (char_length(name) between 1 and 80),
  description text check (char_length(description) <= 500),
  modules     jsonb not null default '{}'::jsonb,   -- { "High": [moduleId, null, ...], ... }
  module_off  jsonb not null default '{}'::jsonb,   -- { "High": [false, true, ...], ... }
  cargo       jsonb not null default '{}'::jsonb,   -- { "<item id>": qty, ... }
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint public_fittings_modules_object check (jsonb_typeof(modules) = 'object' and octet_length(modules::text) <= 4000),
  constraint public_fittings_module_off_object check (jsonb_typeof(module_off) = 'object' and octet_length(module_off::text) <= 4000),
  constraint public_fittings_cargo_object check (jsonb_typeof(cargo) = 'object' and octet_length(cargo::text) <= 8000)
);

create unique index if not exists public_fittings_source_unique
  on public.public_fittings (user_id, source_id) where source_id is not null;
create index if not exists public_fittings_ship on public.public_fittings (ship_id);
create index if not exists public_fittings_user on public.public_fittings (user_id);
create index if not exists public_fittings_updated on public.public_fittings (updated_at desc);

-- created_at and updated_at are set here, not by the app.
-- At most 100 public fittings per player.
create or replace function public.public_fittings_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.public_fittings where user_id = new.user_id) >= 100 then
      raise exception 'too many public fittings' using hint = 'A player can publish at most 100 fittings.';
    end if;
    new.created_at := now();
  else
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists public_fittings_stamp on public.public_fittings;
create trigger public_fittings_stamp before insert or update on public.public_fittings
  for each row execute function public.public_fittings_stamp();

-- Moderation: log when someone other than the author removes a fitting
-- (an editor). Players removing their own fittings are not logged.
drop trigger if exists log_change on public.public_fittings;
create trigger log_change after delete on public.public_fittings
  for each row when (old.user_id is distinct from auth.uid())
  execute function public.log_change();

alter table public.public_fittings enable row level security;
revoke all on public.public_fittings from anon, authenticated;
grant select on public.public_fittings to anon, authenticated;
grant insert, update, delete on public.public_fittings to authenticated;
drop policy if exists "Everyone can read public fittings" on public.public_fittings;
drop policy if exists "Players publish their own fittings" on public.public_fittings;
drop policy if exists "Players update their own fittings" on public.public_fittings;
drop policy if exists "Players and editors remove fittings" on public.public_fittings;
create policy "Everyone can read public fittings" on public.public_fittings
  for select to anon, authenticated using (true);
create policy "Players publish their own fittings" on public.public_fittings
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Players update their own fittings" on public.public_fittings
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Players and editors remove fittings" on public.public_fittings
  for delete to authenticated using (user_id = (select auth.uid()) or (select public.is_editor()));

-- A display name is public once the player has published a fitting; before
-- that only the player sees it.
create policy "Display names of authors are public" on public.player_profiles
  for select to anon, authenticated using (
    user_id = (select auth.uid())
    or exists (select 1 from public.public_fittings f where f.user_id = player_profiles.user_id)
  );

-- "Delete my account" now also removes the change-log copies of the
-- player's fittings that editors removed (the display name and the public
-- fittings themselves go with the account via on delete cascade).
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not logged in';
  end if;
  delete from public.change_log
    where table_name = 'public_fittings' and old_data ->> 'user_id' = auth.uid()::text;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

comment on table public.player_profiles is 'Display name a player publishes fittings under; public';
comment on table public.public_fittings is 'Fittings published by players; public. A copy, updated only when the player updates the publication';
