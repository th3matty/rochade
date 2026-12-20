-- Book courses: a course has chapters, a chapter has a lesson and exercises, an exercise has
-- solving attempts. The content itself is imported per user and never ships with the app.

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  -- Stable name from the chapter files, so a later import finds its course again.
  key text not null check (length(trim(key)) > 0),
  title text not null check (length(trim(title)) > 0),
  created_at timestamptz not null default now(),
  unique (user_id, key)
);

alter table public.courses enable row level security;

create policy "Users read their own courses"
  on public.courses for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users add their own courses"
  on public.courses for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users update their own courses"
  on public.courses for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete their own courses"
  on public.courses for delete to authenticated
  using ((select auth.uid()) = user_id);

create table public.chapters (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses (id) on delete cascade,
  -- Order within the course; a final test comes after the last chapter.
  number integer not null check (number > 0),
  title text not null check (length(trim(title)) > 0),
  -- Null for a chapter without one area, such as a final test.
  area text check (area in ('tactics', 'positional', 'strategy', 'calculation', 'opening', 'endgame')),
  page_from integer,
  page_to integer,
  -- The test's scoring table: the most points there are, and the points needed for each result.
  max_points integer,
  excellent integer,
  good integer,
  pass_mark integer,
  -- The lesson as a list of sections with notes; the diagrams are exercises of kind 'lesson'.
  lesson jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (course_id, number)
);

alter table public.chapters enable row level security;

-- A chapter belongs to whoever owns its course.
create policy "Users read chapters of their own courses"
  on public.chapters for select to authenticated
  using (exists (select 1 from public.courses c where c.id = course_id and c.user_id = (select auth.uid())));

create policy "Users add chapters to their own courses"
  on public.chapters for insert to authenticated
  with check (exists (select 1 from public.courses c where c.id = course_id and c.user_id = (select auth.uid())));

create policy "Users update chapters of their own courses"
  on public.chapters for update to authenticated
  using (exists (select 1 from public.courses c where c.id = course_id and c.user_id = (select auth.uid())))
  with check (exists (select 1 from public.courses c where c.id = course_id and c.user_id = (select auth.uid())));

create policy "Users delete chapters of their own courses"
  on public.chapters for delete to authenticated
  using (exists (select 1 from public.courses c where c.id = course_id and c.user_id = (select auth.uid())));

create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references public.chapters (id) on delete cascade,
  -- 'lesson' for a diagram of the lesson, 'test' for a position of the chapter's test.
  kind text not null check (kind in ('lesson', 'test')),
  -- The name the book gives the position, such as "1-4".
  label text not null check (length(trim(label)) > 0),
  sort integer not null default 0,
  fen text not null,
  -- The most points the position is worth; null for lesson diagrams.
  stars smallint check (stars between 1 and 9),
  -- The solution as PGN from the position, with variations and comments.
  solution_pgn text not null default '',
  page integer,
  -- Set once the position has been compared with the book; only verified positions are trained.
  verified boolean not null default false,
  created_at timestamptz not null default now(),
  unique (chapter_id, kind, label)
);

create index exercises_chapter_idx on public.exercises (chapter_id, kind, sort);

alter table public.exercises enable row level security;

-- An exercise belongs to whoever owns the course of its chapter.
create policy "Users read exercises of their own courses"
  on public.exercises for select to authenticated
  using (exists (
    select 1 from public.chapters ch join public.courses c on c.id = ch.course_id
    where ch.id = chapter_id and c.user_id = (select auth.uid())));

create policy "Users add exercises to their own courses"
  on public.exercises for insert to authenticated
  with check (exists (
    select 1 from public.chapters ch join public.courses c on c.id = ch.course_id
    where ch.id = chapter_id and c.user_id = (select auth.uid())));

create policy "Users update exercises of their own courses"
  on public.exercises for update to authenticated
  using (exists (
    select 1 from public.chapters ch join public.courses c on c.id = ch.course_id
    where ch.id = chapter_id and c.user_id = (select auth.uid())))
  with check (exists (
    select 1 from public.chapters ch join public.courses c on c.id = ch.course_id
    where ch.id = chapter_id and c.user_id = (select auth.uid())));

create policy "Users delete exercises of their own courses"
  on public.exercises for delete to authenticated
  using (exists (
    select 1 from public.chapters ch join public.courses c on c.id = ch.course_id
    where ch.id = chapter_id and c.user_id = (select auth.uid())));

create table public.attempts (
  id uuid primary key default gen_random_uuid(),
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  -- What was written down as the answer: PGN from the exercise's position.
  moves text not null default '',
  points smallint not null default 0 check (points >= 0),
  seconds integer not null default 0 check (seconds >= 0),
  created_at timestamptz not null default now()
);

create index attempts_exercise_idx on public.attempts (exercise_id, created_at);

alter table public.attempts enable row level security;

-- An attempt belongs to whoever owns the course of its exercise. Attempts are a history:
-- they are added and read, and go away only together with their exercise.
create policy "Users read attempts of their own courses"
  on public.attempts for select to authenticated
  using (exists (
    select 1 from public.exercises e
    join public.chapters ch on ch.id = e.chapter_id
    join public.courses c on c.id = ch.course_id
    where e.id = exercise_id and c.user_id = (select auth.uid())));

create policy "Users add attempts to their own courses"
  on public.attempts for insert to authenticated
  with check (exists (
    select 1 from public.exercises e
    join public.chapters ch on ch.id = e.chapter_id
    join public.courses c on c.id = ch.course_id
    where e.id = exercise_id and c.user_id = (select auth.uid())));

-- An exercise that is deleted takes its review card along, as repertoire moves do.
create function public.delete_exercise_card()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from public.cards where kind = 'exercise' and ref_id = old.id;
  return old;
end;
$$;

create trigger on_exercise_deleted
  after delete on public.exercises
  for each row execute function public.delete_exercise_card();
