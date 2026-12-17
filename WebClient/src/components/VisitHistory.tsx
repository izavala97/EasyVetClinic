import { useEffect, useState } from 'react'
import { getJson, type Consultation, type ConsultationHistoryItem } from '../api'
import { useTranslation } from '../useTranslation'
import { formatDateTime } from '../format'
import { ClinicalNotes } from './ClinicalNotes'
import { noteSummary } from '../notes'

export function VisitHistory({ patientId, currentId }: { patientId: string; currentId: string }) {
  const { t } = useTranslation()
  const [history, setHistory] = useState<ConsultationHistoryItem[]>()
  const [error, setError] = useState('')
  const [selected, setSelected] = useState('')

  useEffect(() => {
    let active = true
    void getJson<ConsultationHistoryItem[]>(`/api/patients/${patientId}/consultations`)
      .then(data => { if (active) setHistory(data.filter(item => item.id !== currentId)) })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Consultation could not be loaded.') })
    return () => { active = false }
  }, [patientId, currentId])

  return <section className="panel visit-history">
    <h2>{t("Previous consultations")}</h2>
    {error && <p role="alert">{t(error)}</p>}
    {!history && !error && <p>{t("Loading...")}</p>}
    {history?.length === 0 && <p>{t("No previous consultations.")}</p>}
    {history?.map(item => <article key={item.id}>
      <button aria-expanded={selected === item.id} onClick={() => setSelected(selected === item.id ? '' : item.id)}>
        <strong>{noteSummary(item.diagnosis) || t("No diagnosis recorded")}</strong>
        <span>{formatDateTime(new Date(item.startedAt))} · {item.clinicianName} · {t(item.status)}</span>
      </button>
      {selected === item.id && <VisitNotes id={item.id} />}
    </article>)}
  </section>
}

function VisitNotes({ id }: { id: string }) {
  const { t } = useTranslation()
  const [visit, setVisit] = useState<Consultation>()
  const [error, setError] = useState('')
  useEffect(() => {
    void getJson<Consultation>(`/api/consultations/${id}`).then(setVisit)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Consultation could not be loaded.'))
  }, [id])
  if (error) return <p role="alert">{t(error)}</p>
  if (!visit) return <p>{t("Loading...")}</p>
  return <div className="visit-notes">
    {visit.cancellationReason && <p>{t("Cancellation:")} {visit.cancellationReason}</p>}
    <strong>{t("Chief complaint")}</strong><ClinicalNotes text={visit.chiefComplaint} patientId={visit.patientId} />
    <strong>{t("Diagnosis")}</strong><ClinicalNotes text={visit.diagnosis} patientId={visit.patientId} />
    <strong>{t("Clinical notes")}</strong><ClinicalNotes text={visit.clinicalNotes} patientId={visit.patientId} />
    <strong>{t("Home care and follow-up")}</strong><ClinicalNotes text={visit.instructions} patientId={visit.patientId} />
    {!!visit.prescriptionItems.length && <strong>{t("Prescription directions")}</strong>}
    {visit.prescriptionItems.map(item => <p key={item.id}>{item.medicationName} · {item.presentation} · {item.concentration} · {item.dosageDirections}</p>)}
    {!!visit.amendments.length && <strong>{t("Amendment history")}</strong>}
    {visit.amendments.map(item => <div key={item.id}>{formatDateTime(new Date(item.createdAt))} · {item.authorName} · {item.reason}
      <ClinicalNotes text={item.note} patientId={visit.patientId} /></div>)}
  </div>
}
