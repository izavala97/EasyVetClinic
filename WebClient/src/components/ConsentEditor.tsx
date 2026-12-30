import { useEffect, useRef, useState } from 'react'
import { Link, useBlocker } from 'react-router-dom'
import { PenLine, Printer, Save } from 'lucide-react'
import type { ClinicProfile, Guardian, Patient } from '../api'
import { useAuthentication } from '../auth'
import { issueConsent, type DocumentTemplate } from '../communication'
import { changeConsentField, consentFields, guardianFields, visibleSignature,
  type ConsentContent, type ConsentDetail, type Signature } from '../consents'
import { documentClauses } from '../documentTemplates'
import { boardingDatesAreComplete, boardingNights, type ConsentForm } from '../forms'
import { registerWorkspaceGuard } from '../navigationGuard'
import { ConsentSheet, SavedConsent } from '../pages/ConsentVersionPage'
import { Field } from '../pages/HealthCertificatePage'
import { documentHeader } from '../printing'
import { clinicDateTime } from '../schedule'
import { useTranslation } from '../useTranslation'
import { ClinicHeading, ClinicLogo } from './ClinicLogo'
import { ClinicalNotes } from './ClinicalNotes'
import { SignaturePad } from './SignaturePad'

function copyLogo(image: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 240 / Math.max(image.naturalWidth, image.naturalHeight))
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) return null
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png').split(',')[1]
}

