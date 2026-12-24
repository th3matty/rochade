-- A card from a game accepts every move about as good as the engine's first choice. The other
-- accepted moves are kept here, in SAN; `answer` stays the first choice. Cards of other kinds,
-- and cards made before this column existed, have none.
alter table public.cards add column also text[] not null default '{}' check (cardinality(also) <= 5);
