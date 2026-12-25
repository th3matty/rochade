-- The opening report: a summary of the whole history of an account on Chess.com and Lichess,
-- counted in the browser. The games are not stored, only for each colour the positions of the
-- opening that were reached more than once, the own moves played there and how those games ended.
-- Building the report again replaces it.

create table public.opening_reports (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  -- For each colour a list of positions, most reached first:
  -- ["e4 c5 Nf3 d6", [["d4", 120, 20, 60], ["Bb5", 3, 0, 1]]] is the moves that lead to the
  -- position and, for each own move there, the games won, drawn and lost with it.
  -- Kept as the text that was sent, so that its size is the size that was sent.
  white json not null default '[]',
  black json not null default '[]',
  -- A position reached less often than this was left out; more than 2 when the summary would have been too large.
  least smallint not null default 2 check (least >= 2),
  -- How many games of each site were counted.
  chesscom_games integer not null default 0 check (chesscom_games >= 0),
  lichess_games integer not null default 0 check (lichess_games >= 0),
  built_at timestamptz not null default now(),
  check (json_typeof(white) = 'array' and json_typeof(black) = 'array'),
  -- The app keeps the summary below 900,000 bytes; nothing larger is taken.
  check (octet_length(white::text) + octet_length(black::text) <= 1000000)
);

alter table public.opening_reports enable row level security;

create policy "Users read their own opening report"
  on public.opening_reports for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users add their own opening report"
  on public.opening_reports for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users update their own opening report"
  on public.opening_reports for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete their own opening report"
  on public.opening_reports for delete to authenticated
  using ((select auth.uid()) = user_id);
