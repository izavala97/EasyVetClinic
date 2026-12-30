import { useState } from 'react'
import { commerceApi, type SalesSummary as Summary } from '../commerce'
import { formatDate, formatMoney } from '../format'
import { useTranslation } from '../useTranslation'

export function SalesSummary() {
  const { t } = useTranslation()
  const [summary, setSummary] = useState<Summary>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function load(from = '', to = '') {
    setBusy(true)
    setError('')
    setSummary(undefined)
    try {
      setSummary(await commerceApi.salesSummary(from, to))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sales summary could not be loaded.')
    } finally { setBusy(false) }
  }

  return <details className="panel sales-summary" onToggle={event => {
    if (event.currentTarget.open && !busy) {
      event.currentTarget.querySelector('form')?.reset()
      void load()
    }
  }}>
    <summary>{t("Sales summary")}</summary>
    <p>{t("Today by default. Payments and refunds use the clinic's local dates, not the date the account was opened.")}</p>
    <form className="form-actions" onSubmit={event => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      void load(String(form.get('from')), String(form.get('to')))
    }}>
      <label className="commerce-field">{t("From date")}<input type="date" name="from" required disabled={busy} /></label>
      <label className="commerce-field">{t("Through date")}<input type="date" name="to" required disabled={busy} /></label>
      <button className="secondary-action" disabled={busy}>{t("Show period")}</button>
      <button className="secondary-action" type="reset" disabled={busy} onClick={() => void load()}>{t("Today")}</button>
    </form>
    {busy && <p role="status">{t("Loading...")}</p>}
    {error && <p className="notice error" role="alert">{t(error)}</p>}
    {summary && <div aria-live="polite">
      <strong>{formatDate(summary.from)}{summary.from !== summary.to && ` – ${formatDate(summary.to)}`}</strong>
      {summary.totalsByCurrency.length === 0 ? <p>{t("No sales or payments in this period.")}</p> :
        summary.totalsByCurrency.map(row => <dl className="record-details" key={row.currency}>
          <div><dt>{t("Billed")} · {row.currency}</dt><dd>{formatMoney(row.billedTotal, row.currency)}</dd></div>
          <div><dt>{t("Payments")}</dt><dd>{formatMoney(row.paymentsReceived, row.currency)}</dd></div>
          <div><dt>{t("Refunds")}</dt><dd>{formatMoney(row.refundsRecorded, row.currency)}</dd></div>
          <div><dt>{t("Net collected")}</dt><dd><strong>{formatMoney(row.netPayments, row.currency)}</strong></dd></div>
        </dl>)}
    </div>}
  </details>
}
