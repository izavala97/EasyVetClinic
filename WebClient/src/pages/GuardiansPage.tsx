import { useTranslation } from '../useTranslation'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronRight, Search, UserRound, UserRoundPlus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { apiFetch, ensureSuccess, getJson, type Guardian } from '../api'
import { GuardianWhatsAppConsent } from '../components/GuardianWhatsAppConsent'
import { CountrySelect } from '../components/CountrySelect'
import { phoneWithCountry } from '../contactDetails'

export function GuardiansPage() {
  const { t } = useTranslation()

  const [contacts, setContacts] = useState<Guardian[]>([])
  const [selected, setSelected] = useState<Guardian | null>(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(false)
  const [loading, setLoading] = useState(true)
  const editor = useRef<HTMLFormElement>(null)
  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      void getJson<Guardian[]>(`/api/guardians?take=100&query=${encodeURIComponent(query)}`).then(data => {
        if (active) { setContacts(data); setLoadError(''); setLoading(false) }
      }).catch((cause: unknown) => {
        if (active) { setLoadError(cause instanceof Error ? cause.message : 'Contacts could not be loaded.'); setLoading(false) }
      })
    }, 200)
    return () => { active = false; window.clearTimeout(timer) }
  }, [query])

  useEffect(() => {
    if (selected?.id && window.matchMedia('(max-width: 880px)').matches) {
      editor.current?.scrollIntoView({ block: 'start' })
    }
  }, [selected?.id])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!selected || pending) return
    setPending(true); setError(''); setNotice('')
    try {
      const response = await apiFetch(`/api/guardians/${selected.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(selected),
      })
      await ensureSuccess(response)
      const updated = await response.json() as Guardian
      setSelected(updated); setContacts(items => items.map(item => item.id === updated.id ? updated : item)); setNotice('Guardian updated.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Contact could not be saved.') }
    finally { setPending(false) }
  }

  return <>
    <header className="page-header"><div><p className="eyebrow">{t("Clinical records")}</p><h1>{t("Guardians")}</h1></div>
      <Link className="primary-action" to="/guardians/new"><UserRoundPlus size={18} />{t("Register guardian")}</Link></header>
    {error && <div className="notice error" role="alert">{t(error)}</div>}{notice && <div className="notice" role="status">{t(notice)}</div>}
    <section className={`guardian-directory${selected ? ' has-selection' : ''}`}><section className="panel guardian-directory-list">
      <label htmlFor="guardian-search">{t("Search contacts")}</label>
      <div className="search-field"><Search size={18} aria-hidden="true" /><input id="guardian-search" type="search" value={query} onChange={event => { setLoading(true); setQuery(event.target.value) }} placeholder={t("Name or phone")} /></div>
      {loading ? <p className="loading-state" role="status">{t("Loading...")}</p> : loadError ? <p className="notice error" role="alert">{t(loadError)}</p> : <>
        <div className="guardian-results">
          {contacts.map(contact => <button className="guardian-result" key={contact.id} type="button" aria-pressed={selected?.id === contact.id}
            onClick={() => { setSelected(contact); setNotice('') }}>
            <span className="guardian-result-icon"><UserRound size={20} aria-hidden="true" /></span>
            <span className="guardian-result-details"><strong>{contact.name}</strong><small>{phoneWithCountry(contact.phone, contact.phoneCountry, contact.phoneCountryConfirmed)}</small></span>
            <ChevronRight className="guardian-result-arrow" size={18} aria-hidden="true" />
          </button>)}
        </div>
        {!contacts.length && <p className="empty-state">{t("No matching guardians.")}</p>}
      </>}
    </section>{selected && <form ref={editor} className="panel guardian-editor" onSubmit={event => void save(event)}><fieldset disabled={pending}>
      <h2>{t("Edit guardian")}</h2>
      <label>{t("Phone country code")}<CountrySelect label={t("Phone country code")} callingCode value={selected.phoneCountry} onChange={value => setSelected({ ...selected, phoneCountry: value })} /></label>
      {!selected.phoneCountryConfirmed && <p className="notice">{t("Verify the country and remove any existing country code from the phone numbers before saving.")}</p>}
      <small>{t("The country code applies to both phone numbers. Enter the national number without the country code.")}</small>
      {(['name', 'phone', 'alternatePhone', 'address', 'identityType', 'identityNumber', 'identityDocumentUrl'] as const).map(field =>
        <label key={field}>{t(({ name: 'Name', phone: 'Phone', alternatePhone: 'Alternate phone', address: 'Address', identityType: 'Identity type',
          identityNumber: 'Identity number', identityDocumentUrl: 'Identity document URL' })[field])}
          <input value={selected[field]} type={field === 'identityDocumentUrl' ? 'url' : 'text'} required={field === 'name' || field === 'phone'}
            onChange={event => setSelected({ ...selected, [field]: event.target.value })} /></label>)}
      {(['addressNeighborhood', 'addressPostalCode', 'addressState'] as const).map(field => <label key={field}>
        {t(({ addressNeighborhood: 'Neighborhood', addressPostalCode: 'Postal code', addressState: 'State or province' })[field])}
        <input maxLength={field === 'addressPostalCode' ? 30 : 200} value={selected[field]}
          onChange={event => setSelected({ ...selected, [field]: event.target.value })} />
      </label>)}
      <label>{t("Address country")}<CountrySelect label={t("Address country")} value={selected.addressCountry} onChange={value => setSelected({ ...selected, addressCountry: value })} /></label>
      <button type="submit" className="primary-action">{t("Save guardian")}</button>
    </fieldset></form>}</section>
    {selected && <GuardianWhatsAppConsent key={selected.id} guardianId={selected.id} />}
  </>
}
