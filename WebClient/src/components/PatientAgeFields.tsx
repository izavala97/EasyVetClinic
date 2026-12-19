import { useState } from 'react'
import type { Patient } from '../api'
import { useTranslation } from '../useTranslation'

export function PatientAgeFields({ patient }: { patient?: Patient }) {
  const { t } = useTranslation()
  const [birth, setBirth] = useState(patient?.dateOfBirth ?? '')
  const age = patient?.estimatedAgeMonths
  return <>
    <label>{t('Date of birth')}<input name="dateOfBirth" type="date" value={birth} onChange={event => setBirth(event.target.value)} /></label>
    <div className="patient-age-estimate" hidden={!!birth}>
      <label>{t('Estimated age (years)')}<input name="estimatedAgeYears" type="number" min="0" max="200" step="1"
        disabled={!!birth} defaultValue={age == null ? '' : Math.floor(age / 12)} /></label>
      <label>{t('Estimated age (months)')}<input name="estimatedAgeMonths" type="number" min="0" max="11" step="1"
        disabled={!!birth} defaultValue={age == null ? '' : age % 12} /></label>
      {patient?.estimatedAgeRecordedOn && <small>{t('Estimated age recorded on {{date}}', { date: patient.estimatedAgeRecordedOn })}</small>}
    </div>
  </>
}
