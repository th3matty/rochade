import { useRef, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import type { ChapterProblem, ChapterWarning } from './chapter-file'
import { useImportChapter } from './course-api'

/** Picks a chapter file, imports it, and says what was stored or why the file was refused. */
export function ImportChapter() {
  const { t } = useTranslation()
  const fileInput = useRef<HTMLInputElement>(null)
  const importChapter = useImportChapter()
  const outcome = importChapter.data

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target
    const file = input.files?.[0]
    if (!file) return
    const text = await file.text()
    // Lets the same file be picked again after fixing it.
    input.value = ''
    importChapter.mutate(text)
  }

  function describe(issue: ChapterProblem | ChapterWarning): string {
    if ('kind' in issue) return t(`course.issue.${issue.code}`, { ...issue, name: t(`course.issue.${issue.kind}`, { label: issue.label }) })
    return t(`course.issue.${issue.code}`, issue)
  }

  return (
    <section className="flex flex-col gap-2 rounded-lg border p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-medium">{t('course.importTitle')}</h2>
          <p className="text-sm text-muted-foreground">{t('course.importHint')}</p>
        </div>
        <Button size="sm" disabled={importChapter.isPending} onClick={() => fileInput.current?.click()}>
          {t('course.chooseFile')}
        </Button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden data-testid="chapter-file" onChange={(event) => void onFile(event)} />
      </div>

      {importChapter.isPending ? <p className="text-sm text-muted-foreground">{t('course.importing')}</p> : null}
      {importChapter.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t('course.importError')} <span className="text-xs">({importChapter.error.message})</span>
        </p>
      ) : null}
      {outcome?.ok ? (
        <div role="status" className="text-sm" data-testid="import-outcome">
          <p>
            {t('course.imported', { number: outcome.number, title: outcome.title })}{' '}
            {t('course.diagrams', { count: outcome.diagrams })} · {t('course.exercises', { count: outcome.exercises })}
            {outcome.removed > 0 ? ` · ${t('course.removed', { count: outcome.removed })}` : ''}
          </p>
          {outcome.warnings.length > 0 ? (
            <ul className="mt-1 list-disc pl-5 text-amber-700 dark:text-amber-400">
              {outcome.warnings.map((warning, index) => <li key={index}>{describe(warning)}</li>)}
            </ul>
          ) : null}
        </div>
      ) : null}
      {outcome && !outcome.ok ? (
        <div role="alert" className="text-sm" data-testid="import-problems">
          <p className="text-destructive">{t('course.refused', { count: outcome.problems.length })}</p>
          <ul className="mt-1 list-disc pl-5">
            {outcome.problems.map((problem, index) => <li key={index}>{describe(problem)}</li>)}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
