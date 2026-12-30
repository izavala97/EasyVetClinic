import { useTranslation } from '../useTranslation'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FileOutput, FileText, Search } from 'lucide-react'
import { type Patient, getJson } from '../api'
import { documentTypes, formPath } from '../forms'
import { ConsentHistory } from '../components/ConsentHistory'

export function DocumentsPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()

  const [patients, setPatients] = useState<Patient[]>([])
  const [patientId, setPatientId] = useState('')
  const [patientQuery, setPatientQuery] = useState('')
  const [isPatientListOpen, setIsPatientListOpen] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    void getJson<Patient[]>('/api/patients')
      .then((data) => {
        setPatients(data)
      })
      .catch(() => setError('Patients could not be loaded.'))
  }, [])

  const selectedPatient = patients.find((patient) => patient.id === patientId)
  const matchingPatients = patients.filter((patient) => {
    const query = patientQuery.trim().toLowerCase()
    return !query || [patient.name, patient.guardianName, patient.guardianPhone].some((value) => value.toLowerCase().includes(query))
  })

  return (
    <>
      <header className="page-header"><div><p className="eyebrow">{t("Clinical administration")}</p><h1>{t("Documents")}</h1></div><FileText size={26} /></header>
      {error && <div className="notice error" role="alert">{t(error)}</div>}
      <section className="panel document-picker"><div><p className="eyebrow">{t("Patient context")}</p><h2>{t("Prepare a document")}</h2></div><label>{t("Patient")}<div className="patient-combobox"><div className="search-field"><Search size={16} /><input value={patientQuery} onChange={(event) => { setPatientQuery(event.target.value); setIsPatientListOpen(true) }} onFocus={() => setIsPatientListOpen(true)} placeholder={selectedPatient ? `${selectedPatient.name} - ${selectedPatient.guardianName}` : t("Search pet, guardian, or phone")} role="combobox" aria-expanded={isPatientListOpen} aria-controls="documents-patient-options" aria-autocomplete="list" /></div>{isPatientListOpen && <div className="patient-options" id="documents-patient-options" role="listbox">{matchingPatients.map((patient) => <button type="button" role="option" aria-selected={patient.id === patientId} key={patient.id} onClick={() => { setPatientId(patient.id); setPatientQuery(''); setIsPatientListOpen(false) }}><strong>{patient.name}</strong><span>{patient.guardianName} · {patient.guardianPhone}</span></button>)}{!matchingPatients.length && <p className="empty-state">{t("No patients match this search.")}</p>}</div>}</div></label></section>
      {!patientId && <p className="notice">{t("Select a patient from the search results to enable document drafts.")}</p>}
      <p className="notice">{t("For consents: complete the form, review it with the guardian, then sign on screen or print for paper signatures. Find saved versions here and in Files.")}</p>
      {selectedPatient && !patientQuery && <ConsentHistory key={selectedPatient.id} patientId={selectedPatient.id} />}
      <section className="document-library">
        {documentTypes.map(document => <article className="panel document-card" key={document.id}><FileText size={24} />
          <h2>{t(document.label)}</h2><button className="secondary-action" type="button" disabled={!patientId || !!patientQuery}
            onClick={() => navigate(formPath(patientId, document.id))}><FileOutput size={17} />{document.id === 'health-certificate' ? t("Edit draft") : t("Prepare and sign")}</button></article>)}
        <article className="panel document-card"><FileText size={24} /><h2>{t("Medical report")}</h2>
          <button className="secondary-action" onClick={() => navigate('/consultations')}>{t("Open a completed consultation")}</button></article>
      </section>
    </>
  )
}