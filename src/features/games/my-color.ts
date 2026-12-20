import type { Color } from '@/features/board/position'

/** Which side of a game was yours, worked out from the names you play under. */

const STORAGE_KEY = 'rochade.names'

/** "Anna, anna_chess" as a list of names, lower-cased for comparing. */
export function parseNames(text: string): string[] {
  return text.split(/[,;\n]/).map((name) => name.trim().toLowerCase()).filter(Boolean)
}

/** Your colour in a game, or null when neither player or both carry one of your names. */
export function colorByName(names: string[], white: string | null, black: string | null): Color | null {
  const mine = (player: string | null) => player !== null && names.includes(player.trim().toLowerCase())
  if (mine(white) === mine(black)) return null
  return mine(white) ? 'white' : 'black'
}

/** The names as typed on the Settings page; kept in this browser. */
export function readPlayerNames(): string {
  return localStorage.getItem(STORAGE_KEY) ?? ''
}

export function storePlayerNames(text: string): void {
  localStorage.setItem(STORAGE_KEY, text)
}
