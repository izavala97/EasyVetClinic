import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Printer } from 'lucide-react'
import { getJson, type Clinician, type ClinicProfile, type Patient, type VaccinationRecord } from '../api'
import { useAuthentication } from '../auth'
import { formatDate } from '../format'
import { ClinicHeading, ClinicLogo } from '../components/ClinicLogo'
import { patientAge, certificateVaccines, documentHeader } from '../printing'
import { clinicDateTime } from '../schedule'
import { canRecordCare } from '../roles'
import { useTranslation } from '../useTranslation'
import { primaryGuardianPhone } from '../contactDetails'
import { getDocumentTemplates, type DocumentTemplate } from '../communication'
import { documentClauses } from '../documentTemplates'

const RichField = lazy(() => import('../components/RichField'))

export function Field({ label, initial = '', multiline = false, patientId, onEdit, omitEmptyInPrint = false,
  type = 'text', value: controlledValue, onChange, readOnly = false, min, requiredForSigning = false }: {
  label: string; initial?: string; multiline?: boolean; patientId?: string; onEdit?: () => void; omitEmptyInPrint?: boolean
  type?: 'text' | 'date' | 'number' | 'tel'; value?: string; onChange?: (value: string) => void; readOnly?: boolean; min?: string | number
  requiredForSigning?: boolean
}) {
  const [localValue, setLocalValue] = useState(initial)
  const value = controlledValue ?? localValue
  function changeValue(text: string) {
    setLocalValue(text)
    onChange?.(text)
    onEdit?.()
  }
  if (multiline) {
    const editor = <RichField label={label} value={value} patientId={patientId} onChange={changeValue} />
    return omitEmptyInPrint ? <div className={value.trim() ? undefined : 'empty-print-field'}>{editor}</div> : editor
  }
  return <label className="certificate-field"><strong>{label}</strong>
    <input aria-label={label} aria-required={requiredForSigning || undefined} type={type} value={value} readOnly={readOnly} min={min} onChange={event => changeValue(event.target.value)} />
    <span>{(type === 'date' && value ? formatDate(value) : value) || '________________'}</span>
  </label>
}

function Product({ product, lot, date }: { product?: string; lot?: string; date?: string }) {
  const { t } = useTranslation()
  return <div className="certificate-grid">
    <Field label={t("Product")} initial={product} />
    <Field label={t("Manufacturer")} />
    <Field label={t("Lot number")} initial={lot} />
    <Field label={t("Administered on")} initial={date} />
    <Field label={t("Expiration date")} />
  </div>
}

export function HealthCertificatePage() {
  const { t } = useTranslation()
  const { patientId } = useParams()
  return patientId && <Suspense fallback={<p>{t("Loading...")}</p>}><Certificate key={patientId} id={patientId} /></Suspense>
}

