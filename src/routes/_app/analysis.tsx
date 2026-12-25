import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { lazy, Suspense, type FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { EvalBar } from '@/features/analysis/eval-bar'
import type { GraphPoint } from '@/features/analysis/eval-graph'
import { exportMoves, moveNumber, ROOT } from '@/features/analysis/game-tree'
import { MoveList } from '@/features/analysis/move-list'
import { MARK_GLYPH, markMoves, summarize, type Mark } from '@/features/analysis/review'
import { StepButtons } from '@/features/analysis/step-buttons'
import { useGame } from '@/features/analysis/use-game'
import { useReview } from '@/features/analysis/use-review'
import { useTreeKeys } from '@/features/analysis/use-tree-keys'
import { Board, type Arrow } from '@/features/board/board'
import { INITIAL_FEN, lineToSan, writePgn, type Color } from '@/features/board/position'
import { formatScore, scoreForWhite } from '@/features/engine/uci'
import { useAnalysis } from '@/features/engine/use-analysis'
import { useDeleteGame, useKeepGame, useSaveAnalysis, useSaveVariations, useSetMyColor, useStoredGame } from '@/features/games/games-api'
import { colorByName, parseNames, readPlayerNames } from '@/features/games/my-color'
import { useRepertoireBook } from '@/features/repertoire/repertoire-api'
import { checkRepertoire, type GameStep } from '@/features/repertoire/repertoire-check'
import { epdOf } from '@/features/repertoire/repertoire-tree'
import { SITE_NAME } from '@/features/online-games/chesscom'
import { useOpenedGame } from '@/features/online-games/open-game'
import { mistakeCard, type MistakeCard } from '@/features/games/mistake-card'
import { findAlsoGood } from '@/features/analysis/also-good'
import { confirmAction, toast } from '@/lib/feedback'
import { useCreateCards, useGameCardRefs } from '@/features/training/cards-api'

// The chart library is large and only needed once a game has been reviewed.
const EvalGraph = lazy(() => import('@/features/analysis/eval-graph').then((module) => ({ default: module.EvalGraph })))

export const Route = createFileRoute('/_app/analysis')({
  // ?game=<id> opens a game from the library, ?online=<id> a fetched game read again from its site.
  validateSearch: (search: Record<string, unknown>): { game?: string; fen?: string; online?: string } => ({
    ...(typeof search.game === 'string' && search.game ? { game: search.game } : {}),
    ...(typeof search.online === 'string' && search.online ? { online: search.online } : {}),
    ...(typeof search.fen === 'string' && search.fen ? { fen: search.fen } : {}),
  }),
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
  const { game: gameId, fen: openFen, online: onlineId } = Route.useSearch()
  // A fetched game: read again from its site, shown and reviewed like any game, and not stored.
  const opening = useOpenedGame(onlineId)
  const onlineGame = opening.game && opening.game.line.id === game.onlineId ? opening.game : null
  const review = useReview({ fens, firstPly, version: game.version, gameId: game.sourceId, given: onlineGame?.evals })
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

  const stored = useStoredGame(gameId)
  const storedGame = stored.data
  const { load } = game
  // Once per game: a change to what is stored about it, such as your side, must not put the
  // board back to the start. The game opens with the variations added to it, if it has any.
  const storedId = storedGame?.id
  useEffect(() => {
    if (!storedGame) return
    if (storedGame.own_pgn === null || !load(storedGame.own_pgn, storedGame.id).ok) load(storedGame.pgn, storedGame.id)
    // `load` only dispatches; it is a new function on every render but always does the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedId])
  // A position handed over by another page, such as a submitted exercise of the book course.
  useEffect(() => {
    if (openFen) load(openFen)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFen])
  const openedId = opening.game?.line.id
  useEffect(() => {
    if (!opening.game) return
    // The board is shown from your side of the game.
    if (load(opening.game.pgn, undefined, opening.game.line.id).ok) setOrientation(opening.game.line.myColor)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openedId])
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

  const { cursor, goTo, step } = game
  useTreeKeys(step)

  const hasMoves = tree.nodes.length > 1
  const { white, black, result } = game.players

  // Which side of a library game was yours; from that, where the game leaves your repertoire.
  const libraryGame = storedGame && storedGame.id === game.sourceId ? storedGame : null
  const mySide = libraryGame?.my_color ?? onlineGame?.line.myColor ?? null
  const myColor = mySide === 'neither' ? null : mySide
  const setMyColor = useSetMyColor()
  const { mutate: saveMyColor } = setMyColor
  const guessed = useRef(new Set<string>())
  useEffect(() => {
    // A game stored without your side gets it once, when one of your names is among the players.
    // A side chosen by hand, "neither" included, is never guessed over.
    if (!libraryGame || guessed.current.has(libraryGame.id)) return
    guessed.current.add(libraryGame.id)
    if (libraryGame.my_color !== null) return
    const color = colorByName(parseNames(readPlayerNames()), libraryGame.white, libraryGame.black)
    if (color) saveMyColor({ id: libraryGame.id, color })
  }, [libraryGame, saveMyColor])
  const book = useRepertoireBook(myColor)
  const steps = useMemo<GameStep[]>(
    () =>
      mainline.slice(1).map((id, index) => {
        const before = tree.nodes[mainline[index]]
        return { epd: epdOf(before.fen), san: tree.nodes[id].san ?? '', turn: before.fen.split(' ')[1] === 'w' ? 'white' : 'black' }
      }),
    [mainline, tree],
  )
  const repertoire = useMemo(() => (myColor && book.data ? checkRepertoire(steps, myColor, book.data) : null), [myColor, book.data, steps])
  const offBook = repertoire && (repertoire.status === 'left' || repertoire.status === 'ends') ? tree.nodes[mainline[repertoire.index + 1]] : null
  const offBookMove = offBook ? `${moveNumber(offBook.ply)} ${offBook.san}` : ''
  const offBookLabel =
    repertoire?.status === 'left'
      ? t(`analysis.repertoire.left.${repertoire.by}`, { move: offBookMove, expected: repertoire.expected.join(', ') })
      : repertoire?.status === 'ends'
        ? t('analysis.repertoire.ends', { move: offBookMove })
        : ''

  // A marked move of a library game can become a review card.
  const cardRefs = useGameCardRefs(game.sourceId)

  // Every change to the tree of a library game is kept with the game.
  const saveVariations = useSaveVariations()
  const { mutate: keepVariations } = saveVariations
  const { edits } = game
  useEffect(() => {
    if (edits === 0 || !game.sourceId) return
    const start = tree.nodes[ROOT]
    const headers: Record<string, string> = { White: white ?? '?', Black: black ?? '?', Result: result ?? '*' }
    if (start.fen !== INITIAL_FEN) Object.assign(headers, { SetUp: '1', FEN: start.fen })
    keepVariations({ gameId: game.sourceId, pgn: writePgn(headers, exportMoves(tree), start.comments) })
    // Only a change to the tree saves; the names and the result belong to the game and do not change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edits])

  const deleteGame = useDeleteGame()
  const navigate = useNavigate()
  async function onDeleteGame() {
    if (!libraryGame) return
    const players = `${libraryGame.white ?? '?'} – ${libraryGame.black ?? '?'}`
    const cards = cardRefs.data?.size ?? 0
    const description = cards > 0 ? t('analysis.confirmDeleteCards', { players, count: cards }) : t('analysis.confirmDelete', { players })
    if (!(await confirmAction({ title: t('analysis.confirmDeleteTitle'), description, confirm: t('analysis.deleteGame'), destructive: true }))) return
    deleteGame.mutate(libraryGame.id, {
      onSuccess: () => {
        toast(t('analysis.deleted', { players }))
        void navigate({ to: '/games', search: { tab: 'library' } })
      },
    })
  }
  // "Keep in library" stores a fetched game like one imported as PGN, with the review shown for it.
  const keepGame = useKeepGame()
  const { mutate: saveAnalysis } = useSaveAnalysis()
  function onKeep() {
    if (!onlineGame) return
    const { evals, given, depth } = review
    keepGame.mutate(
      { pgn: onlineGame.pgn, source: onlineGame.line.source, myColor: onlineGame.line.myColor },
      {
        onSuccess: (id) => {
          if (evals && evals.length === fens.length) {
            saveAnalysis({ gameId: id, engine: given ? 'lichess' : 'stockfish-19', depth, evals, summary: summarize(markMoves(evals, firstPly), firstPly) })
          }
          toast(t('analysis.online.kept'))
          void navigate({ to: '/analysis', search: { game: id } })
        },
      },
    )
  }
  const addCard = useCreateCards('game')
  /** True while the engine looks for the moves that are as good as the card's answer. */
  const [findingAlso, setFindingAlso] = useState(false)
  async function addMistakeCard(card: MistakeCard) {
    setFindingAlso(true)
    // Without the engine the card is made with its one answer.
    const also = await findAlsoGood(card.fen, card.answer, card.played).catch(() => [] as string[])
    setFindingAlso(false)
    addCard.mutate([also.length > 0 ? { ...card, also } : card])
  }
  const cursorIndex = mainline.indexOf(cursor)
  const cursorMark = reviewed?.marks.get(cursor)
  const cursorCard = useMemo(
    () => (cursorMark && game.sourceId && review.evals ? mistakeCard(game.sourceId, tree, mainline, review.evals, cursorIndex) : null),
    [cursorMark, game.sourceId, review.evals, tree, mainline, cursorIndex],
  )
  // Once your side is known, only your own marked moves are offered as cards.
  const cursorMine = myColor === null || (tree.nodes[cursor].ply % 2 === 1 ? 'white' : 'black') === myColor
  const markedIds = reviewed ? mainline.filter((id) => reviewed.marks.has(id)) : []
  const nextMarked = markedIds.find((id) => mainline.indexOf(id) > cursorIndex) ?? markedIds.at(0)

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 lg:flex-row lg:gap-6">
      <div className="flex w-full max-w-[560px] gap-2 self-center lg:self-start">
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

      <aside className="flex w-full min-w-0 flex-1 flex-col lg:min-w-64 gap-4">
        {storedMissing || opening.status === 'unknown' ? <p role="alert" className="text-sm text-destructive">{t('analysis.gameNotFound')}</p> : null}
        {opening.status === 'loading' && opening.line ? <p role="status" className="text-sm text-muted-foreground">{t('analysis.online.loading', { site: SITE_NAME[opening.line.source] })}</p> : null}
        {opening.status === 'gone' && opening.line ? <p role="alert" className="text-sm text-destructive">{t('analysis.online.gone', { site: SITE_NAME[opening.line.source] })}</p> : null}
        {opening.status === 'failed' ? <p role="alert" className="text-sm text-destructive">{t('analysis.online.failed')}</p> : null}
        {onlineGame ? (
          <section className="flex flex-col items-start gap-2 rounded-lg border p-4 text-sm" data-testid="online-game">
            <p>
              {t('analysis.online.from', { site: SITE_NAME[onlineGame.line.source] })}{' '}
              <a href={onlineGame.line.url} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">{t('analysis.online.atSite', { site: SITE_NAME[onlineGame.line.source] })} ›</a>
            </p>
            <Button size="sm" variant="outline" disabled={keepGame.isPending} onClick={onKeep}>{t('analysis.online.keep')}</Button>
            {keepGame.isError ? <p role="alert" className="text-destructive">{t('analysis.online.keepError')}</p> : null}
          </section>
        ) : null}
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
          {analysis.build === 'full' && analysis.status === 'loading' ? (
            <p className="mt-1 text-xs text-muted-foreground" data-testid="engine-loading-full">{t('analysis.loadingFull')}</p>
          ) : null}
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
              flag={offBook ? { id: offBook.id, label: offBookLabel } : undefined}
            />
          ) : (
            <p className="text-sm text-muted-foreground">{t('analysis.noMoves')}</p>
          )}
          {libraryGame || onlineGame ? (
            <div className="mt-3 flex flex-col items-start gap-2 border-t pt-3 text-sm" data-testid="repertoire-check">
              {onlineGame ? <p className="text-muted-foreground">{t(`games.online.color.${onlineGame.line.myColor}`)}</p> : null}
              {libraryGame ? <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={t('analysis.repertoire.youPlayed')}>
                <span className="mr-1 text-muted-foreground">{t('analysis.repertoire.youPlayed')}</span>
                {(['white', 'black', 'neither'] as const).map((side) => (
                  <Button
                    key={side}
                    type="button"
                    role="radio"
                    aria-checked={mySide === side}
                    size="sm"
                    variant={mySide === side ? 'default' : 'outline'}
                    onClick={() => setMyColor.mutate({ id: libraryGame.id, color: side })}
                  >
                    {t(`analysis.repertoire.side.${side}`)}
                  </Button>
                ))}
              </div> : null}
              {setMyColor.isError ? <p role="alert" className="text-destructive">{t('analysis.repertoire.saveError')}</p> : null}
              {myColor && repertoire ? (
                <>
                  <p>
                    {repertoire.status === 'none' ? t(`analysis.repertoire.none.${myColor}`) : null}
                    {repertoire.status === 'inBook' ? t('analysis.repertoire.inBook') : null}
                    {offBook ? offBookLabel : null}
                  </p>
                  {offBook ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <Button variant="outline" size="sm" onClick={() => goTo(offBook.id)}>{t('analysis.repertoire.show')}</Button>
                      {repertoire.status === 'left' ? (
                        <Link to="/repertoire/$id" params={{ id: repertoire.repertoireId }} search={{ at: repertoire.epd }} className="font-medium hover:underline">
                          {t('analysis.repertoire.open')} ›
                        </Link>
                      ) : null}
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-1">
            <StepButtons tree={tree} cursor={cursor} onStep={step} />
            {libraryGame ? (
              <Button variant="outline" size="sm" className="ml-auto" disabled={deleteGame.isPending} onClick={() => void onDeleteGame()}>
                {t('analysis.deleteGame')}
              </Button>
            ) : null}
          </div>
          {deleteGame.isError ? <p role="alert" className="mt-2 text-sm text-destructive">{t('analysis.deleteError')}</p> : null}
          {game.canRemove ? (
            <div className="mt-2 flex flex-wrap gap-1" data-testid="variation-tools">
              <Button variant="outline" size="sm" onClick={game.removeFromHere}>{t('analysis.variation.remove')}</Button>
              <Button variant="outline" size="sm" disabled={!game.canPromote} onClick={game.promote}>{t('analysis.variation.up')}</Button>
            </div>
          ) : null}
          {saveVariations.isError ? <p role="alert" className="mt-2 text-sm text-destructive">{t('analysis.variation.saveError')}</p> : null}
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
                review.given ? (
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    {t('analysis.online.analysis')}
                    <Button variant="outline" size="sm" onClick={review.start}>{t('analysis.review.start')}</Button>
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">{t('analysis.review.depth', { depth: review.depth })}</span>
                )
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
                <Suspense fallback={<div className="h-32" aria-hidden />}>
                  <EvalGraph
                    evals={review.evals}
                    points={reviewed.points}
                    current={mainline.indexOf(cursor) >= 0 ? mainline.indexOf(cursor) : null}
                    onSelect={(index) => goTo(mainline[index])}
                  />
                </Suspense>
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
                {markedIds.length > 0 ? (
                  <div className="flex flex-col items-start gap-2 border-t pt-3 text-sm" data-testid="mistake">
                    {cursorMark ? (
                      <p>
                        <span className="font-medium">
                          {moveNumber(tree.nodes[cursor].ply)} {tree.nodes[cursor].san}
                          {MARK_GLYPH[cursorMark]}
                        </span>{' '}
                        {t(`analysis.review.${cursorMark}`, { count: 1 })}
                        {cursorCard ? <>. {t('analysis.card.better', { move: cursorCard.answer })}</> : null}
                      </p>
                    ) : (
                      <p className="text-muted-foreground">{t('analysis.card.pick')}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      {cursorCard && cardRefs.data && cursorMine ? (
                        cardRefs.data.has(cursorCard.ref_id) ? (
                          <span className="text-muted-foreground" role="status">{t('analysis.card.added')}</span>
                        ) : (
                          <Button size="sm" disabled={addCard.isPending || findingAlso} onClick={() => void addMistakeCard(cursorCard)}>
                            {t('analysis.card.add')}
                          </Button>
                        )
                      ) : null}
                      {nextMarked !== undefined && nextMarked !== cursor ? (
                        <Button variant="outline" size="sm" onClick={() => goTo(nextMarked)}>{t('analysis.card.next')}</Button>
                      ) : null}
                    </div>
                    {cursorMark && !cursorMine ? <p className="text-xs text-muted-foreground">{t('analysis.card.opponent')}</p> : null}
                    {cursorMark && !game.sourceId ? <p className="text-xs text-muted-foreground">{t(onlineGame ? 'analysis.online.cards' : 'analysis.card.libraryOnly')}</p> : null}
                    {addCard.isError ? <p role="alert" className="text-destructive">{t('analysis.card.error')}</p> : null}
                  </div>
                ) : null}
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
