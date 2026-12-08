import { useState, useEffect, useRef } from 'react';
import { useStoreConfig } from '../stores';
import useAppSettings from '../stores/appSettingsStore';
import { buildReceipt } from '../utils/receipt';
import { printReceipt } from '../utils/printReceipt';
import { storeCurrencySymbol } from '../utils/currency';
import { useToast } from '../contexts/ToastContext';
import { usePOSStore } from '../stores/posStore';
import useOffline from '../stores/offlineStore';
import WooCommerceService from '../services/woocommerce';
import {
  CLIENT_ID_META,
  decrementCachedStock,
  isOfflineFailure,
  type PosSaleOpData,
} from '../utils/posOfflineSale';
import { buildDiscountOrderParts, toCents } from '../utils/posPricing';
import { lineTaxRates, loadStoreTax, refreshStoreTax } from '../utils/posTax';
import { PAYMENTS_META, paymentTitle } from '../utils/payments';
import { buildFiscalSale, fiscalize } from '../utils/fiscal';
import type { WooCommerceCustomer } from '../types';

interface UsePOSCheckoutResult {
  showCheckout: boolean;
  setShowCheckout: (show: boolean) => void;
  processingOrder: boolean;
  showCustomerSearch: boolean;
  setShowCustomerSearch: (show: boolean) => void;
  customerSearchTerm: string;
  setCustomerSearchTerm: (term: string) => void;
  customers: WooCommerceCustomer[];
  loadingCustomers: boolean;
  selectedCustomer: WooCommerceCustomer | null;
  handleSelectCustomer: (customer: WooCommerceCustomer) => void;
  clearCustomer: () => void;
  orderNote: string;
  setOrderNote: (note: string) => void;
  handleCheckout: () => Promise<void>;
}

/**
 * Hook for POS checkout logic, customer search, and order creation.
 */
