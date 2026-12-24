-- Fetched games are reviewed in the browser, one after the other, and own mistakes become cards.
-- The game line records that it is done and what was found; the evaluations are not stored.

-- The name the game was fetched under: Chess.com serves a game only inside the month of a player.
alter table public.online_games add column player text check (char_length(player) <= 50);
-- Empty until the game is reviewed. A game its site no longer returns is marked as reviewed
-- with the counts left empty.
alter table public.online_games add column reviewed_at timestamptz;
-- Own moves only.
alter table public.online_games add column inaccuracies smallint check (inaccuracies >= 0);
alter table public.online_games add column mistakes smallint check (mistakes >= 0);
alter table public.online_games add column blunders smallint check (blunders >= 0);
-- How many new cards the game produced.
alter table public.online_games add column cards smallint check (cards >= 0);

-- A card from a fetched game remembers its game line, and through it the game on its site.
-- A line that is removed leaves its cards; they only lose the link.
alter table public.cards add column online_game_id uuid references public.online_games (id) on delete set null;

create index cards_online_game_idx on public.cards (online_game_id) where online_game_id is not null;
