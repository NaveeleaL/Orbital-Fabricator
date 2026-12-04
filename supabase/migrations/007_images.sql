-- Pictures (icons) for items, modules, ships and facilities.
-- The files live in the public Storage bucket "images"; the tables store the
-- path inside the bucket. Everyone can see them, only editors can upload.

alter table public.items      add column if not exists image_path text;
alter table public.modules    add column if not exists image_path text;
alter table public.ships      add column if not exists image_path text;
alter table public.facilities add column if not exists image_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('images', 'images', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "Editors can see images"    on storage.objects;
drop policy if exists "Editors can upload images" on storage.objects;
drop policy if exists "Editors can delete images" on storage.objects;

create policy "Editors can see images" on storage.objects
  for select to authenticated using (bucket_id = 'images' and public.is_editor());

create policy "Editors can upload images" on storage.objects
  for insert to authenticated with check (bucket_id = 'images' and public.is_editor());

create policy "Editors can delete images" on storage.objects
  for delete to authenticated using (bucket_id = 'images' and public.is_editor());
