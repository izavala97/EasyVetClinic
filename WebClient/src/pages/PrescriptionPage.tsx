import { useEffect, useState } from 'react'
import { ArrowLeft, Printer } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { type ClinicProfile, type Consultation, type Patient, getJson } from '../api'
import { ClinicHeading, ClinicLogo } from '../components/ClinicLogo'
import { canPrintPrescription, patientAge, prescriptionHeader } from '../printing'
import { clinicDateTime } from '../schedule'
import { useTranslation } from '../useTranslation'
import { ClinicalNotes } from '../components/ClinicalNotes'
import { PrescriptionWhatsApp } from '../components/PrescriptionWhatsApp'
import { formattedAddress, phoneWithCountry } from '../contactDetails'
import { useAuthentication } from '../auth'
import { canEditCompletedConsultation } from '../roles'

export function PrescriptionPage() {
  const { consultationId } = useParams()
  return consultationId && <Prescription key={consultationId} id={consultationId} />
}

function Prescription({ id }: { id: string }) {
  const { t } = useTranslation()
  const { currentUser } = useAuthentication()
  const [data, setData] = useState<{ visit: Consultation; clinic: ClinicProfile; patient: Patient }>()
  const [error, setError] = useState('')
  const [logoState, setLogoState] = useState<'loading' | 'ready' | 'failed'>('loading')

  useEffect(() => {
    let active = true
    void Promise.all([getJson<Consultation>(`/api/consultations/${id}`), getJson<ClinicProfile>('/api/clinic')])
      .then(async ([visit, clinic]) => {
        if (!active) return
        const patient = await getJson<Patient>(`/api/patients/${visit.patientId}`)
        if (active) setData({ visit, clinic, patient })
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Prescription could not be loaded.')
      })
    return () => { active = false }
  }, [id])

  if (error) return <div className="notice error" role="alert">{t(error)}</div>
  if (!data) return <p className="loading-state">{t("Loading prescription...")}</p>
  const { visit, clinic, patient } = data
  const back = <Link className="back-link" to={`/consultations/${id}`}><ArrowLeft size={16} />{t("Back to consultation")}</Link>
  if (!canPrintPrescription(visit)) return <>{back}<p className="notice" role="alert">
    {visit.status === 'Cancelled' ? t("Cancelled") : t("This consultation has no medication or home care instructions.")}
  </p></>

  const header = prescriptionHeader(clinic, visit)
  const age = patientAge(patient, clinicDateTime(visit.startedAt, clinic.timeZoneId).date)
  const guardian = patient.guardians.find(item => item.id === patient.guardianId)
  const missing = t("Not recorded")
  return <article className="prescription-print veterinary-prescription">
    <div className="print-toolbar">
      {back}
      <button className="primary-action" disabled={!!header.logo && logoState === 'loading'} onClick={() => window.print()}>
        <Printer size={18} />{t("Print prescription")}
      </button>
      {visit.status === 'Completed' && canEditCompletedConsultation(currentUser?.role) &&
        <PrescriptionWhatsApp visit={visit} clinic={clinic} patient={patient} />}
      {clinic.logoUrl && (!header.logo || logoState === 'failed') &&
        <p role="status">{t("The clinic logo is unavailable. The prescription will print without it.")}</p>}
    </div>
    <header>
      {header.logo && logoState !== 'failed' && <ClinicLogo path={header.logo} onStatus={setLogoState} />}
      <ClinicHeading header={header} />
      <span className="prescription-date">{t("Date")}: {header.date}</span>
    </header>
    <h1>{t("Veterinary prescription")}</h1>
    <section className="prescription-details">
      <div>
        <strong>{t("Patient")}</strong>
        <b>{patient.name}</b>
        <span>{t("Species")}: {t(patient.species)} · {t("Breed")}: {patient.breed || missing}</span>
        <span>{t("Sex")}: {t(patient.sex || 'Unknown')} · {t("Age")}: {age || missing}</span>
        <span>{t("Latest weight:")} {patient.weight || missing}</span>
        {patient.color && <span>{t("Color")}: {patient.color}</span>}
      </div>
      <div>
        <strong>{t("Guardian")}</strong>
        <b>{patient.guardianName}</b>
        <span>{t("Phone")}: {phoneWithCountry(patient.guardianPhone, guardian?.phoneCountry ?? '', guardian?.phoneCountryConfirmed ?? false) || missing}</span>
        {guardian && formattedAddress(guardian) && <span>{t("Address")}: {formattedAddress(guardian)}</span>}
      </div>
    </section>
    <h2>{t("Diagnosis")}</h2>
    <ClinicalNotes text={visit.diagnosis || t("Not recorded")} patientId={visit.patientId} />
    {visit.prescriptionItems.length > 0 && <>
    <h2>{t("Medication directions")}</h2>
    <ol className="prescription-medications">{visit.prescriptionItems.map(item => <li key={item.id ?? item.sortOrder}>
      <strong>{item.medicationName}</strong>
      <div>{[item.presentation, item.concentration].filter(Boolean).join(' · ')}</div>
      <p>{item.dosageDirections}</p>
    </li>)}</ol></>}
    <h2>{t("Home care and follow-up")}</h2>
    <ClinicalNotes text={visit.instructions || t("No additional instructions.")} patientId={visit.patientId} />
    <footer className="prescription-signer">
      <div>
        <strong>{t("Treating clinician")}</strong>
        <b>{header.clinician || missing}</b>
        <span>{t("Professional license")}: {header.license || missing}</span>
        <span>{t("Professional phone")}: {header.phone || missing}</span>
      </div>
      <span className="signature-line">{t("Veterinarian signature")}</span>
    </footer>
  </article>
}
