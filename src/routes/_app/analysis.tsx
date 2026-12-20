import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { EvalBar } from '@/features/analysis/eval-bar'
import { EvalGraph, type GraphPoint } from '@/features/analysis/eval-graph'
import { moveNumber, ROOT } from '@/features/analysis/game-tree'
import { MoveList } from '@/features/analysis/move-list'
import { markMoves, summarize, type Mark } from '@/features/analysis/review'
import { useGame } from '@/features/analysis/use-game'
import { useReview } from '@/features/analysis/use-review'
import { Board, type Arrow } from '@/features/board/board'
import { lineToSan, type Color } from '@/features/board/position'
import { formatScore, scoreForWhite } from '@/features/engine/uci'
import { useAnalysis } from '@/features/engine/use-analysis'
import { useStoredGame } from '@/features/games/games-api'

export const Route = createFileRoute('/_app/analysis')({
  // ?game=<id> opens a game from the library.
  validateSearch: (search: Record<string, unknown>): { game?: string } =>
    typeof search.game === 'string' && search.game ? { game: search.game } : {},
  component: Analysis,
})

const LINE_LENGTH = 8

function Analysis() {
  const { t } = useTranslation()
  const game = useGame()
  const [orientation, setOrientation] = useState<Color>('white')
  const [engineOn, setEngineOn] = useState(true)
  const [input, setInput] = useState('')
  const [inputError, setInputError] = useState<string | null>(null)
  const { view, tree } = game

  // The main line is what a review covers: the starting position and every position after it.
  const mainline = useMemo(() => {
    const ids = [ROOT]
    for (let next = tree.nodes[ROOT].children.at(0); next !== undefined; next = tree.nodes[next].children.at(0)) ids.push(next)
    return ids
  }, [tree])
  const fens = useMemo(() => mainline.map((id) => tree.nodes[id].fen), [mainline, tree])
  const firstPly = tree.nodes[ROOT].ply + 1
  const review = useReview({ fens, firstPly, version: game.version, gameId: game.sourceId })
  const reviewed = useMemo(() => {
    if (!review.evals) return null
    const moveMarks = markMoves(review.evals, firstPly)
    const marks = new Map<number, Mark>()
    moveMarks.forEach((mark, index) => mark && marks.set(mainline[index + 1], mark))
    const points: GraphPoint[] = review.evals.map((_entry, index) => {
      const node = tree.nodes[mainline[index]]
      return { move: node.san ? `${moveNumber(node.ply)} ${node.san}` : undefined, mark: index > 0 ? moveMarks[index - 1] : null }
    })
    return { marks, points, summary: summarize(moveMarks, firstPly) }
  }, [review.evals, firstPly, mainline, tree])

  // The live engine rests while a review runs, so the two do not compete for the processor.
  const analysis = useAnalysis(view.fen, engineOn && review.status !== 'running')

  const { game: gameId } = Route.useSearch()
  const stored = useStoredGame(gameId)
  const storedGame = stored.data
  const { load } = game
  useEffect(() => {
    if (storedGame) load(storedGame.pgn, storedGame.id)
    // `load` only dispatches; it is a new function on every render but always does the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedGame])
  const storedMissing = gameId !== undefined && (stored.isError || storedGame === null)

  const score = analysis.info ? scoreForWhite(analysis.info.score, view.turn) : null
  const bestMove = analysis.info?.pv[0]
  const arrows = useMemo<Arrow[]>(
    () => (bestMove ? [{ from: bestMove.slice(0, 2), to: bestMove.slice(2, 4) }] : []),
    [bestMove],
  )
  const line = analysis.info ? lineToSan(view.fen, analysis.info.pv.slice(0, LINE_LENGTH)) : []

  function onLoad(event: FormEvent) {
    event.preventDefault()
    const result = game.load(input)
    if (result.ok) {
      setInput('')
      setInputError(null)
    } else if (result.reason === 'illegal') {
      setInputError(t('analysis.illegalMove', { san: result.san, number: Math.ceil(result.ply / 2) }))
    } else {
      setInputError(t('analysis.invalidInput'))
    }
  }

  const { cursor, goTo, step, atStart, atEnd } = game
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return
      if (event.key === 'ArrowLeft') step('previous')
      else if (event.key === 'ArrowRight') step('next')
      else if (event.key === 'ArrowUp') step('variationBefore')
      else if (event.key === 'ArrowDown') step('variationAfter')
      else if (event.key === 'Home') step('first')
      else if (event.key === 'End') step('last')
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // `step` only dispatches; it is a new function on every render but always does the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const hasMoves = tree.nodes.length > 1
  const { white, black, result } = game.players

  return (
    <div className="mx-auto flex max-w-5xl gap-6">
      <div className="flex w-full max-w-[560px] gap-2 self-start">
        <EvalBar score={score} orientation={orientation} />
        <Board
          fen={view.fen}
          orientation={orientation}
          turn={view.turn}
          inCheck={view.inCheck}
          dests={view.dests}
          lastMove={game.lastMove}
          arrows={arrows}
          onMove={game.move}
        />
      </div>

      <aside className="flex min-w-64 flex-1 flex-col gap-4">
        {storedMissing ? <p role="alert" className="text-sm text-destructive">{t('analysis.gameNotFound')}</p> : null}
        <section className="rounded-lg border p-4">
          <div className="flex items-baseline justify-between">
            <span className="font-mono text-2xl font-semibold" data-testid="score">
              {score ? formatScore(score) : '–'}
            </span>
            <span className="text-xs text-muted-foreground">
              {analysis.status === 'running' && analysis.info ? t('analysis.depth', { depth: analysis.info.depth }) : t(`analysis.status.${analysis.status}`)}
            </span>
          </div>
          <p className="mt-2 min-h-10 text-sm" data-testid="line">{line.join(' ')}</p>
          <p className="mt-2 text-xs text-muted-foreground">{t(`analysis.build.${analysis.build}`)}</p>
        </section>

        <section className="rounded-lg border p-4">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-medium" data-testid="players">
              {white || black ? `${white ?? '?'} – ${black ?? '?'}` : t('analysis.moves')}
            </h2>
            {result ? <span className="text-xs text-muted-foreground">{result}</span> : null}
          </div>
          {hasMoves ? (
            <MoveList
              tree={tree}
              cursor={cursor}
              onSelect={goTo}
              marks={reviewed?.marks}
              markLabel={(mark) => t(`analysis.review.${mark}`, { count: 1 })}
            />
          ) : (
            <p className="text-sm text-muted-foreground">{t('analysis.noMoves')}</p>
          )}
          <div className="mt-3 flex gap-1">
            <Button variant="outline" size="sm" aria-label={t('analysis.first')} disabled={atStart} onClick={() => step('first')}>«</Button>
            <Button variant="outline" size="sm" aria-label={t('analysis.previous')} disabled={atStart} onClick={() => step('previous')}>‹</Button>
            <Button variant="outline" size="sm" aria-label={t('analysis.next')} disabled={atEnd} onClick={() => step('next')}>›</Button>
            <Button variant="outline" size="sm" aria-label={t('analysis.last')} disabled={atEnd} onClick={() => step('last')}>»</Button>
          </div>
        </section>

        {hasMoves ? (
          <section className="flex flex-col gap-3 rounded-lg border p-4" data-testid="review">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium">{t('analysis.review.title')}</h2>
              {review.status === 'running' && review.progress ? (
                <span className="text-xs text-muted-foreground" role="status">
                  {t('analysis.review.running', review.progress)}
                </span>
              ) : review.status === 'done' ? (
                <span className="text-xs text-muted-foreground">{t('analysis.review.depth', { depth: review.depth })}</span>
              ) : (
                <Button variant="outline" size="sm" onClick={review.start}>
                  {t('analysis.review.start')}
                </Button>
              )}
            </div>
            {review.status === 'error' ? <p role="alert" className="text-sm text-destructive">{t('analysis.review.failed')}</p> : null}
            {review.saveFailed ? <p className="text-xs text-muted-foreground">{t('analysis.review.notSaved')}</p> : null}
            {review.evals && reviewed ? (
              <>
                <EvalGraph
                  evals={review.evals}
                  points={reviewed.points}
                  current={mainline.indexOf(cursor) >= 0 ? mainline.indexOf(cursor) : null}
                  onSelect={(index) => goTo(mainline[index])}
                />
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th />
                      {(['inaccuracy', 'mistake', 'blunder'] as const).map((mark) => (
                        <th key={mark} scope="col" className="text-right font-normal">
                          {t(`analysis.review.${mark}`, { count: 2 })}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(['white', 'black'] as const).map((side) => (
                      <tr key={side} data-testid={`summary-${side}`}>
                        <th scope="row" className="text-left font-normal">
                          {game.players[side] ?? t(`analysis.review.${side}`)}
                        </th>
                        {(['inaccuracy', 'mistake', 'blunder'] as const).map((mark) => (
                          <td key={mark} className="text-right font-mono">{reviewed.summary[side][mark]}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : null}
          </section>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setEngineOn((on) => !on)}>
            {engineOn ? t('analysis.engineOff') : t('analysis.engineOn')}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setOrientation((side) => (side === 'white' ? 'black' : 'white'))}>
            {t('analysis.flip')}
          </Button>
          <Button variant="outline" size="sm" onClick={game.reset}>
            {t('analysis.reset')}
          </Button>
        </div>

        <form onSubmit={onLoad} className="flex flex-col gap-2">
          <Textarea
            aria-label={t('analysis.inputLabel')}
            placeholder={t('analysis.inputPlaceholder')}
            rows={4}
            className="max-h-48 font-mono text-xs"
            value={input}
            aria-invalid={inputError !== null}
            onChange={(event) => {
              setInput(event.target.value)
              setInputError(null)
            }}
          />
          {inputError ? <p role="alert" className="text-sm text-destructive">{inputError}</p> : null}
          <Button type="submit" variant="outline" className="self-start" disabled={!input.trim()}>{t('analysis.load')}</Button>
        </form>
      </aside>
    </div>
  )
}
