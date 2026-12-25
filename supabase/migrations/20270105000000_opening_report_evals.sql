-- The opening report: what the engine found in its positions. The browser's own engine looks at
-- the positions reached at least three times and at the own moves played there; the result is
-- kept with the report, so that it is there at the next visit and on another device.

alter table public.opening_reports
  -- By a short name of the position (53 bits of its EPD in base 36): the engine's move, what the
  -- position is worth to the player after it in centipawns, and the same for every other own
  -- move that was played there: {"1x8k2m0q4zc": ["c5", 20, "Nf6", -45]}.
  -- About 40 bytes a position. Building the report again leaves it as it is.
  -- Kept as the text that was sent, so that its size is the size that was sent.
  add column evals json not null default '{}',
  -- The app stops at 400,000 bytes; nothing larger than 500,000 is taken.
  add constraint opening_reports_evals_check check (json_typeof(evals) = 'object' and octet_length(evals::text) <= 500000);
