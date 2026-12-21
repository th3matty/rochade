import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { ROOT, type GameTree, type TreeStep } from './game-tree'

/**
 * The four buttons that walk a line: to its start, one move back, one move on, to its end.
 * They do by tap what the arrow keys do, which a phone does not have.
 */
export function StepButtons({ tree, cursor, onStep }: { tree: GameTree; cursor: number; onStep: (to: TreeStep) => void }) {
  const { t } = useTranslation()
  const node = tree.nodes[cursor] ?? tree.nodes[ROOT]
  const atStart = node.id === ROOT
  const atEnd = node.children.length === 0
  return (
    <>
      <Button variant="outline" size="sm" aria-label={t('analysis.first')} disabled={atStart} onClick={() => onStep('first')}>«</Button>
      <Button variant="outline" size="sm" aria-label={t('analysis.previous')} disabled={atStart} onClick={() => onStep('previous')}>‹</Button>
      <Button variant="outline" size="sm" aria-label={t('analysis.next')} disabled={atEnd} onClick={() => onStep('next')}>›</Button>
      <Button variant="outline" size="sm" aria-label={t('analysis.last')} disabled={atEnd} onClick={() => onStep('last')}>»</Button>
    </>
  )
}
