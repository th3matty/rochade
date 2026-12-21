import { createFileRoute, Link } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Color } from '@/features/board/position'
import {
  countRepertoireMoves,
  useCreateRepertoire,
  useDeleteRepertoire,
  useMergeRepertoire,
  useRenameRepertoire,
  useRepertoires,
  type Repertoire,
} from '@/features/repertoire/repertoire-api'
import { confirmAction, toast } from '@/lib/feedback'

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
                    <RepertoireItem key={item.id} repertoire={item} others={items.filter((other) => other.id !== item.id)} />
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

type ItemProps = {
  repertoire: Repertoire
  /** The other repertoires of the same colour: the ones this one can be merged into. */
  others: Repertoire[]
}

function RepertoireItem({ repertoire, others }: ItemProps) {
  const { t } = useTranslation()
  const rename = useRenameRepertoire()
  const remove = useDeleteRepertoire()
  const merge = useMergeRepertoire()
  const [draft, setDraft] = useState<string | null>(null)
  /** The repertoire chosen to merge into; null while the choice is not open. */
  const [mergeInto, setMergeInto] = useState<string | null>(null)
  const [countFailed, setCountFailed] = useState(false)

  function onRename(event: FormEvent) {
    event.preventDefault()
    const name = draft?.trim()
    if (!name || name === repertoire.name) return setDraft(null)
    rename.mutate({ id: repertoire.id, name }, { onSuccess: () => setDraft(null) })
  }

  async function onDelete() {
    const { name } = repertoire
    if (!(await confirmAction({ title: t('repertoire.confirmDeleteTitle', { name }), description: t('repertoire.confirmDelete'), confirm: t('repertoire.delete'), destructive: true }))) return
    remove.mutate(repertoire.id, { onSuccess: () => toast(t('repertoire.deleted', { name })) })
  }

  async function onMerge(event: FormEvent) {
    event.preventDefault()
    const target = others.find((other) => other.id === mergeInto)
    if (!target) return
    setCountFailed(false)
    let total: number
    try {
      total = await countRepertoireMoves(repertoire.id)
    } catch {
      return setCountFailed(true)
    }
    const names = { source: repertoire.name, target: target.name }
    const go = await confirmAction({ title: t('repertoire.confirmMergeTitle', names), description: t('repertoire.confirmMerge', { count: total, ...names }), confirm: t('repertoire.mergeGo'), destructive: true })
    if (!go) return
    merge.mutate({ source: repertoire.id, target: target.id }, { onSuccess: (moved) => toast(t('repertoire.merged', { target: target.name, moved, total })) })
  }

  if (mergeInto !== null) {
    return (
      <li>
        <form onSubmit={(event) => void onMerge(event)} className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
          <label className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <span>{t('repertoire.mergeInto', { name: repertoire.name })}</span>
            <select
              className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm"
              value={mergeInto}
              onChange={(event) => setMergeInto(event.target.value)}
            >
              {others.map((other) => (
                <option key={other.id} value={other.id}>{other.name}</option>
              ))}
            </select>
          </label>
          <Button type="submit" size="sm" disabled={merge.isPending}>{t('repertoire.mergeGo')}</Button>
          <Button type="button" variant="outline" size="sm" disabled={merge.isPending} onClick={() => setMergeInto(null)}>{t('repertoire.cancel')}</Button>
          {merge.isError || countFailed ? <p role="alert" className="w-full text-destructive">{t('repertoire.mergeError')}</p> : null}
        </form>
      </li>
    )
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
    <li className="flex flex-wrap items-center gap-2">
      <Link to="/repertoire/$id" params={{ id: repertoire.id }} className="min-w-24 flex-1 truncate rounded px-1 py-1 text-sm hover:bg-muted">
        {repertoire.name}
      </Link>
      <Button variant="outline" size="sm" onClick={() => setDraft(repertoire.name)}>{t('repertoire.rename')}</Button>
      {others.length > 0 ? (
        <Button variant="outline" size="sm" onClick={() => setMergeInto(others[0].id)}>{t('repertoire.merge')}</Button>
      ) : null}
      <Button
        variant="outline"
        size="sm"
        disabled={remove.isPending}
        onClick={() => void onDelete()}
      >
        {t('repertoire.delete')}
      </Button>
    </li>
  )
}
