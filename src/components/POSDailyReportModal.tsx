import React, { ReactElement } from 'react';
import {
  X,
  Banknote,
  CreditCard,
  QrCode,
  BarChart3,
  Download,
  Trophy,
  Medal,
  Award,
  RotateCcw,
} from 'lucide-react';
import { formatPrice } from '../utils/currency';
import type { DailyReportStats } from '../hooks/usePOSDailyReport';
import Modal from './Modal';
import { getAppLocale } from '../utils/dateTime';
import { tx } from '../utils/i18n';

interface POSDailyReportModalProps {
  stats: DailyReportStats;
  onClose: () => void;
  onExportCSV: () => void;
}

/**
 * Modal showing daily POS report stats with export option.
 */
export function POSDailyReportModal({
  stats,
  onClose,
  onExportCSV,
}: POSDailyReportModalProps): ReactElement {
  return (
    <Modal onClose={onClose} className="modal-panel w-full max-w-lg max-h-[80vh] overflow-hidden">
      {/* Header */}
      <div className="p-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
        <h3 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
          <BarChart3 className="w-5 h-5 text-blue-600" />
          {tx('pos.dailyReport')}
        </h3>
        <button onClick={onClose} aria-label={tx('pos.close')} className="btn-icon">
          <X className="w-5 h-5 text-gray-400" />
        </button>
      </div>

      {/* Content */}
      <div className="max-h-[60vh] overflow-y-auto p-4 space-y-4">
        {/* Date */}
        <div className="text-center text-sm text-gray-500 dark:text-gray-400">
          {new Date().toLocaleDateString(getAppLocale(), {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric',
          })}
        </div>

        {/* Summary Stats */}
        <div className="bg-gradient-to-r from-blue-500 to-blue-600 rounded-xl p-4 text-white">
          <div className="grid grid-cols-3 gap-4 text-center">
            <div>
              <p className="text-2xl font-bold">{formatPrice(stats.netSales)}</p>
              <p className="text-xs opacity-80">
                {stats.refundTotal > 0 ? tx('pos.netSales') : tx('pos.totalSales')}
              </p>
            </div>
            <div>
              <p className="text-2xl font-bold">{stats.orderCount}</p>
              <p className="text-xs opacity-80">{tx('pos.orders2')}</p>
            </div>
            <div>
              <p className="text-2xl font-bold">{formatPrice(stats.averageOrder)}</p>
              <p className="text-xs opacity-80">{tx('pos.averageValue')}</p>
            </div>
          </div>
        </div>

        {/* Payment Methods */}
        <div className="space-y-2">
          <h4 className="font-medium text-gray-900 dark:text-white text-sm">
            {tx('pos.byPaymentMethod')}
          </h4>
          {Object.keys(stats.byPaymentMethod).length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-2">
              {tx('pos.noTransactionsToday')}
            </p>
          ) : (
            Object.entries(stats.byPaymentMethod).map(([method, data]) => (
              <div
                key={method}
                className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg"
              >
                <div className="flex items-center gap-2">
                  {method === tx('pos.cash') && <Banknote className="w-4 h-4 text-green-600" />}
                  {method === tx('pos.card') && <CreditCard className="w-4 h-4 text-blue-600" />}
                  {method === tx('pos.other') && <QrCode className="w-4 h-4 text-purple-600" />}
                  <span className="font-medium text-gray-900 dark:text-white">{method}</span>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-gray-900 dark:text-white">
                    {formatPrice(data.total)}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {tx('pos.orders', data.count)}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Returns */}
        {stats.refunds.length > 0 && (
          <div className="space-y-2" data-testid="report-returns">
            <h4 className="font-medium text-gray-900 dark:text-white text-sm flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-red-600" />
              {tx('pos.returnedItems', formatPrice(stats.refundTotal))}
            </h4>
            {stats.refunds.map((r) => (
              <div
                key={r.refundId}
                className="flex items-center justify-between p-3 bg-red-50 dark:bg-red-900/20 rounded-lg text-sm"
              >
                <span className="text-gray-900 dark:text-white">
                  {tx(
                    'pos.orderPcs',
                    r.orderId,
                    r.items.reduce((n, i) => n + i.quantity, 0)
                  )}
                </span>
                <span className="font-semibold text-red-600 dark:text-red-400">
                  -{formatPrice(r.total)}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Top Selling Products */}
        <div className="space-y-2">
          <h4 className="font-medium text-gray-900 dark:text-white text-sm flex items-center gap-2">
            <Trophy className="w-4 h-4 text-yellow-500" />
            {tx('pos.topSellersToday')}
          </h4>
          {stats.topProducts.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-2">
              {tx('pos.noProductData')}
            </p>
          ) : (
            <div className="space-y-2">
              {stats.topProducts.map((product, index) => (
                <div
                  key={product.productId}
                  className="flex items-center gap-3 p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg"
                >
                  <div className="w-6 h-6 flex items-center justify-center flex-shrink-0">
                    {index === 0 && <Trophy className="w-5 h-5 text-yellow-500" />}
                    {index === 1 && <Medal className="w-5 h-5 text-gray-400" />}
                    {index === 2 && <Award className="w-5 h-5 text-amber-700" />}
                    {index > 2 && (
                      <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
                        {index + 1}.
                      </span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-gray-900 dark:text-white truncate text-sm">
                      {product.name}
                    </p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="font-semibold text-blue-600">x{product.quantity}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {formatPrice(product.revenue)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="p-4 border-t border-gray-200 dark:border-gray-700">
        <button onClick={onExportCSV} className="btn btn-secondary text-base w-full py-3">
          <Download className="w-4 h-4" />
          {tx('pos.exportCsv')}
        </button>
      </div>
    </Modal>
  );
}

export default POSDailyReportModal;
