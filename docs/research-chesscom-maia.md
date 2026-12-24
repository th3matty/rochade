# Research: Chess.com game import and Maia

Facts gathered on 24 December 2026 from official documentation, live API responses, source repositories, papers and licence files. Statements marked **Assessment** are my own reading, not a source's. Live tests used the public accounts `hikaru`, `erik` and (Lichess) `DrNykterstein`, with the User-Agent `chess-research-script/0.1`. Licence and terms sections are not legal advice.

## Summary

1. All finished Chess.com games of a player are available **without login** from the Published-Data API: one request for the list of months, one per month. Login is not needed for "all my games".
2. A browser can call the API directly from another origin (`access-control-allow-origin: *`, verified in Chromium). It cannot set its own `User-Agent` or send `If-None-Match` itself; the browser's HTTP cache does the revalidation.
3. Chess.com has an OAuth 2.0 server with a `chess.games:read` scope, but clients are created only after a reviewed application, and the scoped API documentation is shared only during onboarding. The public JSON carries per-game `accuracies`, not per-move Game Review results.
4. Chess.com's User Agreement restricts data mining, downloading and commercial use of game records "except as expressly permitted by us"; the Published-Data API is the permitted route. No separate API licence text exists.
5. Volume is small: 16,377 games over 233 months measured 49 MB of JSON uncompressed, 11 MB compressed on the wire (about 3 kB per game uncompressed).
6. Three Maia generations exist: Maia-1 (2020, nine lc0 weight files, GPL-3.0), Maia-2 (2024, one model, MIT, code and weights), Maia-3 (2026, transformer, AGPL-3.0, code and weights). All predict human moves for a given Lichess rating.
7. maiachess.com runs **Maia-3 in the browser** with `onnxruntime-web` (WebAssembly) from a 45.7 MB ONNX file, next to Stockfish 19 WASM. Its frontend is GPL-3.0 and open.
8. The platform's reusable ideas: blunder meter (Maia probability mass on moves Stockfish rates as blunders), "tempting" wrong moves, findability of the best move across rating levels, "excellent" = good but unlikely move, learn-from-mistakes, opening drills against Maia.
9. Lichess marks inaccuracy / mistake / blunder at 0.1 / 0.2 / 0.3 loss on a −1…+1 winning-chances scale (5 / 10 / 15 percentage points of win%). Chess.com uses expected-points loss 0.05 / 0.10 / 0.20. The app uses 0.05 / 0.10 / 0.15 on a 0–1 scale: the same thresholds as Lichess on a slightly steeper curve, and a lower blunder threshold than Chess.com.
10. No authoritative mapping from Chess.com or DWZ ratings to the Lichess scale exists; only community survey data.

## A. Chess.com

### A1. Published-Data API endpoints and game object

