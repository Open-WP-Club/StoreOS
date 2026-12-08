import { getAppLocale } from '../utils/dateTime';
import React, { useEffect, useState, useMemo, useCallback, ChangeEvent } from 'react';
import { confirmAction } from '../components/confirmAction';
import { useSearchParams } from 'react-router-dom';
import { useStoreConfig, useCache, useActivityLog } from '../stores';
import { batchErrorIds } from '../utils/batchResult';
import WooCommerceService from '../services/woocommerce';
import { formatPrice } from '../utils/currency';
import PendingBadge from '../components/PendingBadge';
import { stripPending, usePlaceholders } from '../utils/offlinePlaceholders';
import { exportToCSV } from '../utils/csvExport';
import { exportTableToPDF } from '../utils/pdfExport';
import ExportMenu from '../components/ExportMenu';
import Pagination from '../components/Pagination';
import ToastContainer from '../components/ToastContainer';
import LoadingIndicator from '../components/LoadingIndicator';
import ListStatus from '../components/ListStatus';
import CouponFormModal from '../components/CouponFormModal';
import { useToast } from '../hooks/useToast';
import { useOfflineMutation } from '../hooks/useOfflineMutation';
import { useProgressiveLoading } from '../hooks/useProgressiveLoading';
import { useCouponForm } from '../hooks/useCouponForm';
import {
  RefreshCw,
  Search,
  Plus,
  Edit,
  Trash2,
  Copy,
  Tag,
  Percent,
  DollarSign,
  Calendar,
  Check,
  Zap,
  TrendingUp,
  Award,
  BarChart3,
  CheckCircle,
  AlertTriangle,
} from 'lucide-react';
import type { Coupon, CouponDiscountType } from '../types';
import { EMPTY_COUPONS } from '../constants';
import StatCard from '../components/StatCard';
import PageHeader from '../components/PageHeader';
import EmptyState from '../components/EmptyState';
import BulkGenerateCouponsModal from '../components/BulkGenerateCouponsModal';
import CopyToStoreModal from '../components/CopyToStoreModal';
import { tx, wordLabel } from '../utils/i18n';

interface CouponStats {
  total: number;
  active: number;
  expired: number;
  totalUsage: number;
  totalDiscountGiven: number;
  mostUsedCoupon: string;
  avgUsesPerCoupon: number;
  fullyUsed: number;
}

