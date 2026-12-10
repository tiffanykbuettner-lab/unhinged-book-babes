-- Find covers: a fallback cover for each catalog book.
-- Your own photos (books.cover_image_url / book_editions.cover_image_url) always win;
-- works.cover_image_url is only shown when a book has no photo of its own.
-- Additive only: no existing rows or columns are changed.

alter table public.works
  add column if not exists cover_image_url text,
  add column if not exists cover_source text,        -- amazon | openlibrary | google | none
  add column if not exists cover_checked_at timestamptz;

-- Server-only: the next books (in your Library or on your TBR) that have no cover anywhere.
create or replace function public.bookcellar_cover_queue(p_user_id uuid, p_limit integer)
returns table (work_id uuid, title text, author text, asin text, isbn text,
               total_count bigint, found_count bigint, missing_count bigint)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  with mine as (
    select b.work_id from public.books b where b.owner_id = p_user_id and b.work_id is not null
    union
    select t.work_id from public.tbr_entries t where t.user_id = p_user_id
  ),
  needs as (
    select w.id, w.title, w.primary_author, w.cover_image_url, w.cover_checked_at,
           exists (select 1 from public.books b where b.work_id = w.id and b.owner_id = p_user_id) as owned
    from public.works w
    join mine on mine.work_id = w.id
    where not exists (select 1 from public.book_editions e
                      where e.work_id = w.id and coalesce(e.cover_image_url, '') <> '')
      and not exists (select 1 from public.books b
                      where b.work_id = w.id and b.owner_id = p_user_id and coalesce(b.cover_image_url, '') <> '')
  ),
  counts as (
    select count(*) as total_count,
           count(*) filter (where cover_image_url is not null) as found_count,
           count(*) filter (where cover_image_url is null and cover_checked_at is not null) as missing_count
    from needs
  ),
  queue as (
    select n.id, n.title, n.primary_author,
      (select substring(b.notes from 'ASIN ([A-Z0-9]{10})') from public.books b
        where b.work_id = n.id and b.owner_id = p_user_id and b.notes like 'Imported from Kindle%' limit 1) as asin,
      (select coalesce(e.isbn13, e.isbn10) from public.book_editions e
        where e.work_id = n.id and coalesce(e.isbn13, e.isbn10) is not null limit 1) as isbn,
      n.owned
    from needs n
    where n.cover_image_url is null and n.cover_checked_at is null
    order by n.owned desc, n.title, n.id
    limit greatest(coalesce(p_limit, 0), 0)
  )
  select q.id, q.title, q.primary_author, q.asin, q.isbn, c.total_count, c.found_count, c.missing_count
  from counts c left join queue q on true
$$;

revoke all on function public.bookcellar_cover_queue(uuid, integer) from public, anon, authenticated;
grant execute on function public.bookcellar_cover_queue(uuid, integer) to service_role;
