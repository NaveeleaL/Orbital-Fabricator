-- German display names. Empty = the English name is shown.
-- The English name stays the canonical one (references, import, editor search).

alter table public.items           add column if not exists name_de text;
alter table public.facilities      add column if not exists name_de text;
alter table public.ships           add column if not exists name_de text;
alter table public.modules         add column if not exists name_de text;
alter table public.skills          add column if not exists name_de text;
alter table public.item_categories add column if not exists name_de text;
alter table public.item_sources    add column if not exists name_de text;
alter table public.facility_types  add column if not exists name_de text;
alter table public.facility_places add column if not exists name_de text;
alter table public.slot_types      add column if not exists name_de text;
alter table public.stats           add column if not exists name_de text;

-- Suggestions for the values the calculator shows; change them in the editor any time.
update public.item_sources set name_de = v.de
from (values ('Mining', 'Abbau'), ('Loot', 'Beute'), ('Buy', 'Kaufen'), ('Salvage', 'Bergung')) as v(en, de)
where name = v.en and name_de is null;

update public.facility_places set name_de = v.de
from (values ('Ship', 'Schiff'), ('Station', 'Station'), ('Planet', 'Planet')) as v(en, de)
where name = v.en and name_de is null;
