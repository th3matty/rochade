import { useEffect, useRef, type ReactNode } from 'react'
import { glyphs, moveNumber, ROOT, type GameTree } from './game-tree'
import { MARK_GLYPH, type Mark } from './review'

type Props = {
  tree: GameTree
  /** Id of the node on the board. */
  cursor: number
  onSelect: (cursor: number) => void
  /** Review marks by node id; shown after the move as ?!, ? or ??. */
  marks?: Map<number, Mark>
  markLabel?: (mark: Mark) => string
  /** One move to point out, such as the first move off the repertoire, with what to say about it. */
  flag?: { id: number; label: string }
  /** Whose move it is where a list holds two kinds: each kind gets its colour, and a move of one's own a dotted line under it. */
  tone?: (id: number) => MoveTone | undefined
}

/** A move of the line that was given, or one the reader added. */
export type MoveTone = 'book' | 'own'

/** The colours of the two kinds, also for a legend beside the list. */
export const TONE_TEXT: Record<MoveTone, string> = {
  book: 'text-emerald-700 dark:text-emerald-400',
  own: 'text-blue-700 underline decoration-dotted underline-offset-4 dark:text-blue-400',
}

/**
 * The game as text: the main line flows, variations are indented beneath the move they replace,
 * comments sit between the moves. The move that led to the current position is highlighted.
 */
export function MoveList({ tree, cursor, onSelect, marks, markLabel, flag, tone }: Props) {
  const currentRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  const comment = (key: string, texts: string[]) =>
    texts.length > 0 ? (
      <span key={key} className="text-muted-foreground italic">
        {texts.join(' ')}{' '}
      </span>
    ) : null

  /** One line of moves starting at `first`, with the variations that branch off along the way. */
  function line(first: number): ReactNode[] {
    const parts: ReactNode[] = []
    // A black move needs its number again after anything that interrupts the flow.
    let numberNext = true
    for (let id: number | undefined = first; id !== undefined; id = tree.nodes[id].children.at(0)) {
      const node = tree.nodes[id]
      const current = id === cursor
      const mark = marks?.get(id)
      const kind = tone?.(id)
      if (node.before.length > 0) numberNext = true
      parts.push(comment(`b${id}`, node.before))
      parts.push(
        <span key={id} className="inline-flex items-baseline gap-0.5">
          {numberNext || node.ply % 2 === 1 ? <span className="text-muted-foreground">{moveNumber(node.ply)}</span> : null}
          <button
            ref={current ? currentRef : undefined}
            type="button"
            aria-current={current ? 'step' : undefined}
            onClick={() => onSelect(node.id)}
            data-tone={kind}
            className={`rounded px-1 hover:bg-muted aria-[current=step]:bg-primary aria-[current=step]:text-primary-foreground ${kind ? TONE_TEXT[kind] : 'text-foreground'}`}
          >
            {node.san}
            {glyphs(node.nags)}
            {mark ? (
              <span className="ml-0.5 font-bold" title={markLabel?.(mark)} data-mark={mark}>
                {MARK_GLYPH[mark]}
              </span>
            ) : null}
          </button>
          {flag?.id === id ? (
            <span className="rounded bg-amber-200 px-1 text-xs text-amber-950" title={flag.label} aria-label={flag.label} data-testid="move-flag">
              ⚑
            </span>
          ) : null}
        </span>,
        ' ',
      )
      parts.push(comment(`c${id}`, node.comments))
      // Alternatives to this move are the other children of its parent; they are shown after the main choice.
      const siblings = tree.nodes[node.parent ?? ROOT].children
      const variations = siblings[0] === id ? siblings.slice(1) : []
      for (const variation of variations) {
        parts.push(
          <div key={`v${variation}`} data-testid="variation" className="my-0.5 ml-2 border-l-2 pl-2 text-muted-foreground">
            {line(variation)}
          </div>,
        )
      }
      numberNext = node.comments.length > 0 || variations.length > 0
    }
    return parts
  }

  const root = tree.nodes[ROOT]
  return (
    <div className="max-h-80 overflow-y-auto text-sm leading-6" data-testid="moves">
      {comment('intro', root.comments)}
      {root.children.length > 0 ? line(root.children[0]) : null}
    </div>
  )
}
