import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { addMove, emptyTree, ROOT, stepFrom, treeFromGame, type GameTree, type TreeStep } from '@/features/analysis/game-tree'
import { MoveList } from '@/features/analysis/move-list'
import { StepButtons } from '@/features/analysis/step-buttons'
import { useTreeKeys } from '@/features/analysis/use-tree-keys'
import { Board } from '@/features/board/board'
import { parsePgnTree, viewPosition, type PromotionPiece } from '@/features/board/position'
import { solutionGame } from '@/features/course/chapter-file'
import { useAddExerciseCards, useChapterTest, useSaveAttempt, useSetExerciseVerified, type ChapterTest } from '@/features/course/course-api'
import { clock } from '@/features/course/lesson'
import { chapterResult } from '@/features/course/score'
import { answerPgn, latestSitting, mainLine, missedCards, proposePoints, type Attempt, type Sitting, type TestExercise } from '@/features/course/test-mode'

export const Route = createFileRoute('/_app/course/$id_/test')({ component: Test })

const NO_ANSWERS: Sitting = { answered: new Map(), complete: false, points: 0 }

function Test() {
  const { t } = useTranslation()
  const { id } = Route.useParams()
  const test = useChapterTest(id)

  if (test.isPending) return <p className="text-sm text-muted-foreground">{t('test.loading')}</p>
  if (test.isError) return <p role="alert" className="text-sm text-destructive">{t('test.loadError')}</p>
  if (!test.data) return <p role="alert" className="text-sm text-destructive">{t('test.notFound')}</p>
  return <TestRun key={id} id={id} test={test.data} />
}

function TestRun({ id, test }: { id: string; test: ChapterTest }) {
  const { t } = useTranslation()
  const { chapter, exercises, attempts } = test
  const stored = useMemo(() => latestSitting(exercises, attempts), [exercises, attempts])
  // A repeat starts with nothing answered; its first saved answer opens the new sitting in the history.
  const [repeating, setRepeating] = useState(false)
  const sitting = repeating ? NO_ANSWERS : stored
  const [picked, setPicked] = useState<string | null>(null)
  const firstOpen = exercises.find((exercise) => !sitting.answered.has(exercise.id))
  const current = exercises.find((exercise) => exercise.id === picked) ?? (sitting.complete ? null : firstOpen) ?? null
  const result = useMemo(() => chapterResult(chapter, exercises, attempts), [chapter, exercises, attempts])

  // Missed exercises go into the review queue: after an answer is saved, and when a missed
  // position is marked as compared with the book. Each set of cards is sent once.
  const missed = useMemo(() => missedCards(exercises, attempts), [exercises, attempts])
  const addCards = useAddExerciseCards()
  const { mutate: sendCards } = addCards
  const sent = useRef('')
  useEffect(() => {
    const key = missed.map((card) => card.ref_id).join(' ')
    if (!key || key === sent.current) return
    sent.current = key
    sendCards(missed)
  }, [missed, sendCards])

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <header>
        <Link to="/course" className="text-xs text-muted-foreground hover:underline">‹ {t('lesson.back')}</Link>
        <h1 className="text-xl font-semibold">{t('test.title', { number: chapter.number, title: chapter.title })}</h1>
      </header>

      {exercises.length === 0 ? <p className="text-sm text-muted-foreground">{t('test.empty')}</p> : null}

      {exercises.length > 0 ? (
        <nav className="flex flex-wrap items-center gap-1.5" aria-label={t('test.exercises')}>
          {exercises.map((exercise) => {
            const attempt = sitting.answered.get(exercise.id)
            return (
              <Button
                key={exercise.id}
                size="sm"
                variant={exercise.id === current?.id ? 'default' : 'outline'}
                aria-current={exercise.id === current?.id ? 'step' : undefined}
                data-answered={attempt ? 'yes' : 'no'}
                onClick={() => setPicked(exercise.id)}
              >
                {exercise.label}
                {attempt ? <span className="ml-1 tabular-nums opacity-70">{attempt.points}/{exercise.stars ?? 0}</span> : null}
              </Button>
            )
          })}
          {sitting.complete ? (
            <Button size="sm" variant={current ? 'outline' : 'default'} onClick={() => setPicked(null)}>{t('test.summary')}</Button>
          ) : null}
          <span className="ml-2 text-sm text-muted-foreground" data-testid="test-progress">
            {t('test.progress', { done: sitting.answered.size, total: exercises.length })}
          </span>
        </nav>
      ) : null}

      {current && sitting.answered.has(current.id) ? (
        <Answered key={current.id} exercise={current} attempt={sitting.answered.get(current.id)!} />
      ) : current ? (
        <Solve
          key={current.id}
          chapterId={id}
          owned={test.owned}
          exercise={current}
          onSaved={() => {
            setRepeating(false)
            setPicked(null)
          }}
        />
      ) : sitting.complete ? (
        <section className="flex max-w-prose flex-col items-start gap-2 rounded-lg border p-6" data-testid="test-summary">
          <h2 className="text-lg font-medium">{t('test.finished')}</h2>
          {result.finished ? (
            <>
              <p className="text-sm">
                {t('test.total', { points: result.finished.points, max: result.finished.max })}
                {result.finished.grade ? <strong className={`ml-1 ${result.finished.grade === 'fail' ? 'text-destructive' : ''}`} data-grade={result.finished.grade}>{t(`test.grade.${result.finished.grade}`)}</strong> : null}
              </p>
              {chapter.pass_mark !== null ? (
                <p className="text-sm text-muted-foreground">
                  {[
                    chapter.excellent !== null ? t('test.mark', { name: t('test.grade.excellent'), points: chapter.excellent }) : null,
                    chapter.good !== null ? t('test.mark', { name: t('test.grade.good'), points: chapter.good }) : null,
                    t('test.mark', { name: t('test.grade.pass'), points: chapter.pass_mark }),
                  ].filter(Boolean).join(' · ')}
                </p>
              ) : null}
              {result.finished.grade === 'fail' ? <p className="text-sm">{t('test.failed')}</p> : null}
            </>
          ) : null}
          {missed.length > 0 ? <p className="text-sm">{t('test.cards', { count: missed.length })} <Link to="/train" className="font-medium hover:underline">{t('test.toTraining')} ›</Link></p> : null}
          {addCards.isError ? <p role="alert" className="text-sm text-destructive">{t('test.cardsError')}</p> : null}
          <p className="text-sm text-muted-foreground">{t('test.repeatHint')}</p>
          <Button size="sm" variant="outline" onClick={() => {
            setPicked(null)
            setRepeating(true)
          }}>{t('test.repeat')}</Button>
        </section>
      ) : null}
    </div>
  )
}

