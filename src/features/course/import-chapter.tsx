import { useRef, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import type { ChapterProblem, ChapterWarning } from './chapter-file'
import { useImportChapters } from './course-api'

/** Picks chapter files, imports them, and says for each what was stored or why it was refused. */
export function ImportChapter() {
  const { t } = useTranslation()
  const fileInput = useRef<HTMLInputElement>(null)
  const importChapters = useImportChapters()

  async function onFiles(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target
    const files = Array.from(input.files ?? []).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    if (files.length === 0) return
    const read = await Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() })))
    // Lets the same file be picked again after fixing it.
    input.value = ''
    importChapters.mutate(read)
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
        <Button size="sm" disabled={importChapters.isPending} onClick={() => fileInput.current?.click()}>
          {t('course.chooseFile')}
        </Button>
        <input ref={fileInput} type="file" accept=".json,application/json" multiple hidden data-testid="chapter-file" onChange={(event) => void onFiles(event)} />
      </div>

      {importChapters.isPending ? <p className="text-sm text-muted-foreground">{t('course.importing')}</p> : null}
      {importChapters.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t('course.importError')} <span className="text-xs">({importChapters.error.message})</span>
        </p>
      ) : null}
      {importChapters.data ? (
        <ul className="flex flex-col gap-2 text-sm" data-testid="import-outcomes">
          {importChapters.data.map(({ name, outcome }) => (
            <li key={name}>
              {outcome.ok ? (
                <div role="status" data-testid="import-outcome">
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
              ) : 'failed' in outcome ? (
                <p role="alert" className="text-destructive" data-testid="import-problems">
                  {name}: {t('course.importError')} <span className="text-xs">({outcome.failed})</span>
                </p>
              ) : (
                <div role="alert" data-testid="import-problems">
                  <p className="text-destructive">{name}: {t('course.refused', { count: outcome.problems.length })}</p>
                  <ul className="mt-1 list-disc pl-5">
                    {outcome.problems.map((problem, index) => <li key={index}>{describe(problem)}</li>)}
                  </ul>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
