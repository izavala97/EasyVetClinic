import { formatDateTime } from '../format'
import { useTranslation } from '../useTranslation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowDownToLine, ClipboardList, Package, Plus, RefreshCw, Search } from 'lucide-react'
import { canManageCommerce } from '../roles'
import { useAuthentication } from '../auth'
import { CommerceError, commerceApi, type CatalogItem, type InventoryAdjustment, type InventoryTransaction } from '../commerce'
import { matchesCatalog, parsePendingAdjustment, restorePending, stockMovement, validQuantity, type StockOperation } from '../commerceOperations'
import { useSuccessBanner } from '../successBanner'
import '../commerce.css'

const timestamp = { format: formatDateTime }

export function InventoryPage() {
  const { t } = useTranslation()
  const showSuccess = useSuccessBanner()

  const { currentUser } = useAuthentication()
  const canAdjust = canManageCommerce(currentUser)
  const [search] = useSearchParams()
  const [items, setItems] = useState<CatalogItem[]>([])
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'low' | 'empty'>(search.get('stock') === 'low' ? 'low' : 'all')
  const [history, setHistory] = useState<InventoryTransaction[]>([])
  const pendingStorageKey = `easyvet.inventory.pending.${currentUser?.clinicId}`
  const [initial] = useState(() => restorePending(pendingStorageKey, parsePendingAdjustment,
    'A stock movement is awaiting confirmation. Retry the same movement to safely resolve its result.'))
  const [productId, setProductId] = useState(initial.operation?.productId ?? '')
  const [quantity, setQuantity] = useState(String(initial.operation?.quantityChange ?? ''))
  const [reason, setReason] = useState(initial.operation?.reason ?? '')
  const [operation, setOperation] = useState<StockOperation>(initial.operation?.movementType === 'Adjustment' || (initial.operation?.quantityChange ?? 0) < 0 ? 'adjust' : 'receive')
  const [error, setError] = useState(initial.error)
  const [notice, setNotice] = useState('')
  const [reviewRequired, setReviewRequired] = useState(!!initial.error)
  const [pendingAdjustment, setPendingAdjustment] = useState<InventoryAdjustment | null>(initial.operation)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const mutationLock = useRef(false)
  const amountInput = useRef<HTMLInputElement>(null)
  const trackedItems = items.filter(item => item.trackStock)
  const lowStock = trackedItems.filter(item => item.stockOnHand <= item.lowStockThreshold)
  const empty = lowStock.filter(item => item.stockOnHand === 0)
  const visible = (filter === 'all' ? trackedItems : filter === 'low' ? lowStock : empty).filter(item => matchesCatalog(item, query))
  const product = trackedItems.find(item => item.id === productId)
  const movement = stockMovement(operation, quantity, product)

  const load = useCallback(() => Promise.all([
    commerceApi.getInventory(),
    commerceApi.getInventoryHistory(),
  ]).then(([inventory, transactions]) => {
    setItems(inventory)
    setHistory(transactions)
    const tracked = inventory.filter(item => item.trackStock)
    setProductId(current => tracked.some(item => item.id === current) ? current : tracked.length === 1 ? tracked[0].id : '')
  }), [])

  useEffect(() => {
    void load().catch((failure: unknown) => setError(failure instanceof Error ? failure.message : 'Inventory could not be loaded.'))
      .finally(() => setLoading(false))
  }, [load])

  async function recordAdjustment(input: InventoryAdjustment) {
    if (mutationLock.current) return
    const replay = pendingAdjustment !== null
    mutationLock.current = true
    setPendingAdjustment(input)
    setBusy(true)
    setError('')
    setNotice('')
    let saved = false
    try {
      sessionStorage.setItem(pendingStorageKey, JSON.stringify(input))
      await commerceApi.adjustStock(input)
      saved = true
      sessionStorage.removeItem(pendingStorageKey)
      setPendingAdjustment(null)
      setReviewRequired(false)
      showSuccess(t('Stock movement recorded.'))
      setQuantity('')
      setReason('')
      await load()
    } catch (failure) {
      const uncertain = !saved && (replay || !(failure instanceof CommerceError) || failure.status >= 500 || failure.status === 408)
      if (!uncertain) {
        try {
          sessionStorage.removeItem(pendingStorageKey)
          setPendingAdjustment(null)
        } catch (storageFailure) {
          setError(t("The stock movement result must be reconciled before proceeding. Pending operation storage could not be cleared: {{value0}}", { value0: t(storageFailure instanceof Error ? storageFailure.message : 'Storage unavailable.') }))
          setReviewRequired(true)
          return
        }
      }
      setError(t("{{value0}}{{value1}}", { value0: t(failure instanceof Error ? failure.message : 'The inventory change could not be saved.'), value1: uncertain ? ` ${t('The result is uncertain. Retry the same operation to confirm it without recording stock twice.')}` : saved ? ` ${t('The movement was saved, but the inventory view could not be refreshed.')}` : '' }))
      setReviewRequired(true)
    } finally {
      mutationLock.current = false
      setBusy(false)
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (mutationLock.current || reviewRequired || pendingAdjustment) return
    if (!product) {
      setError('Select an inventory product before continuing.')
      return
    }
    if (!movement || !validQuantity(movement.quantityChange) || movement.quantityChange === 0 ||
      (movement.movementType === 'Receive' && movement.quantityChange < 0)) {
      setError(operation === 'receive' ? 'Received quantity must be a positive amount with at most three decimal places.' : 'Adjustment must be a non-zero amount with at most three decimal places.')
      return
    }
    if (movement.balance < 0) {
      setError('This adjustment cannot make stock negative.')
      return
    }
    await recordAdjustment({
      productId, quantityChange: movement.quantityChange, reason: reason.trim(), idempotencyKey: crypto.randomUUID(),
      movementType: movement.movementType, expectedVersion: movement.expectedVersion,
    })
  }

  async function refreshAfterFailure() {
    setLoading(true)
    try {
      await load()
      const unresolved = sessionStorage.getItem(pendingStorageKey) !== null
      setError(unresolved ? 'A stock movement is awaiting confirmation. Retry the same movement before recording another.' : '')
      setNotice(reviewRequired ? 'Inventory and movement history refreshed. Review the latest movement before retrying.' : '')
      if (!unresolved) {
        setReviewRequired(false)
        if (operation === 'count') setQuantity('')
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Inventory could not be refreshed.')
    } finally {
      setLoading(false)
    }
  }

  return <>
    <header className="page-header"><div><p className="eyebrow">{t("Commercial")}</p><h1>{t("Inventory")}</h1><p className="commerce-subtitle">{t("Track stock, receive deliveries, and record adjustments.")}</p></div><Package size={26} /></header>
    {notice && <div className="notice" role="status">{t(notice)}</div>}
    {error && <div className="notice error" role="alert">{t(error)}{reviewRequired && <button className="secondary-action refresh-commerce" type="button" disabled={busy || loading} onClick={() => void refreshAfterFailure()}>{t("Refresh inventory and history")}</button>}</div>}
    {pendingAdjustment && <div className="notice" role="status">{t("Unconfirmed stock movement:")} {pendingAdjustment.quantityChange} {t("units ·")} {pendingAdjustment.reason}<button className="secondary-action refresh-commerce" type="button" disabled={busy || loading || !canAdjust} onClick={() => void recordAdjustment(pendingAdjustment)}>{t("Retry the same stock movement")}</button></div>}
    <section className="stock-filters" aria-label={t("Stock levels")}>
      <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>{t("Tracked products")}<strong>{trackedItems.length}</strong></button>
      <button type="button" aria-pressed={filter === 'low'} onClick={() => setFilter('low')}>{t("Low stock")}<strong>{lowStock.length}</strong></button>
      <button type="button" aria-pressed={filter === 'empty'} onClick={() => setFilter('empty')}>{t("Out of stock")}<strong>{empty.length}</strong></button>
    </section>
    <section className="inventory-layout">
      <form className="panel commerce-form" onSubmit={event => void submit(event)}>
        <div className="panel-heading"><div><p className="eyebrow">{t("Stock operations")}</p><h2>{t("Receive or adjust")}</h2></div><ArrowDownToLine size={22} /></div>
        {canAdjust && loading ? <p className="loading-state">{t("Loading inventory...")}</p> :
          canAdjust && trackedItems.length > 0 ? <fieldset className="commerce-fields" disabled={busy || !!pendingAdjustment}>
        <label>{t("Operation")}<select value={operation} onChange={event => { setOperation(event.target.value as StockOperation); setQuantity('') }}>
          <option value="receive">{t("Receive stock")}</option><option value="adjust">{t("Adjust stock")}</option><option value="count">{t("Physical count")}</option>
        </select></label>
        <label>{t("Product")}<select required value={productId} onChange={event => { setProductId(event.target.value); setQuantity(''); setReason('') }}><option value="">{t("Select a product")}</option>{trackedItems.map(item => <option key={item.id} value={item.id}>{item.name}{item.sku && ` · ${item.sku}`} · {item.stockOnHand} {item.unit}</option>)}</select></label>
        <label>{operation === 'receive' ? t("Quantity received") : operation === 'count' ? t("Quantity counted") : t("Adjustment (+/-)")}<input ref={amountInput} type="number" step="0.001" min={operation === 'receive' ? '0.001' : operation === 'count' ? '0' : undefined} required value={quantity} onChange={event => setQuantity(event.target.value)} placeholder={operation === 'adjust' ? t("e.g. 3 or -2") : t("e.g. 12")} /></label>
        {product && movement && <div className={`stock-preview${movement.balance < 0 ? ' error' : ''}`} role="status">
          <span>{t("Change")}: {movement.quantityChange > 0 ? '+' : ''}{movement.quantityChange} {product.unit}</span>
          <strong>{t("Stock after")}: {movement.balance} {product.unit}</strong>
          {movement.balance < 0 && <span>{t("This adjustment cannot make stock negative.")}</span>}
          {movement.quantityChange === 0 && <span>{t("No change to record.")}</span>}
        </div>}
        <label>{t("Reason")}<input required maxLength={250} value={reason} onChange={event => setReason(event.target.value)} placeholder={operation === 'receive' ? t("Supplier delivery, invoice, or reference") : t("Count correction or damaged stock")} /></label>
        <button className="primary-action" type="submit" disabled={busy || reviewRequired || !reason.trim() || !movement || movement.balance < 0 || movement.quantityChange === 0}><Plus size={17} />{busy ? t("Saving...") : operation === 'receive' ? t("Record received stock") : t("Save adjustment")}</button></fieldset> :
          canAdjust ? <div className="inventory-prerequisite">
            <p>{t("Add a product in Catalog and enable stock tracking before receiving or adjusting inventory.")}</p>
            <Link className="secondary-action" to="/catalog">{t("Open catalog")}</Link>
          </div> : <p className="empty-state">{t("Only clinic administrators can receive or adjust stock.")}</p>}
      </form>
      <section className="panel">
        <div className="panel-heading"><div><p className="eyebrow">{t("On hand")}</p><h2>{t("Stock levels")}</h2></div><button className="icon-button" type="button" disabled={busy || loading} onClick={() => void refreshAfterFailure()} aria-label={t("Refresh inventory")}><RefreshCw size={16} /></button></div>
        <label className="search-field"><Search size={16} /><input type="search" aria-label={t("Search inventory")} placeholder={t("Name, category, or SKU")} value={query} onChange={event => setQuery(event.target.value)} /></label>
        {loading ? <p className="loading-state">{t("Loading inventory...")}</p> : !visible.length ? <p className="empty-state">{trackedItems.length ? t("No products match this view.") : t("There are no tracked products in the catalog.")}</p> :
          <div className="commerce-list stock-list">{visible.map(item => <article className="commerce-list-row" key={item.id}>
            <div className="commerce-item-info"><strong>{item.name}</strong><span>{item.category || t("Uncategorized")}{item.sku && ` · ${item.sku}`}</span>
              <small>{t('threshold {{value0}}', { value0: item.lowStockThreshold })} {item.unit}</small></div>
            <div className="stock-count"><strong>{item.stockOnHand}</strong><small>{item.unit}</small>
              {item.stockOnHand <= item.lowStockThreshold && <b>{item.stockOnHand === 0 ? t("Out of stock") : t("Low stock")}</b>}</div>
            {canAdjust && <button type="button" className="secondary-action" disabled={busy || reviewRequired || !!pendingAdjustment}
              aria-label={t("Receive {{name}}", { name: item.name })} onClick={() => {
                setProductId(item.id); setOperation('receive'); setQuantity(''); setReason(''); amountInput.current?.focus()
              }}>{t("Receive")}</button>}
          </article>)}</div>}
      </section>
    </section>
    <section className="panel inventory-history">
      <div className="panel-heading"><div><p className="eyebrow">{t("Audit trail")}</p><h2>{t("Inventory history")}</h2></div><ClipboardList size={22} /></div>
      {loading ? <p className="loading-state">{t("Loading history...")}</p> : history.length === 0 ? <p className="empty-state">{t("No inventory movements have been recorded.")}</p> : <div className="commerce-table-wrap"><table className="commerce-table">
        <thead><tr><th>{t("Date")}</th><th>{t("Product")}</th><th>{t("Type")}</th><th>{t("Change")}</th><th>{t("Stock after")}</th><th>{t("Reason")}</th><th>{t("Account")}</th></tr></thead>
        <tbody>{history.map(entry => <tr key={entry.id}>
          <td>{timestamp.format(new Date(entry.createdAt))}</td><td>{entry.productName}{entry.sku ? ` · ${entry.sku}` : ''}</td><td>{t(entry.type)}</td>
          <td>{entry.quantityChange > 0 ? '+' : ''}{entry.quantityChange}</td><td>{entry.balanceAfter}</td>
          <td>{entry.type === 'Fulfillment' ? t("Dispensed") : entry.type === 'Initial' ? t("Initial stock") : entry.reason}</td>
          <td>{entry.billingAccountId ? <Link to={`/checkout?accountId=${encodeURIComponent(entry.billingAccountId)}`}>#{entry.billingAccountId.slice(0, 8)}</Link> : '—'}</td>
        </tr>)}</tbody></table></div>}
    </section>
  </>
}
