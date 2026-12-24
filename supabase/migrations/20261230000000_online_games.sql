-- Games fetched from Chess.com or Lichess by username. Only one small line per game is kept;
-- the moves stay on the site the game was played on and can be fetched again from there.

-- The names the games are fetched by, as typed on the Settings page. Both sites serve the
-- games of a name without a login.
alter table public.profiles add column chesscom_username text not null default '' check (char_length(chesscom_username) <= 50);
alter table public.profiles add column lichess_username text not null default '' check (char_length(lichess_username) <= 50);

create table public.online_games (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  source text not null check (source in ('chesscom', 'lichess')),
  -- The game on its site.
  url text not null check (url ~ '^https://(www\.chess\.com|lichess\.org)/' and char_length(url) <= 200),
  -- When the game ended.
  played_at timestamptz not null,
  time_class text not null check (time_class in ('rapid', 'daily', 'blitz', 'classical', 'correspondence')),
  -- As in PGN: "600", "900+10", "1/86400".
  time_control text check (char_length(time_control) <= 20),
  result text not null check (result in ('1-0', '0-1', '1/2-1/2')),
  eco text check (char_length(eco) <= 3),
  opening text check (char_length(opening) <= 120),
  my_color text not null check (my_color in ('white', 'black')),
  created_at timestamptz not null default now(),
  -- Fetching again adds the games that are new and leaves the others as they are.
  unique (user_id, source, url)
);

-- The list shows a user's games newest first.
create index online_games_list_idx on public.online_games (user_id, played_at desc);

alter table public.online_games enable row level security;

create policy "Users read their own online games"
  on public.online_games for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users add their own online games"
  on public.online_games for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users update their own online games"
  on public.online_games for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete their own online games"
  on public.online_games for delete to authenticated
  using ((select auth.uid()) = user_id);
