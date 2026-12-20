# Chess training app proposal

As of 20 December 2026

## Summary

Build a React single-page app on Vercel with Supabase Postgres, the Lichess board (chessground), and Stockfish 19 running in the browser as WebAssembly. Postgres fits chess data well; a NoSQL database is not needed.

The app has three pillars that feed one daily training queue: a repertoire builder with spaced-repetition drilling, game analysis from PGN, and Yusupov’s *Build Up Your Chess 2* as an interactive 24-chapter course.

| Decision | Recommendation | Main reason |
| --- | --- | --- |
| Framework | React 19 + TypeScript + Vite, TanStack Router and Query | shadcn/ui and Base UI are React-only; the app is an interactive client behind a login |
| UI components | shadcn/ui on Base UI primitives | Base UI is the pick of the pick-ui-library skill and the shadcn default since July 2026 |
| Board | chessground (Lichess) | 10 KB gzipped, arrows, premoves, touch; proven at Lichess scale |
| Chess logic and PGN | chessops | Game-tree PGN model, built to pair with chessground |
| Engine | `stockfish` npm package (Stockfish 19 WASM) in a Web Worker | Free, offline, three sizes to match the machine |
| Database | Supabase Postgres with row-level security | Move trees, games and lessons are relational; JSONB covers the rest |
| Scheduling | FSRS via ts-fsrs | Modern spaced-repetition scheduler, MIT |

Two constraints shape the build. chessground and chessops are GPL-3.0, so the repository is public under GPL-3.0. The book PDF is a 286-page scan without a text layer, so its positions must be digitised with an assisted import tool, not parsed.

## The book

The PDF is Artur Yusupov’s *Build Up Your Chess 2 – Beyond the Basics* (Quality Chess, 2008), the English edition of *Tigersprung auf DWZ 1800 I*. It is aimed at players between Elo 1500 and 1800.

| Property | Finding |
| --- | --- |
| File | 285 MB, 286 pages, scanned page images, no text layer, no bookmarks |
| Structure | 24 chapters plus a final test (p. 263) |
| Chapter format | A lesson with numbered diagrams and annotated lines, then a test of 12 exercises |
| Exercise marking | Side to move and 1–4 stars; stars are the maximum points |
| Areas | Tactics, positional play, strategy, calculation, opening, endgame, mixed across chapters |
| Opening chapters | Ch. 15 (White after 1.e4 e5) and ch. 17 (against 1.e4) |

Yusupov’s own method defines the course mode:

- Think about each lesson diagram for at least 5 minutes before reading on.
- Solve test positions without moving the pieces first; a second attempt of about 10 minutes may move them.
- Write down all necessary variations, then compare with the solution.
- No computer help. The engine stays locked until an exercise is submitted.
- Plan 1–2 hours per lesson and 1–2 hours per test.

### Getting the book into the app

Because the pages are images, nothing can be extracted as text. The import is a one-time, assisted job done in an import studio inside the app:

1. Split the PDF into one image per page and store them in a private storage bucket.
2. For each diagram, a vision model proposes the position as FEN, the side to move and the star count.
3. The app checks the FEN for legality and shows it on a board beside the scan; you confirm or fix it by dragging pieces.
4. Solutions are entered as moves on the board and saved as PGN with variations and comments.
5. Each confirmed exercise becomes a row in the database and enters the training queue.

The 24 chapter tests alone are 288 exercises (24 × 12), plus the lesson diagrams and the final test. Importing chapter by chapter, just ahead of studying it, spreads the work.

The scoring thresholds per chapter were not on the pages sampled; they are taken from the book during import.

## Product

Every feature ends in the same place: a daily queue of positions to solve. Repertoire lines, book exercises and mistakes from your own games all become review cards scheduled by FSRS.

### 1. Repertoire builder and trainer

- Any number of repertoires per colour, each a move tree with any number of variations.
- Build by playing moves on the board, by pasting PGN, or by importing a Lichess study export.
- Comments, arrows and move marks (!, ?, !?) on every move.
- Transpositions are detected, because every move is stored with the position it starts from.
- Learn mode walks a new line once; drill mode plays the opponent’s moves and asks for yours.
- Each of your moves is one review card. A wrong move comes back sooner, a known one later.
- Chapters 15 and 17 of the book seed the first White and Black repertoires.

