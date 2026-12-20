-- Opening repertoires: one row per move, each with the position it starts from, so that
-- "which of my lines reach this position" is an indexed lookup and transpositions are found.

create table public.repertoires (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  color text not null check (color in ('white', 'black')),
  name text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);

create index repertoires_user_idx on public.repertoires (user_id, created_at);

alter table public.repertoires enable row level security;

create policy "Users read their own repertoires"
  on public.repertoires for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users add their own repertoires"
  on public.repertoires for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users update their own repertoires"
  on public.repertoires for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete their own repertoires"
  on public.repertoires for delete to authenticated
  using ((select auth.uid()) = user_id);

create table public.repertoire_moves (
  id uuid primary key default gen_random_uuid(),
  repertoire_id uuid not null references public.repertoires (id) on delete cascade,
  -- Null for a first move from the starting position. Deleting a move deletes what follows it.
  parent_id uuid references public.repertoire_moves (id) on delete cascade,
  -- Positions as EPD: the FEN without move counters, so move orders that meet compare equal.
  from_epd text not null,
  san text not null,
  uci text not null,
  to_epd text not null,
  comment text,
  nags integer[] not null default '{}',
  shapes jsonb not null default '[]'::jsonb,
  -- Order among the moves from the same position; the lowest is the main choice.
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  -- A move exists once per position in a line, also among first moves (parent_id null).
  unique nulls not distinct (repertoire_id, parent_id, san)
);

create index repertoire_moves_position_idx on public.repertoire_moves (repertoire_id, from_epd);
create index repertoire_moves_parent_idx on public.repertoire_moves (parent_id);

alter table public.repertoire_moves enable row level security;

-- A move belongs to whoever owns its repertoire.
create policy "Users read moves of their own repertoires"
  on public.repertoire_moves for select to authenticated
  using (exists (select 1 from public.repertoires r where r.id = repertoire_id and r.user_id = (select auth.uid())));

create policy "Users add moves to their own repertoires"
  on public.repertoire_moves for insert to authenticated
  with check (exists (select 1 from public.repertoires r where r.id = repertoire_id and r.user_id = (select auth.uid())));

create policy "Users update moves of their own repertoires"
  on public.repertoire_moves for update to authenticated
  using (exists (select 1 from public.repertoires r where r.id = repertoire_id and r.user_id = (select auth.uid())))
  with check (exists (select 1 from public.repertoires r where r.id = repertoire_id and r.user_id = (select auth.uid())));

create policy "Users delete moves of their own repertoires"
  on public.repertoire_moves for delete to authenticated
  using (exists (select 1 from public.repertoires r where r.id = repertoire_id and r.user_id = (select auth.uid())));
