import type { Translation } from './en'

export const de: Translation = {
  app: { name: 'Rochade', tagline: 'Schachtraining auf dem Weg zu DWZ 1800' },
  auth: {
    email: 'E-Mail',
    password: 'Passwort',
    newPassword: 'Neues Passwort',
    signIn: 'Anmelden',
    signOut: 'Abmelden',
    signInWith: 'Weiter mit {{provider}}',
    forgotPassword: 'Passwort vergessen?',
    backToSignIn: 'Zurück zur Anmeldung',
    resetTitle: 'Passwort zurücksetzen',
    resetDescription: 'Wir senden dir einen Link, mit dem du ein neues Passwort wählen kannst.',
    sendResetLink: 'Link senden',
    resetSent: 'Falls ein Konto mit dieser Adresse existiert, ist ein Link unterwegs.',
    chooseNewPassword: 'Neues Passwort wählen',
    savePassword: 'Passwort speichern',
    passwordSaved: 'Passwort gespeichert.',
    invalidResetLink: 'Dieser Link ist ungültig oder abgelaufen. Fordere einen neuen an.',
    passwordTooShort: 'Mindestens 8 Zeichen verwenden.',
    invalidCredentials: 'E-Mail oder Passwort ist falsch.',
    genericError: 'Etwas ist schiefgelaufen. Bitte versuche es erneut.',
  },
  home: {
    signedInAs: 'Angemeldet als {{email}}',
    comingNext: 'Als Nächstes: Brett, Engine und Partieanalyse.',
  },
  setup: {
    title: 'Supabase ist nicht konfiguriert',
    body: 'Kopiere .env.example nach .env.local, trage Projekt-URL und Publishable Key ein und starte den Dev-Server neu.',
  },
}
