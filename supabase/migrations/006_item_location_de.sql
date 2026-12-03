-- German translation of an item's location (where it is mined or found).
-- Empty = the English location is shown.
alter table public.items add column if not exists location_de text;
