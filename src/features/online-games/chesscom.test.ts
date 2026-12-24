import { describe, expect, it } from 'vitest'
import { fetchGamePgn, fetchLatestGames, listArchives, TooManyRequests, UnknownPlayer, type ChesscomGame, type MonthCache } from './chesscom'

const API = 'https://api.chess.com/pub/player/anna_example'

let serial = 0
/** A game as the API returns it, ended at `end` (seconds). The names are made up. */
function game(end: number, fields: Partial<ChesscomGame> = {}): ChesscomGame {
  serial += 1
  return {
    url: `https://www.chess.com/game/live/${serial}`,
    pgn: '[Event "Live Chess"]\n[ECO "C50"]\n\n1. e4 e5 1-0',
    time_control: '600',
    time_class: 'rapid',
    rules: 'chess',
    end_time: end,
    white: { username: 'Anna_Example', result: 'win' },
    black: { username: 'ben_sample', result: 'resigned' },
    eco: 'https://www.chess.com/openings/Italian-Game-Giuoco-Pianissimo-4...Nf6-5.d3',
    ...fields,
  }
}

/** Answers requests from a table of URL to body; a number is a status without a body. Records what was asked. */
function server(pages: Record<string, unknown>) {
  const asked: string[] = []
  let open = 0
  let parallel = false
  const fetcher = async (url: string, init?: RequestInit) => {
    asked.push(url)
    open += 1
    if (open > 1) parallel = true
    await Promise.resolve()
    open -= 1
    expect(init?.cache).toBe('no-cache')
    expect(init?.headers).toBeUndefined()
    const page = pages[url]
    if (page === undefined) return new Response('{}', { status: 404 })
    if (typeof page === 'number') return new Response('{}', { status: page })
    return new Response(JSON.stringify(page), { status: 200 })
  }
  return { fetcher, asked, wasParallel: () => parallel }
}

describe('listArchives', () => {
  it('returns the months newest first and asks with the name in lower case', async () => {
    const { fetcher, asked } = server({ [`${API}/games/archives`]: { archives: [`${API}/games/2026/10`, `${API}/games/2026/11`, `${API}/games/2026/12`] } })
    expect(await listArchives('Anna_Example', { fetcher })).toEqual(['2026/12', '2026/11', '2026/10'])
    expect(asked).toEqual([`${API}/games/archives`])
  })

  it('reports a name the site does not know', async () => {
    const { fetcher } = server({})
    await expect(listArchives('anna_example', { fetcher })).rejects.toBeInstanceOf(UnknownPlayer)
  })

  it('does not ask the site about a name that cannot exist', async () => {
    const { fetcher, asked } = server({})
    await expect(listArchives('anna/../erik', { fetcher })).rejects.toBeInstanceOf(UnknownPlayer)
    await expect(listArchives('  ', { fetcher })).rejects.toBeInstanceOf(UnknownPlayer)
    expect(asked).toEqual([])
  })

  it('fails on any other answer and ignores entries that are not months of this player', async () => {
    await expect(listArchives('anna_example', { fetcher: server({ [`${API}/games/archives`]: 503 }).fetcher })).rejects.toThrow('503')
    const { fetcher } = server({ [`${API}/games/archives`]: { archives: ['https://elsewhere.example/x/2026/12', `${API}/games/2026/11`] } })
    expect(await listArchives('anna_example', { fetcher })).toEqual(['2026/11'])
  })
})

