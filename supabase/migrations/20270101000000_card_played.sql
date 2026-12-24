-- A card made from a mistake in an own game remembers the move that was played, in SAN, so
-- the game line and the training can say "You played Nf6 here". Cards of other kinds, and
-- cards made before this column existed, leave it empty.
alter table public.cards add column played text check (char_length(played) <= 10);
