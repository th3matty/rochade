# Rochade

A personal chess training app with one goal: reaching DWZ 1800. It combines three things in one daily training queue:

- **Repertoire** – build opening repertoires for White and Black and drill them with spaced repetition.
- **Game analysis** – import PGN and review games with Stockfish running in the browser.
- **Book course** – work through a training book chapter by chapter, with exercises and scoring.

The full plan, including stack decisions, data model and roadmap, is in [docs/proposal.md](docs/proposal.md).

## Status

Foundation: sign-in with password reset, German and English, and an analysis page with a board and a live Stockfish evaluation. The three features above are not built yet; progress is tracked in the GitHub milestones.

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
| `pnpm lint` | Lint |
| `pnpm check-bundle` | After a build: check the size of the first load against its budget |
| `pnpm check-chapter <file>` | Check a [chapter file](docs/chapter-file.md) before importing it |

## Engine builds

The app ships the two lite Stockfish 19 builds (about 2 MB each) and picks one per browser; the Settings page lets each person override that. The full build (about 94 MB) is left out by default, because not every host accepts a file that large. To offer it, build with `ROCHADE_FULL_ENGINE=1 pnpm build`; the Settings page then lists it, and a browser downloads it only when someone chooses it.

## Supabase setup

1. Put the project URL and publishable (anon) key into `.env.local`. The database password and service-role key never go into this repository or a `VITE_` variable.
2. Apply the migrations in `supabase/migrations` (`supabase link`, then `supabase db push`).
3. Under Authentication, switch off public sign-up and create your user. Further people get an account by invitation (Authentication > Users > Invite user); every signed-in account can read the imported book courses, and keeps its own games, repertoires, test results and review cards.
4. For password-reset emails, enter your SMTP provider under Authentication > SMTP settings, and add `<app URL>/reset-password` to the allowed redirect URLs.

## Adding an OAuth sign-in

Sign-in methods are configuration. Enable the provider in Supabase under Authentication > Providers, then list it in `VITE_AUTH_OAUTH_PROVIDERS` (for example `github`). The login page shows a button for it; profiles and row-level security work the same for every method. Supported names are in `src/features/auth/auth-methods.ts`.

## Project layout

```
src/routes/         pages; everything under _app/ requires a session
src/features/       feature code, one folder per feature (auth, board, engine, analysis)
scripts/            build helpers; copy-engine.mjs puts the Stockfish files into public/engine
src/components/ui/  shadcn/ui components
src/i18n/           German and English strings
supabase/migrations database schema
```

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE).
