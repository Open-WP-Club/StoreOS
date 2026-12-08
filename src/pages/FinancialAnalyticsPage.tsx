import { getAppLocale } from '../utils/dateTime';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useCache, useStoreConfig, useTheme } from '../stores';
import { getCurrencyCode } from '../utils/currency';
import type { ChartOptions } from 'chart.js';
import '../utils/chartSetup';
import { useAnalyticsBase } from '../hooks/useAnalyticsBase';
import TimeRangeSelect from '../components/analytics/TimeRangeSelect';
import { formatShortDate as formatDate } from '../utils/dateTime';
import { Bar, Line, Doughnut } from 'react-chartjs-2';
import { DollarSign, TrendingUp, CreditCard, ArrowUp, ArrowDown } from 'lucide-react';
import ExportMenu from '../components/ExportMenu';
import { useReportExport } from '../hooks/useReportExport';
import type { Order, Product } from '../types';
import useAppSettings from '../stores/appSettingsStore';
import { t, wordLabel } from '../utils/i18n';
import {
  computeProfit,
  ordersWithRefunds,
  refundedAmount,
  type ProfitReport,
} from '../utils/profitReport';
import { loadRefundDetails } from '../utils/refundDetails';
import { tx } from '../utils/i18n';

interface DailyRevenueData {
  date: string;
  revenue: number;
}

interface MonthlyRevenueData {
  month: string;
  revenue: number;
}

interface FinancialData {
  totalRevenue: number;
  netRevenue: number;
  refunds: number;
  shipping: number;
  taxes: number;
  discounts: number;
  revenueByDay: DailyRevenueData[];
  revenueByMonth: MonthlyRevenueData[];
  revenueByPaymentMethod: Record<string, number>;
  averageTransactionValue: number;
  growthRate: number;
  revenueBreakdown: Record<string, number>;
}

