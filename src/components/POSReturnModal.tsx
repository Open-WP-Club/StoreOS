import { ReactElement, useMemo, useState } from 'react';
import { RotateCcw, Loader2, Search, Printer } from 'lucide-react';
import { useStoreConfig, useAppSettings } from '../stores';
import WooCommerceService from '../services/woocommerce';
import { useToast } from '../contexts/ToastContext';
import { formatPrice, storeCurrencySymbol } from '../utils/currency';
import {
  buildRefundRequest,
  defaultRefundAmount,
  getRefundableItems,
  type RefundSelection,
} from '../utils/refunds';
import {
  apiRefundFor,
  buildReturnReceipt,
  confirmReturns,
  parseOrderNumber,
  RETURN_METHOD_LABEL,
  submitReturn,
  type PosReturn,
  type ReturnMethod,
} from '../utils/posReturn';
import { decrementCachedStock } from '../utils/posOfflineSale';
import { printReceipt } from '../utils/printReceipt';
import { t } from '../utils/i18n';
import { getAppLocale } from '../utils/dateTime';
import type { RecentTransaction } from '../hooks/usePOSDailyReport';
import type { OrderRefundDetail, WooCommerceOrder } from '../types';
import Modal from './Modal';
import { tx } from '../utils/i18n';

interface POSReturnModalProps {
  recentTransactions: RecentTransaction[];
  onClose: () => void;
}

const inputCls = 'input input-sm';

/** Orders with nothing to give back are not offered in search results. */
const NOT_RETURNABLE = new Set(['pending', 'cancelled', 'refunded', 'failed', 'trash']);

