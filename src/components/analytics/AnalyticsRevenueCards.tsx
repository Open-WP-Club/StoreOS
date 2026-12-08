import React from 'react';
import type { RevenueStats, OrderStats, ProductStats } from '../../hooks/useAnalyticsData';
import { tx } from '../../utils/i18n';

interface AnalyticsRevenueCardsProps {
  revenue: RevenueStats;
  orders: OrderStats;
  products: ProductStats;
  formatCurrency: (amount: number) => string;
}

function AnalyticsRevenueCards({
  revenue,
  orders,
  products,
  formatCurrency,
}: AnalyticsRevenueCardsProps): React.ReactElement {
  return (
    <section aria-labelledby="revenue-overview-heading">
      <h2 id="revenue-overview-heading" className="sr-only">
        {tx('analytics.revenueOverview')}
      </h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <article
          className="card p-6"
          aria-label={tx('analytics.totalRevenue2', formatCurrency(revenue.total))}
        >
          <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
            {tx('analytics.totalRevenue')}
          </div>
          <div className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">
            {formatCurrency(revenue.total)}
          </div>
          <div className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {tx('analytics.fromCompletedOrders2', orders.completed)}
          </div>
        </article>

        <article
          className="card p-6"
          aria-label={tx('analytics.averageOrderValue2', formatCurrency(revenue.average))}
        >
          <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
            {tx('analytics.averageOrderValue')}
          </div>
          <div className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">
            {formatCurrency(revenue.average)}
          </div>
          <div className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {tx('analytics.perCompletedOrder')}
          </div>
        </article>

        <article
          className="card p-6"
          aria-label={tx('analytics.pendingRevenue2', formatCurrency(revenue.pending))}
        >
          <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
            {tx('analytics.pendingRevenue')}
          </div>
          <div className="mt-2 text-3xl font-bold text-yellow-600 dark:text-yellow-400">
            {formatCurrency(revenue.pending)}
          </div>
          <div className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {tx('analytics.fromOrders', orders.processing + orders.pending)}
          </div>
        </article>

        <article
          className="card p-6"
          aria-label={tx('analytics.inventoryValue2', formatCurrency(products.inventoryValue))}
        >
          <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
            {tx('analytics.inventoryValue')}
          </div>
          <div className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">
            {formatCurrency(products.inventoryValue)}
          </div>
          <div className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {tx('analytics.acrossProducts', products.total)}
          </div>
        </article>
      </div>
    </section>
  );
}

export default React.memo(AnalyticsRevenueCards);
