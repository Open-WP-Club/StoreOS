import { isLowButInStock, isOutOfStock, isStockAtOrBelow } from '../utils/stock';
import { confirmAction } from '../components/confirmAction';
import React, {
  useState,
  useRef,
  useEffect,
  useDeferredValue,
  ChangeEvent,
  KeyboardEvent,
} from 'react';
import { useStoreConfig, useCache, useActivityLog, useSettings } from '../stores';
import WooCommerceService from '../services/woocommerce';
import { batchErrorIds } from '../utils/batchResult';
import { formatPrice } from '../utils/currency';
import MarginCell from '../components/MarginCell';
import { SortableTh } from '../components/ListViewControls';
import { useMarginTax } from '../hooks/useMarginTax';
import { sortItems } from '../utils/listView';
import { exportToCSV } from '../utils/csvExport';
import { exportTableToPDF } from '../utils/pdfExport';
import { useVirtualRows } from '../hooks/useVirtualRows';
import ExportMenu from '../components/ExportMenu';
import Pagination from '../components/Pagination';
import StockCountModal from '../components/StockCountModal';
import BulkEditModal from '../components/BulkEditModal';
import LabelPrintModal from '../components/LabelPrintModal';
import ReorderReportModal from '../components/ReorderReportModal';
import ToastContainer from '../components/ToastContainer';
import LoadingIndicator from '../components/LoadingIndicator';
import { useToast } from '../hooks/useToast';
import { useOfflineMutation } from '../hooks/useOfflineMutation';
import { useStockUpdater } from '../hooks/useStockUpdater';
import { useProgressiveLoading } from '../hooks/useProgressiveLoading';
import {
  Trash2,
  Edit,
  RefreshCw,
  ImageOff,
  ClipboardList,
  ScanBarcode,
  PackagePlus,
  AlertTriangle,
} from 'lucide-react';
import type { Order, Product, SortState, StockStatus } from '../types';
import { EMPTY_PRODUCTS } from '../constants';
import StatCard from '../components/StatCard';
import PageHeader from '../components/PageHeader';
import EmptyState from '../components/EmptyState';
import { tx, enSuffix } from '../utils/i18n';

interface InventoryStats {
  total: number;
  inStock: number;
  lowStock: number;
  outOfStock: number;
}

const NOT_SYNCED = Symbol('not-synced');
const NO_ORDERS: Order[] = [];

