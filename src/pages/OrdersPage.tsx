import React, { useState, useMemo, useCallback, useDeferredValue, ChangeEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RefreshCw, Filter } from 'lucide-react';
import { useStoreConfig, useCache, useSettings, useActivityLog } from '../stores';
import { batchErrorIds } from '../utils/batchResult';
import WooCommerceService from '../services/woocommerce';
import { formatPrice } from '../utils/currency';
import { formatDate } from '../utils/dateTime';
import { exportToCSV } from '../utils/csvExport';
import { exportTableToPDF } from '../utils/pdfExport';
import ExportMenu from '../components/ExportMenu';
import { searchOrders, applyOrderFilters } from '../utils/searchService';
import FilterPresetManager from '../components/FilterPresetManager';
import { ColumnsMenu } from '../components/ListViewControls';
import {
  ORDER_COLUMNS,
  ORDER_SORT,
  normalizeHidden,
  normalizeSort,
  sortItems,
} from '../utils/listView';
import { useApplySavedView } from '../hooks/useApplySavedView';
import ToastContainer from '../components/ToastContainer';
import LoadingIndicator from '../components/LoadingIndicator';
import ListStatus from '../components/ListStatus';
import BulkActionsBar from '../components/BulkActionsBar';
import OrdersAdvancedFilters from '../components/OrdersAdvancedFilters';
import OrdersTable from '../components/OrdersTable';
import { useToast } from '../hooks/useToast';
import { useProgressiveLoading } from '../hooks/useProgressiveLoading';
import { useOfflineMutation } from '../hooks/useOfflineMutation';
import { usePlaceholders } from '../utils/offlinePlaceholders';
import type { Order, OrderStatus, OrderFilters, FilterPreset, SortState } from '../types';
import { EMPTY_ORDERS } from '../constants';
import StatCard from '../components/StatCard';
import PageHeader from '../components/PageHeader';
import EmptyState from '../components/EmptyState';

interface OrderStats {
  total: number;
  pending: number;
  processing: number;
  completed: number;
}

