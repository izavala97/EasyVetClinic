import { useEffect, useState } from 'react'
import { ArrowLeft, Printer } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { type ClinicProfile, type Consultation, getJson } from '../api'
import { canPrintPrescription, prescriptionHeader } from '../printing'
import { useTranslation } from '../useTranslation'
import { ClinicalNotes } from '../components/ClinicalNotes'

export function PrescriptionPage() {
  const { consultationId } = useParams()
  return consultationId && <Prescription key={consultationId} id={consultationId} />
}

function Prescription({ id }: { id: string }) {
  const { t } = useTranslation()
  const [data, setData] = useState<{ visit: Consultation; clinic: ClinicProfile }>()
  const [error, setError] = useState('')
  const [logoState, setLogoState] = useState<'loading' | 'ready' | 'failed'>('loading')

  useEffect(() => {
    let active = true
    void Promise.all([getJson<Consultation>(`/api/consultations/${id}`), getJson<ClinicProfile>('/api/clinic')])
      .then(([visit, clinic]) => { if (active) setData({ visit, clinic }) })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Prescription could not be loaded.')
      })
    return () => { active = false }
  }, [id])

  if (error) return <div className="notice error" role="alert">{t(error)}</div>
  if (!data) return <p className="loading-state">{t("Loading prescription...")}</p>
  const { visit, clinic } = data
  const back = <Link className="back-link" to={`/consultations/${id}`}><ArrowLeft size={16} />{t("Back to consultation")}</Link>
  if (!canPrintPrescription(visit)) return <>{back}<p className="notice" role="alert">
    {visit.status === 'Completed' ? t("This consultation has no medication or home care instructions.") : t("Finalize clinical care before printing a prescription.")}
  </p></>

  const header = prescriptionHeader(clinic, visit)
  return <article className="prescription-print">
    <div className="print-toolbar">
      {back}
      <button className="primary-action" disabled={!!header.logo && logoState === 'loading'} onClick={() => window.print()}>
        <Printer size={18} />{t("Print prescription")}
      </button>
      {clinic.logoUrl && (!header.logo || logoState === 'failed') &&
        <p role="status">{t("The clinic logo is unavailable. The prescription will print without it.")}</p>}
    </div>
    <header>
      {header.logo && logoState !== 'failed' && <img src={header.logo} alt="" referrerPolicy="no-referrer"
        onLoad={() => setLogoState('ready')} onError={() => setLogoState('failed')} />}
      <div><strong>{header.clinicName}</strong>{header.address && <p>{header.address}</p>}</div>
    </header>
    <h1>{t("Veterinary prescription")}</h1>
    <section>
      <div><strong>{t("Patient")}</strong><span>{visit.patientName}</span></div>
      <div><strong>{t("Guardian")}</strong><span>{visit.guardianName}</span></div>
      <div><strong>{t("Date")}</strong><span>{header.date}</span></div>
    </section>
    <h2>{t("Diagnosis")}</h2>
    <ClinicalNotes text={visit.diagnosis || t("Not recorded")} patientId={visit.patientId} />
    {visit.prescriptionItems.length > 0 && <>
    <h2>{t("Medication directions")}</h2>
    <ol>{visit.prescriptionItems.map(item => <li key={item.id ?? item.sortOrder}>
      <strong>{item.medicationName}</strong>
      <div>{[item.presentation, item.concentration].filter(Boolean).join(' · ')}</div>
      <p>{item.dosageDirections}</p>
    </li>)}</ol></>}
    <h2>{t("Home care and follow-up")}</h2>
    <ClinicalNotes text={visit.instructions || t("No additional instructions.")} patientId={visit.patientId} />
    <footer>
      <strong>{header.clinician}</strong>
      {header.license && <span>{t("License {{number}}", { number: header.license })}</span>}
      <span className="signature-line">{t("Veterinarian signature")}</span>
    </footer>
  </article>
}
