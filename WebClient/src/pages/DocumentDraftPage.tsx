import { Suspense, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Printer } from 'lucide-react'
import { getJson, type ClinicProfile, type Consultation, type Patient } from '../api'
import { boardingDatesAreComplete, boardingNights, documentTypes } from '../forms'
import { ClinicHeading, ClinicLogo } from '../components/ClinicLogo'
import { patientAge, documentHeader } from '../printing'
import { clinicDateTime } from '../schedule'
import { formatDateTime } from '../format'
import { useTranslation } from '../useTranslation'
import { Field } from './HealthCertificatePage'
import { getDocumentTemplates, type DocumentTemplate } from '../communication'
import { formattedAddress, phoneWithCountry } from '../contactDetails'
import { ClinicalNotes } from '../components/ClinicalNotes'
import { documentClauses } from '../documentTemplates'
import { useAuthentication } from '../auth'

export function DocumentDraftPage() {
  const { t } = useTranslation()
  const { patientId, formId, consultationId } = useParams()
  return <Suspense fallback={<p>{t("Loading...")}</p>}>
    <Draft key={`${patientId}:${formId}:${consultationId}`} patientId={patientId} formId={formId} consultationId={consultationId} />
  </Suspense>
}

function Draft({ patientId, formId, consultationId }: { patientId?: string; formId?: string; consultationId?: string }) {
  const { t, language } = useTranslation()
  const { currentUser } = useAuthentication()
  const [data, setData] = useState<{ clinic: ClinicProfile; patient: Patient; visit?: Consultation; issued: Date; template?: DocumentTemplate }>()
  const [error, setError] = useState('')
  const [logo, setLogo] = useState<'loading' | 'failed' | 'ready'>('loading')
  const [admission, setAdmission] = useState('')
  const [departure, setDeparture] = useState('')
  const form = documentTypes.find(item => item.id === formId && item.fields.length)
  const nights = boardingNights(admission, departure)
  const invalidPeriod = formId === 'boarding-contract' && !!admission && !!departure && nights === null
  const missingBoardingDates = formId === 'boarding-contract' && !boardingDatesAreComplete(admission, departure)
  useEffect(() => {
    let active = true
    async function load() {
      const visit = consultationId ? await getJson<Consultation>(`/api/consultations/${consultationId}`) : undefined
      if ((visit && visit.status !== 'Completed') || (!visit && (!form || !patientId)))
        throw new Error('The document draft could not be prepared.')
      const [clinic, patient, templates] = await Promise.all([getJson<ClinicProfile>('/api/clinic'),
        getJson<Patient>(`/api/patients/${visit?.patientId ?? patientId}`), getDocumentTemplates()])
      if (active) setData({ patient, clinic, visit, issued: new Date(), template: templates.find(item => item.documentType === (visit ? 'medical-report' : formId)) })
    }
    void load().catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'The document draft could not be prepared.')
    })
    return () => { active = false }
  }, [patientId, form, formId, consultationId])
  if (error) return <p role="alert">{t(error)}</p>
  if (!data) return <p>{t("Loading...")}</p>
  const { patient, visit, clinic, issued } = data
  const header = documentHeader(clinic, issued)
  const guardian = patient.guardians.find(item => item.id === patient.guardianId)
  const clausesLabel = data.template?.clauses.trim() ? t("Approved clinic clauses") : t("Generic template — review before use")
  return <article className="prescription-print certificate compact-document">
    <div className="print-toolbar">
      {visit ? <Link to={`/consultations/${visit.id}`}>{t("Back to consultation")}</Link>
        : <Link to={`/patients/${patient.id}`}>{t("Back to patient")}</Link>}
      <button className="primary-action" disabled={(!!header.logo && logo === 'loading') || invalidPeriod || missingBoardingDates} onClick={() => window.print()}>
        <Printer size={18} />{t("Print document")}</button>
      {invalidPeriod && <span role="alert">{t("Departure date must be on or after admission date.")}</span>}
      {logo === 'failed' && <span role="status">{t("Clinic logo unavailable")}</span>}
      <small>{t("Edits apply only to this printout. Review the details before signing.")}</small>
      {!visit && <small>{t("The guardian represents the patient. The clinic representative receives the consent on behalf of the clinic.")}</small>}
    </div>
    <header>
      {header.logo && logo !== 'failed' && <ClinicLogo path={header.logo} onStatus={setLogo} />}
      <ClinicHeading header={header} />
    </header>
    <h1>{form ? t(form.label) : t("Medical report")}</h1>
    <div className="certificate-grid">
      <Field label={t("Date")} type="date" initial={clinicDateTime(issued, clinic.timeZoneId).date} />
      <Field label={t("Patient")} initial={patient.name} /><Field label={t("Species")} initial={t(patient.species)} />
      <Field label={t("Breed")} initial={patient.breed} /><Field label={t("Sex")} initial={t(patient.sex)} />
      <Field label={t("Color")} initial={patient.color} /><Field label={t("Weight")} initial={patient.weight} />
      <Field label={t("Age")} initial={patientAge(patient, clinicDateTime(issued, clinic.timeZoneId).date)} />
      <Field label={t("Guardian")} initial={patient.guardianName} /><Field label={t("Phone")} initial={phoneWithCountry(patient.guardianPhone, guardian?.phoneCountry ?? '', guardian?.phoneCountryConfirmed ?? false)} />
      <Field label={t("Address")} initial={guardian ? formattedAddress(guardian) : ''} />
      {form?.fields.map(key => {
        if (form.id === 'boarding-contract') {
          if (key === 'Admission date') return <Field key={key} label={t(key)} type="date" value={admission} onChange={setAdmission} />
          if (key === 'Departure date') return <Field key={key} label={t(key)} type="date" value={departure} onChange={setDeparture} min={admission || undefined} />
          if (key === 'Nights') return <Field key={key} label={t(key)} type="number" value={nights?.toString() ?? ''} readOnly min={0} />
        }
        return <Field key={key} label={t(key)} initial={key === 'Identity number' ? guardian?.identityNumber : ''}
          type={key === 'Admission date' || key === 'Discharge date' ? 'date' : key === 'Second emergency contact (phone)' ? 'tel' : 'text'} />
      })}
    </div>
    {visit ? <>
      <p>{t("Consultation date")}: {formatDateTime(new Date(visit.startedAt))}</p>
      <Field label={t("Chief complaint")} multiline initial={visit.chiefComplaint} patientId={patient.id} />
      <Field label={t("Clinical notes")} multiline initial={visit.clinicalNotes} patientId={patient.id} />
      <Field label={t("Diagnosis")} multiline initial={visit.diagnosis} patientId={patient.id} />
      <Field label={t("Procedure")} multiline />
      <Field label={t("Treatment")} multiline initial={visit.prescriptionItems.map(item =>
        `- ${[item.medicationName, item.presentation, item.concentration, item.dosageDirections].filter(Boolean).join(' - ')}`).join('\n')} />
      <Field label={t("Recommendations")} multiline initial={visit.instructions} patientId={patient.id} />
    </> : <>
      <Field label={t("Additional information")} multiline omitEmptyInPrint />
    </>}
    <section className="document-clauses" aria-label={clausesLabel}>
      <h2 className={data.template?.clauses.trim() ? undefined : 'print-review-notice'}>{clausesLabel}</h2>
      <div className="approved-clauses"><ClinicalNotes patientId={patient.id} attachments={false}
        text={documentClauses(data.template, form?.id ?? 'medical-report', language)} /></div>
    </section>
    <footer className={`document-signatures${visit ? ' single-signer' : ''}`}>
      {!visit && <div className="document-signature-block">
        <span className="signature-line">{t("Guardian signature (patient representative)")}</span>
      </div>}
      <div className="document-signature-block">
        <Field label={visit ? t("Veterinarian") : t("Clinic representative (name)")}
          initial={visit ? [visit.clinicianTitles, visit.clinicianName].filter(Boolean).join(' ') : currentUser?.displayName ?? ''} />
        {visit && <Field label={t("Professional license")} initial={visit.clinicianLicenseNumber} />}
        <span className="signature-line">{visit ? t("Veterinarian signature") : t("Clinic representative signature")}</span>
      </div>
    </footer>
  </article>
}
