import { useTranslation } from '../useTranslation'
import { canRecordCare } from '../roles'
import { useAuthentication } from '../auth'
import { useEffect, useState } from 'react'
import { CalendarDays, UserRoundPlus, HeartPulse, Package, Receipt, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { type Dashboard, type OperationsToday, type Patient, getJson } from '../api'
import { PetPortrait } from '../components/PetPortrait'
import { clinicDateTime } from '../schedule'
import { formatDate, formatMoney } from '../format'

export function DashboardPage() {
  const { t } = useTranslation()
  const { currentUser } = useAuthentication()

  const [summary, setSummary] = useState<{ dashboard: Dashboard; operations: OperationsToday } | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void Promise.all([getJson<Dashboard>('/api/dashboard'), getJson<OperationsToday>('/api/operations/today')])
      .then(([dashboard, operations]) => { if (active) setSummary({ dashboard, operations }) })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Today could not be loaded.') })
    return () => { active = false }
  }, [])

  const operations = summary?.operations
  return <>
    <section className="daily-desk">
      <header>
        <div><p className="eyebrow">{summary?.dashboard.clinicName ?? t("Clinic workspace")}</p><h1>{t("Today")}</h1></div>
        {operations && <strong>{formatDate(operations.date)}</strong>}
      </header>
      <PatientLookup />
      <div className="desk-links">
        <Link to="/patients/new"><UserRoundPlus size={18} />{t("Register patient")}</Link>
        <Link to="/schedule"><CalendarDays size={18} />{t("Schedule")}</Link>
        <Link to="/checkout"><Receipt size={18} />{t("Checkout")}</Link>
      </div>
    </section>
    {error && <div className="notice error" role="alert">{t(error)}</div>}
    {!summary && !error && <p role="status">{t("Loading clinic activity...")}</p>}
    {summary && <>
      <section className="metrics" aria-label={t("Today at a glance")}>
        <article><CalendarDays size={20} /><span>{summary.dashboard.todayAppointments}</span><small>{t("Appointments today")}</small></article>
        <article><HeartPulse size={20} /><span>{summary.operations.activeConsultations}</span><small>{t("Care in progress")}</small></article>
        <article><Receipt size={20} /><span>{summary.operations.pendingAccounts}</span><small><Link to="/checkout">{t("Pending accounts")}</Link></small></article>
        <article><Package size={20} /><span>{summary.operations.lowStockProducts}</span><small><Link to="/inventory?stock=low">{t("Low-stock products")}</Link></small></article>
      </section>
      <section className="content-grid">
        <section className="panel">
          <div className="panel-heading"><div><p className="eyebrow">{t("Clinical workspace")}</p><h2>{t("Care in progress")}</h2></div><HeartPulse size={22} /></div>
          {summary.operations.consultations.length === 0 && <p className="empty-state">{t("No consultations are in progress.")}</p>}
          <div className="visit-queue">{summary.operations.consultations.map(visit => {
            const local = clinicDateTime(visit.startedAt, summary.operations.timeZoneId)
            return <Link key={visit.id} to={`/consultations/${visit.id}`}>
              <time>{local.date === summary.operations.date ? local.time : local.date}</time>
              <span><strong>{visit.patientName}</strong><small>{visit.guardianName} · {visit.clinicianName}</small></span>
              <b>{t(canRecordCare(currentUser?.role) ? "Resume consultation" : "View consultation")}</b>
            </Link>
          })}</div>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><p className="eyebrow">{t("Collection")}</p><h2>{t("Outstanding balances")}</h2></div><Receipt size={22} /></div>
          {summary.operations.balancesByCurrency.length === 0 && <p className="empty-state">{t("No pending balances.")}</p>}
          <dl className="record-details">{summary.operations.balancesByCurrency.map(balance => <div key={balance.currency}>
            <dt>{balance.currency}</dt><dd>{formatMoney(balance.outstandingBalance, balance.currency)}</dd>
          </div>)}</dl>
          <Link className="secondary-action" to="/checkout">{t("Review pending accounts")}</Link>
        </section>
      </section>
      <section className="panel appointments">
        <div className="panel-heading"><div><p className="eyebrow">{t("Schedule")}</p><h2>{t("Today and tomorrow")}</h2></div><Link to="/schedule">{t("Open schedule")}</Link></div>
        {summary.dashboard.upcomingAppointments.length === 0 && <p className="empty-state">{t("No upcoming appointments.")}</p>}
        <div className="appointment-list">{summary.dashboard.upcomingAppointments.map(appointment => {
          const local = clinicDateTime(appointment.startsAt, summary.operations.timeZoneId)
          return <Link key={appointment.id} className="appointment" to={`/appointments?appointmentId=${appointment.id}&month=${local.date.slice(0, 7)}`}>
            <time>{local.date} · {local.time}</time>
            <div><strong>{appointment.patientName}</strong><span>{t(appointment.reason)}</span></div>
            <small>{appointment.clinicianName}</small>
          </Link>
        })}</div>
      </section>
    </>}
  </>
}

function PatientLookup() {
  const { t } = useTranslation()
  const [input, setInput] = useState('')
  const [matches, setMatches] = useState<Patient[]>()
  const [error, setError] = useState('')
  const query = input.trim()

  useEffect(() => {
    if (!query) return
    let active = true
    const timer = window.setTimeout(() => {
      void getJson<Patient[]>(`/api/patients?take=6&query=${encodeURIComponent(query)}`)
        .then(data => { if (active) setMatches(data) })
        .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Patients could not be loaded.') })
    }, 220)
    return () => { active = false; window.clearTimeout(timer) }
  }, [query])

  return <div className="desk-search">
    <label><Search size={20} /><input type="search" value={input} aria-label={t("Search pet, guardian, or phone")}
      placeholder={t("Search pet, guardian, or phone")} onChange={event => {
        if (event.target.value.trim() !== query) { setMatches(undefined); setError('') }
        setInput(event.target.value)
      }} /></label>
    {query && <div className="desk-matches" aria-live="polite">
      {error ? <p role="alert">{t(error)}</p> : !matches ? <p>{t("Loading...")}</p> :
        matches.length === 0 ? <p>{t("No patients match this search.")}</p> :
        matches.map(patient => <Link className="patient-row" to={`/patients/${patient.id}`} key={patient.id}>
          <PetPortrait patient={patient} />
          <span><strong>{patient.name} · {t(patient.species)}</strong><small>{patient.guardianName} · {patient.guardianPhone}</small></span>
        </Link>)}
      <Link to={`/patients?query=${encodeURIComponent(query)}`}>{t("View all")}</Link>
    </div>}
  </div>
}
