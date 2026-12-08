import { useState, useCallback, useEffect, useMemo } from 'react';
import { useStoreConfig } from '../stores';
import { useToast } from '../contexts/ToastContext';
import { usePOSStore } from '../stores/posStore';
import WooCommerceService from '../services/woocommerce';
import { downloadCSV } from '../utils/csvExport';
import { allocate } from '../utils/refunds';
import { fromCents, toCents } from '../utils/posPricing';
import { posTransactionsInRange } from '../utils/reportRows';
import { getAppLocale } from '../utils/dateTime';
import { storeCurrencySymbol } from '../utils/currency';
import { methodTotals, paymentTitle, type Payment } from '../utils/payments';
import { RECENT_TRANSACTIONS_KEY, POS_TX_EVENT } from '../utils/posOfflineSale';
import useAppSettings from '../stores/appSettingsStore';
import { t } from '../utils/i18n';
import {
  loadReturns,
  remainingSale,
  returnsInRange,
  submitReturn,
  confirmReturns,
  POS_RETURNS_EVENT,
  type PosReturn,
} from '../utils/posReturn';
import { tx } from '../utils/i18n';

interface TransactionItem {
  productId: number;
  name: string;
  quantity: number;
  price: number;
  /** Line discount amount (positive). */
  discount?: number;
}

export interface RecentTransaction {
  id: number;
  total: number;
  itemCount: number;
  items: TransactionItem[];
  paymentMethod: string;
  /** Applied amounts per method (split payments); absent on older transactions. */
  payments?: Payment[];
  customerName?: string;
  storeId?: string;
  /** Kept for receipt reprints. */
  discount?: number;
  tendered?: number;
  change?: number;
  timestamp: string;
  refunded?: boolean;
  /** Sale recorded offline, order not yet created on the server (id is 0 until synced). */
  pending?: boolean;
  clientId?: string;
}

export interface DailyReportStats {
  totalSales: number;
  orderCount: number;
  averageOrder: number;
  byPaymentMethod: Record<string, { total: number; count: number }>;
  topProducts: Array<{ productId: number; name: string; quantity: number; revenue: number }>;
  /** Today's POS returns (listed in the report). */
  refunds: PosReturn[];
  refundTotal: number;
  /** totalSales minus refundTotal. */
  netSales: number;
}

interface UsePOSDailyReportResult {
  showRecentTransactions: boolean;
  setShowRecentTransactions: (show: boolean) => void;
  recentTransactions: RecentTransaction[];
  showDailyReport: boolean;
  setShowDailyReport: (show: boolean) => void;
  refundingTransaction: RecentTransaction | null;
  setRefundingTransaction: (tx: RecentTransaction | null) => void;
  processingRefund: boolean;
  saveRecentTransaction: (orderId: number, pendingClientId?: string) => void;
  getTodayTransactions: () => RecentTransaction[];
  getDailyReportStats: () => DailyReportStats;
  exportDailyReportCSV: () => void;
  handleRefund: (transaction: RecentTransaction) => Promise<void>;
}

/**
 * Hook for POS transaction history, daily report stats, CSV export, and refunds.
 */
