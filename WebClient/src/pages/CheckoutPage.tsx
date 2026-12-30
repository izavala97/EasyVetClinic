import { formatDateTime } from '../format'
import { formatMoney } from '../format'
import { useTranslation } from '../useTranslation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, Check, CircleDollarSign, Plus, Printer, ReceiptText, ShoppingBag, Stethoscope, Trash2 } from 'lucide-react'
import { getJson, type Patient } from '../api'
import { canManageCommerce } from '../roles'
import { useAuthentication } from '../auth'
import { CommerceError, commerceApi, type AccountReceipt, type BillingAccount, type BillingPayment, type CatalogItem, type PaymentMethod } from '../commerce'
import { canFulfillAccount, checkoutQueues, confirmedPayment, consultationAccount, createSingleFlight, exactSku, matchesCatalog, outstandingProductQuantity, parsePendingPayment, preserveAccountPatientContext, restorePending, sumQuantities, validCurrencyAmount, validQuantity, type PendingPayment } from '../commerceOperations'
import { SalesSummary } from '../components/SalesSummary'
import '../commerce.css'
import i18n from '../i18n'
import { printReceipt } from '../printing'
import { useSuccessBanner } from '../successBanner'

const timeFormat = { format: formatDateTime }
const paymentMethods: { value: PaymentMethod; label: string }[] = [
  { value: 'Cash', label: 'Cash' },
  { value: 'Card', label: 'Card' },
  { value: 'Transfer', label: 'Bank transfer' },
]
const loadLinkedAccount = createSingleFlight<BillingAccount | null>()

type ConsultationChargesProps = {
  consultationId: string
  patientId: string
  disabled?: boolean
}

