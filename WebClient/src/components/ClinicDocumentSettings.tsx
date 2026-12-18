import { lazy, Suspense, useEffect, useState } from 'react'
import { getDocumentTemplates, saveCommunication, type DocumentTemplate } from '../communication'
import { documentTypes } from '../forms'
import { useTranslation } from '../useTranslation'

const RichField = lazy(() => import('./RichField'))

export function ClinicDocumentSettings() {
  const { t } = useTranslation()
  const [templates, setTemplates] = useState<DocumentTemplate[]>()
  const [selected, setSelected] = useState('surgical-consent')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => {
    void getDocumentTemplates().then(setTemplates).catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : 'Document templates could not be loaded.'))
  }, [])
  const current = templates?.find(item => item.documentType === selected)
  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!current || busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      await saveCommunication(`/api/clinic/document-templates/${current.documentType}`, { clauses: current.clauses, expectedVersion: current.version })
      setTemplates(await getDocumentTemplates())
      setNotice('Approved clauses saved.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Document templates could not be saved.') }
    finally { setBusy(false) }
  }
  return <form className="panel clinic-profile-form" onSubmit={event => void save(event)}>
    <h2>{t("Document templates")}</h2>
    <p>{t("Set approved clauses for each document. Veterinarians and reception can read them but cannot change them in patient drafts. Have the wording reviewed before use.")}</p>
    {error && <p className="notice error" role="alert">{t(error)}</p>}{notice && <p className="notice" role="status">{t(notice)}</p>}
    <fieldset disabled={busy || !templates}>
      <label>{t("Document type")}<select value={selected} onChange={event => { setSelected(event.target.value); setNotice('') }}>
        {documentTypes.filter(item => item.fields.length).map(item => <option value={item.id} key={item.id}>{t(item.label)}</option>)}
      </select></label>
      {current && <Suspense fallback={<p>{t("Loading...")}</p>}>
        <RichField key={current.documentType} label={t("Approved clinic clauses")} value={current.clauses} disabled={busy}
          onChange={value => setTemplates(items => items?.map(item => item.documentType === selected ? { ...item, clauses: value } : item))} />
      </Suspense>}
      {current && current.clauses.length > 20000 && <p className="notice error" role="alert">{t("Clauses must not exceed 20000 characters.")}</p>}
      <button type="submit" className="primary-action" disabled={!current || current.clauses.length > 20000}>{t("Save approved clauses")}</button>
    </fieldset>
  </form>
}