export function usePOSCheckout(
  saveRecentTransaction: (orderId: number, pendingClientId?: string) => void
): UsePOSCheckoutResult {
  const getCurrentStore = useStoreConfig((state) => state.getCurrentStore);
  const currentStore = getCurrentStore();
  const toast = useToast();

  const {
    cart,
    clearCart,
    discountType,
    discountValue,
    getDiscountAmount,
    getLineDiscountAmount,
    getTotals,
    getTotal,
    getPaymentSummary,
  } = usePOSStore();

  const checkoutInFlight = useRef(false);
  const [showCheckout, setShowCheckout] = useState(false);
  const [processingOrder, setProcessingOrder] = useState(false);
  const [showCustomerSearch, setShowCustomerSearch] = useState(false);
  const [customerSearchTerm, setCustomerSearchTerm] = useState('');
  const [customers, setCustomers] = useState<WooCommerceCustomer[]>([]);
  const [loadingCustomers, setLoadingCustomers] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<WooCommerceCustomer | null>(null);
  const [orderNote, setOrderNote] = useState('');

  // Cache the store's tax setup while online, so offline discounted sales can use it too.
  useEffect(() => {
    if (!currentStore || !useOffline.getState().isOnline) return;
    void refreshStoreTax(new WooCommerceService(currentStore), currentStore.id);
  }, [currentStore]);

  // Debounced customer search; `cancelled` drops out-of-order/stale responses
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (!currentStore || customerSearchTerm.length < 2) {
        setCustomers([]);
        setLoadingCustomers(false);
        return;
      }
      setLoadingCustomers(true);
      try {
        const service = new WooCommerceService(currentStore);
        const result = await service.getCustomers({ search: customerSearchTerm, per_page: 20 });
        if (!cancelled && result.success && result.data) {
          setCustomers(result.data);
        } else if (!cancelled && !result.success) {
          toast.error('Грешка при търсене на клиенти: ' + result.error);
        }
      } catch {
        if (!cancelled) toast.error('Грешка при търсене на клиенти');
      } finally {
        if (!cancelled) setLoadingCustomers(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [customerSearchTerm, currentStore, toast]);

  const handleSelectCustomer = (customer: WooCommerceCustomer): void => {
    setSelectedCustomer(customer);
    setShowCustomerSearch(false);
    setCustomerSearchTerm('');
  };

  const clearCustomer = (): void => {
    setSelectedCustomer(null);
  };

  const handleCheckout = async (): Promise<void> => {
    if (!currentStore || cart.length === 0 || checkoutInFlight.current) return;
    checkoutInFlight.current = true;

    try {
      setProcessingOrder(true);
      const service = new WooCommerceService(currentStore);

      const totals = getTotals();
      const discounted = totals.lineDiscountCents + totals.saleDiscountCents > 0;
      let tax = discounted ? loadStoreTax(currentStore.id) : null;
      if (discounted && !tax && useOffline.getState().isOnline) {
        tax = await refreshStoreTax(service, currentStore.id);
      }
      const products = cart.map((i) => i.product);
      const taxRates = tax?.inclusive ? lineTaxRates(tax, products) : null;
      if (discounted && (!tax || (tax.inclusive && !taxRates))) {
        toast.warning(
          'Данъчните настройки не могат да се определят: проверете сумата на поръчката в WooCommerce.'
        );
      }
      const parts = buildDiscountOrderParts(
        cart.map((i) => ({
          productId: i.product.id,
          quantity: i.quantity,
          price: i.price,
          discount: i.discount,
        })),
        { type: discountType, value: discountValue },
        totals,
        taxRates
      );
      const pay = getPaymentSummary();
      const payTitle = paymentTitle(pay.applied);
      const methods = new Set(pay.applied.map((p) => p.method));
      const totalDiscount = getDiscountAmount() + getLineDiscountAmount();

      // Idempotency key: one per sale, travels with the order whether it is sent now or replayed
      const clientId = crypto.randomUUID();
      const orderData = {
        meta_data: [
          { key: CLIENT_ID_META, value: clientId },
          { key: PAYMENTS_META, value: JSON.stringify(pay.applied) },
        ],
        status: 'completed' as const,
        payment_method: methods.size === 1 ? [...methods][0] : 'split',
        payment_method_title: payTitle,
        set_paid: true,
        ...parts,
        ...(selectedCustomer && {
          customer_id: selectedCustomer.id,
        }),
        ...(orderNote.trim() && {
          customer_note: orderNote.trim(),
        }),
      };

      // Auto-print (fire and forget); built before the cart is cleared.
      const printSale = (orderId: number): void => {
        const app = useAppSettings.getState();
        if (!app.autoPrintReceipt) return;
        const receipt = buildReceipt({
          storeName: currentStore.name,
          items: cart.map((i, idx) => ({
            name: i.product.name,
            quantity: i.quantity,
            price: i.price,
            discount: (totals.lines[idx]?.discountCents ?? 0) / 100,
          })),
          discount: totalDiscount,
          total: getTotal(),
          paymentMethod: payTitle,
          payments: pay.applied,
          tendered: methods.has('cash') ? pay.tendered : undefined,
          change: pay.change,
          orderId,
          vatRate: app.receiptVatRate,
        });
        void printReceipt(receipt, {
          printer: app.defaultPrinter,
          openDrawer: app.openCashDrawer && methods.has('cash'),
          currencySymbol: storeCurrencySymbol(currentStore),
          store: currentStore,
        }).then((ok) => {
          if (!ok) toast.warning('Касовата бележка не можа да се отпечата.');
        });
      };

      // Fiscal receipt (cash/card only). The sale is already safe; failures queue + warn, never throw.
      const fiscalSale = (): void => {
        const f = useAppSettings.getState().fiscal;
        if (!f.enabled) return;
        const sale = buildFiscalSale({
          items: cart.map((i, idx) => ({
            name: i.product.name,
            quantity: i.quantity,
            price: i.price,
            lineDiscountCents: totals.lines[idx]?.discountCents ?? 0,
          })),
          saleDiscountCents: totals.saleDiscountCents,
          payments: pay.applied,
          vatRate: useAppSettings.getState().receiptVatRate,
          vatMap: f.vatMap,
        });
        if (!sale) {
          toast.warning(
            'Фискален бон НЕ е издаден (плащане различно от брой/карта или неизвестна ДДС група).'
          );
          return;
        }
        void fiscalize(sale, f).then((r) => {
          if (r.success) return;
          toast.warning(
            r.ambiguous
              ? 'Фискалният бон може да е отпечатан - провери устройството (Настройки > Фискално устройство).'
              : 'Фискален бон НЕ е издаден: ' +
                  (r.error ?? '') +
                  '. Изчаква в Настройки > Фискално устройство.'
          );
        });
      };

      const soldItems = cart.map((i) => ({ productId: i.product.id, quantity: i.quantity }));
      const result = useOffline.getState().isOnline
        ? await service.createOrder(orderData)
        : ({ success: false, error: 'offline', code: 'offline' } as const);

      if (isOfflineFailure(result)) {
        // May or may not have reached the server (timeout); replay checks for the client id first.
        const op: PosSaleOpData = { clientId, order: orderData };
        useOffline.getState().addPendingOperation('create_order', op, currentStore.id);
        saveRecentTransaction(0, clientId);
        printSale(0);
        fiscalSale();
        void decrementCachedStock(soldItems);
        clearCart();
        setSelectedCustomer(null);
        setOrderNote('');
        setShowCheckout(false);
        toast.warning('Офлайн: продажбата е запазена и ще се синхронизира при свързване.');
      } else if (result.success) {
        if (result.data?.id) {
          saveRecentTransaction(result.data.id);
          printSale(result.data.id);
        }
        fiscalSale();
        clearCart();
        setSelectedCustomer(null);
        setOrderNote('');
        setShowCheckout(false);
        toast.success(`Поръчка #${result.data?.id} създадена успешно!`);
        const wooTotal = parseFloat(result.data?.total ?? '');
        if (discounted && !Number.isNaN(wooTotal) && toCents(wooTotal) !== totals.totalCents) {
          toast.warning(
            `Сумата в WooCommerce (${wooTotal.toFixed(2)}) се различава от платената (${(totals.totalCents / 100).toFixed(2)}).`
          );
        }
      } else {
        toast.error('Грешка при създаване на поръчка: ' + result.error);
      }
    } catch {
      toast.error('Грешка при създаване на поръчка');
    } finally {
      checkoutInFlight.current = false;
      setProcessingOrder(false);
    }
  };

  return {
    showCheckout,
    setShowCheckout,
    processingOrder,
    showCustomerSearch,
    setShowCustomerSearch,
    customerSearchTerm,
    setCustomerSearchTerm,
    customers,
    loadingCustomers,
    selectedCustomer,
    handleSelectCustomer,
    clearCustomer,
    orderNote,
    setOrderNote,
    handleCheckout,
  };
}

export default usePOSCheckout;
