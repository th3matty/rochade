-- A book course is shared: every signed-in user reads it, each with their own test results.
-- Only the account that imported a course can change it. Accounts exist by invitation only,
-- so "every signed-in user" is the circle the owner has invited.

-- Courses, chapters and exercises: readable by all signed-in users. The policies for
-- adding, changing and deleting stay with the course's owner.
drop policy "Users read their own courses" on public.courses;
create policy "Signed-in users read all courses"
  on public.courses for select to authenticated
  using (true);

drop policy "Users read chapters of their own courses" on public.chapters;
create policy "Signed-in users read all chapters"
  on public.chapters for select to authenticated
  using (true);

drop policy "Users read exercises of their own courses" on public.exercises;
create policy "Signed-in users read all exercises"
  on public.exercises for select to authenticated
  using (true);

-- Attempts get their own owner. What exists so far was made by the owner of the course.
alter table public.attempts add column user_id uuid references public.profiles (id) on delete cascade;

update public.attempts a
set user_id = c.user_id
from public.exercises e
join public.chapters ch on ch.id = e.chapter_id
join public.courses c on c.id = ch.course_id
where e.id = a.exercise_id;

alter table public.attempts alter column user_id set not null;
alter table public.attempts alter column user_id set default auth.uid();

drop index public.attempts_exercise_idx;
create index attempts_user_exercise_idx on public.attempts (user_id, exercise_id, created_at);

drop policy "Users read attempts of their own courses" on public.attempts;
drop policy "Users add attempts to their own courses" on public.attempts;

-- Attempts stay a history: they are added and read, never changed.
create policy "Users read their own attempts"
  on public.attempts for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users add their own attempts"
  on public.attempts for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- An exercise that is deleted takes every user's review card along, not only the cards of the
-- owner who deletes it. So this function now runs with the rights of its owner.
create or replace function public.delete_exercise_card()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.cards where kind = 'exercise' and ref_id = old.id;
  return old;
end;
$$;