/** POS "return item": look up an order, pick items/quantities, refund + optional restock. */
export function POSReturnModal({ recentTransactions, onClose }: POSReturnModalProps): ReactElement {
  const currentStore = useStoreConfig((s) => s.getCurrentStore());
  const defaultPrinter = useAppSettings((s) => s.defaultPrinter);
  const language = useAppSettings((s) => s.language);
  const toast = useToast();
  const symbol = storeCurrencySymbol(currentStore);

  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<WooCommerceOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [order, setOrder] = useState<WooCommerceOrder | null>(null);
  const [refunds, setRefunds] = useState<OrderRefundDetail[]>([]);
  const [selections, setSelections] = useState<Record<number, RefundSelection>>({});
  const [restock, setRestock] = useState(true);
  const [method, setMethod] = useState<ReturnMethod>('cash');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [stale, setStale] = useState(false);
  const [done, setDone] = useState<PosReturn | null>(null);

  const offline = typeof navigator !== 'undefined' && !navigator.onLine;

  const rows = useMemo(
    () => getRefundableItems(order?.line_items ?? [], refunds, order ?? undefined),
    [order, refunds]
  );
  const result = buildRefundRequest(rows, selections, {
    restock,
    reason: reason || tx('pos.posReturn'),
    apiRefund: apiRefundFor(method),
  });

  const lookup = async (id: number, phone?: string): Promise<void> => {
    if (!currentStore) return;
    if (offline) return setError(tx('pos.noConnectionReturnsAreNot'));
    setLoading(true);
    setError(null);
    setOrder(null);
    setMatches([]);
    setSelections({});
    try {
      const service = new WooCommerceService(currentStore);
      const [o, r] = await Promise.all([service.getOrder(id), service.getOrderRefunds(id)]);
      // An all-digit "order number" that misses may be a phone typed without its leading 0.
      if (!o.success && phone)
        return await searchCustomer(phone, tx('pos.orderNotFound') + o.error);
      if (!o.success) setError(tx('pos.orderNotFound') + o.error);
      else if (!r.success) setError(tx('pos.failedToLoadReturns') + r.error);
      else {
        confirmReturns(id, currentStore.id, r.data);
        setOrder(o.data);
        setRefunds(r.data);
      }
    } catch {
      setError(tx('pos.failedToLoadTheOrder'));
    } finally {
      setLoading(false);
    }
  };

  const searchCustomer = async (term: string, noMatches?: string): Promise<void> => {
    if (!currentStore) return;
    if (offline) return setError(tx('pos.noConnectionReturnsAreNot'));
    setLoading(true);
    setError(null);
    setOrder(null);
    setMatches([]);
    setSelections({});
    try {
      // WooCommerce order search covers billing name, email and phone.
      const r = await new WooCommerceService(currentStore).getOrders({
        search: term,
        per_page: 20,
      });
      if (!r.success) setError(`${t('posReturnSearchFailed', language)}: ${r.error}`);
      else {
        const found = r.data.filter((o) => !NOT_RETURNABLE.has(o.status));
        setMatches(found);
        if (found.length === 0) setError(noMatches ?? t('posReturnNoMatches', language));
      }
    } catch {
      setError(t('posReturnSearchFailed', language));
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = (): void => {
    if (loading || submitting) return;
    const term = query.trim();
    // A leading 0 (or +) is a phone number, not an order number.
    const id = term.startsWith('0') ? null : parseOrderNumber(term);
    if (id !== null) return void lookup(id, /^\d{6,}$/.test(term) ? term : undefined);
    if (term.length < 2) return setError(t('posReturnQueryTooShort', language));
    void searchCustomer(term);
  };

  const setQty = (id: number, raw: string): void => {
    const row = rows.find((r) => r.item.id === id);
    if (!row) return;
    const quantity = Math.min(Math.max(parseInt(raw, 10) || 0, 0), row.remainingQty);
    setSelections((s) => ({ ...s, [id]: { quantity } }));
    setError(null);
  };

  const handlePrint = async (r: PosReturn): Promise<void> => {
    const receipt = buildReturnReceipt(
      r,
      currentStore?.name ?? '',
      useAppSettings.getState().receiptVatRate
    );
    const ok = await printReceipt(receipt, {
      printer: defaultPrinter,
      openDrawer: false,
      currencySymbol: symbol,
      store: currentStore,
    });
    if (!ok) toast.warning(tx('pos.theReceiptCouldNotBe'));
  };

  /** Re-read prior refunds after a failed/ambiguous submit; resubmit stays blocked until it works. */
  const reconcile = async (): Promise<void> => {
    if (!currentStore || !order) return;
    setStale(true);
    try {
      const r = await new WooCommerceService(currentStore).getOrderRefunds(order.id);
      if (r.success) {
        const recorded = confirmReturns(order.id, currentStore.id, r.data);
        setRefunds(r.data);
        setSelections({});
        setStale(false);
        setError(recorded ? tx('pos.theReturnWentThroughAnd') : tx('pos.theReturnMayHaveGone'));
      } else {
        setError(tx('pos.theResultIsUnclearAnd'));
      }
    } catch {
      setError(tx('pos.theResultIsUnclearAnd'));
    }
  };

  const submit = async (): Promise<void> => {
    if (!currentStore || !order || submitting || stale) return;
    if (offline) return setError(tx('pos.noConnectionReturnsAreNot'));
    if (!result.ok) return setError(result.error);
    setSubmitting(true);
    const fully = rows.every(
      (r) => r.remainingQty === (selections[r.item.id]?.quantity ?? 0) || r.remainingQty === 0
    );
    let res;
    try {
      res = await submitReturn(new WooCommerceService(currentStore), order, result.request, {
        method,
        storeId: currentStore.id,
        fully,
      });
    } catch {
      setError(tx('pos.refundFailed'));
      await reconcile();
      setSubmitting(false);
      return;
    }
    if (!res.success) {
      setError(tx('pos.refundFailed2') + res.error);
      await reconcile();
      setSubmitting(false);
      return;
    }
    // Server accepted the refund: from here on nothing may be reported as a refund failure.
    const record = res.data;
    setDone(record);
    setSubmitting(false);
    try {
      toast.success(tx('pos.returnedOnOrder', formatPrice(record.total, symbol), order.id));
      if (restock) {
        // Server already restocked (api_restock); keep the local product cache in sync.
        await decrementCachedStock(
          record.items.filter((i) => i.productId > 0).map((i) => ({ ...i, quantity: -i.quantity }))
        );
      }
    } catch {
      toast.warning(tx('pos.theReturnWasRecordedBut'));
    }
    try {
      await handlePrint(record);
    } catch {
      toast.warning(tx('pos.theReceiptCouldNotBe'));
    }
  };

  const candidates = recentTransactions
    .filter(
      (t) => t.id > 0 && !t.refunded && (t.storeId === undefined || t.storeId === currentStore?.id)
    )
    .slice(0, 8);

  return (
    <Modal
      onClose={onClose}
      closeOnEscape={!submitting}
      closeOnBackdrop={!submitting}
      aria-label={tx('pos.itemReturn')}
      className="modal-panel w-full max-w-2xl max-h-[85vh] overflow-y-auto p-5"
    >
      <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
        <RotateCcw className="w-5 h-5 text-red-600" />
        {tx('pos.itemReturn')}
      </h3>

      {offline && (
        <p
          role="alert"
          className="mb-3 p-3 text-sm rounded-lg bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300"
        >
          {tx('pos.noConnectionReturnsNeedInternet')}
        </p>
      )}

      {done ? (
        <div className="space-y-3">
          <p className="text-sm text-green-700 dark:text-green-400">
            {tx('pos.returnedOnOrder', formatPrice(done.total, symbol), done.orderId)}
            {done.restocked ? tx('pos.itemsRestocked') : ''}.
          </p>
          <div className="flex gap-3">
            <button onClick={() => void handlePrint(done)} className="btn btn-secondary">
              <Printer className="w-4 h-4" />
              {tx('pos.printReceipt')}
            </button>
            <button onClick={onClose} className="btn btn-primary">
              {tx('pos.close')}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex gap-2 mb-3">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              placeholder={t('posReturnSearchPlaceholder', language)}
              aria-label={t('posReturnSearchPlaceholder', language)}
              className={`flex-1 ${inputCls} py-2`}
            />
            <button
              onClick={handleSearch}
              disabled={loading || offline}
              className="btn btn-primary"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Search className="w-4 h-4" />
              )}
              {tx('pos.search')}
            </button>
          </div>

          {!order && matches.length > 0 && (
            <ul className="mb-3 max-h-56 overflow-y-auto divide-y divide-gray-200 dark:divide-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg">
              {matches.map((o) => (
                <li key={o.id}>
                  <button
                    onClick={() => void lookup(o.id)}
                    disabled={loading || offline}
                    className="w-full flex justify-between gap-3 px-3 py-2 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50"
                  >
                    <span>
                      #{o.id} · {o.billing.first_name} {o.billing.last_name}
                      <span className="block text-xs text-gray-500 dark:text-gray-400">
                        {[o.billing.email, o.billing.phone].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <span className="text-right">
                      {formatPrice(parseFloat(o.total), symbol)}
                      <span className="block text-xs text-gray-500 dark:text-gray-400">
                        {new Date(o.date_created).toLocaleDateString(getAppLocale())}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {!order && matches.length === 0 && candidates.length > 0 && (
            <div className="mb-3">
              <p className="text-xs uppercase text-gray-500 dark:text-gray-400 mb-1">
                {tx('pos.recentTransactions2')}
              </p>
              <div className="flex flex-wrap gap-2">
                {candidates.map((t) => (
                  <button
                    key={`${t.id}-${t.timestamp}`}
                    onClick={() => {
                      setQuery(String(t.id));
                      void lookup(t.id);
                    }}
                    disabled={loading || offline}
                    className="chip text-sm"
                  >
                    #{t.id}
                    {t.customerName ? ` · ${t.customerName}` : ''} · {formatPrice(t.total, symbol)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {order && (
            <>
              <p className="text-sm font-medium text-gray-900 dark:text-white mb-2">
                {tx('pos.order', order.id)}
              </p>
              <table className="min-w-full text-sm mb-3">
                <thead>
                  <tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400">
                    <th scope="col" className="py-2">
                      {tx('pos.item')}
                    </th>
                    <th scope="col" className="py-2">
                      {tx('pos.left')}
                    </th>
                    <th scope="col" className="py-2">
                      {tx('pos.return')}
                    </th>
                    <th scope="col" className="py-2 text-right">
                      {tx('pos.amount')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const qty = selections[row.item.id]?.quantity ?? 0;
                    return (
                      <tr
                        key={row.item.id}
                        className="border-t border-gray-200 dark:border-gray-700"
                      >
                        <td className="py-2 pr-2 text-gray-900 dark:text-white">{row.item.name}</td>
                        <td className="py-2 pr-2 text-gray-600 dark:text-gray-400">
                          {row.remainingQty}
                        </td>
                        <td className="py-2 pr-2">
                          <input
                            type="number"
                            min={0}
                            max={row.remainingQty}
                            disabled={row.remainingQty === 0 || submitting}
                            aria-label={tx('pos.quantityToReturn', row.item.name)}
                            value={qty}
                            onChange={(e) => setQty(row.item.id, e.target.value)}
                            className={`w-20 ${inputCls}`}
                          />
                        </td>
                        <td className="py-2 text-right text-gray-700 dark:text-gray-300">
                          {formatPrice(defaultRefundAmount(row, qty), symbol)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <div className="flex flex-wrap items-center gap-4 mb-3 text-sm text-gray-700 dark:text-gray-300">
                <label className="flex items-center gap-2">
                  {tx('pos.method')}
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value as ReturnMethod)}
                    aria-label={tx('pos.refundMethod')}
                    className={inputCls}
                  >
                    {(Object.keys(RETURN_METHOD_LABEL) as ReturnMethod[]).map((m) => (
                      <option key={m} value={m}>
                        {RETURN_METHOD_LABEL[m]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={restock}
                    onChange={(e) => setRestock(e.target.checked)}
                  />
                  {tx('pos.restock')}
                </label>
              </div>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={tx('pos.reasonOptional')}
                aria-label={tx('pos.returnReason')}
                className={`w-full ${inputCls} py-2 mb-3`}
              />
            </>
          )}

          {error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400 mb-3">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-gray-900 dark:text-white">
              {order && tx('pos.totalInclVat', formatPrice(result.ok ? result.total : 0, symbol))}
            </span>
            <div className="flex gap-3">
              <button onClick={onClose} disabled={submitting} className="btn btn-secondary">
                {tx('pos.cancel')}
              </button>
              {order && stale && (
                <button onClick={() => void reconcile()} className="btn btn-secondary">
                  {tx('pos.refresh')}
                </button>
              )}
              {order && (
                <button
                  onClick={() => void submit()}
                  disabled={submitting || offline || stale || !result.ok}
                  className="btn btn-danger"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {tx('pos.return')}
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </Modal>
  );
}

export default POSReturnModal;
