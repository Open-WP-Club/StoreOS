import React, { useEffect, useState, useMemo, lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import { TrendingUp, ShoppingCart, AlertCircle, RefreshCw } from 'lucide-react';
import { useStoreConfig, useCache } from '../stores';
import { formatCurrency as formatCurrencyUtil } from '../utils/currency';
import { formatDate } from '../utils/dateTime';
import { useProgressiveLoading } from '../hooks/useProgressiveLoading';
import { useDashboardStats } from '../hooks/useDashboardStats';
import LoadingIndicator from '../components/LoadingIndicator';
import PageHeader from '../components/PageHeader';
import TopSellingDays from '../components/TopSellingDays';
import OrderFunnel from '../components/OrderFunnel';
import KPICard from '../components/KPICard';
const OrderStatusDonut = lazy(() => import('../components/OrderStatusDonut'));
import DashboardInsights from '../components/dashboard/DashboardInsights';
import DashboardTodayPerformance from '../components/dashboard/DashboardTodayPerformance';
import DashboardWeeklyStats from '../components/dashboard/DashboardWeeklyStats';
import DashboardTopProducts from '../components/dashboard/DashboardTopProducts';
import { filterOrdersByPeriod, buildKPIValue } from '../utils/kpiCalculator';
import type { WooCommerceOrder, WooCommerceProduct } from '../types';
import { DollarSign, Users } from 'lucide-react';
import { EMPTY_ARRAY } from '../constants';
import { tx } from '../utils/i18n';

function Dashboard(): React.ReactElement {
  const clearCacheForType = useCache((state) => state.clearCacheForType);
  const orders = useCache(
    (state) => (state.cache.orders?.data as WooCommerceOrder[] | undefined) || EMPTY_ARRAY
  );
  const products = useCache(
    (state) => (state.cache.products?.data as WooCommerceProduct[] | undefined) || EMPTY_ARRAY
  );
  const currentStore = useStoreConfig((state) => state.getCurrentStore());

  const {
    stats,
    dailyStats,
    weeklyStats,
    pendingOrdersValue,
    topProducts,
    inventoryValue,
    currencyCode,
    calculateStats,
  } = useDashboardStats();

  const [initialLoading, setInitialLoading] = useState<boolean>(true);
  const [loadingTimedOut, setLoadingTimedOut] = useState<boolean>(false);
  const [kpiPeriod, setKpiPeriod] = useState<1 | 7 | 30>(30);

  const { loadingState } = useProgressiveLoading();

  // Period-over-period KPI deltas ─────────────────────────────────────────────
  const kpiMetrics = useMemo(() => {
    if (orders.length === 0) return null;

    const { current, previous } = filterOrdersByPeriod(orders, kpiPeriod);

    const isRevenue = (o: WooCommerceOrder) =>
      !['refunded', 'failed', 'cancelled', 'trash'].includes(o.status);

    const sumRev = (os: WooCommerceOrder[]) =>
      os.filter(isRevenue).reduce((s, o) => s + parseFloat(o.total || '0'), 0);

    const curRev = sumRev(current);
    const prevRev = sumRev(previous);

    const curRevenueOrders = current.filter(isRevenue);
    const prevRevenueOrders = previous.filter(isRevenue);

    const curAOV = curRevenueOrders.length > 0 ? curRev / curRevenueOrders.length : 0;
    const prevAOV = prevRevenueOrders.length > 0 ? prevRev / prevRevenueOrders.length : 0;

    // New customers: unique billing emails that appear for the first time in the current period
    const allPrevEmails = new Set(previous.map((o) => o.billing?.email).filter(Boolean));
    const newCustomers = new Set(
      current.map((o) => o.billing?.email).filter((e) => e && !allPrevEmails.has(e))
    ).size;
    const prevNewCustomers = new Set(previous.map((o) => o.billing?.email).filter(Boolean)).size;

    return {
      totalRevenue: buildKPIValue(curRev, prevRev),
      totalOrders: buildKPIValue(
        current.filter(isRevenue).length,
        previous.filter(isRevenue).length
      ),
      avgOrderValue: buildKPIValue(curAOV, prevAOV),
      newCustomers: buildKPIValue(newCustomers, prevNewCustomers),
    };
  }, [orders, kpiPeriod]);

  const KPI_PERIOD_LABELS: Record<number, string> = {
    1: 'today vs yesterday',
    7: 'last 7d vs prior 7d',
    30: 'last 30d vs prior 30d',
  };

  // Timeout for initial loading - don't let users wait forever
  useEffect(() => {
    const timeout = setTimeout(() => {
      if (initialLoading && orders.length === 0 && products.length === 0) {
        setLoadingTimedOut(true);
        setInitialLoading(false);
      }
    }, 15000); // 15 second timeout

    return () => clearTimeout(timeout);
  }, [initialLoading, orders.length, products.length]);

  // Calculate stats whenever orders or products change
  const [prevOrders, setPrevOrders] = useState(orders);
  const [prevProducts, setPrevProducts] = useState(products);
  if (prevOrders !== orders || prevProducts !== products) {
    setPrevOrders(orders);
    setPrevProducts(products);
    if (orders.length > 0 || products.length > 0) {
      calculateStats(orders, products);
      setInitialLoading(false);
      setLoadingTimedOut(false);
    }
  }

  const formatCurrency = (amount: number): string => {
    return formatCurrencyUtil(amount, currencyCode);
  };

  if (!currentStore) {
    return (
      <div className="text-center py-12" role="status">
        <p className="text-gray-600 dark:text-gray-400">{tx('orders.noStoreSelected')}</p>
      </div>
    );
  }

  if (loadingTimedOut && orders.length === 0 && products.length === 0) {
    return (
      <div className="text-center py-12" role="status">
        <AlertCircle className="w-12 h-12 text-yellow-500 mx-auto mb-4" />
        <p className="text-gray-900 dark:text-white font-medium text-lg">
          {tx('analytics.unableToLoadData')}
        </p>
        <p className="mt-2 text-gray-500 dark:text-gray-400 text-sm max-w-md mx-auto">
          {tx('analytics.couldNotConnectToYour')}
        </p>
        <Link to="/setup" className="btn btn-primary mt-4">
          {tx('common.goToSettings')}
        </Link>
      </div>
    );
  }

  if (initialLoading && orders.length === 0 && products.length === 0) {
    return (
      <div className="text-center py-12" role="status" aria-live="polite">
        <div
          className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"
          aria-hidden="true"
        ></div>
        <p className="mt-4 text-gray-600 dark:text-gray-400 font-medium">
          {tx('analytics.loadingDashboard')}
        </p>
        <p className="mt-2 text-gray-500 dark:text-gray-500 text-sm max-w-md mx-auto">
          {tx('analytics.gettingYourStoreDataReady')}
        </p>
      </div>
    );
  }

  return (
    <div>
      <LoadingIndicator loadingState={loadingState} />

      <PageHeader
        title={tx('common.dashboard')}
        subtitle={tx('analytics.overviewOfYourWoocommerceStore', currentStore.name)}
        actions={
          <button
            onClick={() => {
              clearCacheForType('orders');
              clearCacheForType('products');
            }}
            className="btn btn-secondary"
            title={tx('analytics.refreshAllData')}
          >
            <RefreshCw className={`w-4 h-4 ${loadingState.isLoading ? 'animate-spin' : ''}`} />
            {tx('pos.refresh')}
          </button>
        }
      />

      <DashboardInsights products={products} orders={orders} />

      <DashboardTodayPerformance dailyStats={dailyStats} formatCurrency={formatCurrency} />

      {/* Period-over-Period KPI Section */}
      {kpiMetrics && (
        <section aria-labelledby="kpi-heading" className="mb-6">
          <div className="flex items-center justify-between mb-4">
            <h2 id="kpi-heading" className="text-lg font-semibold text-gray-900 dark:text-white">
              {tx('analytics.keyMetrics')}
            </h2>
            <div className="segmented">
              {([1, 7, 30] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => setKpiPeriod(p)}
                  className={`segment ${kpiPeriod === p ? 'segment-active' : ''}`}
                >
                  {p === 1
                    ? tx('pos.today')
                    : p === 7
                      ? tx('common.7Days')
                      : tx('analytics.30Days')}
                </button>
              ))}
            </div>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-500 mb-3 -mt-2">
            {tx('analytics.comparing', KPI_PERIOD_LABELS[kpiPeriod])}
          </p>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KPICard
              label={tx('analytics.totalRevenue')}
              value={formatCurrency(kpiMetrics.totalRevenue.current)}
              changePercent={kpiMetrics.totalRevenue.changePercent}
              direction={kpiMetrics.totalRevenue.direction}
              icon={DollarSign}
            />
            <KPICard
              label={tx('pos.orders2')}
              value={String(kpiMetrics.totalOrders.current)}
              changePercent={kpiMetrics.totalOrders.changePercent}
              direction={kpiMetrics.totalOrders.direction}
              icon={ShoppingCart}
            />
            <KPICard
              label={tx('analytics.avgOrderValue')}
              value={formatCurrency(kpiMetrics.avgOrderValue.current)}
              changePercent={kpiMetrics.avgOrderValue.changePercent}
              direction={kpiMetrics.avgOrderValue.direction}
              icon={TrendingUp}
            />
            <KPICard
              label={tx('analytics.newCustomers')}
              value={String(kpiMetrics.newCustomers.current)}
              changePercent={kpiMetrics.newCustomers.changePercent}
              direction={kpiMetrics.newCustomers.direction}
              icon={Users}
            />
          </div>
        </section>
      )}

      <DashboardWeeklyStats
        weeklyStats={weeklyStats}
        pendingOrdersValue={pendingOrdersValue}
        inventoryValue={inventoryValue}
        stats={stats}
        formatCurrency={formatCurrency}
      />

      <DashboardTopProducts topProducts={topProducts} formatCurrency={formatCurrency} />

      {/* Order Status Distribution */}
      {orders.length > 0 && (
        <section aria-labelledby="order-status-heading" className="card p-6 mb-6 transition-colors">
          <h2
            id="order-status-heading"
            className="text-lg font-semibold text-gray-900 dark:text-white mb-4"
          >
            {tx('analytics.orderStatusDistribution')}
          </h2>
          <div className="flex justify-center">
            <div className="w-72 h-72">
              <Suspense fallback={null}>
                <OrderStatusDonut orders={orders} />
              </Suspense>
            </div>
          </div>
        </section>
      )}

      {/* Top Selling Days + Order Funnel */}
      {orders.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
          <section aria-labelledby="top-days-heading" className="card p-6 transition-colors">
            <h2
              id="top-days-heading"
              className="text-lg font-semibold text-gray-900 dark:text-white mb-4"
            >
              {tx('analytics.topSellingDays')}
            </h2>
            <TopSellingDays orders={orders} formatCurrency={formatCurrency} />
          </section>

          <section aria-labelledby="order-funnel-heading" className="card p-6 transition-colors">
            <h2
              id="order-funnel-heading"
              className="text-lg font-semibold text-gray-900 dark:text-white mb-4"
            >
              {tx('analytics.orderFunnel')}
            </h2>
            <OrderFunnel orders={orders} />
          </section>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Quick Actions */}
        <section aria-labelledby="quick-actions-heading" className="card p-6 transition-colors">
          <h2
            id="quick-actions-heading"
            className="text-lg font-semibold text-gray-900 dark:text-white mb-4"
          >
            {tx('analytics.quickActions')}
          </h2>
          <nav aria-label={tx('analytics.quickNavigationLinks')}>
            <ul className="space-y-3">
              <li>
                <Link
                  to="/orders"
                  className="block w-full text-left px-4 py-3 bg-blue-50 dark:bg-blue-900/30 hover:bg-blue-100 dark:hover:bg-blue-900/50 rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500"
                  aria-label={tx('analytics.navigateToOrdersPage')}
                >
                  <span className="font-medium text-blue-900 dark:text-blue-300">
                    {tx('analytics.viewAllOrders')}
                  </span>
                </Link>
              </li>
              <li>
                <Link
                  to="/products"
                  className="block w-full text-left px-4 py-3 bg-green-50 dark:bg-green-900/30 hover:bg-green-100 dark:hover:bg-green-900/50 rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-green-500"
                  aria-label={tx('analytics.navigateToProductsPage')}
                >
                  <span className="font-medium text-green-900 dark:text-green-300">
                    {tx('analytics.manageProducts')}
                  </span>
                </Link>
              </li>
              <li>
                <Link
                  to="/inventory"
                  className="block w-full text-left px-4 py-3 bg-purple-50 dark:bg-purple-900/30 hover:bg-purple-100 dark:hover:bg-purple-900/50 rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-purple-500"
                  aria-label={tx('analytics.navigateToInventoryPage')}
                >
                  <span className="font-medium text-purple-900 dark:text-purple-300">
                    {tx('analytics.checkInventory')}
                  </span>
                </Link>
              </li>
            </ul>
          </nav>
        </section>

        {/* Store Information */}
        <section aria-labelledby="store-info-heading" className="card p-6 transition-colors">
          <h2
            id="store-info-heading"
            className="text-lg font-semibold text-gray-900 dark:text-white mb-4"
          >
            {tx('analytics.storeInformation')}
          </h2>
          <dl className="space-y-3">
            <div>
              <dt className="text-sm text-gray-600 dark:text-gray-400">
                {tx('analytics.storeName')}
              </dt>
              <dd className="font-medium text-gray-900 dark:text-white">{currentStore.name}</dd>
            </div>
            <div>
              <dt className="text-sm text-gray-600 dark:text-gray-400">
                {tx('analytics.storeUrl')}
              </dt>
              <dd className="font-medium text-gray-900 dark:text-white break-all">
                {currentStore.url}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-gray-600 dark:text-gray-400">
                {tx('analytics.connectedSince')}
              </dt>
              <dd className="font-medium text-gray-900 dark:text-white">
                {formatDate(currentStore.createdAt)}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}

export default Dashboard;
