import { vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CustomerImportModal from '../CustomerImportModal';

const batchCustomers = vi.fn();
const getAllCustomers = vi.fn();
vi.mock('../../stores', () => ({
  useStoreConfig: (sel: (s: unknown) => unknown) =>
    sel({
      getCurrentStore: () => ({
        id: 's1',
        name: 'S',
        url: 'https://shop.test',
        consumerKey: 'ck_test',
        consumerSecret: 'cs_test',
      }),
    }),
  useCache: { getState: () => ({ clearCacheForType: vi.fn() }) },
}));
vi.mock('../../services/woocommerce', () => ({
  default: class {
    batchCustomers = (...a: unknown[]) => batchCustomers(...a);
    getAllCustomers = (...a: unknown[]) => getAllCustomers(...a);
  },
}));

const file = (text: string, size?: number): File => {
  const f = new File([text], 'c.csv', { type: 'text/csv' });
  if (!f.text) Object.defineProperty(f, 'text', { value: () => Promise.resolve(text) });
  if (size) Object.defineProperty(f, 'size', { value: size });
  return f;
};

const setup = (csv: string, size?: number) => {
  const onClose = vi.fn();
  const onImported = vi.fn();
  const showToast = vi.fn();
  render(<CustomerImportModal onClose={onClose} onImported={onImported} showToast={showToast} />);
  fireEvent.change(screen.getByLabelText('CSV file'), { target: { files: [file(csv, size)] } });
  return { onClose, onImported, showToast };
};
const preview = async () => {
  fireEvent.click(await screen.findByText('Preview'));
  await screen.findByText(/to create/);
};

beforeEach(() => {
  getAllCustomers.mockResolvedValue({
    success: true,
    data: [{ id: 5, email: 'ivan@example.bg', first_name: 'Ivan', last_name: '', billing: {} }],
    totalPages: 1,
  });
});

describe('CustomerImportModal', () => {
  it('refuses files over 2 MB and over 5000 rows before parsing rows', async () => {
    setup('email\na@b.bg', 3 * 1024 * 1024);
    expect(await screen.findByText(/larger than 2 MB/)).toBeInTheDocument();
    expect(screen.queryByText('Preview')).toBeNull();
  });

  it('refuses more than 5000 rows', async () => {
    setup('email\n' + 'a@b.bg\n'.repeat(5001));
    expect(await screen.findByText(/more than 5000 rows/)).toBeInTheDocument();
  });

  it('shows the dry-run preview and writes nothing until Apply', async () => {
    batchCustomers.mockResolvedValue({ success: true, data: { update: [{ id: 5 }] } });
    const { onImported } = setup('email,city\nivan@example.bg,Sofia\n');
    await preview();
    expect(batchCustomers).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Apply 1 changes'));
    await waitFor(() => expect(batchCustomers).toHaveBeenCalledTimes(1));
    expect(batchCustomers.mock.calls[0]?.[0]).toEqual({
      create: [],
      update: [{ id: 5, billing: { city: 'Sofia' } }],
    });
    await waitFor(() => expect(onImported).toHaveBeenCalled());
  });

  it('reports per-row errors from the batch response', async () => {
    batchCustomers.mockResolvedValue({
      success: true,
      data: { create: [{ id: 0, error: { code: 'registration-error-email-exists' } }] },
    });
    const { showToast, onClose } = setup('email\nnew@x.bg\n');
    await preview();
    fireEvent.click(screen.getByLabelText('Create new customers'));
    fireEvent.click(screen.getByText('Apply 1 changes'));
    expect(await screen.findByText('registration-error-email-exists')).toBeInTheDocument();
    expect(showToast).toHaveBeenCalledWith('1 of 1 customers failed', 'error');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('create checkbox is off by default and shows the email warning', async () => {
    setup('email\nnew@x.bg\n');
    await preview();
    expect(screen.getByLabelText('Create new customers')).not.toBeChecked();
    expect(screen.getByText(/may email every new customer/)).toBeInTheDocument();
    expect(screen.getByText('Apply 0 changes')).toBeDisabled();
  });

  it('retry after a partial failure resends only the failed rows', async () => {
    batchCustomers.mockResolvedValueOnce({
      success: true,
      data: { create: [{ id: 9 }, { id: 0, error: { code: 'boom' } }] },
    });
    setup('email\na@x.bg\nb@x.bg\n');
    await preview();
    fireEvent.click(screen.getByLabelText('Create new customers'));
    fireEvent.click(screen.getByText('Apply 2 changes'));
    await screen.findByText('boom');
    batchCustomers.mockResolvedValueOnce({ success: true, data: { create: [{ id: 10 }] } });
    fireEvent.click(screen.getByText('Apply 1 changes'));
    await waitFor(() => expect(batchCustomers).toHaveBeenCalledTimes(2));
    expect(batchCustomers.mock.calls[1]?.[0].create).toEqual([
      { email: 'b@x.bg', billing: { email: 'b@x.bg' } },
    ]);
  });
});
