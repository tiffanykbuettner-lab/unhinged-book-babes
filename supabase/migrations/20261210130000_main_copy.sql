-- "★ Make this the cover": which of your copies of a book is shown on its Library card.
-- Additive only: every existing copy starts as false (the app then picks a
-- photographed special edition, then any photographed physical copy, etc.).
alter table public.books
  add column if not exists is_main_copy boolean not null default false;
