import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Board } from '@/features/board/board'
import { viewPosition } from '@/features/board/position'
import { deleteCard } from '@/features/training/cards-api'
import { confirmAction, toast } from '@/lib/feedback'
import { lineCardsKey, listLineCards, ONLINE_GAMES_KEY, saveCardCount, type LineCard, type OnlineGameLine } from './online-games-api'

const NO_MOVES = new Map<string, string[]>()
const noMove = () => {}

/** The positions a fetched game gave cards for, as small boards: what was played, the better move, when the card is due, and the way to remove it. */
export function LineCards({ game }: { game: OnlineGameLine }) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const cards = useQuery({ queryKey: lineCardsKey(game.id), queryFn: () => listLineCards(game.id) })
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }), [i18n.language])

  async function remove(card: LineCard) {
    if (!(await confirmAction({ title: t('games.online.cards.confirmRemove'), description: t('games.online.cards.confirmRemoveText'), confirm: t('games.online.cards.remove'), destructive: true }))) return
    try {
      await deleteCard(card.id)
      const left = (cards.data ?? []).filter((item) => item.id !== card.id).length
      await saveCardCount(game.id, left)
      queryClient.setQueryData<OnlineGameLine[]>(ONLINE_GAMES_KEY, (games) => games?.map((item) => (item.id === game.id ? { ...item, cards: left } : item)))
      toast(t('games.online.cards.removed'))
    } catch (error) {
      console.warn('Removing the card failed.', error)
      toast(t('games.online.cards.removeFailed'), 'error')
    } finally {
      await queryClient.invalidateQueries({ queryKey: ['cards'] })
    }
  }

  if (cards.isPending) return <p className="order-last w-full text-muted-foreground">{t('games.loading')}</p>
  if (cards.isError) return <p role="alert" className="order-last w-full text-destructive">{t('games.loadError')}</p>
  if (cards.data.length === 0) return <p className="order-last w-full text-muted-foreground">{t('games.online.cards.none')}</p>
  return (
    <ul className="order-last flex w-full flex-wrap gap-4 pt-1 pb-2" data-testid="line-cards">
      {cards.data.map((card) => {
        const view = viewPosition(card.fen)
        const due = new Date(card.due)
        return (
          <li key={card.id} className="flex w-44 flex-col gap-1">
            {view ? (
              <Link to="/train" search={{ card: card.id }} aria-label={t('games.online.cards.train')} title={t('games.online.cards.train')} className="block rounded-sm hover:opacity-90 focus-visible:ring-3 focus-visible:ring-ring/50">
                <div className="pointer-events-none">
                <Board
                  fen={card.fen}
                  orientation={game.myColor}
                  turn={view.turn}
                  inCheck={view.inCheck}
                  dests={NO_MOVES}
                  lastMove={card.lead_uci ? [card.lead_uci.slice(0, 2), card.lead_uci.slice(2, 4)] : undefined}
                  onMove={noMove}
                />
                </div>
              </Link>
            ) : null}
            <p>
              {card.played ? `${t('games.online.cards.played', { move: card.played })} ` : ''}
              <span className="font-medium">{t('games.online.cards.better', { move: card.answer })}</span>
            </p>
            <p className="text-muted-foreground">{due <= new Date() ? t('games.online.cards.dueNow') : t('games.online.cards.due', { date: dateFormat.format(due) })}</p>
            <button type="button" className="self-start text-destructive hover:underline" onClick={() => void remove(card)}>
              {t('games.online.cards.remove')}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