export function usePOSDailyReport(): UsePOSDailyReportResult {
  const currentStore = useStoreConfig((state) => state.getCurrentStore());
  const toast = useToast();
  const currencySymbol = storeCurrencySymbol(currentStore);
  const storeId = currentStore?.id;

  const {
    cart,
    getTotal,
    getItemCount,
    getDiscountAmount,
    getLineDiscountAmount,
    getPaymentSummary,
    getTotals,
  } = usePOSStore();

  const [showRecentTransactions, setShowRecentTransactions] = useState(false);
  // Lazy-initialized from localStorage on mount (avoids a redundant effect).
  const readStored = (): RecentTransaction[] => {
    try {
      const stored = localStorage.getItem(RECENT_TRANSACTIONS_KEY);
      return stored ? JSON.parse(stored) : [];
    } catch {
      // Intentional: corrupt or unavailable localStorage just means an empty history.
      return [];
    }
  };
  const [allTransactions, setRecentTransactions] = useState<RecentTransaction[]>(readStored);
  // Order ids repeat across stores, so never list (or refund) another store's sale.
  const recentTransactions = useMemo(
    () => allTransactions.filter((t) => !t.storeId || t.storeId === storeId),
    [allTransactions, storeId]
  );

  // Offline-queue replay reconciles pending sales in localStorage and fires this event.
  useEffect(() => {
    const reload = (): void => setRecentTransactions(readStored());
    window.addEventListener(POS_TX_EVENT, reload);
    return () => window.removeEventListener(POS_TX_EVENT, reload);
  }, []);
  const [returns, setReturns] = useState<PosReturn[]>(() => loadReturns(storeId));
  useEffect(() => {
    const reload = (): void => setReturns(loadReturns(storeId));
    window.addEventListener(POS_RETURNS_EVENT, reload);
    return () => window.removeEventListener(POS_RETURNS_EVENT, reload);
  }, [storeId]);
  const [showDailyReport, setShowDailyReport] = useState(false);
  const [refundingTransaction, setRefundingTransaction] = useState<RecentTransaction | null>(null);
  const [processingRefund, setProcessingRefund] = useState(false);

  // Save transaction to recent list
  const saveRecentTransaction = useCallback(
    (orderId: number, pendingClientId?: string): void => {
      const lineTotals = getTotals().lines;
      const items: TransactionItem[] = cart.map((item, idx) => ({
        productId: item.product.id,
        name: item.product.name,
        quantity: item.quantity,
        price: item.price,
        ...((lineTotals[idx]?.discountCents ?? 0) > 0 && {
          discount: (lineTotals[idx]?.discountCents ?? 0) / 100,
        }),
      }));

      const pay = getPaymentSummary();
      const transaction: RecentTransaction = {
        id: orderId,
        total: getTotal(),
        itemCount: getItemCount(),
        items,
        paymentMethod: paymentTitle(pay.applied),
        payments: pay.applied,
        discount: getDiscountAmount() + getLineDiscountAmount(),
        ...(pay.tendered > 0 && { tendered: pay.tendered, change: pay.change }),
        timestamp: new Date().toISOString(),
        refunded: false,
        ...(storeId && { storeId }),
        ...(pendingClientId && { pending: true, clientId: pendingClientId }),
      };

      setRecentTransactions((prev) => {
        const updated = [transaction, ...prev].slice(0, 50);
        try {
          localStorage.setItem(RECENT_TRANSACTIONS_KEY, JSON.stringify(updated));
        } catch {
          // eslint-disable-next-line no-console
          console.warn('POS: could not persist recent transactions to localStorage');
        }
        return updated;
      });
    },
    [
      storeId,
      cart,
      getTotal,
      getItemCount,
      getDiscountAmount,
      getLineDiscountAmount,
      getPaymentSummary,
      getTotals,
    ]
  );

  const getTodayTransactions = useCallback((): RecentTransaction[] => {
    const start = new Date().setHours(0, 0, 0, 0);
    const end = new Date(start).setDate(new Date(start).getDate() + 1);
    return posTransactionsInRange(recentTransactions, start, end);
  }, [recentTransactions]);

  const getDailyReportStats = useCallback((): DailyReportStats => {
    const todayTx = getTodayTransactions();

    const totalSales = todayTx.reduce((sum, tx) => sum + tx.total, 0);
    const orderCount = todayTx.length;
    const averageOrder = orderCount > 0 ? totalSales / orderCount : 0;

    const byPaymentMethod: Record<string, { total: number; count: number }> = {};
    todayTx.forEach((tx) => {
      methodTotals(tx).forEach(({ label, amount }) => {
        const entry = (byPaymentMethod[label] ??= { total: 0, count: 0 });
        entry.total += amount;
        entry.count += 1;
      });
    });

    const productSales: Record<number, { name: string; quantity: number; revenue: number }> = {};
    todayTx.forEach((tx) => {
      // What was actually paid per line: line discounts, then the sale discount pro rata.
      const paid = allocate(
        toCents(tx.total),
        (tx.items ?? []).map((i) => toCents(i.price * i.quantity - (i.discount ?? 0)))
      );
      tx.items?.forEach((item, idx) => {
        const pid = item.productId;
        if (!productSales[pid]) {
          productSales[pid] = { name: item.name, quantity: 0, revenue: 0 };
        }
        const sale = productSales[pid];
        sale.quantity += item.quantity;
        sale.revenue += fromCents(paid[idx] ?? 0);
      });
    });

    const topProducts = Object.entries(productSales)
      .map(([id, data]) => ({ productId: parseInt(id), ...data }))
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 5);

    const start = new Date().setHours(0, 0, 0, 0);
    const refunds = returnsInRange(
      returns,
      start,
      new Date(start).setDate(new Date(start).getDate() + 1)
    );
    const refundTotal = refunds.reduce((sum, r) => sum + r.total, 0);
    // Today's sales marked refunded are already excluded from totalSales; don't subtract their
    // returns twice. Older sales never were in today's totalSales, so their returns still count.
    const refundedIds = new Set(
      recentTransactions
        .filter((t) => t.refunded && new Date(t.timestamp).getTime() >= start)
        .map((t) => t.id)
    );
    const countedRefunds = refunds
      .filter((r) => !refundedIds.has(r.orderId))
      .reduce((sum, r) => sum + r.total, 0);

    return {
      totalSales,
      orderCount,
      averageOrder,
      byPaymentMethod,
      topProducts,
      refunds,
      refundTotal,
      netSales: totalSales - countedRefunds,
    };
  }, [getTodayTransactions, returns, recentTransactions]);

  const exportDailyReportCSV = useCallback(() => {
    const stats = getDailyReportStats();
    const todayTx = getTodayTransactions();
    const today = new Date().toLocaleDateString(getAppLocale());

    let csv = `Дневен отчет - ${today}\n\n`;
    csv += `Общо продажби,${stats.totalSales.toFixed(2)} ${currencySymbol}\n`;
    csv += `Брой поръчки,${stats.orderCount}\n`;
    csv += `Средна стойност,${stats.averageOrder.toFixed(2)} ${currencySymbol}\n\n`;

    csv += tx('pos.byPaymentMethod2');
    csv += tx('pos.methodAmountOrders');
    Object.entries(stats.byPaymentMethod).forEach(([method, data]) => {
      csv += `${method},${data.total.toFixed(2)} ${currencySymbol},${data.count}\n`;
    });

    csv += tx('pos.topSellingProducts');
    csv += tx('pos.productQuantityRevenue');
    stats.topProducts.forEach((product) => {
      csv += `"${product.name}",${product.quantity},${product.revenue.toFixed(2)} ${currencySymbol}\n`;
    });

    if (stats.refunds.length > 0) {
      csv += tx('pos.returns');
      csv += tx('pos.orderTimeMethodAmount');
      stats.refunds.forEach((r) => {
        const time = new Date(r.timestamp).toLocaleTimeString(getAppLocale(), {
          hour: '2-digit',
          minute: '2-digit',
        });
        csv += `${r.orderId},${time},${r.method === 'cash' ? tx('pos.cash') : tx('pos.originalMethod')},-${r.total.toFixed(2)} ${currencySymbol}\n`;
      });
      csv += `Нетни продажби,${stats.netSales.toFixed(2)} ${currencySymbol}\n`;
    }

    csv += tx('pos.transactionDetails');
    csv += tx('pos.orderTimeItemsMethodAmount');
    todayTx.forEach((tx) => {
      const time = new Date(tx.timestamp).toLocaleTimeString(getAppLocale(), {
        hour: '2-digit',
        minute: '2-digit',
      });
      csv += `${tx.pending ? 'pending' : tx.id},${time},${tx.itemCount},${tx.paymentMethod},${tx.total.toFixed(2)} ${currencySymbol}\n`;
    });

    downloadCSV(csv, `daily-report-${new Date().toISOString().split('T')[0]}.csv`);
  }, [getDailyReportStats, getTodayTransactions, currencySymbol]);

  // Full refund of what is left on the sale. Amount-only (no restock), gateway refund as before.
  const handleRefund = async (transaction: RecentTransaction): Promise<void> => {
    if (!currentStore) return;

    try {
      setProcessingRefund(true);
      const service = new WooCommerceService(currentStore);
      // Server is the source of truth: refunds may exist from returns, other tills or the admin.
      const prior = await service.getOrderRefunds(transaction.id);
      if (!prior.success) {
        toast.error(tx('pos.refundFailed2') + prior.error);
        return;
      }
      // An earlier attempt may have gone through with its response lost: record it now.
      const recovered = confirmReturns(transaction.id, currentStore.id, prior.data);
      const refunded = prior.data.reduce(
        (sum, r) => sum + Math.abs(parseFloat(r.amount ?? r.total) || 0),
        0
      );
      const amount = Math.round((transaction.total - refunded) * 100) / 100;
      if (amount <= 0) {
        if (recovered) toast.success(tx('pos.orderRefundedSuccessfully', transaction.id));
        else toast.error(t('posRefundNothingLeft', useAppSettings.getState().language));
        return;
      }

      const result = await submitReturn(
        service,
        { id: transaction.id, line_items: [] },
        { amount: amount.toFixed(2), reason: 'POS Refund', line_items: [], api_restock: false },
        {
          method: 'original',
          storeId: currentStore.id,
          fully: true,
          items: remainingSale(transaction, currentStore.id).items,
        }
      );

      if (result.success) {
        toast.success(tx('pos.orderRefundedSuccessfully', transaction.id));
      } else {
        toast.error(tx('pos.refundFailed2') + result.error);
      }
    } catch {
      toast.error(tx('pos.failedToRefundOrder'));
    } finally {
      setProcessingRefund(false);
      setRefundingTransaction(null);
    }
  };

  return {
    showRecentTransactions,
    setShowRecentTransactions,
    recentTransactions,
    showDailyReport,
    setShowDailyReport,
    refundingTransaction,
    setRefundingTransaction,
    processingRefund,
    saveRecentTransaction,
    getTodayTransactions,
    getDailyReportStats,
    exportDailyReportCSV,
    handleRefund,
  };
}

export default usePOSDailyReport;
