import i18n from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'

export const LANGUAGES = [
  { code: 'de', label: 'Deutsch' },
  { code: 'en', label: 'English' },
] as const

/** Each language is a file of its own, so a visit downloads only the one in use. */
const TEXTS: Record<string, () => Promise<object>> = {
  de: () => import('./de').then((module) => module.de),
  en: () => import('./en').then((module) => module.en),
}

/** Settles when the texts of the language in use are there. The app is drawn after that. */
export const textsReady = i18n
  .use({
    type: 'backend' as const,
    read(language: string, _namespace: string, done: (error: unknown, texts: object | null) => void) {
      const load = TEXTS[language]
      if (!load) return done(null, {})
      load().then((texts) => done(null, texts), (error: unknown) => done(error, null))
    },
  })
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    supportedLngs: LANGUAGES.map((language) => language.code),
    // English stands in for a language the app does not have. A language it has is complete
    // (the types see to that), so English is not loaded beside it.
    fallbackLng: (code) => (LANGUAGES.some((language) => code?.startsWith(language.code)) ? [] : ['en']),
    interpolation: { escapeValue: false },
    detection: { order: ['localStorage', 'navigator'], caches: ['localStorage'] },
  })

i18n.on('languageChanged', (language) => {
  document.documentElement.lang = language
})

export default i18n
