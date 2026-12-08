import { isLowButInStock, isOutOfStock } from '../utils/stock';
import React, { useState, useCallback, useMemo } from 'react';
import { useCache, useTheme, useSettings } from '../stores';
import { getCurrencyCode } from '../utils/currency';
import type { ChartOptions } from 'chart.js';
import '../utils/chartSetup';
import { useAnalyticsBase } from '../hooks/useAnalyticsBase';
import TimeRangeSelect from '../components/analytics/TimeRangeSelect';
import { Bar, Doughnut } from 'react-chartjs-2';
import {
  Package,
  DollarSign,
  AlertTriangle,
  Box,
  Tag,
  ImageOff,
  FileText,
  Hash,
} from 'lucide-react';
import ExportMenu from '../components/ExportMenu';
import { useReportExport } from '../hooks/useReportExport';
import type { Order, Product, OrderLineItem } from '../types';
import { tx, wordLabel } from '../utils/i18n';

interface ProductPerformance {
  id: number;
  name: string;
  revenue: number;
  quantity: number;
  orders: number;
}

interface CategoryPerformance {
  count: number;
  revenue: number;
}

interface ProductData {
  totalProducts: number;
  inStock: number;
  lowStock: number;
  outOfStock: number;
  inventoryValue: number;
  avgPrice: number;
  onSale: number;
  noImages: number;
  draft: number;
  missingSku: number;
  topProducts: ProductPerformance[];
  worstPerformers: ProductPerformance[];
  categoryPerformance: Record<string, CategoryPerformance>;
  stockDistribution: Record<string, number>;
}

