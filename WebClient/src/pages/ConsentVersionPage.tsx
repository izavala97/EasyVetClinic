import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Printer } from 'lucide-react'
import { getConsent } from '../communication'
import type { ConsentContent, ConsentDetail, Signature } from '../consents'
import { consentForms, formPath } from '../forms'
import { translate } from '../i18n'
import { themes } from '../themes'
import { useTranslation } from '../useTranslation'
import { SignatureInk } from '../components/SignaturePad'
import { ClinicalNotes } from '../components/ClinicalNotes'

export function ConsentVersionPage() {
  const { patientId, versionId } = useParams()
  const { t } = useTranslation()
  if (!patientId || !versionId) return <p role="alert">{t("Document history could not be loaded.")}</p>
  return <VersionLoader key={`${patientId}:${versionId}`} patientId={patientId} versionId={versionId} />
}

function VersionLoader({ patientId, versionId }: { patientId: string; versionId: string }) {
  const { t } = useTranslation()
  const [detail, setDetail] = useState<ConsentDetail>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    void getConsent(patientId, versionId).then(data => { if (active) setDetail(data) })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Document history could not be loaded.') })
    return () => { active = false }
  }, [patientId, versionId])
  if (error) return <><Link to={`/patients/${patientId}?tab=files`}>{t("Back to patient")}</Link><p className="notice error" role="alert">{t(error)}</p></>
  if (!detail) return <p role="status">{t("Loading...")}</p>
  return <SavedConsent patientId={patientId} detail={detail} />
}

function Mark({ name, label, strokes }: { name: string; label: string; strokes: Signature | null }) {
  return <div className="document-signature-block">
    <strong>{name}</strong>
    {strokes && <svg viewBox="0 0 600 180" role="img" aria-label={label}><SignatureInk strokes={strokes} /></svg>}
    <span className="signature-line">{label}</span>
  </div>
}

export function SavedConsent({ patientId, detail, printOnLoad, onNew }: {
  patientId: string; detail: ConsentDetail; printOnLoad?: boolean; onNew?: () => void
}) {
  const { t } = useTranslation()
  const { content, summary } = detail
  const label = (key: string) => translate(key, {}, content.language)
  const [logo, setLogo] = useState<'ready' | 'loading' | 'failed'>(content.logo ? 'loading' : 'ready')
  const printed = useRef(false)
  useEffect(() => {
    if (!printOnLoad || logo !== 'ready' || printed.current) return
    const frame = requestAnimationFrame(() => { printed.current = true; window.print() })
    return () => cancelAnimationFrame(frame)
  }, [printOnLoad, logo])
  const status = label(summary.isSigned ? 'Signed on screen' : 'For paper signature')
  return <ConsentSheet content={content} approved={detail.approvedClauses} patientId={patientId}
    onLogo={setLogo} toolbar={<>
      <Link to={`/patients/${patientId}?tab=files`}>{t("Saved consents and contracts")}</Link>
      <div className="form-actions">
        {onNew ? <button type="button" className="secondary-action" onClick={onNew}>{t("New version")}</button>
          : <Link className="secondary-action" to={formPath(patientId, content.documentType)}>{t("New version")}</Link>}
        <button type="button" className="primary-action" disabled={logo !== 'ready'} onClick={() => window.print()}><Printer size={18} />{t("Reprint")}</button>
      </div>
      <div className="consent-guide" role="status">
        <strong>{t("Saved version {{version}}", { version: summary.version })} · {status}</strong>
        <small>{t("Recorded by")}: {summary.recordedBy} · {t("Template version")}: {content.templateVersion}</small>
        <small>SHA-256: {detail.fingerprint}</small>
        {!summary.isSigned && <small>{t("This copy contains no signatures. Keep the signed original and attach a scan in Files.")}</small>}
      </div>
      {logo === 'failed' && <p role="alert">{t("Clinic logo unavailable")}</p>}
    </>}>
    <footer className="document-signatures">
      <Mark name={summary.guardianName} label={label("Guardian signature (patient representative)")} strokes={content.guardianSignature} />
      {content.documentType === 'privacy-policy' && summary.isSigned
        ? <div className="document-signature-block">{label("Received by")}: {content.representative}</div>
        : <Mark name={content.representative} label={label("Clinic representative signature")} strokes={content.clinicSignature} />}
      <small className="consent-stamp">v{summary.version} · {status} · {new Date(summary.issuedAt).toISOString()} · {detail.fingerprint.slice(0, 16)}</small>
    </footer>
  </ConsentSheet>
}

export function ConsentSheet({ patientId, content, approved, toolbar, children, onLogo }: {
  patientId: string; content: ConsentContent; approved: boolean; toolbar: ReactNode; children: ReactNode
  onLogo?: (state: 'ready' | 'failed') => void
}) {
  const label = (key: string) => translate(key, {}, content.language)
  const title = consentForms.find(form => form.id === content.documentType)?.label ?? content.documentType
  const clauses = label(approved ? "Approved clinic clauses" : "Generic template — review before use")
  const theme = themes[content.theme]
  const style: CSSProperties & Record<`--clinic-${string}`, string> = {
    '--clinic-primary': theme.primary, '--clinic-accent': theme.accent, '--clinic-soft': theme.soft, '--clinic-paper': theme.paper,
  }
  return <article lang={content.language} style={style} className="prescription-print certificate compact-document consent-sheet">
    <div className="print-toolbar">{toolbar}</div>
    <header>
      {content.logo && <img src={`data:image/png;base64,${content.logo}`} alt={label("Clinic logo")}
        onLoad={() => onLogo?.('ready')} onError={() => onLogo?.('failed')} />}
      <div><strong>{content.clinicName}</strong>
        {content.clinicDescription && <p className="clinic-description">{content.clinicDescription}</p>}
        {content.clinicAddress && <p>{content.clinicAddress}</p>}
      </div>
    </header>
    <h1>{label(title)}</h1>
    <div className="certificate-grid">{Object.entries(content.fields).map(([key, value]) =>
      <div className="certificate-field" key={key}>
        <strong>{label(key)}</strong>
        <span>{value && (key === 'Date' || key.endsWith(' date'))
          ? new Intl.DateTimeFormat(content.language, { dateStyle: 'medium' }).format(new Date(`${value}T12:00:00`))
          : value || (content.acknowledged ? '—' : '________________')}</span>
      </div>)}</div>
    {content.additionalInformation.trim() && <div className="approved-clauses">
      <strong>{label("Additional information")}</strong>
      <ClinicalNotes patientId={patientId} text={content.additionalInformation} attachments={false} />
    </div>}
    <section className="document-clauses" aria-label={clauses}>
      <h2 className={approved ? undefined : 'print-review-notice'}>{clauses}</h2>
      <div className="approved-clauses"><ClinicalNotes patientId={patientId} text={content.clauses} attachments={false} /></div>
    </section>
    {children}
  </article>
}
