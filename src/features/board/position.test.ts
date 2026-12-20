import { describe, expect, it } from 'vitest'
import { INITIAL_FEN, lineToSan, parsePgnTree, playMove, viewPosition, type ParsedMove } from './position'

describe('viewPosition', () => {
  it('describes the starting position', () => {
    const view = viewPosition(INITIAL_FEN)
    expect(view?.turn).toBe('white')
    expect(view?.inCheck).toBe(false)
    expect(view?.dests.get('e2')).toEqual(expect.arrayContaining(['e3', 'e4']))
    expect(view?.dests.has('e1')).toBe(false)
  })

  it('rejects malformed and illegal positions', () => {
    expect(viewPosition('not a fen')).toBeNull()
    expect(viewPosition('8/8/8/8/8/8/8/8 w - - 0 1')).toBeNull()
  })
})

describe('playMove', () => {
  it('plays a legal move and reports it in SAN', () => {
    const result = playMove(INITIAL_FEN, 'g1', 'f3')
    expect(result?.san).toBe('Nf3')
    expect(result?.fen).toBe('rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1')
  })

  it('returns null for an illegal move', () => {
    expect(playMove(INITIAL_FEN, 'e2', 'e5')).toBeNull()
  })

  it('castles when the king is moved two squares', () => {
    const fen = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4'
    expect(playMove(fen, 'e1', 'g1')?.san).toBe('O-O')
  })

  it('promotes to a queen unless another piece is chosen', () => {
    const fen = '8/P7/8/8/8/8/8/k6K w - - 0 1'
    expect(playMove(fen, 'a7', 'a8')?.san).toBe('a8=Q+')
    expect(playMove(fen, 'a7', 'a8', 'knight')?.san).toBe('a8=N')
    expect(playMove(fen, 'a7', 'a8', 'rook')?.san).toBe('a8=R+')
  })

  it('ignores the promotion piece for other moves', () => {
    expect(playMove(INITIAL_FEN, 'e2', 'e4', 'knight')?.san).toBe('e4')
  })
})

describe('lineToSan', () => {
  it('converts an engine line', () => {
    expect(lineToSan(INITIAL_FEN, ['e2e4', 'e7e5', 'g1f3'])).toEqual(['e4', 'e5', 'Nf3'])
  })

  it('stops at the first move that is not legal', () => {
    expect(lineToSan(INITIAL_FEN, ['e2e4', 'e2e4'])).toEqual(['e4'])
  })
})

describe('parsePgnTree', () => {
  const unfinished = `[Event "Example"]
[Site "Chess.com"]
[White "Alice"]
[Black "Bob"]
[Result "*"]
[ECO "B01"]

1. e4 d5 2. exd5 Nf6 3. Nf3 Nxd5 4. d4 Bf5 5. Bd3 Bg4 6. h3 Bh5 7. c4 Nf6 8. Be3
e6 9. Nbd2 Be7 10. O-O O-O *`

  function mainline(moves: ParsedMove[]): ParsedMove[] {
    const line: ParsedMove[] = []
    for (let move = moves.at(0); move; move = move.children.at(0)) line.push(move)
    return line
  }

  it('reads headers and the main line of an unfinished game', () => {
    const game = parsePgnTree(unfinished)
    if ('error' in game) throw new Error('expected a game')
    expect(game.white).toBe('Alice')
    expect(game.black).toBe('Bob')
    expect(game.result).toBe('*')
    const line = mainline(game.moves)
    expect(line).toHaveLength(20)
    expect(line.at(0)).toMatchObject({ san: 'e4', from: 'e2', to: 'e4' })
    expect(line.at(18)).toMatchObject({ san: 'O-O', from: 'e1', to: 'g1' })
    expect(line.at(-1)).toMatchObject({ san: 'O-O', from: 'e8', to: 'g8' })
  })

  it('reads variations, comments and annotation glyphs', () => {
    const game = parsePgnTree('{A classic} 1. e4! {best by test [%clk 0:05:00]} e5 (1... c5 {Sicilian} 2. Nf3 (2. c3)) 2. Nf3 {[%eval 0.3]}')
    if ('error' in game) throw new Error('expected a game')
    expect(game.comments).toEqual(['A classic'])
    expect(game.white).toBeUndefined()
    const e4 = game.moves[0]
    expect(e4).toMatchObject({ san: 'e4', nags: [1], comments: ['best by test'] })
    expect(e4.children.map((move) => move.san)).toEqual(['e5', 'c5'])
    const c5 = e4.children[1]
    expect(c5.comments).toEqual(['Sicilian'])
    expect(c5.children.map((move) => move.san)).toEqual(['Nf3', 'c3'])
    expect(mainline(game.moves).map((move) => move.san)).toEqual(['e4', 'e5', 'Nf3'])
    expect(mainline(game.moves).at(-1)?.comments).toEqual([])
  })

  it('reports the first illegal move, also inside a variation', () => {
    expect(parsePgnTree('1. e4 e5 2. Ke3')).toEqual({ error: 'illegal', san: 'Ke3', ply: 3 })
    expect(parsePgnTree('1. e4 e5 (1... Ke7) 2. Nf3')).toEqual({ error: 'illegal', san: 'Ke7', ply: 2 })
  })

  it('rejects text without moves', () => {
    expect(parsePgnTree('hello there')).toEqual({ error: 'empty' })
    expect(parsePgnTree('')).toEqual({ error: 'empty' })
  })
})
