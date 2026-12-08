import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useCache, useTheme } from '../stores';
import { getCurrencyCode } from '../utils/currency';
import type { ChartOptions } from 'chart.js';
import '../utils/chartSetup';
import { useAnalyticsBase } from '../hooks/useAnalyticsBase';
import TimeRangeSelect from '../components/analytics/TimeRangeSelect';
import { formatShortDate as formatDate } from '../utils/dateTime';
import { Bar, Doughnut, Line } from 'react-chartjs-2';
import {
  ShoppingCart,
  CheckCircle,
  Clock,
  XCircle,
  RefreshCw,
  AlertCircle,
  DollarSign,
  TrendingUp,
} from 'lucide-react';
import ExportMenu from '../components/ExportMenu';
import { useReportExport } from '../hooks/useReportExport';
import type { Order } from '../types';
import { tx, wordLabel } from '../utils/i18n';

interface DailyOrderData {
  date: string;
  count: number;
}

interface OrderData {
  totalOrders: number;
  completedOrders: number;
  processingOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  refundedOrders: number;
  failedOrders: number;
  completionRate: number;
  averageOrderValue: number;
  totalRevenue: number;
  todayOrders: number;
  todayRevenue: number;
  thisWeekOrders: number;
  thisWeekRevenue: number;
  pendingValue: number;
  ordersByDay: DailyOrderData[];
  ordersByStatus: Record<string, number>;
  ordersByPaymentMethod: Record<string, number>;
  averageProcessingTime: number;
}

