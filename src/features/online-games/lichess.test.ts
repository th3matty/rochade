import { describe, expect, it } from 'vitest'
import { TooManyRequests, UnknownPlayer } from './chesscom'
import { fetchLichessEvals, fetchLichessGames, fetchLichessPgn, type LichessGame } from './lichess'

const GAMES = 'https://lichess.org/api/games/user/anna_example'

let serial = 0
/** A game as the export returns it, last move at `at` (milliseconds). The names are made up. */
function game(at: number, fields: Partial<LichessGame> = {}): LichessGame {
  serial += 1
  return {
    id: `game${String(serial).padStart(4, '0')}`,
    variant: 'standard',
    speed: 'rapid',
    lastMoveAt: at,
    status: 'resign',
    winner: 'white',
    players: { white: { user: { name: 'Anna_Example', id: 'anna_example' } }, black: { user: { name: 'ben_sample', id: 'ben_sample' } } },
    opening: { eco: 'C50', name: 'Italian Game: Giuoco Pianissimo' },
    moves: 'e4 e5',
    clock: { initial: 600, increment: 5 },
    ...fields,
  }
}

/** Answers every request with `body` and records what was asked and with which headers. */
function server(body: string | number) {
  const asked: { url: string; accept: string | undefined }[] = []
  const fetcher = async (url: string, init?: RequestInit) => {
    asked.push({ url, accept: (init?.headers as Record<string, string> | undefined)?.Accept })
    return typeof body === 'number' ? new Response('', { status: body }) : new Response(body, { status: 200 })
  }
  return { asked, fetcher }
}

const ndjson = (games: LichessGame[]) => games.map((item) => JSON.stringify(item)).join('\n') + '\n'

describe('fetchLichessGames', () => {
  it('asks once, for rapid, classical and correspondence, and reads a line per game', async () => {
    const at = Date.UTC(2026, 11, 12, 12)
    const { asked, fetcher } = server(ndjson([game(at)]))
    const found: number[] = []
    const games = await fetchLichessGames(' Anna_Example ', { count: 50, blitz: false }, { fetcher, onProgress: (count) => found.push(count) })
    expect(asked).toEqual([{ url: `${GAMES}?max=50&perfType=rapid,classical,correspondence&opening=true&evals=true`, accept: 'application/x-ndjson' }])
    expect(games).toEqual([
      {
        game: {
          source: 'lichess',
          url: `https://lichess.org/game${String(serial).padStart(4, '0')}`,
          playedAt: '2026-12-12T12:00:00.000Z',
          timeClass: 'rapid',
          timeControl: '600+5',
          result: '1-0',
          eco: 'C50',
          opening: 'Italian Game: Giuoco Pianissimo',
          myColor: 'white',
          player: 'anna_example',
        },
      },
    ])
    expect(found.at(-1)).toBe(1)
  })

  it('asks for blitz when chosen', async () => {
    const { asked, fetcher } = server('')
    expect(await fetchLichessGames('anna_example', { count: 100, blitz: true }, { fetcher })).toEqual([])
    expect(asked[0].url).toBe(`${GAMES}?max=100&perfType=rapid,classical,correspondence,blitz&opening=true&evals=true`)
  })

  it('reads results, colours and time controls, and leaves out what is no finished game of normal chess', async () => {
    const players = { white: { user: { name: 'ben_sample', id: 'ben_sample' } }, black: { user: { name: 'Anna_Example', id: 'anna_example' } } }
    const { fetcher } = server(
      ndjson([
        game(5, { players, winner: 'black', speed: 'classical', clock: { initial: 1800, increment: 0 } }),
        game(4, { winner: undefined, status: 'draw', speed: 'correspondence', clock: undefined, daysPerTurn: 3, opening: undefined }),
        game(3, { variant: 'chess960' }),
        game(3, { speed: 'bullet' }),
        game(3, { speed: 'blitz' }),
        game(3, { winner: undefined, status: 'aborted' }),
        game(3, { players: { white: {}, black: players.white } }),
        game(3, { id: 'not/an/id' }),
      ]),
    )
    const games = (await fetchLichessGames('anna_example', { count: 50, blitz: false }, { fetcher })).map((item) => item.game)
    expect(games.map(({ result, myColor, timeClass, timeControl, eco, opening }) => ({ result, myColor, timeClass, timeControl, eco, opening }))).toEqual([
      { result: '0-1', myColor: 'black', timeClass: 'classical', timeControl: '1800+0', eco: 'C50', opening: 'Italian Game: Giuoco Pianissimo' },
      { result: '1/2-1/2', myColor: 'white', timeClass: 'correspondence', timeControl: '1/259200', eco: null, opening: null },
    ])
  })

  it('reads a stream that arrives in pieces', async () => {
    const text = ndjson([game(2), game(1)])
    const pieces = [text.slice(0, 40), text.slice(40, 41), text.slice(41)]
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const piece of pieces) controller.enqueue(new TextEncoder().encode(piece))
        controller.close()
      },
    })
    const games = await fetchLichessGames('anna_example', { count: 50, blitz: false }, { fetcher: async () => new Response(body) })
    expect(games).toHaveLength(2)
  })

  it('takes the cards of an analysed game from the analysis of Lichess', async () => {
    // Black's third move allows mate. Lichess gives one entry per move: the evaluation after it, and for a judged move the better one.
    const analysed = game(1, {
      players: { white: { user: { name: 'ben_sample', id: 'ben_sample' } }, black: { user: { name: 'Anna_Example', id: 'anna_example' } } },
      status: 'mate',
      moves: 'e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#',
      analysis: [
        { eval: 20 },
        { eval: 25 },
        { eval: -40, best: 'g1f3', judgment: { name: 'Inaccuracy' } },
        { eval: -30 },
        { eval: -20 },
        { mate: 1, best: 'g7g6', judgment: { name: 'Blunder' } },
        { mate: 0 },
      ],
    })
    const { fetcher } = server(ndjson([analysed, game(0)]))
    const [first, second] = await fetchLichessGames('anna_example', { count: 50, blitz: false }, { fetcher })
    expect(first.found).toEqual({
      marks: { inaccuracies: 0, mistakes: 0, blunders: 1 },
      cards: [
        {
          position: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq -',
          fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3',
          answer: 'g6',
          played: 'Nf6',
          also: [],
          lead_fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3',
          lead_uci: 'f1c4',
        },
      ],
    })
    // A game without an analysis waits for the review here.
    expect(second.found).toBeUndefined()
  })

  it('makes no card in a position already decided, and reads a castling move either way', async () => {
    const moves = 'e4 e5 Nf3 Nc6 Bc4 Bc5 d3 Nf6 Ke2'
    const quiet = Array.from({ length: 8 }, () => ({ eval: 20 }))
    const decided = game(1, { moves, analysis: [...quiet.slice(0, 7), { eval: 900 }, { eval: 500, best: 'e1h1', judgment: { name: 'Mistake' } }] })
    const open = game(1, { moves, analysis: [...quiet, { eval: -80, best: 'e1g1', judgment: { name: 'Mistake' } }] })
    const rookSquare = game(1, { moves, analysis: [...quiet, { eval: -80, best: 'e1h1', judgment: { name: 'Mistake' } }] })
    const { fetcher } = server(ndjson([decided, open, rookSquare]))
    const found = (await fetchLichessGames('anna_example', { count: 50, blitz: false }, { fetcher })).map((item) => item.found)
    expect(found[0]).toEqual({ marks: { inaccuracies: 0, mistakes: 1, blunders: 0 }, cards: [] })
    expect(found[1]?.cards.map((card) => card.answer)).toEqual(['O-O'])
    expect(found[2]?.cards.map((card) => card.answer)).toEqual(['O-O'])
  })

  it('tells an unknown name, too many requests and a failed request apart, and sends no name that cannot be one', async () => {
    await expect(fetchLichessGames('anna_example', { count: 50, blitz: false }, { fetcher: server(404).fetcher })).rejects.toBeInstanceOf(UnknownPlayer)
    await expect(fetchLichessGames('anna_example', { count: 50, blitz: false }, { fetcher: server(429).fetcher })).rejects.toBeInstanceOf(TooManyRequests)
    await expect(fetchLichessGames('anna_example', { count: 50, blitz: false }, { fetcher: server(503).fetcher })).rejects.toThrow('503')
    const { asked, fetcher } = server('')
    await expect(fetchLichessGames('anna/../x', { count: 50, blitz: false }, { fetcher })).rejects.toBeInstanceOf(UnknownPlayer)
    expect(asked).toEqual([])
  })
})

