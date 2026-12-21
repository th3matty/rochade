-- Joins one repertoire into another of the same colour, in one step: either all of it happens
-- or none. Moves that the target lacks move over as they are, so each keeps its review card and
-- history. A move both have stays the target's: differing comments are joined, marks and
-- drawings are taken where the target has none, and the source's card is handed over if the
-- target's move has none. The source repertoire is deleted at the end; that removes the moves
-- left in it (the ones the target already had) and, through the trigger on moves, their cards.
--
-- Runs with the rights of the caller, so row-level security keeps it to the caller's own
-- repertoires and cards. Returns how many moves moved over.
create function public.merge_repertoire(source uuid, target uuid)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  source_color text;
  target_color text;
  -- Source move id -> the id of the move that stands for it in the target.
  placed jsonb := '{}'::jsonb;
  move record;
  twin record;
  new_parent uuid;
  moved integer := 0;
begin
  if source = target then
    raise exception 'A repertoire cannot be merged into itself';
  end if;
  select color into source_color from public.repertoires where id = source;
  select color into target_color from public.repertoires where id = target;
  if source_color is null or target_color is null then
    raise exception 'Repertoire not found';
  end if;
  if source_color <> target_color then
    raise exception 'Repertoires of different colours cannot be merged';
  end if;

  -- From the first moves outwards, so every move is handled after the move before it.
  for move in
    with recursive line as (
      select m.*, 0 as depth from public.repertoire_moves m where m.repertoire_id = source and m.parent_id is null
      union all
      select m.*, line.depth + 1 from public.repertoire_moves m join line on m.parent_id = line.id
    )
    select * from line order by depth, sort, created_at, id
  loop
    new_parent := case when move.parent_id is null then null else (placed ->> move.parent_id::text)::uuid end;

    select m.id, m.comment into twin
    from public.repertoire_moves m
    where m.repertoire_id = target and m.parent_id is not distinct from new_parent and m.san = move.san;

    if found then
      update public.repertoire_moves m
      set comment = case
            when nullif(trim(move.comment), '') is null then m.comment
            when nullif(trim(m.comment), '') is null then move.comment
            when trim(m.comment) = trim(move.comment) then m.comment
            else m.comment || E'\n' || move.comment
          end,
          nags = case when cardinality(m.nags) = 0 then move.nags else m.nags end,
          shapes = case when jsonb_array_length(m.shapes) = 0 then move.shapes else m.shapes end
      where m.id = twin.id;

      if not exists (select 1 from public.cards c where c.kind = 'repertoire' and c.ref_id = twin.id) then
        update public.cards c set ref_id = twin.id where c.kind = 'repertoire' and c.ref_id = move.id;
      end if;
      placed := placed || jsonb_build_object(move.id::text, twin.id::text);
    else
      update public.repertoire_moves m
      set repertoire_id = target,
          parent_id = new_parent,
          sort = coalesce((select max(o.sort) + 1 from public.repertoire_moves o where o.repertoire_id = target and o.parent_id is not distinct from new_parent), 0)
      where m.id = move.id;
      placed := placed || jsonb_build_object(move.id::text, move.id::text);
      moved := moved + 1;
    end if;
  end loop;

  delete from public.repertoires where id = source;
  return moved;
end;
$$;
