-- The review queue: one card per position to solve, scheduled by FSRS, and the history of every review.

create table public.cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  -- What the card was made from; ref_id is the id of that row (a repertoire move today).
  kind text not null check (kind in ('repertoire', 'exercise', 'game')),
  ref_id uuid not null,
  -- The position to solve and the move that solves it, in SAN.
  fen text not null,
  answer text not null,
  -- The position before the opponent's last move and that move in UCI, so a drill can play it out.
  lead_fen text,
  lead_uci text,
  -- FSRS memory state, as ts-fsrs keeps it.
  due timestamptz not null default now(),
  stability double precision not null default 0,
  difficulty double precision not null default 0,
  scheduled_days integer not null default 0,
  learning_steps integer not null default 0,
  state smallint not null default 0,
  reps integer not null default 0,
  lapses integer not null default 0,
  last_review timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, kind, ref_id)
);

-- The due queue: a user's cards by due date.
create index cards_due_idx on public.cards (user_id, due);

alter table public.cards enable row level security;

create policy "Users read their own cards"
  on public.cards for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users add their own cards"
  on public.cards for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users update their own cards"
  on public.cards for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete their own cards"
  on public.cards for delete to authenticated
  using ((select auth.uid()) = user_id);

create table public.review_logs (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cards (id) on delete cascade,
  -- 1 again, 2 hard, 3 good, 4 easy.
  rating smallint not null check (rating between 1 and 4),
  reviewed_at timestamptz not null default now(),
  elapsed_days double precision not null default 0
);

create index review_logs_card_idx on public.review_logs (card_id, reviewed_at);

alter table public.review_logs enable row level security;

create policy "Users read logs of their own cards"
  on public.review_logs for select to authenticated
  using (exists (select 1 from public.cards c where c.id = card_id and c.user_id = (select auth.uid())));

create policy "Users add logs to their own cards"
  on public.review_logs for insert to authenticated
  with check (exists (select 1 from public.cards c where c.id = card_id and c.user_id = (select auth.uid())));

-- A repertoire move that is deleted takes its card along. ref_id has no foreign key because it
-- points at different tables depending on kind. Runs with the rights of the user who deletes.
create function public.delete_repertoire_move_card()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from public.cards where kind = 'repertoire' and ref_id = old.id;
  return old;
end;
$$;

create trigger on_repertoire_move_deleted
  after delete on public.repertoire_moves
  for each row execute function public.delete_repertoire_move_card();
