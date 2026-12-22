import { setCurrentLanguage } from '../../utils/i18n';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';
import useAppSettings from '../../stores/appSettingsStore';
import { MemoryRouter } from 'react-router-dom';
import POSPage from '../POSPage';
import { createMockProduct, createMockStore } from '../../__test_utils__';
import { usePOSStore } from '../../stores/posStore';

beforeAll(() => setCurrentLanguage('bg'));

const toast = { warning: vi.fn(), error: vi.fn(), success: vi.fn(), info: vi.fn() };
const getProductVariations = vi.fn();
const lookupScannedCode = vi.fn();

vi.mock('../../stores', () => ({
  useStoreConfig: (selector: (s: unknown) => unknown) =>
    selector({ getCurrentStore: () => createMockStore() }),
}));
vi.mock('../../contexts/ToastContext', () => ({ useToast: () => toast }));
vi.mock('../../services/woocommerce', () => ({
  default: class {
    getProductVariations = getProductVariations;
  },
}));
vi.mock('../../hooks/usePOSProducts', () => ({
  usePOSProducts: () => ({
    products: [],
    filteredProducts: [],
    loading: false,
    loadingMore: false,
    hasMore: false,
    totalProducts: 0,
    loadError: null,
    retryCountdown: 0,
    searchTerm: '',
    setSearchTerm: vi.fn(),
    selectedCategory: 'all',
    setSelectedCategory: vi.fn(),
    categorySearch: '',
    setCategorySearch: vi.fn(),
    showCategoryDropdown: false,
    setShowCategoryDropdown: vi.fn(),
    categories: [],
    filteredCategories: [],
    categoryDropdownRef: { current: null },
    loadMoreRef: { current: null },
    infiniteScrollEnabled: true,
    loadProducts: vi.fn(),
    loadMoreProducts: vi.fn(),
    cancelRetry: vi.fn(),
    handleSearchKeyDown: vi.fn(),
    lookupScannedCode,
    scanNotice: null,
  }),
}));
let checkoutOpen = false;
const checkoutHooks: { setShowCheckout: (v: boolean) => void } = { setShowCheckout: vi.fn() };
vi.mock('../../hooks/usePOSCheckout', () => ({
  usePOSCheckout: () => ({
    showCheckout: checkoutOpen,
    setShowCheckout: (v: boolean) => checkoutHooks.setShowCheckout(v),
    processingOrder: false,
    showCustomerSearch: false,
    setShowCustomerSearch: vi.fn(),
    customerSearchTerm: '',
    setCustomerSearchTerm: vi.fn(),
    customers: [],
    loadingCustomers: false,
    selectedCustomer: null,
    handleSelectCustomer: vi.fn(),
    clearCustomer: vi.fn(),
    orderNote: '',
    setOrderNote: vi.fn(),
    handleCheckout: vi.fn(),
  }),
}));
vi.mock('../../hooks/usePOSDailyReport', () => ({
  usePOSDailyReport: () => ({
    showRecentTransactions: false,
    setShowRecentTransactions: vi.fn(),
    recentTransactions: [],
    showDailyReport: false,
    setShowDailyReport: vi.fn(),
    refundingTransaction: null,
    setRefundingTransaction: vi.fn(),
    processingRefund: false,
    saveRecentTransaction: vi.fn(),
    getTodayTransactions: () => [],
    getDailyReportStats: () => ({}),
    exportDailyReportCSV: vi.fn(),
    handleRefund: vi.fn(),
  }),
}));
vi.mock('../../components/POSProductGrid', () => ({ default: () => <div /> }));
vi.mock('../../components/POSCart', () => ({ default: () => <div /> }));
vi.mock('../../components/POSRecentTransactionsModal', () => ({ default: () => null }));
vi.mock('../../components/POSDailyReportModal', () => ({ default: () => null }));
vi.mock('../../components/POSVariantPickerModal', () => ({
  default: ({ product }: { product: { name: string } }) => (
    <div data-testid="variant-picker">{product.name}</div>
  ),
}));

/** Types a code as a fast burst (all keydowns in the same tick) then Enter. */
function burst(code: string, target: Element = document.body): void {
  for (const key of code) fireEvent.keyDown(target, { key });
  fireEvent.keyDown(target, { key: 'Enter' });
}

const renderPage = (): void => {
  render(
    <MemoryRouter>
      <POSPage />
    </MemoryRouter>
  );
};

describe('POSPage barcode scanning', () => {
  beforeEach(() => {
    checkoutOpen = false;
    usePOSStore.getState().clearCart();
    useAppSettings.setState({
      scannerEnabled: true,
      scannerMaxGapMs: 50,
      isLocked: false,
      pinEnabled: false,
      pinCode: null,
    });
    getProductVariations.mockResolvedValue({ success: true, data: [] });
  });

  it('sends a scanned code to the shared lookup', () => {
    renderPage();
    burst('TEE-001');
    expect(lookupScannedCode).toHaveBeenCalledWith('TEE-001');
  });

  it('ignores a burst typed into a text input', () => {
    renderPage();
    const input = document.createElement('input');
    document.body.appendChild(input);
    burst('TEE-001', input);
    input.remove();
    expect(lookupScannedCode).not.toHaveBeenCalled();
  });

  it('ignores too-short codes', () => {
    renderPage();
    burst('AB');
    expect(lookupScannedCode).not.toHaveBeenCalled();
  });

  it('does not scan while the checkout panel is open', () => {
    checkoutOpen = true;
    renderPage();
    burst('TEE-001');
    expect(lookupScannedCode).not.toHaveBeenCalled();
  });

  it('does not scan when the scanner is switched off in settings', () => {
    useAppSettings.setState({ scannerEnabled: false });
    renderPage();
    burst('TEE-001');
    expect(lookupScannedCode).not.toHaveBeenCalled();
  });

  it('a scan while the PIN lock is on does nothing; after unlock it works', () => {
    useAppSettings.setState({ pinEnabled: true, pinCode: 'hash', isLocked: true });
    renderPage();
    burst('TEE-001');
    expect(lookupScannedCode).not.toHaveBeenCalled();
    expect(usePOSStore.getState().cart).toHaveLength(0);
    act(() => useAppSettings.setState({ isLocked: false }));
    burst('TEE-001');
    expect(lookupScannedCode).toHaveBeenCalledWith('TEE-001');
  });

  it('F8 opens checkout only when unlocked', () => {
    const setShowCheckout = vi.fn();
    useAppSettings.setState({ pinEnabled: true, pinCode: 'hash', isLocked: true });
    usePOSStore.getState().addToCart(createMockProduct({ id: 1 }));
    checkoutHooks.setShowCheckout = setShowCheckout;
    renderPage();
    fireEvent.keyDown(document.body, { key: 'F8' });
    expect(setShowCheckout).not.toHaveBeenCalled();
    act(() => useAppSettings.setState({ isLocked: false }));
    fireEvent.keyDown(document.body, { key: 'F8' });
    expect(setShowCheckout).toHaveBeenCalledWith(true);
  });
});
