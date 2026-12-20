import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { parsePgnTrees, writePgn, type ParsedGame } from '@/features/board/position'
import { useImportRepertoireMoves } from './repertoire-api'
import { exportMoves, planImport, type RepertoireTree } from './repertoire-tree'

type Outcome = { added: number; skipped: number; failed: number }

/** Adds lines from pasted PGN (one game or a study export with many chapters) and writes the repertoire out as PGN. */
export function PgnPanel({ repertoireId, name, built }: { repertoireId: string; name: string; built: RepertoireTree }) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const importMoves = useImportRepertoireMoves(repertoireId)

  function onImport(event: FormEvent) {
    event.preventDefault()
    const read = parsePgnTrees(text)
    const games = read.filter((game): game is ParsedGame => !('error' in game))
    const plan = planImport(built, games, () => crypto.randomUUID())
    const result = { added: plan.rows.length, skipped: plan.skipped, failed: read.length - games.length }
    if (plan.rows.length === 0) return setOutcome(result)
    importMoves.mutate(plan.rows, {
      onSuccess: () => {
        setOutcome(result)
        setText('')
      },
    })
  }

  function onExport() {
    const pgn = writePgn({ Event: name, Result: '*' }, exportMoves(built))
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([pgn], { type: 'application/x-chess-pgn' }))
    link.download = `${name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'repertoire'}.pgn`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  return (
    <section className="flex flex-col gap-2 rounded-lg border p-4">
      <h2 className="text-sm font-medium">{t('repertoire.pgnTitle')}</h2>
      <form onSubmit={onImport} className="flex flex-col gap-2">
        <Textarea
          aria-label={t('repertoire.pgnLabel')}
          placeholder={t('repertoire.pgnPlaceholder')}
          rows={3}
          className="max-h-40 font-mono text-xs"
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setOutcome(null)
          }}
        />
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={!text.trim() || importMoves.isPending}>{t('repertoire.import')}</Button>
          <Button type="button" variant="outline" size="sm" disabled={built.tree.nodes.length < 2} onClick={onExport}>
            {t('repertoire.export')}
          </Button>
        </div>
      </form>
      {importMoves.isError ? <p role="alert" className="text-sm text-destructive">{t('repertoire.saveError')}</p> : null}
      {outcome ? (
        <div role="status" className="text-sm" data-testid="pgn-outcome">
          <p>{outcome.added > 0 ? t('repertoire.imported', { count: outcome.added }) : t('repertoire.nothingNew')}</p>
          {outcome.skipped > 0 ? <p className="text-muted-foreground">{t('repertoire.skippedStart', { count: outcome.skipped })}</p> : null}
          {outcome.failed > 0 ? <p className="text-destructive">{t('repertoire.failedGames', { count: outcome.failed })}</p> : null}
        </div>
      ) : null}
    </section>
  )
}
