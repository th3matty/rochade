import { useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useImportPgn, type GameSource } from './games-api'
import type { ImportFailure } from './pgn-import'

/** Paste PGN or pick .pgn files; shows what was imported, skipped and rejected. */
export function ImportPanel() {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const importPgn = useImportPgn()
  const outcome = importPgn.data

  function run(pgn: string, source: GameSource, onDone?: () => void) {
    importPgn.mutate({ text: pgn, source }, { onSuccess: onDone })
  }

  function onPaste(event: FormEvent) {
    event.preventDefault()
    run(text, 'paste', () => setText(''))
  }

  async function onFiles(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target
    const files = Array.from(input.files ?? [])
    if (files.length === 0) return
    const contents = await Promise.all(files.map((file) => file.text()))
    // Lets the same file be picked again after fixing it.
    input.value = ''
    run(contents.join('\n\n'), 'file')
  }

  function describe(failure: ImportFailure): string {
    const players = failure.white || failure.black ? ` (${failure.white ?? '?'} – ${failure.black ?? '?'})` : ''
    const base = { index: failure.index, players }
    if (failure.reason === 'illegal') {
      return t('games.failure.illegal', { ...base, san: failure.san, number: Math.ceil(failure.ply / 2) })
    }
    return t(`games.failure.${failure.reason}`, base)
  }

  const nothingFound = outcome && outcome.imported === 0 && outcome.duplicates === 0 && outcome.failures.length === 0

  return (
    <section className="flex flex-col gap-2 rounded-lg border p-4">
      <h2 className="text-sm font-medium">{t('games.importTitle')}</h2>
      <form onSubmit={onPaste} className="flex flex-col gap-2">
        <Textarea
          aria-label={t('games.pasteLabel')}
          placeholder={t('games.pastePlaceholder')}
          rows={4}
          className="max-h-48 font-mono text-xs"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={!text.trim() || importPgn.isPending}>
            {t('games.import')}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={importPgn.isPending} onClick={() => fileInput.current?.click()}>
            {t('games.chooseFiles')}
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".pgn,application/x-chess-pgn,text/plain"
            multiple
            hidden
            data-testid="pgn-files"
            onChange={(event) => void onFiles(event)}
          />
        </div>
      </form>

      {importPgn.isPending ? <p className="text-sm text-muted-foreground">{t('games.importing')}</p> : null}
      {importPgn.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t('games.importError')} <span className="text-xs">({importPgn.error.message})</span>
        </p>
      ) : null}
      {outcome && !importPgn.isPending ? (
        <div role="status" className="flex flex-col gap-1 text-sm" data-testid="import-outcome">
          {nothingFound ? <p>{t('games.nothingFound')}</p> : null}
          {outcome.imported > 0 ? <p>{t('games.imported', { count: outcome.imported })}</p> : null}
          {outcome.duplicates > 0 ? <p className="text-muted-foreground">{t('games.duplicates', { count: outcome.duplicates })}</p> : null}
          {outcome.failures.length > 0 ? (
            <ul className="text-destructive">
              {outcome.failures.map((failure) => (
                <li key={failure.index}>{describe(failure)}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
