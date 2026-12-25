-- Reading flow: start reading from anywhere, "not feeling it" on Sommelier picks,
-- Kindle Unlimited / library reads, and fixing duplicate books in the Tracker.

-- 1. How you're reading a book (not the same as owning it) and "not feeling it" snoozes
ALTER TABLE public.tbr_entries ADD COLUMN IF NOT EXISTS read_via text;
ALTER TABLE public.tbr_entries ADD COLUMN IF NOT EXISTS snoozed_until date;
DO $$ BEGIN
  ALTER TABLE public.tbr_entries ADD CONSTRAINT tbr_entries_read_via_check
    CHECK (read_via IS NULL OR read_via IN ('kindle_unlimited', 'library', 'borrowed', 'owned', 'audible_plus', 'other'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Pairs you've said are NOT duplicates, so the Tracker stops asking
CREATE TABLE IF NOT EXISTS public.bookcellar_not_duplicates (
  user_id    uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  work_a     uuid NOT NULL,
  work_b     uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, work_a, work_b)
);
ALTER TABLE public.bookcellar_not_duplicates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own not-duplicate choices" ON public.bookcellar_not_duplicates;
CREATE POLICY "own not-duplicate choices" ON public.bookcellar_not_duplicates
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
GRANT SELECT, INSERT, DELETE ON public.bookcellar_not_duplicates TO authenticated;

-- 3. Merge function (from the duplicate-books update) now also keeps reading dates, format and "read via"
CREATE OR REPLACE FUNCTION public.bookcellar_merge_works(p_dup uuid, p_keep uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_source uuid;
BEGIN
  IF p_dup IS NULL OR p_keep IS NULL OR p_dup = p_keep THEN
    RAISE EXCEPTION 'bookcellar_merge_works: need two different books';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.works WHERE id = p_dup) OR NOT EXISTS (SELECT 1 FROM public.works WHERE id = p_keep) THEN
    RAISE EXCEPTION 'bookcellar_merge_works: book not found';
  END IF;

  SET CONSTRAINTS public.owned_copies_edition_work_fk, public.tbr_entries_preferred_edition_work_fk DEFERRED;

  -- Backup first
  INSERT INTO public.bookcellar_merge_backup (keep_id, dup_id, table_name, row_data)
  SELECT p_keep, p_dup, 'works', to_jsonb(w) FROM public.works w WHERE w.id IN (p_dup, p_keep)
  UNION ALL SELECT p_keep, p_dup, 'tbr_entries', to_jsonb(t) FROM public.tbr_entries t WHERE t.work_id IN (p_dup, p_keep)
  UNION ALL SELECT p_keep, p_dup, 'owned_copies', to_jsonb(c) FROM public.owned_copies c WHERE c.work_id = p_dup
  UNION ALL SELECT p_keep, p_dup, 'book_editions', to_jsonb(e) FROM public.book_editions e WHERE e.work_id = p_dup
  UNION ALL SELECT p_keep, p_dup, 'books', jsonb_build_object('id', b.id, 'work_id', b.work_id, 'title', b.title) FROM public.books b WHERE b.work_id = p_dup
  UNION ALL SELECT p_keep, p_dup, 'goodreads_import_rows', jsonb_build_object('id', g.id, 'proposed_work_id', g.proposed_work_id) FROM public.goodreads_import_rows g WHERE g.proposed_work_id = p_dup
  UNION ALL SELECT p_keep, p_dup, 'omnibus_contents', to_jsonb(o) FROM public.omnibus_contents o WHERE o.contained_work_id = p_dup
  UNION ALL SELECT p_keep, p_dup, 'work_metadata_claims', to_jsonb(m) FROM public.work_metadata_claims m WHERE m.work_id = p_dup
  UNION ALL SELECT p_keep, p_dup, 'work_metadata_coverage', to_jsonb(v) FROM public.work_metadata_coverage v WHERE v.work_id = p_dup;

  -- Fill in anything the kept book is missing
  UPDATE public.works k
  SET description     = coalesce(k.description, d.description),
      series_name     = coalesce(k.series_name, d.series_name),
      series_position = coalesce(k.series_position, d.series_position)
  FROM public.works d
  WHERE k.id = p_keep AND d.id = p_dup;

  -- TBR: if you already have the kept book on your TBR, keep that entry,
  -- but take the more "read" status (read > currently reading > paused > want to read)
  UPDATE public.tbr_entries k
  SET status = d.status, finished_at = coalesce(d.finished_at, k.finished_at), started_at = coalesce(d.started_at, k.started_at)
  FROM public.tbr_entries d
  WHERE k.work_id = p_keep AND d.work_id = p_dup AND d.user_id = k.user_id
    AND array_position(ARRAY['want_to_read', 'paused_dnf', 'currently_reading', 'read'], d.status)
      > array_position(ARRAY['want_to_read', 'paused_dnf', 'currently_reading', 'read'], k.status);
  -- Reading Tracker details: keep the kept book's, fill gaps from the duplicate
  UPDATE public.tbr_entries k
  SET started_at  = coalesce(k.started_at, d.started_at),
      finished_at = coalesce(k.finished_at, d.finished_at),
      read_format = coalesce(k.read_format, d.read_format),
      read_via    = coalesce(k.read_via, d.read_via),
      user_notes  = coalesce(k.user_notes, d.user_notes)
  FROM public.tbr_entries d
  WHERE k.work_id = p_keep AND d.work_id = p_dup AND d.user_id = k.user_id;
  -- "Not a duplicate" choices about the removed book go with it
  DELETE FROM public.bookcellar_not_duplicates WHERE work_a = p_dup OR work_b = p_dup;
  DELETE FROM public.tbr_entries d
  WHERE d.work_id = p_dup
    AND EXISTS (SELECT 1 FROM public.tbr_entries k WHERE k.work_id = p_keep AND k.user_id = d.user_id);
  UPDATE public.tbr_entries SET work_id = p_keep WHERE work_id = p_dup;

  -- Editions, owned copies, Library link, Goodreads review rows, omnibus contents
  UPDATE public.book_editions SET work_id = p_keep WHERE work_id = p_dup;
  UPDATE public.owned_copies  SET work_id = p_keep WHERE work_id = p_dup;
  UPDATE public.books         SET work_id = p_keep WHERE work_id = p_dup;
  UPDATE public.goodreads_import_rows SET proposed_work_id = p_keep WHERE proposed_work_id = p_dup;
  DELETE FROM public.omnibus_contents d
  WHERE d.contained_work_id = p_dup
    AND EXISTS (SELECT 1 FROM public.omnibus_contents k WHERE k.contained_work_id = p_keep AND k.omnibus_edition_id = d.omnibus_edition_id);
  UPDATE public.omnibus_contents SET contained_work_id = p_keep WHERE contained_work_id = p_dup;

  -- Tags: per source (AI, your corrections...), keep the kept book's tags if it has any,
  -- otherwise bring over the duplicate's
  FOR v_source IN SELECT DISTINCT source_id FROM public.work_metadata_claims WHERE work_id = p_dup LOOP
    IF EXISTS (SELECT 1 FROM public.work_metadata_claims WHERE work_id = p_keep AND source_id = v_source) THEN
      DELETE FROM public.work_metadata_claims WHERE work_id = p_dup AND source_id = v_source;
    ELSE
      UPDATE public.work_metadata_claims SET work_id = p_keep WHERE work_id = p_dup AND source_id = v_source;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM public.work_metadata_coverage WHERE work_id = p_keep) THEN
    DELETE FROM public.work_metadata_coverage WHERE work_id = p_dup;
  ELSE
    UPDATE public.work_metadata_coverage SET work_id = p_keep WHERE work_id = p_dup;
  END IF;

  DELETE FROM public.works WHERE id = p_dup;
END;
$$;

REVOKE ALL ON FUNCTION public.bookcellar_merge_works(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bookcellar_merge_works(uuid, uuid) TO service_role;
