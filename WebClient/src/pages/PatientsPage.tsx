import { useTranslation } from '../useTranslation'
import { PetPortrait } from '../components/PetPortrait'
import { useEffect, useState } from 'react'
import { Search, Stethoscope, UserRoundPlus } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { type Patient, getJson } from '../api'
import { loadPatientPage } from '../patientDirectory'

export function PatientsPage() {
  const { t } = useTranslation()

  const [patients, setPatients] = useState<Patient[]>([])
  const [params] = useSearchParams()
  const [query, setQuery] = useState(params.get('query') ?? '')
  const [error, setError] = useState('')
  const [page, setPage] = useState(0)
  const [hasNext, setHasNext] = useState(false)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      void loadPatientPage<Patient>(query, page, getJson<Patient[]>)
        .then((result) => {
          if (!active) return
          setPatients(result.patients)
          setHasNext(result.hasNext)
          setError('')
          setLoading(false)
        })
        .catch(() => { if (active) { setError('Patients could not be loaded.'); setLoading(false) } })
    }, 180)

    return () => { active = false; window.clearTimeout(timer) }
  }, [query, page, attempt])

  function changePage(next: number) {
    setLoading(true)
    setError('')
    setPage(next)
  }

  return (
    <>
      <header className="page-header">
        <div><p className="eyebrow">{t("Clinical records")}</p><h1>{t("Patients")}</h1></div>
        <div className="header-actions">
          <Link className="secondary-action" to="/guardians">{t("Guardian directory")}</Link>
          <Link className="secondary-action" to="/guardians/new"><UserRoundPlus size={17} />{t("Register guardian")}</Link>
          <Link className="primary-action" to="/patients/new"><Stethoscope size={18} />{t("Register patient")}</Link>
        </div>
      </header>
      {error && <div className="notice error" role="alert">{t(error)} <button type="button" className="secondary-action" onClick={() => {
        setError(''); setLoading(true); setAttempt(value => value + 1)
      }}>{t("Retry")}</button></div>}
      <section className="panel patient-directory">
        <label className="search-field"><Search size={18} /><input type="search" aria-label={t("Phone, guardian, or patient")} value={query} onChange={(event) => {
          setLoading(true); setError(''); setPage(0); setQuery(event.target.value)
        }} placeholder={t("Phone, guardian, or patient")} /></label>
        {loading && <p role="status">{t("Loading...")}</p>}
        <div className="patient-list directory-list">
          {!loading && !error && patients.map((patient) => (
            <Link className="patient-row" to={`/patients/${patient.id}`} key={patient.id}>
              <PetPortrait patient={patient} />
              <span><strong>{patient.name}</strong><small>{t(patient.species)} · {patient.guardianName}</small></span>
              {!patient.isActive && <strong>{t("Inactive patient")}</strong>}
            </Link>
          ))}
        </div>
        {!loading && !error && patients.length === 0 && <p className="empty-state">{t("No patients match this search.")}</p>}
        <div className="header-actions">
          {page > 0 && <button className="secondary-action" type="button" disabled={loading} onClick={() => changePage(page - 1)}>{t("Previous page")}</button>}
          {hasNext && !error && <button className="secondary-action" type="button" disabled={loading} onClick={() => changePage(page + 1)}>{t("Next page")}</button>}
        </div>
      </section>
    </>
  )
}