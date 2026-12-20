import { describe, expect, it } from 'vitest'
import { openingName, readPgnGames } from './pgn-import'

const daily = `[Event "Let's Play!"]
[Site "Chess.com"]
[Date "2026.11.30"]
[White "Alice"]
[Black "Bob"]
[Result "*"]
[ECO "B01"]
[ECOUrl "https://www.chess.com/openings/Scandinavian-Defense-Modern-Variation-3.Nf3"]

1. e4 d5 2. exd5 Nf6 3. Nf3 Nxd5 *`

const annotated = `[Event "Club"]
[Date "2026.??.??"]
[White "Carol"]
[Black "?"]
[Result "1-0"]
[Opening "Italian Game"]

1. e4 {best by test} e5 (1... c5 2. Nf3 (2. c3)) 2. Nf3 Nc6 3. Bc4 1-0`

describe('readPgnGames', () => {
  it('reads an unfinished Chess.com daily game with its headers', async () => {
    const { games, failures } = await readPgnGames(daily)
    expect(failures).toEqual([])
    expect(games).toHaveLength(1)
    expect(games[0]).toMatchObject({
      white: 'Alice',
      black: 'Bob',
      result: '*',
      eco: 'B01',
      playedAt: '2026-11-30',
    })
    expect(games[0].headers.Site).toBe('Chess.com')
    expect(games[0].hash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('reads several games and keeps variations and comments in the stored PGN', async () => {
    const { games, failures } = await readPgnGames(`${daily}\n\n${annotated}\n`)
    expect(failures).toEqual([])
    expect(games.map((game) => game.white)).toEqual(['Alice', 'Carol'])
    expect(games[1].black).toBeNull()
    expect(games[1].playedAt).toBeNull()
    expect(games[1].pgn).toContain('best by test')
    expect(games[1].pgn).toContain('1... c5')
  })

  it('reports which game failed and why, and still reads the others', async () => {
    const broken = '[White "Dan"]\n[Black "Eve"]\n\n1. e4 e5 2. Ke3 *'
    const { games, failures } = await readPgnGames(`${daily}\n\n${broken}\n\n${annotated}`)
    expect(games).toHaveLength(2)
    expect(failures).toEqual([{ index: 2, white: 'Dan', black: 'Eve', reason: 'illegal', san: 'Ke3', ply: 3 }])
  })

  it('reports an illegal move inside a variation', async () => {
    const { games, failures } = await readPgnGames('1. e4 e5 (1... Ke7) 2. Nf3 *')
    expect(games).toEqual([])
    expect(failures).toEqual([{ index: 1, white: null, black: null, reason: 'illegal', san: 'Ke7', ply: 2 }])
  })

  it('reports games without moves and unusable starting positions', async () => {
    const noMoves = '[White "Dan"]\n[Black "Eve"]\n[Result "1-0"]\n\n1-0'
    const badStart = '[FEN "8/8/8/8/8/8/8/8 w - - 0 1"]\n[SetUp "1"]\n\n1. e4 *'
    const { games, failures } = await readPgnGames(`${noMoves}\n\n${badStart}`)
    expect(games).toEqual([])
    expect(failures.map((failure) => failure.reason)).toEqual(['noMoves', 'badStart'])
  })

  it('finds nothing in empty input and reports plain text as a game without moves', async () => {
    expect(await readPgnGames('  ')).toEqual({ games: [], failures: [], duplicates: 0 })
    const { games, failures } = await readPgnGames('hello there')
    expect(games).toEqual([])
    expect(failures.map((failure) => failure.reason)).toEqual(['noMoves'])
  })

  it('gives the same hash to the same game whatever its comments, and counts repeats in one input', async () => {
    const plain = await readPgnGames(annotated.replace(' {best by test}', ''))
    const twice = await readPgnGames(`${annotated}\n\n${annotated}`)
    expect(twice.games).toHaveLength(1)
    expect(twice.duplicates).toBe(1)
    expect(plain.games[0].hash).toBe(twice.games[0].hash)
  })

  it('gives different hashes to games that differ in moves, players or result', async () => {
    const base = (await readPgnGames(daily)).games[0].hash
    const longer = (await readPgnGames(daily.replace('Nxd5 *', 'Nxd5 4. d4 *'))).games[0].hash
    const otherPlayer = (await readPgnGames(daily.replace('Bob', 'Bert'))).games[0].hash
    const finished = (await readPgnGames(daily.replaceAll('*', '1-0'))).games[0].hash
    expect(new Set([base, longer, otherPlayer, finished]).size).toBe(4)
  })

  it('ignores dates that are not real calendar days', async () => {
    const { games } = await readPgnGames(daily.replace('2026.11.30', '2026.13.45'))
    expect(games[0].playedAt).toBeNull()
  })
})

describe('openingName', () => {
  it('prefers the Opening header', () => {
    expect(openingName({ opening: 'Italian Game', ecoUrl: null })).toBe('Italian Game')
  })

  it('derives the name from a Chess.com opening link', () => {
    const ecoUrl = 'https://www.chess.com/openings/Scandinavian-Defense-Modern-Variation-3.Nf3'
    expect(openingName({ opening: null, ecoUrl })).toBe('Scandinavian Defense Modern Variation 3.Nf3')
  })

  it('is null when neither is known', () => {
    expect(openingName({ opening: null, ecoUrl: null })).toBeNull()
    expect(openingName({ opening: '?', ecoUrl: 'not a url' })).toBeNull()
  })
})
