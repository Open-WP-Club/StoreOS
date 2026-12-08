import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { useStoreConfig, useSettings } from '../../stores';
import WooCommerceService from '../../services/woocommerce';
import { ToastProvider } from '../../contexts/ToastContext';
import OrdersPage from '../OrdersPage';
import ProductsPage from '../ProductsPage';
import InventoryPage from '../InventoryPage';
import CustomersPage from '../CustomersPage';
import CouponsPage from '../CouponsPage';

vi.mock('../../services/woocommerce');

const store = {
  id: 's1',
  name: 'Test',
  url: 'https://example.test',
  consumerKey: 'ck_test',
  consumerSecret: 'cs_test',
  createdAt: '2026-01-01T00:00:00Z',
  loadingSettings: { batchSize: 50, batchDelay: 0 },
};

const renderPage = (page: React.ReactElement) =>
  render(
    <MemoryRouter>
      <ToastProvider>{page}</ToastProvider>
    </MemoryRouter>
  );

beforeEach(() => {
  useStoreConfig.setState({ stores: [store], currentStoreId: store.id });
  useSettings.setState({ loadErrors: {} });
});

describe('first load fails with nothing cached', () => {
  it.each([
    ['orders', 'orders', 'refreshOrders', <OrdersPage key="o" />],
    ['products', 'products', 'refreshProducts', <ProductsPage key="p" />],
    ['inventory', 'products', 'refreshProducts', <InventoryPage key="i" />],
  ] as const)('%s shows an error with Retry', async (noun, type, refresh, page) => {
    const retry = vi.fn();
    useSettings.setState({
      [refresh]: retry,
      loadErrors: { [type]: { storeId: store.id, message: 'Boom' } },
    });

    renderPage(page);

    expect(screen.getByText(`Couldn't load ${noun}`)).toBeInTheDocument();
    expect(screen.queryByText(`Loading ${noun}...`)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalled();
  });

  it.each([
    ['customers', 'getAllCustomers', <CustomersPage key="c" />],
    ['coupons', 'getAllCoupons', <CouponsPage key="k" />],
  ] as const)('%s shows an error with Retry', async (noun, method, page) => {
    const fetch = vi.fn().mockResolvedValue({ success: false, error: 'Boom' });
    vi.mocked(WooCommerceService).mockImplementation(function () {
      return { [method]: fetch } as unknown as WooCommerceService;
    });

    renderPage(page);

    expect(await screen.findByText(`Couldn't load ${noun}`)).toBeInTheDocument();
    fetch.mockResolvedValue({ success: true, data: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(screen.queryByText(`Couldn't load ${noun}`)).not.toBeInTheDocument()
    );
  });
});
