-- Reading Tracker: when you started/finished a book, what format you read it in,
-- page counts for stats, and a reading goal per year. Additive only.

alter table public.tbr_entries
  add column if not exists started_at date,
  add column if not exists finished_at date,
  add column if not exists read_format text;

do $$ begin
  alter table public.tbr_entries add constraint tbr_entries_read_format_check
    check (read_format is null or read_format in ('hardcover', 'paperback', 'ebook', 'audiobook', 'other'));
exception when duplicate_object then null; end $$;

create index if not exists tbr_entries_user_finished_idx on public.tbr_entries (user_id, finished_at) where status = 'read';

alter table public.works add column if not exists page_count integer;
do $$ begin
  alter table public.works add constraint works_page_count_check check (page_count is null or page_count > 0);
exception when duplicate_object then null; end $$;

create table if not exists public.reading_goals (
  user_id uuid not null references auth.users (id) on delete cascade,
  year integer not null check (year between 2000 and 2100),
  goal integer not null check (goal > 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, year)
);
alter table public.reading_goals enable row level security;
drop policy if exists "Readers manage their own goals" on public.reading_goals;
create policy "Readers manage their own goals" on public.reading_goals
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on table public.reading_goals from anon;
grant select, insert, update, delete on table public.reading_goals to authenticated;
