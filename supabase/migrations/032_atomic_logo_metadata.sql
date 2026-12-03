begin;

create or replace function public.save_logo_asset(p_site uuid, p_path text, p_mime text, p_size bigint, p_name text)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare saved public.assets;
begin
  if public.can_edit_site(p_site) is not true then
    raise exception 'You cannot edit this site.' using errcode = '42501';
  end if;
  if not coalesce(starts_with(p_path, p_site::text || '/logo/'), false) then
    raise exception 'Invalid logo path.' using errcode = '22023';
  end if;
  insert into public.assets(site_id, path, mime_type, size_bytes, meta)
    values (p_site, p_path, p_mime, p_size, jsonb_build_object('originalFilename', p_name)) returning * into saved;
  update public.business_profiles set logo_asset_id = saved.id where site_id = p_site;
  if not found then raise exception 'The business profile was not found.' using errcode = 'P0001'; end if;
  return to_jsonb(saved);
end;
$$;

revoke execute on function public.save_logo_asset(uuid, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.save_logo_asset(uuid, text, text, bigint, text) to authenticated;

commit;
