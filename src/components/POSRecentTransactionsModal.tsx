import React, { ReactElement } from 'react';
import { History, X, User, RotateCcw, Printer } from 'lucide-react';
import { useStoreConfig, useAppSettings } from '../stores';
import { buildReceipt } from '../utils/receipt';
import { printReceipt } from '../utils/printReceipt';
import { useToast } from '../contexts/ToastContext';
import { formatPrice, storeCurrencySymbol } from '../utils/currency';
import type { RecentTransaction } from '../hooks/usePOSDailyReport';
import Modal from './Modal';
import { getAppLocale } from '../utils/dateTime';
import { tx } from '../utils/i18n';

interface POSRecentTransactionsModalProps {
  recentTransactions: RecentTransaction[];
  onClose: () => void;
  onRefund: (txn: RecentTransaction) => void;
}

/**
 * Modal showing recent POS transactions with refund option.
 */
export function POSRecentTransactionsModal({
  recentTransactions,
  onClose,
  onRefund,
}: POSRecentTransactionsModalProps): ReactElement {
  const currentStore = useStoreConfig((state) => state.getCurrentStore());
  const defaultPrinter = useAppSettings((s) => s.defaultPrinter);
  const toast = useToast();

  // Reprints never kick the drawer.
  const handlePrint = async (txn: RecentTransaction): Promise<void> => {
    const receipt = buildReceipt({
      storeName: currentStore?.name ?? '',
      items: txn.items,
      discount: txn.discount,
      total: txn.total,
      paymentMethod: txn.paymentMethod,
      payments: txn.payments,
      tendered: txn.tendered,
      change: txn.change,
      orderId: txn.id,
      date: txn.timestamp,
      vatRate: useAppSettings.getState().receiptVatRate,
    });
    const ok = await printReceipt(receipt, {
      printer: defaultPrinter,
      openDrawer: false,
      currencySymbol: storeCurrencySymbol(currentStore),
      store: currentStore,
    });
    if (!ok) toast.warning(tx('pos.theReceiptCouldNotBe'));
  };
  return (
    <Modal onClose={onClose} className="modal-panel w-full max-w-lg max-h-[80vh] overflow-hidden">
      {/* Header */}
      <div className="p-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
        <h3 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
          <History className="w-5 h-5" />
          {tx('pos.recentTransactions')}
        </h3>
        <button onClick={onClose} aria-label={tx('pos.close')} className="btn-icon">
          <X className="w-5 h-5 text-gray-400" />
        </button>
      </div>

      {/* Transactions List */}
      <div className="max-h-96 overflow-y-auto">
        {recentTransactions.length === 0 ? (
          <div className="text-center py-12 text-gray-500 dark:text-gray-400">
            <History className="w-12 h-12 mx-auto mb-3 opacity-50" />
            <p>{tx('pos.noRecentTransactions')}</p>
          </div>
        ) : (
          recentTransactions.map((txn) => {
            const date = new Date(txn.timestamp);
            const isToday = new Date().toDateString() === date.toDateString();
            const timeStr = date.toLocaleTimeString(getAppLocale(), {
              hour: '2-digit',
              minute: '2-digit',
            });
            const dateStr = isToday
              ? tx('pos.today')
              : date.toLocaleDateString(getAppLocale(), { day: 'numeric', month: 'short' });

            return (
              <div
                key={`${txn.id}-${txn.timestamp}`}
                className={`p-4 border-b border-gray-100 dark:border-gray-700 last:border-b-0 transition-colors ${
                  txn.refunded
                    ? 'bg-red-50/50 dark:bg-red-900/10'
                    : 'hover:bg-gray-50 dark:hover:bg-gray-700/50'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <p
                        className={`font-medium ${
                          txn.refunded
                            ? 'text-gray-500 dark:text-gray-500 line-through'
                            : 'text-gray-900 dark:text-white'
                        }`}
                      >
                        {txn.pending ? tx('pos.orderOffline') : tx('pos.order', txn.id)}
                      </p>
                      {txn.pending && (
                        <span className="px-2 py-0.5 bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-400 text-xs rounded-full font-medium">
                          {tx('pos.pendingSync')}
                        </span>
                      )}
                      {txn.refunded && (
                        <span className="px-2 py-0.5 bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 text-xs rounded-full font-medium">
                          {tx('pos.refunded')}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      {tx('pos.items2', txn.itemCount, txn.paymentMethod)}
                    </p>
                    {txn.customerName && (
                      <p className="text-xs text-gray-500 dark:text-gray-500 flex items-center gap-1 mt-1">
                        <User className="w-3 h-3" />
                        {txn.customerName}
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    <p
                      className={`font-semibold ${
                        txn.refunded
                          ? 'text-gray-500 dark:text-gray-500 line-through'
                          : 'text-blue-600 dark:text-blue-400'
                      }`}
                    >
                      {formatPrice(txn.total)}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-500">
                      {dateStr}, {timeStr}
                    </p>
                    <button
                      onClick={() => void handlePrint(txn)}
                      className="btn-link ml-auto mt-2 text-xs text-gray-600 dark:text-gray-300"
                    >
                      <Printer className="w-3 h-3" />
                      {tx('pos.printReceipt')}
                    </button>
                    {!txn.refunded && !txn.pending && (
                      <button
                        onClick={() => onRefund(txn)}
                        className="btn-link ml-auto mt-2 text-xs text-red-600 dark:text-red-400"
                      >
                        <RotateCcw className="w-3 h-3" />
                        {tx('pos.refund')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer */}
      {recentTransactions.length > 0 && (
        <div className="p-4 border-t border-gray-200 dark:border-gray-700 text-center">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {tx('pos.showingTransactions', recentTransactions.length)}
          </p>
        </div>
      )}
    </Modal>
  );
}

export default POSRecentTransactionsModal;
