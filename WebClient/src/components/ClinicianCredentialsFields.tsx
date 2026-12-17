import type { Clinician } from '../api'
import { useTranslation } from '../useTranslation'

export function ClinicianCredentialsFields({ clinician }: { clinician: Clinician }) {
  const { t } = useTranslation()
  return <>
    <label>{t("Full name")}<input name="professionalName" defaultValue={clinician.professionalName ?? clinician.displayName} maxLength={200} /></label>
    <label>{t("Titles")}<input name="professionalTitles" defaultValue={clinician.professionalTitles} maxLength={300} /></label>
    <label>{t("Professional license")}<input name="licenseNumber" defaultValue={clinician.licenseNumber} maxLength={100} /></label>
    <label>{t("Professional phone")}<input type="tel" name="professionalPhone" defaultValue={clinician.professionalPhone ?? ''} maxLength={50} /></label>
  </>
}
