import { useTranslation } from '../useTranslation'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { apiFetch, ensureSuccess } from '../api'
import { useAuthentication } from '../auth'

export function InvitationPage() {
  const { t } = useTranslation()

  const { currentUser, refreshCurrentUser, signOut } = useAuthentication()
  const navigate = useNavigate()
  const [token] = useState(() => sessionStorage.getItem('clinicInvitation'))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [pendingClinic, setPendingClinic] = useState('')

  async function accept() {
    setBusy(true)
    setError('')
    try {
      const response = await apiFetch('/api/invitations/accept', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
      })
      await ensureSuccess(response)
      const result: { status: 'Pending' | 'Approved'; clinicName: string } = await response.json()
      if (result.status === 'Pending') setPendingClinic(result.clinicName)
      else if (result.status === 'Approved') {
        sessionStorage.removeItem('clinicInvitation')
        await refreshCurrentUser()
        navigate('/')
      } else throw new Error('The invitation service returned an unexpected status.')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Invitation could not be accepted.')
    } finally { setBusy(false) }
  }

  function cancel() {
    sessionStorage.removeItem('clinicInvitation')
    navigate('/')
  }

  return <section className="panel"><p className="eyebrow">{t("Clinic invitation")}</p><h1>{t("Join your clinic")}</h1>
    <p>{t("Request access and ask the clinic administrator to verify your account ID through a trusted channel. Invitations expire after seven days.")}</p>
    <p>{t("Your account ID:")} <code>{currentUser?.objectId}</code></p>
    {pendingClinic && <p role="status">{t("Your request for {{clinic}} is awaiting administrator approval. Contact the clinic and share your account ID securely.", { clinic: pendingClinic })}</p>}
    {error && <div className="notice error" role="alert">{t(error)}</div>}
    {!token && <div className="notice error">{t("No invitation link found. Open the complete link provided by your administrator.")}</div>}
    <div className="form-actions"><button className="primary-action" disabled={!token || busy} onClick={() => void accept()}>{pendingClinic ? t("Check approval") : t("Request access")}</button><button className="secondary-action" disabled={busy} onClick={cancel}>{t("Cancel")}</button><button className="secondary-action" disabled={busy} onClick={() => void signOut()}>{t("Sign out to switch accounts")}</button></div>
  </section>
}
