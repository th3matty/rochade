import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { saveLessonProgress, useAccountVersion } from '@/features/account/account-sync'
import { useAuth } from '@/features/auth/auth-context'
import { addMove, emptyTree, ROOT, stepFrom, treeFromGame, type GameTree } from '@/features/analysis/game-tree'
import { MoveList, TONE_TEXT, type MoveTone } from '@/features/analysis/move-list'
import { StepButtons } from '@/features/analysis/step-buttons'
import { useTreeKeys } from '@/features/analysis/use-tree-keys'
import { Board } from '@/features/board/board'
import { viewPosition, type PromotionPiece, type Shape } from '@/features/board/position'
import { solutionGame, withoutPoints, type LessonSection } from '@/features/course/chapter-file'
import { useChapterLesson, useSetDiagramVerified, type ChapterLesson } from '@/features/course/course-api'
import { clock, lessonSteps, lessonStorageKey, paragraphs, readProgress, type LessonDiagram, type LessonProgress } from '@/features/course/lesson'

export const Route = createFileRoute('/_app/course/$id_/lesson')({ component: Lesson })

/** The book asks for at least five minutes on a diagram before reading on. */
const THINK_SECONDS = 300
const NO_MOVES = new Map<string, string[]>()
/** The colour the last move is drawn in on the board, for the book's line and for one's own. */
const TONE_BRUSH: Record<MoveTone, Shape['brush']> = { book: 'green', own: 'blue' }
const TONE_DOT: Record<MoveTone, string> = { book: 'bg-emerald-700 dark:bg-emerald-400', own: 'bg-blue-700 dark:bg-blue-400' }

function Lesson() {
  const { t } = useTranslation()
  const { id } = Route.useParams()
  const lesson = useChapterLesson(id)
  const synced = useAccountVersion()

  if (lesson.isPending) return <p className="text-sm text-muted-foreground">{t('lesson.loading')}</p>
  if (lesson.isError) return <p role="alert" className="text-sm text-destructive">{t('lesson.loadError')}</p>
  if (!lesson.data) return <p role="alert" className="text-sm text-destructive">{t('lesson.notFound')}</p>
  // Progress that arrives from the account while the page is open is taken up by starting the steps afresh.
  return <LessonSteps key={`${id} ${synced}`} id={id} lesson={lesson.data} />
}

function LessonSteps({ id, lesson }: { id: string; lesson: ChapterLesson }) {
  const { t } = useTranslation()
  const steps = useMemo(() => lessonSteps(lesson.chapter.lesson, lesson.diagrams), [lesson])

  // Where the lesson was left is kept in this browser and in the account.
  const userId = useAuth().session?.user.id
  const storageKey = lessonStorageKey(id)
  const [stored, setProgress] = useState<LessonProgress>(() => readProgress(localStorage.getItem(storageKey), steps.length))
  // A new import may have made the lesson shorter since.
  const progress = { ...stored, step: Math.min(stored.step, Math.max(steps.length - 1, 0)) }
  function save(next: LessonProgress) {
    // Reaching the last step once is what the Today page takes as "lesson read".
    const reached = next.step >= steps.length - 1 ? { ...next, done: true } : next
    setProgress(saveLessonProgress(userId, id, reached))
  }

  const { chapter } = lesson
  const step = steps[progress.step]
  const section = step && step.section !== null ? chapter.lesson[step.section] : null

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <Link to="/course" className="text-xs text-muted-foreground hover:underline">‹ {t('lesson.back')}</Link>
          <h1 className="text-xl font-semibold">{t('lesson.title', { number: chapter.number, title: chapter.title })}</h1>
        </div>
        {steps.length > 0 ? (
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground" data-testid="lesson-step">{t('lesson.step', { step: progress.step + 1, total: steps.length })}</span>
            <Button variant="outline" size="sm" disabled={progress.step === 0} onClick={() => save({ ...progress, step: progress.step - 1 })}>
              {t('lesson.previous')}
            </Button>
            <Button size="sm" disabled={progress.step >= steps.length - 1} onClick={() => save({ ...progress, step: progress.step + 1 })}>
              {t('lesson.next')}
            </Button>
          </div>
        ) : null}
      </header>

      {!step ? <p className="text-sm text-muted-foreground">{t('lesson.empty')}</p> : null}
      {step?.kind === 'notes' && section ? <Notes section={section} /> : null}
      {step?.kind === 'diagram' ? (
        <DiagramStep
          key={step.diagram.id}
          chapterId={id}
          owned={lesson.owned}
          diagram={step.diagram}
          heading={section?.heading ?? t('lesson.otherDiagrams')}
          shown={progress.shown.includes(step.diagram.id)}
          onShow={() => save({ ...progress, shown: [...progress.shown, step.diagram.id] })}
        />
      ) : null}
      {step && progress.step === steps.length - 1 ? <p className="text-sm text-muted-foreground">{t('lesson.end')}</p> : null}
    </div>
  )
}

