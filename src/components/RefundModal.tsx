import { ReactElement, useEffect, useMemo, useState } from 'react';
import { RotateCcw, Loader2 } from 'lucide-react';
import { formatPrice } from '../utils/currency';
import {
  buildRefundRequest,
  defaultRefundAmount,
  getRefundableItems,
  type RefundSelection,
} from '../utils/refunds';
import type { CreateRefundRequest, Order, OrderRefundDetail } from '../types';
import { tx } from '../utils/i18n';
import { isAppLocked } from '../stores/appSettingsStore';

interface RefundModalProps {
  order: Order;
  /** Prior refunds (GET orders/{id}/refunds); null while loading. */
  refunds: OrderRefundDetail[] | null;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (request: CreateRefundRequest) => void;
}

/** Partial / per-line-item refund dialog with restock toggle and reason. */
export function RefundModal({
  order,
  refunds,
  submitting,
  onCancel,
  onSubmit,
}: RefundModalProps): ReactElement {
  const rows = useMemo(
    () => getRefundableItems(order.line_items || [], refunds ?? [], order),
    [order, refunds]
  );
  const [selections, setSelections] = useState<Record<number, RefundSelection>>({});
  const [restock, setRestock] = useState(true);
  const [apiRefund, setApiRefund] = useState(true);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (isAppLocked()) return;
      if (e.key === 'Escape' && !submitting) onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [submitting, onCancel]);

  const result = buildRefundRequest(rows, selections, { restock, reason, apiRefund });
  const symbol = order.currency_symbol;

  const setQty = (id: number, raw: string): void => {
    const row = rows.find((r) => r.item.id === id);
    if (!row) return;
    const quantity = Math.min(Math.max(parseInt(raw, 10) || 0, 0), row.remainingQty);
    setSelections((s) => ({ ...s, [id]: { quantity } }));
    setError(null);
  };
  const setAmount = (id: number, raw: string): void => {
    setSelections((s) => ({
      ...s,
      [id]: { quantity: s[id]?.quantity ?? 0, amount: parseFloat(raw) || 0 },
    }));
    setError(null);
  };

  const submit = (): void => {
    if (!result.ok) return setError(result.error);
    onSubmit(result.request);
  };

  const inputCls = 'input input-sm w-20';

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
      role="presentation"
      onClick={() => !submitting && onCancel()}
    >
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        className="modal-panel w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-label={tx('orders.refundOrder', order.id)}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
          <RotateCcw className="w-5 h-5 text-red-600" />
          {tx('orders.refundOrder', order.id)}
        </h3>

        {refunds === null ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {tx('orders.loadingPreviousRefunds')}
          </p>
        ) : (
          <table className="min-w-full text-sm mb-4">
            <thead>
              <tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400">
                <th scope="col" className="py-2">
                  {tx('orders.item')}
                </th>
                <th scope="col" className="py-2">
                  {tx('orders.left')}
                </th>
                <th scope="col" className="py-2">
                  {tx('orders.qty')}
                </th>
                <th scope="col" className="py-2">
                  {tx('orders.amount')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const sel = selections[row.item.id];
                const qty = sel?.quantity ?? 0;
                const disabled = row.remainingQty === 0 || submitting;
                return (
                  <tr key={row.item.id} className="border-t border-gray-200 dark:border-gray-700">
                    <td className="py-2 pr-2 text-gray-900 dark:text-white">{row.item.name}</td>
                    <td className="py-2 pr-2 text-gray-600 dark:text-gray-400">
                      {row.remainingQty} / {formatPrice(row.remainingTotal, symbol)}
                    </td>
                    <td className="py-2 pr-2">
                      <input
                        type="number"
                        min={0}
                        max={row.remainingQty}
                        disabled={disabled}
                        aria-label={tx('orders.quantityToRefundFor', row.item.name)}
                        value={qty}
                        onChange={(e) => setQty(row.item.id, e.target.value)}
                        className={inputCls}
                      />
                    </td>
                    <td className="py-2">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        disabled={disabled}
                        aria-label={tx('orders.amountToRefundFor', row.item.name)}
                        value={sel?.amount ?? defaultRefundAmount(row, qty)}
                        onChange={(e) => setAmount(row.item.id, e.target.value)}
                        className={inputCls}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 mb-3">
          <input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
          {tx('orders.restockRefundedItems')}
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 mb-3">
          <input
            type="checkbox"
            checked={apiRefund}
            onChange={(e) => setApiRefund(e.target.checked)}
          />
          {tx('orders.refundViaPaymentGateway')}
        </label>
        <input
          type="text"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={tx('orders.reasonOptional')}
          aria-label={tx('orders.refundReason')}
          className="input w-full mb-3"
        />

        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400 mb-3">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-gray-900 dark:text-white">
            {tx('orders.totalInclTax', formatPrice(result.ok ? result.total : 0, symbol))}
          </span>
          <div className="flex gap-3">
            <button onClick={onCancel} disabled={submitting} className="btn btn-secondary">
              {tx('common.cancel')}
            </button>
            <button
              onClick={submit}
              disabled={submitting || refunds === null || !result.ok}
              className="btn btn-danger"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {tx('orders.refund')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default RefundModal;
