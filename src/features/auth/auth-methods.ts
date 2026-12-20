/**
 * Sign-in methods are data, not code paths. Email and password is always on.
 * An OAuth provider is switched on by (1) enabling it in the Supabase dashboard and
 * (2) listing it in VITE_AUTH_OAUTH_PROVIDERS, e.g. "github,google".
 * The login page renders one button per enabled provider; nothing else changes.
 */
export const SUPPORTED_OAUTH_PROVIDERS = ['github', 'google', 'apple', 'azure', 'gitlab', 'discord'] as const

export type OAuthProvider = (typeof SUPPORTED_OAUTH_PROVIDERS)[number]

export const OAUTH_LABELS: Record<OAuthProvider, string> = {
  github: 'GitHub',
  google: 'Google',
  apple: 'Apple',
  azure: 'Microsoft',
  gitlab: 'GitLab',
  discord: 'Discord',
}

export function parseOAuthProviders(raw: string | undefined): OAuthProvider[] {
  if (!raw) return []
  const requested = raw.split(',').map((entry) => entry.trim().toLowerCase())
  return SUPPORTED_OAUTH_PROVIDERS.filter((provider) => requested.includes(provider))
}

export const enabledOAuthProviders = parseOAuthProviders(
  import.meta.env.VITE_AUTH_OAUTH_PROVIDERS as string | undefined,
)