function OrdersPage(): React.ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const getCurrentStore = useStoreConfig((state) => state.getCurrentStore);
  const refreshOrders = useSettings((state) => state.refreshOrders);
  const setCachedData = useCache((state) => state.setCachedData);
  const ordersFromCache = useCache((state) => state.cache.orders?.data || EMPTY_ORDERS);
  const logActivity = useActivityLog((state) => state.logActivity);
  const currentStore = getCurrentStore();
  const { toasts, showToast, removeToast } = useToast();
  const { mutate: offlineMutate, isOnline } = useOfflineMutation();

  const [orders, setOrders] = useState<Order[]>(ordersFromCache);
  const pendingOrders = usePlaceholders('order', currentStore?.id);
  const [loading, setLoading] = useState<boolean>(ordersFromCache === EMPTY_ORDERS);

  const { loadingState } = useProgressiveLoading();
  const [error] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>(searchParams.get('search') || '');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [sort, setSort] = useState<SortState | null>(null);
  const [hiddenColumns, setHiddenColumns] = useState<string[]>([]);
  const [selectedOrderIds, setSelectedOrderIds] = useState<number[]>([]);
  const [bulkProcessing, setBulkProcessing] = useState<boolean>(false);

  // Advanced filter state
  const [filters, setFilters] = useState<OrderFilters>({
    status: searchParams.get('status') || 'all',
    dateFrom: '',
    dateTo: '',
    totalMin: '',
    totalMax: '',
    paymentMethod: 'all',
  });

  // Sync orders state with cache (render-time adjustment - refs can't be
  // read/written during render, so track the previous value via useState).
  // See https://react.dev/learn/you-might-not-need-an-effect
  const [prevOrdersFromCache, setPrevOrdersFromCache] = useState(ordersFromCache);
  if (prevOrdersFromCache !== ordersFromCache) {
    setPrevOrdersFromCache(ordersFromCache);
    // Always sync orders with cache
    setOrders(ordersFromCache);

    // Loaded once the cache holds a list, even an empty one
    if (ordersFromCache !== EMPTY_ORDERS) {
      setLoading(false);
    }
  }

  // Sync searchTerm with URL params when they change
  const [prevSearchParams, setPrevSearchParams] = useState(searchParams);
  if (prevSearchParams !== searchParams) {
    setPrevSearchParams(searchParams);
    setSearchTerm(searchParams.get('search') || '');
  }

  // Reset to page 1 when search term or filter changes
  const [prevPageResetKey, setPrevPageResetKey] = useState({
    searchTerm,
    filters,
  });
  if (prevPageResetKey.searchTerm !== searchTerm || prevPageResetKey.filters !== filters) {
    setPrevPageResetKey({ searchTerm, filters });
    setCurrentPage(1);
  }

  const updateOrderStatus = async (orderId: number, newStatus: string): Promise<void> => {
    if (!currentStore) return;

    const oldStatus = orders.find((o) => o.id === orderId)?.status;

    // Optimistic update
    const updatedOrders = orders.map((order) =>
      order.id === orderId ? { ...order, status: newStatus as OrderStatus } : order
    );
    setOrders(updatedOrders);

    await offlineMutate({
      operationType: 'update_order',
      queueData: { id: orderId, status: newStatus },
      storeId: currentStore.id,
      execute: async () => {
        const service = new WooCommerceService(currentStore);
        const result = await service.updateOrder(orderId, {
          status: newStatus as OrderStatus,
        });
        if (!result.success) throw new Error(result.error);
        return result;
      },
      onSuccess: async () => {
        await setCachedData('orders', updatedOrders);
        logActivity({
          action: 'order_status_changed',
          entityType: 'order',
          entityId: orderId,
          storeId: currentStore?.id ?? null,
          storeName: currentStore?.name,
          changes: { status: { from: oldStatus, to: newStatus } },
        });
      },
      onError: (error) => {
        // Revert optimistic update
        setOrders(orders);
        showToast(`Failed to update order: ${error}`, 'error');
      },
    });
  };

  const handleExportCSV = (): void => {
    if (!currentStore) return;

    const columns = [
      { key: 'id', label: 'Order ID' },
      {
        key: 'date_created',
        label: 'Date',
        format: (val: unknown) => formatDate(val as string),
      },
      { key: 'billing.first_name', label: 'First Name' },
      { key: 'billing.last_name', label: 'Last Name' },
      { key: 'billing.email', label: 'Email' },
      { key: 'status', label: 'Status' },
      {
        key: 'total',
        label: 'Total',
        format: (val: unknown) => formatPrice(val as string),
      },
      { key: 'payment_method_title', label: 'Payment Method' },
    ];

    const filename = `orders-${currentStore.name}-${new Date().toISOString().split('T')[0]}.csv`;
    exportToCSV(filteredOrders, columns, filename);
  };

  const handleExportPDF = (): void => {
    if (!currentStore) return;

    const columns = [
      { key: 'id', label: 'Order ID' },
      {
        key: 'date_created',
        label: 'Date',
        format: (val: unknown) => formatDate(val as string),
      },
      { key: 'billing.first_name', label: 'First Name' },
      { key: 'billing.last_name', label: 'Last Name' },
      { key: 'status', label: 'Status' },
      {
        key: 'total',
        label: 'Total',
        format: (val: unknown) => formatPrice(val as string),
      },
      { key: 'payment_method_title', label: 'Payment' },
    ];

    exportTableToPDF(filteredOrders, columns, {
      title: `Orders - ${currentStore.name}`,
      orientation: 'landscape',
    }).catch(() => showToast('PDF export failed', 'error'));
  };

  const handleSelectAll = (e: ChangeEvent<HTMLInputElement>): void => {
    if (e.target.checked) {
      setSelectedOrderIds(paginatedOrders.map((o) => o.id));
    } else {
      setSelectedOrderIds([]);
    }
  };

  // Memoized callback for selecting orders - prevents re-renders of table rows
  const handleSelectOrder = useCallback((orderId: number): void => {
    setSelectedOrderIds((prev) => {
      if (prev.includes(orderId)) {
        return prev.filter((id) => id !== orderId);
      } else {
        return [...prev, orderId];
      }
    });
  }, []);

  // Get selected orders objects
  const selectedOrders = useMemo(() => {
    const sel = new Set(selectedOrderIds);
    return orders.filter((order) => sel.has(order.id));
  }, [orders, selectedOrderIds]);

  // Offline: queue one batch_orders status update (replayed in order on reconnect) and apply it locally.
  // Online callers never reach this; they run the live batch below.
  const queueBulkStatus = async (ids: number[], status: OrderStatus): Promise<void> => {
    if (!currentStore) return;
    const res = await offlineMutate({
      operationType: 'batch_orders',
      queueData: { update: ids.map((id) => ({ id, status })) },
      storeId: currentStore.id,
      execute: async () => undefined, // never runs: only reached when offline
    });
    if (!res.queued) return;
    const idSet = new Set(ids);
    const updatedOrders = orders.map((o) => (idSet.has(o.id) ? { ...o, status } : o));
    setOrders(updatedOrders);
    await setCachedData('orders', updatedOrders);
    setSelectedOrderIds([]);
  };

  const handleBulkStatusUpdate = async (newStatus: OrderStatus): Promise<void> => {
    if (selectedOrderIds.length === 0 || !currentStore) return;
    if (!isOnline) return queueBulkStatus(selectedOrderIds, newStatus);

    // Capture previous statuses for undo
    const previousStatuses = selectedOrderIds.map((id) => ({
      id,
      status: orders.find((o) => o.id === id)?.status ?? newStatus,
    }));

    try {
      setBulkProcessing(true);
      const service = new WooCommerceService(currentStore);

      const batchResult = await service.batchOrders({
        update: selectedOrderIds.map((id) => ({ id, status: newStatus })),
      });
      if (!batchResult.success) throw new Error(batchResult.error);
      const failedIds = batchErrorIds(batchResult.data, 'update');
      const succeededIds = selectedOrderIds.filter((id) => !failedIds.includes(id));
      if (succeededIds.length === 0) {
        showToast(
          `Грешка при обновяване: ${failedIds.length} от ${selectedOrderIds.length} неуспешни`,
          'error'
        );
        return;
      }

      const okSet = new Set(succeededIds);
      const updatedOrders = orders.map((order) =>
        okSet.has(order.id) ? { ...order, status: newStatus } : order
      );
      setOrders(updatedOrders);
      await setCachedData('orders', updatedOrders);
      logActivity({
        action: 'order_status_changed',
        entityType: 'order',
        storeId: currentStore?.id ?? null,
        storeName: currentStore?.name,
        details: `Bulk updated ${succeededIds.length} orders to "${newStatus}"`,
        changes: { status: { from: 'various', to: newStatus } },
      });
      setSelectedOrderIds(failedIds);
      showToast(
        failedIds.length > 0
          ? `${failedIds.length} от ${selectedOrderIds.length} поръчки не бяха обновени`
          : `Успешно обновени ${succeededIds.length} поръчки към "${newStatus}"`,
        failedIds.length > 0 ? 'warning' : 'success',
        5000,
        {
          label: 'Отмени',
          onClick: async () => {
            try {
              const undoService = new WooCommerceService(currentStore);
              const toUndo = previousStatuses.filter(({ id }) => succeededIds.includes(id));
              const undoResult = await undoService.batchOrders({
                update: toUndo.map(({ id, status }) => ({ id, status })),
              });
              if (!undoResult.success) throw new Error(undoResult.error);
              const undoFailed = batchErrorIds(undoResult.data, 'update');
              const restoredOrders = updatedOrders.map((order) => {
                const prev = toUndo.find((p) => p.id === order.id);
                return prev && !undoFailed.includes(order.id)
                  ? { ...order, status: prev.status }
                  : order;
              });
              setOrders(restoredOrders);
              await setCachedData('orders', restoredOrders);
              if (undoFailed.length > 0) {
                showToast(
                  `${undoFailed.length} от ${toUndo.length} статуса не бяха възстановени`,
                  'warning'
                );
              } else {
                showToast('Статусите са възстановени', 'info');
              }
            } catch {
              showToast('Грешка при отмяна', 'error');
            }
          },
        }
      );
    } catch (err) {
      showToast(
        `Грешка при обновяване: ${err instanceof Error ? err.message : 'Unknown error'}`,
        'error'
      );
    } finally {
      setBulkProcessing(false);
    }
  };

  const handleBulkMarkShipped = async (noteText: string | null): Promise<void> => {
    if (selectedOrderIds.length === 0 || !currentStore) return;
    // Customer notes are not idempotent (a replay could duplicate them), so only the status is queued.
    if (!isOnline) return queueBulkStatus(selectedOrderIds, 'completed');
    try {
      setBulkProcessing(true);
      const service = new WooCommerceService(currentStore);
      const total = selectedOrderIds.length;
      const batchResult = await service.batchOrders({
        update: selectedOrderIds.map((id) => ({ id, status: 'completed' as OrderStatus })),
      });
      if (!batchResult.success) throw new Error(batchResult.error);
      const statusFailed = batchErrorIds(batchResult.data, 'update');
      const succeededIds = selectedOrderIds.filter((id) => !statusFailed.includes(id));

      let noteFailed = 0;
      if (noteText) {
        const notes = await Promise.all(
          succeededIds.map((id) => service.addOrderNote(id, noteText, true))
        );
        noteFailed = notes.filter((r) => !r.success).length;
      }

      if (succeededIds.length > 0) {
        const okSet = new Set(succeededIds);
        const updatedOrders = orders.map((o) =>
          okSet.has(o.id) ? { ...o, status: 'completed' as OrderStatus } : o
        );
        setOrders(updatedOrders);
        await setCachedData('orders', updatedOrders);
        logActivity({
          action: 'order_status_changed',
          entityType: 'order',
          storeId: currentStore.id ?? null,
          storeName: currentStore.name,
          details: `Bulk marked ${succeededIds.length} orders as shipped`,
          changes: { status: { from: 'various', to: 'completed' } },
        });
      }
      setSelectedOrderIds(statusFailed);
      if (statusFailed.length > 0) {
        showToast(`${statusFailed.length} от ${total} поръчки не бяха обновени`, 'warning');
      } else if (noteFailed > 0) {
        showToast(`${noteFailed} от ${succeededIds.length} бележки не бяха добавени`, 'warning');
      } else {
        showToast(`${succeededIds.length} поръчки са маркирани като изпратени`, 'success');
      }
    } catch (err) {
      showToast(
        `Грешка при обновяване: ${err instanceof Error ? err.message : 'Unknown error'}`,
        'error'
      );
    } finally {
      setBulkProcessing(false);
    }
  };

  const handleBulkExport = useCallback((): void => {
    if (selectedOrders.length === 0) return;

    const exportData = selectedOrders.map((order) => ({
      'Order ID': order.id,
      Status: order.status,
      Customer: `${order.billing?.first_name || ''} ${order.billing?.last_name || ''}`.trim(),
      Email: order.billing?.email || '',
      Phone: order.billing?.phone || '',
      Total: order.total,
      Currency: order.currency,
      'Payment Method': order.payment_method_title || order.payment_method || '',
      Date: order.date_created,
      Items: (order.line_items || []).map((item) => `${item.name} x${item.quantity}`).join('; '),
      'Shipping Address': [
        order.shipping?.address_1,
        order.shipping?.city,
        order.shipping?.postcode,
        order.shipping?.country,
      ]
        .filter(Boolean)
        .join(', '),
    }));

    const exportFilename = `orders-export-${new Date().toISOString().split('T')[0]}`;
    const exportColumns = (
      Object.keys(exportData[0] ?? {}) as (keyof (typeof exportData)[0])[]
    ).map((k) => ({
      key: k as string,
      label: k as string,
    }));
    exportToCSV(exportData, exportColumns, exportFilename);
    showToast(`Експортирани ${selectedOrders.length} поръчки`, 'success');
  }, [selectedOrders, showToast]);

  const handleBulkDelete = async (): Promise<void> => {
    if (selectedOrderIds.length === 0 || !currentStore) return;

    if (!isOnline) {
      // Offline: queue one batch_orders delete (already-gone ids count as success on replay)
      const ids = selectedOrderIds;
      const res = await offlineMutate({
        operationType: 'batch_orders',
        queueData: { delete: ids },
        storeId: currentStore.id,
        execute: async () => undefined, // never runs: only reached when offline
      });
      if (!res.queued) return;
      const idSet = new Set(ids);
      const remaining = orders.filter((o) => !idSet.has(o.id));
      setOrders(remaining);
      await setCachedData('orders', remaining);
      setSelectedOrderIds([]);
      return;
    }

    try {
      setBulkProcessing(true);
      const service = new WooCommerceService(currentStore);

      const deleteResult = await service.batchOrders({ delete: selectedOrderIds });
      if (!deleteResult.success) throw new Error(deleteResult.error);
      const failedIds = batchErrorIds(deleteResult.data, 'delete');
      const deletedIds = selectedOrderIds.filter((id) => !failedIds.includes(id));
      if (deletedIds.length === 0) {
        showToast(
          `Грешка при изтриване: ${failedIds.length} от ${selectedOrderIds.length} неуспешни`,
          'error'
        );
        return;
      }

      // Update local state
      const deletedSet = new Set(deletedIds);
      const remainingOrders = orders.filter((order) => !deletedSet.has(order.id));
      setOrders(remainingOrders);
      await setCachedData('orders', remainingOrders);
      logActivity({
        action: 'order_updated',
        entityType: 'order',
        storeId: currentStore?.id ?? null,
        storeName: currentStore?.name,
        details: `Bulk deleted ${deletedIds.length} orders`,
      });

      if (failedIds.length > 0) {
        showToast(
          `${failedIds.length} от ${selectedOrderIds.length} поръчки не бяха изтрити`,
          'warning'
        );
      } else {
        showToast(`Изтрити ${deletedIds.length} поръчки`, 'success');
      }
      setSelectedOrderIds(failedIds);
    } catch (err) {
      showToast(
        `Грешка при изтриване: ${err instanceof Error ? err.message : 'Unknown error'}`,
        'error'
      );
    } finally {
      setBulkProcessing(false);
    }
  };

  // Memoized search results - only recalculates when orders or searchTerm changes.
  // Always returns a fresh array (never the same reference as `orders`) so
  // downstream derived values can't accidentally alias mutable state.
  // Deferred so typing stays responsive while a 50k-order search runs.
  const deferredSearch = useDeferredValue(searchTerm);
  // Offline-created orders (POS) show first; they live only in the queue, never in `orders`.
  const shownOrders = useMemo(
    () => (pendingOrders.length ? [...pendingOrders, ...orders] : orders),
    [pendingOrders, orders]
  );
  const searchedOrders = useMemo(() => {
    if (deferredSearch.trim() === '') return shownOrders.slice();
    return searchOrders(shownOrders, deferredSearch);
  }, [shownOrders, deferredSearch]);

  // Memoized filtered results - only recalculates when searchedOrders or filters change.
  // React Compiler (RC) can't currently prove applyOrderFilters (a pure .filter())
  // won't mutate its input through this chain of memoized values; manual useMemo
  // is correct and this only forgoes the extra compiler-level optimization.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const filteredOrders = useMemo(() => {
    return sortItems(applyOrderFilters(searchedOrders, filters), sort, ORDER_SORT);
  }, [searchedOrders, filters, sort]);

  // Memoized stats - only recalculates when orders change
  const stats = useMemo<OrderStats>(() => {
    const total = shownOrders.length;
    const pending = shownOrders.filter((o) => o.status === 'pending').length;
    const processing = shownOrders.filter((o) => o.status === 'processing').length;
    const completed = shownOrders.filter((o) => o.status === 'completed').length;

    return { total, pending, processing, completed };
  }, [shownOrders]);

  // Memoized check for active filters
  const hasActiveFilters = useMemo(() => {
    return Object.values(filters).some((value) => value !== '' && value !== 'all');
  }, [filters]);

  const clearAllFilters = (): void => {
    setFilters({
      status: 'all',
      dateFrom: '',
      dateTo: '',
      totalMin: '',
      totalMax: '',
      paymentMethod: 'all',
    });
    setSearchTerm('');
    setSearchParams({});
  };

  const applyView = (preset: FilterPreset): void => {
    setFilters(preset.filters as unknown as OrderFilters);
    setSearchTerm(preset.search ?? '');
    if (preset.pageSize) setPageSize(preset.pageSize);
    setSort(normalizeSort(preset.sort, Object.keys(ORDER_SORT)));
    setHiddenColumns(
      normalizeHidden(
        preset.hiddenColumns,
        ORDER_COLUMNS.map((c) => c.key)
      )
    );
    setCurrentPage(1);
  };
  useApplySavedView(applyView);

  const handleApplyPreset = (
    _presetFilters: Record<string, unknown>,
    preset: FilterPreset
  ): void => {
    applyView(preset);
    showToast('Filter preset applied', 'success');
  };

  // Memoized pagination - only recalculates when filteredOrders, currentPage, or pageSize changes.
  // Same React Compiler limitation as filteredOrders above; .slice() is pure.
  /* eslint-disable react-hooks/preserve-manual-memoization */
  const paginatedOrders = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    const endIndex = startIndex + pageSize;
    return filteredOrders.slice(startIndex, endIndex);
  }, [filteredOrders, currentPage, pageSize]);
  /* eslint-enable react-hooks/preserve-manual-memoization */

  const handlePageChange = (page: number): void => {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePageSizeChange = (newPageSize: number): void => {
    setPageSize(newPageSize);
    setCurrentPage(1);
  };

  if (!currentStore) {
    return <EmptyState title="No store selected" message="Please select a store to view orders" />;
  }

  return (
    <div>
      <LoadingIndicator loadingState={loadingState} />
      <ListStatus
        loading={loading || loadingState.isLoading}
        count={filteredOrders.length}
        noun="orders"
      />
      <ToastContainer toasts={toasts} removeToast={removeToast} />

      <PageHeader title="Orders" subtitle="Manage your store orders" />

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <StatCard label="Total Orders" value={stats.total} />
        <StatCard label="Pending" value={stats.pending} color="yellow" />
        <StatCard label="Processing" value={stats.processing} color="blue" />
        <StatCard label="Completed" value={stats.completed} color="green" />
      </div>

      {/* Search and Filters */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-md p-4 mb-6 transition-colors">
        <div className="flex flex-col gap-4">
          {/* Search Bar and Actions */}
          <div className="flex gap-4">
            <div className="flex-1">
              <input
                type="text"
                placeholder="Search by order ID, customer name, or email..."
                value={searchTerm}
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  const value = e.target.value;
                  setSearchTerm(value);
                  // Update URL params to sync with GlobalSearch
                  if (value.trim() !== '') {
                    setSearchParams({ search: value });
                  } else {
                    setSearchParams({});
                  }
                }}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white rounded-md focus:ring-blue-500 focus:border-blue-500"
              />
            </div>
            <button
              onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
              className={`flex items-center gap-2 px-4 py-2 rounded-md transition-colors ${
                hasActiveFilters
                  ? 'bg-blue-600 text-white hover:bg-blue-700'
                  : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600'
              }`}
              title="Toggle advanced filters"
            >
              <Filter className="w-4 h-4" />
              Filters
              {hasActiveFilters && (
                <span className="bg-blue-500 text-white px-1.5 py-0.5 rounded-full text-xs">
                  Active
                </span>
              )}
            </button>
            <FilterPresetManager
              type="orders"
              currentFilters={filters as unknown as Record<string, unknown>}
              currentSearch={searchTerm}
              currentPageSize={pageSize}
              currentSort={sort}
              currentHiddenColumns={hiddenColumns}
              onApplyPreset={handleApplyPreset}
              onSaveSuccess={(preset: FilterPreset) =>
                showToast(`Preset "${preset.name}" saved`, 'success')
              }
            />
            <ColumnsMenu
              columns={ORDER_COLUMNS}
              hidden={hiddenColumns}
              onChange={setHiddenColumns}
            />
            <ExportMenu onExportCSV={handleExportCSV} onExportPDF={handleExportPDF} />
            <button
              onClick={() => refreshOrders?.()}
              className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
              title="Refresh orders"
            >
              <RefreshCw className={`w-4 h-4 ${loadingState.isLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {/* Advanced Filters */}
          {showAdvancedFilters && (
            <OrdersAdvancedFilters
              filters={filters}
              onFilterChange={(patch) => setFilters({ ...filters, ...patch })}
              hasActiveFilters={hasActiveFilters}
              searchTerm={searchTerm}
              onClearAll={clearAllFilters}
              filteredOrdersCount={filteredOrders.length}
              ordersCount={orders.length}
            />
          )}
        </div>

        {/* Bulk Actions Bar */}
        {selectedOrderIds.length > 0 && (
          <BulkActionsBar
            selectedCount={selectedOrderIds.length}
            selectedOrders={selectedOrders}
            onStatusChange={handleBulkStatusUpdate}
            onMarkShipped={handleBulkMarkShipped}
            onExport={handleBulkExport}
            onDelete={handleBulkDelete}
            onClearSelection={() => setSelectedOrderIds([])}
            isProcessing={bulkProcessing}
          />
        )}
      </div>

      {loading ? (
        <div className="text-center py-12">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
          <p className="mt-4 text-gray-600">Loading orders...</p>
        </div>
      ) : error ? (
        <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-md">
          {error}
        </div>
      ) : (
        <OrdersTable
          paginatedOrders={paginatedOrders}
          selectedOrderIds={selectedOrderIds}
          onSelectAll={handleSelectAll}
          onSelectOrder={handleSelectOrder}
          onStatusChange={updateOrderStatus}
          currentPage={currentPage}
          totalItems={filteredOrders.length}
          pageSize={pageSize}
          onPageChange={handlePageChange}
          onPageSizeChange={handlePageSizeChange}
          sort={sort}
          onSort={(s) => {
            setSort(s);
            setCurrentPage(1);
          }}
          hiddenColumns={hiddenColumns}
        />
      )}
    </div>
  );
}

export default OrdersPage;
