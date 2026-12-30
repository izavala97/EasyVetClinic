import i18n from '../i18n'
import { useTranslation } from '../useTranslation'
import { useEffect, useState } from 'react'
import { ArrowLeft, ClipboardPlus, FileText, Pencil, Phone, Receipt, Save, Trash2 } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { apiFetch, ensureSuccess, type ConsultationHistoryItem, type Guardian, type Patient, type Clinician, getJson } from '../api'
import { useAuthentication } from '../auth'
import { PatientCareTimeline } from '../components/PatientCareTimeline'
import { PatientFiles } from '../components/PatientFiles'
import { ConsentHistory } from '../components/ConsentHistory'
import { PetPortrait } from '../components/PetPortrait'
import { canManagePatientFiles, canRecordCare } from '../roles'
import { documentTypes, formPath } from '../forms'
import { noteSummary } from '../notes'
import { formatAllergies } from '../format'
import { usePatientRecord } from '../usePatientRecord'
import { phoneWithCountry, primaryGuardianPhone } from '../contactDetails'
import { PatientAgeFields } from '../components/PatientAgeFields'
import { estimatedAgeFromForm } from '../patientAge'
import { patientAge } from '../printing'
import { useSuccessBanner } from '../successBanner'

export function PatientDetailPage() {
  const { t } = useTranslation()
  const showSuccess = useSuccessBanner()

  const { patientId } = useParams()
  const navigate = useNavigate()
  const { currentUser } = useAuthentication()
  const clinicalAccess = canRecordCare(currentUser?.role)
  const [search] = useSearchParams()
  const [section, setSection] = useState(search.get('tab') === 'files' ? 'Files' : 'Overview')
  const [historyQuery, setHistoryQuery] = useState('')
  const [clinicians, setClinicians] = useState<Clinician[]>([])
  const [clinicianId, setClinicianId] = useState('')
  const [starting, setStarting] = useState(false)
  const [availableGuardians, setAvailableGuardians] = useState<Guardian[]>([])
  const [guardianIdToLink, setGuardianIdToLink] = useState('')
  const [consultations, setConsultations] = useState<ConsultationHistoryItem[]>([])
  const [editingPatient, setEditingPatient] = useState(false)
  const { patient, setPatient, refreshError } = usePatientRecord(editingPatient)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!patientId) return
    void Promise.all([getJson<Patient>(`/api/patients/${patientId}`), getJson<ConsultationHistoryItem[]>(`/api/patients/${patientId}/consultations`)]).then(([patientRecord, history]) => {
      setPatient(patientRecord)
      setConsultations(history)
    }).catch(() => {
      setError('This patient record could not be found.')
    })
    void getJson<Guardian[]>('/api/guardians').then(setAvailableGuardians).catch(() => {
      setError('Guardians could not be loaded.')
    })
  }, [patientId, setPatient])

  useEffect(() => {
    void getJson<Clinician[]>('/api/clinicians').then(data => {
      setClinicians(data)
      setClinicianId(data.find(item => item.objectId === currentUser?.objectId)?.objectId ?? '')
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Clinicians could not be loaded.'))
  }, [currentUser?.objectId])

  async function linkExistingGuardian() {
    if (!patient || !guardianIdToLink) return
    try {
      const response = await apiFetch(`/api/patients/${patient.id}/guardians/${guardianIdToLink}`, { method: 'POST' })
      await ensureSuccess(response)
      setPatient(await getJson<Patient>(`/api/patients/${patient.id}`))
      setGuardianIdToLink('')
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The guardian could not be linked to this patient.')
    }
  }

  async function removeGuardian(guardianId: string) {
    if (!patient) return
    try {
      const response = await apiFetch(`/api/patients/${patient.id}/guardians/${guardianId}`, { method: 'DELETE' })
      await ensureSuccess(response)
      setPatient(await getJson<Patient>(`/api/patients/${patient.id}`))
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The guardian could not be removed from this patient.')
    }
  }

  async function startConsultation() {
    if (!patient || starting || !clinicianId) return
    setStarting(true)
    try {
      const response = await apiFetch(`/api/patients/${patient.id}/consultations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinicianObjectId: clinicianId }),
      })
      await ensureSuccess(response)
      const consultation = await response.json() as { id: string }
      navigate(`/consultations/${consultation.id}`)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The consultation could not be started.') }
    finally { setStarting(false) }
  }

  async function savePatient(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!patient) return
    const form = new FormData(event.currentTarget)
    const estimatedAgeMonths = estimatedAgeFromForm(form)
    try {
      const response = await apiFetch(`/api/patients/${patient.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.get('name'), species: form.get('species'), breed: form.get('breed'), sex: form.get('sex'),
          color: form.get('color'), distinguishingFeatures: form.get('distinguishingFeatures'),
          allergies: clinicalAccess && form.get('allergies') !== patient.allergies.join('; ') ? form.get('allergies') : undefined,
          dateOfBirth: form.get('dateOfBirth') || null, isActive: form.get('isActive') === 'on',
          estimatedAgeMonths, updateEstimatedAge: estimatedAgeMonths !== patient.estimatedAgeMonths,
        }),
      })
      await ensureSuccess(response)
      setPatient(await response.json() as Patient)
      setEditingPatient(false)
      setError('')
      showSuccess(t('Patient updated.'))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Patient information could not be updated.') }
  }

  if (error && !patient) {
    return <><Link className="back-link" to="/patients"><ArrowLeft size={16} />{t("Back to patients")}</Link><div className="notice error" role="alert">{t(error)}</div></>
  }

  if (!patient) return <p className="loading-state">{t("Loading patient record...")}</p>

  const visits = consultations.filter(visit => [visit.diagnosis, visit.clinicianName, visit.startedAt, t(visit.status)]
    .some(value => value.toLowerCase().includes(historyQuery.trim().toLowerCase())))
  const activeVisit = consultations.find(visit => visit.status === 'InProgress')
  const guardianPhone = primaryGuardianPhone(patient)

  return (
    <>
      <Link className="back-link" to="/patients"><ArrowLeft size={16} />{t("Back to patients")}</Link>
      <header className="topbar patient-page-title">
        <div className="patient-title">
          <button className="pet-avatar portrait" aria-label={t("Photos and files")} onClick={() => setSection('Files')}>
            <PetPortrait patient={patient} />
          </button>
          <div><p className="eyebrow">{t("Clinical record")}</p><h1>{patient.name}</h1>
            <p>{[t(patient.species), patient.breed, patient.weight || t("Not recorded")].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        {clinicalAccess && patient.isActive && <div className="workflow-controls clinician-start"><label>{t("Treating clinician")}<select value={clinicianId} onChange={event => setClinicianId(event.target.value)}>
          <option value="">{t("Select clinician")}</option>{clinicians.map(item => <option key={item.objectId} value={item.objectId}>{item.displayName}</option>)}
        </select></label><button className="primary-action" type="button" disabled={starting || !clinicianId} onClick={() => void startConsultation()}><ClipboardPlus size={18} />{t("Start consultation")}</button></div>}
      </header>
      {error && <div className="notice error" role="alert">{t(error)}</div>}
      {refreshError && <div className="notice error" role="alert">{t(refreshError)}</div>}
      {!patient.isActive && <p className="notice">{t("Inactive patient. Appointment messages are paused. Review future appointments in Schedule.")} <Link to="/schedule">{t("Schedule")}</Link></p>}
      <div className="patient-summary">
        <strong>{t("Allergies:")} {formatAllergies(patient.allergies)}</strong>
        <a href={`tel:${guardianPhone.replaceAll(' ', '')}`}><Phone size={16} />{patient.guardianName} · {guardianPhone}</a>
        {activeVisit && <Link to={`/consultations/${activeVisit.id}`}>{t(clinicalAccess ? "Resume consultation" : "View consultation")} · {activeVisit.clinicianName}</Link>}
        <Link className="secondary-action" to={`/checkout?patientId=${patient.id}`}><Receipt size={16} />{t("Checkout")}</Link>
      </div>
      <div className="record-tabs" role="group" aria-label={t("Clinical record")}>
        {['Overview', 'History', 'Care', 'Files', 'Guardians'].map(name =>
          <button type="button" key={name} aria-pressed={section === name} onClick={() => setSection(name)}>{t(name)}</button>)}
      </div>
      <div hidden={section !== 'Care'}>
        <PatientCareTimeline patientId={patient.id} onWeightSaved={() => void getJson<Patient>(`/api/patients/${patient.id}`).then(setPatient).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Patient could not be refreshed.'))} />
      </div>
      <div hidden={section !== 'Guardians'}>
      <section className="panel"><label>{t("Primary guardian")}<select value={patient.guardianId} onChange={event => {
        const guardianId = event.target.value
        void apiFetch(`/api/patients/${patient.id}/primary-guardian/${guardianId}`, { method: 'PUT' })
          .then(ensureSuccess).then(() => getJson<Patient>(`/api/patients/${patient.id}`)).then(setPatient)
          .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Primary guardian could not be updated.'))
      }}>{patient.guardians.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></section>
      </div>
      <div hidden={section !== 'Overview'}>
        <section className="panel">
          <div className="panel-heading"><div><p className="eyebrow">{t("Patient overview")}</p><h2>{t("Record details")}</h2></div><button className="icon-button" type="button" aria-label={t("Edit patient")} onClick={() => setEditingPatient(value => !value)}><Pencil size={17} /></button></div>
          {editingPatient ? <form className="record-edit-form" onSubmit={savePatient}>
            <label>{t("Name")}<input name="name" defaultValue={patient.name} required /></label>
            <label>{t("Species")}<input name="species" defaultValue={patient.species} required /></label>
            <label>{t("Breed")}<input name="breed" defaultValue={patient.breed} /></label>
            <label>{t("Sex")}<input name="sex" defaultValue={patient.sex} /></label>
            <label>{t("Color")}<input name="color" defaultValue={patient.color} /></label>
            {clinicalAccess && <label>{t("Allergies")}<input name="allergies" defaultValue={patient.allergies.join('; ')} /></label>}
            <label>{t("Distinguishing features")}<input name="distinguishingFeatures" defaultValue={patient.distinguishingFeatures} /></label>
            <PatientAgeFields patient={patient} />
            <label className="toggle-field"><input name="isActive" type="checkbox" defaultChecked={patient.isActive} />{t("Active patient")}</label>
            <button className="secondary-action" type="submit"><Save size={16} />{t("Save patient")}</button>
          </form> : <dl className="record-details">
            <div><dt>{t("Species")}</dt><dd>{t(patient.species)}</dd></div>
            <div><dt>{t("Date of birth")}</dt><dd>{patient.dateOfBirth || t("Unknown")}</dd></div>
            {!patient.dateOfBirth && patient.estimatedAgeRecordedOn && <div><dt>{t("Estimated age")}</dt><dd>
              {patientAge(patient, patient.estimatedAgeRecordedOn)} · {t('Recorded on {{date}}', { date: patient.estimatedAgeRecordedOn })}
            </dd></div>}
            <div><dt>{t("Breed")}</dt><dd>{patient.breed || t("Unknown")}</dd></div>
            <div><dt>{t("Sex")}</dt><dd>{t(patient.sex || 'Unknown')}</dd></div>
            <div><dt>{t("Weight")}</dt><dd>{patient.weight || t("Not recorded")}</dd></div>
            <div><dt>{t("Color")}</dt><dd>{patient.color || t("Unknown")}</dd></div>
            <div><dt>{t("Allergies")}</dt><dd>{formatAllergies(patient.allergies)}</dd></div>
            <div><dt>{t("Features")}</dt><dd>{patient.distinguishingFeatures || t("Not recorded")}</dd></div>
            <div><dt>{t("Last visit")}</dt><dd>{patient.lastVisit || t("Not recorded")}</dd></div>
          </dl>}
        </section>
      </div>
      {(section === 'Overview' || section === 'History') && <section className="panel patient-consultation-history">
        <div className="panel-heading"><h2>{t(section === 'History' ? "Clinical timeline" : "Recent consultations")}</h2>
          {section === 'Overview' && <button className="secondary-action" onClick={() => setSection('History')}>{t("View all")} ({consultations.length})</button>}
        </div>
        {section === 'History' && <label>{t("Search by diagnosis, date or clinician")}<input type="search" value={historyQuery} onChange={event => setHistoryQuery(event.target.value)} /></label>}
        <div className="history-list">{(section === 'History' ? visits : consultations.slice(0, 3)).map(visit =>
          <Link to={`/consultations/${visit.id}`} key={visit.id}>
            <span>{new Date(visit.startedAt).toLocaleDateString(i18n.language)}</span>
            <strong>{noteSummary(visit.diagnosis) || t(visit.status === 'InProgress' ? "Clinical notes in progress" : "No diagnosis recorded")}</strong>
            <small>{visit.clinicianName} · {t(visit.status)}</small>
          </Link>)}</div>
        {!consultations.length && <p className="empty-state">{t("No consultations have been recorded for this patient.")}</p>}
        {section === 'History' && !!consultations.length && !visits.length && <p>{t("No matching consultations.")}</p>}
      </section>}
      <div hidden={section !== 'Guardians'}>
      <section className="panel patient-guardians"><div className="panel-heading"><div><p className="eyebrow">{t("Guardians")}</p><h2>{t("Linked contacts")}</h2></div><Link className="secondary-action" to={`/guardians/new?patientId=${patient.id}&returnTo=${encodeURIComponent(`/patients/${patient.id}`)}`}><Pencil size={16} />{t("Add new guardian")}</Link></div><div className="guardian-list">{patient.guardians.map((linkedGuardian) => <article key={linkedGuardian.id}><strong>{linkedGuardian.name}</strong><span>{phoneWithCountry(linkedGuardian.phone, linkedGuardian.phoneCountry, linkedGuardian.phoneCountryConfirmed)}{linkedGuardian.alternatePhone && ` · ${phoneWithCountry(linkedGuardian.alternatePhone, linkedGuardian.phoneCountry, linkedGuardian.phoneCountryConfirmed)}`}</span><small>{linkedGuardian.id === patient.guardianId ? t("Primary guardian") : t("Additional guardian")}</small>{linkedGuardian.id !== patient.guardianId && <button className="icon-button" type="button" aria-label={t("Remove {{value0}}", { value0: linkedGuardian.name })} onClick={() => void removeGuardian(linkedGuardian.id)}><Trash2 size={16} /></button>}</article>)}</div>{availableGuardians.some((candidate) => !patient.guardians.some((linkedGuardian) => linkedGuardian.id === candidate.id)) && <div className="existing-guardian"><label>{t("Link an existing guardian")}<select value={guardianIdToLink} onChange={(event) => setGuardianIdToLink(event.target.value)}><option value="">{t("Select guardian")}</option>{availableGuardians.filter((candidate) => !patient.guardians.some((linkedGuardian) => linkedGuardian.id === candidate.id)).map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name} - {phoneWithCountry(candidate.phone, candidate.phoneCountry, candidate.phoneCountryConfirmed)}</option>)}</select></label><button className="secondary-action" type="button" disabled={!guardianIdToLink} onClick={() => void linkExistingGuardian()}>{t("Link guardian")}</button></div>}</section>
      </div>
      <div hidden={section !== 'Files'}>
        <section className="panel documents"><div className="panel-heading"><div><p className="eyebrow">{t("Linked documents")}</p><h2>{t("Clinical forms")}</h2></div><FileText size={22} /></div>
          <div className="document-actions">{documentTypes.map(document => <button key={document.id} type="button"
            onClick={() => navigate(formPath(patient.id, document.id))}><FileText size={18} />{t(document.label)}</button>)}</div></section>
        {section === 'Files' && <ConsentHistory key={`history-${patient.id}`} patientId={patient.id} />}
        <PatientFiles key={patient.id} patientId={patient.id} portrait={patient.photoUrl} canUpload={canManagePatientFiles(currentUser?.role)} canDelete={canManagePatientFiles(currentUser?.role)}
          onPortrait={url => setPatient(current => current && { ...current, photoUrl: url })} />
      </div>
    </>
  )
}