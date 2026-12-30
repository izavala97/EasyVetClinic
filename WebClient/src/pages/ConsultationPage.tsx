import { useTranslation } from '../useTranslation'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { AttachmentPicker } from '../components/RichField'
import { ClinicalNotes } from '../components/ClinicalNotes'
import { ArrowLeft, FileOutput, Phone, Plus, Save, Stethoscope, Trash2 } from 'lucide-react'
import { Link, useBlocker, useNavigate, useParams } from 'react-router-dom'
import { useAuthentication } from '../auth'
import { canEditCompletedConsultation, canManagePatientFiles, canRecordCare } from '../roles'
import { apiFetch, ensureSuccess, type Consultation, type PrescriptionItem, type Patient, getJson } from '../api'
import { ConsultationCharges } from '../components/ConsultationCharges'
import { PetPortrait } from '../components/PetPortrait'
import { PatientFiles } from '../components/PatientFiles'
import { PatientCareTimeline } from '../components/PatientCareTimeline'
import { VisitHistory } from '../components/VisitHistory'
import { registerWorkspaceGuard } from '../navigationGuard'
import { canPrintPrescription, hasPrescriptionContent } from '../printing'
import { formatAllergies, formatDateTime } from '../format'
import { usePatientRecord } from '../usePatientRecord'
import { primaryGuardianPhone } from '../contactDetails'
import { PrescriptionInputs } from '../components/PrescriptionInputs'
import { completeClinicalDraft, fetchClinicalDraft, sameClinicalContent, sameClinicalRecordFields, toClinicalDraft, useClinicalDraft } from '../useClinicalDraft'
import { useSuccessBanner } from '../successBanner'

const RichField = lazy(() => import('../components/RichField'))

export function ConsultationPage() {
  const { consultationId } = useParams()
  return <VisitWorkspace key={consultationId} consultationId={consultationId} />
}