const FinancialAnalyticsPage: React.FC = (): React.ReactElement => {
  const getCachedData = useCache((state) => state.getCachedData);
  const theme = useTheme((state) => state.theme);

  const [loading, setLoading] = useState<boolean>(true);
  const {
    setCurrencyCode,
    selectedTimeRange,
    handleTimeRangeChange,
    timeRangeLabel,
    formatCurrency,
  } = useAnalyticsBase();
  const [profit, setProfit] = useState<ProfitReport | null>(null);
  const language = useAppSettings((state) => state.language);
  const getCurrentStore = useStoreConfig((state) => state.getCurrentStore);
  const loadSeq = useRef(0);
  const [financialData, setFinancialData] = useState<FinancialData>({
    totalRevenue: 0,
    netRevenue: 0,
    refunds: 0,
    shipping: 0,
    taxes: 0,
    discounts: 0,
    revenueByDay: [],
    revenueByMonth: [],
    revenueByPaymentMethod: {},
    averageTransactionValue: 0,
    growthRate: 0,
    revenueBreakdown: {},
  });

  const calculateFinancialMetrics = useCallback(
    (orders: Order[], timeRangeDays: number): void => {
      if (!orders) return;

      const detectedCurrency = getCurrencyCode(orders);
      setCurrencyCode(detectedCurrency);

      const dateThreshold = new Date();
      dateThreshold.setDate(dateThreshold.getDate() - timeRangeDays);

      const filteredOrders = orders.filter((o) => new Date(o.date_created) >= dateThreshold);

      // Calculate previous period for growth comparison
      const previousPeriodThreshold = new Date();
      previousPeriodThreshold.setDate(previousPeriodThreshold.getDate() - timeRangeDays * 2);
      const previousPeriodOrders = orders.filter((o) => {
        const orderDate = new Date(o.date_created);
        return orderDate >= previousPeriodThreshold && orderDate < dateThreshold;
      });

      // Calculate total revenue from completed orders
      const completedOrders = filteredOrders.filter((o) => o.status === 'completed');
      const totalRevenue = completedOrders.reduce(
        (sum, order) => sum + parseFloat(order.total || '0'),
        0
      );

      // Calculate refunds
      const refundedOrders = filteredOrders.filter((o) => o.status === 'refunded');
      const fullRefunds = refundedOrders.reduce(
        (sum, order) => sum + parseFloat(order.total || '0'),
        0
      );
      const partialRefunds = completedOrders.reduce((sum, o) => sum + refundedAmount(o), 0);
      const refunds = fullRefunds + partialRefunds;

      // Calculate shipping, taxes, and discounts
      let shipping = 0;
      let taxes = 0;
      let discounts = 0;

      completedOrders.forEach((order) => {
        shipping += parseFloat(order.shipping_total || '0');
        taxes += parseFloat(order.total_tax || '0');
        discounts += parseFloat(order.discount_total || '0');
      });

      // Fully refunded orders are not in totalRevenue, so only partial refunds are subtracted
      const netRevenue = totalRevenue - partialRefunds;

      // Calculate growth rate
      const previousRevenue = previousPeriodOrders
        .filter((o) => o.status === 'completed')
        .reduce((sum, order) => sum + parseFloat(order.total || '0'), 0);
      const growthRate =
        previousRevenue > 0 ? ((totalRevenue - previousRevenue) / previousRevenue) * 100 : 0;

      // Revenue by day
      const dailyData: Record<string, number> = {};
      completedOrders.forEach((order) => {
        const orderDate = new Date(order.date_created);
        const dateKey = orderDate.toISOString().split('T')[0] ?? '';
        if (dateKey && !dailyData[dateKey]) {
          dailyData[dateKey] = 0;
        }
        if (dateKey && dailyData[dateKey] !== undefined) {
          dailyData[dateKey] += parseFloat(order.total || '0');
        }
      });

      const sortedDates = Object.keys(dailyData).sort();
      const revenueByDay: DailyRevenueData[] = sortedDates.map((date) => ({
        date,
        revenue: dailyData[date] ?? 0,
      }));

      // Revenue by month
      const monthlyData: Record<string, number> = {};
      completedOrders.forEach((order) => {
        const orderDate = new Date(order.date_created);
        const monthKey = `${orderDate.getFullYear()}-${String(orderDate.getMonth() + 1).padStart(2, '0')}`;
        if (!monthlyData[monthKey]) {
          monthlyData[monthKey] = 0;
        }
        monthlyData[monthKey] += parseFloat(order.total || '0');
      });

      const revenueByMonth: MonthlyRevenueData[] = Object.keys(monthlyData)
        .sort()
        .map((month) => ({
          month,
          revenue: monthlyData[month] ?? 0,
        }));

      // Revenue by payment method
      const paymentMethodMap: Record<string, number> = {};
      completedOrders.forEach((order) => {
        const method = order.payment_method_title || 'Unknown';
        if (!paymentMethodMap[method]) {
          paymentMethodMap[method] = 0;
        }
        paymentMethodMap[method] += parseFloat(order.total || '0');
      });

      // Calculate average transaction value
      const averageTransactionValue =
        completedOrders.length > 0 ? totalRevenue / completedOrders.length : 0;

      // Revenue breakdown
      const productRevenue = totalRevenue - shipping - taxes;
      const revenueBreakdown: Record<string, number> = {
        'Product Sales': productRevenue,
        Shipping: shipping,
        Taxes: taxes,
      };

      setFinancialData({
        totalRevenue,
        netRevenue,
        refunds,
        shipping,
        taxes,
        discounts,
        revenueByDay,
        revenueByMonth,
        revenueByPaymentMethod: paymentMethodMap,
        averageTransactionValue,
        growthRate,
        revenueBreakdown,
      });
    },
    [setCurrencyCode]
  );

  const loadFinancialAnalytics = useCallback(async (): Promise<void> => {
    const seq = ++loadSeq.current;
    try {
      const orders = (await getCachedData('orders')) as Order[] | null;
      if (orders) {
        calculateFinancialMetrics(orders, selectedTimeRange);
        const products = ((await getCachedData('products')) ?? []) as Product[];
        const since = new Date();
        since.setDate(since.getDate() - selectedTimeRange);
        setProfit(computeProfit(orders, products, since));
        // Show the estimate at once, then replace it with exact refund lines.
        const refunded = ordersWithRefunds(orders, since);
        const store = refunded.length ? getCurrentStore() : null;
        if (store) {
          setLoading(false);
          const refunds = await loadRefundDetails(store, refunded);
          if (seq === loadSeq.current) {
            setProfit(computeProfit(orders, products, since, refunds));
          }
        }
      }
    } catch {
      // Error loading financial analytics - silently handle
    } finally {
      setLoading(false);
    }
  }, [getCachedData, getCurrentStore, calculateFinancialMetrics, selectedTimeRange]);

  useEffect(() => {
    void Promise.resolve().then(() => loadFinancialAnalytics());
  }, [loadFinancialAnalytics]);

  const formatMonth = (monthString: string): string => {
    const parts = monthString.split('-');
    const year = parts[0] ?? '2024';
    const month = parts[1] ?? '01';
    const date = new Date(parseInt(year), parseInt(month) - 1);
    return date.toLocaleDateString(getAppLocale(), { year: 'numeric', month: 'short' });
  };

  // Chart data
  const revenueTrendData = {
    labels:
      selectedTimeRange <= 30
        ? financialData.revenueByDay.map((d) => formatDate(d.date))
        : financialData.revenueByMonth.map((d) => formatMonth(d.month)),
    datasets: [
      {
        label: tx('analytics.revenue'),
        data:
          selectedTimeRange <= 30
            ? financialData.revenueByDay.map((d) => d.revenue)
            : financialData.revenueByMonth.map((d) => d.revenue),
        borderColor: 'rgb(34, 197, 94)',
        backgroundColor: 'rgba(34, 197, 94, 0.1)',
        tension: 0.4,
      },
    ],
  };

  const paymentMethodData = {
    labels: Object.keys(financialData.revenueByPaymentMethod),
    datasets: [
      {
        label: tx('analytics.revenue'),
        data: Object.values(financialData.revenueByPaymentMethod),
        backgroundColor: 'rgba(59, 130, 246, 0.7)',
        borderColor: 'rgb(59, 130, 246)',
        borderWidth: 1,
      },
    ],
  };

  const revenueBreakdownData = {
    labels: Object.keys(financialData.revenueBreakdown),
    datasets: [
      {
        data: Object.values(financialData.revenueBreakdown),
        backgroundColor: [
          'rgba(34, 197, 94, 0.7)',
          'rgba(59, 130, 246, 0.7)',
          'rgba(251, 191, 36, 0.7)',
        ],
        borderColor: ['rgb(34, 197, 94)', 'rgb(59, 130, 246)', 'rgb(251, 191, 36)'],
        borderWidth: 1,
      },
    ],
  };

  const chartOptions = useMemo(
    () =>
      ({
        responsive: true,
        maintainAspectRatio: true,
        plugins: {
          legend: {
            position: 'top' as const,
            labels: {
              color: theme === 'dark' ? '#e5e7eb' : '#374151',
            },
          },
          tooltip: {
            backgroundColor: theme === 'dark' ? '#1f2937' : 'rgba(0,0,0,0.8)',
            titleColor: theme === 'dark' ? '#f9fafb' : '#ffffff',
            bodyColor: theme === 'dark' ? '#d1d5db' : '#ffffff',
          },
        },
        scales: {
          x: {
            ticks: { color: theme === 'dark' ? '#9ca3af' : '#6b7280' },
            grid: { color: theme === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)' },
          },
          y: {
            ticks: { color: theme === 'dark' ? '#9ca3af' : '#6b7280' },
            grid: { color: theme === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)' },
          },
        },
      }) satisfies ChartOptions<'line'>,
    [theme]
  );

  const financialSummaryData = [
    { metric: wordLabel('Gross Revenue'), amount: formatCurrency(financialData.totalRevenue) },
    { metric: wordLabel('Net Revenue'), amount: formatCurrency(financialData.netRevenue) },
    { metric: wordLabel('Shipping'), amount: formatCurrency(financialData.shipping) },
    { metric: wordLabel('Taxes'), amount: formatCurrency(financialData.taxes) },
    { metric: wordLabel('Discounts'), amount: formatCurrency(financialData.discounts) },
    { metric: wordLabel('Refunds'), amount: formatCurrency(financialData.refunds) },
  ] as Record<string, unknown>[];

  const { handleExportCSV, handleExportPDF, handlePrint } = useReportExport({
    reportName: wordLabel('Financial Analytics'),
    filenamePrefix: 'financial-analytics',
    timeRange: timeRangeLabel,
    summaryMetrics: [
      { label: tx('analytics.totalRevenue'), value: formatCurrency(financialData.totalRevenue) },
      { label: tx('analytics.netRevenue'), value: formatCurrency(financialData.netRevenue) },
      { label: tx('orders.shipping'), value: formatCurrency(financialData.shipping) },
      { label: tx('analytics.taxes'), value: formatCurrency(financialData.taxes) },
      { label: tx('analytics.refunds'), value: formatCurrency(financialData.refunds) },
      ...(profit
        ? [
            { label: tx('analytics.grossProfit'), value: formatCurrency(profit.grossProfit) },
            {
              label: tx('analytics.grossMargin'),
              value: profit.margin === null ? '-' : `${profit.margin.toFixed(1)}%`,
            },
          ]
        : []),
    ],
    columns: [
      { key: 'metric', label: tx('analytics.metric') },
      { key: 'amount', label: tx('pos.amount') },
    ],
    data: financialSummaryData,
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-gray-500 dark:text-gray-400">
          {tx('analytics.loadingFinancialAnalytics')}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap justify-between items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
            {tx('analytics.financialAnalytics')}
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {tx('analytics.comprehensiveFinancialPerformanceAndRevenue')}
          </p>
        </div>

        {/* Time Range Selector + Export */}
        <div className="flex items-center gap-3">
          <TimeRangeSelect value={selectedTimeRange} onChange={handleTimeRangeChange} />
          <ExportMenu
            onExportCSV={handleExportCSV}
            onExportPDF={handleExportPDF}
            onPrint={handlePrint}
            disabled={loading}
          />
        </div>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.totalRevenue')}
            </div>
            <DollarSign className="w-5 h-5 text-green-600 dark:text-green-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">
            {formatCurrency(financialData.totalRevenue)}
          </div>
          <div className="mt-1 flex items-center gap-2">
            {financialData.growthRate >= 0 ? (
              <ArrowUp className="w-4 h-4 text-green-600" />
            ) : (
              <ArrowDown className="w-4 h-4 text-red-600" />
            )}
            <span
              className={`text-sm font-medium ${financialData.growthRate >= 0 ? 'text-green-600' : 'text-red-600'}`}
            >
              {Math.abs(financialData.growthRate).toFixed(1)}%
            </span>
            <span className="text-sm text-gray-600 dark:text-gray-400">
              {tx('analytics.vsPreviousPeriod')}
            </span>
          </div>
        </div>

        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.netRevenue')}
            </div>
            <TrendingUp className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">
            {formatCurrency(financialData.netRevenue)}
          </div>
          <div className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {tx('analytics.afterRefunds')}
          </div>
        </div>

        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.avgTransaction')}
            </div>
            <CreditCard className="w-5 h-5 text-purple-600 dark:text-purple-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">
            {formatCurrency(financialData.averageTransactionValue)}
          </div>
          <div className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {tx('analytics.perCompletedOrder')}
          </div>
        </div>
      </div>

      {/* Financial Breakdown */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card p-6">
          <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
            {tx('analytics.shippingRevenue')}
          </div>
          <div className="mt-2 text-2xl font-bold text-blue-600 dark:text-blue-400">
            {formatCurrency(financialData.shipping)}
          </div>
        </div>

        <div className="card p-6">
          <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
            {tx('analytics.taxCollected')}
          </div>
          <div className="mt-2 text-2xl font-bold text-yellow-600 dark:text-yellow-400">
            {formatCurrency(financialData.taxes)}
          </div>
        </div>

        <div className="card p-6">
          <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
            {tx('analytics.discountsGiven')}
          </div>
          <div className="mt-2 text-2xl font-bold text-orange-600 dark:text-orange-400">
            {formatCurrency(financialData.discounts)}
          </div>
        </div>

        <div className="card p-6">
          <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
            {tx('analytics.refunds')}
          </div>
          <div className="mt-2 text-2xl font-bold text-red-600 dark:text-red-400">
            {formatCurrency(financialData.refunds)}
          </div>
        </div>
      </div>

      {/* Profit (cost of goods) */}
      {profit && (
        <div className="card p-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
            {tx('analytics.grossProfit2', timeRangeLabel)}
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
            {tx('analytics.completedOrdersOnlyCancelledRefunded', t('profitRefundNote', language))}
          </p>
          {profit.estimatedRefunds > 0 && (
            <p role="status" className="text-sm text-amber-700 dark:text-amber-400 mb-4">
              {t('profitRefundEstimated', language).replace(
                '{count}',
                String(profit.estimatedRefunds)
              )}
            </p>
          )}
          {profit.missingCost > 0 && (
            <p role="status" className="text-sm text-amber-700 dark:text-amber-400 mb-4">
              {t('profitMissingCost', language).replace('{count}', String(profit.missingCost))}
            </p>
          )}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            {[
              [wordLabel('Revenue'), formatCurrency(profit.revenue)],
              ['COGS', formatCurrency(profit.cogs)],
              [wordLabel('Gross Profit'), formatCurrency(profit.grossProfit)],
              [wordLabel('Margin'), profit.margin === null ? '-' : `${profit.margin.toFixed(1)}%`],
            ].map(([label, value]) => (
              <div key={label}>
                <div className="text-sm text-gray-500 dark:text-gray-400">{label}</div>
                <div className="text-2xl font-bold text-gray-900 dark:text-white">{value}</div>
              </div>
            ))}
          </div>
          {profit.products.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {[
                { title: tx('analytics.topProductsByProfit'), rows: profit.products.slice(0, 5) },
                {
                  title: tx('analytics.bottomProductsByProfit'),
                  rows: profit.products.slice(-5).reverse(),
                },
              ].map(({ title, rows }) => (
                <div key={title} className="overflow-x-auto">
                  <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                    {title}
                  </h3>
                  <table className="min-w-full text-sm divide-y divide-gray-200 dark:divide-gray-700 [&_td+td]:pl-3 [&_th+th]:pl-3">
                    <thead className="text-xs text-gray-500 dark:text-gray-400 uppercase">
                      <tr>
                        <th scope="col" className="py-2 text-left">
                          {tx('orders.product')}
                        </th>
                        <th scope="col" className="py-2 text-right">
                          {tx('analytics.profit')}
                        </th>
                        <th scope="col" className="py-2 text-right">
                          {tx('products.margin')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                      {rows.map((p) => (
                        <tr key={p.productId}>
                          <td className="py-2 text-gray-900 dark:text-white">{p.name}</td>
                          <td className="py-2 text-right text-gray-900 dark:text-white">
                            {formatCurrency(p.profit)}
                          </td>
                          <td className="py-2 text-right text-gray-600 dark:text-gray-400">
                            {p.margin === null ? '-' : `${p.margin.toFixed(1)}%`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Revenue Trend Chart */}
      <div className="card p-6">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          {tx('analytics.revenueTrend', timeRangeLabel)}
        </h2>
        <Line data={revenueTrendData} options={chartOptions} />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Revenue by Payment Method */}
        <div className="card p-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            {tx('analytics.revenueByPaymentMethod')}
          </h2>
          {Object.keys(financialData.revenueByPaymentMethod).length > 0 ? (
            <Bar data={paymentMethodData} options={chartOptions} />
          ) : (
            <div className="text-center text-gray-500 dark:text-gray-400 py-8">
              {tx('analytics.noPaymentMethodDataAvailable')}
            </div>
          )}
        </div>

        {/* Revenue Breakdown */}
        <div className="card p-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            {tx('analytics.revenueComposition')}
          </h2>
          <div className="flex justify-center">
            <div className="w-80 h-80">
              <Doughnut data={revenueBreakdownData} options={chartOptions} />
            </div>
          </div>
        </div>
      </div>

      {/* Financial Summary Table */}
      <div className="card p-6">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          {tx('analytics.financialSummary')}
        </h2>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
            <thead className="bg-gray-50 dark:bg-gray-700/50">
              <tr>
                <th
                  scope="col"
                  className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider"
                >
                  {tx('analytics.metric')}
                </th>
                <th
                  scope="col"
                  className="px-6 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider"
                >
                  {tx('pos.amount')}
                </th>
              </tr>
            </thead>
            <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
              <tr className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 dark:text-white">
                  {tx('analytics.grossRevenue')}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-right font-semibold text-green-600 dark:text-green-400">
                  {formatCurrency(financialData.totalRevenue)}
                </td>
              </tr>
              <tr className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                  {tx('analytics.refunds')}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-right text-red-600 dark:text-red-400">
                  - {formatCurrency(financialData.refunds)}
                </td>
              </tr>
              <tr className="hover:bg-gray-50 dark:hover:bg-gray-700/50 border-t-2 border-gray-300 dark:border-gray-600">
                <td className="px-6 py-4 whitespace-nowrap text-sm font-bold text-gray-900 dark:text-white">
                  {tx('analytics.netRevenue')}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-right font-bold text-blue-600 dark:text-blue-400">
                  {formatCurrency(financialData.netRevenue)}
                </td>
              </tr>
              <tr className="hover:bg-gray-50 dark:hover:bg-gray-700/50 border-t border-gray-200 dark:border-gray-700">
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                  {tx('analytics.shippingRevenue')}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-right text-gray-600 dark:text-gray-400">
                  {formatCurrency(financialData.shipping)}
                </td>
              </tr>
              <tr className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                  {tx('analytics.taxCollected')}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-right text-gray-600 dark:text-gray-400">
                  {formatCurrency(financialData.taxes)}
                </td>
              </tr>
              <tr className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                  {tx('analytics.discountsApplied')}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-right text-orange-600 dark:text-orange-400">
                  {formatCurrency(financialData.discounts)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default FinancialAnalyticsPage;
