-- German recipe name (the recipe ID stays the English / canonical name)
alter table public.recipes add column if not exists name_de text;

-- What a module needs to be fitted, and how big / heavy it is
alter table public.modules
  add column if not exists cpu        numeric check (cpu >= 0),         -- CPU usage
  add column if not exists power_grid numeric check (power_grid >= 0),  -- power grid usage
  add column if not exists volume     numeric check (volume >= 0),      -- m³
  add column if not exists mass_kg    numeric check (mass_kg >= 0);     -- kg

-- Fill CPU and power grid from the imported notes ("CPU: 15; Grid: 35; …")
update public.modules
set cpu = replace(substring(note from 'CPU:\s*([0-9]+(?:[.,][0-9]+)?)'), ',', '.')::numeric
where cpu is null and note ~ 'CPU:\s*[0-9]';

update public.modules
set power_grid = replace(substring(note from 'Grid:\s*([0-9]+(?:[.,][0-9]+)?)'), ',', '.')::numeric
where power_grid is null and note ~ 'Grid:\s*[0-9]';