describe('fetchLatestGames', () => {
  it('takes the newest games over the months, one request after the other, until the count is reached', async () => {
    const december = [game(300), game(400)]
    const november = [game(100), game(200)]
    const { fetcher, asked, wasParallel } = server({
      [`${API}/games/2026/12`]: { games: december },
      [`${API}/games/2026/11`]: { games: november },
      [`${API}/games/2026/10`]: { games: [game(50)] },
    })
    const seen: [string, number][] = []
    const games = await fetchLatestGames('Anna_Example', ['2026/12', '2026/11', '2026/10'], { count: 3, blitz: false }, { fetcher, onProgress: (month, found) => seen.push([month, found]) })

    expect(games.map((item) => item.url)).toEqual([december[1].url, december[0].url, november[1].url])
    // The third month is not needed any more.
    expect(asked).toEqual([`${API}/games/2026/12`, `${API}/games/2026/11`])
    expect(wasParallel()).toBe(false)
    expect(seen).toEqual([['2026/12', 0], ['2026/11', 2]])
  })

  it('keeps rapid and daily, blitz only when asked, and never bullet or variants', async () => {
    const month = [
      game(1, { time_class: 'rapid' }),
      game(2, { time_class: 'daily', time_control: '1/86400' }),
      game(3, { time_class: 'blitz' }),
      game(4, { time_class: 'bullet' }),
      game(5, { rules: 'chess960' }),
    ]
    const pages = { [`${API}/games/2026/12`]: { games: month } }
    const classes = async (blitz: boolean) => (await fetchLatestGames('anna_example', ['2026/12'], { count: 50, blitz }, { fetcher: server(pages).fetcher })).map((item) => item.timeClass)

    expect(await classes(false)).toEqual(['daily', 'rapid'])
    expect(await classes(true)).toEqual(['blitz', 'daily', 'rapid'])
  })

  it('reads the line of a game: date, time control, result, opening and own colour', async () => {
    const asBlack = game(1_796_141_297, {
      white: { username: 'ben_sample', result: 'checkmated' },
      black: { username: 'anna_example', result: 'win' },
      time_control: '900+10',
    })
    const drawn = game(1_796_000_000, { white: { username: 'anna_example', result: 'repetition' }, black: { username: 'ben_sample', result: 'repetition' }, eco: undefined, pgn: '1. e4 e5' })
    const { fetcher } = server({ [`${API}/games/2026/12`]: { games: [drawn, asBlack] } })

    expect(await fetchLatestGames('Anna_Example', ['2026/12'], { count: 50, blitz: false }, { fetcher })).toEqual([
      {
        source: 'chesscom',
        url: asBlack.url,
        playedAt: '2026-12-01T16:08:17.000Z',
        timeClass: 'rapid',
        timeControl: '900+10',
        result: '0-1',
        eco: 'C50',
        opening: 'Italian Game Giuoco Pianissimo',
        myColor: 'black',
        player: 'anna_example',
      },
      { source: 'chesscom', url: drawn.url, playedAt: '2026-11-30T00:53:20.000Z', timeClass: 'rapid', timeControl: '600', result: '1/2-1/2', eco: null, opening: null, myColor: 'white', player: 'anna_example' },
    ])
  })

  it('reads only the months that can hold games after a moment, and takes only those games', async () => {
    const at = (month: number, day: number) => Date.UTC(2026, month - 1, day, 12) / 1000
    const [october, known, later, december] = [game(at(10, 5)), game(at(11, 10)), game(at(11, 20)), game(at(12, 3))]
    const { asked, fetcher } = server({ [`${API}/games/2026/12`]: { games: [december] }, [`${API}/games/2026/11`]: { games: [known, later] }, [`${API}/games/2026/10`]: { games: [october] }, [`${API}/games/2026/09`]: { games: [] } })
    const months = ['2026/12', '2026/11', '2026/10', '2026/09']

    // As the database returns the time of the newest game known.
    const newer = await fetchLatestGames('anna_example', months, { count: 100, blitz: false }, { fetcher, after: '2026-11-10T12:00:00+00:00' })
    expect(newer.map((item) => item.url)).toEqual([december.url, later.url])
    // The month before is read as well: the site may file a game of the first hours of a month there.
    expect(asked).toEqual([`${API}/games/2026/12`, `${API}/games/2026/11`, `${API}/games/2026/10`])

    asked.length = 0
    const older = await fetchLatestGames('anna_example', months, { count: 50, blitz: false }, { fetcher, before: '2026-11-10T12:00:00+00:00' })
    expect(older.map((item) => item.url)).toEqual([october.url])
    expect(asked).toEqual([`${API}/games/2026/12`, `${API}/games/2026/11`, `${API}/games/2026/10`, `${API}/games/2026/09`])
  })

  it('cuts the moves from the name of an opening, however they are attached', async () => {
    const month = [
      game(1, { eco: 'https://www.chess.com/openings/Reti-Opening-Kings-Indian-Attack...6.Nbd2-Be7' }),
      game(2, { eco: 'https://www.chess.com/openings/Sicilian-Defense-Open-Najdorf-Variation-6.Be3' }),
      game(3, { eco: 'https://www.chess.com/openings/Queens-Pawn-Opening' }),
    ]
    const { fetcher } = server({ [`${API}/games/2026/12`]: { games: month } })
    const games = await fetchLatestGames('anna_example', ['2026/12'], { count: 50, blitz: false }, { fetcher })
    expect(games.map((item) => item.opening)).toEqual(['Queens Pawn Opening', 'Sicilian Defense Open Najdorf Variation', 'Reti Opening Kings Indian Attack'])
  })

  it('leaves out games without a result, without a link to the site, or without the player', async () => {
    const month = [
      game(1, { white: { username: 'anna_example', result: 'aborted' }, black: { username: 'ben_sample', result: 'aborted' } }),
      game(2, { url: 'https://elsewhere.example/game/1' }),
      game(3, { white: { username: 'cara_sample', result: 'win' } }),
      game(4),
    ]
    const { fetcher } = server({ [`${API}/games/2026/12`]: { games: month } })
    expect((await fetchLatestGames('anna_example', ['2026/12'], { count: 50, blitz: false }, { fetcher })).map((item) => item.url)).toEqual([month[3].url])
  })

  it('fails when a month cannot be read, and stops when told to', async () => {
    const { fetcher } = server({ [`${API}/games/2026/12`]: 429 })
    await expect(fetchLatestGames('anna_example', ['2026/12'], { count: 50, blitz: false }, { fetcher })).rejects.toBeInstanceOf(TooManyRequests)
    await expect(fetchLatestGames('anna_example', ['2026/12'], { count: 50, blitz: false }, { fetcher: server({ [`${API}/games/2026/12`]: 503 }).fetcher })).rejects.toThrow('503')

    const stop = new AbortController()
    stop.abort()
    const quiet = server({ [`${API}/games/2026/12`]: { games: [game(1)] } })
    await expect(fetchLatestGames('anna_example', ['2026/12'], { count: 50, blitz: false }, { fetcher: quiet.fetcher, signal: stop.signal })).rejects.toThrow()
    expect(quiet.asked).toEqual([])
  })
})

