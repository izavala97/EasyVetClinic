import { useState } from 'react'
import type { Patient } from '../api'
import { useTranslation } from '../useTranslation'

export function PatientAgeFields({ patient }: { patient?: Patient }) {
  const { t } = useTranslation()
  const [birth, setBirth] = useState(patient?.dateOfBirth ?? '')
  const age = patient?.estimatedAgeMonths
  const [source, setSource] = useState(patient?.dateOfBirth ? 'dateOfBirth' : 'estimatedAge')
  const [years, setYears] = useState(age == null ? '' : String(Math.floor(age / 12)))
  const [months, setMonths] = useState(age == null ? '' : String(age % 12))
  return <>
    <label>{t('Age information')}<select aria-label={t('Age information')} value={source} onChange={event => setSource(event.target.value)}>
      <option value="dateOfBirth">{t('Date of birth')}</option>
      <option value="estimatedAge">{t('Estimated age')}</option>
    </select></label>
    {source === 'dateOfBirth'
      ? <label>{t('Date of birth')}<input name="dateOfBirth" type="date" value={birth} onChange={event => setBirth(event.target.value)} /></label>
      : <div className="patient-age-estimate">
        <label>{t('Estimated age (years)')}<input name="estimatedAgeYears" type="number" min="0" max="200" step="1"
          value={years} onChange={event => setYears(event.target.value)} /></label>
        <label>{t('Estimated age (months)')}<input name="estimatedAgeMonths" type="number" min="0" max="11" step="1"
          value={months} onChange={event => setMonths(event.target.value)} /></label>
        <small>{t('If the date of birth is unknown, enter an estimated age. It will advance from the date recorded.')}</small>
        {patient?.estimatedAgeRecordedOn && <small>{t('Estimated age recorded on {{date}}', { date: patient.estimatedAgeRecordedOn })}</small>}
      </div>}
  </>
}