function CouponsPage(): React.ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const getCachedData = useCache((state) => state.getCachedData);
  const setCachedData = useCache((state) => state.setCachedData);
  const clearCacheForType = useCache((state) => state.clearCacheForType);
  const couponsFromCache = useCache((state) => state.cache.coupons?.data || EMPTY_COUPONS);
  const logActivity = useActivityLog((state) => state.logActivity);
  const currentStore = useStoreConfig((state) => state.getCurrentStore());
  const toast = useToast();
  const { mutate: offlineMutate } = useOfflineMutation();

  const [baseCoupons, setCoupons] = useState<Coupon[]>(couponsFromCache);
  const placeholders = usePlaceholders('coupon', currentStore?.id);
  const coupons = useMemo(
    () => (placeholders.length ? [...placeholders, ...stripPending(baseCoupons)] : baseCoupons),
    [placeholders, baseCoupons]
  );
  const [loading, setLoading] = useState<boolean>(couponsFromCache.length === 0);
  const [loadError, setLoadError] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>(searchParams.get('search') || '');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'expired'>('all');
  const [filterDiscountType, setFilterDiscountType] = useState<'all' | CouponDiscountType>('all');
  const [showBulkModal, setShowBulkModal] = useState<boolean>(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [copyOpen, setCopyOpen] = useState<boolean>(false);

  const { loadingState } = useProgressiveLoading();

  const handleCloseModal = useCallback(() => {
    setShowCreateModal(false);
  }, []);

  const form = useCouponForm({
    currentStore,
    coupons,
    onSuccess: async (updatedCoupons) => {
      setCoupons(updatedCoupons);
      await setCachedData('coupons', updatedCoupons, currentStore?.id);
    },
    onClose: handleCloseModal,
    toast,
    logActivity,
  });

  // Load coupons from cache or API
  useEffect(() => {
    const loadCoupons = async (): Promise<void> => {
      if (!currentStore) return;

      const cached = await getCachedData('coupons');
      if (cached && Array.isArray(cached) && cached.length > 0) {
        setCoupons(cached as Coupon[]);
        setLoading(false);
        return;
      }

      setLoading(true);
      setLoadError('');
      try {
        const service = new WooCommerceService(currentStore);
        const result = await service.getAllCoupons({ per_page: 50 });
        if (result.success) {
          setCoupons(result.data);
          await setCachedData('coupons', result.data, currentStore?.id);
        } else {
          toast.showToast(result.error || tx('manage.failedToLoadCoupons'), 'error');
          setLoadError(result.error || tx('manage.failedToLoadCoupons'));
        }
      } catch (err) {
        toast.showToast(
          tx('orders.error', err instanceof Error ? err.message : wordLabel('Unknown error')),
          'error'
        );
        setLoadError(err instanceof Error ? err.message : tx('orders.unknownError'));
      } finally {
        setLoading(false);
      }
    };

    loadCoupons();
  }, [currentStore, getCachedData, setCachedData, toast]);

  // Sync with cache
  const [prevCouponsFromCache, setPrevCouponsFromCache] = useState(couponsFromCache);
  if (prevCouponsFromCache !== couponsFromCache) {
    setPrevCouponsFromCache(couponsFromCache);
    if (couponsFromCache.length > 0) {
      setCoupons(couponsFromCache);
      setLoading(false);
    }
  }

  const isExpired = useCallback(
    (coupon: Coupon): boolean =>
      !!coupon.date_expires && new Date(coupon.date_expires) < new Date(),
    []
  );

  const stats = useMemo<CouponStats>(() => {
    const total = coupons.length;
    const active = coupons.filter((c) => !isExpired(c)).length;
    const expired = coupons.filter((c) => isExpired(c)).length;
    const totalUsage = coupons.reduce((sum, c) => sum + c.usage_count, 0);
    const totalDiscountGiven = coupons.reduce(
      (sum, c) => sum + parseFloat(c.amount || '0') * c.usage_count,
      0
    );
    const mostUsed = coupons.reduce(
      (best, c) => (c.usage_count > (best?.usage_count ?? 0) ? c : best),
      coupons[0] as Coupon | undefined
    );
    return {
      total,
      active,
      expired,
      totalUsage,
      totalDiscountGiven,
      mostUsedCoupon: mostUsed ? mostUsed.code : '-',
      avgUsesPerCoupon: total > 0 ? Math.round((totalUsage / total) * 10) / 10 : 0,
      fullyUsed: coupons.filter(
        (c) => c.usage_limit !== null && c.usage_limit > 0 && c.usage_count >= c.usage_limit
      ).length,
    };
  }, [coupons, isExpired]);

  const filteredCoupons = useMemo(() => {
    let result = coupons;
    if (filterStatus === 'active') result = result.filter((c) => !isExpired(c));
    else if (filterStatus === 'expired') result = result.filter((c) => isExpired(c));
    if (filterDiscountType !== 'all')
      result = result.filter((c) => c.discount_type === filterDiscountType);
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      result = result.filter(
        (c) => c.code?.toLowerCase().includes(term) || c.description?.toLowerCase().includes(term)
      );
    }
    return result;
  }, [coupons, searchTerm, filterStatus, filterDiscountType, isExpired]);

  const paginatedCoupons = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredCoupons.slice(start, start + pageSize);
  }, [filteredCoupons, currentPage, pageSize]);

  const [prevFilters, setPrevFilters] = useState({
    searchTerm,
    filterStatus,
    filterDiscountType,
  });
  if (
    prevFilters.searchTerm !== searchTerm ||
    prevFilters.filterStatus !== filterStatus ||
    prevFilters.filterDiscountType !== filterDiscountType
  ) {
    setPrevFilters({ searchTerm, filterStatus, filterDiscountType });
    setCurrentPage(1);
  }

  const handleRefresh = useCallback(async (): Promise<void> => {
    if (!currentStore) return;
    setLoading(true);
    setLoadError('');
    try {
      await clearCacheForType('coupons');
      const service = new WooCommerceService(currentStore);
      const result = await service.getAllCoupons({ per_page: 50 });
      if (result.success) {
        setCoupons(result.data);
        await setCachedData('coupons', result.data, currentStore?.id);
        toast.showToast(tx('manage.couponsRefreshed'), 'success');
      } else {
        toast.showToast(result.error || tx('manage.failedToRefreshCoupons'), 'error');
        setLoadError(result.error || tx('manage.failedToRefreshCoupons'));
      }
    } catch (err) {
      toast.showToast(
        tx('orders.error', err instanceof Error ? err.message : wordLabel('Unknown error')),
        'error'
      );
      setLoadError(err instanceof Error ? err.message : tx('orders.unknownError'));
    } finally {
      setLoading(false);
    }
  }, [currentStore, clearCacheForType, setCachedData, toast]);

  const handleExportCSV = useCallback((): void => {
    if (!currentStore) return;
    exportToCSV(
      filteredCoupons,
      [
        { key: 'id', label: tx('manage.couponId') },
        { key: 'code', label: tx('products.code') },
        { key: 'discount_type', label: tx('manage.type') },
        { key: 'amount', label: tx('pos.amount') },
        { key: 'usage_count', label: tx('manage.uses') },
        { key: 'usage_limit', label: tx('manage.limit') },
        { key: 'date_expires', label: tx('manage.expires') },
        { key: 'description', label: tx('products.description') },
      ],
      `coupons-${currentStore.name}-${new Date().toISOString().split('T')[0]}.csv`
    );
  }, [currentStore, filteredCoupons]);

  const handleExportPDF = useCallback((): void => {
    if (!currentStore) return;
    exportTableToPDF(
      filteredCoupons,
      [
        { key: 'code', label: tx('products.code') },
        { key: 'discount_type', label: tx('manage.type') },
        { key: 'amount', label: tx('pos.amount') },
        { key: 'usage_count', label: tx('manage.uses') },
        { key: 'usage_limit', label: tx('manage.limit') },
        { key: 'date_expires', label: tx('manage.expires') },
      ],
      { title: tx('manage.coupons', currentStore.name) }
    ).catch(() => toast.showToast(tx('orders.pdfExportFailed'), 'error'));
  }, [currentStore, filteredCoupons, toast]);

  const handleCreateCoupon = useCallback((): void => {
    form.initForCreate();
    setShowCreateModal(true);
  }, [form]);

  const handleEditCoupon = useCallback(
    (coupon: Coupon): void => {
      form.initForEdit(coupon);
      setShowCreateModal(true);
    },
    [form]
  );

  const handleDuplicateCoupon = useCallback(
    async (coupon: Coupon): Promise<void> => {
      if (!currentStore) return;
      const newCode = `${coupon.code}-copy-${Date.now().toString(36)}`;
      const couponData = {
        code: newCode,
        discount_type: coupon.discount_type,
        amount: coupon.amount,
        description: coupon.description,
        individual_use: coupon.individual_use,
        free_shipping: coupon.free_shipping,
        minimum_amount: coupon.minimum_amount,
        maximum_amount: coupon.maximum_amount,
        exclude_sale_items: coupon.exclude_sale_items,
      };

      await offlineMutate({
        operationType: 'create_coupon',
        queueData: couponData as Record<string, unknown>,
        storeId: currentStore.id,
        execute: async () => {
          const service = new WooCommerceService(currentStore);
          const result = await service.createCoupon(couponData);
          if (!result.success) throw new Error(result.error);
          return result;
        },
        onSuccess: async (result) => {
          const updated = [result.data, ...coupons];
          setCoupons(updated);
          await setCachedData('coupons', updated, currentStore?.id);
          logActivity({
            action: 'coupon_created',
            entityType: 'coupon',
            entityId: result.data.id,
            entityName: result.data.code,
            storeId: currentStore.id ?? null,
            storeName: currentStore.name,
            details: tx('rest.duplicatedFrom', coupon.code),
          });
          toast.showToast(tx('manage.couponDuplicatedSuccessfully'), 'success');
        },
        onError: (error) => toast.showToast(tx('manage.failedToDuplicateCoupon', error), 'error'),
      });
    },
    [currentStore, coupons, setCachedData, logActivity, toast, offlineMutate]
  );

  const handleDeleteCoupon = useCallback(
    async (couponId: number): Promise<void> => {
      if (
        !currentStore ||
        !(await confirmAction({
          title: tx('common.delete2'),
          message: tx('manage.areYouSureYouWant'),
          confirmLabel: tx('common.delete2'),
        }))
      )
        return;
      const deleted = coupons.find((c) => c.id === couponId);

      await offlineMutate({
        operationType: 'delete_coupon',
        queueData: { id: couponId },
        storeId: currentStore.id,
        execute: async () => {
          const service = new WooCommerceService(currentStore);
          const result = await service.deleteCoupon(couponId);
          if (!result.success) throw new Error(result.error);
          return result;
        },
        onSuccess: async () => {
          const updated = coupons.filter((c) => c.id !== couponId);
          setCoupons(updated);
          await setCachedData('coupons', updated, currentStore?.id);
          logActivity({
            action: 'coupon_deleted',
            entityType: 'coupon',
            entityId: couponId,
            entityName: deleted?.code,
            storeId: currentStore.id ?? null,
            storeName: currentStore.name,
          });
          toast.showToast(tx('manage.couponDeletedSuccessfully'), 'success');
        },
        onError: (error) => toast.showToast(tx('manage.failedToDeleteCoupon', error), 'error'),
      });
    },
    [currentStore, coupons, setCachedData, logActivity, toast, offlineMutate]
  );

  const handleBulkDelete = useCallback(async (): Promise<void> => {
    if (selectedIds.length === 0 || !currentStore) return;
    const ok = await confirmAction({
      title: tx('common.delete2'),
      message: `Are you sure you want to delete selectedIds.length} coupons?`,
      confirmLabel: tx('common.delete2'),
    });
    if (!ok) return;
    const ids = selectedIds;

    const res = await offlineMutate({
      operationType: 'batch_coupons',
      queueData: { delete: ids },
      storeId: currentStore.id,
      execute: async (d) => {
        const service = new WooCommerceService(currentStore);
        const result = await service.batchCoupons({ delete: d.delete as number[] });
        if (!result.success) throw new Error(result.error);
        return result.data;
      },
      onSuccess: async (data) => {
        const failedIds = batchErrorIds(data, 'delete');
        const deletedIds = ids.filter((id) => !failedIds.includes(id));
        const updated = coupons.filter((c) => !deletedIds.includes(c.id));
        setCoupons(updated);
        await setCachedData('coupons', updated, currentStore?.id);
        logActivity({
          action: 'coupon_deleted',
          entityType: 'coupon',
          storeId: currentStore.id ?? null,
          storeName: currentStore.name,
          details: tx('rest.bulkDeletedCoupons', deletedIds.length),
        });
        setSelectedIds(failedIds);
        if (failedIds.length > 0) {
          toast.showToast(
            tx('manage.ofCouponsFailedToDelete', failedIds.length, ids.length),
            'warning'
          );
        } else {
          toast.showToast(tx('manage.deletedCoupons', deletedIds.length), 'success');
        }
      },
      onError: (error) => toast.showToast(tx('manage.failedToDeleteCoupons', error), 'error'),
    });
    if (res.queued) {
      // Optimistic: drop from the list now, the queued batch deletes them on reconnect.
      const updated = coupons.filter((c) => !ids.includes(c.id));
      setCoupons(updated);
      await setCachedData('coupons', updated, currentStore?.id);
      setSelectedIds([]);
    }
  }, [selectedIds, currentStore, coupons, setCachedData, logActivity, toast, offlineMutate]);

  const toggleSelected = useCallback((id: number): void => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
  }, []);

  const allPageSelected =
    paginatedCoupons.length > 0 && paginatedCoupons.every((c) => selectedIds.includes(c.id));

  const toggleAllOnPage = useCallback((): void => {
    const pageIds = paginatedCoupons.map((c) => c.id);
    setSelectedIds((prev) =>
      pageIds.every((id) => prev.includes(id))
        ? prev.filter((id) => !pageIds.includes(id))
        : [...new Set([...prev, ...pageIds])]
    );
  }, [paginatedCoupons]);

  const getDiscountDisplay = useCallback((coupon: Coupon): string => {
    switch (coupon.discount_type) {
      case 'percent':
        return `${coupon.amount}%`;
      case 'fixed_cart':
      case 'fixed_product':
        return formatPrice(coupon.amount);
      default:
        return coupon.amount;
    }
  }, []);

  if (!currentStore) {
    return (
      <EmptyState
        title={tx('orders.noStoreSelected')}
        message={tx('manage.pleaseSelectAStoreTo')}
      />
    );
  }

  return (
    <div>
      <LoadingIndicator loadingState={loadingState} />
      <ListStatus
        loading={loading || loadingState.isLoading}
        count={filteredCoupons.length}
        noun="coupons"
      />
      <ToastContainer toasts={toast.toasts} removeToast={toast.removeToast} />

      <PageHeader title={tx('common.coupons')} subtitle={tx('manage.manageYourDiscountCodes')} />

      {/* Stats Row 1 */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
        <StatCard label={tx('manage.totalCoupons')} value={stats.total} icon={Tag} />
        <StatCard label={tx('status.active')} value={stats.active} color="green" icon={Check} />
        <StatCard label={tx('manage.expired')} value={stats.expired} color="red" icon={Calendar} />
        <StatCard
          label={tx('manage.totalUses')}
          value={stats.totalUsage}
          color="blue"
          icon={Percent}
        />
      </div>

      {/* Stats Row 2 */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <StatCard
          label={tx('manage.totalDiscountGiven')}
          value={`~${formatPrice(stats.totalDiscountGiven.toString())}`}
          color="purple"
          icon={TrendingUp}
        />
        <StatCard
          label={tx('manage.mostUsedCoupon')}
          value={stats.mostUsedCoupon}
          color="yellow"
          icon={Award}
        />
        <StatCard
          label={tx('manage.avgUsesCoupon')}
          value={stats.avgUsesPerCoupon}
          color="blue"
          icon={BarChart3}
        />
        <StatCard
          label={tx('manage.fullyUsed')}
          value={stats.fullyUsed}
          color="green"
          icon={CheckCircle}
        />
      </div>

      {/* Search and Actions */}
      <div className="card p-4 mb-6 transition-colors">
        <div className="toolbar">
          <div className="toolbar-search xl:w-full xl:flex-none">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="text"
              placeholder={tx('manage.searchByCodeOrDescription')}
              value={searchTerm}
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                const value = e.target.value;
                setSearchTerm(value);
                if (value.trim()) setSearchParams({ search: value });
                else setSearchParams({});
              }}
              className="input w-full pl-10"
            />
          </div>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as 'all' | 'active' | 'expired')}
            className="input"
          >
            <option value="all">{tx('manage.allStatuses')}</option>
            <option value="active">{tx('status.active')}</option>
            <option value="expired">{tx('manage.expired')}</option>
          </select>
          <select
            value={filterDiscountType}
            onChange={(e) => setFilterDiscountType(e.target.value as 'all' | CouponDiscountType)}
            className="input"
          >
            <option value="all">{tx('manage.allTypes')}</option>
            <option value="percent">{tx('products.percentage')}</option>
            <option value="fixed_cart">{tx('manage.fixedCart')}</option>
            <option value="fixed_product">{tx('manage.fixedProduct')}</option>
          </select>
          <button onClick={handleCreateCoupon} className="btn btn-primary">
            <Plus className="w-4 h-4" />
            {tx('manage.createCoupon')}
          </button>
          <button onClick={() => setShowBulkModal(true)} className="btn btn-secondary">
            <Zap className="w-4 h-4" />
            {tx('manage.bulkGenerate')}
          </button>
          {selectedIds.length > 0 && (
            <button onClick={() => setCopyOpen(true)} className="btn btn-secondary">
              {tx('manage.copyToStore', selectedIds.length)}
            </button>
          )}
          {selectedIds.length > 0 && (
            <button onClick={handleBulkDelete} className="btn btn-danger">
              <Trash2 className="w-4 h-4" />
              {tx('manage.deleteSelected', selectedIds.length)}
            </button>
          )}
          <ExportMenu onExportCSV={handleExportCSV} onExportPDF={handleExportPDF} />
          <button
            onClick={handleRefresh}
            disabled={loading}
            aria-label={tx('manage.refreshCoupons')}
            className="btn btn-secondary"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            {tx('pos.refresh')}
          </button>
        </div>
        <div className="mt-3 text-sm text-gray-600 dark:text-gray-400">
          {tx('orders.showing')}
          <span className="font-semibold text-gray-900 dark:text-white">
            {filteredCoupons.length}
          </span>
          {tx('orders.of')}
          <span className="font-semibold text-gray-900 dark:text-white">{coupons.length}</span>
          {tx('manage.coupons2')}
        </div>
      </div>

      {/* Table */}
      {loadError && coupons.length === 0 && !loading ? (
        <EmptyState
          icon={AlertTriangle}
          title={tx('manage.couldnTLoadCoupons')}
          message={loadError}
          actionLabel="Retry"
          onAction={handleRefresh}
        />
      ) : loading ? (
        <div className="text-center py-12">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600" />
          <p className="mt-4 text-gray-600 dark:text-gray-400">{tx('manage.loadingCoupons')}</p>
        </div>
      ) : (
        <div className="card overflow-hidden transition-colors">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
              <thead className="bg-gray-50 dark:bg-gray-700">
                <tr>
                  <th scope="col" className="px-4 py-3 w-8">
                    <input
                      type="checkbox"
                      aria-label={tx('manage.selectAllCouponsOnPage')}
                      checked={allPageSelected}
                      onChange={toggleAllOnPage}
                    />
                  </th>
                  {['Code', 'Type', 'Amount', 'Usage', 'Expires', 'Status', 'Actions'].map((h) => (
                    <th
                      scope="col"
                      key={h}
                      className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider"
                    >
                      {wordLabel(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                {paginatedCoupons.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-6 py-8 text-center text-gray-500 dark:text-gray-400"
                    >
                      {tx('manage.noCouponsFound')}
                    </td>
                  </tr>
                ) : (
                  paginatedCoupons.map((coupon) => {
                    const expired = isExpired(coupon);
                    return (
                      <tr
                        key={coupon.id}
                        className={`hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors ${expired ? 'opacity-60' : ''}`}
                      >
                        <td className="px-4 py-4">
                          <input
                            type="checkbox"
                            aria-label={tx('manage.selectCoupon', coupon.code)}
                            checked={selectedIds.includes(coupon.id)}
                            onChange={() => toggleSelected(coupon.id)}
                          />
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex items-center gap-2">
                            <Tag className="w-4 h-4 text-gray-400" />
                            <span className="font-mono text-sm font-bold text-gray-900 dark:text-white">
                              {coupon.code}
                            </span>
                            {coupon._pending && <PendingBadge />}
                          </div>
                          {coupon.description && (
                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 truncate max-w-xs">
                              {coupon.description}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                          <span className="flex items-center gap-1 text-sm text-gray-600 dark:text-gray-300">
                            {coupon.discount_type === 'percent' ? (
                              <Percent className="w-4 h-4" />
                            ) : (
                              <DollarSign className="w-4 h-4" />
                            )}
                            {coupon.discount_type.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap text-sm font-medium text-gray-900 dark:text-white">
                          {getDiscountDisplay(coupon)}
                          {coupon.free_shipping && (
                            <span className="ml-2 text-xs text-green-600 dark:text-green-400">
                              {tx('manage.freeShipping')}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                          {coupon.usage_count}
                          {coupon.usage_limit && ` / ${coupon.usage_limit}`}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                          {coupon.date_expires
                            ? new Date(coupon.date_expires).toLocaleDateString(getAppLocale())
                            : tx('manage.never')}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                          <span
                            className={`px-2 py-1 text-xs font-semibold rounded-full ${
                              expired
                                ? 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400'
                                : 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400'
                            }`}
                          >
                            {expired ? tx('manage.expired') : tx('status.active')}
                          </span>
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap text-sm space-x-1">
                          <button
                            onClick={() => handleEditCoupon(coupon)}
                            aria-label={tx('manage.editCoupon')}
                            className="btn btn-sm btn-primary text-xs"
                          >
                            <Edit className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => handleDuplicateCoupon(coupon)}
                            aria-label={tx('manage.duplicateCoupon')}
                            className="btn btn-sm btn-secondary text-xs"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => handleDeleteCoupon(coupon.id)}
                            aria-label={tx('manage.deleteCoupon')}
                            className="btn btn-sm btn-danger text-xs"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {filteredCoupons.length > 0 && (
            <Pagination
              currentPage={currentPage}
              totalItems={filteredCoupons.length}
              pageSize={pageSize}
              onPageChange={(page) => {
                setCurrentPage(page);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setCurrentPage(1);
              }}
            />
          )}
        </div>
      )}

      {/* Create/Edit Modal */}
      {showCreateModal && (
        <CouponFormModal
          editingCoupon={form.editingCoupon}
          formData={form.formData}
          formErrors={form.formErrors}
          saving={form.saving}
          onUpdate={form.updateFormData}
          onBlur={form.handleFieldBlur}
          onGenerate={form.generateCouponCode}
          onSave={form.handleSaveCoupon}
          onClose={() => {
            form.reset();
            setShowCreateModal(false);
          }}
        />
      )}

      {copyOpen && currentStore && (
        <CopyToStoreModal
          kind="coupons"
          items={coupons.filter((c) => selectedIds.includes(c.id))}
          sourceStore={currentStore}
          onClose={() => setCopyOpen(false)}
        />
      )}

      {/* Bulk Generate Modal */}
      {showBulkModal && currentStore && (
        <BulkGenerateCouponsModal
          service={new WooCommerceService(currentStore)}
          onClose={() => setShowBulkModal(false)}
          onGenerated={async (newCoupons) => {
            const updated = [...newCoupons, ...coupons];
            setCoupons(updated);
            await setCachedData('coupons', updated, currentStore?.id);
            toast.showToast(
              tx('manage.couponsGeneratedSuccessfully', newCoupons.length),
              'success'
            );
          }}
        />
      )}
    </div>
  );
}

export default CouponsPage;
