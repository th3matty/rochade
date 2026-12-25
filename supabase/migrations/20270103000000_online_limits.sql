-- Limits on what the online games leave in an account: at most 1,000 cards and 500 game lines,
-- whatever the number of sites. The app makes the room itself (the cards known best go first,
-- the oldest lines go first); these triggers hold the limits for every other way in.
-- Cards from repertoires, the book and library games, and the library itself, are not touched.

-- A card from an online game is a card of kind 'game' without a library game. Its link to the
-- game line may be empty (the line is gone), so the line cannot tell.
create index cards_online_idx on public.cards (user_id) where kind = 'game' and game_id is null;

-- A card from an online game beyond the limit is not stored: the insert passes over it, so the
-- other cards of the same request are kept. Runs with the rights of the user who adds the card,
-- who sees only their own cards.
create function public.hold_online_card_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  held integer;
begin
  if new.kind <> 'game' or new.game_id is not null then
    return new;
  end if;
  -- A card that counted before the change takes no new place.
  if tg_op = 'UPDATE' and old.kind = 'game' and old.game_id is null and old.user_id = new.user_id then
    return new;
  end if;
  -- One at a time per account: two requests that add cards at the same moment would each count without the other's.
  perform pg_advisory_xact_lock(hashtextextended('online-cards:' || new.user_id::text, 0));
  select count(*) into held from public.cards where user_id = new.user_id and kind = 'game' and game_id is null;
  if held < 1000 then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    raise exception 'An account holds at most 1000 cards from online games' using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

create trigger cards_online_limit
  before insert or update of kind, game_id, user_id on public.cards
  for each row execute function public.hold_online_card_limit();

-- After game lines are added, the lines beyond the newest 500 of the account go, oldest first.
-- Their cards stay and lose only the link (cards.online_game_id is "on delete set null").
-- Runs with the rights of the user who adds the lines, who can remove only their own.
create function public.trim_online_games()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  account uuid;
begin
  for account in select distinct user_id from added order by user_id loop
    perform pg_advisory_xact_lock(hashtextextended('online-games:' || account::text, 0));
    delete from public.online_games
    where id in (
      select id from public.online_games
      where user_id = account
      -- Of two games that ended at the same moment the line that was there first stays.
      order by played_at desc, created_at, id
      offset 500
    );
  end loop;
  return null;
end;
$$;

create trigger online_games_limit
  after insert on public.online_games
  referencing new table as added
  for each statement execute function public.trim_online_games();
