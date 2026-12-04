-- Player accounts (optional login with Discord).
--
-- Each player can only see and change their own rows; nobody else (also
-- not editors) can read them through the website. Game data stays
-- editor-only as before. Deleting the account removes all of it.

-- Calculator settings: ship, fitted modules, skills, processing preference,
-- recipe choices. Stored as one JSON object, like in the browser.
create table if not exists public.player_settings (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  calc       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Inventory ("I already have"): amount per item. Used by the next feature.
create table if not exists public.player_inventory (
  user_id    uuid   not null default auth.uid() references auth.users (id) on delete cascade,
  item_id    bigint not null references public.items (id) on delete cascade,
  qty        numeric not null check (qty >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

do $$
declare
  t text;
begin
  foreach t in array array['player_settings', 'player_inventory'] loop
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

-- "Delete my account": removes the logged-in user. Their player data goes
-- with it (on delete cascade), and so does an editor entry if they had one.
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
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
