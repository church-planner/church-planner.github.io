-- Authenticated storage downloads only. No public URLs or anonymous access.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('serviceflow-releases','serviceflow-releases',false,4194304,array['application/octet-stream'])
on conflict (id) do nothing;
do $guard$
begin
 if not exists(select 1 from storage.buckets where id='serviceflow-releases' and public=false)
 then raise exception 'ServiceFlow requires private storage'; end if;
end $guard$;
create policy sf_release_no_anon on storage.objects as restrictive for all to anon
using (bucket_id <> 'serviceflow-releases') with check (bucket_id <> 'serviceflow-releases');
create policy sf_release_guard on storage.objects as restrictive for all to authenticated
using (case when bucket_id='serviceflow-releases' then (select private.is_admin()) else true end)
with check (case when bucket_id='serviceflow-releases' then (select private.is_admin()) else true end);
create policy sf_release_read on storage.objects for select to authenticated
using (bucket_id='serviceflow-releases' and (select private.is_admin()));
create policy sf_release_add on storage.objects for insert to authenticated
with check (bucket_id='serviceflow-releases' and (select private.is_admin())
  and name ~ '^[a-f0-9]{64}/[0-9]{4}[.]part$');
create policy sf_release_retry on storage.objects for update to authenticated
using (bucket_id='serviceflow-releases' and (select private.is_admin()))
with check (bucket_id='serviceflow-releases' and (select private.is_admin())
  and name ~ '^[a-f0-9]{64}/[0-9]{4}[.]part$');