function Heading({ exercise }: { exercise: TestExercise }) {
  const { t } = useTranslation()
  const turn = viewPosition(exercise.fen)?.turn ?? 'white'
  const stars = exercise.stars ?? 0
  return (
    <div>
      <h2 className="text-lg font-medium">
        {t('test.exercise', { label: exercise.label })}
        {exercise.page ? <span className="ml-2 text-sm font-normal text-muted-foreground">{t('lesson.page', { page: exercise.page })}</span> : null}
      </h2>
      <p className="text-sm">
        {t(`lesson.toMove.${turn}`)} · <span aria-hidden>{'★'.repeat(stars)}</span> {t('test.worth', { count: stars })}
      </p>
    </div>
  )
}

type SolveProps = { chapterId: string; owned: boolean; exercise: TestExercise; onSaved: () => void }

/** One open exercise: the answer is entered as moves, submitted, compared with the solution and saved. */
function Solve({ chapterId, owned, exercise, onSaved }: SolveProps) {
  const { t } = useTranslation()
  const saveAttempt = useSaveAttempt(chapterId)
  const setVerified = useSetExerciseVerified(chapterId)
  const [game, setGame] = useState(() => ({ tree: emptyTree(exercise.fen), cursor: ROOT }))
  const [seconds, setSeconds] = useState(0)
  const [submitted, setSubmitted] = useState(false)
  const [points, setPoints] = useState(0)
  const stars = exercise.stars ?? 0

  useEffect(() => {
    if (submitted) return
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000)
    return () => clearInterval(timer)
  }, [submitted])

  useTreeKeys((to) => {
    if (!submitted) setGame((current) => ({ ...current, cursor: stepFrom(current.tree, current.cursor, to) }))
  })

  const proposed = useMemo(() => {
    const solution = solutionGame(exercise.fen, exercise.solution_pgn)
    return 'error' in solution ? 0 : proposePoints(solution, mainLine(game.tree), stars)
  }, [exercise.fen, exercise.solution_pgn, game.tree, stars])

  const node = game.tree.nodes[game.cursor]
  const view = useMemo(() => viewPosition(node.fen), [node.fen])
  const start = useMemo(() => viewPosition(exercise.fen), [exercise.fen])
  const lastMove = useMemo<[string, string] | undefined>(() => (node.from && node.to ? [node.from, node.to] : undefined), [node.from, node.to])
  if (!view || !start) return <p role="alert" className="text-sm text-destructive">{t('lesson.badPosition', { label: exercise.label })}</p>

  if (submitted) {
    return (
      <Compare exercise={exercise} answer={game.tree}>
        <section className="flex flex-col items-start gap-2 rounded-lg border p-4 text-sm" data-testid="test-award">
          <p>{t('test.proposed', { points: proposed, stars })}</p>
          <p className="text-muted-foreground">{t('test.adjust')}</p>
          <div role="radiogroup" aria-label={t('test.points')} className="flex gap-1">
            {Array.from({ length: stars + 1 }, (_, value) => (
              <Button key={value} type="button" role="radio" aria-checked={points === value} size="sm" variant={points === value ? 'default' : 'outline'} onClick={() => setPoints(value)}>
                {value}
              </Button>
            ))}
          </div>
          <Button
            size="sm"
            disabled={saveAttempt.isPending}
            onClick={() => saveAttempt.mutate({ exercise_id: exercise.id, moves: answerPgn(game.tree), points, seconds }, { onSuccess: onSaved })}
          >
            {t('test.save')}
          </Button>
          {saveAttempt.isError ? <p role="alert" className="text-destructive">{t('test.saveError')}</p> : null}
        </section>
      </Compare>
    )
  }

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:gap-6">
      <div className="w-full max-w-[560px] self-center lg:self-start">
        <Board
          fen={view.fen}
          orientation={start.turn}
          turn={view.turn}
          inCheck={view.inCheck}
          dests={view.dests}
          lastMove={lastMove}
          onMove={(from: string, to: string, promotion?: PromotionPiece) => setGame((current) => addMove(current.tree, current.cursor, from, to, promotion) ?? current)}
        />
        <div className="mt-2 flex justify-center gap-1">
          <StepButtons tree={game.tree} cursor={game.cursor} onStep={(to) => setGame((current) => ({ ...current, cursor: stepFrom(current.tree, current.cursor, to) }))} />
        </div>
      </div>
      <aside className="flex w-full min-w-0 flex-1 flex-col lg:min-w-64 gap-3" data-testid="test-solve">
        <Heading exercise={exercise} />
        {!exercise.verified ? <p className="text-sm text-amber-700 dark:text-amber-400">{t('test.unverified')}</p> : null}
        <p className="text-sm text-muted-foreground">{t('test.instructions')}</p>
        <section className="rounded-lg border p-4">
          <h3 className="mb-1 text-sm font-medium">{t('test.yourAnswer')}</h3>
          {game.tree.nodes.length > 1 ? (
            <MoveList tree={game.tree} cursor={game.cursor} onSelect={(cursor) => setGame((current) => ({ ...current, cursor }))} />
          ) : (
            <p className="text-sm text-muted-foreground">{t('test.noMoves')}</p>
          )}
        </section>
        <p className="text-sm tabular-nums text-muted-foreground" role="timer">{t('test.time', { time: clock(seconds) })}</p>
        <div className="flex gap-2">
          <Button
            size="sm"
            onClick={() => {
              setPoints(proposed)
              setSubmitted(true)
            }}
          >
            {t('test.submit')}
          </Button>
          <Button size="sm" variant="outline" disabled={game.tree.nodes.length === 1} onClick={() => setGame({ tree: emptyTree(exercise.fen), cursor: ROOT })}>
            {t('test.startOver')}
          </Button>
        </div>
        {owned ? (
          <>
            <label className="mt-auto flex items-center gap-2 text-sm">
              <input type="checkbox" checked={exercise.verified} onChange={(event) => setVerified.mutate({ id: exercise.id, verified: event.target.checked })} />
              {t('lesson.verified')}
            </label>
            <p className="text-xs text-muted-foreground">{t('lesson.verifiedHint')}</p>
          </>
        ) : null}
        {setVerified.isError ? <p role="alert" className="text-sm text-destructive">{t('lesson.saveError')}</p> : null}
      </aside>
    </div>
  )
}

