-- A game with the variations its owner added in the viewer, as PGN. The game itself stays as
-- it was imported in games.pgn; this copy has the same main line and is what the viewer opens
-- once it exists. One row per game; it goes when the game does.
create table public.game_variations (
  game_id uuid primary key references public.games (id) on delete cascade,
  pgn text not null,
  updated_at timestamptz not null default now()
);

alter table public.game_variations enable row level security;

-- Variations belong to whoever owns their game.
create policy "Users read variations of their own games"
  on public.game_variations for select to authenticated
  using (exists (select 1 from public.games where games.id = game_id and games.user_id = (select auth.uid())));

create policy "Users add variations to their own games"
  on public.game_variations for insert to authenticated
  with check (exists (select 1 from public.games where games.id = game_id and games.user_id = (select auth.uid())));

create policy "Users update variations of their own games"
  on public.game_variations for update to authenticated
  using (exists (select 1 from public.games where games.id = game_id and games.user_id = (select auth.uid())))
  with check (exists (select 1 from public.games where games.id = game_id and games.user_id = (select auth.uid())));