function Notes({ section }: { section: LessonSection }) {
  return (
    <article className="max-w-prose rounded-lg border p-6" data-testid="lesson-notes">
      <h2 className="mb-3 text-lg font-medium">{section.heading}</h2>
      <div className="flex flex-col gap-3 text-sm leading-6">
        {paragraphs(section.notes).map((text, index) => <p key={index} className="whitespace-pre-line">{text}</p>)}
      </div>
    </article>
  )
}

/** The diagram's line as a move tree, and the question asked with the position. */
function readLine(fen: string, solution: string): { tree: GameTree; question: string; hasLine: boolean } {
  const game = solution ? solutionGame(fen, solution) : null
  if (!game || 'error' in game) return { tree: emptyTree(fen), question: '', hasLine: false }
  const tree = treeFromGame(game)
  const question = tree.nodes[ROOT].comments.map(withoutPoints).filter(Boolean).join(' ')
  const nodes = tree.nodes.map((node) => ({
    ...node,
    before: node.before.map(withoutPoints).filter(Boolean),
    // The question stands above the board's side panel, not in the move list.
    comments: node.id === ROOT ? [] : node.comments.map(withoutPoints).filter(Boolean),
  }))
  return { tree: { nodes }, question, hasLine: true }
}

type DiagramStepProps = { chapterId: string; owned: boolean; diagram: LessonDiagram; heading: string; shown: boolean; onShow: () => void }

