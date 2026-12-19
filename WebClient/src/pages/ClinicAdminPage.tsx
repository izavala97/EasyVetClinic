import i18n from '../i18n'
import { invitationRole, roleLabel } from '../roles'
import { useTranslation } from '../useTranslation'
import { useEffect, useState } from 'react'
import { apiFetch, ensureSuccess, getJson, type ClinicUser, type CreatedInvitation, type Invitation } from '../api'
import { useAuthentication } from '../auth'
import { useSuccessBanner } from '../successBanner'

const roles = ['ClinicAdmin', 'Veterinarian', 'Staff']

export function ClinicAdminPage() {
  const { t } = useTranslation()
  const showSuccess = useSuccessBanner()

  const { refreshCurrentUser } = useAuthentication()
  const [users, setUsers] = useState<ClinicUser[]>([])
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [created, setCreated] = useState<CreatedInvitation | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)

  function load() {
    return Promise.all([
      getJson<ClinicUser[]>('/api/clinic/users'), getJson<Invitation[]>('/api/clinic/invitations'),
    ]).then(([members, pending]) => {
      setUsers(members)
      setInvitations(pending)
    })
  }

  useEffect(() => {
    void load().catch(error => setError(error instanceof Error ? error.message : 'Staff could not be loaded.'))
      .finally(() => setLoading(false))
  }, [])

  async function invite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    setBusy(true)
    setError('')
    setCreated(null)
    try {
      const response = await apiFetch('/api/clinic/invitations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: values.get('email'), role: values.get('role') }),
      })
      await ensureSuccess(response)
      const invitation: CreatedInvitation = await response.json()
      setCreated(invitation)
      form.reset()
      await load()
      showSuccess(t('Invitation created.'))
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Invitation could not be created.')
    } finally { setBusy(false) }
  }

  async function updateUser(event: React.FormEvent<HTMLFormElement>, user: ClinicUser) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      await ensureSuccess(await apiFetch(`/api/clinic/users/${user.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: form.get('role'), isActive: form.get('isActive') === 'on' }),
      }))
      await refreshCurrentUser()
      await load()
      showSuccess(t('Staff access updated.'))
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Staff access could not be updated.')
    } finally { setBusy(false) }
  }

  async function revoke(id: string) {
    setBusy(true)
    setError('')
    try {
      await ensureSuccess(await apiFetch(`/api/clinic/invitations/${id}`, { method: 'DELETE' }))
      if (created?.invitation.id === id) setCreated(null)
      await load()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Invitation could not be revoked.')
    } finally { setBusy(false) }
  }

  async function approve(event: React.FormEvent<HTMLFormElement>, invitation: Invitation) {
    event.preventDefault()
    if (!invitation.applicantObjectId) return
    setBusy(true)
    setError('')
    try {
      await ensureSuccess(await apiFetch(`/api/clinic/invitations/${invitation.id}/approve`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicantObjectId: invitation.applicantObjectId }),
      }))
      if (created?.invitation.id === invitation.id) setCreated(null)
      await load()
      showSuccess(t('Invitation approved.'))
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Invitation could not be approved.')
    } finally { setBusy(false) }
  }

  async function refresh() {
    setBusy(true)
    setError('')
    try { await load() }
    catch (error) { setError(error instanceof Error ? error.message : 'Staff could not be loaded.') }
    finally { setBusy(false) }
  }

  return <>
    <header className="page-header"><div><p className="eyebrow">{t("Clinic administrator")}</p><h1>{t("Staff and invitations")}</h1></div></header>
    <section className="panel role-guide">
      <div><h3>{t("Clinic administrator")}</h3>{t("Manages members, settings, pricing and inventory. Can upload patient files but cannot edit care.")}</div>
      <div><h3>{t("Veterinarian")}</h3>{t("Records care, prescriptions and files. Adds charges and takes payments.")}</div>
      <div><h3>{t("Reception")}</h3>{t("Manages intake, appointments and checkout. Can view records and files, not edit care.")}</div>
    </section>
    {error && <div className="notice error" role="alert">{t(error)}</div>}
    <form className="panel clinic-profile-form" onSubmit={event => void invite(event)}>
      <h2>{t("Invite a team member")}</h2><p>{t("Share the single-use link privately. The recipient requests access, then an administrator verifies their account ID and approves it. Links expire after seven days; no email is sent automatically.")}</p>
      <label>{t("Email")}<input name="email" type="email" maxLength={254} required /></label>
      <label>{t("Role")}<select key={invitationRole(users)} name="role" disabled={busy || loading} defaultValue={invitationRole(users)}>{roles.map(role => <option value={role} key={role}>{t(roleLabel(role))}</option>)}</select></label>
      <button className="primary-action" disabled={busy || loading}>{t("Create invitation link")}</button>
    </form>
    {created && <div className="notice"><label>{t("Copy and share this link now (shown only once)")}<input className="invitation-link" aria-label={t("Invitation link")} readOnly value={`${window.location.origin}/invite#token=${created.token}`} onFocus={event => event.currentTarget.select()} /></label></div>}
    <section className="panel admin-section team-list"><h2>{t("Team members")}</h2>
      {loading ? <p>{t("Loading staff...")}</p> : users.length === 0 && <p>{t("No members yet. Invite the first clinic administrator above.")}</p>}
      {users.map(user => <form className="admin-member team-member" key={user.id} onSubmit={event => void updateUser(event, user)}>
        <strong className="team-member-name">{user.displayName}</strong>
        <label className="team-member-role">{t("Role")}<select name="role" defaultValue={user.role} disabled={user.role === 'SuperAdmin'}>{(user.role === 'SuperAdmin' ? ['SuperAdmin'] : roles).map(role => <option value={role} key={role}>{t(roleLabel(role))}</option>)}</select></label>
        <label className="toggle-field team-member-active"><input name="isActive" type="checkbox" defaultChecked={user.isActive} disabled={user.role === 'SuperAdmin'} />{t("Active")}</label>
        <button className="secondary-action" disabled={busy || user.role === 'SuperAdmin'}>{t("Save access")}</button>
      </form>)}
    </section>
    <section className="panel admin-section"><h2>{t("Invitations")}</h2>
    <p>{t("The email and applicant name do not verify identity. Compare the account ID with the intended person through a trusted channel before approving.")}</p>
      <button className="secondary-action" type="button" disabled={busy || loading} onClick={() => void refresh()}>{t("Refresh invitations")}</button>
      {invitations.length === 0 && <p>{t("No invitations.")}</p>}
      {invitations.map(invitation => {
        const pending = !invitation.isUsed && !invitation.isRevoked && new Date(invitation.expiresAt) > new Date()
        return <div className="admin-member" key={invitation.id}><div><strong>{invitation.email}</strong><p>{t(roleLabel(invitation.role))} · {invitation.isUsed ? t("Accepted") : invitation.isRevoked ? t("Revoked") : pending ? t("Pending") : t("Expired")} {t("· Expires")} {new Date(invitation.expiresAt).toLocaleString(i18n.language)}</p>
          {pending && invitation.applicantObjectId && <form className="invitation-approval" onSubmit={event => void approve(event, invitation)}>
            <p>{t("Applicant name (unverified):")} {invitation.applicantName}</p>
            <p>{t("Applicant account ID:")} <code>{invitation.applicantObjectId}</code></p>
            <label className="toggle-field"><input type="checkbox" required />{t("I verified this account ID with the intended person through a trusted channel.")}</label>
            <button className="primary-action" disabled={busy}>{t("Approve access")}</button>
          </form>}
        </div>{pending && <button className="secondary-action" disabled={busy} onClick={() => void revoke(invitation.id)}>{t("Revoke")}</button>}</div>
      })}
    </section>
  </>
}
