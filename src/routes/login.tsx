import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AuthCard } from '@/features/auth/auth-card'
import { enabledOAuthProviders, OAUTH_LABELS, type OAuthProvider } from '@/features/auth/auth-methods'
import { requireSupabase, supabase } from '@/lib/supabase'

export const Route = createFileRoute('/login')({
  beforeLoad: async () => {
    if (!supabase) return
    const { data } = await supabase.auth.getSession()
    if (data.session) throw redirect({ to: '/' })
  },
  component: Login,
})

function Login() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setPending(true)
    setError(null)
    const { error: signInError } = await requireSupabase().auth.signInWithPassword({ email, password })
    setPending(false)
    if (signInError) {
      setError(t(signInError.status === 400 ? 'auth.invalidCredentials' : 'auth.genericError'))
      return
    }
    await navigate({ to: '/' })
  }

  async function signInWith(provider: OAuthProvider) {
    setError(null)
    const { error: oauthError } = await requireSupabase().auth.signInWithOAuth({
      provider,
      options: { redirectTo: window.location.origin },
    })
    if (oauthError) setError(t('auth.genericError'))
  }

  return (
    <AuthCard title={t('app.name')} description={t('app.tagline')}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="email">{t('auth.email')}</Label>
          <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="password">{t('auth.password')}</Label>
          <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <Button type="submit" disabled={pending}>{t('auth.signIn')}</Button>
      </form>
      {enabledOAuthProviders.map((provider) => (
        <Button key={provider} variant="outline" onClick={() => void signInWith(provider)}>
          {t('auth.signInWith', { provider: OAUTH_LABELS[provider] })}
        </Button>
      ))}
      <Link to="/forgot-password" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        {t('auth.forgotPassword')}
      </Link>
    </AuthCard>
  )
}
