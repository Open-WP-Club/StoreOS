import { getAppLocale } from '../utils/dateTime';
import React, { useEffect, useState, useMemo, ChangeEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useStoreConfig } from '../stores';
import WooCommerceService from '../services/woocommerce';
import { exportToCSV } from '../utils/csvExport';
import { exportTableToPDF } from '../utils/pdfExport';
import ExportMenu from '../components/ExportMenu';
import Pagination from '../components/Pagination';
import ToastContainer from '../components/ToastContainer';
import LoadingIndicator from '../components/LoadingIndicator';
import { useToast } from '../hooks/useToast';
import { useOfflineMutation } from '../hooks/useOfflineMutation';
import { batchErrorIds } from '../utils/batchResult';
import { useProgressiveLoading } from '../hooks/useProgressiveLoading';
import {
  RefreshCw,
  Search,
  Star,
  Trash2,
  CheckCircle,
  Clock,
  AlertTriangle,
  MessageSquare,
  ThumbsUp,
  ThumbsDown,
  Eye,
  Shield,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { WooCommerceReview } from '../types';
import StatCard from '../components/StatCard';
import PageHeader from '../components/PageHeader';
import EmptyState from '../components/EmptyState';
import ConfirmDialog from '../components/ConfirmDialog';
import { tx, wordLabel, statusLabel } from '../utils/i18n';

interface ReviewStats {
  total: number;
  approved: number;
  pending: number;
  spam: number;
  averageRating: number;
  verified: number;
  fiveStar: number;
  oneStar: number;
}

type FilterStatus = 'all' | 'approved' | 'hold' | 'spam' | 'trash';
type FilterRating = 'all' | '1' | '2' | '3' | '4' | '5';
type SortBy = 'date' | 'rating_high' | 'rating_low';

function ReviewsPage(): React.ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const currentStore = useStoreConfig((state) => state.getCurrentStore());
  const { toasts, showToast, removeToast } = useToast();
  const { mutate, mutateApi } = useOfflineMutation();

  const [reviews, setReviews] = useState<WooCommerceReview[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchTerm, setSearchTerm] = useState<string>(searchParams.get('search') || '');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('all');
  const [filterRating, setFilterRating] = useState<FilterRating>('all');
  const [sortBy, setSortBy] = useState<SortBy>('date');
  const [expandedReview, setExpandedReview] = useState<number | null>(null);
  const [actionLoading, setActionLoading] = useState<number | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{
    isOpen: boolean;
    reviewId: number | null;
  }>({
    isOpen: false,
    reviewId: null,
  });

  const { loadingState } = useProgressiveLoading();

  // Load reviews from API
  useEffect(() => {
    const loadReviews = async (): Promise<void> => {
      if (!currentStore) return;

      setLoading(true);
      try {
        const service = new WooCommerceService(currentStore);
        const result = await service.getAllReviews({ per_page: 50 });

        if (result.success) {
          setReviews(result.data);
        } else {
          showToast(result.error || tx('manage.failedToLoadReviews'), 'error');
        }
      } catch (err) {
        showToast(
          tx('orders.error', err instanceof Error ? err.message : wordLabel('Unknown error')),
          'error'
        );
      } finally {
        setLoading(false);
      }
    };

    loadReviews();
  }, [currentStore, showToast]);

  // Memoized stats
  const stats = useMemo<ReviewStats>(() => {
    const total = reviews.length;
    const approved = reviews.filter((r) => r.status === 'approved').length;
    const pending = reviews.filter((r) => r.status === 'hold').length;
    const spam = reviews.filter((r) => r.status === 'spam').length;
    const verified = reviews.filter((r) => r.verified).length;
    const fiveStar = reviews.filter((r) => r.rating === 5).length;
    const oneStar = reviews.filter((r) => r.rating === 1).length;

    const totalRating = reviews.reduce((sum, r) => sum + r.rating, 0);
    const averageRating = total > 0 ? Math.round((totalRating / total) * 10) / 10 : 0;

    return {
      total,
      approved,
      pending,
      spam,
      averageRating,
      verified,
      fiveStar,
      oneStar,
    };
  }, [reviews]);

  // Filter and sort reviews
  const filteredReviews = useMemo(() => {
    let result = reviews;

    // Apply status filter
    if (filterStatus !== 'all') {
      result = result.filter((r) => r.status === filterStatus);
    }

    // Apply rating filter
    if (filterRating !== 'all') {
      result = result.filter((r) => r.rating === parseInt(filterRating));
    }

    // Apply search
    if (searchTerm.trim() !== '') {
      const term = searchTerm.toLowerCase();
      result = result.filter(
        (r) =>
          r.reviewer?.toLowerCase().includes(term) ||
          r.reviewer_email?.toLowerCase().includes(term) ||
          r.review?.toLowerCase().includes(term) ||
          r.product_name?.toLowerCase().includes(term) ||
          r.product_id?.toString().includes(term)
      );
    }

    // Apply sort
    if (sortBy === 'rating_high') {
      result = [...result].sort((a, b) => b.rating - a.rating);
    } else if (sortBy === 'rating_low') {
      result = [...result].sort((a, b) => a.rating - b.rating);
    }

    return result;
  }, [reviews, searchTerm, filterStatus, filterRating, sortBy]);

  // Pagination
  const paginatedReviews = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return filteredReviews.slice(startIndex, startIndex + pageSize);
  }, [filteredReviews, currentPage, pageSize]);

  // Reset page on filter change (render-time adjustment, see
  // https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes)
  const filterKey = `${searchTerm}|${filterStatus}|${filterRating}|${sortBy}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (prevFilterKey !== filterKey) {
    setPrevFilterKey(filterKey);
    setCurrentPage(1);
  }

  const handleRefresh = async (): Promise<void> => {
    if (!currentStore) return;

    setLoading(true);
    try {
      const service = new WooCommerceService(currentStore);
      const result = await service.getAllReviews({ per_page: 50 });

      if (result.success) {
        setReviews(result.data);
        showToast(tx('manage.reviewsRefreshed'), 'success');
      } else {
        showToast(result.error || tx('manage.failedToRefreshReviews'), 'error');
      }
    } catch (err) {
      showToast(
        tx('orders.error', err instanceof Error ? err.message : wordLabel('Unknown error')),
        'error'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = async (
    reviewId: number,
    newStatus: 'approved' | 'hold' | 'spam' | 'trash'
  ): Promise<void> => {
    if (!currentStore) return;

    setActionLoading(reviewId);
    try {
      const service = new WooCommerceService(currentStore);
      let updated: WooCommerceReview | null = null;
      const res = await mutate({
        operationType: 'update_review',
        queueData: { id: reviewId, status: newStatus },
        current: reviews as unknown as Record<string, unknown>[],
        storeId: currentStore.id,
        execute: async () => {
          const result = await service
            .updateReview(reviewId, { status: newStatus })
            .catch((err: unknown) => {
              throw new Error(
                tx('orders.error', err instanceof Error ? err.message : wordLabel('Unknown error'))
              );
            });
          if (!result.success) throw new Error(result.error || tx('manage.failedToUpdateReview'));
          updated = result.data;
        },
        onError: (msg) => showToast(msg, 'error'),
      });

      if (res.queued) {
        setReviews((prev) =>
          prev.map((r) => (r.id === reviewId ? { ...r, status: newStatus } : r))
        );
      } else if (res.success && updated) {
        setReviews((prev) =>
          prev.map((r) => (r.id === reviewId ? (updated as WooCommerceReview) : r))
        );
        const statusLabels: Record<string, string> = {
          approved: 'approved',
          hold: 'set to pending',
          spam: 'marked as spam',
          trash: 'trashed',
        };
        showToast(tx('manage.review', statusLabels[newStatus]), 'success');
      }
    } catch (err) {
      showToast(
        tx('orders.error', err instanceof Error ? err.message : wordLabel('Unknown error')),
        'error'
      );
    } finally {
      setActionLoading(null);
    }
  };

  const handleBulkApprove = async (): Promise<void> => {
    if (!currentStore) return;

    const pendingReviews = reviews.filter((r) => r.status === 'hold');
    if (pendingReviews.length === 0) {
      showToast(tx('manage.noPendingReviewsToApprove'), 'info');
      return;
    }

    setLoading(true);
    try {
      const service = new WooCommerceService(currentStore);
      const updates = pendingReviews.map((r) => ({
        id: r.id,
        status: 'approved' as const,
      }));
      let failedIds: number[] = [];
      const res = await mutate({
        operationType: 'batch_reviews',
        queueData: { update: updates },
        current: pendingReviews as unknown as Record<string, unknown>[],
        storeId: currentStore.id,
        execute: async () => {
          const result = await service.batchUpdateReviews(updates);
          if (!result.success) throw new Error(result.error || tx('manage.failedToApproveReviews'));
          failedIds = batchErrorIds(result.data, 'update');
        },
        onError: (msg) => showToast(msg, 'error'),
      });

      if (res.queued || res.success) {
        const approved = new Set(updates.map((u) => u.id).filter((id) => !failedIds.includes(id)));
        setReviews((prev) =>
          prev.map((r) => (approved.has(r.id) ? { ...r, status: 'approved' as const } : r))
        );
        if (res.success) {
          showToast(
            failedIds.length
              ? tx('manage.ofFailed', failedIds.length, updates.length)
              : tx('manage.reviewsApproved', updates.length),
            failedIds.length ? 'error' : 'success'
          );
        }
      }
    } catch (err) {
      showToast(
        tx('orders.error', err instanceof Error ? err.message : wordLabel('Unknown error')),
        'error'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteReview = async (reviewId: number): Promise<void> => {
    if (!currentStore) return;

    setActionLoading(reviewId);
    try {
      const service = new WooCommerceService(currentStore);
      const res = await mutateApi(
        'delete_review',
        { id: reviewId },
        currentStore.id,
        () => service.deleteReview(reviewId),
        (msg) => showToast(msg, 'error'),
        tx('rest.failedToDeleteReview')
      );

      if (res.queued || res.success) {
        setReviews((prev) => prev.filter((r) => r.id !== reviewId));
        if (res.success) showToast(tx('manage.reviewDeletedPermanently'), 'success');
      }
    } catch (err) {
      showToast(
        tx('orders.error', err instanceof Error ? err.message : wordLabel('Unknown error')),
        'error'
      );
    } finally {
      setActionLoading(null);
      setDeleteConfirm({ isOpen: false, reviewId: null });
    }
  };

  const handleExportCSV = (): void => {
    if (!currentStore) return;

    const columns = [
      { key: 'id', label: tx('manage.reviewId') },
      { key: 'product_name', label: tx('orders.product') },
      { key: 'reviewer', label: tx('manage.reviewer') },
      { key: 'reviewer_email', label: tx('orders.email') },
      { key: 'rating', label: tx('manage.rating') },
      { key: 'status', label: tx('orders.status') },
      { key: 'verified', label: tx('manage.verified') },
      { key: 'date_created', label: tx('orders.date') },
      { key: 'review', label: tx('manage.reviewText') },
    ];

    const filename = `reviews-${currentStore.name}-${new Date().toISOString().split('T')[0]}.csv`;
    exportToCSV(
      filteredReviews.map((r) => ({
        ...r,
        review: r.review.replace(/<[^>]*>/g, ''),
      })),
      columns,
      filename
    );
  };

  const handleExportPDF = (): void => {
    if (!currentStore) return;

    const columns = [
      { key: 'product_name', label: tx('orders.product') },
      { key: 'reviewer', label: tx('manage.reviewer') },
      { key: 'rating', label: tx('manage.rating') },
      { key: 'status', label: tx('orders.status') },
      { key: 'date_created', label: tx('orders.date') },
    ];

    exportTableToPDF(filteredReviews, columns, {
      title: tx('manage.reviews', currentStore.name),
    }).catch(() => showToast(tx('orders.pdfExportFailed'), 'error'));
  };

  const handlePageChange = (page: number): void => {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePageSizeChange = (newPageSize: number): void => {
    setPageSize(newPageSize);
    setCurrentPage(1);
  };

  const renderStars = (rating: number, size: 'sm' | 'md' = 'sm'): React.ReactElement => {
    const sizeClass = size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';
    return (
      <div className="flex items-center gap-0.5">
        {[1, 2, 3, 4, 5].map((star) => (
          <Star
            key={star}
            className={`${sizeClass} ${
              star <= rating
                ? 'text-yellow-400 fill-yellow-400'
                : 'text-gray-300 dark:text-gray-600'
            }`}
          />
        ))}
      </div>
    );
  };

  const getStatusBadge = (status: string): React.ReactElement => {
    const styles: Record<string, string> = {
      approved: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
      hold: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400',
      spam: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
      trash: 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-400',
    };
    const labels: Record<string, string> = {
      approved: statusLabel('approved'),
      hold: statusLabel('pending'),
      spam: statusLabel('spam'),
      trash: statusLabel('trash'),
    };

    return (
      <span
        className={`px-2 py-1 text-xs font-semibold rounded-full ${styles[status] || styles.hold}`}
      >
        {labels[status] || status}
      </span>
    );
  };

  const stripHtml = (html: string): string => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return doc.body.textContent || '';
  };

  if (!currentStore) {
    return (
      <EmptyState
        title={tx('orders.noStoreSelected')}
        message={tx('manage.pleaseSelectAStoreTo3')}
      />
    );
  }

  return (
    <div>
      <LoadingIndicator loadingState={loadingState} />
      <ToastContainer toasts={toasts} removeToast={removeToast} />

      <PageHeader
        title={tx('common.reviews')}
        subtitle={tx('manage.manageProductReviewsAndRatings')}
      />

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
        <StatCard label={tx('manage.totalReviews')} value={stats.total} icon={MessageSquare} />
        <StatCard
          label={tx('status.approved')}
          value={stats.approved}
          color="green"
          icon={CheckCircle}
        />
        <StatCard label={tx('status.pending')} value={stats.pending} color="yellow" icon={Clock} />
        <StatCard
          label={tx('manage.avgRating')}
          value={stats.averageRating > 0 ? `${stats.averageRating} / 5` : '-'}
          color="blue"
          icon={Star}
        />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <StatCard
          label={tx('manage.verified')}
          value={stats.verified}
          color="purple"
          icon={Shield}
        />
        <StatCard
          label={tx('manage.5Stars')}
          value={stats.fiveStar}
          color="green"
          icon={ThumbsUp}
        />
        <StatCard label={tx('manage.1Star')} value={stats.oneStar} color="red" icon={ThumbsDown} />
        <StatCard label={tx('status.spam')} value={stats.spam} color="red" icon={AlertTriangle} />
      </div>

      {/* Search and Actions */}
      <div className="card p-4 mb-6 transition-colors">
        <div className="toolbar">
          <div className="toolbar-search">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="text"
              placeholder={tx('manage.searchByReviewerEmailProduct')}
              value={searchTerm}
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                const value = e.target.value;
                setSearchTerm(value);
                if (value.trim() !== '') {
                  setSearchParams({ search: value });
                } else {
                  setSearchParams({});
                }
              }}
              className="input w-full pl-10"
            />
          </div>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as FilterStatus)}
            className="input"
          >
            <option value="all">{tx('manage.allStatuses')}</option>
            <option value="approved">{tx('status.approved')}</option>
            <option value="hold">{tx('status.pending')}</option>
            <option value="spam">{tx('status.spam')}</option>
            <option value="trash">{tx('manage.trashed')}</option>
          </select>
          <select
            value={filterRating}
            onChange={(e) => setFilterRating(e.target.value as FilterRating)}
            className="input"
          >
            <option value="all">{tx('manage.allRatings')}</option>
            <option value="5">{tx('manage.5Stars')}</option>
            <option value="4">{tx('manage.4Stars')}</option>
            <option value="3">{tx('manage.3Stars')}</option>
            <option value="2">{tx('manage.2Stars')}</option>
            <option value="1">{tx('manage.1Star')}</option>
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortBy)}
            className="input"
          >
            <option value="date">{tx('manage.newestFirst')}</option>
            <option value="rating_high">{tx('manage.highestRating')}</option>
            <option value="rating_low">{tx('manage.lowestRating')}</option>
          </select>
          {stats.pending > 0 && (
            <button
              onClick={handleBulkApprove}
              disabled={loading}
              className="btn btn-primary"
              title={tx('manage.approveAllPendingReviews', stats.pending)}
            >
              <CheckCircle className="w-4 h-4" />
              {tx('manage.approveAll', stats.pending)}
            </button>
          )}
          <ExportMenu onExportCSV={handleExportCSV} onExportPDF={handleExportPDF} />
          <button
            onClick={handleRefresh}
            disabled={loading}
            className="btn btn-secondary"
            title={tx('manage.refreshReviews')}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            {tx('pos.refresh')}
          </button>
        </div>

        {/* Results Summary */}
        <div className="mt-3 text-sm text-gray-600 dark:text-gray-400">
          {tx('orders.showing')}
          <span className="font-semibold text-gray-900 dark:text-white">
            {filteredReviews.length}
          </span>
          {tx('orders.of')}
          <span className="font-semibold text-gray-900 dark:text-white">{reviews.length}</span>
          {tx('manage.reviews2')}
        </div>
      </div>

      {loading ? (
        <div className="text-center py-12">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
          <p className="mt-4 text-gray-600 dark:text-gray-400">{tx('manage.loadingReviews')}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {paginatedReviews.length === 0 ? (
            <div className="card p-8 text-center text-gray-500 dark:text-gray-400">
              {tx('manage.noReviewsFound')}
            </div>
          ) : (
            paginatedReviews.map((review) => {
              const isExpanded = expandedReview === review.id;
              const isActionLoading = actionLoading === review.id;
              const reviewText = stripHtml(review.review);

              return (
                <div
                  key={review.id}
                  className={`card overflow-hidden transition-colors ${review.status === 'hold' ? 'border-l-4 border-yellow-400' : review.status === 'spam' ? 'border-l-4 border-red-400' : review.status === 'trash' ? 'border-l-4 border-gray-400 opacity-60' : ''}`}
                >
                  <div className="p-4">
                    {/* Header */}
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-3 mb-1">
                          <span className="font-semibold text-gray-900 dark:text-white">
                            {review.reviewer}
                          </span>
                          {review.verified && (
                            <span className="flex items-center gap-1 px-2 py-0.5 text-xs font-medium bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400 rounded-full">
                              <Shield className="w-3 h-3" />
                              {tx('manage.verified')}
                            </span>
                          )}
                          {getStatusBadge(review.status)}
                        </div>
                        <div className="flex items-center gap-3 text-sm text-gray-500 dark:text-gray-400">
                          <span>{review.reviewer_email}</span>
                          <span>|</span>
                          <span>
                            {new Date(review.date_created).toLocaleDateString(getAppLocale())}
                          </span>
                          {review.product_name && (
                            <>
                              <span>|</span>
                              <span className="text-blue-600 dark:text-blue-400 truncate max-w-xs">
                                {review.product_name}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 flex-shrink-0">
                        {renderStars(review.rating, 'md')}
                        <button
                          onClick={() => setExpandedReview(isExpanded ? null : review.id)}
                          className="btn-icon btn-icon-sm"
                        >
                          {isExpanded ? (
                            <ChevronUp className="w-5 h-5" />
                          ) : (
                            <ChevronDown className="w-5 h-5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Review Text Preview */}
                    <div className="mt-3">
                      <p
                        className={`text-gray-700 dark:text-gray-300 text-sm ${
                          !isExpanded ? 'line-clamp-2' : ''
                        }`}
                      >
                        {reviewText}
                      </p>
                    </div>

                    {/* Expanded Actions */}
                    {isExpanded && (
                      <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700">
                        {/* Action Buttons */}
                        <div className="flex flex-wrap gap-2">
                          {review.status !== 'approved' && (
                            <button
                              onClick={() => handleStatusChange(review.id, 'approved')}
                              disabled={isActionLoading}
                              className="btn btn-sm btn-primary"
                            >
                              <CheckCircle className="w-4 h-4" />
                              {tx('manage.approve')}
                            </button>
                          )}
                          {review.status !== 'hold' && review.status !== 'approved' && (
                            <button
                              onClick={() => handleStatusChange(review.id, 'hold')}
                              disabled={isActionLoading}
                              className="btn btn-sm btn-secondary"
                            >
                              <Clock className="w-4 h-4" />
                              {tx('manage.setPending')}
                            </button>
                          )}
                          {review.status === 'approved' && (
                            <button
                              onClick={() => handleStatusChange(review.id, 'hold')}
                              disabled={isActionLoading}
                              className="btn btn-sm btn-secondary"
                            >
                              <Clock className="w-4 h-4" />
                              {tx('manage.unapprove')}
                            </button>
                          )}
                          {review.status !== 'spam' && (
                            <button
                              onClick={() => handleStatusChange(review.id, 'spam')}
                              disabled={isActionLoading}
                              className="btn btn-sm btn-secondary"
                            >
                              <AlertTriangle className="w-4 h-4" />
                              {tx('manage.markSpam')}
                            </button>
                          )}
                          <button
                            onClick={() =>
                              setDeleteConfirm({
                                isOpen: true,
                                reviewId: review.id,
                              })
                            }
                            disabled={isActionLoading}
                            className="btn btn-sm btn-danger"
                          >
                            <Trash2 className="w-4 h-4" />
                            {tx('orders.delete')}
                          </button>
                          {review.product_permalink && (
                            <a
                              href={review.product_permalink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-sm btn-secondary"
                            >
                              <Eye className="w-4 h-4" />
                              {tx('manage.viewProduct')}
                            </a>
                          )}
                        </div>

                        {/* Review Details */}
                        <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                          <div>
                            <span className="text-gray-500 dark:text-gray-400">
                              {tx('manage.reviewId2')}
                            </span>
                            <span className="ml-2 font-medium text-gray-900 dark:text-white">
                              #{review.id}
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-500 dark:text-gray-400">
                              {tx('manage.productId')}
                            </span>
                            <span className="ml-2 font-medium text-gray-900 dark:text-white">
                              #{review.product_id}
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-500 dark:text-gray-400">
                              {tx('manage.rating2')}
                            </span>
                            <span className="ml-2 font-medium text-gray-900 dark:text-white">
                              {review.rating}/5
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-500 dark:text-gray-400">
                              {tx('manage.verified2')}
                            </span>
                            <span className="ml-2 font-medium text-gray-900 dark:text-white">
                              {review.verified ? tx('products.yes2') : tx('products.no2')}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {filteredReviews.length > 0 && (
            <div className="card p-2">
              <Pagination
                currentPage={currentPage}
                totalItems={filteredReviews.length}
                pageSize={pageSize}
                onPageChange={handlePageChange}
                onPageSizeChange={handlePageSizeChange}
              />
            </div>
          )}
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={deleteConfirm.isOpen}
        title={tx('manage.deleteReview')}
        message={tx('manage.areYouSureYouWant3')}
        variant="danger"
        confirmLabel={tx('orders.delete')}
        onConfirm={() => {
          if (deleteConfirm.reviewId) {
            handleDeleteReview(deleteConfirm.reviewId);
          }
        }}
        onCancel={() => setDeleteConfirm({ isOpen: false, reviewId: null })}
        isLoading={actionLoading !== null}
      />
    </div>
  );
}

export default ReviewsPage;
