-- Stock files (prices, scores): private bucket, readable only by someone signed in to the app.
-- Nobody gets a write rule: files are written by the stocks-upload function.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('stocks', 'stocks', false, 10485760, array['application/json'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Signed-in users read stock files" on storage.objects;
create policy "Signed-in users read stock files" on storage.objects
  for select to authenticated
  using (bucket_id = 'stocks' and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false);
