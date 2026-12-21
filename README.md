# Rochade

A personal chess training app with one goal: reaching DWZ 1800. It combines three things in one daily training queue:

- **Repertoire** – build opening repertoires for White and Black and drill them with spaced repetition.
- **Game analysis** – import PGN and review games with Stockfish running in the browser.
- **Book course** – work through a training book chapter by chapter, with exercises and scoring.

The full plan, including stack decisions, data model and roadmap, is in [docs/proposal.md](docs/proposal.md).

## Status

Game analysis, the repertoire trainer and the book course are built and work on desktop and phone. What comes next is tracked in the GitHub milestones.

## Stack

React 19, TypeScript and Vite · TanStack Router and Query · shadcn/ui on Base UI with Tailwind · Supabase (Postgres, auth) · Vercel.

## Getting started

```sh
pnpm install
cp .env.example .env.local   # then fill in the two Supabase values
pnpm dev
```

| Script | Does |
| --- | --- |
| `pnpm dev` | Start the dev server |
| `pnpm build` | Production build, then type check |
| `pnpm test` | Unit tests |
| `pnpm e2e` | End-to-end tests in a browser (see below) |
| `pnpm lint` | Lint |
| `pnpm check-bundle` | After a build: check the size of the first load against its budget |
| `pnpm check-chapter <file>` | Check a [chapter file](docs/chapter-file.md) before importing it |

## End-to-end tests

`pnpm e2e` builds the app into `dist-e2e`, serves it on port 4183 and drives it in a headless Chromium. Before the first run, download the browser with `pnpm exec playwright install chromium`.

The tests need no Supabase project and no account. The build is pointed at an address where nothing listens, and `e2e/fake-supabase.ts` answers the app's requests from tables in memory; each test starts signed in as a made-up user and seeds the rows it needs. A request the stand-in cannot answer fails the test. The chess engine is kept from loading, because several of them at once slow every other test down; a test that needs it says `test.use({ engine: true })`. The stand-in knows nothing of row-level security, so who may see what is not covered by these tests.

A test file is named `*.e2e.ts` and imports `test` from `e2e/test.ts`. Every test runs twice: in a desktop window and in one 360 px wide. A failed test leaves a trace in `test-results`; open it with `pnpm exec playwright show-trace <file>`.

## Engine builds

The app ships the two lite Stockfish 19 builds (about 2 MB each) and picks one per browser; the Settings page lets each person override that. The full build (about 94 MB) is left out by default, because not every host accepts a file that large. To offer it, build with `ROCHADE_FULL_ENGINE=1 pnpm build`; the Settings page then lists it, and a browser downloads it only when someone chooses it.

## Installed app and offline use

The app can be installed from the browser (Chrome and Edge: the install icon in the address bar; iPhone and iPad: Share > Add to Home Screen). A service worker, written by `scripts/build-sw.mjs` at the end of every build, keeps the app's own files and the two lite engine builds, so the app opens and analyses without a connection.

Training works offline too. Each time Training or Today is opened with a connection, the cards due within the next 14 days are copied to the browser. Without a connection the due cards come from that copy; every review goes into an outbox in the browser and is sent when the connection is back, each one exactly once. Everything else still needs a connection: games, repertoires and the book are loaded from Supabase.

- A page load asks the network first, so a new deploy shows on the next reload. The new service worker itself takes over once every tab of the app has been closed.
- The service worker is only registered in a production build, never by `pnpm dev`.
- To switch it off for everyone, deploy an `sw.js` whose `activate` handler calls `self.registration.unregister()`.

## Supabase setup

1. Put the project URL and publishable (anon) key into `.env.local`. The database password and service-role key never go into this repository or a `VITE_` variable.
2. Apply the migrations in `supabase/migrations` (`supabase link`, then `supabase db push`).
3. Under Authentication, switch off public sign-up and create your user. Further people get an account by invitation (Authentication > Users > Invite user); every signed-in account can read the imported book courses, and keeps its own games, repertoires, test results and review cards.
4. For password-reset emails, enter your SMTP provider under Authentication > SMTP settings, and add `<app URL>/reset-password` to the allowed redirect URLs.

## Deploying to Vercel

1. In Vercel, add a new project and import this repository. The framework preset is Vite; the build command (`pnpm build`) and output folder (`dist`) are detected.
2. Under Settings > Environment Variables, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for Production (and Preview, if previews should work). The names must start with `VITE_`, or the build ignores them. Both values are public by design, so if Vercel warns that a public prefix exposes the value, set the variable's type to Config. Never give the secret (service-role) key a `VITE_` name. After changing a variable, redeploy: the values are read at build time.
3. Deploy. `vercel.json` sends every path to the app and sets the two cross-origin isolation headers the multi-threaded engine needs.
4. In Supabase under Authentication > URL Configuration, set the deployed address as Site URL and add `<address>/reset-password` to the redirect URLs.
5. Check on the deployed address: sign in, open Settings, and see "Several threads are possible on this page".

Leave `ROCHADE_FULL_ENGINE` unset on Vercel unless you have checked that your plan accepts a single static file of about 94 MB.

## Adding an OAuth sign-in

Sign-in methods are configuration. Enable the provider in Supabase under Authentication > Providers, then list it in `VITE_AUTH_OAUTH_PROVIDERS` (for example `github`). The login page shows a button for it; profiles and row-level security work the same for every method. Supported names are in `src/features/auth/auth-methods.ts`.

## Project layout

```
src/routes/         pages; everything under _app/ requires a session
src/features/       feature code, one folder per feature (auth, board, engine, analysis)
scripts/            build helpers: copy-engine.mjs, build-sw.mjs, and the checks for chapters and bundle size
src/components/ui/  shadcn/ui components
src/i18n/           German and English strings
supabase/migrations database schema
```

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE).