function VisitWorkspace({ consultationId }: { consultationId?: string }) {
  const { t } = useTranslation()
  const showSuccess = useSuccessBanner()

  const [section, setSection] = useState('Clinical notes')
  const [attachment, setAttachment] = useState<AttachmentPicker | null>(null)
  const prescription = useRef<HTMLElement>(null)
  const navigate = useNavigate()
  const [openPrescription, setOpenPrescription] = useState(false)
  const { currentUser } = useAuthentication()
  const [consultation, setConsultation] = useState<Consultation | null>(null)
  const { patient, setPatient, refreshError } = usePatientRecord()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [reason, setReason] = useState('')
  const [editingCompleted, setEditingCompleted] = useState(false)
  const clinicalAccess = canRecordCare(currentUser?.role)
  const editable = (clinicalAccess && consultation?.status === 'InProgress') ||
    (canEditCompletedConsultation(currentUser?.role) && consultation?.status === 'Completed' && editingCompleted)
  const autosave = useClinicalDraft(editable && !pending, setConsultation, kind =>
    showSuccess(t(kind === 'draft' ? 'Clinical draft saved.' : kind === 'clinical-progress'
      ? 'Clinical progress saved. Incomplete prescription remains in private draft.' : 'All clinical changes saved.')))
  const { draft, setDraft, initialize } = autosave
  const dirty = editable && !!consultation && !!draft && !sameClinicalContent(draft, toClinicalDraft(consultation))
  const recordFieldsSaved = !!consultation && !!draft && sameClinicalRecordFields(draft, toClinicalDraft(consultation))
  const unsafe = autosave.unsaved || autosave.busy || pending
  const blocker = useBlocker(unsafe)

  useEffect(() => registerWorkspaceGuard(() => !autosave.busy && !pending && (!autosave.unsaved ||
    window.confirm(t("Discard unsaved clinical changes and leave this clinic workspace?")))), [autosave.busy, autosave.unsaved, pending, t])

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (unsafe) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsafe])

  useEffect(() => {
    let active = true
    if (consultationId) void getJson<Consultation>(`/api/consultations/${consultationId}`).then(async (data) => {
      const patientRecord = await getJson<Patient>(`/api/patients/${data.patientId}`)
      const mayEdit = (data.status === 'InProgress' && clinicalAccess) ||
        (data.status === 'Completed' && canEditCompletedConsultation(currentUser?.role))
      const saved = mayEdit ? await fetchClinicalDraft(data.id) : null
      if (active) {
        setConsultation(data); initialize(data, saved); setPatient(patientRecord)
        if (saved && data.status === 'Completed') setEditingCompleted(true)
      }
    }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Consultation could not be loaded.') })
    return () => { active = false }
  }, [consultationId, setPatient, clinicalAccess, currentUser?.role, initialize])

  useEffect(() => {
    if (openPrescription && consultation && canPrintPrescription(consultation) && !pending && !dirty &&
      !autosave.busy && !autosave.unsaved && !autosave.hasSavedDraft && !autosave.conflict)
      navigate(`/consultations/${consultation.id}/prescription`)
  }, [openPrescription, consultation, pending, dirty, autosave.busy, autosave.unsaved, autosave.hasSavedDraft, autosave.conflict, navigate])

  async function save(status: 'InProgress' | 'Completed', showPrescription = false) {
    if (!consultation || !draft || pending || !editable) return
    if (status === 'Completed' && !completeClinicalDraft(draft)) {
      setError('Complete each medication before updating the clinical record. The draft is saved.')
      focusInvalidMedication()
      return
    }
    if (status === 'Completed' && consultation.status === 'InProgress' &&
      !window.confirm(t("Complete clinical care? The record can be edited later. Payment can remain pending."))) return
    setPending(true); setError(''); setNotice('')
    try {
      const saved = await autosave.persist(status)
      if (!saved) return
      if (!completeClinicalDraft(draft)) {
        if (status !== 'InProgress' || consultation.status !== 'InProgress')
          setError('Complete each medication before updating the clinical record. The draft is saved.')
        return
      }
      setOpenPrescription(showPrescription)
      if (status === 'Completed') window.scrollTo(0, 0)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The record could not be saved.') }
    finally { setPending(false) }
  }

  function focusInvalidMedication() {
    setSection('Clinical notes')
    requestAnimationFrame(() => {
      const target = prescription.current?.querySelector<HTMLInputElement>('input:invalid')
      target?.reportValidity()
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'center' })
    })
  }

  async function cancelVisit() {
    if (!consultation || pending || autosave.busy) return
    if (!window.confirm(t("{{value0}}Cancel this clinical visit? Financial charges are retained and must be reviewed separately.", { value0: dirty ? t('Unsaved clinical changes will be discarded. ') : '' }))) return
    setPending(true); setError('')
    try {
      const response = await apiFetch(`/api/consultations/${consultation.id}/cancel`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason, expectedVersion: consultation.version }),
      })
      await ensureSuccess(response)
      const updated = await getJson<Consultation>(`/api/consultations/${consultation.id}`)
      setConsultation(updated); autosave.initialize(updated, null); setReason('')
      setNotice('Visit cancelled. Clinical history retained.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The action could not be completed.') }
    finally { setPending(false) }
  }

  function changeItem(index: number, field: keyof PrescriptionItem, value: string) {
    setDraft(current => current && ({ ...current, prescriptionItems: current.prescriptionItems.map((item, position) =>
      position === index ? { ...item, [field]: value } : item) }))
  }

  if (!consultation || !draft) return <>{error ? <div className="notice error" role="alert">{t(error)}</div> : <p>{t("Loading consultation...")}</p>}</>
  const guardianPhone = patient ? primaryGuardianPhone(patient) : ''
  const hasContent = hasPrescriptionContent(draft)
  const printable = canPrintPrescription(consultation) && !dirty && !pending && !autosave.busy &&
    !autosave.unsaved && !autosave.hasSavedDraft && !autosave.conflict
  const fieldEditor = (field: 'chiefComplaint' | 'clinicalNotes' | 'diagnosis' | 'instructions') => {
    const label = t(({ chiefComplaint: 'Chief complaint', clinicalNotes: 'Clinical notes', diagnosis: 'Diagnosis', instructions: 'Home care and follow-up' })[field])
    return editable ? <RichField label={label} value={draft[field]} patientId={consultation.patientId}
      disabled={pending} onAttachment={setAttachment}
      onChange={value => setDraft(current => current && { ...current, [field]: value })} />
      : <div><strong>{label}</strong><ClinicalNotes text={draft[field]} patientId={consultation.patientId} /></div>
  }
  return <>
    <Link className="back-link" to={`/patients/${consultation.patientId}`}><ArrowLeft size={16} />{t("Back to")} {consultation.patientName}</Link>
    <header className="page-header visit-header">{patient && <PetPortrait patient={patient} />}<div><p className="eyebrow">{t(consultation.status === 'InProgress' ? 'In progress' : consultation.status)}</p><h1>{consultation.patientName}</h1>
      <p>{t("Guardian:")} {consultation.guardianName} {t("· Clinician:")} {consultation.clinicianName}</p>
      <p>{t("Last saved:")} {autosave.lastSavedAt ? formatDateTime(new Date(autosave.lastSavedAt)) : t("Not recorded")}</p></div><Stethoscope size={26} /></header>
    {refreshError && <div className="notice error" role="alert">{t(refreshError)}</div>}
    {patient && <section className="patient-summary"><strong>{t("Allergies:")} {formatAllergies(patient.allergies)}</strong>
      <span>{t("Latest weight:")} {patient.weight || t("Not recorded")} · {t(patient.species)} {t("· Last visit:")} {patient.lastVisit || t("Not recorded")}</span>
      <a href={`tel:${guardianPhone.replaceAll(' ', '')}`}><Phone size={16} aria-hidden="true" />
        <span>{t("Guardian:")} {patient.guardianName} · {guardianPhone}</span>
      </a></section>}
    {notice && <div className="notice" role="status">{t(notice)}</div>}
    <div className="visit-documents">
      {printable
        ? <Link className="primary-action" to={`/consultations/${consultation.id}/prescription`}><FileOutput size={18} />{t("Print prescription")}</Link>
        : <>
          <button type="button" className="primary-action" disabled={!editable || pending} onClick={() => {
            setSection('Clinical notes')
            if (hasContent) {
              if (!completeClinicalDraft(draft)) {
                focusInvalidMedication()
                return
              }
              void save(consultation.status === 'Completed' ? 'Completed' : 'InProgress', true)
              return
            }
            requestAnimationFrame(() => {
              const panel = prescription.current
              const target = panel?.querySelector<HTMLElement>('input:invalid, [data-print]') ?? panel?.querySelector<HTMLElement>('.home-instructions [role="textbox"]')
              target?.scrollIntoView({ block: 'center' })
              target?.focus({ preventScroll: true })
            })
          }}><FileOutput size={18} />{t("Print prescription")}</button>
          {!hasContent && <small>{t(consultation.status === 'Completed' ? "This consultation has no medication or home care instructions."
            : consultation.status === 'Cancelled' ? "Cancelled" : "Enter home care instructions or add medication to print a prescription.")}</small>}
        </>}
      {consultation.status === 'Completed' && <Link className="secondary-action" to={`/consultations/${consultation.id}/report`}>{t("Medical report")}</Link>}
    </div>
    {error && <div className="notice error" role="alert">{t(error)}</div>}
    {(autosave.error || autosave.conflict) && <div className="notice error" role="alert">
      {autosave.conflict ? t("The consultation or draft changed elsewhere. Your current changes may not be saved; review them before overwriting the latest record.") : t(autosave.error)}
      {autosave.conflict && autosave.error && <p>{t(autosave.error)}</p>}
      {autosave.conflict
        ? <button type="button" disabled={autosave.busy} onClick={() => {
          if (window.confirm(t("Apply your draft over the latest record? This may overwrite another person's changes.")))
            void autosave.rebase().then(success => { if (success) setEditingCompleted(true) })
        }}>{t("Apply my draft to the latest record")}</button>
        : <button type="button" disabled={autosave.busy} onClick={autosave.retry}>{t("Retry saving")}</button>}
    </div>}
    {blocker.state === 'blocked' && <section className="notice error" role="alertdialog" aria-label={t("Unsaved clinical changes")}>
      {pending || autosave.busy ? t("Wait for the clinical save to finish before leaving.") : t("You have unsaved clinical changes.")} <button type="button" onClick={() => blocker.reset()}>{t("Keep editing")}</button>
      <button type="button" disabled={pending || autosave.busy} onClick={() => blocker.proceed()}>{t("Discard and leave")}</button></section>}
    <div className="record-tabs visit-tabs" role="group" aria-label={t("Clinical workspace")}>
      {['Clinical notes', 'History', 'Care', 'Files', 'Charges'].map(name =>
        <button key={name} aria-pressed={name === section} onClick={() => setSection(name)}>
          {t(name)}{name === 'Clinical notes' && dirty ? ' *' : ''}
        </button>)}
    </div>
    {section === 'History' && <VisitHistory patientId={consultation.patientId} currentId={consultation.id} />}
    {patient && <div hidden={section !== 'Care'}>
      <PatientCareTimeline patientId={patient.id} onWeightSaved={() => {
        void getJson<Patient>(`/api/patients/${patient.id}`).then(setPatient)
          .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Patient could not be refreshed.'))
      }} />
    </div>}
    {patient && <div hidden={section !== 'Files' && !attachment}>
      {!attachment && <Link className="secondary-action" to={`/patients/${patient.id}?tab=files`}>{t("Clinical forms and signed versions")}</Link>}
      <PatientFiles key={attachment?.mode ?? 'files'} patientId={patient.id} portrait={patient.photoUrl} canUpload={canManagePatientFiles(currentUser?.role)} canDelete={canManagePatientFiles(currentUser?.role)}
        picker={attachment ? {
          mode: attachment.mode,
          close: () => setAttachment(null),
          insert: (id, name, uploaded) => {
            setAttachment(null)
            setNotice(attachment.mode === 'fileLink' ? 'File linked. Save the consultation to keep the link.'
              : uploaded ? 'Photo saved in patient files. Save the consultation to keep it in the text.'
              : 'Photo inserted. Save the consultation to keep it in the text.')
            requestAnimationFrame(() => attachment.insert(id, name))
          },
        } : undefined}
        onPortrait={url => setPatient(current => current && { ...current, photoUrl: url })} />
    </div>}
    <div hidden={section !== 'Charges'}>
      <ConsultationCharges consultationId={consultation.id} patientId={consultation.patientId} disabled={!clinicalAccess || consultation.status === 'Cancelled'} />
    </div>
    <div hidden={section !== 'Clinical notes'}>
    <div className="clinical-workspace visit-editor">
      <form noValidate className="panel consultation-form" onSubmit={event => { event.preventDefault(); void save(consultation.status === 'Completed' ? 'Completed' : 'InProgress') }}>
        <p role="status">{!editable ? t("Read-only clinical record") : pending || autosave.busy ? t("Saving...") :
          autosave.conflict ? t("Review unsaved clinical changes") : autosave.unsaved ? t("Unsaved changes") :
            autosave.hasSavedDraft ? recordFieldsSaved
              ? t("Clinical progress saved. Incomplete prescription remains in private draft.")
              : t("Incomplete prescription saved privately. Select Save progress to update the clinical record.")
              : t("Clinical record saved")}</p>
        {consultation.status === 'Completed' && canEditCompletedConsultation(currentUser?.role) && !editingCompleted &&
          <button type="button" className="secondary-action" onClick={() => { setEditingCompleted(true); setNotice('') }}>{t("Edit clinical record")}</button>}
        <fieldset disabled={!editable || pending}>
          <Suspense fallback={<p>{t("Loading...")}</p>}>
          <strong className="internal-note">{t("Internal record only — not printed on the prescription")}</strong>
          {fieldEditor('chiefComplaint')}
          {fieldEditor('clinicalNotes')}
          <section className="prescription-editor" ref={prescription}>
            <h2>{t("Veterinary prescription")}</h2>
            <small>{t("The following fields and any photos in them appear on the prescription.")}</small>
            {fieldEditor('diagnosis')}
            <div className="panel-heading"><strong>{t("Medication directions")}</strong></div>
            {draft.prescriptionItems.length === 0 && <small>{t("Medication is optional. Home care instructions alone are enough.")}</small>}
            {editable && draft.prescriptionItems.length > 0 && <small>{t("Prescribing does not sell or dispense medication. Add supplied items to Charges separately.")}</small>}
            {draft.prescriptionItems.map((item, index) => <div className="prescription-item" key={item.clientKey ?? item.id ?? index}>
              <PrescriptionInputs item={item} onChange={(field, value) => changeItem(index, field, value)} />
              <button className="icon-button" type="button" aria-label={t("Remove medication")} onClick={() => setDraft({ ...draft, prescriptionItems: draft.prescriptionItems.filter((_, position) => position !== index).map((value, position) => ({ ...value, sortOrder: position })) })}><Trash2 size={16} /></button>
            </div>)}
            {editable && <button type="button" className="secondary-action prescription-add" onClick={() => setDraft({ ...draft,
              prescriptionItems: [...draft.prescriptionItems, { clientKey: crypto.randomUUID(), medicationName: '', presentation: '', concentration: '', dosageDirections: '', sortOrder: draft.prescriptionItems.length }] })}>
              <Plus size={16} />{t("Medication")}</button>}
            <div className="home-instructions">{fieldEditor('instructions')}</div>
            {editable && consultation.status === 'InProgress' && hasContent && <button className="secondary-action" type="button"
              onClick={event => { if (event.currentTarget.form?.reportValidity()) void save('InProgress', true) }}>
              <FileOutput size={18} />{t("Print prescription")}</button>}
            {editable && consultation.status === 'InProgress' && hasContent && <button data-print className="primary-action" type="button"
              onClick={event => { if (event.currentTarget.form?.reportValidity()) void save('Completed', true) }}>
              <FileOutput size={18} />{t("Complete care and print prescription")}</button>}
          </section>
          </Suspense>
          <div className="form-actions"><button className="secondary-action" type="submit"><Save size={16} />{t(consultation.status === 'Completed' ? "Save changes" : "Save progress")}</button>
            {consultation.status === 'InProgress' && <button className="primary-action" type="button" onClick={() => void save('Completed')}>{t("Complete clinical care")}</button>}
            {consultation.status === 'Completed' && <button className="secondary-action" type="button" disabled={autosave.busy} onClick={() => {
              if (!dirty || window.confirm(t("Discard unsaved clinical changes?"))) {
                setPending(true)
                void autosave.discard().then(discarded => { if (discarded) setEditingCompleted(false) })
                  .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'The clinical draft could not be discarded.'))
                  .finally(() => setPending(false))
              }
            }}>{t("Finish editing")}</button>}</div>
        </fieldset>
        {printable && <Link className="secondary-action" to={`/consultations/${consultation.id}/prescription`}><FileOutput size={16} />{t("Print prescription")}</Link>}
      </form>
    </div>
    {consultation.cancellationReason && <div className="notice">{t("Cancellation:")} {consultation.cancellationReason}</div>}
    {clinicalAccess && consultation.status === 'InProgress' && <section className="panel clinical-entry-form">
      <h2>{t("Cancel visit")}</h2>
      <label>{t("Reason")}<input value={reason} maxLength={1000} onChange={event => setReason(event.target.value)} /></label>
      <button className="secondary-action" type="button" disabled={pending || autosave.busy || !reason.trim()}
        onClick={() => void cancelVisit()}>{t("Cancel and retain record")}</button>
    </section>}
    </div>
  </>
}
