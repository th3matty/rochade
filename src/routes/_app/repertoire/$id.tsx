import { createFileRoute, Link } from '@tanstack/react-router'
import { InfoIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { lineEnd, moveNumber, ROOT, stepFrom } from '@/features/analysis/game-tree'
import { MoveList } from '@/features/analysis/move-list'
import { useTreeKeys } from '@/features/analysis/use-tree-keys'
import { Board } from '@/features/board/board'
import { viewPosition, type PositionView, type PromotionPiece } from '@/features/board/position'
import { MoveNotes } from '@/features/repertoire/move-notes'
import { PgnPanel } from '@/features/repertoire/pgn-panel'
import { TryOut } from '@/features/repertoire/try-out'
import { chooseAction, confirmAction, toast } from '@/lib/feedback'
import {
  useAddRepertoireMove,
  useDeleteRepertoireMove,
  useRepertoireMoves,
  useReorderRepertoireMoves,
  useRepertoires,
  useUpdateRepertoireMove,
} from '@/features/repertoire/repertoire-api'
import { buildRepertoireTree, epdOf, lineText, planMove, planReorder, transpositions } from '@/features/repertoire/repertoire-tree'

export const Route = createFileRoute('/_app/repertoire/$id')({
  // `at` is a position (as EPD) to open the repertoire on, e.g. from a game's repertoire check.
  validateSearch: (search: Record<string, unknown>): { at?: string } => (typeof search.at === 'string' && search.at ? { at: search.at } : {}),
  component: RepertoireEditor,
})

const NO_ROWS: never[] = []

function RepertoireEditor() {
  const { t } = useTranslation()
  const { id } = Route.useParams()
  const repertoires = useRepertoires()
  const repertoire = repertoires.data?.find((item) => item.id === id)
  const moves = useRepertoireMoves(id)
  const addMove = useAddRepertoireMove(id)
  const deleteMove = useDeleteRepertoireMove(id)
  const updateMove = useUpdateRepertoireMove(id)
  const reorder = useReorderRepertoireMoves(id)

  const built = useMemo(() => buildRepertoireTree(moves.data ?? NO_ROWS), [moves.data])
  const { tree, rowIds, nodeOf } = built
  // The cursor is kept as a row id, so it survives the tree being rebuilt after every change.
  // Undefined until a move is picked on this page; until then the position asked for in the address shows.
  const [cursorRow, setCursorRow] = useState<string | null | undefined>(undefined)
  const { at } = Route.useSearch()
  const asked = useMemo(() => (at ? tree.nodes.find((item) => epdOf(item.fen) === at)?.id : undefined), [at, tree])
  // A move just played is shown as soon as the tree has it. Should saving it fail, it leaves the
  // tree again and the board is back on the move before.
  const [played, setPlayed] = useState<string | null>(null)
  const shownRow = played && nodeOf.has(played) ? played : cursorRow
  const cursor = shownRow === undefined ? (asked ?? ROOT) : (shownRow && nodeOf.get(shownRow)) || ROOT
  const node = tree.nodes[cursor]
  const view = useMemo(() => viewPosition(node.fen) as PositionView, [node.fen])
  const lastMove = useMemo<[string, string] | undefined>(
    () => (node.from && node.to ? [node.from, node.to] : undefined),
    [node.from, node.to],
  )
  const moveCursor = (rowId: string | null) => {
    setPlayed(null)
    setCursorRow(rowId)
  }
  const goTo = (nodeId: number) => moveCursor(rowIds[nodeId] ?? null)
  /** Trying out is on: the row it started from, null for the first position. Undefined while it is off. */
  const [tryFrom, setTryFrom] = useState<string | null | undefined>(undefined)
  // While moves are tried out the keys walk those moves, not the repertoire's.
  useTreeKeys((to) => (tryFrom === undefined ? goTo(stepFrom(tree, cursor, to)) : undefined))

  function onMove(from: string, to: string, promotion?: PromotionPiece) {
    const plan = planMove(tree, cursor, from, to, promotion)
    if (!plan) return
    if ('existing' in plan) return goTo(plan.existing)
    // The move is on the board at once and saved behind the scenes. Waiting for the server
    // first would put the piece back on its square and move it again a moment later.
    const rowId = crypto.randomUUID()
    const parent = rowIds[cursor] ?? null
    setCursorRow(parent)
    setPlayed(rowId)
    addMove.add({ ...plan.insert, id: rowId, parent_id: parent })
  }

  async function onDelete() {
    const rowId = rowIds[cursor]
    if (!rowId) return
    let following = 0
    const count = (nodeId: number) => tree.nodes[nodeId].children.forEach((child) => ((following += 1), count(child)))
    count(cursor)
    const move = lineText(tree, cursor)
    const title = t('repertoire.confirmDeleteMove', { move })
    if (following === 0) {
      if (!(await confirmAction({ title, description: t('repertoire.confirmDeleteOne'), confirm: t('repertoire.delete'), destructive: true }))) return
    } else {
      // With moves after it there are two ways: the move with all that follows, or only the end
      // of its line, which trims the line back one move at a time.
      const end = tree.nodes[lineEnd(tree, cursor)]
      const last = `${moveNumber(end.ply)} ${end.san}`
      const choice = await chooseAction({
        title,
        description: t('repertoire.confirmDeleteChoice', { count: following, last }),
        confirm: t('repertoire.deleteAll', { count: following + 1 }),
        other: t('repertoire.deleteLast', { last }),
        destructive: true,
      })
      if (!choice) return
      if (choice === 'other') return deleteMove.mutate(rowIds[end.id]!, { onSuccess: () => toast(t('repertoire.deletedMoves', { count: 1 })) })
    }
    const parent = node.parent ?? ROOT
    deleteMove.mutate(rowId, {
      onSuccess: () => {
        moveCursor(rowIds[parent] ?? null)
        toast(t('repertoire.deletedMoves', { count: following + 1 }))
      },
    })
  }

  if (repertoires.isPending || moves.isPending) return <p className="text-sm text-muted-foreground">{t('repertoire.loading')}</p>
  if (repertoires.isError || moves.isError) return <p role="alert" className="text-sm text-destructive">{t('repertoire.loadError')}</p>
  if (!repertoire) return <p role="alert" className="text-sm text-destructive">{t('repertoire.notFound')}</p>

  if (tryFrom !== undefined) {
    const from = tryFrom === null ? ROOT : nodeOf.get(tryFrom)
    // The move it started from is gone: there is nothing left to try from.
    if (from !== undefined) return <TryOut key={tryFrom ?? ''} repertoireId={id} color={repertoire.color} built={built} from={from} onClose={() => setTryFrom(undefined)} />
  }

  const others = transpositions(tree, cursor)
  const row = built.rows[cursor]
  const siblings = tree.nodes[node.parent ?? ROOT].children
  const place = siblings.indexOf(cursor)
  const atStart = node.parent === null
  const atEnd = node.children.length === 0
  const moveCount = tree.nodes.length - 1

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 lg:flex-row lg:gap-6">
      <div className="w-full max-w-[560px] self-center lg:self-start">
        <Board
          fen={view.fen}
          orientation={repertoire.color}
          turn={view.turn}
          inCheck={view.inCheck}
          dests={view.dests}
          lastMove={lastMove}
          shapes={row?.shapes}
          onShapesChange={row ? (shapes) => updateMove.mutate({ id: row.id, patch: { shapes } }) : undefined}
          onMove={onMove}
        />
      </div>

      <aside className="flex w-full min-w-0 flex-1 flex-col lg:min-w-64 gap-4">
        <div>
          <div className="flex items-center justify-between">
            <Link to="/repertoire" className="text-xs text-muted-foreground hover:underline">‹ {t('repertoire.back')}</Link>
            <Link to="/repertoire/$id/learn" params={{ id }} className="text-sm font-medium hover:underline">
              {t('repertoire.learn')} ›
            </Link>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <h1 className="text-xl font-semibold" data-testid="repertoire-name">{repertoire.name}</h1>
            <span className="text-sm text-muted-foreground">
              {t(`repertoire.${repertoire.color}`)} · {t('repertoire.moveCount', { count: moveCount })}
            </span>
          </div>
          {/* Opens by tap or click, so it works on a phone, where nothing can be hovered. */}
          <details className="mt-2 rounded-lg border px-3 py-2 text-sm" data-testid="variations-hint">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
              <InfoIcon className="size-4 shrink-0" aria-hidden />
              {t('repertoire.hint.title')}
            </summary>
            <div className="mt-2 flex flex-col gap-2 text-muted-foreground">
              <p>{t('repertoire.hint.add')}</p>
              <p>{t('repertoire.hint.join')}</p>
              <p>{t('repertoire.hint.train')}</p>
            </div>
          </details>
        </div>

        <section className="rounded-lg border p-4">
          {moveCount > 0 ? (
            <MoveList tree={tree} cursor={cursor} onSelect={goTo} />
          ) : (
            <p className="text-sm text-muted-foreground">{t('repertoire.noMoves')}</p>
          )}
          <div className="mt-3 flex flex-wrap gap-1">
            <Button variant="outline" size="sm" aria-label={t('analysis.first')} disabled={atStart} onClick={() => goTo(ROOT)}>«</Button>
            <Button variant="outline" size="sm" aria-label={t('analysis.previous')} disabled={atStart} onClick={() => goTo(stepFrom(tree, cursor, 'previous'))}>‹</Button>
            <Button variant="outline" size="sm" aria-label={t('analysis.next')} disabled={atEnd} onClick={() => goTo(stepFrom(tree, cursor, 'next'))}>›</Button>
            <Button variant="outline" size="sm" aria-label={t('analysis.last')} disabled={atEnd} onClick={() => goTo(stepFrom(tree, cursor, 'last'))}>»</Button>
            <Button variant="outline" size="sm" className="ml-auto" onClick={() => setTryFrom(rowIds[cursor] ?? null)}>
              {t('repertoire.tryOut.start')}
            </Button>
            <Button variant="outline" size="sm" disabled={atStart || deleteMove.isPending} onClick={() => void onDelete()}>
              {t('repertoire.deleteMove')}
            </Button>
          </div>
          {!atStart && siblings.length > 1 ? (
            <div className="mt-2 flex items-center gap-1 text-sm" data-testid="reorder">
              <span className="mr-auto text-muted-foreground">
                {place === 0 ? t('repertoire.isMainLine') : t('repertoire.isVariation', { place: place + 1, count: siblings.length })}
              </span>
              <Button variant="outline" size="sm" disabled={place === 0 || reorder.isPending} onClick={() => reorder.mutate(planReorder(built, cursor, -1))}>
                ↑ {t('repertoire.moveUp')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={place === siblings.length - 1 || reorder.isPending}
                onClick={() => reorder.mutate(planReorder(built, cursor, 1))}
              >
                ↓ {t('repertoire.moveDown')}
              </Button>
            </div>
          ) : null}
          {addMove.isError || deleteMove.isError || updateMove.isError || reorder.isError ? <p role="alert" className="mt-2 text-sm text-destructive">{t('repertoire.saveError')}</p> : null}
        </section>

        {row ? <MoveNotes key={row.id} row={row} onChange={(patch) => updateMove.mutate({ id: row.id, patch })} /> : null}

        {others.length > 0 ? (
          <section className="rounded-lg border p-4 text-sm" data-testid="transpositions">
            <h2 className="mb-1 font-medium">{t('repertoire.transposition')}</h2>
            <ul>
              {others.map((other) => (
                <li key={other}>
                  <button type="button" className="rounded px-1 text-left hover:bg-muted" onClick={() => goTo(other)}>
                    {lineText(tree, other)}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <PgnPanel repertoireId={id} name={repertoire.name} built={built} />
      </aside>
    </div>
  )
}
