import { vi, Mock } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CustomersPage from '../CustomersPage';
import { useStoreConfig, useCache } from '../../stores';
import { createMockStore, createMockCustomer } from '../../__test_utils__';
import { exportToCSV } from '../../utils/csvExport';
import { CUSTOMER_EXPORT_COLUMNS } from '../../utils/orderExport';

vi.mock('../../stores', () => ({ useStoreConfig: vi.fn(), useCache: vi.fn() }));
vi.mock('../../services/woocommerce');
vi.mock('../../components/FilterPresetManager', () => ({ default: () => null }));
vi.mock('../../hooks/useProgressiveLoading', () => ({
  useProgressiveLoading: () => ({ loadingState: { isLoading: false } }),
}));
vi.mock('../../utils/csvExport', () => ({ exportToCSV: vi.fn() }));
vi.mock('../../components/ExportMenu', () => ({
  default: ({ onExportCSV }: { onExportCSV: () => void }) => (
    <button onClick={onExportCSV}>csv</button>
  ),
}));

describe('CustomersPage CSV export', () => {
  it('uses CUSTOMER_EXPORT_COLUMNS', () => {
    const store = createMockStore();
    const customers = [createMockCustomer()];
    (useStoreConfig as unknown as Mock).mockImplementation((sel?: (s: unknown) => unknown) => {
      const state = { getCurrentStore: () => store };
      return sel ? sel(state) : state;
    });
    (useCache as unknown as Mock).mockImplementation((sel?: (s: unknown) => unknown) => {
      const state = {
        cache: { customers: { data: customers } },
        getCachedData: vi.fn().mockResolvedValue(customers),
        setCachedData: vi.fn().mockResolvedValue(undefined),
        clearCacheForType: vi.fn().mockResolvedValue(undefined),
      };
      return sel ? sel(state) : state;
    });
    render(
      <MemoryRouter>
        <CustomersPage />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByText('csv'));
    expect((exportToCSV as Mock).mock.calls[0]?.[1]).toBe(CUSTOMER_EXPORT_COLUMNS);
  });
});