function DiagramStep({ chapterId, owned, diagram, heading, shown, onShow }: DiagramStepProps) {
  const { t } = useTranslation()
  const setVerified = useSetDiagramVerified(chapterId)
  const { fen, solution_pgn } = diagram
  const line = useMemo(() => readLine(fen, solution_pgn), [fen, solution_pgn])
  const [game, setGame] = useState({ tree: line.tree, cursor: ROOT })
  const [left, setLeft] = useState(THINK_SECONDS)
  const open = shown || !line.hasLine

  // The clock runs while the line is hidden.
  useEffect(() => {
    if (open || left === 0) return
    const timer = setTimeout(() => setLeft((seconds) => seconds - 1), 1000)
    return () => clearTimeout(timer)
  }, [open, left])

  useTreeKeys((to) => {
    if (open) setGame((current) => ({ ...current, cursor: stepFrom(current.tree, current.cursor, to) }))
  })

  const start = useMemo(() => viewPosition(fen), [fen])
  const node = game.tree.nodes[game.cursor]
  const view = useMemo(() => viewPosition(node.fen), [node.fen])
  const lastMove = useMemo<[string, string] | undefined>(() => (node.from && node.to ? [node.from, node.to] : undefined), [node.from, node.to])
  // The book's moves are the ones the line came with; every move added on the board comes after them.
  const bookMoves = line.tree.nodes.length
  const toneOf = (id: number): MoveTone => (id < bookMoves ? 'book' : 'own')
  // The two kinds are told apart once there is a move of one's own; until then nothing needs a colour.
  const mixed = line.hasLine && game.tree.nodes.length > bookMoves
  const here = toneOf(game.cursor)
  // The move that led here is drawn in the colour of its line.
  const shapes = useMemo<Shape[]>(() => (mixed && node.from && node.to ? [{ orig: node.from, dest: node.to, brush: TONE_BRUSH[here] }] : []), [mixed, node.from, node.to, here])
  if (!start || !view) return <p role="alert" className="text-sm text-destructive">{t('lesson.badPosition', { label: diagram.label })}</p>

  function onMove(from: string, to: string, promotion?: PromotionPiece) {
    setGame((current) => addMove(current.tree, current.cursor, from, to, promotion) ?? current)
  }

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:gap-6">
      <div className="w-full max-w-[560px] self-center lg:self-start">
        <Board
          fen={view.fen}
          orientation={start.turn}
          turn={view.turn}
          inCheck={view.inCheck}
          // Pieces stay where they are until the line is shown: the position is to be solved in the head.
          dests={open ? view.dests : NO_MOVES}
          lastMove={lastMove}
          shapes={shapes}
          onMove={onMove}
        />
        {mixed ? (
          <ul className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs" aria-label={t('lesson.legend.label')} data-testid="lesson-legend">
            {(['book', 'own'] as const).map((kind) => (
              <li key={kind} className={`flex items-center gap-1.5 ${here === kind && game.cursor !== ROOT ? 'font-semibold' : ''}`} aria-current={here === kind && game.cursor !== ROOT ? 'true' : undefined}>
                <span className={`size-2.5 rounded-full ${TONE_DOT[kind]}`} aria-hidden />
                <span className={TONE_TEXT[kind]}>{t(`lesson.legend.${kind}`)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {open && line.hasLine ? (
          <div className="mt-2 flex justify-center gap-1">
            <StepButtons tree={game.tree} cursor={game.cursor} onStep={(to) => setGame((current) => ({ ...current, cursor: stepFrom(current.tree, current.cursor, to) }))} />
          </div>
        ) : null}
      </div>

      <aside className="flex w-full min-w-0 flex-1 flex-col lg:min-w-64 gap-3" data-testid="lesson-diagram">
        <div>
          <p className="text-xs text-muted-foreground">{heading}</p>
          <h2 className="text-lg font-medium">
            {t('lesson.diagram', { label: diagram.label })}
            {diagram.page ? <span className="ml-2 text-sm font-normal text-muted-foreground">{t('lesson.page', { page: diagram.page })}</span> : null}
          </h2>
          <p className="text-sm">{t(`lesson.toMove.${start.turn}`)}</p>
        </div>

        {line.question ? <p className="text-sm italic" data-testid="lesson-question">{line.question}</p> : null}

        {!open ? (
          <section className="flex flex-col items-start gap-2 rounded-lg border p-4 text-sm" data-testid="lesson-think">
            <p>{left > 0 ? t('lesson.think') : t('lesson.thinkDone')}</p>
            <p className="text-2xl font-semibold tabular-nums" role="timer">{clock(left)}</p>
            <Button size="sm" variant={left > 0 ? 'outline' : 'default'} onClick={onShow}>
              {left > 0 ? t('lesson.skip') : t('lesson.show')}
            </Button>
          </section>
        ) : line.hasLine ? (
          <section className="rounded-lg border p-4">
            <MoveList tree={game.tree} cursor={game.cursor} onSelect={(cursor) => setGame((current) => ({ ...current, cursor }))} tone={mixed ? toneOf : undefined} />
            <p className="mt-2 text-xs text-muted-foreground">{t('lesson.keys')}</p>
          </section>
        ) : (
          <p className="text-sm text-muted-foreground">{t('lesson.noLine')}</p>
        )}

        {owned ? (
          <>
            <label className="mt-auto flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={diagram.verified}
                onChange={(event) => setVerified.mutate({ id: diagram.id, verified: event.target.checked })}
              />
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
