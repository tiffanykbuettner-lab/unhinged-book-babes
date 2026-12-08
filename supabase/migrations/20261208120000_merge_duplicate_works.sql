-- =====================================================================
-- THE BOOK CELLAR — Merge duplicate books
-- Some books exist twice in the catalog because one title has extra text
-- in parentheses at the end:
--   * Goodreads series without "#":  "Dirty Cowboys (Masked Men)"
--   * edition words in the Library:  "Fourth Wing (Standard Edition)"
-- This update:
--   1. treats any "(...)" at the end of a title as extra text when
--      matching, so new imports and new Library books don't duplicate
--   2. adds a server-only function that merges one duplicate into the
--      book it duplicates (TBR status, owned copies, editions, Library
--      link, tags), keeping a copy of every changed row in a backup table
--   3. merges the duplicates that exist today
-- Your Library rows (titles, editions, covers, notes) are not edited;
-- only their link to the catalog moves. Runs as one transaction.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------
-- Backup of every row the merge changes or removes (for undo)
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bookcellar_merge_backup (
  id          bigserial PRIMARY KEY,
  merged_at   timestamptz NOT NULL DEFAULT now(),
  keep_id     uuid NOT NULL,
  dup_id      uuid NOT NULL,
  table_name  text NOT NULL,
  row_data    jsonb NOT NULL
);
ALTER TABLE public.bookcellar_merge_backup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bookcellar_merge_backup FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.bookcellar_merge_backup TO service_role;
REVOKE ALL ON SEQUENCE public.bookcellar_merge_backup_id_seq FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------
-- 1. Matching rule: ignore any "(...)" at the end of a title
--    (before: only "(Series, #N)")
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bookcellar_clean_title(p_title text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$
  SELECT nullif(btrim(regexp_replace(coalesce(p_title, ''), '\s*\([^()]*\)\s*$', '')), '')
$$;

-- Let an edition and the copies pointing at it move to another book in one step.
-- (Checked at the end of the transaction instead of after each statement.
--  Behaviour is otherwise unchanged.)
ALTER TABLE public.owned_copies ALTER CONSTRAINT owned_copies_edition_work_fk DEFERRABLE INITIALLY IMMEDIATE;
ALTER TABLE public.tbr_entries  ALTER CONSTRAINT tbr_entries_preferred_edition_work_fk DEFERRABLE INITIALLY IMMEDIATE;

-- ---------------------------------------------------------------
-- 2. Merge one duplicate book (p_dup) into the book it duplicates (p_keep)
-- ---------------------------------------------------------------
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
  SET status = d.status
  FROM public.tbr_entries d
  WHERE k.work_id = p_keep AND d.work_id = p_dup AND d.user_id = k.user_id
    AND array_position(ARRAY['want_to_read', 'paused_dnf', 'currently_reading', 'read'], d.status)
      > array_position(ARRAY['want_to_read', 'paused_dnf', 'currently_reading', 'read'], k.status);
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

-- ---------------------------------------------------------------
-- 3. Merge today's duplicates: same author, same title once the
--    ending "(...)" is ignored. Kept: the plain title (no parentheses),
--    otherwise the oldest.
-- ---------------------------------------------------------------
DO $$
DECLARE
  r record;
  v_count integer := 0;
BEGIN
  FOR r IN
    WITH k AS (
      SELECT w.id, w.created_at,
             public.bookcellar_title_key(w.title) AS tkey,
             public.bookcellar_text_key(w.primary_author) AS akey,
             (w.title ~ '\)\s*$') AS has_parens
      FROM public.works w
    ),
    ranked AS (
      SELECT k.*, first_value(k.id) OVER (PARTITION BY tkey, akey ORDER BY has_parens, created_at, id) AS keep_id,
             count(*) OVER (PARTITION BY tkey, akey) AS n
      FROM k WHERE tkey <> ''
    )
    SELECT id AS dup_id, keep_id FROM ranked WHERE n > 1 AND id <> keep_id
  LOOP
    PERFORM public.bookcellar_merge_works(r.dup_id, r.keep_id);
    v_count := v_count + 1;
  END LOOP;
  RAISE NOTICE 'Merged % duplicate books', v_count;
END $$;

COMMIT;
