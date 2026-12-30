import { useTranslation } from '../useTranslation'
import { useEffect, useState, type FormEvent } from 'react'
import { apiFetch, ensureSuccess, getJson, type WeightRecord, type VaccinationRecord } from '../api'
import { useAuthentication } from '../auth'
import { canRecordCare } from '../roles'
import { formatDate } from '../format'
import { addCalendarMonths } from '../schedule'
import { useSuccessBanner } from '../successBanner'

export function PatientCareTimeline({ patientId, onWeightSaved }: { patientId: string; onWeightSaved: () => void }) {
  const { t } = useTranslation()
  const showSuccess = useSuccessBanner()

  const { currentUser } = useAuthentication()
  const canRecord = canRecordCare(currentUser?.role)
  const [weights, setWeights] = useState<WeightRecord[]>([])
  const [vaccines, setVaccines] = useState<VaccinationRecord[]>([])
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [today] = useState(() => new Date().toLocaleDateString('en-CA'))
  const [administeredOn, setAdministeredOn] = useState(today)
  const [intervalMonths, setIntervalMonths] = useState<number | null>(null)
  const [manualDue, setManualDue] = useState('')
  const nextDue = intervalMonths === null ? manualDue : administeredOn ? addCalendarMonths(administeredOn, intervalMonths) : ''

  useEffect(() => {
    let active = true
    void Promise.all([getJson<WeightRecord[]>(`/api/patients/${patientId}/weights`),
      getJson<VaccinationRecord[]>(`/api/patients/${patientId}/vaccinations`)])
      .then(([weightRecords, vaccineRecords]) => { if (active) { setWeights(weightRecords); setVaccines(vaccineRecords) } })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Care history could not be loaded.') })
    return () => { active = false }
  }, [patientId])

  async function record(event: FormEvent<HTMLFormElement>, kind: 'weights' | 'vaccinations') {
    event.preventDefault()
    if (pending) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const payload = kind === 'weights' ? { value: Number(fields.get('value')), unit: fields.get('unit'),
      measuredOn: fields.get('date'), recordedBy: currentUser?.displayName } :
      { vaccineName: fields.get('vaccineName'), brand: fields.get('brand'), administeredOn, nextDueOn: nextDue || null,
        lotNumber: fields.get('lotNumber'), veterinarianName: currentUser?.displayName }
    setPending(true); setError('')
    try {
      const response = await apiFetch(`/api/patients/${patientId}/${kind}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      })
      await ensureSuccess(response)
      if (kind === 'weights') {
        const saved: WeightRecord = await response.json()
        setWeights(items => [saved, ...items].sort((a, b) => b.measuredOn.localeCompare(a.measuredOn)))
        onWeightSaved()
      } else {
        const saved: VaccinationRecord = await response.json()
        setVaccines(items => [saved, ...items].sort((a, b) => b.administeredOn.localeCompare(a.administeredOn)))
        setAdministeredOn(today)
        setIntervalMonths(null)
        setManualDue('')
      }
      form.reset()
      showSuccess(t(kind === 'weights' ? 'Weight recorded.' : 'Vaccination recorded.'))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The care record could not be saved.') }
    finally { setPending(false) }
  }

  return <section className="content-grid care-timeline">
    {error && <div className="notice error" role="alert">{t(error)}</div>}
    <section className="panel"><h2>{t("Weight history")}</h2>
      {weights.map(item => <p key={item.id}>{formatDate(item.measuredOn)}: <strong>{item.value} {item.unit}</strong> · {item.recordedBy}</p>)}
      {!weights.length && <p>{t("No structured weight measurements recorded.")}</p>}
      {canRecord && <form className="clinical-entry-form" onSubmit={event => void record(event, 'weights')}>
        <label>{t("Weight")}<input name="value" type="number" min="0.001" step="0.001" required /></label>
        <label>{t("Unit")}<select name="unit"><option value="kg">{t("kg")}</option><option value="lb">{t("lb")}</option></select></label>
        <label>{t("Measured on")}<input name="date" type="date" defaultValue={today} max={today} required /></label>
        <button className="secondary-action" type="submit" disabled={pending}>{t("Record weight")}</button>
      </form>}
    </section>
    <section className="panel"><h2>{t("Vaccinations")}</h2>
      {vaccines.map(item => <p key={item.id}><strong>{item.vaccineName}</strong>{item.brand && ` (${item.brand})`} · {formatDate(item.administeredOn)} {t("· Lot")} {item.lotNumber || t("not recorded")}
        {item.nextDueOn && ` · ${t('Next due')} ${formatDate(item.nextDueOn)}`}</p>)}
      {!vaccines.length && <p>{t("No vaccinations recorded.")}</p>}
      {canRecord && <form className="clinical-entry-form" onSubmit={event => void record(event, 'vaccinations')}>
        <label>{t("Vaccine name")}<input name="vaccineName" maxLength={200} required /></label>
        <label>{t("Brand (optional)")}<input name="brand" maxLength={200} /></label>
        <label>{t("Lot number")}<input name="lotNumber" maxLength={100} /></label>
        <label>{t("Administered on")}<input name="date" type="date" value={administeredOn} max={today} required
          onChange={event => setAdministeredOn(event.target.value)} /></label>
        <div className="dose-intervals" role="group" aria-label={t("Next dose interval")}>
          {([[1, t("1 month")], [3, t("3 months")], [6, t("6 months")], [12, t("1 year")]] as const).map(([months, label]) =>
            <button key={months} type="button" className="secondary-action" disabled={!administeredOn || pending}
              aria-pressed={intervalMonths === months} onClick={() => {
                setIntervalMonths(intervalMonths === months ? null : months)
                setManualDue('')
              }}>{label}</button>)}
        </div>
        <label>{t("Next due")}<input name="nextDueOn" type="date" min={administeredOn} value={nextDue}
          onChange={event => { setIntervalMonths(null); setManualDue(event.target.value) }} /></label>
        <p>{t("Recording a vaccination does not dispense stock or add a charge.")}</p>
        <button className="secondary-action" type="submit" disabled={pending}>{t("Record vaccination")}</button>
      </form>}
    </section>
  </section>
}
