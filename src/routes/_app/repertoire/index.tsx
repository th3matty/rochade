import { createFileRoute, Link } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Color } from '@/features/board/position'
import {
  useCreateRepertoire,
  useDeleteRepertoire,
  useRenameRepertoire,
  useRepertoires,
  type Repertoire,
} from '@/features/repertoire/repertoire-api'

export const Route = createFileRoute('/_app/repertoire/')({ component: Repertoires })

function Repertoires() {
  const { t } = useTranslation()
  const repertoires = useRepertoires()
  const create = useCreateRepertoire()
  const [name, setName] = useState('')
  const [color, setColor] = useState<Color>('white')

  function onCreate(event: FormEvent) {
    event.preventDefault()
    create.mutate({ name: name.trim(), color }, { onSuccess: () => setName('') })
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('repertoire.title')}</h1>

      <form onSubmit={onCreate} className="flex flex-wrap items-center gap-2 rounded-lg border p-4">
        <Input
          aria-label={t('repertoire.name')}
          placeholder={t('repertoire.namePlaceholder')}
          className="max-w-xs"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <div role="radiogroup" aria-label={t('repertoire.color')} className="flex gap-1">
          {(['white', 'black'] as const).map((side) => (
            <Button
              key={side}
              type="button"
              role="radio"
              aria-checked={color === side}
              variant={color === side ? 'default' : 'outline'}
              size="sm"
              onClick={() => setColor(side)}
            >
              {t(`repertoire.${side}`)}
            </Button>
          ))}
        </div>
        <Button type="submit" size="sm" disabled={!name.trim() || create.isPending}>
          {t('repertoire.create')}
        </Button>
        {create.isError ? <p role="alert" className="w-full text-sm text-destructive">{t('repertoire.saveError')}</p> : null}
      </form>

      {repertoires.isPending ? <p className="text-sm text-muted-foreground">{t('repertoire.loading')}</p> : null}
      {repertoires.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t('repertoire.loadError')} <span className="text-xs">({repertoires.error.message})</span>
        </p>
      ) : null}
      {repertoires.data ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(['white', 'black'] as const).map((side) => {
            const items = repertoires.data.filter((item) => item.color === side)
            return (
              <section key={side} className="rounded-lg border p-4" data-testid={`repertoires-${side}`}>
                <h2 className="mb-2 text-sm font-medium">{t(`repertoire.${side}`)}</h2>
                {items.length === 0 ? <p className="text-sm text-muted-foreground">{t('repertoire.empty')}</p> : null}
                <ul className="flex flex-col gap-1">
                  {items.map((item) => (
                    <RepertoireItem key={item.id} repertoire={item} />
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

function RepertoireItem({ repertoire }: { repertoire: Repertoire }) {
  const { t } = useTranslation()
  const rename = useRenameRepertoire()
  const remove = useDeleteRepertoire()
  const [draft, setDraft] = useState<string | null>(null)

  function onRename(event: FormEvent) {
    event.preventDefault()
    const name = draft?.trim()
    if (!name || name === repertoire.name) return setDraft(null)
    rename.mutate({ id: repertoire.id, name }, { onSuccess: () => setDraft(null) })
  }

  if (draft !== null) {
    return (
      <li>
        <form onSubmit={onRename} className="flex items-center gap-2">
          <Input
            autoFocus
            aria-label={t('repertoire.name')}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => event.key === 'Escape' && setDraft(null)}
          />
          <Button type="submit" size="sm" disabled={rename.isPending}>{t('repertoire.save')}</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setDraft(null)}>{t('repertoire.cancel')}</Button>
        </form>
      </li>
    )
  }

  return (
    <li className="flex items-center gap-2">
      <Link to="/repertoire/$id" params={{ id: repertoire.id }} className="flex-1 truncate rounded px-1 py-1 text-sm hover:bg-muted">
        {repertoire.name}
      </Link>
      <Button variant="outline" size="sm" onClick={() => setDraft(repertoire.name)}>{t('repertoire.rename')}</Button>
      <Button
        variant="outline"
        size="sm"
        disabled={remove.isPending}
        onClick={() => window.confirm(t('repertoire.confirmDelete', { name: repertoire.name })) && remove.mutate(repertoire.id)}
      >
        {t('repertoire.delete')}
      </Button>
    </li>
  )
}
