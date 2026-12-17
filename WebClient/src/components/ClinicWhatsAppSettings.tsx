import { useEffect, useState } from 'react'
import { apiFetch, ensureSuccess, getJson } from '../api'
import { saveCommunication, type WhatsAppSettings, type WhatsAppDelivery } from '../communication'
import { useTranslation } from '../useTranslation'
import { formatDateTime } from '../format'

export function ClinicWhatsAppSettings() {
  const { t } = useTranslation()
  const [settings, setSettings] = useState<WhatsAppSettings>()
  const [deliveries, setDeliveries] = useState<WhatsAppDelivery[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  async function load() {
    const [configuration, history] = await Promise.all([getJson<WhatsAppSettings>('/api/clinic/whatsapp'),
      getJson<WhatsAppDelivery[]>('/api/clinic/whatsapp/deliveries')])
    setSettings(configuration); setDeliveries(history)
  }
  useEffect(() => {
    let active = true
    void Promise.all([getJson<WhatsAppSettings>('/api/clinic/whatsapp'), getJson<WhatsAppDelivery[]>('/api/clinic/whatsapp/deliveries')])
      .then(([configuration, history]) => { if (active) { setSettings(configuration); setDeliveries(history) } })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'WhatsApp settings could not be loaded.') })
    return () => { active = false }
  }, [])
  async function run(operation: () => Promise<void>, success: string) {
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try { await operation(); setNotice(success) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'WhatsApp settings could not be saved.') }
    finally { setBusy(false) }
  }
  return <section className="panel">
    <h2>{t("WhatsApp Business")}</h2>
    <p>{t("Connect Meta Cloud API for this clinic. Tokens are configured securely on the server, never in the browser. Enable sending only after Meta approves the templates.")}</p>
    {error && <p className="notice error" role="alert">{t(error)}</p>}{notice && <p className="notice" role="status">{t(notice)}</p>}
    {settings && <form className="clinic-profile-form" onSubmit={event => {
      event.preventDefault()
      void run(async () => {
        const response = await saveCommunication('/api/clinic/whatsapp', { ...settings, expectedVersion: settings.version })
        const saved: WhatsAppSettings = await response.json()
        setSettings(saved)
      }, 'WhatsApp settings saved.')
    }}>
      {settings.simulated && <p className="notice">{t("Simulation mode: no messages leave this application.")}</p>}
      <p role="status">{t(settings.credentialsConfigured ? "Server credentials configured." : "Server credentials are missing. Sending is unavailable.")}</p>
      <fieldset disabled={busy}>
        {([
          ['phoneNumberId', 'Meta phone number ID'], ['templateLanguage', 'Template language code'],
          ['prescriptionTemplate', 'Prescription template name'], ['confirmationTemplate', 'Appointment confirmation template name'],
          ['reminderTemplate', 'Appointment reminder template name'],
        ] as const).map(([field, label]) => <label key={field}>{t(label)}<input value={settings[field]} required={field === 'templateLanguage'}
          maxLength={100} onChange={event => setSettings({ ...settings, [field]: event.target.value })} /></label>)}
        <label><input type="checkbox" checked={settings.enabled} onChange={event => setSettings({ ...settings, enabled: event.target.checked })} />{t("Enable WhatsApp sending")}</label>
        <label><input type="checkbox" checked={settings.appointmentConfirmations} onChange={event => setSettings({ ...settings, appointmentConfirmations: event.target.checked })} />{t("Send a notification when an appointment is scheduled")}</label>
        <label><input type="checkbox" checked={settings.appointmentReminders} onChange={event => setSettings({ ...settings, appointmentReminders: event.target.checked })} />{t("Send a reminder 30 minutes before an appointment")}</label>
        <p>{t("Messages go to all authorized linked guardians, once per phone number. Appointments booked less than 30 minutes ahead do not receive a separate reminder.")}</p>
        <button className="primary-action" type="submit">{t("Save WhatsApp settings")}</button>
      </fieldset>
    </form>}
    <div className="panel-heading"><h3>{t("WhatsApp delivery history")}</h3><button className="secondary-action" type="button" disabled={busy}
      onClick={() => void run(load, 'Delivery history refreshed.')}>{t("Refresh")}</button></div>
    <p>{t("Submitted means accepted by Meta, not delivered. Delivery and read statuses require the verified webhook.")}</p>
    <div className="whatsapp-history">{deliveries.map(item => <article key={item.id}>
      <strong>{t(item.kind)} · +{item.phone}</strong><span>{t(item.status)} · {formatDateTime(new Date(item.createdAt))}</span>
      {item.error && <p role="status">{t(item.error)}</p>}
      {(item.status === 'Failed' || item.status === 'Unknown') && <button className="secondary-action" type="button" disabled={busy} onClick={() => {
        if (!window.confirm(t("Confirm with the recipient that this message was not delivered before retrying. Resending an uncertain message can create a duplicate. Continue?"))) return
        void run(async () => {
          await ensureSuccess(await apiFetch(`/api/clinic/whatsapp/deliveries/${item.id}/retry?confirmedNotDelivered=true`, { method: 'POST' }))
          await load()
        }, 'Message queued for retry.')
      }}>{t("Retry verified undelivered message")}</button>}
    </article>)}</div>
  </section>
}