const InventoryPage: React.FC = (): React.ReactElement => {
  const clearCacheForType = useCache((state) => state.clearCacheForType);
  const setCachedData = useCache((state) => state.setCachedData);
  const productsFromCache = useCache((state) => state.cache.products?.data || EMPTY_PRODUCTS);
  const ordersFromCache = useCache((state) => state.cache.orders?.data || NO_ORDERS);
  const logActivity = useActivityLog((state) => state.logActivity);
  const lowStockThreshold = useSettings((state) => state.lowStockThreshold);
  const refreshProducts = useSettings((state) => state.refreshProducts);
  const currentStore = useStoreConfig((state) => state.getCurrentStore());
  const { marginOf, marginLabel } = useMarginTax();
  const [sort, setSort] = useState<SortState | null>(null);
  const { mutate: offlineMutate } = useOfflineMutation();
  const { toasts, showToast, removeToast } = useToast();

  const [products, setProducts] = useState<Product[]>(productsFromCache);
  const [loading, setLoading] = useState<boolean>(productsFromCache === EMPTY_PRODUCTS);
  const loadError = useSettings((state) => state.loadErrors.products);
  const [filter, setFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');

  const latestProducts = useRef<Product[]>(products);
  useEffect(() => {
    latestProducts.current = products;
  }, [products]);

  const { loadingState } = useProgressiveLoading();
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [selectedProductIds, setSelectedProductIds] = useState<number[]>([]);
  const [reorderOpen, setReorderOpen] = useState<boolean>(false);
  const [labelsOpen, setLabelsOpen] = useState<boolean>(false);
  const [countOpen, setCountOpen] = useState<boolean>(false);
  const [receiveOpen, setReceiveOpen] = useState<boolean>(false);
  const [bulkEditModalOpen, setBulkEditModalOpen] = useState<boolean>(false);

  // Sync products state with cache
  const [prevProductsFromCache, setPrevProductsFromCache] = useState<
    typeof productsFromCache | typeof NOT_SYNCED
  >(NOT_SYNCED);
  if (prevProductsFromCache !== productsFromCache) {
    setPrevProductsFromCache(productsFromCache);
    if (productsFromCache !== EMPTY_PRODUCTS) {
      setProducts(productsFromCache);
      setLoading(false);
    }
  }

  // Reset to page 1 when search term or filter changes
  const [prevSearchFilter, setPrevSearchFilter] = useState({
    searchTerm,
    filter,
  });
  if (prevSearchFilter.searchTerm !== searchTerm || prevSearchFilter.filter !== filter) {
    setPrevSearchFilter({ searchTerm, filter });
    setCurrentPage(1);
  }

  const { updateStock, applyStockCount, updating } = useStockUpdater({
    getProducts: () => latestProducts.current,
    setProducts: (p) => {
      latestProducts.current = p;
      setProducts(p);
    },
    showToast,
  });

  const handleStockChange = (productId: number, newValue: string): void => {
    const product = products.find((p) => p.id === productId);
    if (!product) return;

    const quantity = parseInt(newValue) || 0;
    const stockStatus: StockStatus = quantity > 0 ? 'instock' : 'outofstock';
    updateStock(productId, quantity, stockStatus);
  };

  const deferredSearch = useDeferredValue(searchTerm);
  const getFilteredProducts = (): Product[] => {
    let filtered = products;

    // Apply stock filter
    if (filter === 'low') {
      filtered = filtered.filter(
        (p) =>
          p.stock_quantity !== null &&
          p.stock_quantity !== undefined &&
          isStockAtOrBelow(p.stock_quantity, lowStockThreshold)
      );
    } else if (filter === 'out') {
      filtered = filtered.filter((p) => p.stock_status === 'outofstock');
    } else if (filter === 'in') {
      filtered = filtered.filter((p) => p.stock_status === 'instock');
    }

    // Apply search filter
    if (deferredSearch) {
      const searchLower = deferredSearch.toLowerCase();
      filtered = filtered.filter(
        (p) =>
          p.name.toLowerCase().includes(searchLower) ||
          (p.sku && p.sku.toLowerCase().includes(searchLower))
      );
    }

    return filtered;
  };

  const filteredProducts = sortItems(getFilteredProducts(), sort, {
    margin: (p) => marginOf(p) ?? NaN,
  });
  const marginColumn = {
    key: 'margin',
    label: `${marginLabel} %`,
    format: (_: unknown, p: unknown) => marginOf(p as Product)?.toFixed(1) ?? '',
  };

  const handleExportCSV = (): void => {
    if (!currentStore) return;
    const columns: Array<{
      key: string;
      label: string;
      format?: (value: unknown, item: unknown) => string;
    }> = [
      { key: 'id', label: tx('products.productId') },
      { key: 'name', label: tx('products.productName') },
      { key: 'sku', label: tx('products.sku') },
      { key: 'stock_quantity', label: tx('products.stockQuantity') },
      { key: 'stock_status', label: tx('products.stockStatus') },
      {
        key: 'price',
        label: tx('products.price'),
        format: (val: unknown) => formatPrice(val as string | number),
      },
      {
        key: 'regular_price',
        label: tx('products.regularPrice'),
        format: (val: unknown) => formatPrice(val as string | number),
      },
      marginColumn,
    ];

    const filename = `inventory-${currentStore.name}-${new Date().toISOString().split('T')[0] ?? ''}.csv`;
    exportToCSV(filteredProducts as unknown as Record<string, unknown>[], columns, filename, {
      excelSep: true,
    });
  };

  const handleExportPDF = (): void => {
    if (!currentStore) return;
    const columns = [
      { key: 'id', label: tx('products.id3') },
      { key: 'name', label: tx('products.productName') },
      { key: 'sku', label: tx('products.sku') },
      { key: 'stock_quantity', label: tx('products.stock2') },
      { key: 'stock_status', label: tx('orders.status') },
      {
        key: 'price',
        label: tx('products.price'),
        format: (val: unknown) => formatPrice(val as string | number),
      },
      marginColumn,
    ];

    exportTableToPDF(filteredProducts as unknown as Record<string, unknown>[], columns, {
      title: tx('products.inventory', currentStore.name),
    }).catch(() => showToast(tx('orders.pdfExportFailed'), 'error'));
  };

  // Calculate paginated products
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = startIndex + pageSize;
  const paginatedProducts = filteredProducts.slice(startIndex, endIndex);
  const {
    scrollContainer,
    enabled: virtualized,
    rows: visibleRows,
    padTop,
    padBottom,
  } = useVirtualRows(paginatedProducts);

  const handlePageChange = (page: number): void => {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePageSizeChange = (newPageSize: number): void => {
    setPageSize(newPageSize);
    setCurrentPage(1);
  };

  const handleSelectAll = (e: ChangeEvent<HTMLInputElement>): void => {
    if (e.target.checked) {
      setSelectedProductIds(paginatedProducts.map((p) => p.id)); // whole page, not just the virtual window
    } else {
      setSelectedProductIds([]);
    }
  };

  const handleSelectProduct = (productId: number): void => {
    setSelectedProductIds((prev) => {
      if (prev.includes(productId)) {
        return prev.filter((id) => id !== productId);
      } else {
        return [...prev, productId];
      }
    });
  };

  const handleBulkEdit = (): void => {
    setBulkEditModalOpen(true);
  };

  const handleBulkDelete = async (): Promise<void> => {
    if (!currentStore) return;
    const ok = await confirmAction({
      title: tx('common.delete2'),
      message: `Are you sure you want to delete selectedProductIds.length} products?`,
      confirmLabel: tx('common.delete2'),
    });
    if (!ok) {
      return;
    }

    const ids = selectedProductIds;
    const applyDeleted = async (deletedIds: number[]): Promise<void> => {
      const updatedProducts = products.filter((p) => !deletedIds.includes(p.id));
      setProducts(updatedProducts);
      await setCachedData('products', updatedProducts, currentStore?.id);
      logActivity({
        action: 'product_deleted',
        entityType: 'product',
        storeId: currentStore?.id ?? null,
        storeName: currentStore?.name,
        details: tx('rest.bulkDeletedProducts', deletedIds.length),
      });
    };
    const res = await offlineMutate({
      operationType: 'batch_products',
      queueData: { delete: ids },
      storeId: currentStore.id,
      execute: async (d) => {
        const service = new WooCommerceService(currentStore);
        const deleteResult = await service.batchProducts({ delete: d.delete as number[] });
        if (!deleteResult.success) throw new Error(deleteResult.error);
        return deleteResult.data;
      },
      onSuccess: async (data) => {
        const failedIds = batchErrorIds(data, 'delete');
        const deletedIds = ids.filter((id) => !failedIds.includes(id));
        if (deletedIds.length === 0) {
          showToast(
            tx('products.errorDeletingProductsOfFailed', failedIds.length, ids.length),
            'error'
          );
          return;
        }
        await applyDeleted(deletedIds);
        setSelectedProductIds(failedIds);
        if (failedIds.length > 0) {
          showToast(
            tx('products.ofProductsFailedToDelete', failedIds.length, ids.length),
            'warning'
          );
        } else {
          showToast(tx('products.successfullyDeletedProducts', deletedIds.length), 'success');
        }
      },
      onError: (msg) => showToast(tx('products.errorDeletingProducts', msg), 'error'),
    });
    if (res.queued) {
      await applyDeleted(ids);
      setSelectedProductIds([]);
    }
  };

  const handleBulkSave = async (
    updates: { id: number; [key: string]: unknown }[]
  ): Promise<void> => {
    if (!currentStore) return;

    // Capture snapshot of affected products for undo
    const updatedIds = updates.map((u) => u.id);
    const previousProducts = products.filter((p) => updatedIds.includes(p.id));

    await offlineMutate({
      operationType: 'batch_products',
      queueData: { update: updates },
      storeId: currentStore.id,
      execute: async (d) => {
        const service = new WooCommerceService(currentStore);
        const result = await service.batchUpdateProducts(d.update as typeof updates);
        if (!result.success) throw new Error(result.error);
        return result;
      },
      onSuccess: async (result) => {
        if (!result.data.update) {
          showToast(tx('products.noProductsWereUpdated'), 'warning');
          return;
        }
        const failedIds = batchErrorIds(result.data, 'update');
        const updatedProducts = [...products];
        result.data.update.forEach((updatedProduct: Product) => {
          if (failedIds.includes(updatedProduct.id)) return;
          const index = updatedProducts.findIndex((p) => p.id === updatedProduct.id);
          if (index !== -1) updatedProducts[index] = updatedProduct;
        });
        setProducts(updatedProducts);
        await setCachedData('products', updatedProducts, currentStore?.id);
        logActivity({
          action: 'product_bulk_updated',
          entityType: 'product',
          storeId: currentStore?.id ?? null,
          storeName: currentStore?.name,
          details: tx('rest.bulkUpdatedProducts', updates.length),
        });
        setSelectedProductIds([]);
        const saveMsg =
          failedIds.length > 0
            ? tx('products.ofProductsFailedToUpdate', failedIds.length, updates.length)
            : tx('products.successfullyUpdatedProducts', updates.length);
        showToast(saveMsg, failedIds.length > 0 ? 'warning' : 'success', 5000, {
          label: tx('orders.undo'),
          onClick: async () => {
            try {
              const service = new WooCommerceService(currentStore);
              const undoUpdates = previousProducts.map((p) => ({
                id: p.id,
                stock_quantity: p.stock_quantity,
                stock_status: p.stock_status,
                regular_price: p.regular_price,
                sale_price: p.sale_price,
              }));
              const undoResult = await service.batchUpdateProducts(undoUpdates);
              if (undoResult.success) {
                const undoFailed = batchErrorIds(undoResult.data, 'update');
                const restoredProducts = [...updatedProducts];
                previousProducts.forEach((prev) => {
                  if (undoFailed.includes(prev.id)) return;
                  const idx = restoredProducts.findIndex((p) => p.id === prev.id);
                  if (idx !== -1) restoredProducts[idx] = prev;
                });
                setProducts(restoredProducts);
                await setCachedData('products', restoredProducts, currentStore?.id);
                if (undoFailed.length > 0) {
                  showToast(
                    tx('products.ofProductsFailedToRevert', undoFailed.length, undoUpdates.length),
                    'warning'
                  );
                } else {
                  showToast(tx('products.changesReverted'), 'info');
                }
              } else {
                showToast(tx('products.failedToRevertChanges'), 'error');
              }
            } catch {
              showToast(tx('products.failedToRevertChanges'), 'error');
            }
          },
        });
      },
      onError: (error) => showToast(tx('products.failedToUpdateProducts', error), 'error'),
    });
  };

  const getSelectedProducts = (): Product[] => {
    return products.filter((p) => selectedProductIds.includes(p.id));
  };

  const stats: InventoryStats = {
    total: products.length,
    inStock: products.filter((p) => p.stock_status === 'instock').length,
    lowStock: products.filter((p) => isLowButInStock(p.stock_quantity, lowStockThreshold)).length,
    outOfStock: products.filter(isOutOfStock).length,
  };

  if (!currentStore) {
    return (
      <EmptyState
        title={tx('orders.noStoreSelected')}
        message={tx('products.pleaseSelectAStoreTo2')}
      />
    );
  }

  return (
    <div>
      <LoadingIndicator loadingState={loadingState} />
      <ToastContainer toasts={toasts} removeToast={removeToast} />

      <PageHeader
        title={tx('products.inventoryManagement')}
        subtitle={tx('products.monitorAndUpdateProductStock')}
      />

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <StatCard label={tx('products.totalProducts')} value={stats.total} />
        <StatCard label={tx('products.inStock')} value={stats.inStock} color="green" />
        <StatCard label={tx('products.lowStock')} value={stats.lowStock} color="yellow" />
        <StatCard label={tx('products.outOfStock')} value={stats.outOfStock} color="red" />
      </div>

      {/* Filters and Bulk Actions */}
      <div className="card p-4 mb-6 transition-colors">
        <div className="toolbar">
          <div className="toolbar-search xl:w-full xl:flex-none">
            <input
              type="text"
              placeholder={tx('products.searchByProductNameOr')}
              value={searchTerm}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setSearchTerm(e.target.value)}
              className="input w-full"
            />
          </div>
          <div>
            <select
              value={filter}
              onChange={(e: ChangeEvent<HTMLSelectElement>) => setFilter(e.target.value)}
              className="input w-48"
            >
              <option value="all">{tx('products.allProducts')}</option>
              <option value="in">{tx('products.inStock')}</option>
              <option value="low">{tx('products.lowStock5')}</option>
              <option value="out">{tx('products.outOfStock')}</option>
            </select>
          </div>
          <button onClick={() => setReceiveOpen(true)} className="btn btn-primary">
            <PackagePlus className="w-4 h-4" />
            {tx('products.receiveStock')}
          </button>
          <ExportMenu onExportCSV={handleExportCSV} onExportPDF={handleExportPDF} />
          <button onClick={() => setReorderOpen(true)} className="btn btn-secondary">
            <ClipboardList className="w-4 h-4" />
            {tx('products.reorderReport')}
          </button>
          <button onClick={() => setCountOpen(true)} className="btn btn-secondary">
            <ScanBarcode className="w-4 h-4" />
            {tx('products.stockCount')}
          </button>
          <button
            onClick={() => clearCacheForType('products')}
            className="btn btn-secondary"
            title={tx('products.refreshInventory')}
          >
            <RefreshCw className={`w-4 h-4 ${loadingState.isLoading ? 'animate-spin' : ''}`} />
            {tx('orders.refresh')}
          </button>
        </div>

        {/* Bulk Actions Toolbar */}
        {selectedProductIds.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 p-3 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg">
            <span className="text-sm font-medium text-blue-900 dark:text-blue-200">
              {tx('products.product', selectedProductIds.length)}
              {selectedProductIds.length !== 1 ? enSuffix('s') : ''}
              {tx('misc.selected')}
            </span>
            <div className="flex flex-wrap gap-2">
              <button onClick={handleBulkEdit} className="btn btn-sm btn-primary">
                <Edit className="w-4 h-4" />
                {tx('products.bulkEdit')}
              </button>
              <button onClick={() => setLabelsOpen(true)} className="btn btn-secondary btn-sm">
                {tx('orders.printLabels')}
              </button>
              <button onClick={handleBulkDelete} className="btn btn-sm btn-danger">
                <Trash2 className="w-4 h-4" />
                {tx('products.deleteSelected')}
              </button>
              <button
                onClick={() => setSelectedProductIds([])}
                className="btn btn-sm btn-secondary"
              >
                {tx('products.clearSelection')}
              </button>
            </div>
          </div>
        )}
      </div>

      {productsFromCache === EMPTY_PRODUCTS && loadError?.storeId === currentStore.id ? (
        <EmptyState
          icon={AlertTriangle}
          title={tx('products.couldnTLoadInventory')}
          message={loadError.message}
          actionLabel="Retry"
          onAction={() => refreshProducts?.()}
        />
      ) : loading ? (
        <div className="text-center py-12">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
          <p className="mt-4 text-gray-600">{tx('products.loadingInventory')}</p>
        </div>
      ) : (
        <div className="card overflow-hidden transition-colors">
          <div
            ref={scrollContainer}
            className={virtualized ? 'overflow-auto max-h-[70vh]' : 'overflow-x-auto'}
          >
            <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
              <thead
                className={`bg-gray-50 dark:bg-gray-700${virtualized ? ' sticky top-0 z-10' : ''}`}
              >
                <tr>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider"
                  >
                    <input
                      type="checkbox"
                      checked={
                        selectedProductIds.length === paginatedProducts.length &&
                        paginatedProducts.length > 0
                      }
                      onChange={handleSelectAll}
                      className="w-4 h-4 text-blue-600 border-gray-300 dark:border-gray-600 focus:ring-blue-500"
                    />
                  </th>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider"
                  >
                    {tx('orders.product')}
                  </th>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider"
                  >
                    {tx('products.sku')}
                  </th>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider"
                  >
                    {tx('products.price')}
                  </th>
                  <SortableTh
                    label={marginLabel}
                    sortKey="margin"
                    sort={sort}
                    onSort={(next) => {
                      setSort(next);
                      setCurrentPage(1);
                    }}
                    className="px-6"
                  />
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider"
                  >
                    {tx('products.stockStatus')}
                  </th>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider"
                  >
                    {tx('products.stockQuantity')}
                  </th>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider"
                  >
                    {tx('orders.actions')}
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                {padTop > 0 && (
                  <tr aria-hidden="true" style={{ height: padTop }}>
                    <td colSpan={99} className="p-0" />
                  </tr>
                )}
                {paginatedProducts.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-6 py-8 text-center text-gray-500 dark:text-gray-400"
                    >
                      {tx('products.noProductsFound')}
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((product) => {
                    const isLowStock = isLowButInStock(product.stock_quantity, lowStockThreshold);
                    const isOut = isOutOfStock(product);

                    return (
                      <tr
                        key={product.id}
                        className={`hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors ${
                          isOut
                            ? 'bg-red-50 dark:bg-red-900/20'
                            : isLowStock
                              ? 'bg-yellow-50 dark:bg-yellow-900/20'
                              : ''
                        }`}
                      >
                        <td className="px-6 py-4">
                          <input
                            type="checkbox"
                            checked={selectedProductIds.includes(product.id)}
                            onChange={() => handleSelectProduct(product.id)}
                            className="w-4 h-4 text-blue-600 border-gray-300 dark:border-gray-600 focus:ring-blue-500"
                          />
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex items-center">
                            {product.images && product.images.length > 0 ? (
                              <div className="w-10 h-10 rounded-lg mr-3 flex-shrink-0">
                                <img
                                  src={product.images[0]?.src}
                                  alt={product.name}
                                  className="w-10 h-10 object-cover rounded-lg"
                                  onError={(e) => {
                                    const target = e.currentTarget;
                                    target.style.display = 'none';
                                    const placeholder =
                                      target.nextElementSibling as HTMLElement | null;
                                    if (placeholder) placeholder.style.display = 'flex';
                                  }}
                                />
                                <div className="w-10 h-10 bg-gray-200 dark:bg-gray-700 rounded-lg items-center justify-center hidden">
                                  <ImageOff className="w-5 h-5 text-gray-400 dark:text-gray-500" />
                                </div>
                              </div>
                            ) : (
                              <div className="w-10 h-10 bg-gray-200 dark:bg-gray-700 rounded-lg mr-3 flex items-center justify-center">
                                <ImageOff className="w-5 h-5 text-gray-400 dark:text-gray-500" />
                              </div>
                            )}
                            <div>
                              <p className="text-sm font-medium text-gray-900 dark:text-white">
                                {product.name}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                          {product.sku || 'N/A'}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                          {formatPrice(product.price)}
                        </td>
                        <MarginCell margin={marginOf(product)} className="px-6 py-4" />
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span
                            className={`px-2 py-1 text-xs font-semibold rounded-full ${
                              product.stock_status === 'instock'
                                ? 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300'
                                : product.stock_status === 'outofstock'
                                  ? 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300'
                                  : 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-300'
                            }`}
                          >
                            {product.stock_status}
                          </span>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                          {product.manage_stock ? (
                            <span
                              className={
                                isLowStock
                                  ? 'text-yellow-600 dark:text-yellow-400 font-semibold'
                                  : isOut
                                    ? 'text-red-600 dark:text-red-400 font-semibold'
                                    : ''
                              }
                            >
                              {product.stock_quantity}
                            </span>
                          ) : (
                            tx('products.notManaged')
                          )}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm">
                          {product.manage_stock && (
                            <div className="flex items-center space-x-2">
                              <input
                                type="number"
                                defaultValue={product.stock_quantity ?? 0}
                                onBlur={(e: React.FocusEvent<HTMLInputElement>) => {
                                  const newValue = e.target.value;
                                  if (newValue !== String(product.stock_quantity)) {
                                    handleStockChange(product.id, newValue);
                                  }
                                }}
                                onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
                                  if (e.key === 'Enter') {
                                    const target = e.target as HTMLInputElement;
                                    handleStockChange(product.id, target.value);
                                    target.blur();
                                  }
                                }}
                                className="input w-20 text-center input-sm"
                                disabled={updating}
                              />
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
                {padBottom > 0 && (
                  <tr aria-hidden="true" style={{ height: padBottom }}>
                    <td colSpan={99} className="p-0" />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {filteredProducts.length > 0 && (
            <Pagination
              currentPage={currentPage}
              totalItems={filteredProducts.length}
              pageSize={pageSize}
              onPageChange={handlePageChange}
              onPageSizeChange={handlePageSizeChange}
            />
          )}
        </div>
      )}

      {countOpen && (
        <StockCountModal
          products={products}
          onClose={() => setCountOpen(false)}
          onApply={applyStockCount}
        />
      )}

      {receiveOpen && (
        <StockCountModal
          receive
          products={products}
          onClose={() => setReceiveOpen(false)}
          onApply={applyStockCount}
        />
      )}

      <ReorderReportModal
        isOpen={reorderOpen}
        onClose={() => setReorderOpen(false)}
        products={products}
        orders={ordersFromCache}
        lowStockThreshold={lowStockThreshold}
        storeName={currentStore.name}
        storeId={currentStore.id}
      />

      {labelsOpen && (
        <LabelPrintModal
          products={getSelectedProducts()}
          currencySymbol={currentStore.currencySymbol ?? null}
          onClose={() => setLabelsOpen(false)}
          showToast={showToast}
        />
      )}

      {/* Bulk Edit Modal */}
      <BulkEditModal
        isOpen={bulkEditModalOpen}
        onClose={() => setBulkEditModalOpen(false)}
        selectedProducts={getSelectedProducts()}
        onSave={handleBulkSave as React.ComponentProps<typeof BulkEditModal>['onSave']}
        onError={(msg: string) => showToast(msg, 'error')}
      />
    </div>
  );
};

export default InventoryPage;
