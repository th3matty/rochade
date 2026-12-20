-- Imported games and their engine reviews. Each row is readable and writable only by its owner.

create table public.games (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  source text not null check (source in ('paste', 'file', 'chesscom', 'lichess')),
  pgn text not null,
  headers jsonb not null default '{}'::jsonb,
  white text,
  black text,
  result text,
  played_at date,
  eco text,
  my_color text check (my_color in ('white', 'black')),
  -- SHA-256 over players, date, result, starting position and main line; computed by the app.
  pgn_hash text not null,
  created_at timestamptz not null default now(),
  -- Per owner, so two users can each import the same game.
  unique (user_id, pgn_hash)
);

-- The library lists a user's games newest first.
create index games_library_idx on public.games (user_id, played_at desc nulls last, created_at desc);

alter table public.games enable row level security;

create policy "Users read their own games"
  on public.games for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users add their own games"
  on public.games for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users update their own games"
  on public.games for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete their own games"
  on public.games for delete to authenticated
  using ((select auth.uid()) = user_id);

create table public.game_analyses (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  engine text not null,
  depth integer not null check (depth > 0),
  -- One evaluation per ply of the main line.
  evals jsonb not null default '[]'::jsonb,
  summary jsonb,
  created_at timestamptz not null default now()
);

create index game_analyses_game_idx on public.game_analyses (game_id);

alter table public.game_analyses enable row level security;

-- An analysis belongs to whoever owns its game.
create policy "Users read analyses of their own games"
  on public.game_analyses for select to authenticated
  using (exists (select 1 from public.games where games.id = game_id and games.user_id = (select auth.uid())));

create policy "Users add analyses to their own games"
  on public.game_analyses for insert to authenticated
  with check (exists (select 1 from public.games where games.id = game_id and games.user_id = (select auth.uid())));

create policy "Users update analyses of their own games"
  on public.game_analyses for update to authenticated
  using (exists (select 1 from public.games where games.id = game_id and games.user_id = (select auth.uid())))
  with check (exists (select 1 from public.games where games.id = game_id and games.user_id = (select auth.uid())));

create policy "Users delete analyses of their own games"
  on public.game_analyses for delete to authenticated
  using (exists (select 1 from public.games where games.id = game_id and games.user_id = (select auth.uid())));
