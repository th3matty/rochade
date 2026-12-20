-- Review cards made from mistakes in one's own games. A card remembers its game, so deleting
-- the game takes the cards along. Cards of other kinds leave the column empty.
alter table public.cards add column game_id uuid references public.games (id) on delete cascade;

create index cards_game_idx on public.cards (game_id) where game_id is not null;
