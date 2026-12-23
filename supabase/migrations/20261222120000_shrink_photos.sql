-- Shrink uploaded photos: a private backup area for the originals, and a server-only list of big photos.

-- 1. Private storage area for the original photos (not public, no policies: only the server can use it,
--    so the backups are never served to the site and add no data-transfer use).
insert into storage.buckets (id, name, public)
values ('cover-originals', 'cover-originals', false)
on conflict (id) do nothing;

-- 2. Photos in "covers" bigger than p_min bytes, biggest first, with totals.
create or replace function public.bookcellar_big_covers(p_min bigint, p_limit integer)
returns table (name text, size bigint, total_count bigint, total_bytes bigint)
language sql stable security definer
set search_path = pg_catalog, public, storage
as $$
  with big as (
    select o.name, (o.metadata->>'size')::bigint as size
    from storage.objects o
    where o.bucket_id = 'covers' and (o.metadata->>'size')::bigint > p_min
  )
  select b.name, b.size, (select count(*) from big), (select coalesce(sum(size), 0) from big)::bigint
  from big b
  order by b.size desc, b.name
  limit greatest(coalesce(p_limit, 0), 0)
$$;
revoke all on function public.bookcellar_big_covers(bigint, integer) from public, anon, authenticated;
grant execute on function public.bookcellar_big_covers(bigint, integer) to service_role;
