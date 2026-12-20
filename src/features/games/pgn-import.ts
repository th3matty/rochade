import { makeFen } from 'chessops/fen'
import { makePgn, parsePgn, startingPosition, type Node, type PgnNodeData } from 'chessops/pgn'
import { makeSanAndPlay, parseSan } from 'chessops/san'
import type { Position } from 'chessops/chess'

/** Reads PGN text with one or many games into rows for the games table. */

export type ImportGame = {
  /** The game re-serialised with its headers, comments and variations. */
  pgn: string
  headers: Record<string, string>
  white: string | null
  black: string | null
  result: string | null
  eco: string | null
  /** ISO date (YYYY-MM-DD); null when the PGN date is missing or incomplete. */
  playedAt: string | null
  /** SHA-256 over players, date, result, starting position and main line. Identifies duplicates. */
  hash: string
}

export type ImportFailure = {
  /** Position of the game in the input, starting at 1. */
  index: number
  white: string | null
  black: string | null
} & ({ reason: 'noMoves' } | { reason: 'badStart' } | { reason: 'illegal'; san: string; ply: number })

export type ImportRead = {
  games: ImportGame[]
  failures: ImportFailure[]
  /** Games that appear more than once in the input; only the first is kept. */
  duplicates: number
}

type IllegalMove = { san: string; ply: number }

/** Plays every line of the tree; returns the first move that is not legal where it stands. */
function findIllegalMove(node: Node<PgnNodeData>, position: Position, ply: number): IllegalMove | null {
  for (const child of node.children) {
    const move = parseSan(position, child.data.san)
    if (!move) return { san: child.data.san, ply }
    const next = position.clone()
    next.play(move)
    const deeper = findIllegalMove(child, next, ply + 1)
    if (deeper) return deeper
  }
  return null
}

function isoDate(value: string | null): string | null {
  const match = value?.match(/^(\d{4})\.(\d{2})\.(\d{2})$/)
  if (!match) return null
  const iso = `${match[1]}-${match[2]}-${match[3]}`
  const date = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function readPgnGames(text: string): Promise<ImportRead> {
  const read: ImportRead = { games: [], failures: [], duplicates: 0 }
  const seen = new Set<string>()

  for (const [offset, game] of parsePgn(text).entries()) {
    const header = (name: string) => {
      const value = game.headers.get(name)?.trim()
      return value && value !== '?' ? value : null
    }
    const who = { index: offset + 1, white: header('White'), black: header('Black') }

    const start = startingPosition(game.headers)
    if (start.isErr) {
      read.failures.push({ ...who, reason: 'badStart' })
      continue
    }
    if (game.moves.children.length === 0) {
      read.failures.push({ ...who, reason: 'noMoves' })
      continue
    }
    const illegal = findIllegalMove(game.moves, start.value, 1)
    if (illegal) {
      read.failures.push({ ...who, reason: 'illegal', ...illegal })
      continue
    }

    const startFen = makeFen(start.value.toSetup())
    const position = start.value
    const mainline: string[] = []
    for (const node of game.moves.mainline()) {
      // Normalised SAN, so "Nf3" and "Nf3!" or "Ngf3" hash alike.
      mainline.push(makeSanAndPlay(position, parseSan(position, node.san)!))
    }
    const playedAt = isoDate(header('Date')) ?? isoDate(header('UTCDate'))
    const result = header('Result')
    const hash = await sha256([who.white, who.black, playedAt, result, startFen, ...mainline].join('|'))
    if (seen.has(hash)) {
      read.duplicates += 1
      continue
    }
    seen.add(hash)

    read.games.push({
      pgn: makePgn(game),
      headers: Object.fromEntries(game.headers),
      white: who.white,
      black: who.black,
      result,
      eco: header('ECO'),
      playedAt,
      hash,
    })
  }
  return read
}

/** Opening name for the library: the Opening header (Lichess) or the name in Chess.com's opening link. */
export function openingName({ opening, ecoUrl }: { opening: string | null; ecoUrl: string | null }): string | null {
  if (opening && opening !== '?') return opening
  const slug = ecoUrl?.match(/^https?:\/\/[^/]+\/openings\/([^/?#]+)/)?.[1]
  return slug ? decodeURIComponent(slug).replaceAll('-', ' ') : null
}
