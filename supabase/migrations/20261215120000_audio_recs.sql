-- Audio recommendations: narration tags, audiobook details per book, and
-- "only owned / only not owned" Sommelier choices. Additive only.

-- 1. Narration tags (single narrator / dual / duet / full cast) live with the other tags.
alter table public.work_metadata_claims drop constraint if exists work_metadata_claims_metadata_key_check;
alter table public.work_metadata_claims add constraint work_metadata_claims_metadata_key_check
  check (metadata_key = any (array['genre', 'trope', 'mood', 'season', 'spice_level', 'content_warning', 'pacing', 'pov',
    'relationship_dynamic', 'tone', 'setting', 'audience', 'other', 'narration']));

-- 2. Audiobook details per book: does one exist, who narrates, when we last checked.
alter table public.works
  add column if not exists audiobook_status text,          -- 'available' | 'none' | null (unknown)
  add column if not exists narrators text[],
  add column if not exists audio_checked_at timestamptz,
  add column if not exists audio_note text;
do $$ begin
  alter table public.works add constraint works_audiobook_status_check check (audiobook_status is null or audiobook_status in ('available', 'none'));
exception when duplicate_object then null; end $$;

-- 3. Sommelier: "only books I own" / "only books I don't own"
alter table public.sommelier_preferences drop constraint if exists sommelier_preferences_priority_mode_check;
alter table public.sommelier_preferences add constraint sommelier_preferences_priority_mode_check
  check (priority_mode = any (array['surprise', 'owned-first', 'unowned-first', 'owned-only', 'unowned-only']));

-- 4. Narration tags get their own source, so re-tagging a book (which replaces the AI's tags) keeps them.
insert into public.metadata_sources (id, source_name, source_type, reliability_tier)
values ('5e1ec7ed-0000-4000-8000-00000000c3c3', 'Audiobook details (Audible + web lookup)', 'ai', 'medium')
on conflict (id) do nothing;

-- 5. Server-only list for checking existing books for a newly added trope (e.g. 'cowboy / western').
--    Likely books = contemporary romance / romcom / romance or small town, that don't have the trope yet
--    and whose tropes you haven't set yourself. Pages through by book id.
create or replace function public.bookcellar_trope_check_queue(p_user_id uuid, p_trope text, p_after uuid, p_limit integer)
returns table (work_id uuid, title text, author text, series text, description text, total_count bigint)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  with mine as (
    select t.work_id from public.tbr_entries t where t.user_id = p_user_id
    union
    select b.work_id from public.books b where b.owner_id = p_user_id and b.work_id is not null
  ),
  likely as (
    select distinct m.work_id from mine m
    join public.work_metadata_claims c on c.work_id = m.work_id
    where (c.metadata_key = 'genre' and c.value in ('contemporary romance', 'romcom', 'romance'))
       or (c.metadata_key = 'trope' and c.value = 'small town')
  ),
  todo as (
    select l.work_id from likely l
    where not exists (select 1 from public.work_metadata_claims x where x.work_id = l.work_id and x.metadata_key = 'trope' and x.value = p_trope)
      and not exists (select 1 from public.work_metadata_claims x where x.work_id = l.work_id and x.metadata_key = 'trope'
                        and x.source_id = '5e1ec7ed-0000-4000-8000-00000000b2b2')
  )
  select w.id, w.title, w.primary_author, w.series_name, left(w.description, 400), (select count(*) from likely)
  from todo t join public.works w on w.id = t.work_id
  where p_after is null or w.id > p_after
  order by w.id
  limit greatest(coalesce(p_limit, 0), 0)
$$;
revoke all on function public.bookcellar_trope_check_queue(uuid, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.bookcellar_trope_check_queue(uuid, text, uuid, integer) to service_role;