### 2. Game analysis

- Import by pasting PGN, uploading a `.pgn` file. Fetching recent games from Chess.com and Lichess by username follows as a later feature.
- The sample game (Chess.com daily, ECO B01, result `*`) parses as standard PGN; unfinished games are accepted.
- Game viewer with move list, variations, evaluation bar and an evaluation graph over the game.
- Stockfish reviews every move in the browser and marks inaccuracies, mistakes and blunders by evaluation drop.
- Repertoire check: the first move where you or your opponent left your repertoire is flagged.
- One click turns a mistake into a review card: the position before the error, the best move as the answer.

### 3. Book course

- 24 chapters and the final test as a course map, coloured by the six areas.
- Lesson mode: diagram on the board, a think timer, then the annotated line to play through.
- Test mode: 12 exercises, engine locked, your written variations entered as moves, points scored against the solution.
- Chapter score and pass mark as defined by the book; a failed chapter is queued for a repeat.
- Missed exercises return as review cards.

### Daily training loop

1. Reviews due today: repertoire moves, missed exercises, own mistakes.
2. Current book chapter: lesson, then test. One chapter a week completes the book in about 24 weeks.
3. Analyse recently played games and add their mistakes to the queue.

The dashboard shows the review streak, chapter scores, points per area and a manually entered DWZ history. The book itself states that working through it does not guarantee a rating gain; tournament play and analysing your own games are part of the method.

## Tech stack

### Framework: React

