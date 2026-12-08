import React from 'react';
import { Link } from 'react-router-dom';
import { Package, ShoppingCart, AlertCircle, Clock, LucideIcon } from 'lucide-react';
import type { StatsState, WeeklyStatsState } from '../../hooks/useDashboardStats';
import { tx } from '../../utils/i18n';

type ColorKey = 'blue' | 'yellow' | 'green' | 'red';

interface ColorStyle {
  icon: string;
  value: string;
}

// Static color classes for Tailwind CSS (dynamic classes don't work with Tailwind's JIT)
const STAT_CARD_COLORS: Record<ColorKey, ColorStyle> = {
  blue: {
    icon: 'text-blue-600 dark:text-blue-400',
    value: 'text-blue-600 dark:text-blue-400',
  },
  yellow: {
    icon: 'text-yellow-600 dark:text-yellow-400',
    value: 'text-yellow-600 dark:text-yellow-400',
  },
  green: {
    icon: 'text-green-600 dark:text-green-400',
    value: 'text-green-600 dark:text-green-400',
  },
  red: {
    icon: 'text-red-600 dark:text-red-400',
    value: 'text-red-600 dark:text-red-400',
  },
};

interface StatCard {
  title: string;
  value: number;
  link: string;
  color: ColorKey;
  icon: LucideIcon;
  ariaLabel: string;
}

interface Props {
  weeklyStats: WeeklyStatsState;
  pendingOrdersValue: number;
  inventoryValue: number;
  stats: StatsState;
  formatCurrency: (n: number) => string;
}

const DashboardWeeklyStats = React.memo(function DashboardWeeklyStats({
  weeklyStats,
  pendingOrdersValue,
  inventoryValue,
  stats,
  formatCurrency,
}: Props) {
  const statCards: StatCard[] = [
    {
      title: tx('orders.totalOrders'),
      value: stats.totalOrders,
      link: '/orders',
      color: 'blue',
      icon: ShoppingCart,
      ariaLabel: tx('rest.viewAllOrders', stats.totalOrders),
    },
    {
      title: tx('common.pendingOrders'),
      value: stats.pendingOrders,
      link: '/orders',
      color: 'yellow',
      icon: Clock,
      ariaLabel: tx('rest.viewPendingOrders', stats.pendingOrders),
    },
    {
      title: tx('products.totalProducts'),
      value: stats.totalProducts,
      link: '/products',
      color: 'green',
      icon: Package,
      ariaLabel: tx('rest.viewAllProducts', stats.totalProducts),
    },
    {
      title: tx('analytics.lowStockItems'),
      value: stats.lowStock,
      link: '/inventory',
      color: 'red',
      icon: AlertCircle,
      ariaLabel: tx('rest.viewLowStockItems', stats.lowStock),
    },
  ];

  return (
    <>
      {/* Weekly Performance */}
      <section aria-labelledby="weekly-performance-heading" className="mb-6">
        <h2
          id="weekly-performance-heading"
          className="text-lg font-semibold text-gray-900 dark:text-white mb-4"
        >
          {tx('analytics.thisWeekVsLastWeek')}
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="card p-4 transition-colors">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {tx('analytics.thisWeekOrders')}
            </p>
            <p className="text-2xl font-bold text-blue-600 dark:text-blue-400">
              {weeklyStats.thisWeek.orders}
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {tx('analytics.vsLastWeek2', weeklyStats.lastWeek.orders)}
            </p>
          </div>
          <div className="card p-4 transition-colors">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {tx('analytics.thisWeekRevenue')}
            </p>
            <p className="text-2xl font-bold text-green-600 dark:text-green-400">
              {formatCurrency(weeklyStats.thisWeek.revenue)}
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {tx('analytics.vsLastWeek2', formatCurrency(weeklyStats.lastWeek.revenue))}
            </p>
          </div>
          <div className="card p-4 transition-colors">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {tx('analytics.pendingValue')}
            </p>
            <p className="text-2xl font-bold text-yellow-600 dark:text-yellow-400">
              {formatCurrency(pendingOrdersValue)}
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {tx('analytics.ordersAwaiting', stats.pendingOrders)}
            </p>
          </div>
          <div className="card p-4 transition-colors">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {tx('analytics.inventoryValue')}
            </p>
            <p className="text-2xl font-bold text-purple-600 dark:text-purple-400">
              {formatCurrency(inventoryValue)}
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {tx('products.products', stats.totalProducts)}
            </p>
          </div>
        </div>
      </section>

      {/* Quick Stats Grid */}
      <section aria-labelledby="quick-stats-heading">
        <h2 id="quick-stats-heading" className="sr-only">
          {tx('analytics.quickStatistics')}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
          {statCards.map((card) => {
            const IconComponent = card.icon;
            return (
              <Link
                key={card.title}
                to={card.link}
                className="card p-6 transition-all focus:outline-none focus:ring-2 focus:ring-blue-500 card-link"
                aria-label={card.ariaLabel}
              >
                <div className="flex items-center justify-between mb-3">
                  <IconComponent
                    className={`w-8 h-8 ${STAT_CARD_COLORS[card.color]?.icon || ''}`}
                    aria-hidden="true"
                  />
                  <span
                    className={`text-3xl font-bold ${STAT_CARD_COLORS[card.color]?.value || ''}`}
                  >
                    {card.value}
                  </span>
                </div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                  {card.title}
                </h3>
              </Link>
            );
          })}
        </div>
      </section>
    </>
  );
});

export default DashboardWeeklyStats;