describe('fetchLichessPgn', () => {
  it('reads one game by its address, and gives null for a game that is gone', async () => {
    const { asked, fetcher } = server('1. e4 e5 1-0')
    expect(await fetchLichessPgn('https://lichess.org/abcd1234', { fetcher })).toBe('1. e4 e5 1-0')
    expect(asked[0].url).toBe('https://lichess.org/game/export/abcd1234?clocks=false&evals=false')
    expect(await fetchLichessPgn('https://lichess.org/abcd1234', { fetcher: server(404).fetcher })).toBeNull()
    expect(await fetchLichessPgn('https://lichess.org/../x', { fetcher })).toBeNull()
    await expect(fetchLichessPgn('https://lichess.org/abcd1234', { fetcher: server(429).fetcher })).rejects.toBeInstanceOf(TooManyRequests)
  })
})

describe('fetchLichessEvals', () => {
  it('reads the analysis of one game as an evaluation per position, and gives null without one', async () => {
    const analysed = JSON.stringify({ moves: 'e4 e5 Qh5', analysis: [{ eval: 20 }, { eval: 25, best: 'e7e5' }, { mate: -3 }] })
    const { asked, fetcher } = server(analysed)
    expect(await fetchLichessEvals('https://lichess.org/abcd1234', { fetcher })).toEqual([
      { score: { type: 'cp', value: 0 } },
      { score: { type: 'cp', value: 20 }, best: 'e7e5' },
      { score: { type: 'cp', value: 25 } },
      { score: { type: 'mate', value: -3 } },
    ])
    expect(asked[0].url).toBe('https://lichess.org/game/export/abcd1234?evals=true&clocks=false')
    expect(await fetchLichessEvals('https://lichess.org/abcd1234', { fetcher: server(JSON.stringify({ moves: 'e4 e5' })).fetcher })).toBeNull()
    expect(await fetchLichessEvals('https://lichess.org/abcd1234', { fetcher: server(404).fetcher })).toBeNull()
  })
})

describe('fetchLichessGames within a span', () => {
  it('names the moment after or before which games are wanted', async () => {
    const { asked, fetcher } = server('')
    await fetchLichessGames('anna_example', { count: 100, blitz: false }, { fetcher, after: '2026-12-12T12:00:00+00:00' })
    await fetchLichessGames('anna_example', { count: 50, blitz: false }, { fetcher, before: '2026-12-01T00:00:00.000Z' })
    expect(asked.map((request) => request.url.split('evals=true')[1])).toEqual([`&since=${Date.UTC(2026, 11, 12, 12) + 1}`, `&until=${Date.UTC(2026, 11, 1) - 1}`])
  })
})