describe('fetchGamePgn', () => {
  const wanted = game(Date.UTC(2026, 11, 1, 0, 30) / 1000, { pgn: '1. d4 d5' })
  const line = { url: wanted.url!, playedAt: '2026-12-01T00:30:00.000Z' }

  it('reads the month the game ended in once, however many of its games are asked for', async () => {
    const other = game(Date.UTC(2026, 11, 2) / 1000, { pgn: '1. c4' })
    const { fetcher, asked } = server({ [`${API}/games/2026/12`]: { games: [wanted, other] } })
    const cache: MonthCache = new Map()
    expect(await fetchGamePgn('Anna_Example', line, cache, { fetcher })).toBe('1. d4 d5')
    expect(await fetchGamePgn('anna_example', { url: other.url!, playedAt: '2026-12-02T00:00:00.000Z' }, cache, { fetcher })).toBe('1. c4')
    expect(asked).toEqual([`${API}/games/2026/12`])
  })

  it('looks in the months beside it, and gives nothing for a game the site no longer returns', async () => {
    const november = server({ [`${API}/games/2026/12`]: { games: [] }, [`${API}/games/2026/11`]: { games: [wanted] } })
    expect(await fetchGamePgn('anna_example', line, new Map(), { fetcher: november.fetcher })).toBe('1. d4 d5')

    // A month the site does not have answers 404.
    const gone = server({ [`${API}/games/2026/12`]: { games: [] } })
    expect(await fetchGamePgn('anna_example', line, new Map(), { fetcher: gone.fetcher })).toBeNull()
    expect(gone.asked).toEqual([`${API}/games/2026/12`, `${API}/games/2026/11`, `${API}/games/2027/01`])
  })

  it('fails when the site cannot be read', async () => {
    const { fetcher } = server({ [`${API}/games/2026/12`]: 503 })
    await expect(fetchGamePgn('anna_example', line, new Map(), { fetcher })).rejects.toThrow('503')
  })
})