export function ConsultationCharges({ consultationId, patientId, disabled = false }: ConsultationChargesProps) {
  const { t } = useTranslation()

  const { currentUser } = useAuthentication()
  const [account, setAccount] = useState<BillingAccount | null>(null)
  const [requested, setRequested] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    const create = requested && !disabled
    const key = JSON.stringify([currentUser?.objectId, currentUser?.clinicId, consultationId, patientId, create])
    void loadLinkedAccount(key, async () => {
      const accounts = await commerceApi.listAccounts(consultationId)
      return consultationAccount(accounts, consultationId, create ? async () => {
        try {
          return await commerceApi.createAccount({ patientId, consultationId })
        } catch (createFailure) {
          if (!(createFailure instanceof CommerceError) || createFailure.status !== 409) throw createFailure
          return await commerceApi.getConsultationAccount(consultationId)
        }
      } : undefined)
    }).then(existing => {
      if (active) setAccount(existing)
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : 'Consultation charges could not be loaded.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [consultationId, patientId, disabled, requested, currentUser?.objectId, currentUser?.clinicId])

  if (loading) return <section className="panel consultation-charges"><p className="loading-state">{t("Loading consultation account...")}</p></section>
  if (error) return <section className="panel consultation-charges"><div className="notice error" role="alert">{t(error)}</div></section>
  if (!account) return <section className="panel consultation-charges">
    <p className="empty-state">{t("No billing account is available for this consultation.")}</p>
    {!disabled && <button type="button" className="primary-action" onClick={() => {
      setLoading(true); setRequested(true)
    }}>{t("Create account")}</button>}
  </section>
  return <section className="panel consultation-charges"><div className="panel-heading"><div><p className="eyebrow">{t("Consultation billing")}</p><h2>{t("Charges and payments")}</h2></div><Stethoscope size={22} /></div><AccountWorkspace account={account} setAccount={setAccount} disabled={disabled} showPayments /><Link className="account-consultation-link" to={`/checkout?consultationId=${encodeURIComponent(consultationId)}`}>{t("Open account in checkout")}</Link></section>
}

export function CheckoutPage() {
  const [params] = useSearchParams()
  return <CheckoutWorkspace key={params.toString()} />
}

function CheckoutWorkspace() {
  const { t } = useTranslation()
  const { currentUser } = useAuthentication()
  const [searchParams] = useSearchParams()
  const consultationId = searchParams.get('consultationId')
  const accountId = searchParams.get('accountId')
  const [patients, setPatients] = useState<Patient[]>([])
  const [accounts, setAccounts] = useState<BillingAccount[]>([])
  const [selectedAccount, setSelectedAccount] = useState<BillingAccount | null>(null)
  const [patientId, setPatientId] = useState(searchParams.get('patientId') ?? '')
  const [accountQuery, setAccountQuery] = useState('')
  const [showHistory, setShowHistory] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const accountCreateLock = useRef(false)

  const load = useCallback(() => Promise.all([
    getJson<Patient[]>('/api/patients'), commerceApi.listAccounts(),
    consultationId ? commerceApi.getConsultationAccount(consultationId) : accountId ? commerceApi.getAccount(accountId) : null,
  ]).then(([patientData, accountData, linkedAccount]) => {
    setPatients(patientData)
    setAccounts(accountData)
    if (linkedAccount) {
      setAccounts(current => [linkedAccount, ...current.filter(item => item.id !== linkedAccount.id)])
      setSelectedAccount(linkedAccount)
      setShowHistory(linkedAccount.status === 'Closed' || linkedAccount.status === 'Voided')
    } else {
      setSelectedAccount(current => current ? accountData.find(account => account.id === current.id) ?? null : null)
    }
  }), [consultationId, accountId])

  useEffect(() => {
    void load().catch((failure: unknown) => setError(failure instanceof Error ? failure.message : 'Checkout data could not be loaded.'))
      .finally(() => setLoading(false))
  }, [load])

  const matches = accounts.filter(account => (!patientId || account.patientId === patientId) &&
    [accountPatientLabel(account), account.id].some(text => text.toLowerCase().includes(accountQuery.trim().toLowerCase())))
  const { pendingAccounts, awaitingDelivery, historyAccounts } = checkoutQueues(matches)
  const selectedPatientMissing = !!patientId && !patients.some(patient => patient.id === patientId)
  const selectedId = selectedAccount?.id
  const detail = useRef<HTMLElement>(null)
  useEffect(() => {
    if (selectedId && window.matchMedia('(max-width: 1200px)').matches) detail.current?.scrollIntoView({ block: 'start' })
  }, [selectedId])

  async function startAccount() {
    if (accountCreateLock.current) return
    accountCreateLock.current = true
    setBusy(true)
    setError('')
    try {
      const created = await commerceApi.createAccount({ patientId: patientId || null })
      setAccounts(current => [created, ...current])
      setSelectedAccount(created)
      setAccountQuery('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'A new checkout account could not be created.')
    } finally {
      accountCreateLock.current = false
      setBusy(false)
    }
  }

  function updateAccount(updated: BillingAccount) {
    setSelectedAccount(current => current?.id === updated.id ? updated : current)
    setAccounts(current => [updated, ...current.filter(account => account.id !== updated.id)])
  }

  async function refreshAccounts() {
    setLoading(true)
    try {
      await load()
      setError('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Accounts could not be refreshed.')
    } finally {
      setLoading(false)
    }
  }

  return <>
    <header className="page-header"><div><p className="eyebrow">{t("Commercial")}</p><h1>{t("Checkout")}</h1><p className="commerce-subtitle">{t("Keep accounts open as needed, accept partial or split payments, and fulfill stock separately.")}</p></div><ShoppingBag size={26} /></header>
    {canManageCommerce(currentUser) && <SalesSummary key={`${accounts[0]?.id}:${accounts[0]?.version}`} />}
    {error && <div className="notice error" role="alert">{t(error)}<button className="secondary-action refresh-commerce" type="button" disabled={busy || loading} onClick={() => void refreshAccounts()}>{t("Refresh accounts")}</button></div>}
    <section className="checkout-layout">
      <div className="checkout-account-list">
        <section className="panel">
          <div className="panel-heading"><div><p className="eyebrow">{t("Start checkout")}</p><h2>{t("New account")}</h2></div><ReceiptText size={22} /></div>
          <label className="commerce-field">{t("Patient (optional)")}<select disabled={busy || loading} value={patientId} onChange={event => {
            setPatientId(event.target.value); setSelectedAccount(null); setAccountQuery('')
          }}><option value="">{t("Walk-in account")}</option>{selectedPatientMissing && <option value={patientId} disabled>{t("Select a patient")}</option>}{patients.map(patient => <option key={patient.id} value={patient.id}>{patient.name} · {patient.guardianName}</option>)}</select></label>
          {patientId && pendingAccounts.length > 0 && <p>{t("Review pending accounts below before creating another.")}</p>}
          <button className="primary-action" type="button" disabled={busy || loading || !!error || selectedPatientMissing} onClick={() => void startAccount()}><ReceiptText size={17} />{t("Create account")}</button>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><p className="eyebrow">{t("Unsettled")}</p><h2>{t("Pending accounts")}</h2></div><CircleDollarSign size={22} /></div>
          {!patientId && <label className="commerce-field">{t("Find by patient or account ID")}<input type="search" value={accountQuery} onChange={event => { setAccountQuery(event.target.value); setSelectedAccount(null) }} /></label>}
          {loading ? <p className="loading-state">{t("Loading accounts...")}</p> : pendingAccounts.length === 0 ? <p className="empty-state">{t("There are no pending accounts.")}</p> : <div className="account-list">{pendingAccounts.map(account => <AccountListItem key={account.id} account={account} selected={selectedAccount?.id === account.id} onSelect={() => setSelectedAccount(account)} />)}</div>}
        </section>
        {awaitingDelivery.length > 0 && <section className="panel awaiting-delivery">
          <h2>{t("Pending delivery")}</h2><p>{t("These accounts are closed but products have not been dispensed. Check refunds before handover.")}</p>
          <div className="account-list">{awaitingDelivery.map(account => <AccountListItem key={account.id} account={account} selected={selectedAccount?.id === account.id} onSelect={() => setSelectedAccount(account)} />)}</div>
        </section>}
        <section className="panel">
          <button className="history-toggle" type="button" aria-expanded={showHistory} onClick={() => setShowHistory(value => !value)}><span><p className="eyebrow">{t("Records")}</p><strong>{t("Checkout history (")}{historyAccounts.length})</strong></span><ArrowRight size={17} className={showHistory ? 'rotated' : ''} /></button>
          {showHistory && (historyAccounts.length ? <div className="account-list">{historyAccounts.map(account => <AccountListItem key={account.id} account={account} selected={selectedAccount?.id === account.id} onSelect={() => setSelectedAccount(account)} />)}</div> : <p className="empty-state">{t("No completed or cancelled accounts yet.")}</p>)}
        </section>
      </div>
      <section className="panel checkout-detail" ref={detail}>
        {selectedAccount
          ? <AccountWorkspace key={selectedAccount.id} account={selectedAccount} setAccount={updateAccount} showPayments />
          : <div className="checkout-empty"><ReceiptText size={36} /><h2>{t("Choose an account")}</h2><p>{t("Create a new account or select a pending account to add items, take payment, or fulfill products.")}</p></div>}
      </section>
    </section>
  </>
}

function AccountListItem({ account, selected, onSelect }: { account: BillingAccount; selected: boolean; onSelect: () => void }) {
  const { t } = useTranslation()
  return <button className={`account-list-item${selected ? ' selected' : ''}`} type="button" onClick={onSelect}>
    <span><strong>{accountPatientLabel(account)}</strong><small>#{account.id.slice(0, 8)} · {timeFormat.format(new Date(account.updatedAt))} · {t('{{count}} lines', { count: account.lines.length })}</small></span>
    <span className="account-list-balance"><strong>{formatMoney(account.status === 'Closed' || account.status === 'Voided' ? account.amountPaid : account.balanceDue, account.currency)}</strong><small>{t(account.status)}</small></span>
  </button>
}

function accountPatientLabel(account: BillingAccount) {
  return account.patientName ?? (account.patientId ? i18n.t('Linked patient ({{id}})', { id: account.patientId }) : i18n.t('Walk-in account'))
}

function AccountWorkspace({ account, setAccount, disabled = false, showPayments }: {
  account: BillingAccount
  setAccount: (account: BillingAccount) => void
  disabled?: boolean
  showPayments: boolean
}) {
  const { t } = useTranslation()
  const showSuccess = useSuccessBanner()
  const { currentUser } = useAuthentication()
  const canOverridePrice = canManageCommerce(currentUser)
  const canVoidAccount = canManageCommerce(currentUser) || currentUser?.role === 'Veterinarian'
  const canRefund = canOverridePrice && showPayments && !disabled && (account.status === 'Closed' || account.status === 'Voided') && account.amountPaid > 0
  const currency = { format: (value: number) => formatMoney(value, account.currency) }
  const [catalog, setCatalog] = useState<CatalogItem[]>([])
  const [catalogLoaded, setCatalogLoaded] = useState(false)
  const [catalogQuery, setCatalogQuery] = useState('')
  const [selectedItemId, setSelectedItemId] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [paymentAmount, setPaymentAmount] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('Cash')
  const [cashReceived, setCashReceived] = useState('')
  const [reference, setReference] = useState('')
  const [overrideLineId, setOverrideLineId] = useState('')
  const [overridePrice, setOverridePrice] = useState('')
  const [overrideReason, setOverrideReason] = useState('')
  const [voidReason, setVoidReason] = useState('')
  const [receipt, setReceipt] = useState<AccountReceipt | null>(null)
  const pendingStorageKey = `easyvet.payment.pending.${currentUser?.clinicId}.${account.id}`
  const [initial] = useState(() => restorePending(pendingStorageKey, parsePendingPayment,
    'A payment or refund is awaiting confirmation. Retry the same operation before recording another.'))
  const [error, setError] = useState(initial.error)
  const [needsRefresh, setNeedsRefresh] = useState(!!initial.error)
  const [busy, setBusy] = useState(false)
  const [pendingPayment, setPendingPayment] = useState<PendingPayment | null>(initial.operation)
  const mutationLock = useRef(false)

  useEffect(() => {
    void Promise.all([commerceApi.listCatalog('Product'), commerceApi.listCatalog('Service')])
      .then(([products, services]) => {
        setCatalog([...products, ...services].filter(item => !item.isArchived))
        setCatalogLoaded(true)
      })
      .catch((failure: unknown) => { setError(failure instanceof Error ? failure.message : 'The catalog could not be loaded.'); setNeedsRefresh(true) })
  }, [])

  const matchingCatalog = catalog.filter(item => matchesCatalog(item, catalogQuery))
  const selectedItem = matchingCatalog.find(item => item.id === selectedItemId)

  async function mutate(operation: () => Promise<BillingAccount>, receiptFor?: (updated: BillingAccount) => AccountReceipt) {
    if (mutationLock.current || needsRefresh || pendingPayment || disabled) return false
    mutationLock.current = true
    setBusy(true)
    setError('')
    setReceipt(null)
    try {
      const updated = preserveAccountPatientContext(account, await operation())
      setAccount(updated)
      setReceipt(receiptFor?.(updated) ?? null)
      setNeedsRefresh(false)
      return true
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The account could not be updated.')
      setNeedsRefresh(true)
      return false
    } finally {
      mutationLock.current = false
      setBusy(false)
    }
  }

  async function addLine(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedItem) {
      setError('Select a catalog item before adding a charge.')
      return
    }
    await addCatalogItem(selectedItem)
  }

  async function addCatalogItem(item: CatalogItem) {
    const count = Number(quantity)
    if (!validQuantity(count) || count < 0.001) {
      setError('Select a catalog item and enter a positive quantity with at most three decimal places.')
      return
    }
    const alreadyAdded = outstandingProductQuantity(account.lines, item.id)
    if (item.type === 'Product' && item.trackStock && sumQuantities(alreadyAdded, count) > item.stockOnHand) {
      setError(t("Only {{value0}} {{value1}} available. No stock has been reserved yet.", { value0: item.stockOnHand, value1: item.name }))
      return
    }
    if (await mutate(() => commerceApi.addAccountLine(account, item, count))) {
      setCatalogQuery(''); setSelectedItemId(''); setQuantity('1')
      showSuccess(t('Charge added.'))
    }
  }

  async function updateLine(lineId: string, count: number) {
    const line = account.lines.find(item => item.id === lineId)
    if (!line) return
    if (line.fulfilledQuantity > 0) {
      setError('Fulfilled charge lines are immutable. Add a new charge line for additional products.')
      return
    }
    if (count < 0.001) {
      await mutate(() => commerceApi.removeAccountLine(account, lineId))
      return
    }
    const catalogItem = catalog.find(item => item.id === line.catalogItemId)
    const otherQuantity = outstandingProductQuantity(account.lines, line.catalogItemId, lineId)
    if (line.itemType === 'Product' && catalogItem?.trackStock && sumQuantities(otherQuantity, count) > catalogItem.stockOnHand) {
      setError(t("Only {{value0}} {{value1}} available.", { value0: catalogItem.stockOnHand, value1: catalogItem.name }))
      return
    }
    await mutate(() => commerceApi.updateAccountLine(account, lineId, count))
  }

  async function takePayment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || needsRefresh || pendingPayment || disabled) return
    const amount = Number(paymentAmount)
    const received = method === 'Cash' ? Number(cashReceived) : null
    if (!validCurrencyAmount(amount) || amount <= 0 || amount > account.balanceDue) {
      setError('Payment amount must have at most two decimal places, be greater than zero, and be no more than the current balance.')
      return
    }
    if (method === 'Cash' && (received === null || !validCurrencyAmount(received) || received < amount)) {
      setError('Cash received must be at least the payment amount.')
      return
    }
    await recordPayment({ amount, method, idempotencyKey: crypto.randomUUID(), expectedVersion: account.version, note: method === 'Cash' ? '' : reference.trim(), cashReceived: received })
  }

  async function refund(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canRefund || busy || needsRefresh || pendingPayment) return
    const fields = new FormData(event.currentTarget)
    const amount = Number(fields.get('amount'))
    const method = paymentMethods.find(item => item.value === fields.get('method'))?.value
    const note = String(fields.get('reason')).trim()
    if (!method || !note || !validCurrencyAmount(amount) || amount <= 0 || amount > account.amountPaid) {
      setError('Enter a reason and an amount no greater than the net paid.')
      return
    }
    if (!window.confirm(t("Record a refund of {{amount}}? This does not transfer money or return stock.", { amount: currency.format(amount) }))) return
    await recordPayment({ kind: 'Refund', amount, method, note, cashReceived: null, idempotencyKey: crypto.randomUUID(), expectedVersion: account.version })
  }

  async function recordPayment(input: PendingPayment) {
    const refunding = input.kind === 'Refund'
    if (mutationLock.current || disabled || (refunding && !canOverridePrice)) return
    const replay = pendingPayment !== null
    mutationLock.current = true
    setPendingPayment(input)
    setBusy(true)
    setError('')
    setReceipt(null)
    try {
      sessionStorage.setItem(pendingStorageKey, JSON.stringify(input))
      const result = refunding ? await commerceApi.refundAccount(account, input) : await commerceApi.payAccount(account, input)
      const updated = preserveAccountPatientContext(account, result)
      setAccount(updated)
      const payment = confirmedPayment(updated.payments, input)
      sessionStorage.removeItem(pendingStorageKey)
      setPendingPayment(null)
      setReceipt({ account: updated, payment })
      setNeedsRefresh(false)
      setPaymentAmount('')
      setCashReceived('')
      setReference('')
      showSuccess(refunding ? t('Refund recorded.') : t('Payment recorded.'))
    } catch (failure) {
      const uncertain = replay || !(failure instanceof CommerceError) || failure.status >= 500 || failure.status === 408
      if (!uncertain) {
        try {
          sessionStorage.removeItem(pendingStorageKey)
          setPendingPayment(null)
        } catch (storageFailure) {
          setNeedsRefresh(true)
          setError(t("Pending payment storage could not be cleared. Reconcile the payment before proceeding: {{value0}}", { value0: t(storageFailure instanceof Error ? storageFailure.message : 'Storage unavailable.') }))
          return
        }
      }
      setError(t("{{value0}}{{value1}}", { value0: t(failure instanceof Error ? failure.message : 'The payment could not be confirmed.'), value1: uncertain ? t(' Retry the same operation to safely confirm the result.') : '' }))
      setNeedsRefresh(true)
    } finally {
      mutationLock.current = false
      setBusy(false)
    }
  }

  async function openAccount() {
    await mutate(() => commerceApi.openAccount(account))
  }

  async function discardAccount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canVoidAccount || !['Draft', 'Open'].includes(account.status)) return
    if (!voidReason.trim() || voidReason.trim().length > 500) {
      setError('A void reason of at most 500 characters is required.')
      return
    }
    if (!window.confirm(t("Discard this account? Its history and payments will be retained. No refund or stock return will be recorded."))) return
    if (await mutate(() => commerceApi.voidAccount(account, voidReason.trim()))) showSuccess(t('Account discarded.'))
  }

  async function overrideLinePrice(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const line = account.lines.find(item => item.id === overrideLineId)
    const price = Number(overridePrice)
    if (!canOverridePrice || !line || line.fulfilledQuantity > 0 || !overridePrice.trim() || !validCurrencyAmount(price) || !overrideReason.trim()) {
      setError('Select a charge line, enter a non-negative price with at most two decimal places, and provide an override reason.')
      return
    }
    const saved = await mutate(() => commerceApi.updateAccountLine(account, line.id, line.quantity, { unitPrice: price, priceOverrideReason: overrideReason.trim() }))
    if (saved) {
      setOverrideLineId('')
      setOverridePrice('')
      setOverrideReason('')
      showSuccess(t('Price updated.'))
    }
  }

  async function refreshAccount() {
    setBusy(true)
    try {
      const [response, products, services] = await Promise.all([commerceApi.getAccount(account.id), commerceApi.listCatalog('Product'), commerceApi.listCatalog('Service')])
      const latest = preserveAccountPatientContext(account, response)
      setAccount(latest)
      setCatalog([...products, ...services].filter(item => !item.isArchived))
      setCatalogLoaded(true)
      setReceipt(null)
      const unresolved = sessionStorage.getItem(pendingStorageKey) !== null
      setNeedsRefresh(unresolved)
      setError(unresolved ? 'A payment or refund is awaiting confirmation. Retry the same operation before recording another.' : '')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The account could not be refreshed.')
    } finally {
      setBusy(false)
    }
  }

  async function fulfill() {
    if (!canFulfillAccount(account)) {
      setError('This account has no product quantities available for fulfillment.')
      return
    }
    if (!window.confirm(t("Fulfill all currently unfulfilled products? This reduces stock now and locks those lines. A draft account remains editable for new charges; payment is separate."))) return
    const saved = await mutate(() => commerceApi.fulfillAccount(account), updated => ({ account: updated, payment: null }))
    if (saved) {
      setOverrideLineId('')
      setOverridePrice('')
      setOverrideReason('')
      try {
        const [products, services] = await Promise.all([commerceApi.listCatalog('Product'), commerceApi.listCatalog('Service')])
        setCatalog([...products, ...services].filter(item => !item.isArchived))
      } catch (failure) {
        setError(t("Fulfillment was recorded, but catalog stock could not be refreshed: {{value0}}", { value0: t(failure instanceof Error ? failure.message : 'Catalog unavailable.') }))
        setNeedsRefresh(true)
      }
    }
  }

  return <>
    <div className="account-heading"><div><p className="eyebrow">{account.consultationId ? t("Consultation account") : t("Checkout account")}</p><h2>{accountPatientLabel(account)}</h2><p>{account.consultationId ? t("Charges are linked to the consultation and its patient.") : account.patientId ? t("Linked to the selected patient.") : t("No patient linked.")}</p></div><span className={`account-status status-${account.status.toLowerCase()}`}>{t(account.status)}</span></div>
    {error && <div className="notice error" role="alert">{t(error)}{needsRefresh && <button className="secondary-action refresh-commerce" type="button" disabled={busy} onClick={() => void refreshAccount()}>{t("Refresh account")}</button>}</div>}
    {pendingPayment && <div className="notice" role="status">{pendingPayment.kind === 'Refund' ? t("Unconfirmed refund:") : t("Unconfirmed payment:")} {t(pendingPayment.method)} · {currency.format(pendingPayment.amount)}<button className="secondary-action refresh-commerce" type="button" disabled={busy || disabled || (pendingPayment.kind === 'Refund' && !canOverridePrice)} onClick={() => void recordPayment(pendingPayment)}>{pendingPayment.kind === 'Refund' ? t("Retry the same refund") : t("Retry the same payment")}</button></div>}
    {receipt && <div className="notice commerce-receipt-ready" role="status"><span>{receipt.payment ? `${t(receipt.payment.kind)}: ${currency.format(receipt.payment.amount)}` : t("Fulfillment recorded.")}</span><button className="secondary-action" type="button" onClick={() => printReceipt(receipt)}><Printer size={16} />{t("Print receipt")}</button></div>}
    {account.status === 'Draft' && !disabled && <form className="add-charge-form" onSubmit={event => void addLine(event)}>
      <small className="sku-help">{t("Scan or type an exact SKU and press Enter to add it. Otherwise choose an item below.")}</small>
      <label className="commerce-field">{t("Search catalog")}<input type="search" readOnly={busy} value={catalogQuery} onChange={event => {
        setCatalogQuery(event.target.value); setSelectedItemId(exactSku(catalog, event.target.value)?.id ?? '')
      }} placeholder={t("Name, category, or SKU")} /></label>
      <label className="commerce-field">{t("Add product or service")}<select value={selectedItemId} disabled={busy} onChange={event => setSelectedItemId(event.target.value)}><option value="">{t("Choose from catalog")}</option>{matchingCatalog.map(item => <option key={item.id} value={item.id}>{item.isFavorite ? '★ ' : ''}{item.name} · {t(item.type)}{item.sku ? ` · ${item.sku}` : ''}{item.trackStock ? ` · ${item.stockOnHand} ${item.unit} ${t("in stock")}` : ''} · {currency.format(item.unitPrice)}</option>)}</select></label>
      <label className="commerce-field quantity-field">{t("Quantity")}<input type="number" min="0.001" step="0.001" value={quantity} onChange={event => setQuantity(event.target.value)} /></label>
      <button className="primary-action" type="submit" disabled={busy || needsRefresh || !selectedItem}><ShoppingBag size={16} />{t("Add line")}</button>
    </form>}
    {account.status === 'Draft' && !disabled && catalogLoaded && matchingCatalog.length === 0 && <div className="catalog-prerequisite" role="status">
      <p>{catalog.length === 0 ? t("No products or services are available in the catalog.") : t("No catalog items match this search.")}</p>
      {catalog.length === 0 && (canOverridePrice
        ? <Link className="secondary-action" to="/catalog">{t("Open catalog")}</Link>
        : <p>{t("Ask a clinic administrator to add catalog items before checkout.")}</p>)}
    </div>}
    {account.status === 'Draft' && !disabled && catalog.some(item => item.isFavorite) && <section className="favorite-quick-add" aria-label={t("Favorite catalog quick-add")}>
      <h3>{t("Favorite quick-add")}</h3><p>{t("Uses the quantity above (default 1). Click a favorite to add it immediately.")}</p>
      <div>{catalog.filter(item => item.isFavorite).map(item => <button className="secondary-action" type="button" key={item.id} disabled={busy || needsRefresh || !!pendingPayment} onClick={() => void addCatalogItem(item)}><Plus size={16} />{item.name} · {currency.format(item.unitPrice)}</button>)}</div>
    </section>}
    <div className="account-lines">
      {account.lines.map(line => <div className="account-line" key={line.id}>
        <div className="commerce-item-info"><strong>{line.name}</strong><small>{t(line.itemType)} · {currency.format(line.unitPrice)} / {line.unit}</small>
          {line.itemType === 'Product' && account.status !== 'Voided' && <small>{line.fulfilledQuantity === line.quantity ? t("Dispensed") : t("Pending delivery")}</small>}
          {line.priceOverrideReason && <small>{t("Price override:")} {line.priceOverrideReason}</small>}</div>
        {account.status === 'Draft' && !disabled && line.fulfilledQuantity === 0 ? <div className="quantity-stepper">
          <button type="button" aria-label={t("Remove one {{value0}}", { value0: line.name })} disabled={busy || needsRefresh} onClick={() => void updateLine(line.id, sumQuantities(line.quantity, -1))}>−</button>
          <strong>{line.quantity}</strong>
          <button type="button" aria-label={t("Add one {{value0}}", { value0: line.name })} disabled={busy || needsRefresh} onClick={() => void updateLine(line.id, sumQuantities(line.quantity, 1))}>+</button>
          {line.quantity > 1 && <button type="button" aria-label={t("Remove {{value0}}", { value0: line.name })} disabled={busy || needsRefresh} onClick={() => void updateLine(line.id, 0)}><Trash2 size={15} /></button>}
        </div> : <span>{t("Qty")} {line.quantity}</span>}
        <strong>{currency.format(line.lineTotal)}</strong>
      </div>)}
      {!account.lines.length && <p className="empty-state">{disabled ? t("No charges were recorded for this consultation.") : t("Add a product or service to this account.")}</p>}
    </div>
    {account.status === 'Draft' && !disabled && canOverridePrice && account.lines.some(line => line.fulfilledQuantity === 0) && <details className="account-options">
      <summary>{t("Administrator price override")}</summary>
      <form className="commerce-form price-override-form" onSubmit={event => void overrideLinePrice(event)}>
      <fieldset className="payment-fields commerce-fields" disabled={busy || needsRefresh || !!pendingPayment}>
        <label>{t("Charge line")}<select required value={overrideLineId} onChange={event => { const line = account.lines.find(item => item.id === event.target.value); setOverrideLineId(event.target.value); setOverridePrice(line ? String(line.unitPrice) : ''); setOverrideReason('') }}><option value="">{t("Select a line")}</option>{account.lines.filter(line => line.fulfilledQuantity === 0).map(line => <option key={line.id} value={line.id}>{line.name} · {currency.format(line.unitPrice)}</option>)}</select></label>
        <label>{t("Unit price")}<input type="number" min="0" step="0.01" required value={overridePrice} onChange={event => setOverridePrice(event.target.value)} /></label>
        <label>{t("Required reason")}<input required maxLength={500} value={overrideReason} onChange={event => setOverrideReason(event.target.value)} /></label>
      </fieldset>
      <button className="secondary-action" type="submit" disabled={busy || needsRefresh || !overrideLineId}>{t("Save price override")}</button>
      </form>
    </details>}
    <div className="account-totals"><div><span>{t("Total")}</span><strong>{currency.format(account.total)}</strong></div><div><span>{t("Paid")}</span><strong>{currency.format(account.amountPaid)}</strong></div><div className="balance-total"><span>{t("Balance due")}</span><strong>{currency.format(account.balanceDue)}</strong></div></div>
    {showPayments && account.payments.length > 0 && <section className="payment-history"><h3>{t("Payments")}</h3>{account.payments.map(payment => <PaymentRow key={payment.id} payment={payment} currencyCode={account.currency} onPrint={() => printReceipt({ account, payment })} />)}</section>}
    {canRefund && <details className="refund-panel" key={account.version}>
      <summary>{t("Record a refund")}</summary>
      <form className="commerce-form" onSubmit={event => void refund(event)}>
        <p>{t("Record money already returned. This does not restock products or reverse a bank transaction.")}</p>
        <fieldset className="commerce-fields" disabled={busy || needsRefresh || !!pendingPayment}>
          <label>{t("Refund amount")}<input type="number" name="amount" min="0.01" max={account.amountPaid} step="0.01" required /></label>
          <label>{t("Method")}<select name="method">{paymentMethods.map(item => <option key={item.value} value={item.value}>{t(item.label)}</option>)}</select></label>
          <label>{t("Reason")}<input name="reason" maxLength={120} required /></label>
          <button className="secondary-action" type="submit">{t("Confirm refund")}</button>
        </fieldset>
      </form>
    </details>}
    {showPayments && !disabled && account.lines.length > 0 && (account.status === 'Draft' || (account.status === 'Open' && account.total === 0)) &&
      <div className="fulfillment-panel"><div><strong>{account.total ? t("Ready to accept payment?") : t("No charge")}</strong><small>{account.total ? t("Open this account to finalize its current line items. Changes to lines are locked afterward.") : t("Closing locks these lines without recording a payment.")}</small></div><button className="secondary-action" type="button" disabled={busy || needsRefresh} onClick={() => void openAccount()}><Check size={16} />{account.total ? t("Open account") : t("Close without payment")}</button></div>}
    {showPayments && account.status === 'Open' && account.balanceDue > 0 && !disabled && <>
      <form className="payment-form" onSubmit={event => void takePayment(event)}>
        <h3>{t("Record a payment")}</h3>
        <fieldset className="payment-fields commerce-fields" disabled={busy || needsRefresh || !!pendingPayment}>
          <button className="secondary-action" type="button" onClick={() => {
            setPaymentAmount(account.balanceDue.toFixed(2))
            if (method === 'Cash') setCashReceived(account.balanceDue.toFixed(2))
          }}>{t(method === 'Cash' ? "Exact cash" : "Full balance")} · {currency.format(account.balanceDue)}</button>
          <label className="commerce-field">{t("Amount")}<input type="number" inputMode="decimal" min="0.01" max={account.balanceDue} step="0.01" required value={paymentAmount} onChange={event => setPaymentAmount(event.target.value)} /></label>
          <label className="commerce-field">{t("Method")}<select value={method} onChange={event => setMethod(event.target.value as PaymentMethod)}>{paymentMethods.map(option => <option key={option.value} value={option.value}>{t(option.label)}</option>)}</select></label>
          {method === 'Cash' && <label className="commerce-field">{t("Cash received")}<input type="number" inputMode="decimal" min={paymentAmount || '0.01'} step="0.01" required value={cashReceived} onChange={event => setCashReceived(event.target.value)} /></label>}
          {method !== 'Cash' && <label className="commerce-field">{t("Reference (optional)")}<input maxLength={120} value={reference} onChange={event => setReference(event.target.value)} /></label>}
        </fieldset>
        <button className="primary-action" type="submit" disabled={busy || needsRefresh || account.balanceDue <= 0}><CircleDollarSign size={17} />{t("Record payment")}</button>
        {method === 'Cash' && Number(cashReceived) >= Number(paymentAmount) && Number(paymentAmount) > 0 && <p className="cash-change">{t("Change due:")} <strong>{currency.format(Number(cashReceived) - Number(paymentAmount))}</strong></p>}
      </form>
    </>}
    {canFulfillAccount(account) && !disabled && <div className="fulfillment-panel"><div><strong>{t("Administer or dispense products now.")}</strong><small>{t("Explicit fulfillment reduces stock independently of payment and locks fulfilled lines. Draft accounts stay open for additional charges; newly added products can be fulfilled later.")}</small></div><button className="secondary-action" type="button" disabled={busy || needsRefresh || !!pendingPayment} onClick={() => void fulfill()}><Check size={16} />{t("Fulfill current products")}</button></div>}
    {account.status === 'Closed' && <p className="notice">{account.paymentStatus === 'NoCharge' ? t("No charge") :
      account.paymentStatus === 'Paid' ? (canFulfillAccount(account) ? t("Paid") : t("Account paid and fulfilled.")) : t(account.paymentStatus)}</p>}
    {canVoidAccount && !disabled && (account.status === 'Draft' || account.status === 'Open') && <details className="account-options">
      <summary>{t("Account cancellation")}</summary>
      <form className="commerce-form" onSubmit={event => void discardAccount(event)}>
      <p>{t("The account stays in history. Existing payments and supplied products are retained; refunds and stock returns must be handled separately.")}</p>
      <fieldset className="commerce-fields" disabled={busy || needsRefresh || !!pendingPayment}>
        <label>{t("Required reason")}<input required maxLength={500} value={voidReason} onChange={event => setVoidReason(event.target.value)} /></label>
      </fieldset>
      <button className="secondary-action" type="submit" disabled={busy || needsRefresh || !!pendingPayment}>{t("Discard account")}</button>
      </form>
    </details>}
    {account.status === 'Voided' && <p className="notice">{t("Account discarded.")}{account.voidReason && <> {account.voidReason}</>}</p>}
    {account.consultationId && <Link className="account-consultation-link" to={`/consultations/${account.consultationId}`}>{t("Return to consultation")}</Link>}
  </>
}

function PaymentRow({ payment, currencyCode, onPrint }: { payment: BillingPayment; currencyCode: string; onPrint: () => void }) {
  const { t } = useTranslation()
  const money = (value: number) => formatMoney(value, currencyCode)
  return <div className="payment-row"><span><strong>{t(payment.kind)} · {t(payment.method)}</strong>
    <small>{timeFormat.format(new Date(payment.createdAt))}{payment.note ? ` · ${payment.note}` : ''}</small>
    {payment.cashReceived !== null && <small>{t("Cash received:")} {money(payment.cashReceived)}{payment.changeGiven !== null ? ` · ${t('Change:')} ${money(payment.changeGiven)}` : ''}</small>}</span>
    <span className="payment-amount"><strong>{money(payment.kind === 'Refund' ? -payment.amount : payment.amount)}</strong>
      <button className="icon-button" type="button" onClick={onPrint} aria-label={t("Print receipt for {{value0}} {{value1}} on {{value2}}", { value0: t(payment.method), value1: money(payment.amount), value2: timeFormat.format(new Date(payment.createdAt)) })}><Printer size={16} /></button>
    </span></div>
}

export { ConsultationCharges as ConsultationChargesComponent }
