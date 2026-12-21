-- "Neither side was mine" becomes a value of its own. Until now it was stored as empty, the
-- same as "not known yet", so the app guessed the side from the player names again each time
-- the game was opened, and a deliberate "neither" did not stick.
alter table public.games drop constraint if exists games_my_color_check;
alter table public.games add constraint games_my_color_check check (my_color in ('white', 'black', 'neither'));
