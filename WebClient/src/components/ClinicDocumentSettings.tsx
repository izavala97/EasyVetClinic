import { lazy, Suspense, useEffect, useState } from 'react'
import { getDocumentTemplates, saveCommunication, type DocumentTemplate } from '../communication'
import { documentClauses, genericDocumentClauses, templateTypes } from '../documentTemplates'
import i18n, { languages, type Language } from '../i18n'
import { useTranslation } from '../useTranslation'
import { useSuccessBanner } from '../successBanner'

const RichField = lazy(() => import('./RichField'))

async function loadTemplates() {
  const items = await getDocumentTemplates()
  return items.map(item => ({ ...item, clauses: documentClauses(item, item.documentType, i18n.language) }))
}

export function ClinicDocumentSettings() {
  const { t, language } = useTranslation()
  const showSuccess = useSuccessBanner()
  const [templates, setTemplates] = useState<DocumentTemplate[]>()
  const [selected, setSelected] = useState('surgical-consent')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [genericLanguage, setGenericLanguage] = useState<Language>(language)
  useEffect(() => {
    void loadTemplates().then(setTemplates).catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : 'Document templates could not be loaded.'))
  }, [])
  const current = templates?.find(item => item.documentType === selected)
  function restore() {
    if (!current || !window.confirm(t("Replace the editor text with the generic template? Nothing changes for the clinic until you save."))) return
    setTemplates(items => items?.map(item => item.documentType === selected
      ? { ...item, clauses: genericDocumentClauses(selected, genericLanguage) } : item))
  }
  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!current || busy) return
    setBusy(true); setError('')
    try {
      await saveCommunication(`/api/clinic/document-templates/${current.documentType}`, { clauses: current.clauses, expectedVersion: current.version })
      const saved = (await loadTemplates()).find(item => item.documentType === current.documentType)
      if (!saved) throw new Error('Document templates could not be loaded.')
      setTemplates(items => items?.map(item => item.documentType === saved.documentType ? saved : item))
      showSuccess(t('Approved clauses saved.'))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Document templates could not be saved.') }
    finally { setBusy(false) }
  }
  return <form className="panel clinic-profile-form" onSubmit={event => void save(event)}>
    <h2>{t("Document templates")}</h2>
    <p>{t("Set approved clauses for each document. Veterinarians and reception can read them but cannot change them in patient drafts. Have the wording reviewed before use.")}</p>
    <p>{t("Empty templates use generic wording in the clinic language. Review it with a veterinarian and local legal adviser before use. Saved clinic wording is not automatically translated or replaced.")}</p>
    {error && <p className="notice error" role="alert">{t(error)}</p>}
    <fieldset disabled={busy || !templates}>
      <label>{t("Document type")}<select value={selected} onChange={event => setSelected(event.target.value)}>
        {templateTypes.map(item => <option value={item.id} key={item.id}>{t(item.label)}</option>)}
      </select></label>
      <label>{t("Generic template language")}<select value={genericLanguage} onChange={event => {
        const supported = languages.find(item => item.code === event.target.value)
        if (supported) setGenericLanguage(supported.code)
      }}>
        {languages.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
      </select></label>
      <button type="button" className="secondary-action" disabled={!current} onClick={restore}>{t("Restore generic template")}</button>
      {current && <Suspense fallback={<p>{t("Loading...")}</p>}>
        <RichField key={current.documentType} label={t("Approved clinic clauses")} value={current.clauses} disabled={busy}
          onChange={value => setTemplates(items => items?.map(item => item.documentType === selected ? { ...item, clauses: value } : item))} />
      </Suspense>}
      {current && current.clauses.length > 20000 && <p className="notice error" role="alert">{t("Clauses must not exceed 20000 characters.")}</p>}
      <button type="submit" className="primary-action" disabled={!current || current.clauses.length > 20000}>{t("Save approved clauses")}</button>
    </fieldset>
  </form>
}
