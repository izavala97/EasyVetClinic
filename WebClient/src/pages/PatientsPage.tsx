import { useTranslation } from '../useTranslation'
import { PetPortrait } from '../components/PetPortrait'
import { useEffect, useState } from 'react'
import { Search, Stethoscope, UserRoundPlus } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { type Patient, getJson } from '../api'

export function PatientsPage() {
  const { t } = useTranslation()

  const [patients, setPatients] = useState<Patient[]>([])
  const [params] = useSearchParams()
  const [query, setQuery] = useState(params.get('query') ?? '')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      void getJson<Patient[]>(`/api/patients?query=${encodeURIComponent(query)}`)
        .then((patientData) => {
          if (!active) return
          setPatients(patientData)
          setError('')
        })
        .catch(() => { if (active) setError('Patients could not be loaded.') })
    }, 180)

    return () => { active = false; window.clearTimeout(timer) }
  }, [query])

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
      {error && <div className="notice error" role="alert">{t(error)}</div>}
      <section className="panel patient-directory">
        <label className="search-field"><Search size={18} /><input type="search" aria-label={t("Phone, guardian, or patient")} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Phone, guardian, or patient")} /></label>
        <div className="patient-list directory-list">
          {patients.map((patient) => (
            <Link className="patient-row" to={`/patients/${patient.id}`} key={patient.id}>
              <PetPortrait patient={patient} />
              <span><strong>{patient.name}</strong><small>{t(patient.species)} · {patient.guardianName}</small></span>
            </Link>
          ))}
        </div>
        {!error && patients.length === 0 && <p className="empty-state">{t("No patients match this search.")}</p>}
      </section>
    </>
  )
}