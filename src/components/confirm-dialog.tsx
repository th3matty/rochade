import { useTranslation } from 'react-i18next'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import type { ConfirmRequest } from '@/lib/feedback'

/** The dialog behind `confirmAction`. Loaded when the first question is asked. */
export function ConfirmDialog({ request, onAnswer }: { request: ConfirmRequest; onAnswer: (yes: boolean) => void }) {
  const { t } = useTranslation()
  return (
    // Escape, a click beside the dialog and Cancel all mean no.
    <AlertDialog open onOpenChange={(open) => !open && onAnswer(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{request.title}</AlertDialogTitle>
          {request.description ? <AlertDialogDescription className="whitespace-pre-line">{request.description}</AlertDialogDescription> : null}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('feedback.cancel')}</AlertDialogCancel>
          <AlertDialogAction variant={request.destructive ? 'destructive' : 'default'} onClick={() => onAnswer(true)}>
            {request.confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
