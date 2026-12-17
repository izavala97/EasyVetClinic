import { useEffect, useState } from 'react'
import { getJson } from '../api'
import { saveCommunication, type WhatsAppConsent } from '../communication'
import { useTranslation } from '../useTranslation'

export function GuardianWhatsAppConsent({ guardianId }: { guardianId: string }) {
  const { t } = useTranslation()
  const [consent, setConsent] = useState<WhatsAppConsent>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const path = `/api/guardians/${guardianId}/whatsapp`
  useEffect(() => {
    let active = true
    void getJson<WhatsAppConsent>(path).then(value => { if (active) setConsent(value) })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'WhatsApp permission could not be loaded.') })
    return () => { active = false }
  }, [path])
  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!consent || busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      const response = await saveCommunication(path, { ...consent, expectedVersion: consent.version })
      const saved: WhatsAppConsent = await response.json()
      setConsent(saved)
      setNotice('WhatsApp permission saved.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'WhatsApp permission could not be saved.') }
    finally { setBusy(false) }
  }
  return <form className="panel clinic-profile-form" onSubmit={event => void save(event)}>
    <h2>{t("WhatsApp permission")}</h2>
    <p>{t("Record explicit permission for prescriptions and appointment messages. Include the country code; permission is never assumed from a contact phone number.")}</p>
    {error && <p className="notice error" role="alert">{t(error)}</p>}{notice && <p className="notice" role="status">{t(notice)}</p>}
    {consent && <fieldset disabled={busy}>
      <label>{t("International WhatsApp number")}<input type="tel" placeholder="+525512345678" value={consent.phone}
        onChange={event => setConsent({ ...consent, phone: event.target.value })} /></label>
      <label><input type="checkbox" checked={consent.allowed} onChange={event => setConsent({ ...consent, allowed: event.target.checked })} />{t("The guardian authorized WhatsApp messages")}</label>
      <label>{t("Consent or revocation evidence")}<textarea required maxLength={1000} value={consent.evidence}
        onChange={event => setConsent({ ...consent, evidence: event.target.value })} /></label>
      <button type="submit" className="primary-action">{t("Save WhatsApp permission")}</button>
    </fieldset>}
  </form>
}
