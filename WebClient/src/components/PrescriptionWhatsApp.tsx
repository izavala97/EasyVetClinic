import { useEffect, useRef, useState } from 'react'
import type { ClinicProfile, Consultation, Patient } from '../api'
import { apiFetch, ensureSuccess, getJson } from '../api'
import type { WhatsAppDelivery, WhatsAppRecipient, WhatsAppSettings } from '../communication'
import { useTranslation } from '../useTranslation'

export function PrescriptionWhatsApp({ visit, clinic, patient }: { visit: Consultation; clinic: ClinicProfile; patient: Patient }) {
  const { t } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const [recipients, setRecipients] = useState<WhatsAppRecipient[]>([])
  const [settings, setSettings] = useState<WhatsAppSettings>()
  const [deliveries, setDeliveries] = useState<WhatsAppDelivery[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const element = dialog.current
    return () => element?.close()
  }, [])
  async function load() {
    const [configuration, contacts, history] = await Promise.all([
      getJson<WhatsAppSettings>('/api/clinic/whatsapp'), getJson<WhatsAppRecipient[]>(`/api/patients/${patient.id}/whatsapp-recipients`),
      getJson<WhatsAppDelivery[]>(`/api/clinic/whatsapp/deliveries?consultationId=${visit.id}`),
    ])
    setSettings(configuration); setRecipients(contacts); setDeliveries(history); setReady(true)
  }
  async function review() {
    dialog.current?.showModal()
    setBusy(true); setError(''); setReady(false)
    try { await load() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'WhatsApp recipients could not be loaded.') }
    finally { setBusy(false) }
  }
  async function send() {
    if (busy) return
    setBusy(true); setError('')
    try {
      const { prescriptionPdf } = await import('../prescriptionPdf')
      const body = new FormData()
      body.append('file', await prescriptionPdf(visit, clinic, patient), 'prescription.pdf')
      body.append('expectedVersion', String(visit.version))
      const response = await apiFetch(`/api/consultations/${visit.id}/whatsapp-prescription`, { method: 'POST', body })
      await ensureSuccess(response)
      const result: WhatsAppDelivery[] = await response.json()
      setDeliveries(result)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The prescription could not be queued for WhatsApp.') }
    finally { setBusy(false) }
  }
  return <>
    <button className="secondary-action" type="button" onClick={() => void review()}>{t("Send by WhatsApp to all guardians")}</button>
    <dialog className="photo-picker" ref={dialog} aria-label={t("Send prescription by WhatsApp")} onCancel={event => {
      if (busy) event.preventDefault()
    }}>
      <h2>{t("Send prescription by WhatsApp")}</h2>
      {error && <p className="notice error" role="alert">{t(error)}</p>}
      {settings?.simulated && <p className="notice">{t("Simulation mode: no messages leave this application.")}</p>}
      {ready && !settings?.enabled && <p role="status">{t("WhatsApp is not enabled for this clinic.")}</p>}
      <p>{t("Review all linked guardians. Only authorized international numbers receive the prescription PDF. Shared numbers receive one copy.")}</p>
      <ul className="whatsapp-recipient-list">{recipients.map(item => <li key={item.guardianId}>
        <strong>{item.name}</strong> {item.phone && `+${item.phone}`} · {t(item.eligible ? 'Authorized' : 'Not authorized')}
      </li>)}</ul>
      {deliveries.length > 0 && <section aria-label={t("Prescription delivery status")} role="status">
        {deliveries.map(item => <p key={item.id}>+{item.phone} · {t(item.status)}{item.error && <> · {t(item.error)}</>}</p>)}
      </section>}
      {busy && <p role="status">{t("Preparing WhatsApp delivery...")}</p>}
      <div className="form-actions">
        <button className="primary-action" type="button" disabled={busy || !ready || !settings?.enabled || !recipients.some(item => item.eligible)}
          onClick={() => void send()}>{t("Confirm PDF delivery")}</button>
        <button className="secondary-action" type="button" disabled={busy} onClick={() => {
          setBusy(true); setError('')
          void load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'WhatsApp recipients could not be loaded.')).finally(() => setBusy(false))
        }}>{t("Refresh delivery status")}</button>
        <button className="secondary-action" type="button" disabled={busy} onClick={() => dialog.current?.close()}>{t("Close")}</button>
      </div>
    </dialog>
  </>
}