const OrderAnalyticsPage: React.FC = (): React.ReactElement => {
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
  const [orderData, setOrderData] = useState<OrderData>({
    totalOrders: 0,
    completedOrders: 0,
    processingOrders: 0,
    pendingOrders: 0,
    cancelledOrders: 0,
    refundedOrders: 0,
    failedOrders: 0,
    completionRate: 0,
    averageOrderValue: 0,
    totalRevenue: 0,
    todayOrders: 0,
    todayRevenue: 0,
    thisWeekOrders: 0,
    thisWeekRevenue: 0,
    pendingValue: 0,
    ordersByDay: [],
    ordersByStatus: {},
    ordersByPaymentMethod: {},
    averageProcessingTime: 0,
  });

  const calculateOrderMetrics = useCallback(
    (orders: Order[], timeRangeDays: number): void => {
      if (!orders) return;

      const detectedCurrency = getCurrencyCode(orders);
      setCurrencyCode(detectedCurrency);

      const dateThreshold = new Date();
      dateThreshold.setDate(dateThreshold.getDate() - timeRangeDays);

      const filteredOrders = orders.filter((o) => new Date(o.date_created) >= dateThreshold);

      // Count orders by status
      const totalOrders = filteredOrders.length;
      const completedOrders = filteredOrders.filter((o) => o.status === 'completed').length;
      const processingOrders = filteredOrders.filter((o) => o.status === 'processing').length;
      const pendingOrders = filteredOrders.filter((o) => o.status === 'pending').length;
      const cancelledOrders = filteredOrders.filter((o) => o.status === 'cancelled').length;
      const refundedOrders = filteredOrders.filter((o) => o.status === 'refunded').length;
      const failedOrders = filteredOrders.filter((o) => o.status === 'failed').length;

      // Calculate completion rate
      const completionRate = totalOrders > 0 ? (completedOrders / totalOrders) * 100 : 0;

      // Calculate average order value
      const totalRevenue = filteredOrders
        .filter((o) => o.status === 'completed')
        .reduce((sum, order) => sum + parseFloat(order.total || '0'), 0);
      const averageOrderValue = completedOrders > 0 ? totalRevenue / completedOrders : 0;

      // Orders by day
      const dailyData: Record<string, number> = {};
      filteredOrders.forEach((order) => {
        const orderDate = new Date(order.date_created);
        const dateKey = orderDate.toISOString().split('T')[0] ?? '';
        if (dateKey && !dailyData[dateKey]) {
          dailyData[dateKey] = 0;
        }
        if (dateKey && dailyData[dateKey] !== undefined) {
          dailyData[dateKey]++;
        }
      });

      const sortedDates = Object.keys(dailyData).sort();
      const ordersByDay: DailyOrderData[] = sortedDates.map((date) => ({
        date,
        count: dailyData[date] ?? 0,
      }));

      // Orders by status
      const ordersByStatus: Record<string, number> = {
        Completed: completedOrders,
        Processing: processingOrders,
        Pending: pendingOrders,
        Cancelled: cancelledOrders,
        Refunded: refundedOrders,
        Failed: failedOrders,
      };

      // Orders by payment method
      const paymentMethodMap: Record<string, number> = {};
      filteredOrders.forEach((order) => {
        const method = order.payment_method_title || 'Unknown';
        if (!paymentMethodMap[method]) {
          paymentMethodMap[method] = 0;
        }
        paymentMethodMap[method]++;
      });

      // Calculate average processing time (for completed orders)
      const processingTimes: number[] = [];
      filteredOrders
        .filter((o) => o.status === 'completed' && o.date_completed)
        .forEach((order) => {
          const created = new Date(order.date_created);
          const completed = new Date(order.date_completed!);
          const diffHours = (completed.getTime() - created.getTime()) / (1000 * 60 * 60);
          processingTimes.push(diffHours);
        });

      const averageProcessingTime =
        processingTimes.length > 0
          ? processingTimes.reduce((sum, time) => sum + time, 0) / processingTimes.length
          : 0;

      // Calculate additional revenue metrics
      const pendingOrdersList = filteredOrders.filter(
        (o) => o.status === 'pending' || o.status === 'processing'
      );
      const pendingValue = pendingOrdersList.reduce(
        (sum, o) => sum + parseFloat(o.total || '0'),
        0
      );

      // Today's stats
      const now = new Date();
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const todayOrdersList = filteredOrders.filter((o) => new Date(o.date_created) >= todayStart);
      const todayOrders = todayOrdersList.length;
      const todayRevenue = todayOrdersList
        .filter((o) => o.status === 'completed')
        .reduce((sum, o) => sum + parseFloat(o.total || '0'), 0);

      // This week's stats
      const weekStart = new Date(todayStart);
      weekStart.setDate(weekStart.getDate() - 7);
      const thisWeekOrdersList = filteredOrders.filter(
        (o) => new Date(o.date_created) >= weekStart
      );
      const thisWeekOrders = thisWeekOrdersList.length;
      const thisWeekRevenue = thisWeekOrdersList
        .filter((o) => o.status === 'completed')
        .reduce((sum, o) => sum + parseFloat(o.total || '0'), 0);

      setOrderData({
        totalOrders,
        completedOrders,
        processingOrders,
        pendingOrders,
        cancelledOrders,
        refundedOrders,
        failedOrders,
        completionRate,
        averageOrderValue,
        totalRevenue,
        todayOrders,
        todayRevenue,
        thisWeekOrders,
        thisWeekRevenue,
        pendingValue,
        ordersByDay,
        ordersByStatus,
        ordersByPaymentMethod: paymentMethodMap,
        averageProcessingTime,
      });
    },
    [setCurrencyCode]
  );

  const loadOrderAnalytics = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const orders = (await getCachedData('orders')) as Order[] | null;
      if (orders) {
        calculateOrderMetrics(orders, selectedTimeRange);
      }
    } catch {
      // Error loading order analytics - silently handle
    } finally {
      setLoading(false);
    }
  }, [getCachedData, calculateOrderMetrics, selectedTimeRange]);

  useEffect(() => {
    void Promise.resolve().then(loadOrderAnalytics);
  }, [loadOrderAnalytics]);

  const formatProcessingTime = (hours: number): string => {
    if (hours < 1) {
      return tx('rest.minutes', Math.round(hours * 60));
    } else if (hours < 24) {
      return tx('rest.hours', hours.toFixed(1));
    } else {
      return tx('rest.days', (hours / 24).toFixed(1));
    }
  };

  // Chart data
  const ordersTrendData = {
    labels: orderData.ordersByDay.map((d) => formatDate(d.date)),
    datasets: [
      {
        label: tx('pos.orders2'),
        data: orderData.ordersByDay.map((d) => d.count),
        borderColor: 'rgb(59, 130, 246)',
        backgroundColor: 'rgba(59, 130, 246, 0.1)',
        tension: 0.4,
      },
    ],
  };

  const statusDistributionData = {
    labels: Object.keys(orderData.ordersByStatus),
    datasets: [
      {
        data: Object.values(orderData.ordersByStatus),
        backgroundColor: [
          'rgba(34, 197, 94, 0.7)',
          'rgba(59, 130, 246, 0.7)',
          'rgba(251, 191, 36, 0.7)',
          'rgba(239, 68, 68, 0.7)',
          'rgba(168, 85, 247, 0.7)',
          'rgba(107, 114, 128, 0.7)',
        ],
        borderColor: [
          'rgb(34, 197, 94)',
          'rgb(59, 130, 246)',
          'rgb(251, 191, 36)',
          'rgb(239, 68, 68)',
          'rgb(168, 85, 247)',
          'rgb(107, 114, 128)',
        ],
        borderWidth: 1,
      },
    ],
  };

  const paymentMethodData = {
    labels: Object.keys(orderData.ordersByPaymentMethod),
    datasets: [
      {
        label: tx('pos.orders2'),
        data: Object.values(orderData.ordersByPaymentMethod),
        backgroundColor: 'rgba(34, 197, 94, 0.7)',
        borderColor: 'rgb(34, 197, 94)',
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

  const orderStatusData = Object.entries(orderData.ordersByStatus).map(([status, count]) => ({
    status,
    count: String(count),
  })) as Record<string, unknown>[];

  const { handleExportCSV, handleExportPDF, handlePrint } = useReportExport({
    reportName: wordLabel('Order Analytics'),
    filenamePrefix: 'order-analytics',
    timeRange: timeRangeLabel,
    summaryMetrics: [
      { label: tx('orders.totalOrders'), value: String(orderData.totalOrders) },
      { label: tx('status.completed'), value: String(orderData.completedOrders) },
      { label: tx('status.processing'), value: String(orderData.processingOrders) },
      { label: tx('status.pending'), value: String(orderData.pendingOrders) },
      { label: tx('status.cancelled'), value: String(orderData.cancelledOrders) },
      { label: tx('analytics.completionRate'), value: `${orderData.completionRate.toFixed(1)}%` },
    ],
    columns: [
      { key: 'status', label: tx('orders.status') },
      { key: 'count', label: tx('products.count') },
    ],
    data: orderStatusData,
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-gray-500 dark:text-gray-400">
          {tx('analytics.loadingOrderAnalytics')}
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
            {tx('analytics.orderAnalytics')}
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {tx('analytics.comprehensiveAnalysisOfYourOrder')}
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
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('orders.totalOrders')}
            </div>
            <ShoppingCart className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">
            {orderData.totalOrders}
          </div>
          <div className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {tx('analytics.inSelectedPeriod')}
          </div>
        </div>

        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('status.completed')}
            </div>
            <CheckCircle className="w-5 h-5 text-green-600 dark:text-green-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-green-600 dark:text-green-400">
            {orderData.completedOrders}
          </div>
          <div className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {tx('analytics.completionRate2', orderData.completionRate.toFixed(1))}
          </div>
        </div>

        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('status.processing')}
            </div>
            <RefreshCw className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-blue-600 dark:text-blue-400">
            {orderData.processingOrders}
          </div>
          <div className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {tx('analytics.activeOrders')}
          </div>
        </div>

        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('status.pending')}
            </div>
            <Clock className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-yellow-600 dark:text-yellow-400">
            {orderData.pendingOrders}
          </div>
          <div className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {tx('analytics.awaitingAction')}
          </div>
        </div>
      </div>

      {/* Additional Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.avgOrderValue2')}
            </div>
            <ShoppingCart className="w-5 h-5 text-green-600 dark:text-green-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-gray-900 dark:text-white">
            {formatCurrency(orderData.averageOrderValue)}
          </div>
        </div>

        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.avgProcessingTime')}
            </div>
            <Clock className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-gray-900 dark:text-white">
            {formatProcessingTime(orderData.averageProcessingTime)}
          </div>
        </div>

        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.issues')}
            </div>
            <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-red-600 dark:text-red-400">
            {orderData.cancelledOrders + orderData.refundedOrders + orderData.failedOrders}
          </div>
          <div className="mt-1 text-xs text-gray-600 dark:text-gray-400">
            {tx(
              'analytics.text',
              orderData.cancelledOrders,
              orderData.refundedOrders,
              orderData.failedOrders
            )}
          </div>
        </div>
      </div>

      {/* Revenue & Activity Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.totalRevenue')}
            </div>
            <DollarSign className="w-5 h-5 text-green-600 dark:text-green-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-green-600 dark:text-green-400">
            {formatCurrency(orderData.totalRevenue)}
          </div>
          <div className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {tx('analytics.fromCompletedOrders')}
          </div>
        </div>

        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.pendingValue')}
            </div>
            <Clock className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-yellow-600 dark:text-yellow-400">
            {formatCurrency(orderData.pendingValue)}
          </div>
          <div className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {tx('analytics.pendingProcessingOrders')}
          </div>
        </div>

        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.thisWeekRevenue')}
            </div>
            <TrendingUp className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-blue-600 dark:text-blue-400">
            {formatCurrency(orderData.thisWeekRevenue)}
          </div>
          <div className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {tx('analytics.ordersThisWeek', orderData.thisWeekOrders)}
          </div>
        </div>
      </div>

      {/* Today's Activity */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.ordersToday')}
            </div>
            <ShoppingCart className="w-5 h-5 text-purple-600 dark:text-purple-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-purple-600 dark:text-purple-400">
            {orderData.todayOrders}
          </div>
          <div className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {tx('analytics.ordersPlacedToday')}
          </div>
        </div>

        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.revenueToday')}
            </div>
            <DollarSign className="w-5 h-5 text-purple-600 dark:text-purple-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-purple-600 dark:text-purple-400">
            {formatCurrency(orderData.todayRevenue)}
          </div>
          <div className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {tx('analytics.fromCompletedOrdersToday')}
          </div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6">
        {/* Orders Trend */}
        <div className="card p-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            {tx('analytics.orderTrend', timeRangeLabel)}
          </h2>
          <Line data={ordersTrendData} options={chartOptions} />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Status Distribution */}
        <div className="card p-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            {tx('analytics.orderStatusDistribution')}
          </h2>
          <div className="flex justify-center">
            <div className="w-80 h-80">
              <Doughnut data={statusDistributionData} options={chartOptions} />
            </div>
          </div>
        </div>

        {/* Payment Methods */}
        <div className="card p-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            {tx('analytics.ordersByPaymentMethod')}
          </h2>
          {Object.keys(orderData.ordersByPaymentMethod).length > 0 ? (
            <Bar data={paymentMethodData} options={chartOptions} />
          ) : (
            <div className="text-center text-gray-500 dark:text-gray-400 py-8">
              {tx('analytics.noPaymentMethodDataAvailable')}
            </div>
          )}
        </div>
      </div>

      {/* Status Breakdown Table */}
      <div className="card p-6">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          {tx('analytics.detailedStatusBreakdown')}
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          <div className="text-center p-4 bg-green-50 dark:bg-green-900/30 rounded-lg">
            <CheckCircle className="w-8 h-8 mx-auto mb-2 text-green-600 dark:text-green-400" />
            <div className="text-2xl font-bold text-green-600 dark:text-green-400">
              {orderData.completedOrders}
            </div>
            <div className="text-sm text-gray-600 dark:text-gray-400">{tx('status.completed')}</div>
          </div>
          <div className="text-center p-4 bg-blue-50 dark:bg-blue-900/30 rounded-lg">
            <RefreshCw className="w-8 h-8 mx-auto mb-2 text-blue-600 dark:text-blue-400" />
            <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">
              {orderData.processingOrders}
            </div>
            <div className="text-sm text-gray-600 dark:text-gray-400">
              {tx('status.processing')}
            </div>
          </div>
          <div className="text-center p-4 bg-yellow-50 dark:bg-yellow-900/30 rounded-lg">
            <Clock className="w-8 h-8 mx-auto mb-2 text-yellow-600 dark:text-yellow-400" />
            <div className="text-2xl font-bold text-yellow-600 dark:text-yellow-400">
              {orderData.pendingOrders}
            </div>
            <div className="text-sm text-gray-600 dark:text-gray-400">{tx('status.pending')}</div>
          </div>
          <div className="text-center p-4 bg-red-50 dark:bg-red-900/30 rounded-lg">
            <XCircle className="w-8 h-8 mx-auto mb-2 text-red-600 dark:text-red-400" />
            <div className="text-2xl font-bold text-red-600 dark:text-red-400">
              {orderData.cancelledOrders}
            </div>
            <div className="text-sm text-gray-600 dark:text-gray-400">{tx('status.cancelled')}</div>
          </div>
          <div className="text-center p-4 bg-purple-50 dark:bg-purple-900/30 rounded-lg">
            <RefreshCw className="w-8 h-8 mx-auto mb-2 text-purple-600 dark:text-purple-400" />
            <div className="text-2xl font-bold text-purple-600 dark:text-purple-400">
              {orderData.refundedOrders}
            </div>
            <div className="text-sm text-gray-600 dark:text-gray-400">{tx('status.refunded')}</div>
          </div>
          <div className="text-center p-4 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
            <AlertCircle className="w-8 h-8 mx-auto mb-2 text-gray-600 dark:text-gray-400" />
            <div className="text-2xl font-bold text-gray-600 dark:text-gray-400">
              {orderData.failedOrders}
            </div>
            <div className="text-sm text-gray-600 dark:text-gray-400">{tx('status.failed')}</div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default OrderAnalyticsPage;
