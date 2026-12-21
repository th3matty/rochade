-- Two things that lived only in the browser move into the account, so they follow a person
-- from one device to the next: the names they play under, and how far they have read each lesson.

-- The names as typed on the Settings page, separated by commas.
alter table public.profiles add column player_names text not null default '';

-- Where a lesson was left: the step, the diagrams whose line has been shown, and whether the
-- end was reached once. `updated_at` is set by the app; of two devices the later one decides the step.
create table public.lesson_progress (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  chapter_id uuid not null references public.chapters (id) on delete cascade,
  step integer not null default 0 check (step >= 0),
  shown text[] not null default '{}',
  done boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, chapter_id)
);

alter table public.lesson_progress enable row level security;

create policy "Users read their own lesson progress"
  on public.lesson_progress for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users add their own lesson progress"
  on public.lesson_progress for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users update their own lesson progress"
  on public.lesson_progress for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