/** An exercise answered in this sitting: the stored answer beside the solution, and now the engine may be asked. */
function Answered({ exercise, attempt }: { exercise: TestExercise; attempt: Attempt }) {
  const { t } = useTranslation()
  const answer = useMemo(() => {
    const game = attempt.moves ? parsePgnTree(attempt.moves) : null
    return game && !('error' in game) ? treeFromGame(game) : emptyTree(exercise.fen)
  }, [attempt.moves, exercise.fen])
  return (
    <Compare exercise={exercise} answer={answer}>
      <section className="flex flex-col items-start gap-1 rounded-lg border p-4 text-sm" data-testid="test-result">
        <p className="font-medium">{t('test.result', { points: attempt.points, stars: exercise.stars ?? 0 })}</p>
        <p className="text-muted-foreground">{t('test.time', { time: clock(attempt.seconds) })}</p>
        <Link to="/analysis" search={{ fen: exercise.fen }} className="font-medium hover:underline">{t('test.analyse')} ›</Link>
      </section>
    </Compare>
  )
}

/** The solution as a move tree; a points tag reads "(+1)" in its comment. */
function solutionTree(exercise: TestExercise): GameTree {
  const game = solutionGame(exercise.fen, exercise.solution_pgn)
  if ('error' in game) return emptyTree(exercise.fen)
  const tree = treeFromGame(game)
  const show = (comment: string) => comment.replace(/\[%pts (\d+)\]/g, '(+$1)').replace(/\s+/g, ' ').trim()
  return { nodes: tree.nodes.map((node) => ({ ...node, before: node.before.map(show), comments: node.comments.map(show) })) }
}

