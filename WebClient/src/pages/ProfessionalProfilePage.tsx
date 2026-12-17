import { useEffect, useState, type FormEvent } from 'react'
import { apiFetch, ensureSuccess, getJson, type Clinician } from '../api'
import { useAuthentication } from '../auth'
import { ClinicianCredentialsFields } from '../components/ClinicianCredentialsFields'
import { useTranslation } from '../useTranslation'

export function ProfessionalProfilePage() {
  const { t } = useTranslation()
  const { currentUser } = useAuthentication()
  const [clinician, setClinician] = useState<Clinician | null>(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    let active = true
    void getJson<Clinician[]>('/api/clinicians').then(team => {
      if (!active) return
      const own = team.find(member => member.objectId === currentUser?.objectId)
      if (own) setClinician(own)
      else setError('Your professional profile could not be found in this clinic.')
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Professional profile could not be loaded.')
    })
    return () => { active = false }
  }, [currentUser?.objectId])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!clinician || pending) return
    const form = new FormData(event.currentTarget)
    setPending(true); setError(''); setSaved(false)
    try {
      await ensureSuccess(await apiFetch(`/api/clinicians/${encodeURIComponent(clinician.objectId)}/credentials`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          professionalName: form.get('professionalName'), professionalPhone: form.get('professionalPhone'),
          professionalTitles: form.get('professionalTitles'), licenseNumber: form.get('licenseNumber'),
        }),
      }))
      setSaved(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Professional profile could not be saved.')
    } finally { setPending(false) }
  }

  return <>
    <header className="page-header"><h1>{t("My professional profile")}</h1></header>
    {saved && <div className="notice" role="status">{t("Settings saved. Existing clinical records keep their credential snapshots.")}</div>}
    {error && <div className="notice error" role="alert">{t(error)}</div>}
    {clinician ? <section className="panel clinician-credentials">
      <h2>{t("Clinician credentials")}</h2>
      <p>{t("These details apply to your work in this clinic. Existing consultations keep their original details.")}</p>
      <form className="clinical-entry-form" onSubmit={event => void save(event)}>
        <ClinicianCredentialsFields clinician={clinician} />
        <button className="primary-action" type="submit" disabled={pending}>{t("Save credentials")}</button>
      </form>
    </section> : !error && <p role="status">{t("Loading professional profile...")}</p>}
  </>
}
