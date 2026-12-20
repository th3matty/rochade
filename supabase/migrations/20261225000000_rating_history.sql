-- A player's rating over time, entered by hand: one value per day.
create table public.rating_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  date date not null,
  dwz integer not null check (dwz between 0 and 4000),
  created_at timestamptz not null default now(),
  unique (user_id, date)
);

alter table public.rating_history enable row level security;

create policy "Users read their own ratings"
  on public.rating_history for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users add their own ratings"
  on public.rating_history for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users update their own ratings"
  on public.rating_history for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete their own ratings"
  on public.rating_history for delete to authenticated
  using ((select auth.uid()) = user_id);
