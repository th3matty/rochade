import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { MovePatch } from './repertoire-api'
import type { MoveRow } from './repertoire-tree'

const MARKS: [number, string][] = [
  [1, '!'],
  [2, '?'],
  [3, '!!'],
  [4, '??'],
  [5, '!?'],
  [6, '?!'],
]

/** Mark and comment for one move. Mount it with the move's id as key, so each move gets its own draft. */
export function MoveNotes({ row, onChange }: { row: MoveRow; onChange: (patch: MovePatch) => void }) {
  const { t } = useTranslation()
  const [comment, setComment] = useState(row.comment ?? '')

  return (
    <section className="flex flex-col gap-2 rounded-lg border p-4" data-testid="move-notes">
      <div className="flex items-center gap-1" role="group" aria-label={t('repertoire.marks')}>
        {MARKS.map(([nag, glyph]) => {
          const on = row.nags.includes(nag)
          return (
            <Button
              key={nag}
              variant={on ? 'default' : 'outline'}
              size="sm"
              aria-pressed={on}
              className="w-9 font-mono"
              // One quality mark per move: choosing another replaces it, choosing it again removes it.
              onClick={() => onChange({ nags: on ? [] : [nag] })}
            >
              {glyph}
            </Button>
          )
        })}
      </div>
      <Textarea
        aria-label={t('repertoire.comment')}
        placeholder={t('repertoire.commentPlaceholder')}
        rows={2}
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        onBlur={() => {
          const next = comment.trim() || null
          if (next !== row.comment) onChange({ comment: next })
        }}
      />
      <p className="text-xs text-muted-foreground">{t('repertoire.arrowHint')}</p>
    </section>
  )
}
