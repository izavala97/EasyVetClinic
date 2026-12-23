import { useTranslation } from '../useTranslation'
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { apiFetch, ensureSuccess, type ClinicProfile, type Clinician, getJson } from '../api'
import i18n, { languages } from '../i18n'
import { applyTheme, themes } from '../themes'
import { ClinicLogo } from '../components/ClinicLogo'
import { ClinicianCredentialsFields } from '../components/ClinicianCredentialsFields'
import { internationalZones, mexicoZones } from '../schedule'
import { ClinicDocumentSettings } from '../components/ClinicDocumentSettings'
import { ClinicWhatsAppSettings } from '../components/ClinicWhatsAppSettings'
import { CountrySelect } from '../components/CountrySelect'
import { useSuccessBanner } from '../successBanner'

export function ClinicProfilePage() {
  const { t } = useTranslation()
  const showSuccess = useSuccessBanner()

  const [profile, setProfile] = useState<ClinicProfile | null>(null)
  const [clinicians, setClinicians] = useState<Clinician[]>([])
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [logoUrl, setLogoUrl] = useState('')
  const [preview, setPreview] = useState('')
  const [section, setSection] = useState('general')
  useEffect(() => {
    void Promise.all([getJson<ClinicProfile>('/api/clinic'), getJson<Clinician[]>('/api/clinicians')])
      .then(([clinic, team]) => { setProfile(clinic); setLogoUrl(clinic.logoUrl); setClinicians(team) })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Clinic settings could not be loaded.'))
  }, [])

  async function chooseLogo(file: File) {
    setError('')
    if (!['image/jpeg', 'image/png'].includes(file.type) || !file.size || file.size > 2 * 1024 * 1024) {
      setError('Choose a JPEG or PNG logo up to 2 MB.')
      return
    }
    setPending(true)
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(file)
      })
      const image = new Image()
      image.src = data
      await image.decode()
      setPreview(data)
    } catch {
      setError('Choose a JPEG or PNG logo up to 2 MB.')
    } finally { setPending(false) }
  }

  async function save(event: FormEvent<HTMLFormElement>, objectId?: string) {
    event.preventDefault()
    if (pending) return
    const form = new FormData(event.currentTarget)
    const payload = objectId ? {
      professionalName: form.get('professionalName'), professionalPhone: form.get('professionalPhone'),
      professionalTitles: form.get('professionalTitles'), licenseNumber: form.get('licenseNumber'),
    } :
      { name: form.get('name'), description: form.get('description'), address: form.get('address'),
        logoUrl, logoContent: preview.split(',')[1], timeZoneId: form.get('timeZoneId'),
        language: form.get('language'), theme: form.get('theme'), defaultCountry: form.get('defaultCountry'),
        addressNeighborhood: form.get('addressNeighborhood'), addressPostalCode: form.get('addressPostalCode'),
        addressLocality: form.get('addressLocality'),
        addressState: form.get('addressState'), addressCountry: form.get('addressCountry') }
    setPending(true); setError('')
    try {
      const response = await apiFetch(objectId ? `/api/clinicians/${objectId}/credentials` : '/api/clinic', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      })
      await ensureSuccess(response)
      if (!objectId) {
        const saved: ClinicProfile = await response.json()
        if (preview && (!saved.logoUrl.startsWith('/api/clinic/logo/') || saved.logoUrl === profile?.logoUrl)) {
          setError('The logo was not saved. Check the API version and try again.')
          return
        }
        setProfile(saved)
        setLogoUrl(saved.logoUrl); setPreview('')
        applyTheme(saved.theme)
        await i18n.changeLanguage(saved.language)
      }
      showSuccess(i18n.t('Settings saved. Existing clinical records keep their credential snapshots.'))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Settings could not be saved.') }
    finally { setPending(false) }
  }

  if (!profile) return <>{error ? <div className="notice error" role="alert">{t(error)}</div> : <p>{t("Loading clinic settings...")}</p>}</>
  const editableClinicians = clinicians.filter(clinician => clinician.canEditCredentials)
  return <>
    <header className="page-header"><h1>{t("Clinic settings")}</h1></header>
    <nav className="clinic-settings-tabs" aria-label={t("Clinic settings sections")}>
      {([['general', 'General settings'], ['appearance', 'Branding'], ['professionals', 'Clinician credentials'],
        ['documents', 'Document templates'], ['whatsapp', 'WhatsApp Business']] as const).map(([id, label]) =>
        <button key={id} type="button" className="secondary-action" aria-current={section === id ? 'page' : undefined}
          onClick={() => { setSection(id); setError('') }}>{t(label)}</button>)}
    </nav>
    {error && <div className="notice error" role="alert">{t(error)}</div>}
    <form className="panel clinic-profile-form settings-section" hidden={section !== 'general' && section !== 'appearance'} onSubmit={event => void save(event)}>
      <fieldset disabled={pending}><h2>{t("Clinic details")}</h2>
        <div className="settings-section" hidden={section !== 'general'}>
        <label>{t("Clinic name")}<input name="name" defaultValue={profile.name} maxLength={200} required /></label>
        <label>{t("Description or legal business name (optional)")}
          <input name="description" defaultValue={profile.description ?? ''} maxLength={250}
            placeholder={t("Example: Veterinary clinic")} aria-describedby="clinic-description-help" />
        </label>
        <small id="clinic-description-help">{t("Shown below the clinic name on prescriptions, certificates, reports and forms.")}</small>
        <label>{t("Address")}<input name="address" defaultValue={profile.address} maxLength={500} /></label>
        <label>{t("Neighborhood")}<input name="addressNeighborhood" defaultValue={profile.addressNeighborhood} maxLength={200} /></label>
        <label>{t("Municipality or locality")}<input name="addressLocality" defaultValue={profile.addressLocality} maxLength={200} /></label>
        <label>{t("Postal code")}<input name="addressPostalCode" defaultValue={profile.addressPostalCode} maxLength={30} /></label>
        <label>{t("State or province")}<input name="addressState" defaultValue={profile.addressState} maxLength={200} /></label>
        <label>{t("Address country")}<CountrySelect label={t("Address country")} name="addressCountry" defaultValue={profile.addressCountry} /></label>
        <label>{t("Default country for new guardians")}<CountrySelect label={t("Default country for new guardians")} name="defaultCountry" defaultValue={profile.defaultCountry} callingCode /></label>
        </div>
        <section className="clinic-logo settings-section" hidden={section !== 'appearance'}>
          <strong>{t("Clinic logo")}</strong>
          {preview ? <img src={preview} alt={t("Clinic logo")} /> :
            profile.logoUrl && logoUrl === profile.logoUrl && <ClinicLogo key={logoUrl} path={logoUrl} />}
          <small>{t("Choose a JPEG or PNG logo up to 2 MB.")} {t("Save the clinic to apply logo changes to prescriptions, reports and forms.")}</small>
          <div className="form-actions">
            <input type="file" hidden id="clinic-logo" accept="image/jpeg,image/png" onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void chooseLogo(file)
            }} />
            <button type="button" className="secondary-action" onClick={() => document.getElementById('clinic-logo')?.click()}>
              {preview || logoUrl ? t("Replace logo") : t("Upload logo")}
            </button>
            {(preview || logoUrl) && <button type="button" className="secondary-action" onClick={() => {
              setPreview(''); setLogoUrl(''); setError('')
            }}>{t("Remove logo")}</button>}
          </div>
          {!preview && !logoUrl.startsWith('/api/clinic/logo/') && <details open={!!logoUrl}>
            <summary>{t("Use an HTTPS logo URL")}</summary>
            <label>{t("Logo URL")}<input type="url" value={logoUrl} onChange={event => setLogoUrl(event.target.value)} /></label>
          </details>}
        </section>
        <div className="settings-section" hidden={section !== 'general'}>
        <label>{t("Time zone")}<select name="timeZoneId" defaultValue={profile.timeZoneId} required>
          <option value="UTC">UTC</option>
          <optgroup label={t("Mexico")}>{mexicoZones.map(zone =>
            <option key={zone} value={zone}>{zone.split('/')[1].replaceAll('_', ' ')}</option>)}</optgroup>
          <optgroup label={t("Other time zones")}>{internationalZones(profile.timeZoneId).map(zone =>
            <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}</optgroup>
        </select></label>
        <label>{t("Language")}<select name="language" defaultValue={profile.language}>
          {languages.map(language => <option key={language.code} value={language.code}>{language.name}</option>)}
        </select></label>
        <p>{t("This language is used by all staff in this clinic. Clinical notes and catalog names are not translated.")}</p>
        <p>{t("Appointments use this time zone, independently of the browser. Existing appointment instants do not move when it changes.")}</p>
        </div>
        <fieldset className="theme-options settings-section" hidden={section !== 'appearance'}>
          <legend>{t("Clinic theme")}</legend>
          <p>{t("Applies to all staff, prescriptions, forms, reports and receipts.")}</p>
          {Object.entries(themes).map(([id, palette]) => <label key={id}>
            <input type="radio" name="theme" value={id} defaultChecked={id === (profile.theme ?? 'forest')} required />
            <span>{t(palette.label)}</span>
            <span className="theme-swatch" aria-hidden="true" style={{ backgroundColor: palette.soft }}>
              <span style={{ backgroundColor: palette.primary }} /><span style={{ backgroundColor: palette.accent }} />
            </span>
          </label>)}
        </fieldset>
        <button className="primary-action" type="submit">{t("Save clinic")}</button>
      </fieldset>
    </form>
    {section === 'documents' && <ClinicDocumentSettings />}
    {section === 'whatsapp' && <ClinicWhatsAppSettings />}
    {section === 'professionals' && <section className="panel clinician-credentials"><h2>{t("Clinician credentials")}</h2>
      {editableClinicians.length > 0 ? <>
        <p>{t("Set credentials before starting care. Prescriptions retain the treating clinician's snapshot.")}</p>
        {editableClinicians.map(clinician => <form className="clinical-entry-form" key={clinician.objectId} onSubmit={event => void save(event, clinician.objectId)}>
          <h3>{clinician.displayName}</h3>
          <ClinicianCredentialsFields clinician={clinician} />
          <button className="secondary-action" type="submit" disabled={pending}>{t("Save credentials")}</button>
        </form>)}
      </> : <div className="clinic-credentials-empty">
        <p>{t("No clinician profiles are available to configure yet.")}</p>
        <p>{t("Invite a veterinarian from Clinic administration, then return to configure their credentials.")}</p>
        <Link className="secondary-action" to="/clinic-admin">{t("Manage clinic team")}</Link>
      </div>}
    </section>}
  </>
}
