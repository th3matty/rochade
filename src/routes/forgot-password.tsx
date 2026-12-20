import { createFileRoute, Link } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AuthCard } from '@/features/auth/auth-card'
import { requireSupabase } from '@/lib/supabase'

export const Route = createFileRoute('/forgot-password')({ component: ForgotPassword })

function ForgotPassword() {
  const { t } = useTranslation()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setPending(true)
    setError(null)
    const { error: resetError } = await requireSupabase().auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    })
    setPending(false)
    if (resetError) {
      setError(t('auth.genericError'))
      return
    }
    setSent(true)
  }

  return (
    <AuthCard title={t('auth.resetTitle')} description={t('auth.resetDescription')}>
      {sent ? (
        <p role="status" className="text-sm">{t('auth.resetSent')}</p>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">{t('auth.email')}</Label>
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" disabled={pending}>{t('auth.sendResetLink')}</Button>
        </form>
      )}
      <Link to="/login" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        {t('auth.backToSignIn')}
      </Link>
    </AuthCard>
  )
}