export function ConsentEditor({ patient, guardian, clinic, issued, form, template }: {
  patient: Patient; guardian: Guardian; clinic: ClinicProfile; issued: Date; form: ConsentForm; template?: DocumentTemplate
}) {
  const { t, language } = useTranslation()
  const { currentUser } = useAuthentication()
  const header = documentHeader(clinic, issued)
  const brand = useRef<HTMLElement>(null)
  const [logo, setLogo] = useState<'loading' | 'failed' | 'ready'>('loading')
  const [omitLogo, setOmitLogo] = useState(false)
  const [guardianId, setGuardianId] = useState(guardian.id)
  const [fields, setFields] = useState(() => consentFields(patient, guardian, form, clinicDateTime(issued, clinic.timeZoneId).date))
  const [extra, setExtra] = useState('')
  const [representative, setRepresentative] = useState(currentUser?.displayName ?? '')
  const [review, setReview] = useState<ConsentContent>()
  const [guardianSignature, setGuardianSignature] = useState<Signature>([])
  const [clinicSignature, setClinicSignature] = useState<Signature>([])
  const [accepted, setAccepted] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<{ detail: ConsentDetail; print: boolean }>()
  const requestId = useRef<string | null>(null)
  const saving = useRef(false)
  const privacy = form.id === 'privacy-policy'
  const boarding = form.id === 'boarding-contract'
  const admission = fields['Admission date']
  const departure = fields['Departure date']
  const invalidPeriod = boarding && !!admission && !!departure && boardingNights(admission, departure) === null
  const disabled = busy || (!!header.logo && !omitLogo && logo !== 'ready') ||
    (boarding && !boardingDatesAreComplete(admission, departure))
  const approved = !!template?.clauses.trim()
  const clauses = documentClauses(template, form.id, language)
  const clausesLabel = approved ? t("Approved clinic clauses") : t("Generic template — review before use")
  const unsaved = !saved && (dirty || busy || !!review)
  const discard = t("Leave without saving? Changes and signatures will be lost.")
  const blocker = useBlocker(unsaved)

  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (!busy && window.confirm(discard)) blocker.proceed()
    else blocker.reset()
  }, [blocker, busy, discard])
  useEffect(() => {
    if (!unsaved) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', warn)
    const unregister = registerWorkspaceGuard(() => !busy && window.confirm(discard))
    return () => { window.removeEventListener('beforeunload', warn); unregister() }
  }, [busy, discard, unsaved])

  function edited() {
    requestId.current = null
    setDirty(true); setError('')
  }

  function prepare(digital: boolean) {
    if (disabled) return
    setError('')
    const required = ['Date', ...(digital ? form.required : [])]
    const missing = required.filter(key => !fields[key].trim()).map(key => t(key))
    if (!representative.trim()) missing.push(t('Clinic representative (name)'))
    if (missing.length) {
      setError(t("Complete these fields: {{fields}}", { fields: missing.join(', ') }))
      return
    }
    let image = null
    if (header.logo && !omitLogo) {
      const img = brand.current?.querySelector('img')
      if (!img || logo !== 'ready') { setLogo('failed'); return }
      try {
        image = copyLogo(img)
        if (!image) { setLogo('failed'); return }
      }
      catch (cause) {
        if (!(cause instanceof DOMException && cause.name === 'SecurityError')) throw cause
        setLogo('failed')
        return
      }
    }
    const content: ConsentContent = {
      documentType: form.id, templateVersion: template?.version ?? 0, language, clauses, guardianId, fields,
      clinicName: header.clinicName, clinicDescription: header.description, clinicAddress: header.address,
      theme: clinic.theme, logo: image, additionalInformation: extra, representative: representative.trim(),
      guardianSignature: null, clinicSignature: null, acknowledged: digital,
    }
    if (digital) {
      requestId.current = null
      setReview(content)
      window.scrollTo(0, 0)
    } else void save(content, true)
  }

  async function save(content: ConsentContent, print: boolean) {
    if (saving.current) return
    saving.current = true
    setBusy(true); setError('')
    try {
      requestId.current ??= crypto.randomUUID()
      const detail = await issueConsent(patient.id, requestId.current, content)
      setSaved({ detail, print })
      window.scrollTo(0, 0)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The version could not be saved.')
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  function editAgain() {
    if ((guardianSignature.length || clinicSignature.length) && !window.confirm(t("Editing clears both signatures. Continue?"))) return
    setReview(undefined); setAccepted(false); setGuardianSignature([]); setClinicSignature([])
    setLogo(omitLogo ? 'failed' : 'loading'); edited(); window.scrollTo(0, 0)
  }

  if (saved) return <SavedConsent patientId={patient.id} detail={saved.detail} printOnLoad={saved.print} onNew={() => window.location.reload()} />
  const ready = accepted && visibleSignature(guardianSignature) && (privacy || visibleSignature(clinicSignature)) && !busy
  const message = error && <p role="alert" className="notice error">{t(error)}</p>
  const signing = (print: boolean) => {
    if (ready && review) void save({ ...review, guardianSignature, clinicSignature: privacy ? null : clinicSignature }, print)
  }

  return <div className="consent-in-progress">
    <p className="unissued-warning">{t("Use the document buttons to save a version before printing.")}</p>
    {review ? <ConsentSheet patientId={patient.id} content={review} approved={approved} toolbar={<>
      <div className="consent-guide">
        <strong>{t("2. Review the complete document")}</strong>
        {t("Check all details with the guardian. Sign below, or go back to correct the form.")}
      </div>
      <button type="button" className="secondary-action" disabled={busy} onClick={editAgain}>{t("Edit details")}</button>
    </>}>
      <div className="consent-signing">
        <h2>{t("3. Sign and save")}</h2>
        <p>{t("Sign with a finger, stylus or mouse. For handwritten signatures on paper, return to the form and print it.")}</p>
        <div className="signature-pads">
          <SignaturePad label={t("Guardian signature (patient representative)")} name={fields.Guardian} value={guardianSignature} disabled={busy}
            onChange={strokes => { edited(); setAccepted(false); setGuardianSignature(strokes) }} />
          {!privacy && <SignaturePad label={t("Clinic representative signature")} name={review.representative} value={clinicSignature} disabled={busy}
            onChange={strokes => { edited(); setClinicSignature(strokes) }} />}
        </div>
        {privacy && <p>{t("Received by")}: {review.representative}</p>}
        <label className="consent-ack"><input type="checkbox" checked={accepted} disabled={busy} onChange={event => { edited(); setAccepted(event.target.checked) }} />
          {privacy ? t("I acknowledge receipt of the privacy policy and agree to sign electronically. This is not permission for advertising or WhatsApp.")
            : t("I have read this document, had my questions answered and agree to the terms and to signing electronically.")}</label>
        <small>{t("Signatures are stored with this version. They are not certified identity credentials.")}</small>
        {message}
        <div className="form-actions">
          <button className="primary-action" disabled={!ready} onClick={() => signing(true)}><Printer size={18} />{t("Save and print")}</button>
          <button className="secondary-action" disabled={!ready} onClick={() => signing(false)}><Save size={18} />{t("Save signed version")}</button>
        </div>
      </div>
    </ConsentSheet> : <article className="prescription-print certificate compact-document">
      <div className="print-toolbar">
        <Link to={`/patients/${patient.id}?tab=files`}>{t("Back to patient")}</Link>
        <div className="consent-guide">
          <strong>{t("1. Complete the form")}</strong>
          {t("Fields marked * are required to sign on screen. Printing first saves an unsigned copy for paper signatures, even if you cancel printing.")}
          {!approved && <small>{t("Generic wording is not clinic approval. Obtain veterinary and local legal review before use.")}</small>}
        </div>
        {patient.guardians.length > 1 && <label className="certificate-field">{t("Signing guardian")}
          <select value={guardianId} disabled={busy} onChange={event => {
            const signer = patient.guardians.find(item => item.id === event.target.value)
            if (!signer) return
            edited(); setGuardianId(signer.id)
            setFields(current => ({ ...current, ...guardianFields(patient, signer, form) }))
          }}>{patient.guardians.map(item => <option key={item.id} value={item.id}>{item.name} · {item.phone}</option>)}</select>
        </label>}
      </div>
      <header ref={brand}>
        {header.logo && !omitLogo && <ClinicLogo path={header.logo} forArchive onStatus={setLogo} />}
        <ClinicHeading header={header} />
      </header>
      <h1>{t(form.label)}</h1>
      <fieldset className="consent-fields" disabled={busy}>
        <div className="certificate-grid">
          {Object.entries(fields).map(([key, value]) => <Field key={key} label={t(key)} value={value}
            requiredForSigning={key === 'Date' || form.required.includes(key)}
            type={key === 'Nights' ? 'number' : key === 'Date' || key.endsWith(' date') ? 'date' : key === 'Second emergency contact (phone)' ? 'tel' : 'text'}
            min={key === 'Departure date' ? admission || undefined : undefined}
            readOnly={key === 'Patient' || key === 'Guardian' || key === 'Nights'}
            onChange={text => { edited(); setFields(current => changeConsentField(current, key, text)) }} />)}
        </div>
        {invalidPeriod && <div role="alert" className="notice error"><span>{t("Departure date must be on or after admission date.")}</span></div>}
        <Field label={t("Additional information")} multiline omitEmptyInPrint value={extra} onChange={text => { edited(); setExtra(text) }} />
        <Field label={t("Clinic representative (name)")} requiredForSigning value={representative} onChange={text => { edited(); setRepresentative(text) }} />
      </fieldset>
      <section className="document-clauses" aria-label={clausesLabel}>
        <h2 className={approved ? undefined : 'print-review-notice'}>{clausesLabel}</h2>
        <div className="approved-clauses"><ClinicalNotes patientId={patient.id} text={clauses} attachments={false} /></div>
      </section>
      <div className="consent-signing">
        {logo === 'failed' && <label className="consent-ack"><input type="checkbox" checked={omitLogo}
          onChange={event => { edited(); setOmitLogo(event.target.checked) }} />{t("The logo cannot be archived. Continue without a logo on this version.")}</label>}
        {message}
        <div className="form-actions">
          <button type="button" className="primary-action" disabled={disabled} onClick={() => prepare(true)}><PenLine size={18} />{t("Review and sign")}</button>
          <button type="button" className="secondary-action" disabled={disabled} onClick={() => prepare(false)}><Printer size={18} />{t("Print document")}</button>
        </div>
      </div>
    </article>}
  </div>
}