type Shown = { side: 'answer' | 'solution'; cursor: number }

/** A submitted answer and the solution side by side; the board shows whichever move was picked last. */
function Compare({ exercise, answer, children }: { exercise: TestExercise; answer: GameTree; children: ReactNode }) {
  const { t } = useTranslation()
  const solution = useMemo(() => solutionTree(exercise), [exercise])
  const [shown, setShown] = useState<Shown>({ side: 'solution', cursor: ROOT })
  const tree = shown.side === 'answer' ? answer : solution
  const node = tree.nodes[shown.cursor] ?? tree.nodes[ROOT]

  const step = (to: TreeStep) => setShown((current) => ({ ...current, cursor: stepFrom(current.side === 'answer' ? answer : solution, current.cursor, to) }))
  useTreeKeys(step)

  const view = useMemo(() => viewPosition(node.fen), [node.fen])
  const start = useMemo(() => viewPosition(exercise.fen), [exercise.fen])
  const lastMove = useMemo<[string, string] | undefined>(() => (node.from && node.to ? [node.from, node.to] : undefined), [node.from, node.to])
  if (!view || !start) return null

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:gap-6">
      <div className="w-full max-w-[560px] self-center lg:self-start">
        <Board fen={view.fen} orientation={start.turn} turn={view.turn} inCheck={view.inCheck} dests={new Map()} lastMove={lastMove} onMove={() => {}} />
        <div className="mt-2 flex justify-center gap-1">
          <StepButtons tree={tree} cursor={node.id} onStep={step} />
        </div>
      </div>
      <aside className="flex w-full min-w-0 flex-1 flex-col lg:min-w-64 gap-3" data-testid="test-compare">
        <Heading exercise={exercise} />
        <section className="rounded-lg border p-4" data-testid="test-answer">
          <h3 className="mb-1 text-sm font-medium">{t('test.yourAnswer')}</h3>
          {answer.nodes.length > 1 ? (
            <MoveList tree={answer} cursor={shown.side === 'answer' ? shown.cursor : -1} onSelect={(cursor) => setShown({ side: 'answer', cursor })} />
          ) : (
            <p className="text-sm text-muted-foreground">{t('test.noAnswer')}</p>
          )}
        </section>
        <section className="rounded-lg border p-4" data-testid="test-solution">
          <h3 className="mb-1 text-sm font-medium">{t('test.solution')}</h3>
          <MoveList tree={solution} cursor={shown.side === 'solution' ? shown.cursor : -1} onSelect={(cursor) => setShown({ side: 'solution', cursor })} />
        </section>
        {children}
      </aside>
    </div>
  )
}
