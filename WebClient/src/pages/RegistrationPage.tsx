import { useTranslation } from '../useTranslation'
import { canRecordCare } from '../roles'
import { useAuthentication } from '../auth'
import { useEffect, useState, type FormEvent } from 'react'
import { Camera, Image } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { apiFetch, ensureSuccess, getJson, type ClinicProfile, type Guardian, type Patient } from '../api'
import { ProfilePhotoEditor } from '../components/ProfilePhotoEditor'
import { CountrySelect } from '../components/CountrySelect'
import { PatientAgeFields } from '../components/PatientAgeFields'
import { estimatedAgeFromForm } from '../patientAge'
import { useSuccessBanner } from '../successBanner'

export function RegistrationPage({ mode }: { mode: 'guardian' | 'patient' }) {
  const { t } = useTranslation()
  const showSuccess = useSuccessBanner()
  const { currentUser } = useAuthentication()

  const navigate = useNavigate()
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  const requestedReturn = params.get('returnTo')
  const returnTo = requestedReturn?.startsWith('/') && !requestedReturn.startsWith('//') ? requestedReturn : null
  const patientId = mode === 'guardian' ? params.get('patientId') : null
  const pendingGuardianKey = patientId ? `pendingGuardianLink:${JSON.stringify([currentUser?.clinicId ?? null, patientId])}` : null
  let storedGuardianId: string | null = null
  let storageUnavailable = false
  if (pendingGuardianKey) {
    try { storedGuardianId = sessionStorage.getItem(pendingGuardianKey) }
    catch { storageUnavailable = true }
  }
  const [guardians, setGuardians] = useState<Guardian[]>([])
  const [query, setQuery] = useState('')
  const registeredGuardian = mode === 'patient' ? params.get('guardianId') : null
  const [guardianIds, setGuardianIds] = useState<string[]>(registeredGuardian ? [registeredGuardian] : [])
  const [primaryId, setPrimaryId] = useState(registeredGuardian ?? '')
  const [newContact, setNewContact] = useState(mode === 'guardian')
  const [contact, setContact] = useState({ name: '', phone: '', alternatePhone: '', address: '', phoneCountry: '', addressNeighborhood: '',
    addressPostalCode: '', addressState: '', addressCountry: '', identityType: '', identityNumber: '', identityDocumentUrl: '' })
  const [patient, setPatient] = useState({ name: '', species: 'Canine', breed: '', sex: 'Unknown', weight: '', color: '', allergies: '' })
  const [photo, setPhoto] = useState<File>()
  const [photoToCrop, setPhotoToCrop] = useState<File>()
  const [preview, setPreview] = useState('')
  const [photoError, setPhotoError] = useState('')
  const [createdPatient, setCreatedPatient] = useState<Patient | null>(null)
  const [createdGuardian, setCreatedGuardian] = useState<{ key: string; id: string } | null>(null)
  const [guardianStorageFailed, setGuardianStorageFailed] = useState(false)
  const [pending, setPending] = useState(false)
  const [countryReady, setCountryReady] = useState(false)
  const [error, setError] = useState('')
  const createdGuardianId = createdGuardian?.key === pendingGuardianKey ? createdGuardian.id : storedGuardianId

  function updateContact(update: Partial<typeof contact>) {
    setContact(current => ({ ...current, ...update }))
  }

  useEffect(() => {
    let active = true
    void getJson<Guardian[]>('/api/guardians').then(data => { if (active) setGuardians(data) })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Contacts could not be loaded.') })
    void getJson<ClinicProfile>('/api/clinic').then(profile => {
      if (active) {
        setContact(current => ({ ...current, phoneCountry: current.phoneCountry || profile.defaultCountry, addressCountry: current.addressCountry || profile.defaultCountry }))
        setCountryReady(true)
      }
    }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Clinic settings could not be loaded.') })
    return () => { active = false }
  }, [])

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  function choosePhoto(file: File | undefined) {
    if (!file) return
    if (file.size === 0 || file.size > 10 * 1024 * 1024) setPhotoError('Choose a non-empty file up to 10 MB.')
    else if (!['image/jpeg', 'image/png'].includes(file.type)) setPhotoError('Choose a JPEG or PNG photo.')
    else { setPhotoError(''); setPhotoToCrop(file) }
  }

  function finishPatient(created: Patient) {
    showSuccess(t('Patient registered.'))
    if (returnTo === '/schedule') navigate(`/schedule?patientId=${encodeURIComponent(created.id)}`, { state: location.state, replace: true })
    else navigate(returnTo ?? `/patients/${created.id}`)
  }

  async function savePhoto(created: Patient, file: File) {
    const body = new FormData()
    body.append('file', file)
    await ensureSuccess(await apiFetch(`/api/patients/${encodeURIComponent(created.id)}/portrait`, { method: 'POST', body }))
  }

  const search = query.trim().toLowerCase()
  const selectedGuardians = guardians.filter(item => guardianIds.includes(item.id))
  const matching = search.length >= 2 ? guardians.filter(item => !guardianIds.includes(item.id) &&
    [item.name, item.phone, item.alternatePhone].some(value => value.toLowerCase().includes(search))) : []
  const duplicate = guardians.some(item => item.phoneCountry === contact.phoneCountry && item.phone.replace(/\D/g, '') === contact.phone.replace(/\D/g, '') && contact.phone !== '')

  async function linkCreatedGuardian(guardianId: string, patientId: string) {
    await ensureSuccess(await apiFetch(`/api/patients/${patientId}/guardians/${guardianId}`, { method: 'POST' }))
    if (pendingGuardianKey) sessionStorage.removeItem(pendingGuardianKey)
    showSuccess(t('Guardian registered.'))
    navigate(returnTo ?? `/patients/new?guardianId=${encodeURIComponent(guardianId)}`)
  }

  async function retryGuardianLink() {
    if (!createdGuardianId || !patientId || pending) return
    setPending(true); setError('')
    try { await linkCreatedGuardian(createdGuardianId, patientId) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Registration could not be completed.') }
    finally { setPending(false) }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || storageUnavailable) return
    const form = new FormData(event.currentTarget)
    setPending(true); setError('')
    try {
      const isGuardian = mode === 'guardian'
      const response = await apiFetch(isGuardian ? '/api/guardians' : '/api/patients', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isGuardian ? contact : { ...patient, guardianIds,
          primaryGuardianId: primaryId || null, newGuardian: newContact ? contact : null,
          dateOfBirth: form.get('dateOfBirth') || null, estimatedAgeMonths: estimatedAgeFromForm(form) }),
      })
      await ensureSuccess(response)
      if (isGuardian) {
        const guardian = await response.json() as Guardian
        if (patientId && pendingGuardianKey) {
          if (typeof guardian.id !== 'string' || !guardian.id.trim()) throw new Error('Registration could not be completed.')
          setCreatedGuardian({ key: pendingGuardianKey, id: guardian.id })
          try { sessionStorage.setItem(pendingGuardianKey, guardian.id) }
          catch {
            setGuardianStorageFailed(true)
            return
          }
          await linkCreatedGuardian(guardian.id, patientId)
        } else {
          showSuccess(t('Guardian registered.'))
          navigate(returnTo ?? `/patients/new?guardianId=${encodeURIComponent(guardian.id)}`)
        }
      } else {
        const created = await response.json() as Patient
        if (photo) {
          try { await savePhoto(created, photo) }
          catch (cause) {
            setCreatedPatient(created)
            setError(cause instanceof Error ? cause.message : 'Upload failed.')
            return
          }
        }
        finishPatient(created)
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Registration could not be completed.') }
    finally { setPending(false) }
  }

  async function retryPhoto() {
    if (!createdPatient || !photo || pending) return
    setPending(true); setError('')
    try { await savePhoto(createdPatient, photo); finishPatient(createdPatient) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Upload failed.') }
    finally { setPending(false) }
  }

  return <>
    {photoToCrop && <ProfilePhotoEditor file={photoToCrop} onCancel={() => setPhotoToCrop(undefined)} onSave={cropped => {
      setPhoto(cropped); setPreview(URL.createObjectURL(cropped)); setPhotoToCrop(undefined)
    }} />}
    <Link className="back-link" to={returnTo ?? '/patients'} state={location.state}>{returnTo === '/schedule' ? t("Back to schedule") : t("Back to patients")}</Link>
    <header className="page-header"><div><p className="eyebrow">{t("Quick intake")}</p><h1>{mode === 'guardian' ? t("Register guardian") : t("Register patient and guardian")}</h1></div></header>
    {createdPatient && <div className="notice">{t("The patient was registered, but the photo was not saved. Retry or continue without the photo.")}</div>}
    {createdGuardianId && !pending && <div className="notice">{t("The guardian was registered, but could not be linked to the patient.")}</div>}
    {storageUnavailable && <div className="notice error" role="alert">{t("Guardian recovery is unavailable in this tab.")}</div>}
    {guardianStorageFailed && createdGuardian?.key === pendingGuardianKey && <div className="notice error">{t("The guardian was registered, but recovery is unavailable in this tab. Retry linking without reloading.")}</div>}
    {error && <div className="notice error" role="alert">{t(error)}</div>}
    {createdGuardianId ? <div className="form-actions">
      <button className="primary-action" type="button" disabled={pending} onClick={() => void retryGuardianLink()}>{t("Retry linking guardian")}</button>
    </div> : createdPatient ? <div className="form-actions">
      <button className="primary-action" type="button" disabled={pending} onClick={() => void retryPhoto()}>{t("Retry photo upload")}</button>
      <button className="secondary-action" type="button" disabled={pending} onClick={() => finishPatient(createdPatient)}>{t("Continue without photo")}</button>
    </div> :
    <form className="panel registration-form" onSubmit={event => void submit(event)}>
      <fieldset disabled={pending}>
        {mode === 'patient' && <>
          <h2>{t("Patient")}</h2>
          <div className="registration-photo">
            <strong>{t("Profile photo (optional)")}</strong>
            <div className="photo-actions">
              {(['camera', 'gallery'] as const).map(source => <label className="secondary-action file-source" key={source}>
                {source === 'camera' ? <Camera size={19} /> : <Image size={19} />}
                {source === 'camera' ? t("Take photo") : t("Choose from gallery")}
                <input type="file" accept="image/jpeg,image/png" capture={source === 'camera' ? 'environment' : undefined}
                  onChange={event => { choosePhoto(event.target.files?.[0]); event.target.value = '' }} />
              </label>)}
            </div>
            <small>{t("New photo (JPEG or PNG, up to 10 MB)")}</small>
            {preview && photo && <div className="registration-photo-preview">
              <img src={preview} alt={photo.name} /><span>{photo.name}</span>
              <button className="secondary-action" type="button" onClick={() => { setPhoto(undefined); setPreview(''); setPhotoError('') }}>{t("Remove")}</button>
            </div>}
            {photoError && <div><p className="notice error" role="alert">{t(photoError)}</p>
              <button className="secondary-action" type="button" onClick={() => setPhotoError('')}>{t("Continue without photo")}</button></div>}
          </div>
          {(['name', 'breed', 'weight', 'color', 'allergies'] as const).filter(field =>
            canRecordCare(currentUser?.role) || (field !== 'weight' && field !== 'allergies')).map(field => <label key={field}>
            {t(({ name: 'Patient name', breed: 'Breed (optional)', weight: 'Initial weight (optional)', color: 'Color (optional)', allergies: 'Allergies (blank means unknown / not assessed)' })[field])}
            <input value={patient[field]} required={field === 'name'} onChange={event => setPatient({ ...patient, [field]: event.target.value })} />
          </label>)}
          <label>{t("Species")}<select value={patient.species} onChange={event => setPatient({ ...patient, species: event.target.value })}>
            {['Canine', 'Feline', 'Avian', 'Other'].map(value => <option value={value} key={value}>{t(value)}</option>)}</select></label>
          <label>{t("Sex")}<select value={patient.sex} onChange={event => setPatient({ ...patient, sex: event.target.value })}>
            {['Unknown', 'Female', 'Male'].map(value => <option value={value} key={value}>{t(value)}</option>)}</select></label>
          <PatientAgeFields />
          <h2>{t("Guardians")}</h2>
          {!!selectedGuardians.length && <div className="selected-guardians" role="group" aria-label={t("Selected guardians")}>
            {selectedGuardians.map(item => <div className="selected-guardian" key={item.id}>
              <span><strong>{item.name}</strong><small>{item.phone}</small></span>
              <button className="secondary-action" type="button" aria-label={t("Remove guardian {{value0}}", { value0: item.name })} onClick={() => {
                setGuardianIds(guardianIds.filter(id => id !== item.id))
                if (primaryId === item.id) setPrimaryId('')
              }}>{t("Remove")}</button>
            </div>)}
          </div>}
          <label>{t("Search existing contacts")}<input value={query} onChange={event => setQuery(event.target.value)} placeholder={t("Name or phone")} aria-describedby="guardian-search-help" /></label>
          <p id="guardian-search-help" className="guardian-search-help" role="status">
            {search.length < 2 ? t("Type at least 2 characters to find a guardian.") :
              !matching.length ? t("No unselected contacts match your search.") :
              matching.length > 5 ? t('Showing 5 of {{count}} matches. Refine your search to find another guardian.', { count: matching.length }) :
              t('{{count}} matching contacts.', { count: matching.length })}
          </p>
          {!!matching.length && <div className="guardian-options" role="group" aria-label={t("Matching guardians")}>
            {matching.slice(0, 5).map(item => <button type="button" className="guardian-option" key={item.id}
              aria-label={t("Add guardian {{value0}}", { value0: item.name })} onClick={() => {
                setGuardianIds([...guardianIds, item.id])
                setQuery('')
              }}><span><strong>{item.name}</strong><small>{item.phone}</small></span><span>{t("Add")}</span></button>)}
          </div>}
          {!!guardianIds.length && <label>{t("Primary guardian")}<select required value={primaryId} onChange={event => setPrimaryId(event.target.value)}>
            <option value="">{t("Select primary guardian")}</option>
            {selectedGuardians.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>}
          <label className="toggle-field"><input type="checkbox" checked={newContact} onChange={event => setNewContact(event.target.checked)} />{t("Register a new guardian without leaving this form")}</label>
        </>}
        {newContact && <section className="intake-contact-form">
          <h2>{t("New guardian")}</h2>
          <label>{t("Phone country code")}<CountrySelect label={t("Phone country code")} callingCode value={contact.phoneCountry} onChange={value => updateContact({ phoneCountry: value })} /></label>
          <small>{t("The country code applies to both phone numbers. Enter the national number without the country code.")}</small>
          {(['name', 'phone', 'alternatePhone', 'address'] as const).map(field => <label key={field}>
            {t(({ name: 'Full name', phone: 'Phone', alternatePhone: 'Alternate phone', address: 'Address' })[field])}
            <input value={contact[field]} type={field.includes('Phone') || field === 'phone' ? 'tel' : 'text'}
              required={field === 'name' || field === 'phone'} onChange={event => updateContact({ [field]: event.target.value })} />
          </label>)}
          {(['addressNeighborhood', 'addressPostalCode', 'addressState'] as const).map(field => <label key={field}>
            {t(({ addressNeighborhood: 'Neighborhood', addressPostalCode: 'Postal code', addressState: 'State or province' })[field])}
            <input maxLength={field === 'addressPostalCode' ? 30 : 200} value={contact[field]} onChange={event => updateContact({ [field]: event.target.value })} />
          </label>)}
          <label>{t("Address country")}<CountrySelect label={t("Address country")} value={contact.addressCountry} onChange={value => updateContact({ addressCountry: value })} /></label>
          {duplicate && <p className="notice error">{t("A contact with this phone already exists. Select that contact to avoid duplicates.")}</p>}
          <details><summary>{t("Identity details (optional)")}</summary>
            {(['identityType', 'identityNumber', 'identityDocumentUrl'] as const).map(field => <label key={field}>
              {t(({ identityType: 'Identity type', identityNumber: 'Identity number', identityDocumentUrl: 'Identity document URL' })[field])}
              <input type={field === 'identityDocumentUrl' ? 'url' : 'text'} value={contact[field]} onChange={event => updateContact({ [field]: event.target.value })} />
            </label>)}
          </details>
        </section>}
        <button className="primary-action" type="submit" disabled={storageUnavailable || newContact && !countryReady || mode === 'patient' && (!!photoError || (!guardianIds.length && !newContact) || (newContact && duplicate))}>
          {pending ? t("Registering...") : mode === 'guardian' ? t("Register guardian") : t("Register patient")}
        </button>
      </fieldset>
    </form>}
  </>
}