React wins on the component ecosystem. [shadcn/ui](https://ui.shadcn.com/docs/installation) lists Next.js, Vite, Laravel, React Router, Astro and TanStack Start, with no official Vue version on its pages. [Base UI](https://base-ui.com/) states it is not designed to be used without React.

The recommendation is a Vite single-page app, not Next.js. Every screen sits behind a login and runs a board and an engine in the browser, so server rendering adds little. A static bundle on Vercel’s CDN with data loaded through TanStack Query is the fastest and simplest shape. This is an assessment, not a measured comparison.

### UI library

The pick-ui-library skill is not installed here; it was read at its source in [emilkowalski/skills](https://github.com/emilkowalski/skills). Its single pick for accessible primitives is Base UI. Since [July 2026](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default) new shadcn/ui projects use Base UI by default, so shadcn/ui satisfies both suggestions at once.

Further picks from the same curated list that this app needs:

| Need | Library |
| --- | --- |
| Toasts | Sonner |
| Command menu (jump to opening, chapter, game) | cmdk |
| Animation beyond CSS | motion |
| Client state (board, engine, session) | zustand |
| Long lists (game library, move tables) | Virtuoso |
| Charts (evaluation graph, progress) | recharts |
| Dark mode | next-themes |

The skill installs with `npx skills@latest add emilkowalski/skills`.

### Chessboard

| Option | Licence | Strengths | Limits |
| --- | --- | --- | --- |
| [chessground](https://github.com/lichess-org/chessground) | GPL-3.0 or later | Lichess’s own board. 10K gzipped, no dependencies, arrows and circles, premoves, piece animation, full touch support, fluid resize | No chess logic inside; needs a thin React wrapper; GPL applies to the combined app |
| [react-chessboard](https://github.com/Clariity/react-chessboard) | MIT | React component, drag and drop, custom pieces and styling, responsive, TypeScript | Arrow drawing is not listed on its README; larger bundle according to a third-party comparison |
| [cm-chessboard](https://github.com/shaack/cm-chessboard) | Not checked | SVG, dependency-free | Needs a React wrapper; smaller community |

Lichess uses chessground. Chess.com’s board is proprietary; no public source or licence for it was found.

Recommendation: chessground behind one small `<Board>` component of our own, so the rest of the app never touches the library directly and it stays replaceable.

### Chess logic and PGN

| Option | Licence | Fit |
| --- | --- | --- |
| [chessops](https://github.com/niklasf/chessops) | GPL-3.0 or later | FEN, SAN, UCI, legal moves, PGN read and write with a game-tree model, comments with evaluations, clocks and shapes; built for chessground |
| [chess.js](https://github.com/jhlywa/chess.js) | BSD-2-Clause | Widely used for rules and simple PGN; variation support is not stated on its README |
| [pgn-parser](https://github.com/mliebelt/pgn-parser) | Apache-2.0 | PGN to JSON, including annotation extensions; parsing only |

Repertoires and book solutions are trees with variations, so the game-tree model in chessops is the deciding feature.

### Engine

The [`stockfish` npm package](https://unpkg.com/stockfish@19.0.1/README.md) ships Stockfish 19 as WebAssembly. It runs in a Web Worker and speaks UCI over `postMessage`, so the board never freezes.

| Build | Download | Threads | Needs cross-origin isolation | Use |
| --- | --- | --- | --- | --- |
| Lite single-threaded | about 1.7 MB | No | No | Default; phones and first load |
| Lite multi-threaded | about 1.6 MB | Yes | Yes | Desktop default once isolation headers are on |
| Full multi-threaded | about 94 MB | Yes | Yes | Optional download for deep analysis on a strong machine |

The app picks a build from `crossOriginIsolated`, CPU core count and device memory, and a settings page lets you override it. The file is cached after the first download. The multi-threaded builds need the `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` headers, set in `vercel.json`.

Free hosted engines exist but work only as a fallback:

- [chess-api.com](https://chess-api.com/) offers Stockfish 19 over REST and WebSocket, default depth 12 and maximum 18. Rate limits are not stated; more depth is reserved for supporters.
- Lichess has a cloud evaluation endpoint for positions already analysed. Its details could not be verified because lichess.org refused the fetch. The [Lichess API spec](https://raw.githubusercontent.com/lichess-org/api/master/doc/specs/lichess-api.yaml) allows only one request at a time.

A local engine has no rate limit, works offline and goes deeper than depth 18, so it is the primary choice.

### Spaced repetition

[ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) (MIT) implements the FSRS scheduler: it plans each review from the card’s memory stability and difficulty to hold a target retention. It runs in the browser and writes the card state to Postgres.

### Game import sources

- Chess.com: the [Published-Data API](https://www.chess.com/news/view/published-data-api) serves a month of games as PGN at `/pub/player/{username}/games/{YYYY}/{MM}/pgn`, read-only and without login. Data refreshes at most once every 24 hours.
- Lichess: `GET /api/games/user/{username}` streams games as PGN, 25 games per second anonymously.

## Database

Postgres on Supabase is the right store; a NoSQL database would be a step back. Repertoires are trees, games belong to a user, exercises belong to chapters, and reviews point at all three. Those are relations with foreign keys. The few free-form parts, such as PGN headers and per-move evaluations, fit in JSONB columns.

The key modelling choice is to store a repertoire as one row per move, each with the position it starts from. That makes “which of my lines reach this position” an indexed lookup, handles transpositions, and lets one move be one review card.

| Table | Holds | Key columns |
| --- | --- | --- |
| `repertoires` | One named repertoire | `user_id`, `color`, `name` |
| `repertoire_moves` | One move in the tree | `repertoire_id`, `parent_id`, `from_epd`, `san`, `uci`, `to_epd`, `comment`, `nags`, `shapes`, `sort` |
| `games` | One imported game | `user_id`, `source`, `pgn`, `headers` (JSONB), `white`, `black`, `result`, `played_at`, `eco`, `my_color`, `pgn_hash` (unique) |
| `game_analyses` | Engine review of a game | `game_id`, `engine`, `depth`, `evals` (JSONB per ply), `summary` |
| `courses`, `chapters` | The book and its 24 chapters | `number`, `title`, `area`, `page_from`, `page_to`, `pass_mark` |
| `exercises` | One diagram or test position | `chapter_id`, `kind`, `label`, `fen`, `stars`, `solution_pgn`, `page`, `verified` |
| `attempts` | One solving attempt | `exercise_id`, `moves`, `points`, `seconds`, `created_at` |
| `cards` | One item in the review queue | `user_id`, `kind`, `ref_id`, `fen`, `answer`, `due`, `stability`, `difficulty`, `state`, `reps`, `lapses` |
| `review_logs` | History of every review | `card_id`, `rating`, `reviewed_at`, `elapsed_days` |
| `rating_history` | Manually entered DWZ | `user_id`, `date`, `dwz` |

Positions are keyed by EPD, the FEN without move counters, so the same position reached by different move orders matches. Indexes on `cards (user_id, due)` and `repertoire_moves (repertoire_id, from_epd)` carry the two hot queries.

Row-level security restricts every table to its owner from day one. Opening the app to more users later is then a sign-up form, not a migration. Page scans live in a private storage bucket, one image per page.

[Supabase’s free plan](https://supabase.com/pricing) includes 500 MB of database, 1 GB of file storage with a 50 MB upload limit per file, and 2 active projects. Free projects pause after 1 week of inactivity; the Pro plan starts at $25 a month and does not pause. Chess data is small: a game is a few kilobytes of PGN, so the free plan covers a single user for years.

## Architecture

```mermaid
flowchart TB
  subgraph Browser["Your browser"]
    App["React app<br/>Board, move tree, trainer<br/>Query cache, FSRS scheduler"]
    Engine["Engine worker<br/>Stockfish 19 WebAssembly<br/>UCI over postMessage"]
    Cache["Local cache<br/>Engine files, page images<br/>Offline review queue"]
    App <--> Engine
    Engine <--> Cache
  end
  Vercel["Vercel<br/>Static bundle on the CDN<br/>Isolation headers"] -- app bundle --> Browser
  Browser <-- rows, sign-in, scans --> Supabase["Supabase<br/>Auth, Postgres with RLS<br/>Private storage for scans"]
  Browser <-- PGN, evaluations --> External["External APIs<br/>Chess.com and Lichess games<br/>chess-api.com as fallback"]
```

Vercel only delivers files and Supabase only stores rows, so neither limits speed: moves, engine analysis and review scheduling all run on your machine. Reads are cached in the browser and writes are applied optimistically, which keeps drilling instant on a slow connection.

The engine is loaded on first use, not with the app, so the initial bundle stays small. Scaling to more users needs no redesign: static files scale on the CDN, each user brings their own engine, and row-level security already separates their data.

## Roadmap

Five milestones, each deployed to Vercel and usable on its own. Each row becomes a GitHub milestone; its scope items become issues cut as thin vertical slices.

| Milestone | Scope | Done when |
| --- | --- | --- |
| M0 Foundation | Repository, Vite + React + shadcn/ui, Supabase auth and row-level security, Vercel deploy with isolation headers, `<Board>` wrapper, engine worker with build selection | You log in on the deployed URL, move pieces, and see a live evaluation |
| M1 Game analysis | PGN paste and file import, game library, viewer with variations, evaluation bar and graph, full-game review | The sample game imports and shows its mistakes move by move |
| M2 Repertoire | Repertoires per colour, tree editor, PGN import and export, learn and drill modes, FSRS cards, due queue | A White and a Black repertoire exist and today’s due moves can be drilled |
| M3 Book course | Page-image upload, import studio with FEN proposal and verification, lesson mode, test mode with scoring, chapters 1–3 imported | Chapter 1 can be studied and its test scored inside the app |
| M4 Training loop | Dashboard, mistakes to cards, repertoire check on imported games, DWZ history, installable offline app | One screen shows what to train today across all three pillars |

M1 comes before the repertoire because it proves the board, the PGN tree and the engine, which both later pillars reuse. The remaining 21 chapters are imported during M4 and after, each ahead of its study week.

Quality gates on every pull request: TypeScript strict mode, unit tests for PGN and tree logic, end-to-end tests for the import and drill flows, and a bundle-size check that keeps the engine out of the initial load.

## Risks and open questions

### Licensing of chessground, chessops and Stockfish

All three are GPL-3.0. The [chessground README](https://github.com/lichess-org/chessground) states that a website combining it must release its source under the GPL. The [stockfish package](https://unpkg.com/stockfish@19.0.1/README.md) declares the engine code GPL v3. For a personal, open-source project this costs nothing: the repository is published under GPL-3.0.

If the app should ever be closed-source or commercial, the board and logic layer would switch to react-chessboard (MIT) with chess.js (BSD-2-Clause), which the `<Board>` wrapper keeps cheap. Whether an engine running as a separate worker file obliges the rest of the app is a legal question. This section is a technical reading of the licences, not legal advice; a binding answer needs a lawyer.

### Copyright of the book

The book’s imprint reserves all rights and forbids storing it in a retrieval system without the publisher’s permission. The plan therefore keeps scans and digitised exercises in private storage, readable only by your account, and never ships book content in the public repository or to other users. Whether private digitisation of an owned copy is covered is a legal question for a lawyer, not settled here.

Update: the scans are not stored at all. Each chapter is digitised locally into a chapter file (positions, moves, points, and notes written in our own words) and imported; see `docs/chapter-file.md`. The imported course is readable by every invited account, on the owner's understanding that the people invited own the book themselves. Whether that sharing is covered, or needs the publisher's permission, is likewise a legal question that this document does not settle.

### Technical risks

| Risk | Effect | Mitigation |
| --- | --- | --- |
| Diagram recognition errors | A wrong FEN makes an exercise unsolvable | Legality check, side-by-side verification, `verified` flag; unverified positions never enter the queue |
| Cross-origin isolation headers | They block third-party embeds and images without CORS headers | Self-host fonts and piece sets; fall back to the single-threaded engine when isolation is off |
| 94 MB engine download | Slow or costly on mobile data | Opt-in only, never the default |
| Supabase free project pauses after 1 week idle | App unreachable until resumed | Daily use avoids it; Pro plan removes it |
| Checking written variations against a solution | Scoring partial answers is hard to automate | Compare the main line automatically and let you self-award the remaining points, as the book does on paper |

### Decisions

| Topic | Decision |
| --- | --- |
| Licence | Public repository under GPL-3.0 |
| Repository name | `rochade` |
| Users and sign-in | A small invited circle. Supabase email and password, public sign-up switched off; accounts are created by invitation. Book courses are shared among all accounts, everything else is per account |
| Languages | German and English, switchable in settings |
| Devices | Desktop and phone. Below 1024 px the board takes the width and the side panel moves beneath it; the navigation folds into a menu below 768 px |
| Game import | PGN paste and file upload in M1. Fetching recent games by Chess.com or Lichess username is a later feature |

### Where the Supabase values go

| Value | Where | Notes |
| --- | --- | --- |
| Project URL | `.env.local` as `VITE_SUPABASE_URL`, and Vercel environment variables | Public by design |
| Publishable (anon) key | `.env.local` as `VITE_SUPABASE_PUBLISHABLE_KEY`, and Vercel environment variables | Public by design; row-level security protects the data |
| Database password and Postgres connection string | Typed into the Supabase CLI prompt when linking the project | Needed only for migrations; never in a `VITE_` variable, the repository or a chat |
| Service-role key | Not used by the app | Bypasses row-level security; never in the browser |

`.env.local` is listed in `.gitignore`, and the repository ships a `.env.example` with empty values.

## Sources

Pages opened on 20 December 2026. The book findings come from reading the PDF itself.

- [stockfish npm package README, v19.0.1](https://unpkg.com/stockfish@19.0.1/README.md): builds, sizes, isolation headers, licence
- [lichess-org/chessground](https://github.com/lichess-org/chessground): features, size, licence
- [Clariity/react-chessboard](https://github.com/Clariity/react-chessboard): features, licence
- [niklasf/chessops](https://github.com/niklasf/chessops), [jhlywa/chess.js](https://github.com/jhlywa/chess.js), [mliebelt/pgn-parser](https://github.com/mliebelt/pgn-parser): scope and licences
- [chess-api.com](https://chess-api.com/): hosted Stockfish limits
- [Lichess API specification](https://raw.githubusercontent.com/lichess-org/api/master/doc/specs/lichess-api.yaml): game export, request rules
- [Chess.com Published-Data API](https://www.chess.com/news/view/published-data-api): monthly PGN archives
- [emilkowalski/skills](https://github.com/emilkowalski/skills) and its [pick-ui-library skill](https://raw.githubusercontent.com/emilkowalski/skills/main/skills/pick-ui-library/SKILL.md)
- [shadcn/ui installation](https://ui.shadcn.com/docs/installation) and [Base UI default announcement](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default)
- [Base UI](https://base-ui.com/): scope, licence
- [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs): scheduler, licence
- [Supabase pricing](https://supabase.com/pricing) and [Vercel pricing](https://vercel.com/pricing)
- [Vercel project configuration](https://vercel.com/docs/project-configuration/vercel-json): custom response headers

Not verified: lichess.org/api and its cloud-evaluation page refused automated access. The cm-chessboard repository was seen only in search results. Bundle-size comparisons between boards come from a third party.
