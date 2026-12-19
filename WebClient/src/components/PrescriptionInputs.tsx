import { useEffect, useId, useState } from 'react'
import { apiFetch, ensureSuccess, type PrescriptionItem } from '../api'
import { useTranslation } from '../useTranslation'

type Suggestions = { medications: string[]; concentrations: string[] }

export function PrescriptionInputs({ item, onChange }: {
  item: PrescriptionItem
  onChange: (field: keyof PrescriptionItem, value: string) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [active, setActive] = useState(false)
  const [suggestions, setSuggestions] = useState<Suggestions>({ medications: [], concentrations: [] })
  const [resultFor, setResultFor] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams({ query: item.medicationName, medication: item.medicationName })
      void apiFetch(`/api/prescription-suggestions?${query}`, { signal: controller.signal }).then(async response => {
        await ensureSuccess(response)
        const values = await response.json() as Suggestions
        if (!controller.signal.aborted) { setSuggestions(values); setResultFor(item.medicationName); setError('') }
      }).catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Prescription suggestions could not be loaded.')
      })
    }, 300)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [active, item.medicationName])

  return <>
    <label className="medication-input-name">{t("Medication")}
      <input placeholder={t("Medication")} list={`${id}-medication`} value={item.medicationName}
        onFocus={() => setActive(true)} onChange={event => onChange('medicationName', event.target.value)} required />
      <datalist id={`${id}-medication`}>{suggestions.medications.map(value => <option key={value} value={value} />)}</datalist>
    </label>
    <label>{t("Presentation")}
      <input placeholder={t("Presentation")} list={`${id}-presentation`} value={item.presentation}
        onChange={event => onChange('presentation', event.target.value)} required />
      <datalist id={`${id}-presentation`}>{['Tablet', 'Capsule', 'Solution', 'Suspension', 'Injection', 'Ointment', 'Drops'].map(value =>
        <option key={value} value={t(value)} />)}</datalist>
    </label>
    <label>{t("Concentration")}
      <input placeholder={t("Concentration")} list={`${id}-concentration`} value={item.concentration}
        onFocus={() => setActive(true)} onChange={event => onChange('concentration', event.target.value)} />
      <datalist id={`${id}-concentration`}>{resultFor === item.medicationName && suggestions.concentrations.map(value => <option key={value} value={value} />)}</datalist>
    </label>
    <label className="medication-input-directions">{t("Dosage directions")}
      <input placeholder={t("Dosage directions")} value={item.dosageDirections}
        onChange={event => onChange('dosageDirections', event.target.value)} required />
    </label>
    {error && <small className="notice error" role="alert">{t("Prescription suggestions could not be loaded.")} {error}</small>}
  </>
}
