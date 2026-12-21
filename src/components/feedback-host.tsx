import { XIcon } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { dismissToast, useFeedback } from '@/lib/feedback'

// The dialog brings its own library code; it is fetched when a question is first asked.
const ConfirmDialog = lazy(() => import('./confirm-dialog').then((module) => ({ default: module.ConfirmDialog })))

/** Shows the open question and the toasts. Mounted once, in the layout of the signed-in app. */
export function FeedbackHost() {
  const { t } = useTranslation()
  const { asking, toasts } = useFeedback()
  return (
    <>
      {asking ? (
        <Suspense fallback={null}>
          <ConfirmDialog request={asking} onAnswer={asking.answer} />
        </Suspense>
      ) : null}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 p-4 sm:items-end" data-testid="toasts">
        {toasts.map((item) => (
          <div
            key={item.id}
            role={item.tone === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex w-full max-w-sm items-start gap-2 rounded-lg border bg-popover p-3 text-sm text-popover-foreground shadow-lg ${item.tone === 'error' ? 'border-destructive/50 text-destructive' : ''}`}
          >
            <p className="min-w-0 flex-1">{item.text}</p>
            <button type="button" aria-label={t('feedback.close')} className="rounded p-0.5 text-muted-foreground hover:text-foreground" onClick={() => dismissToast(item.id)}>
              <XIcon className="size-4" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </>
  )
}
