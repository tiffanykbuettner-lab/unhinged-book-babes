-- Vibes and genres: non-romance genres/tropes, mood split into mood / reading experience / atmosphere,
-- and a server-only queue for re-checking existing books with the bigger tag list.

-- 1. New tag types: experience (what reading it feels like) and atmosphere (the world / overall vibe).
alter table public.work_metadata_claims drop constraint if exists work_metadata_claims_metadata_key_check;
alter table public.work_metadata_claims add constraint work_metadata_claims_metadata_key_check
  check (metadata_key = any (array['genre', 'trope', 'mood', 'season', 'spice_level', 'content_warning', 'pacing', 'pov',
    'relationship_dynamic', 'tone', 'setting', 'audience', 'other', 'narration', 'experience', 'atmosphere']));
alter table public.work_metadata_coverage drop constraint if exists work_metadata_coverage_metadata_key_check;
alter table public.work_metadata_coverage add constraint work_metadata_coverage_metadata_key_check
  check (metadata_key = any (array['genre', 'trope', 'mood', 'season', 'spice_level', 'content_warning', 'pacing', 'pov',
    'relationship_dynamic', 'tone', 'setting', 'audience', 'other', 'narration', 'experience', 'atmosphere']));

-- 2. Move existing tags to their new homes (all sources, your corrections included).
update public.work_metadata_claims set metadata_key = 'experience' where metadata_key = 'mood' and value in ('action-packed', 'twisty');
update public.work_metadata_claims set metadata_key = 'experience' where metadata_key = 'trope' and value = 'slow burn';
update public.work_metadata_claims set value = 'thriller' where metadata_key = 'genre' and value = 'thriller / mystery';

-- Saved Sommelier choices follow them.
update public.sommelier_preferences p set preferred_moods = (
  select coalesce(jsonb_agg(case v
      when 'mood:action-packed' then 'experience:action-packed'
      when 'mood:twisty' then 'experience:twisty'
      when 'trope:slow burn' then 'experience:slow burn'
      when 'genre:thriller / mystery' then 'genre:thriller'
      else v end), '[]'::jsonb)
  from jsonb_array_elements_text(p.preferred_moods) as t(v))
where jsonb_typeof(p.preferred_moods) = 'array';

-- 3. The AI tag saver stores the two new types too.
create or replace function public.sommelier_save_tags(p_work_id uuid, p_tags jsonb, p_confidence text, p_note text)
returns integer
language plpgsql
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_ai_source constant uuid := '5e1ec7ed-0000-4000-8000-00000000a1a1';
  v_key   text;
  v_count integer := 0;
begin
  if p_confidence not in ('high', 'medium', 'low') then
    raise exception 'Invalid confidence %', p_confidence;
  end if;

  delete from public.work_metadata_claims
  where work_id = p_work_id and source_id = v_ai_source;

  foreach v_key in array array['genre', 'trope', 'mood', 'experience', 'atmosphere', 'season', 'content_warning'] loop
    insert into public.work_metadata_claims (work_id, metadata_key, value, source_id, confidence, review_status, evidence_note)
    select p_work_id, v_key, btrim(v.value), v_ai_source, p_confidence, 'accepted', p_note
    from jsonb_array_elements_text(coalesce(p_tags -> v_key, '[]'::jsonb)) as v(value)
    where btrim(v.value) <> ''
    on conflict do nothing;
    v_count := v_count + (select count(*) from public.work_metadata_claims
                          where work_id = p_work_id and source_id = v_ai_source and metadata_key = v_key);
  end loop;

  if p_tags ->> 'spice_level' ~ '^[0-5]$' then
    insert into public.work_metadata_claims (work_id, metadata_key, value, source_id, confidence, review_status, evidence_note)
    values (p_work_id, 'spice_level', p_tags ->> 'spice_level', v_ai_source, p_confidence, 'accepted', p_note);
    v_count := v_count + 1;
  end if;

  insert into public.work_metadata_coverage (work_id, metadata_key, coverage_status, source_count, last_checked_at, review_note, updated_at)
  select p_work_id, k, 'partial', 1, now(), p_note, now()
  from unnest(array['genre', 'trope', 'mood', 'experience', 'atmosphere', 'season', 'spice_level', 'content_warning']) as k
  on conflict (work_id, metadata_key) do update
    set coverage_status = 'partial', last_checked_at = now(), review_note = excluded.review_note, updated_at = now();

  return v_count;
end;
$function$;

-- 4. Server-only list for re-checking books with the new tag list.
--    A book counts as re-checked once it has 'atmosphere' coverage checked on or after p_since.
--    p_scope: 'non_romance' (no romance genre) or 'romance'.
--    p_slot / p_slots split the books into lanes so a few batches can run side by side.
create or replace function public.bookcellar_recheck_queue(p_user_id uuid, p_scope text, p_since timestamptz, p_slot integer, p_slots integer, p_limit integer)
returns table (work_id uuid, title text, author text, series text, series_position numeric, description text,
               total_count bigint, done_count bigint)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  with mine as (
    select t.work_id from public.tbr_entries t where t.user_id = p_user_id and t.work_id is not null
    union
    select b.work_id from public.books b where b.owner_id = p_user_id and b.work_id is not null
  ),
  romance as (
    select distinct c.work_id from public.work_metadata_claims c
    where c.metadata_key = 'genre' and c.value in ('dark romance', 'romantasy', 'contemporary romance', 'romcom',
      'sports romance', 'mafia romance', 'paranormal romance', 'why choose / reverse harem', 'monster romance', 'romance')
  ),
  scoped as (
    select m.work_id from mine m
    where (p_scope = 'romance') = exists (select 1 from romance r where r.work_id = m.work_id)
  ),
  done as (
    select s.work_id from scoped s join public.work_metadata_coverage v
      on v.work_id = s.work_id and v.metadata_key = 'atmosphere' and v.last_checked_at >= p_since
  )
  select w.id, w.title, w.primary_author, w.series_name, w.series_position::numeric, left(w.description, 1200),
         (select count(*) from scoped), (select count(*) from done)
  from scoped s join public.works w on w.id = s.work_id
  where not exists (select 1 from done d where d.work_id = s.work_id)
    and (coalesce(p_slots, 1) <= 1 or mod(abs(hashtext(w.id::text)), p_slots) = p_slot)
  order by w.id
  limit greatest(coalesce(p_limit, 0), 0)
$$;
revoke all on function public.bookcellar_recheck_queue(uuid, text, timestamptz, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.bookcellar_recheck_queue(uuid, text, timestamptz, integer, integer, integer) to service_role;
