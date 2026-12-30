import { Suspense, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Printer } from 'lucide-react'
import { getJson, type ClinicProfile, type Consultation, type Patient } from '../api'
import { consentForms } from '../forms'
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
import { ConsentEditor } from '../components/ConsentEditor'

export function DocumentDraftPage() {
  const { t } = useTranslation()
  const { patientId, formId, consultationId } = useParams()
  return <Suspense fallback={<p>{t("Loading...")}</p>}>
    <Draft key={`${patientId}:${formId}:${consultationId}`} patientId={patientId} formId={formId} consultationId={consultationId} />
  </Suspense>
}

function Draft({ patientId, formId, consultationId }: { patientId?: string; formId?: string; consultationId?: string }) {
  const { t, language } = useTranslation()
  const [data, setData] = useState<{ clinic: ClinicProfile; patient: Patient; visit?: Consultation; issued: Date; template?: DocumentTemplate }>()
  const [error, setError] = useState('')
  const [logo, setLogo] = useState<'loading' | 'failed' | 'ready'>('loading')
  const form = consentForms.find(item => item.id === formId)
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
  if (!visit) {
    if (!form || !guardian) return <p role="alert">{t("The document draft could not be prepared.")}</p>
    return <ConsentEditor patient={patient} guardian={guardian} clinic={clinic} issued={issued} form={form} template={data.template} />
  }
  const clausesLabel = data.template?.clauses.trim() ? t("Approved clinic clauses") : t("Generic template — review before use")
  return <article className="prescription-print certificate compact-document">
    <div className="print-toolbar">
      <Link to={`/consultations/${visit.id}`}>{t("Back to consultation")}</Link>
      <button className="primary-action" disabled={!!header.logo && logo === 'loading'} onClick={() => window.print()}>
        <Printer size={18} />{t("Print document")}</button>
      {logo === 'failed' && <span role="status">{t("Clinic logo unavailable")}</span>}
      <small>{t("Edits apply only to this printout. Review the details before signing.")}</small>
    </div>
    <header>
      {header.logo && logo !== 'failed' && <ClinicLogo path={header.logo} onStatus={setLogo} />}
      <ClinicHeading header={header} />
    </header>
    <h1>{t("Medical report")}</h1>
    <div className="certificate-grid">
      <Field label={t("Date")} type="date" initial={clinicDateTime(issued, clinic.timeZoneId).date} />
      <Field label={t("Patient")} initial={patient.name} /><Field label={t("Species")} initial={t(patient.species)} />
      <Field label={t("Breed")} initial={patient.breed} /><Field label={t("Sex")} initial={t(patient.sex)} />
      <Field label={t("Color")} initial={patient.color} /><Field label={t("Weight")} initial={patient.weight} />
      <Field label={t("Age")} initial={patientAge(patient, clinicDateTime(issued, clinic.timeZoneId).date)} />
      <Field label={t("Guardian")} initial={patient.guardianName} /><Field label={t("Phone")} initial={phoneWithCountry(patient.guardianPhone, guardian?.phoneCountry ?? '', guardian?.phoneCountryConfirmed ?? false)} />
      <Field label={t("Address")} initial={guardian ? formattedAddress(guardian) : ''} />
    </div>
    <p>{t("Consultation date")}: {formatDateTime(new Date(visit.startedAt))}</p>
    <Field label={t("Chief complaint")} multiline initial={visit.chiefComplaint} patientId={patient.id} />
    <Field label={t("Clinical notes")} multiline initial={visit.clinicalNotes} patientId={patient.id} />
    <Field label={t("Diagnosis")} multiline initial={visit.diagnosis} patientId={patient.id} />
    <Field label={t("Procedure")} multiline />
    <Field label={t("Treatment")} multiline initial={visit.prescriptionItems.map(item =>
      `- ${[item.medicationName, item.presentation, item.concentration, item.dosageDirections].filter(Boolean).join(' - ')}`).join('\n')} />
    <Field label={t("Recommendations")} multiline initial={visit.instructions} patientId={patient.id} />
    <section className="document-clauses" aria-label={clausesLabel}>
      <h2 className={data.template?.clauses.trim() ? undefined : 'print-review-notice'}>{clausesLabel}</h2>
      <div className="approved-clauses"><ClinicalNotes patientId={patient.id} attachments={false}
        text={documentClauses(data.template, 'medical-report', language)} /></div>
    </section>
    <footer className="document-signatures single-signer">
      <div className="document-signature-block">
        <Field label={t("Veterinarian")} initial={[visit.clinicianTitles, visit.clinicianName].filter(Boolean).join(' ')} />
        <Field label={t("Professional license")} initial={visit.clinicianLicenseNumber} />
        <span className="signature-line">{t("Veterinarian signature")}</span>
      </div>
    </footer>
  </article>
}