Documented in the [Published-Data API article](https://www.chess.com/news/view/published-data-api) (page shows "Updated: Apr 22, 2026" and "Last reviewed and updated: 2022-05-10").

| Purpose | Endpoint |
| --- | --- |
| List of monthly archives | `GET https://api.chess.com/pub/player/{username}/games/archives` |
| One month, JSON | `GET https://api.chess.com/pub/player/{username}/games/{YYYY}/{MM}` |
| One month, PGN | `GET https://api.chess.com/pub/player/{username}/games/{YYYY}/{MM}/pgn` |

- The archives endpoint returns `{"archives": [url, …]}`, month URLs in ascending order ([docs](https://www.chess.com/news/view/published-data-api)). Live: `hikaru` has 156 entries, from `…/games/2014/01` to `…/games/2026/12`. Months without games are not listed (erik: 234 entries over 19.5 years).
- The month endpoint returns `{"games": […]}`, described as "Live and Daily Chess games that a player has finished" ([docs](https://www.chess.com/news/view/published-data-api)). Live: games are in ascending `end_time` order.
- The PGN endpoint returns a multi-game PGN. Live response headers: `content-type: application/vnd.chess-pgn; charset=utf-8; charset=utf-8`, `content-disposition: attachment; filename="ChessCom_hikaru_202004.pgn"`. (The docs say `application/x-chess-pgn`; the live value differs.)
- Usernames must be lower case in the URL ([Chess.com OAuth guide, "Usernames"](https://chesscom.notion.site/Getting-started-with-Chess-com-OAuth-2-0-Server-5958e57c8c934a3aa7abda2d670969e8)).
- Unknown user: HTTP 404 with `{"code":0,"message":"User \"…\" not found."}`. A month with no games (tested: a future month): HTTP 200 with `{"games":[]}` (live).

Fields of a game object, counted over two real months (`hikaru` 2026/12, 670 games; 2020/04, 1,276 games):

| Field | Present | Content |
| --- | --- | --- |
| `url` | always | Game page, e.g. `https://www.chess.com/game/live/188463846084` |
| `uuid` | always | Game UUID |
| `pgn` | always (in these samples) | Full PGN with headers and `[%clk]` comments |
| `time_control` | always | PGN-style, e.g. `"300"`, `"180+2"` |
| `time_class` | always | `bullet`, `blitz`, `rapid` seen; `daily` exists per docs |
| `rules` | always | `chess`, `chess960`, `crazyhouse`, `threecheck`, `oddschess` seen |
| `rated` | always | boolean |
| `end_time` | always | Unix seconds (`start_time` only for daily games, per docs) |
| `fen` | always | Final position |
| `initial_setup` | always | Start FEN |
| `tcn` | always | Chess.com's compact move encoding; not described in the docs |
| `white`, `black` | always | `username`, `rating`, `result`, `@id`, `uuid` |
| `eco` | 670/670 and 1,251/1,276 | A URL to the opening page, not an ECO code; the code is in the PGN header `ECO` |
| `accuracies` | 670/670 and 1,202/1,276 | `{white, black}` floats; docs: "player's accuracies, if they were previously calculated" |
| `tournament`, `match` | optional | URLs |

`result` codes are listed in the [docs](https://www.chess.com/news/view/published-data-api) (`win`, `checkmated`, `agreed`, `repetition`, `timeout`, `resigned`, `stalemate`, `lose`, `insufficient`, `50move`, `abandoned`, `timevsinsufficient`, and variant codes). Live I also saw `aborted`, which the docs' table does not list.

There is no per-move evaluation, no move classification and no Game Review data in the object; `accuracies` is the only analysis output.

Trimmed real example (`GET /pub/player/hikaru/games/2026/12`):

```json
{
  "url": "https://www.chess.com/game/live/188463846084",
  "pgn": "…see below…",
  "time_control": "300",
  "end_time": 1796141297,
  "rated": true,
  "accuracies": { "white": 88.38, "black": 82.66 },
  "tcn": "kA2UlB92bsZRmC5Zfm0K…",
  "uuid": "43735ca7-eda0-11f1-85e4-2495a101000f",
  "initial_setup": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
  "fen": "8/8/8/2pKp3/1kP1N3/8/8/8 b - - 2 57",
  "time_class": "blitz",
  "rules": "chess",
  "white": { "rating": 3440, "result": "win", "@id": "https://api.chess.com/pub/player/hikaru", "username": "Hikaru", "uuid": "6f4deb88-…" },
  "black": { "rating": 2730, "result": "resigned", "@id": "https://api.chess.com/pub/player/petrgnojek", "username": "petrgnojek", "uuid": "f50a67f8-…" },
  "eco": "https://www.chess.com/openings/Modern-Defense-Averbakh-Variation-4...Nd7-5.Be2-e5",
  "tournament": "https://api.chess.com/pub/tournament/titled-tuesday-blitz-december-01-2026-31245474"
}
```

PGN of the same game (headers complete, moves cut):

```
[Event "Live Chess"]
[Site "Chess.com"]
[Date "2026.12.01"]
[Round "-"]
[White "Hikaru"]
[Black "petrgnojek"]
[Result "1-0"]
[Tournament "https://www.chess.com/tournament/live/redirect-to/31245474"]
[CurrentPosition "8/8/8/2pKp3/1kP1N3/8/8/8 b - - 2 57"]
[Timezone "UTC"]
[ECO "A41"]
[ECOUrl "https://www.chess.com/openings/Modern-Defense-Averbakh-Variation-4...Nd7-5.Be2-e5"]
[UTCDate "2026.12.01"]
[UTCTime "16:00:00"]
[WhiteElo "3440"]
[BlackElo "2730"]
[TimeControl "300"]
[Termination "Hikaru won by resignation"]
[StartTime "16:00:00"]
[EndDate "2026.12.01"]
[EndTime "16:08:17"]
[Link "https://www.chess.com/game/live/43735ca7-eda0-11f1-85e4-2495a101000f"]

1. c4 {[%clk 0:04:53.6]} 1... g6 {[%clk 0:04:58.4]} 2. d4 {[%clk 0:04:50.7]} 2... Bg7 {[%clk 0:04:57.7]} …
```

### A2. Calling it from a browser (CORS, User-Agent)

Live response headers (curl, `Origin: https://example.org`):

- `GET …/games/archives` → `200`, `access-control-allow-origin: *`.
- `OPTIONS` preflight → `200`, `access-control-allow-origin: *`, `access-control-allow-methods: GET, OPTIONS`, `access-control-allow-headers: Origin`, `access-control-max-age: 86400`.
- No `access-control-expose-headers` header was returned.
- The docs also offer JSONP through a `callback` query parameter ([docs](https://www.chess.com/news/view/published-data-api)); the docs do not mention CORS.

Verified in a real browser (Chromium 161 via Playwright, page at `https://example.org`, normal Chrome User-Agent string):

| `fetch` call | Result |
| --- | --- |
| archives, month JSON, month PGN, no extra headers | 200, body readable |
| `cache: 'no-cache'` | 200; the browser itself added `If-None-Match` and `If-Modified-Since` from its cache |
| `headers: {'If-None-Match': …}` or `{'If-Modified-Since': …}` set by the script | "Failed to fetch": the preflight allows only `Origin` |
| `headers: {'User-Agent': 'example-app/0.1'}` | 200, but the request on the wire still carried the browser's own User-Agent; the custom value was not sent |
| Reading response headers from script | `content-type`, `last-modified`, `cache-control` readable; `etag` returned `null` (not exposed) |

User-Agent, sources and observations:

- Docs: "If you supply a recognizable user-agent that contains contact information, then if we must block you application we will attempt to contact you" ([docs](https://www.chess.com/news/view/published-data-api)).
- Chess.com announcement of 20 June 2023: "all processes accessing the Public API will require a recognizable user-agent that contains contact information for the developer. The user-agent should include a contact email and/or your chess.com username … Processes without a user-agent with contact information will return a 403 Forbidden response" ([announcement](https://www.chess.com/announcements/view/breaking-change-user-agent-contact-info-required)).
- Live with curl, same URL: no `User-Agent` → 403 (Cloudflare "Attention Required" page); curl's default UA → 403; `chess-research-script/0.1` (no contact details) → 200; `Mozilla/5.0` → 200; full Chrome, Firefox or Safari UA strings sent from curl → 403.
- Live in Chromium: normal Chrome UA → 200; Playwright's default `HeadlessChrome` UA → fetch failed.
- **Assessment:** a bot-protection layer sits in front of the API (the OAuth guide says so: "Chess.com sits behind a bot-protection layer", [guide §3](https://chesscom.notion.site/Getting-started-with-Chess-com-OAuth-2-0-Server-5958e57c8c934a3aa7abda2d670969e8)). Real browsers pass; a browser-looking UA from a non-browser client does not. A browser app cannot add contact details to its User-Agent, so the 2023 rule can only be met literally by a server-side caller (for example a Supabase Edge Function). The 403-without-contact rule was not enforced for the generic UA I used.

### A3. Rate limits, caching, freshness, incremental fetch

Documented ([docs](https://www.chess.com/news/view/published-data-api)):

- "Your serial access rate is unlimited. If you always wait to receive the response to your previous request before making your next request, then you should never encounter rate limiting."
- Parallel requests "may be blocked"; "You should be prepared to accept a '429 Too Many Requests' response … for any non-serial request that you make."
- "In some cases, if we detect abnormal or suspicious activity, we may block your application entirely."
- "Each response has 'ETag' and 'Last-Modified' headers"; a matching conditional request gets `304 Not Modified`.
- Requests more frequent than `Cache-Control: max-age` may be answered by the CDN from cache.
- Refresh interval: the page says both "refresh at most once every 12 hours" and "at most once every 24 hours, if not noted otherwise". The two statements conflict on the page itself.

Live:

| Endpoint | `cache-control` | Other |
| --- | --- | --- |
| archives list | `public, max-age=60` | `etag: W/"…"`, `last-modified: Sunday, 20-Dec-2026 19:15:04 GMT+0000` |
| month JSON (current and old) | `public, max-age=5` | weak `etag`, `last-modified` in the same non-standard date format |
| month PGN | `public, max-age=5` | weak `etag`, `last-modified` |

- `If-None-Match` with the returned ETag → `304` (curl; archives and month JSON; with and without `Origin`; with gzip or brotli).
- The ETag was the same for identity, gzip and brotli encodings.
- Compression: gzip and brotli are served on request.
- Freshness of the current month, observed: for `hikaru` 2026/12 the `last-modified` and ETag changed between two fetches 31 minutes apart (10:35:35 → 11:06:04 UTC), although the newest game in the body had ended the previous evening. So this archive was regenerated within the hour, not once per 12–24 hours. A CDN copy with `age: 1464` (24 minutes) was served despite `max-age=5`.
- Old months: `last-modified` of `hikaru` 2020/04 was the current day, and of `erik` 2023/01 four days earlier. `Last-Modified` is therefore the time the response was regenerated, not the time of the last game.
- How quickly a just-finished game appears in the current month: not measured (needs a test account playing a game).

Incremental fetching, from the facts above:

- The archives list shows whether a new month exists. Only the last listed month can still gain games, except that a daily game is filed under the month it finished (docs: games "that a player has finished").
- A conditional request for a month costs one round trip and no body when nothing changed (304).
- In a browser the conditional headers cannot be set by script (A2); `fetch(url, {cache: 'no-cache'})` makes the browser revalidate with its cached ETag. Whether Chromium then received a 304 or a full 200 from the server was not established: Playwright reported status 200 for those responses.
- Each game has a stable `uuid` and `url` for de-duplication.

### A4. Login / OAuth

What exists:

- Chess.com runs an OAuth 2.0 / OpenID Connect server. Issuer `https://oauth.chess.com`; Authorization Code flow with PKCE; public clients supported (for "single-page app, mobile or desktop app") ([OAuth guide](https://chesscom.notion.site/Getting-started-with-Chess-com-OAuth-2-0-Server-5958e57c8c934a3aa7abda2d670969e8)).
- Scopes in the live [discovery document](https://oauth.chess.com/.well-known/openid-configuration): `openid`, `profile`, `email`, `chess.games:read`, `chess.games:play`, `chess.puzzles:read`, `chess.stats:read`, `chess.friends:read`.
- `chess.games:read`: "Read access to the user's games through APIs that require it." ([guide §5](https://chesscom.notion.site/Getting-started-with-Chess-com-OAuth-2-0-Server-5958e57c8c934a3aa7abda2d670969e8)).
- Access token lifetime 24 hours; refresh token 1 month, rotating ([guide](https://chesscom.notion.site/Getting-started-with-Chess-com-OAuth-2-0-Server-5958e57c8c934a3aa7abda2d670969e8)).
- "Can I get tokens with a username and password? No. Third-party apps must use the Authorization Code flow." ([guide, FAQ](https://chesscom.notion.site/Getting-started-with-Chess-com-OAuth-2-0-Server-5958e57c8c934a3aa7abda2d670969e8)).

Who gets access:

- "Fill in the request access form. Once we review and approve your request, we will create an OAuth client and send you its client_id" ([guide §1](https://chesscom.notion.site/Getting-started-with-Chess-com-OAuth-2-0-Server-5958e57c8c934a3aa7abda2d670969e8)). The form asks for application name and logo, Terms of Service and Privacy Policy URLs, client type, exact redirect URIs, and the scopes needed with their purpose.
- The application form is linked from the Developer Community announcement: "please apply for OAuth access / Chess.com login here: https://forms.gle/RwGLuZkwDysCj2GV7" ([announcement, 24 Apr 2023](https://www.chess.com/announcements/view/chess-com-oauth-login-application)).
- Chess.com's blog frames it as "if you are looking to set up a connected board or Chess.com login, apply for OAuth access … We recommend first reviewing Public API before applying." ([blog, 16 Jan 2024](https://www.chess.com/blog/CHESScom/chess-com-oauth-login-connected-board-application)).
- Approval criteria and waiting time are not published.

What login adds:

- "Scoped APIs. Some Chess.com APIs require an access token with a specific scope. Which APIs are available to your application depends on the scopes enabled for your client; we will share the relevant API documentation with you during onboarding." ([guide §10](https://chesscom.notion.site/Getting-started-with-Chess-com-OAuth-2-0-Server-5958e57c8c934a3aa7abda2d670969e8)). The scoped games API is therefore not publicly documented. Whether it returns Game Review results (move classifications, per-move evaluations) is **not verified**.
- The same guide states that the Published-Data API "(player profiles, stats, game archives, clubs, tournaments, daily puzzle, and more) doesn't require authentication."
- The Published-Data API defines its content as "information available to people who are not logged in" and "excludes private information that is restricted to the logged in user" ([docs](https://www.chess.com/news/view/published-data-api)). The docs name game chat and conditional moves as examples of private data. Whether any finished game can be hidden from the public archive is **not verified**.

Scraping and session cookies, [User Agreement](https://www.chess.com/legal/user-agreement) ("Last updated: March 25, 2026"):

- §2(B): "You agree not to access the Service by any means other than through the interface that is provided by Chess.com for use in accessing the Service."
- §4(C) prohibits use of "any robot, spider, site search/retrieval application, or other manual or automatic device" to retrieve or index the Services, and to "duplicate, decompile, reverse engineer, disassemble or decode the Services".
- §1(B): "You are responsible for maintaining the confidentiality of your password and Account information." The agreement has no clause that names session cookies or tokens.
- §7(C) keeps claims about "the access or retrieval of data through the Services using an automated process such as scraping" outside arbitration.
- **Assessment:** reusing a logged-in session cookie to call the website's internal endpoints is access by means other than the provided interface and falls under §2(B) and §4(C). The documented routes are the Published-Data API and OAuth.

**Is login needed for "all my games"? No.** The public archives contain all finished live and daily games of an account, with PGN, clocks, ratings and accuracies. Login (OAuth, after approval) is needed only for the undocumented scoped APIs.

### A5. Terms for the data

- The [Published-Data API article](https://www.chess.com/news/view/published-data-api) contains no licence or terms section for the data. It asks to respect Chess.com's IP ("board color palettes, piece designs, sound effects") and to write to legal@chess.com when unsure. Its only attribution rule concerns the daily puzzle (a visible text link to Chess.com).
- [User Agreement §2(C)](https://www.chess.com/legal/user-agreement): "This record of your UGA [user game activity] is publicly available and can be accessed, used, and monetized by anyone for any number of purposes".
- [User Agreement §2(D)](https://www.chess.com/legal/user-agreement): the licence to use UGA "does not include any right to: (a) sell, resell or use it commercially; (b) hide, delete, modify or otherwise make any derivative uses of the UGA …; (c) use any data mining, robots or similar data gathering or extraction methods; (d) download (other than page caching) any portion of the UGA; except as expressly permitted by us; and (f) use the UGA other than for their intended purposes."
- [User Agreement §4(D)](https://www.chess.com/legal/user-agreement), "Artificial Intelligence Restrictions": "You may not use automated or artificial intelligence (AI) tools to access, scan, scrape, data mine, copy, or use the materials or content in the Services; for the purpose of developing training, or improving an AI model, machine-learning system, dataset, or competitive product or service. This includes … develop or enhance chess engines, training models, educational tools, or game databases".
- [User Agreement §2(B)](https://www.chess.com/legal/user-agreement): the general licence is "for your personal, noncommercial use only".
- §2(C) and §2(D) contradict each other on the face of the text ("monetized by anyone" versus no commercial use).
- **Assessment:** a personal, non-commercial app in which a user imports their own games through the Published-Data API uses a route Chess.com provides ("expressly permitted"). Points to keep in view: no commercial use of the game records; no training of models on Chess.com content; no Chess.com branding or piece and board designs. A binding reading of these clauses has to come from Chess.com (legal@chess.com) or a lawyer.

### A6. Volume (measured)

| Account | Scope | Games | JSON uncompressed | On the wire (compressed) |
| --- | --- | --- | --- | --- |
| `hikaru` | month 2026/12 (to 23 Dec) | 670 | 2.81 MB | 0.60 MB |
| `hikaru` | month 2020/04 | 1,276 | 5.05 MB (PGN endpoint: 3.74 MB) | 1.07 MB |
| `erik` | 233 of 234 listed months, 2007/07–2026/11 | 16,377 | 49.4 MB | 11.1 MB |

- `erik` per month: median 59 games and 159 kB uncompressed; maximum 486 games and 1.68 MB.
- Per game: about 3.0 kB uncompressed and 0.68 kB compressed (`erik`); average `pgn` field length 3.1 kB (`hikaru`, blitz and bullet with clock comments).
- The 233 requests were made serially; all returned 200, none 429.
- **Assessment:** a club player with 5,000 games has roughly 15 MB of JSON, 3–4 MB over the wire, in at most a few hundred requests.

### A7. Lichess export, differences only

Source: [Lichess API spec, `apiGamesUser`](https://github.com/lichess-org/api/blob/master/doc/specs/tags/games/api-games-user-username.yaml) and [general rules](https://raw.githubusercontent.com/lichess-org/api/master/doc/specs/lichess-api.yaml).

- One endpoint for everything: `GET https://lichess.org/api/games/user/{username}`, streamed, newest first; no monthly files.
- Format by `Accept` header: PGN or `application/x-ndjson` (one JSON object per line).
- Incremental by parameter: `since` and `until` (millisecond timestamps), `max`, plus filters `perfType`, `rated`, `color`, `analysed`, `vs`.
- Analysis included when it exists: `evals=true` gives `[%eval]` comments in PGN or an `analysis` array in JSON; `accuracy=true` gives accuracy per player (JSON only); `clocks=true`, `opening=true`. Live JSON showed per-ply `eval`, and for flagged moves `best`, `variation` and `judgment: {name: "Blunder", comment: "Blunder. Nxc6+ was best."}`, plus per-player counts `inaccuracy`, `mistake`, `blunder`, `acpl`, `accuracy`.
- Throttled stream: 25 games/s anonymous, 30 with OAuth, 60 for one's own games with OAuth.
- Rules: "Only make one request at a time"; on 429 wait a minute.
- CORS, live: `access-control-allow-origin: *`, `access-control-allow-headers: Origin, Authorization, If-Modified-Since, Cache-Control, Content-Type`. A cross-origin `fetch` from Chromium returned 200 with NDJSON.
- Lichess also asks for a descriptive `User-Agent` ("Requests missing an appropriate `User-Agent` header may be rejected or rate limited").

### A8. Lichess export in more depth (added 24 December 2026)

Sources: [API spec, general rules](https://raw.githubusercontent.com/lichess-org/api/master/doc/specs/lichess-api.yaml), [API spec, `apiGamesUser`](https://github.com/lichess-org/api/blob/master/doc/specs/tags/games/api-games-user-username.yaml), [api-demo README](https://github.com/lichess-org/api-demo/blob/master/example/README.md), [lila PR 21283](https://github.com/lichess-org/lila/pull/21283), and live requests with the public accounts `DrNykterstein` and `thibault`.

- **No login needed.** The export is documented for anonymous requests (25 games per second). A live anonymous request for 100 games returned 200 in 4.5 s.
- **One request does what Chess.com needs several for.** `max=50` limits the number, `perfType=rapid,classical,correspondence` filters on the server, `since=<ms>` returns only games after a moment, newest first. Lichess speeds are `ultraBullet`, `bullet`, `blitz`, `rapid`, `classical`, `correspondence`; variants have their own perf types and a `variant` field (`standard` for normal chess).
- **JSON fields (live):** `id`, `rated`, `variant`, `speed`, `perf`, `createdAt`, `lastMoveAt`, `status`, `winner`, `players` (name, rating, and with an analysis the counts of inaccuracies, mistakes, blunders, `acpl`, `accuracy`), `opening` (`eco`, `name`, `ply`) with `opening=true`, `moves` (SAN), `pgn` with `pgnInJson=true`, `clock`, `lastFen` with `lastFen=true`. The game's page is `https://lichess.org/{id}`.
- **Analysis comes along when Lichess has one.** With `evals=true` an analysed game carries an `analysis` array with one entry per ply: `eval` in centipawns (or `mate`), and on judged moves `best` (UCI), `variation` and `judgment.name` (`Inaccuracy`, `Mistake`, `Blunder`). Live example: `{'eval': -379, 'best': 'd4c6', 'variation': 'Nxc6+ bxc6 …', 'judgment': {'name': 'Blunder', 'comment': 'Blunder. Nxc6+ was best.'}}`.
- **Not every game is analysed.** Live: 100 of the last 100 non-bullet games of `DrNykterstein` had an analysis, 62 of 100 of `thibault`. The share for an ordinary player was not measured and will differ. `analysed=true` filters for such games.
- **Size (live):** 6.7 kB per game as JSON with PGN, moves and analysis; 1.5 to 2.2 kB with the analysis but without moves and PGN.
- **Browser access (live):** `access-control-allow-origin: *`; allowed request headers `Origin, Authorization, If-Modified-Since, Cache-Control, Content-Type`.
- **Rules:** "Only make one request at a time"; after a 429 wait a minute. The spec says every request "MUST include a `User-Agent` header with your website URL, or the name of your application, or a contact email". A browser cannot set that header from a script, the same limit as with Chess.com.
- **Login is open to any app.** "Lichess supports unregistered and public clients (no client authentication, choose any unique client id)", by the authorization code flow with PKCE; the api-demo README names "a JS app that analyses … games played on client-side" as a fitting case. A login raises the stream to 30 games per second, 60 for one's own games. It is not needed to read games.
- **Tightening in August 2026 concerns broadcasts only.** PR 21283 ("tighter anon limits for broadcast endpoints") limits anonymous requests to the broadcast endpoints; the games export still documents its anonymous rate.
- **Not verified:** the terms of service (lichess.org/terms-of-service answered 403 to an automated request), whether the anonymous games export will stay open, and the share of analysed games for an ordinary account.
- **Assessment:** Lichess's judgments use the same thresholds as Rochade once the scale is halved (section C), so a card made from a Lichess judgment and one made from Rochade's own review mark nearly the same moves.

## B. Maia

### B1. Models

| | Maia-1 | Maia-2 | Maia-3 |
| --- | --- | --- | --- |
| Paper | [KDD 2020, "Aligning Superhuman AI with Human Behavior: Chess as a Model System"](https://arxiv.org/abs/2006.01855) | [NeurIPS 2024, "Maia-2: A Unified Model for Human-AI Alignment in Chess"](https://arxiv.org/abs/2409.20553) | [ICLR 2026, "Chessformer: A Unified Architecture for Chess Modeling"](https://arxiv.org/abs/2605.19091) |
| Code | [CSSLab/maia-chess](https://github.com/CSSLab/maia-chess) | [CSSLab/maia2](https://github.com/CSSLab/maia2), `pip install maia2` | [CSSLab/maia3](https://github.com/CSSLab/maia3) |
| Form | 9 separate lc0 networks, `maia-1100` … `maia-1900` | One residual-network model with skill-aware attention; two checkpoints, `rapid` and `blitz` | Encoder-only transformer; sizes 5M, 23M, 79M (plus a 3M ablation) |
| Parameters | 10.3M each, 92M in total (Maia-2 paper §4) | 23.3M (Maia-2 paper §4) | 5M / 23M / 79M |
| Training data | Lichess, 12M games per rating bin, bullet and hyperbullet excluded | Lichess rated games May 2018 – Nov 2023; paper model on Rapid, "almost 1 billion games" | Lichess blitz, Jan 2023 – Jul 2025 |
| Rating input | None; pick the network for the 100-point bin | Own and opponent rating, 11 bins: below 1100, 100-point bins 1100–1999, 2000 and above ([`utils.py`](https://github.com/CSSLab/maia2/blob/main/maia2/utils.py)) | Own and opponent rating as continuous values, interpolated between embeddings for 0 and 5000 (paper §4.2; [`models.py`](https://github.com/CSSLab/maia3/blob/main/maia3/models.py)) |
| Position input | Current position plus the previous 12 plies (paper §4.3) | Current position only: "only requires the current board position as input (as opposed to six)" (paper §1) | Current position plus 7 past positions by default; the earliest is repeated when history is missing (paper §3, §4.3) |
| Outputs | Move policy and a value head ("the probability that the active player will win the game", paper §4.3) | Move probabilities, a value head, an auxiliary head | Move probabilities and a win/draw/loss head; the model code also has a "ponder" (thinking-time) head |
| Reported move-matching accuracy | Each network's best accuracy 50.8–52.9% (paper Table 1); lowest 46% when the 1900 network predicts 1100-rated players (paper §4.3) | 53.25% macro-average on its test set versus 51.39% for the best single Maia-1 network; by group 51.72 / 54.15 / 53.87% (Skilled / Advanced / Master), Table 1 | 57.1% (79M), 56.6% (23M), 55.4% (5M) on the Allie test set of 884,049 Lichess blitz positions; Maia-2 scores 52.0% and Maia-1 51.6% on the same set (Table 1) |

Further details:

- **Rating scale.** All three are trained on Lichess games, so the rating input is a Lichess rating of the time control used in training (Maia-1 mixed non-bullet games; Maia-2 Rapid or Blitz per checkpoint; Maia-3 Blitz). The Maia-3 paper notes that "exact numbers vary between different populations of players and rating system implementations" (§4.2).
- **Maia-2 value output.** `inference_each` returns move probabilities and "a White-perspective expected score, not a calibrated win probability" ([maia2 README](https://github.com/CSSLab/maia2)). The value head is trained as a regression on game outcome with labels 1, 0, −1 (paper §3).
- **Maia-3 value output.** "WDL values from Maia3's value head … are human-game outcome predictions for the candidate line, not Stockfish-style search evaluations" ([maia3 README](https://github.com/CSSLab/maia3)).
- **Maia-3 without history.** Table 8 of the paper: 54.0% with no history versus 55.4% with 7 past positions (5M model); "the improvement is concentrated at low game ratings".
- **Maia-3 rating range.** The model clamps ratings to 0–5000 ([`models.py`](https://github.com/CSSLab/maia3/blob/main/maia3/models.py)); the Maia platform offers 600–2600 in 100-point steps ([`constants/common.ts`](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/constants/common.ts)). Accuracy per rating band is shown in the paper only as plots.
- **Maia-2 coherence.** Maia-2 treats 27% of test positions "monotonically" (probability of the correct move rises with rating) versus 1% for Maia-1 (paper §4.2).
- **Maia-1 strength note.** "the models are also stronger than the rating they are trained on since they make the *average* move of a player at that rating" ([maia-chess README](https://github.com/CSSLab/maia-chess)).
- **Recommendation by the authors.** "Maia-3 is recommended for new projects." ([maia2 README](https://github.com/CSSLab/maia2)).
- **Personalised models.** [Maia4All](https://github.com/CSSLab/maia4all) (TMLR 2026, "Learning to Imitate with Less: Efficient Individual Behavior Modeling in Chess") adapts Maia-2 to individual players; research code that requires PyTorch with CUDA. See B5.

### B2. Licences

| Item | Licence | Source |
| --- | --- | --- |
| Maia-1 code and weights (repo and release files) | GPL-3.0 | [LICENSE](https://github.com/CSSLab/maia-chess/blob/master/LICENSE); the maia2 README states "The original Maia and Maia4All are licensed under GPL-3.0" |
| Maia-2 code and weights (`rapid_model.pt`, `blitz_model.pt`) | MIT | [maia2 README, "License"](https://github.com/CSSLab/maia2#license): "Commercial use is permitted. You may run the models on your own server, or ship the weights or a converted copy (for example, ONNX) inside an application. If you redistribute the code or weights, retain the copyright notice and license text." |
| Maia-3 code and weights | AGPL-3.0 | [maia3 LICENSE](https://github.com/CSSLab/maia3/blob/main/LICENSE); maia2 README: "Maia-3 is licensed under AGPL-3.0, weights included" |
| Maia-3 Hugging Face model cards | No licence tag; card text: "License: CC BY 4.0 (paper); see repo for code/weights license" | [UofTCSSLab/Maia3-5M](https://huggingface.co/UofTCSSLab/Maia3-5M) |
| Maia4All | GPL-3.0 | [LICENSE](https://github.com/CSSLab/maia4all/blob/main/LICENSE) |
| Maia platform frontend (includes `public/maia3/maia3_simplified.onnx`) | GPL-3.0 | [LICENSE](https://github.com/CSSLab/maia-platform-frontend/blob/main/LICENSE) |
| lc0 | GPL-3.0 | [LeelaChessZero/lc0](https://github.com/LeelaChessZero/lc0) |

Compatibility with a GPL-3.0 app, **Assessment** (not legal advice):

- Maia-1 (GPL-3.0): same licence as the app.
- Maia-2 (MIT): MIT is GPL-compatible; the MIT copyright notice and licence text must accompany redistributed weights, including an ONNX conversion (the README says so explicitly).
- Maia-3 (AGPL-3.0): [GPLv3 section 13](https://www.gnu.org/licenses/gpl-3.0.html#section13) permits combining a GPL-3.0 work with an AGPL-3.0 work; the AGPL part stays under AGPL, including its section 13 duty to offer source to users who interact with it over a network. Rochade is already public source, which is the substance of that duty.
- Open point: the ONNX file inside the GPL-3.0 frontend repository is derived from Maia-3, which the same organisation states is AGPL-3.0 "weights included". Which licence applies to that specific file is not stated anywhere. See "Not verified / open".

### B3. Running in the browser

How maiachess.com does it (source: [CSSLab/maia-platform-frontend](https://github.com/CSSLab/maia-platform-frontend), commit `d9f20de` of 24 Dec 2026):

- **Runtime:** `onnxruntime-web` ^1.23.0 ([`package.json`](https://github.com/CSSLab/maia-platform-frontend/blob/main/package.json)), loaded in a Web Worker from `ort/ort.wasm.min.js` ([`public/maia-worker.js`](https://github.com/CSSLab/maia-platform-frontend/blob/main/public/maia-worker.js)). This is the WebAssembly build; the session is created with `graphOptimizationLevel: 'basic'` and no `executionProviders` option. No WebGPU or WebGL code path exists in the worker.
- **Runtime file size:** `ort-wasm-simd-threaded.wasm` is 11.8 MB ("2.8 MB as sent", comment in the worker).
- **Model:** Maia-3, file `maia3_simplified.onnx`, 45,683,801 bytes (45.7 MB), half-precision weights with float32 inputs and outputs. Commit history: "Add maia3 simplified ONNX model (86.8MB, fp32)" ([24b3e96](https://github.com/CSSLab/maia-platform-frontend/commit/24b3e96e)), then "Switch to fp16 ONNX model (87MB → 44MB) … Max logit diff vs fp32 is 0.04" ([0013cc8](https://github.com/CSSLab/maia-platform-frontend/commit/0013cc8e)). Compressed transfer size 41.7 MB ([`constants/common.ts`](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/constants/common.ts)).
- **Hosting:** production downloads from `https://dock2.csslab.ca/models/maia3-3.1.onnx.bin` behind Cloudflare, because serving it from Vercel cost "about 40 GB a day, more than the plan's whole transfer allowance" ([`MaiaEngineContext.tsx`](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/contexts/MaiaEngineContext.tsx)). Live HEAD: `200`, `content-length: 45683801`, `access-control-allow-origin: *`, `cache-control: public, max-age=31536000, immutable`. The file is cached in IndexedDB after the first download.
- **Inputs:** `tokens` float32 `[batch, 64, 12]` (one-hot piece per square, board mirrored for Black), `elo_self` and `elo_oppo` float32 `[batch]`. No move history and no clock input: the web model sees only the current position ([`tensor.ts`](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/lib/engine/tensor.ts), [`maia-worker.js`](https://github.com/CSSLab/maia-platform-frontend/blob/main/public/maia-worker.js)).
- **Outputs:** `logits_move` (4,352 move classes, masked to legal moves), `logits_value` (3 values, win/draw/loss), optional `repr` (512-dimensional pooled representation).
- **Inference time:** about 0.05 s per rating level on a desktop and about 0.22 s on an emulated mid-range phone (4× CPU slowdown) ([`useEngineAnalysis.ts`](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/hooks/useAnalysisController/useEngineAnalysis.ts)). The site evaluates up to 21 rating levels per position on desktop, 11 on phones.
- **Memory:** "Maia uses 165 MB for the phone's batch of 11 ratings and 198 MB for 21" ([`maia-worker.js`](https://github.com/CSSLab/maia-platform-frontend/blob/main/public/maia-worker.js)).
- **Stockfish next to it:** `@lichess-org/stockfish-web` 0.5.0, Stockfish 19 small net (1.2 MB network), about 80 MB of memory ([blog, "A Faster Analysis Page"](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/lib/blog/posts/faster-analysis.md)).
- Before February 2026 the site ran Maia-2 the same way (ONNX in the browser, ratings 1100–1900) ([`maiaNames.ts`](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/lib/maiaNames.ts), commit 24b3e96).

Official ONNX exports:

- Maia-3: the only first-party ONNX file is the one in the frontend repository and on `dock2.csslab.ca`. The [maia3 repository](https://github.com/CSSLab/maia3) and the [Hugging Face models](https://huggingface.co/UofTCSSLab) publish PyTorch `.pt` checkpoints only. No export script is published in either repository.
- Which Maia-3 size the web file corresponds to is not stated. **Assessment:** 86.8 MB at fp32 matches the 23M model (its `.pt` is 91.8 MB); it is "simplified" to a single position without history, so the paper's accuracy figures do not transfer one-to-one.
- Maia-2: no first-party ONNX file is published; the README explicitly allows shipping "a converted copy (for example, ONNX)".
- Third-party ONNX conversions exist on Hugging Face and npm (search results only; licences and correctness not checked).

File sizes (HEAD requests and Hugging Face API, 24 Dec 2026):

| File | Size |
| --- | --- |
| `maia3-3.1.onnx.bin` (web model, fp16) | 45.7 MB |
| [`maia3-5m.pt`](https://huggingface.co/UofTCSSLab/Maia3-5M) | 21.0 MB |
| [`maia3-23m.pt`](https://huggingface.co/UofTCSSLab/Maia3-23M) | 91.8 MB |
| [`maia3-79m.pt`](https://huggingface.co/UofTCSSLab/Maia3-79M) | 315.7 MB |
| [`maia-1100.pb.gz`](https://github.com/CSSLab/maia-chess/releases/download/v1.0/maia-1100.pb.gz) (Maia-1, lc0 format) | 1.31 MB |
| [`maia-1900.pb.gz`](https://github.com/CSSLab/maia-chess/releases/download/v1.0/maia-1900.pb.gz) | 1.26 MB |
| Maia-2 `rapid_model.pt`, `blitz_model.pt` (Google Drive, fetched by the package with `gdown`) | not measured |

Alternatives:

- **lc0 in WebAssembly for Maia-1 weights.** The official [lc0 repository](https://github.com/LeelaChessZero/lc0) has no WebAssembly target (code search for "wasm": 0 hits). The Emscripten port [frpays/lc0-js](https://github.com/frpays/lc0-js) (GPL-3.0) was last pushed on 27 Apr 2024; [spaskob/lc0-js](https://github.com/spaskob/lc0-js) in January 2019. No maintained build was found. lc0 contains a `leela2onnx` converter (in [`src/main.cc`](https://github.com/LeelaChessZero/lc0/blob/master/src/main.cc)), which could turn the Maia-1 weights into ONNX files; this route was not tested.
- **Server-side Python.** `pip install maia2` (PyPI version 0.11.0, Python 3.10–3.12, depends on `torch` 2.8); runs on CUDA, Apple MPS or CPU; weights download on first use ([maia2 README](https://github.com/CSSLab/maia2), [PyPI](https://pypi.org/project/maia2/)). Maia-3 installs from its repository as a UCI engine (`maia3-uci`, `maia3-5m` …) with options `Elo`, `SelfElo`, `OppoElo`, `MultiPV` ([maia3 README](https://github.com/CSSLab/maia3)). Neither fits a Supabase Edge Function (Deno, no PyTorch); they need a separate Python host.
- **Hosted API.** The Maia platform's backend is at `https://dock2.csslab.ca` under `/api/v1/` with endpoints such as `play/get_move`, `puzzle/new_puzzle`, `analysis/…` ([`src/api`](https://github.com/CSSLab/maia-platform-frontend/tree/main/src/api)). No public API documentation, terms of use or rate limits for third parties were found. It is the platform's private backend, not an offered service.
- **Lichess bots.** `maia1`, `maia5`, `maia9` play on Lichess ([maia-chess README](https://github.com/CSSLab/maia-chess)); they play games and are not a prediction API.
- **MCP server.** [CSSLab/chess-mcp](https://github.com/CSSLab/chess-mcp) (GPL-3.0) wraps Stockfish and Maia-2 locally, with tools such as `predict_human_move` and `predict_human_move_all_levels` (1050–2050).

### B4. Training features of the Maia platform

Pages listed on the homepage (rendered 24 Dec 2026): Play Maia, Analysis, Puzzles, Hand & Brain, Drill (openings), Bot or Not, Broadcasts. Sign-in is with Lichess only. Analysis imports "My Lichess games" or a pasted PGN/FEN; there is no Chess.com import ([`constants/analysis.ts`](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/constants/analysis.ts)).

Feature descriptions, from the [Platform v1 blog post](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/lib/blog/posts/platform-v1.md) (10 Jul 2025):

- **Moves by Rating graph:** "the likelihood of each candidate move being played by humans at different rating levels".
- **Blunder Meter:** "how a player of the specified rating level makes good, okay, and bad moves", as a measure of "the difficulty of the position".
- **Move Map:** scatter plot of Stockfish quality against Maia likelihood.
- **Opening drill:** choose openings; "Each drill begins in the post-opening position, allowing you to practice the transition into the middlegame against your preferred Maia model"; afterwards feedback on "critical decisions, what rating level you played like", evaluation over time and move-by-move quality.
- **Puzzles (training page):** tactics puzzles served by the backend (`puzzle/new_puzzle`), with the full Maia and Stockfish analysis after solving. How puzzles are selected is in the closed backend: **not verified**.
- **Learn from mistakes:** replays the player's inaccuracies and blunders from a game as find-the-better-move exercises, with "See solution" showing Stockfish's best move ([`learnMistakes.ts`](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/lib/learnMistakes.ts), [`analysis.ts`](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/lib/analysis.ts)).

Definitions in the source code:

- **Win rate.** Stockfish centipawns are mapped to a win rate through an empirical lookup table in 0.1-pawn steps, clamped at ±10 pawns (0.852 at +10), linearly interpolated; mate scores are clamped to the ends on purpose ([`cpToWinrate` in `analysis.ts`](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/lib/analysis.ts)).
- **Move classes** ([`constants/analysis.ts`](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/constants/analysis.ts), [`types/node.ts`](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/types/node.ts)), all measured against Stockfish's **best move in the same position** at depth 12 or more:
  - Inaccuracy: win-rate loss of 0.05 or more.
  - Blunder: win-rate loss of 0.10 or more. There is no separate "mistake" class.
  - Excellent: Maia probability of the move at the selected rating at most 0.10, **and** its win rate at least 0.05 above the Maia-probability-weighted average win rate of all moves. (The comment in the file says 10%; the constant `EXCELLENT_WINRATE_ADVANTAGE_THRESHOLD` is 0.05.)
- **Blunder meter** ([`calculateBlunderMeter`](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/hooks/useAnalysisController/utils.ts)): sums Maia's move probabilities at the chosen rating into three buckets by Stockfish win-rate loss: good (< 0.05), ok (0.05–0.10), blunder (> 0.10). The blunder bucket is the predicted chance that a player of that rating blunders here.
- **Position description** ([`useDescriptionGenerator.ts`](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/hooks/useAnalysisController/useDescriptionGenerator.ts)), computed over all rating levels 600–2600:
  - "Good" moves: within 0.08 of the best move in win and draw probability.
  - Findability: count the rating levels at which Maia's top move is a good move (and, separately, is the best move). At most 2/9 of the levels → "very tough for humans to spot"; at most 6/9 → "findable for skilled players"; more → "obvious to most players".
  - **Tempting blunder:** a move that loses 0.10 or more of win rate against the best move and whose Maia probability, averaged over the levels, exceeds 0.5/9 (about 5.6%). Text: "There is a tempting blunder in this position".
  - **Treacherous position:** more than 40% of Maia's probability mass (over the top four moves per level) lies on blunders. Text: "this position is highly treacherous".
  - Tempting alternatives: a non-good move within 0.08 probability of Maia's top move at a level.
- **Typical danger** ([`typicalDanger.ts`](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/constants/typicalDanger.ts)): base rates of blundering on the next move by rating and time control, "from 1.2M positions of everyday Lichess games"; for example rapid 0.098 at 1500, 0.074 at 1900; blitz 0.099 at 1500, 0.083 at 1900.
- **Opening drill opponent:** Maia's reply is sampled from an opening book for the first 6 plies and from Maia's policy afterwards; Stockfish target depth 18 ([`useOpeningDrillController.ts`](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/hooks/useOpeningDrillController/useOpeningDrillController.ts)).

### B5. Research backing

- **Blunder prediction (Maia-1 paper, §5).** Task: "Is a human likely to blunder in the current position?" A blunder is a move that "worsens a player's win probability by 10 percentage points or more". A residual CNN predicts it with 67.7% accuracy from the board alone and 71.7% with metadata (ratings, clock, evaluation) on a balanced test set; random-forest baselines reach 56.4% and 63.0%. The authors say this "can serve as a useful guide for human players, by suggesting whether a given position might be difficult for them" ([paper](https://arxiv.org/abs/2006.01855)).
- **Collective blunder prediction (same paper, §5.2).** For positions that occurred more than 10 times, predicting whether more than 10% of players blundered: 76.9% accuracy; such positions are "almost all from the early or latter stages of the game" ([paper](https://arxiv.org/abs/2006.01855)).
- **Win probability from centipawns (same paper, §7.2):** an empirical lookup table per 10 centipawns from Lichess games; the platform's `cpToWinrate` follows the same idea.
- **Personalised models (["Learning Models of Individual Behavior in Chess", KDD 2022](https://arxiv.org/abs/2008.10086)).** Fine-tuning Maia on one player's games gives "4-5% higher accuracy" on that player's moves than the unpersonalised model; the players studied had at least 20,000 games; the models identify a player from 100 games with 98% accuracy among 400 players. Personalised models predict that player's blunders better as well.
- **Few-game personalisation ([Maia4All](https://github.com/CSSLab/maia4all), TMLR 2026).** The repository reports 54.43% accuracy on 110 unseen players for its prototype method and evaluates five history lengths. The paper page on OpenReview could not be opened (bot check); the number of games needed is **not verified**.
- **Teaching as the stated goal.** Maia-2 paper: "Our vision is for Maia-2 to power AI partners and training aids; it cannot currently replace skilled human tutors and coaches"; all models predict worse moves less accurately, "since humans are generally trying to avoid mistakes" (§4.1). Maia-3 paper: uses include "capturing natural mistakes, providing useful input to teaching and tutoring systems" (§4).
- No controlled study showing that Maia-based training improves players' results was found in these sources. The papers measure prediction accuracy, not learning outcomes.

### B6. Practical concerns

Rating scales:

- Maia's rating input is a Lichess rating (B1). No official conversion between Lichess, Chess.com and over-the-board ratings exists in the sources consulted.
- Community data only: [ChessGoals rating comparison](https://chessgoals.com/rating-comparison/) ("Updated July 2026", "almost 20,000 total players", built from player profiles and a survey; the site states it is "supported by Amazon and Chess.com affiliate links"). Sample rows (Chess.com blitz → Chess.com rapid / Lichess blitz / Lichess rapid / FIDE): 1200 → 1420 / 1555 / 1740 / 1670; 1500 → 1655 / 1755 / 1905 / 1740; 1800 → 1870 / 1950 / 2065 / 1865. Stated spread: about half of the players fall within ±70 (Lichess blitz) to ±135 points; "there is no accurate data for players under about 1550 FIDE".
- DWZ: not covered by that table. No source mapping DWZ to Lichess ratings was found. **Not verified.**
- **Assessment:** by the community table a FIDE rating near 1800–1865 corresponds to roughly Lichess blitz 1850–1950 and Lichess rapid 1990–2065. Treating DWZ 1800 as close to FIDE 1800 is an assumption, not a sourced fact. The platform's approach avoids the problem: it shows predictions across all levels and lets the user choose one.

Cost of Stockfish WASM plus an ONNX model on a phone (figures from the Maia frontend, B3; measured on emulated hardware, not on a real phone):

- One-time downloads: Maia-3 model 41.7 MB compressed, ONNX Runtime 2.8 MB compressed, in addition to the Stockfish build.
- Memory: 165–198 MB for Maia (depending on batch size) plus about 80 MB for Stockfish 19 small net. iPhone Safari failed to start the engines after reloads until both reserved less memory ([worker comment](https://github.com/CSSLab/maia-platform-frontend/blob/main/public/maia-worker.js), [November 2026 update](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/lib/blog/posts/2026-november-update.md)).
- Speed: about 0.22 s per Maia evaluation on the emulated phone, 0.05 s on desktop; on that phone Maia's moves appeared 1.6–2.4 s after stepping to a move while Stockfish was also searching ([LOADING.md](https://github.com/CSSLab/maia-platform-frontend/blob/main/LOADING.md)).
- Safari sometimes failed to persist the downloaded model until the storage format was changed ([November 2026 update](https://github.com/CSSLab/maia-platform-frontend/blob/main/src/lib/blog/posts/2026-november-update.md)).
- The threaded ONNX Runtime build needs cross-origin isolation headers, which the Maia site sets ([`next.config.js`](https://github.com/CSSLab/maia-platform-frontend/blob/main/next.config.js)); Rochade's proposal already plans the same headers for multi-threaded Stockfish.
- **Assessment:** a batch review of whole games needs one Maia call per position at one rating (about 0.05–0.2 s), far less than the Stockfish search for the same position; the binding costs on a phone are the 45 MB download and the memory.

## C. Classifying mistakes

### Rochade today

[`src/features/analysis/review.ts`](../src/features/analysis/review.ts) and `whiteShare` in `src/features/engine/uci.ts`:

- Each position's evaluation becomes White's share of the evaluation bar: `1 / (1 + exp(−cp / 250))`; a mate score counts as 1 or 0.
- A move is judged by the mover's share before the move minus the share after it, that is, consecutive main-line evaluations, not a comparison with the engine's best move searched from the same position.
- Thresholds: inaccuracy ≥ 0.05, mistake ≥ 0.10, blunder ≥ 0.15.

### Lichess

- Win percentage: `Win% = 50 + 50 × (2 / (1 + exp(−0.00368208 × cp)) − 1)`, centipawns capped at ±1000, mate treated as ±1000 ([scalachess `eval.scala`, `WinPercent`](https://github.com/lichess-org/scalachess/blob/master/core/src/main/scala/eval.scala); the constant comes from [lila PR 11148](https://github.com/lichess-org/lila/pull/11148)).
- Judgement uses `winningChances` on the −1…+1 scale, comparing the evaluation before and after the move ([lila `Advice.scala`](https://github.com/lichess-org/lila/blob/master/modules/tree/src/main/Advice.scala)):

  | Drop in winning chances (−1…+1) | Same drop in Win% points | Judgement |
  | --- | --- | --- |
  | ≥ 0.1 | ≥ 5 | Inaccuracy |
  | ≥ 0.2 | ≥ 10 | Mistake |
  | ≥ 0.3 | ≥ 15 | Blunder |

- Mate cases are separate rules in the same file: allowing a forced mate ("Checkmate is now unavoidable") is a blunder, reduced to a mistake if the position was already worse than −700 cp and to an inaccuracy if worse than −999 cp; losing a forced mate is judged the same way from the resulting evaluation (> 700, > 999); a slower mate is not flagged.
- Game accuracy is a separate measure built from Win% differences per move ([lila `AccuracyPercent.scala`](https://github.com/lichess-org/lila/blob/master/modules/analyse/src/main/AccuracyPercent.scala)). The explanatory page lichess.org/page/accuracy refused automated access.

### Chess.com

Source: [help article "How are moves classified? What is a 'blunder' or 'brilliant,' etc.?"](https://support.chess.com/en/articles/8572705-how-are-moves-classified-what-is-a-blunder-or-brilliant-etc).

- Expected points: uses "data science to determine a player's winning chances based on their rating and the engine evaluation"; 1.00 is a sure win, 0.50 even, 0.00 a sure loss. The formula is not published.
- Classification by expected points lost with the move:

  | Classification | Expected points lost |
  | --- | --- |
  | Best | 0.00 |
  | Excellent | 0.00–0.02 |
  | Good | 0.02–0.05 |
  | Inaccuracy | 0.05–0.10 |
  | Mistake | 0.10–0.20 |
  | Blunder | 0.20–1.00 |

- Special classes: Brilliant ("a good piece sacrifice", best or nearly best, not already winning), Great (critical to the outcome, for example the only good move), Miss (failing "to capitalize on your opponent's mistake"). Brilliant and Great are "more generous" for lower-rated players.
- The mapping from evaluation to expected points depends on the player's rating, so the same centipawn loss can be classified differently at different ratings.

### Comparison

Loss thresholds as win-probability points (0–1 scale):

| | Curve | Reference | Inaccuracy | Mistake | Blunder |
| --- | --- | --- | --- | --- | --- |
| Rochade | logistic, `cp / 250` | evaluation before vs. after | 0.05 | 0.10 | 0.15 |
| Lichess | logistic, `0.00368208 × cp` (equals `cp / 271.6`), capped at ±1000 cp | evaluation before vs. after | 0.05 | 0.10 | 0.15 |
| Chess.com | unpublished, rating-dependent | expected points before vs. after | 0.05 | 0.10 | 0.20 |
| Maia platform | empirical table, 0.852 at +10 pawns | best move vs. played move, same position | 0.05 | none | 0.10 |

- Rochade's thresholds equal Lichess's once Lichess's −1…+1 scale is halved. The curves differ slightly (divisor 250 versus 271.6), so Rochade's curve is a little steeper and flags marginally more moves.
- Lichess caps at ±1000 cp (Win% 97.5 at most) and treats mate as that cap; Rochade maps mate to exactly 1 or 0, so moving from a large centipawn advantage to a forced mate, or the reverse, changes the share by a few points where Lichess sees none.
- Lichess has explicit mate rules (missed mate, allowed mate); Rochade has none.
- Chess.com's blunder threshold (0.20) is higher than Lichess's and Rochade's (0.15).
- The Maia platform compares against the best move in the same search rather than against the next position's evaluation, and uses a flatter, empirical win-rate curve that never reaches 1.

## Not verified / open

- **Chess.com scoped API behind OAuth:** its endpoints and whether it exposes Game Review data are not public ("we will share the relevant API documentation with you during onboarding").
- **OAuth approval criteria and waiting time:** not published. The Google Form itself was not opened.
- **Whether any finished game can be absent from the public archive** (for example by a privacy setting): not found in the docs.
- **How fast a just-finished game appears** in the current month's archive: not measured; observed only that the archive was regenerated within 31 minutes.
- **Refresh interval:** the docs say both 12 and 24 hours; the live observation contradicts both for the month archive.
- **Whether a browser's automatic revalidation receives 304:** curl gets 304; Playwright reported 200 for Chromium's revalidated requests.
- **429 behaviour under parallel load:** documented, not provoked.
- **Enforcement of the 2023 User-Agent rule:** a UA without contact details got 200; whether this holds over time is unknown.
- **Binding interpretation of the User Agreement** (§2(C) versus §2(D), "expressly permitted"): needs Chess.com or a lawyer.
- **Which Maia-3 size the web ONNX file is, and its accuracy without history:** not stated; the 23M reading is an inference from file size.
- **Licence of `maia3_simplified.onnx`:** it sits in a GPL-3.0 repository but derives from AGPL-3.0 weights; no statement covers the file.
- **Maia-3 Hugging Face cards carry no licence tag;** the AGPL statement for the weights comes from the maia2 README and the maia3 repository licence.
- **Maia-2 weight file sizes** (Google Drive): not measured.
- **Third-party ONNX conversions and npm packages of Maia:** seen in search results only.
- **lc0 `leela2onnx` on Maia-1 weights in onnxruntime-web:** not tested.
- **Terms for the Maia platform's backend API:** none found; treated as private.
- **Puzzle selection on the Maia platform:** server-side, source not public.
- **Maia4All paper details:** OpenReview page blocked by a bot check; only the repository README was read.
- **DWZ to Lichess mapping:** no source found. Chess.com/FIDE to Lichess: community data only (ChessGoals).
- **lichess.org/api, lichess.org/faq, lichess.org/page/accuracy:** refused automated access; the API facts come from the specification on GitHub and from live API calls.
- **maiachess.com** returned HTTP 429 to plain fetches; its content was read from a rendered browser page and from the frontend repository.
- **Real-phone performance:** all phone numbers are the Maia team's emulation, not device measurements.

## Sources

Opened on 24 December 2026.

Chess.com

- [Published-Data API article](https://www.chess.com/news/view/published-data-api): endpoints, fields, rate limiting, caching
- [Announcement: User-Agent contact info required](https://www.chess.com/announcements/view/breaking-change-user-agent-contact-info-required) (20 Jun 2023)
- [Announcement: Chess.com OAuth / Login Application](https://www.chess.com/announcements/view/chess-com-oauth-login-application) (24 Apr 2023)
- [Blog: Chess.com OAuth / Login / Connected Board Application](https://www.chess.com/blog/CHESScom/chess-com-oauth-login-connected-board-application) (16 Jan 2024)
- [Getting started with Chess.com OAuth 2.0 Server](https://chesscom.notion.site/Getting-started-with-Chess-com-OAuth-2-0-Server-5958e57c8c934a3aa7abda2d670969e8): flow, scopes, tokens, scoped APIs
- [OIDC discovery document](https://oauth.chess.com/.well-known/openid-configuration): live scopes
- [User Agreement](https://www.chess.com/legal/user-agreement), last updated 25 Mar 2026
- [Help: How are moves classified?](https://support.chess.com/en/articles/8572705-how-are-moves-classified-what-is-a-blunder-or-brilliant-etc)
- Live responses of `api.chess.com/pub/player/{hikaru,erik}/games/…` (curl and Chromium)

Lichess

- [API spec: export games of a user](https://github.com/lichess-org/api/blob/master/doc/specs/tags/games/api-games-user-username.yaml) and [general rules](https://raw.githubusercontent.com/lichess-org/api/master/doc/specs/lichess-api.yaml)
- [scalachess `eval.scala`](https://github.com/lichess-org/scalachess/blob/master/core/src/main/scala/eval.scala) (commit `952c527`): `WinPercent`
- [lila `Advice.scala`](https://github.com/lichess-org/lila/blob/master/modules/tree/src/main/Advice.scala) (commit `f3f6120`): judgement thresholds, mate rules
- [lila `AccuracyPercent.scala`](https://github.com/lichess-org/lila/blob/master/modules/analyse/src/main/AccuracyPercent.scala)
- Live response of `lichess.org/api/games/user/DrNykterstein`

Maia

- [Maia-1 paper, arXiv 2006.01855](https://arxiv.org/abs/2006.01855) and [CSSLab/maia-chess](https://github.com/CSSLab/maia-chess)
- [Maia-2 paper, arXiv 2409.20553](https://arxiv.org/abs/2409.20553) and [CSSLab/maia2](https://github.com/CSSLab/maia2); [PyPI `maia2`](https://pypi.org/project/maia2/)
- [Chessformer / Maia-3 paper, arXiv 2605.19091](https://arxiv.org/abs/2605.19091), [CSSLab/maia3](https://github.com/CSSLab/maia3), [Hugging Face UofTCSSLab](https://huggingface.co/UofTCSSLab)
- ["Learning Models of Individual Behavior in Chess", arXiv 2008.10086](https://arxiv.org/abs/2008.10086)
- [CSSLab/maia4all](https://github.com/CSSLab/maia4all), [CSSLab/chess-mcp](https://github.com/CSSLab/chess-mcp)
- [CSSLab/maia-platform-frontend](https://github.com/CSSLab/maia-platform-frontend) at commit `d9f20de`: README, `LOADING.md`, `public/maia-worker.js`, `src/contexts/MaiaEngineContext.tsx`, `src/lib/engine/`, `src/lib/analysis.ts`, `src/types/node.ts`, `src/constants/`, `src/hooks/useAnalysisController/`, `src/lib/blog/posts/`
- [maiachess.com](https://www.maiachess.com/) homepage (rendered)
- HEAD of `https://dock2.csslab.ca/models/maia3-3.1.onnx.bin` and of the Maia-1 release files

Other

- [LeelaChessZero/lc0](https://github.com/LeelaChessZero/lc0), [frpays/lc0-js](https://github.com/frpays/lc0-js), [spaskob/lc0-js](https://github.com/spaskob/lc0-js)
- [GNU GPL v3, section 13](https://www.gnu.org/licenses/gpl-3.0.html#section13)
- [ChessGoals rating comparison](https://chessgoals.com/rating-comparison/): community data, not an official source
- Rochade: `src/features/analysis/review.ts`, `src/features/engine/uci.ts`, `docs/proposal.md`
