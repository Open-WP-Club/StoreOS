import React, { ChangeEvent } from 'react';
import { X } from 'lucide-react';
import type { OrderFilters } from '../types';
import { tx, statusLabel } from '../utils/i18n';

interface OrdersAdvancedFiltersProps {
  filters: OrderFilters;
  onFilterChange: (patch: Partial<OrderFilters>) => void;
  hasActiveFilters: boolean;
  searchTerm: string;
  onClearAll: () => void;
  filteredOrdersCount: number;
  ordersCount: number;
}

function OrdersAdvancedFilters({
  filters,
  onFilterChange,
  hasActiveFilters,
  searchTerm,
  onClearAll,
  filteredOrdersCount,
  ordersCount,
}: OrdersAdvancedFiltersProps): React.ReactElement {
  return (
    <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4 space-y-4">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
          {tx('orders.advancedFilters')}
        </h3>
        {(hasActiveFilters || searchTerm) && (
          <button onClick={onClearAll} className="btn-link text-sm text-red-600 dark:text-red-400">
            <X className="w-4 h-4" />
            {tx('orders.clearAll')}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Order Status Filter */}
        <div>
          <label
            htmlFor="order-status-filter"
            className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
          >
            {tx('orders.orderStatus')}
          </label>
          <select
            id="order-status-filter"
            value={filters.status}
            onChange={(e: ChangeEvent<HTMLSelectElement>) =>
              onFilterChange({ status: e.target.value })
            }
            className="input w-full"
          >
            <option value="all">{tx('orders.allStatus')}</option>
            <option value="pending">{statusLabel('pending')}</option>
            <option value="processing">{statusLabel('processing')}</option>
            <option value="on-hold">{tx('orders.onHold')}</option>
            <option value="completed">{statusLabel('completed')}</option>
            <option value="cancelled">{tx('orders.cancelled')}</option>
            <option value="refunded">{tx('orders.refunded')}</option>
            <option value="failed">{tx('orders.failed')}</option>
          </select>
        </div>

        {/* Payment Method Filter */}
        <div>
          <label
            htmlFor="payment-method-filter"
            className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
          >
            {tx('orders.paymentMethod')}
          </label>
          <select
            id="payment-method-filter"
            value={filters.paymentMethod}
            onChange={(e: ChangeEvent<HTMLSelectElement>) =>
              onFilterChange({ paymentMethod: e.target.value })
            }
            className="input w-full"
          >
            <option value="all">{tx('orders.allMethods')}</option>
            <option value="bacs">{tx('orders.bankTransfer')}</option>
            <option value="cheque">{tx('orders.check')}</option>
            <option value="cod">{tx('orders.cashOnDelivery')}</option>
            <option value="paypal">PayPal</option>
            <option value="stripe">Stripe</option>
          </select>
        </div>

        {/* Total Amount Range */}
        <div>
          <span className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
            {tx('orders.totalAmount')}
          </span>
          <div className="flex gap-2">
            <input
              id="total-min"
              type="number"
              placeholder={tx('orders.min')}
              aria-label={tx('orders.minimumTotalAmount')}
              value={filters.totalMin}
              onChange={(e: ChangeEvent<HTMLInputElement>) =>
                onFilterChange({ totalMin: e.target.value })
              }
              className="input w-1/2"
            />
            <input
              id="total-max"
              type="number"
              placeholder={tx('orders.max')}
              aria-label={tx('orders.maximumTotalAmount')}
              value={filters.totalMax}
              onChange={(e: ChangeEvent<HTMLInputElement>) =>
                onFilterChange({ totalMax: e.target.value })
              }
              className="input w-1/2"
            />
          </div>
        </div>

        {/* Date Range */}
        <div>
          <label
            htmlFor="date-from"
            className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
          >
            {tx('orders.fromDate')}
          </label>
          <input
            id="date-from"
            type="date"
            value={filters.dateFrom}
            onChange={(e: ChangeEvent<HTMLInputElement>) =>
              onFilterChange({ dateFrom: e.target.value })
            }
            className="input w-full"
          />
        </div>
        <div>
          <label
            htmlFor="date-to"
            className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
          >
            {tx('orders.toDate')}
          </label>
          <input
            id="date-to"
            type="date"
            value={filters.dateTo}
            onChange={(e: ChangeEvent<HTMLInputElement>) =>
              onFilterChange({ dateTo: e.target.value })
            }
            className="input w-full"
          />
        </div>
      </div>

      {/* Results Summary */}
      <div className="text-sm text-gray-600 dark:text-gray-400">
        {tx('orders.showing')}
        <span className="font-semibold text-gray-900 dark:text-white">{filteredOrdersCount}</span>
        {tx('orders.of')}
        <span className="font-semibold text-gray-900 dark:text-white">{ordersCount}</span>
        {tx('orders.orders3')}
      </div>
    </div>
  );
}

export default OrdersAdvancedFilters;
