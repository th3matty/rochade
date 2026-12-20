import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AuthCard } from '@/features/auth/auth-card'
import { useAuth } from '@/features/auth/auth-context'
import { requireSupabase } from '@/lib/supabase'

const MIN_PASSWORD_LENGTH = 8

export const Route = createFileRoute('/reset-password')({ component: ResetPassword })

/** The emailed link signs the user in with a recovery session; this page then sets the new password. */
function ResetPassword() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { session, loading } = useAuth()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(t('auth.passwordTooShort'))
      return
    }
    setPending(true)
    setError(null)
    const { error: updateError } = await requireSupabase().auth.updateUser({ password })
    setPending(false)
    if (updateError) {
      setError(t('auth.genericError'))
      return
    }
    await navigate({ to: '/' })
  }

  if (loading) return null

  return (
    <AuthCard title={t('auth.chooseNewPassword')}>
      {session ? (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="password">{t('auth.newPassword')}</Label>
            <Input id="password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" disabled={pending}>{t('auth.savePassword')}</Button>
        </form>
      ) : (
        <>
          <p role="alert" className="text-sm text-destructive">{t('auth.invalidResetLink')}</p>
          <Link to="/forgot-password" className="text-sm underline-offset-4 hover:underline">{t('auth.resetTitle')}</Link>
        </>
      )}
    </AuthCard>
  )
}
