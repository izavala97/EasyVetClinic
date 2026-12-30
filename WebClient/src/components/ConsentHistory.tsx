import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileCheck2, History } from 'lucide-react'
import { getJson } from '../api'
import { type ConsentSummary } from '../consents'
import { formatDateTime } from '../format'
import { consentForms } from '../forms'
import { useTranslation } from '../useTranslation'

export function ConsentHistory({ patientId }: { patientId: string }) {
  const { t } = useTranslation()
  const [items, setItems] = useState<ConsentSummary[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    void getJson<ConsentSummary[]>(`/api/patients/${patientId}/consents`)
      .then(data => { if (active) setItems(data) })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Document history could not be loaded.') })
    return () => { active = false }
  }, [patientId])
  return <section className="panel consent-history">
    <div className="panel-heading"><h2>{t("Saved consents and contracts")}</h2><History size={20} /></div>
    {error ? <p className="notice error" role="alert">{t(error)}</p> :
      !items ? <p role="status">{t("Loading...")}</p> :
      !items.length ? <p>{t("Signed versions and copies for paper signatures will appear here.")}</p> :
      items.map(item => <Link key={item.id} to={`/patients/${patientId}/consents/${item.id}`}>
        <FileCheck2 size={20} />
        <span><strong>{t(consentForms.find(form => form.id === item.documentType)?.label ?? item.documentType)} · v{item.version}</strong>
          <small>{item.guardianName} · {formatDateTime(new Date(item.issuedAt))} · {item.recordedBy}</small></span>
        <b>{item.isSigned ? t("Signed on screen") : t("For paper signature")}</b>
      </Link>)}
  </section>
}