const ProductAnalyticsPage: React.FC = (): React.ReactElement => {
  const getCachedData = useCache((state) => state.getCachedData);
  const theme = useTheme((state) => state.theme);
  const lowStockThreshold = useSettings((state) => state.lowStockThreshold);

  const [loading, setLoading] = useState<boolean>(true);
  const {
    setCurrencyCode,
    selectedTimeRange,
    handleTimeRangeChange,
    timeRangeLabel,
    formatCurrency,
  } = useAnalyticsBase();
  const [productData, setProductData] = useState<ProductData>({
    totalProducts: 0,
    inStock: 0,
    lowStock: 0,
    outOfStock: 0,
    inventoryValue: 0,
    avgPrice: 0,
    onSale: 0,
    noImages: 0,
    draft: 0,
    missingSku: 0,
    topProducts: [],
    worstPerformers: [],
    categoryPerformance: {},
    stockDistribution: {},
  });

  const calculateProductMetrics = useCallback(
    (orders: Order[] | null, products: Product[], timeRangeDays: number): void => {
      if (!products) return;

      const detectedCurrency = orders ? getCurrencyCode(orders) : 'USD';
      setCurrencyCode(detectedCurrency);

      const dateThreshold = new Date();
      dateThreshold.setDate(dateThreshold.getDate() - timeRangeDays);

      const filteredOrders = orders
        ? orders.filter((o) => new Date(o.date_created) >= dateThreshold)
        : [];

      // Calculate stock metrics
      const inStock = products.filter((p) => p.stock_status === 'instock').length;
      const lowStock = products.filter((p) =>
        isLowButInStock(p.stock_quantity, lowStockThreshold)
      ).length;
      const outOfStock = products.filter(isOutOfStock).length;
      const inventoryValue = products.reduce((sum, p) => {
        const price = parseFloat(p.price || '0');
        const quantity = parseInt(String(p.stock_quantity || 0));
        return sum + price * quantity;
      }, 0);

      // Calculate additional metrics
      const pricesArray = products.map((p) => parseFloat(p.price || '0')).filter((p) => p > 0);
      const avgPrice =
        pricesArray.length > 0 ? pricesArray.reduce((a, b) => a + b, 0) / pricesArray.length : 0;
      const onSale = products.filter((p) => p.sale_price && parseFloat(p.sale_price) > 0).length;
      const noImages = products.filter((p) => !p.images || p.images.length === 0).length;
      const draft = products.filter((p) => p.status === 'draft' || p.status === 'pending').length;
      const missingSku = products.filter((p) => !p.sku || p.sku.trim() === '').length;

      // Calculate product performance from orders
      const productPerformance: Record<number, ProductPerformance> = {};
      filteredOrders.forEach((order) => {
        if (order.line_items && Array.isArray(order.line_items)) {
          order.line_items.forEach((item: OrderLineItem) => {
            const productId = item.product_id;
            if (!productPerformance[productId]) {
              productPerformance[productId] = {
                id: productId,
                name: item.name,
                revenue: 0,
                quantity: 0,
                orders: 0,
              };
            }
            if (order.status === 'completed') {
              productPerformance[productId].revenue += parseFloat(item.total || '0');
              productPerformance[productId].quantity += parseInt(String(item.quantity || 0));
              productPerformance[productId].orders += 1;
            }
          });
        }
      });

      const performanceArray = Object.values(productPerformance);

      // Top products by revenue
      const topProducts = [...performanceArray].sort((a, b) => b.revenue - a.revenue).slice(0, 10);

      // Worst performers (products with low sales)
      const worstPerformers = [...performanceArray]
        .sort((a, b) => a.revenue - b.revenue)
        .slice(0, 10);

      // Category performance
      const categoryMap: Record<string, CategoryPerformance> = {};
      products.forEach((product) => {
        const categories = product.categories || [];
        categories.forEach((cat: { name?: string }) => {
          const catName = cat.name || 'Uncategorized';
          if (!categoryMap[catName]) {
            categoryMap[catName] = {
              count: 0,
              revenue: 0,
            };
          }
          categoryMap[catName].count++;

          // Add revenue from performance data
          const perf = productPerformance[product.id];
          if (perf) {
            categoryMap[catName].revenue += perf.revenue;
          }
        });
      });

      // Stock distribution
      const stockDistribution: Record<string, number> = {
        'In Stock': inStock,
        'Low Stock': lowStock,
        'Out of Stock': outOfStock,
      };

      setProductData({
        totalProducts: products.length,
        inStock,
        lowStock,
        outOfStock,
        inventoryValue,
        avgPrice,
        onSale,
        noImages,
        draft,
        missingSku,
        topProducts,
        worstPerformers,
        categoryPerformance: categoryMap,
        stockDistribution,
      });
    },
    [lowStockThreshold, setCurrencyCode]
  );

  const loadProductAnalytics = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const products = (await getCachedData('products')) as Product[] | null;
      const orders = (await getCachedData('orders')) as Order[] | null;
      if (products) {
        calculateProductMetrics(orders, products, selectedTimeRange);
      }
    } catch {
      // Error loading product analytics - silently handled
    } finally {
      setLoading(false);
    }
  }, [getCachedData, calculateProductMetrics, selectedTimeRange]);

  const [prevLoadProductAnalytics, setPrevLoadProductAnalytics] = useState<
    typeof loadProductAnalytics | null
  >(null);
  if (prevLoadProductAnalytics !== loadProductAnalytics) {
    setPrevLoadProductAnalytics(() => loadProductAnalytics);
    loadProductAnalytics();
  }

  // Chart data
  const stockDistributionData = {
    labels: Object.keys(productData.stockDistribution).map(wordLabel),
    datasets: [
      {
        data: Object.values(productData.stockDistribution),
        backgroundColor: [
          'rgba(34, 197, 94, 0.7)',
          'rgba(251, 191, 36, 0.7)',
          'rgba(239, 68, 68, 0.7)',
        ],
        borderColor: ['rgb(34, 197, 94)', 'rgb(251, 191, 36)', 'rgb(239, 68, 68)'],
        borderWidth: 1,
      },
    ],
  };

  const categoryRevenueData = {
    labels: Object.keys(productData.categoryPerformance).slice(0, 10),
    datasets: [
      {
        label: tx('analytics.revenue'),
        data: Object.values(productData.categoryPerformance)
          .slice(0, 10)
          .map((c) => c.revenue),
        backgroundColor: 'rgba(59, 130, 246, 0.7)',
        borderColor: 'rgb(59, 130, 246)',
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
      }) satisfies ChartOptions<'bar'>,
    [theme]
  );

  const { handleExportCSV, handleExportPDF, handlePrint } = useReportExport({
    reportName: wordLabel('Product Analytics'),
    filenamePrefix: 'product-analytics',
    timeRange: timeRangeLabel,
    summaryMetrics: [
      { label: tx('products.totalProducts'), value: String(productData.totalProducts) },
      { label: tx('products.inStock'), value: String(productData.inStock) },
      { label: tx('products.lowStock'), value: String(productData.lowStock) },
      { label: tx('products.outOfStock'), value: String(productData.outOfStock) },
      { label: tx('analytics.inventoryValue'), value: formatCurrency(productData.inventoryValue) },
      { label: tx('analytics.avgPrice'), value: formatCurrency(productData.avgPrice) },
    ],
    columns: [
      { key: 'name', label: tx('orders.product') },
      { key: 'quantity', label: tx('analytics.unitsSold'), format: (v) => String(v ?? 0) },
      { key: 'orders', label: tx('pos.orders2'), format: (v) => String(v ?? 0) },
      {
        key: 'revenue',
        label: tx('analytics.revenue'),
        format: (v) => formatCurrency(Number(v) || 0),
      },
    ],
    data: productData.topProducts as ((typeof productData.topProducts)[number] &
      Record<string, unknown>)[],
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-gray-500 dark:text-gray-400">
          {tx('analytics.loadingProductAnalytics')}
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
            {tx('analytics.productAnalytics')}
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {tx('analytics.performanceInsightsForYourProduct')}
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
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('products.totalProducts')}
            </div>
            <Box className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">
            {productData.totalProducts}
          </div>
        </div>

        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('products.inStock')}
            </div>
            <Package className="w-5 h-5 text-green-600 dark:text-green-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-green-600 dark:text-green-400">
            {productData.inStock}
          </div>
        </div>

        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('products.lowStock')}
            </div>
            <AlertTriangle className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-yellow-600 dark:text-yellow-400">
            {productData.lowStock}
          </div>
        </div>

        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('products.outOfStock')}
            </div>
            <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-red-600 dark:text-red-400">
            {productData.outOfStock}
          </div>
        </div>

        <div className="card p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.inventoryValue')}
            </div>
            <DollarSign className="w-5 h-5 text-green-600 dark:text-green-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-gray-900 dark:text-white">
            {formatCurrency(productData.inventoryValue)}
          </div>
        </div>
      </div>

      {/* Additional Metrics Row */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        <div className="card p-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.avgPrice2')}
            </div>
            <DollarSign className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="mt-2 text-xl font-bold text-gray-900 dark:text-white">
            {formatCurrency(productData.avgPrice)}
          </div>
        </div>

        <div className="card p-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.onSale')}
            </div>
            <Tag className="w-4 h-4 text-purple-600 dark:text-purple-400" />
          </div>
          <div className="mt-2 text-xl font-bold text-purple-600 dark:text-purple-400">
            {productData.onSale}
          </div>
        </div>

        <div className="card p-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.noImages')}
            </div>
            <ImageOff className="w-4 h-4 text-orange-600 dark:text-orange-400" />
          </div>
          <div className="mt-2 text-xl font-bold text-orange-600 dark:text-orange-400">
            {productData.noImages}
          </div>
        </div>

        <div className="card p-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.draftPending')}
            </div>
            <FileText className="w-4 h-4 text-gray-600 dark:text-gray-400" />
          </div>
          <div className="mt-2 text-xl font-bold text-gray-600 dark:text-gray-400">
            {productData.draft}
          </div>
        </div>

        <div className="card p-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('analytics.missingSku')}
            </div>
            <Hash className="w-4 h-4 text-red-600 dark:text-red-400" />
          </div>
          <div className="mt-2 text-xl font-bold text-red-600 dark:text-red-400">
            {productData.missingSku}
          </div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Stock Distribution */}
        <div className="card p-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            {tx('analytics.stockStatusDistribution')}
          </h2>
          <div className="flex justify-center">
            <div className="w-80 h-80">
              <Doughnut data={stockDistributionData} options={chartOptions} />
            </div>
          </div>
        </div>

        {/* Category Performance */}
        <div className="card p-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            {tx('analytics.top10CategoriesByRevenue')}
          </h2>
          {Object.keys(productData.categoryPerformance).length > 0 ? (
            <Bar data={categoryRevenueData} options={chartOptions} />
          ) : (
            <div className="text-center text-gray-500 dark:text-gray-400 py-8">
              {tx('analytics.noCategoryDataAvailable')}
            </div>
          )}
        </div>
      </div>

      {/* Top Performing Products */}
      <div className="card p-6">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          {tx('analytics.top10ProductsByRevenue')}
        </h2>
        {productData.topProducts.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
              <thead className="bg-gray-50 dark:bg-gray-700/50">
                <tr>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider"
                  >
                    {tx('analytics.rank')}
                  </th>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider"
                  >
                    {tx('orders.product')}
                  </th>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider"
                  >
                    {tx('analytics.unitsSold')}
                  </th>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider"
                  >
                    {tx('pos.orders2')}
                  </th>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider"
                  >
                    {tx('analytics.revenue')}
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                {productData.topProducts.map((product, index) => (
                  <tr key={product.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 dark:text-white">
                      #{index + 1}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                      {product.name}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 dark:text-gray-400">
                      {product.quantity}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 dark:text-gray-400">
                      {product.orders}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-semibold text-green-600 dark:text-green-400">
                      {formatCurrency(product.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-center text-gray-500 dark:text-gray-400 py-8">
            {tx('analytics.noProductSalesDataAvailable')}
          </div>
        )}
      </div>

      {/* Worst Performing Products */}
      <div className="card p-6">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          {tx('analytics.productsNeedingAttentionLowestRevenue')}
        </h2>
        {productData.worstPerformers.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
              <thead className="bg-gray-50 dark:bg-gray-700/50">
                <tr>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider"
                  >
                    {tx('orders.product')}
                  </th>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider"
                  >
                    {tx('analytics.unitsSold')}
                  </th>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider"
                  >
                    {tx('pos.orders2')}
                  </th>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider"
                  >
                    {tx('analytics.revenue')}
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                {productData.worstPerformers.map((product) => (
                  <tr key={product.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                      {product.name}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 dark:text-gray-400">
                      {product.quantity}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 dark:text-gray-400">
                      {product.orders}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-semibold text-yellow-600 dark:text-yellow-400">
                      {formatCurrency(product.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-center text-gray-500 dark:text-gray-400 py-8">
            {tx('analytics.noProductSalesDataAvailable')}
          </div>
        )}
      </div>
    </div>
  );
};

export default ProductAnalyticsPage;