function Certificate({ id }: { id: string }) {
  const { t, language } = useTranslation()
  const { currentUser } = useAuthentication()
  const [data, setData] = useState<{ patient: Patient; clinic: ClinicProfile; clinician?: Clinician; issued: Date; template?: DocumentTemplate }>()
  const [vaccines, setVaccines] = useState<ReturnType<typeof certificateVaccines>>([])
  const [error, setError] = useState('')
  const [reviewed, setReviewed] = useState(false)
  const [logo, setLogo] = useState<'loading' | 'ready' | 'failed'>('loading')
  useEffect(() => {
    let active = true
    void Promise.all([getJson<Patient>(`/api/patients/${id}`), getJson<ClinicProfile>('/api/clinic'),
      getJson<Clinician[]>('/api/clinicians'), getJson<VaccinationRecord[]>(`/api/patients/${id}/vaccinations`), getDocumentTemplates()])
      .then(([patient, clinic, clinicians, records, templates]) => {
        if (!active) return
        setData({ patient, clinic, clinician: clinicians.find(item => item.objectId === currentUser?.objectId), issued: new Date(),
          template: templates.find(item => item.documentType === 'health-certificate') })
        setVaccines(certificateVaccines(records))
      }).catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'The document draft could not be prepared.')
      })
    return () => { active = false }
  }, [id, currentUser?.objectId])

  const back = <Link className="back-link" to={`/patients/${id}`}>{t("Back to patient")}</Link>
  if (error) return <>{back}<div role="alert">{t(error)}</div></>
  if (!data) return <p>{t("Loading...")}</p>
  const { patient, clinic, clinician, issued } = data
  const header = documentHeader(clinic, issued)
  const canSign = canRecordCare(currentUser?.role)
  return <article className="prescription-print certificate">
    <div className="print-toolbar">{back}
      <button className="primary-action" disabled={!!header.logo && logo === 'loading'} onClick={() => window.print()}>
        <Printer size={18} />{reviewed ? t("Print final certificate") : t("Print review copy")}
      </button>
      {clinic.logoUrl && (!header.logo || logo === 'failed') && <span role="status">{t("Clinic logo unavailable")}</span>}
      <small>{t("Edits apply only to this printout. Confirm the examination below to print a final certificate.")}</small>
    </div>
    <header>
      {header.logo && logo !== 'failed' && <ClinicLogo path={header.logo} onStatus={setLogo} />}
      <ClinicHeading header={header} />
    </header>
    <h1>{t("Health certificate")}</h1>
    {!reviewed && <strong>{t("Review copy — not final")}</strong>}
    <div onChange={() => setReviewed(false)}>
      <div className="certificate-grid">
        <Field label={t("Place of issue")} />
        <Field label={t("Date")} initial={header.date} />
        <Field label={t("Patient")} initial={patient.name} />
        <Field label={t("Species")} initial={t(patient.species)} />
        <Field label={t("Breed")} initial={patient.breed} />
        <Field label={t("Sex")} initial={t(patient.sex)} />
        <Field label={t("Color")} initial={patient.color} />
        <Field label={t("Weight")} initial={patient.weight} />
        <Field label={t("Date of birth")} initial={patient.dateOfBirth ? formatDate(patient.dateOfBirth) : ''} />
        <Field label={t("Age")} initial={patientAge(patient, clinicDateTime(issued, clinic.timeZoneId).date)} />
        <Field label={t("Guardian")} initial={patient.guardianName} />
        <Field label={t("Phone")} initial={primaryGuardianPhone(patient)} />
        <Field label={t("Travel origin")} />
        <Field label={t("Destination")} />
      </div>
      {!data.template?.clauses.trim() && <p className="print-review-notice">{t("Generic template — review before use")}</p>}
      <Field label={t("Clinical declaration")} multiline onEdit={() => setReviewed(false)} initial={canSign
        ? documentClauses(data.template, 'health-certificate', language) : ''} />
      <h2>{t("Vaccinations")}</h2>
      <div className="certificate-products">
        {vaccines.map(item => <div key={item.id}>
          <Product {...item} />
          <button className="secondary-action" onClick={() => {
            setReviewed(false)
            setVaccines(vaccines.filter(row => row.id !== item.id))
          }}>{t("Remove from draft")}</button>
        </div>)}
      </div>
      <button className="secondary-action" onClick={() => {
        setReviewed(false)
        setVaccines([...vaccines, { id: crypto.randomUUID(), product: '', lot: '', date: '' }])
      }}>{t("Add vaccine")}</button>
      <h2>{t("External deworming")}</h2><Product />
      <h2>{t("Internal deworming")}</h2><Product />
      <Field label={t("Additional information")} multiline onEdit={() => setReviewed(false)} />
      <footer>
        <Field label={t("Veterinarian")} initial={[clinician?.professionalTitles, clinician?.displayName].filter(Boolean).join(' ')} />
        <Field label={t("Professional license")} initial={clinician?.licenseNumber} />
        <span className="signature-line">{t("Veterinarian signature")}</span>
      </footer>
    </div>
    {canSign && <div className="print-toolbar">
      <label><input type="checkbox" checked={reviewed} onChange={event => setReviewed(event.target.checked)} />
        {t("I examined the patient and confirm the declaration and details above.")}</label>
      {reviewed && <button className="primary-action" disabled={!!header.logo && logo === 'loading'} onClick={() => window.print()}>{t("Print final certificate")}</button>}
    </div>}
  </article>
}
