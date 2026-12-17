import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from './useTranslation'
import { useAuthentication } from './auth'
import { getJson, type ClinicProfile } from './api'
import i18n from './i18n'
import { applyTheme } from './themes'

export function ClinicLanguage({ children }: { children: ReactNode }) {
  const { currentUser } = useAuthentication()
  const clinicId = currentUser?.isSuspended && !currentUser.isPlatformOwner ? null : currentUser?.clinicId ?? null
  return <LanguageLoader key={clinicId} clinicId={clinicId}>{children}</LanguageLoader>
}

function LanguageLoader({ children, clinicId }: { children: ReactNode; clinicId: string | null }) {
  const { t, language } = useTranslation()
  const [loadedClinic, setLoadedClinic] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => { document.documentElement.lang = language }, [language])

  useEffect(() => {
    let active = true
    if (!clinicId) {
      applyTheme()
      void i18n.changeLanguage('en')
      return
    }
    void getJson<ClinicProfile>('/api/clinic').then(profile => {
      if (!active) return
      applyTheme(profile.theme)
      i18n.changeLanguage(profile.language)
      if (active) setLoadedClinic(clinicId)
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Clinic language could not be loaded.')
    })
    return () => { active = false }
  }, [clinicId, retry])

  if (clinicId && error) return <main className="authentication-shell"><section className="panel">
    <p className="notice error" role="alert">{t(error)}</p>
    <button className="secondary-action" onClick={() => { setError(''); setRetry(value => value + 1) }}>{t('Retry')}</button>
  </section></main>
  if (clinicId && loadedClinic !== clinicId) return <main className="authentication-shell"><p>{t('Loading clinic settings...')}</p></main>
  return children
}
