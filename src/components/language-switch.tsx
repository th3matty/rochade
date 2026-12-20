import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { LANGUAGES } from '@/i18n'

export function LanguageSwitch() {
  const { i18n } = useTranslation()
  return (
    <div className="flex gap-1">
      {LANGUAGES.map(({ code, label }) => (
        <Button
          key={code}
          size="sm"
          variant={i18n.resolvedLanguage === code ? 'secondary' : 'ghost'}
          onClick={() => void i18n.changeLanguage(code)}
        >
          {label}
        </Button>
      ))}
    </div>
  )
}
