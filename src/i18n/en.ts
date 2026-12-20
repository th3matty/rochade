export const en = {
  app: { name: 'Rochade', tagline: 'Chess training toward DWZ 1800' },
  auth: {
    email: 'Email',
    password: 'Password',
    newPassword: 'New password',
    signIn: 'Sign in',
    signOut: 'Sign out',
    signInWith: 'Continue with {{provider}}',
    forgotPassword: 'Forgot password?',
    backToSignIn: 'Back to sign in',
    resetTitle: 'Reset password',
    resetDescription: 'We will email you a link to choose a new password.',
    sendResetLink: 'Send reset link',
    resetSent: 'If an account exists for this address, a reset link is on its way.',
    chooseNewPassword: 'Choose a new password',
    savePassword: 'Save password',
    passwordSaved: 'Password saved.',
    invalidResetLink: 'This reset link is invalid or has expired. Request a new one.',
    passwordTooShort: 'Use at least 8 characters.',
    invalidCredentials: 'Email or password is incorrect.',
    genericError: 'Something went wrong. Please try again.',
  },
  home: {
    signedInAs: 'Signed in as {{email}}',
    comingNext: 'Next: board, engine and game analysis.',
  },
  setup: {
    title: 'Supabase is not configured',
    body: 'Copy .env.example to .env.local, fill in the project URL and publishable key, then restart the dev server.',
  },
}

export type Translation = typeof en
