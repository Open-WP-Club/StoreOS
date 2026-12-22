import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import LabelPrintModal from '../LabelPrintModal';
import type { Product } from '../../types';

describe('LabelPrintModal', () => {
  it('prints escaped labels via receipt IPC', async () => {
    const print = vi.fn().mockResolvedValue({ success: true });
    (window as unknown as { electronAPI: unknown }).electronAPI = { receipt: { print } };
    const onClose = vi.fn();
    const p = { id: 1, name: '<b>Tee</b>', sku: 'TEE1', price: '9.5' } as Product;
    render(
      <LabelPrintModal products={[p]} currencySymbol="$" onClose={onClose} showToast={vi.fn()} />
    );
    fireEvent.click(screen.getByText('Print'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const html = print.mock.calls[0]![0].html as string;
    expect(html).toContain('&lt;b&gt;Tee');
    expect(html).toContain('<svg');
    delete (window as unknown as { electronAPI?: unknown }).electronAPI;
  });

  it('keeps the modal open, with no error toast, when the print dialog is cancelled', async () => {
    const print = vi.fn().mockResolvedValue({ success: false, error: 'cancelled' });
    (window as unknown as { electronAPI: unknown }).electronAPI = { receipt: { print } };
    const onClose = vi.fn();
    const showToast = vi.fn();
    const p = { id: 1, name: 'Tee', sku: 'TEE1', price: '9.5' } as Product;
    render(
      <LabelPrintModal products={[p]} currencySymbol="$" onClose={onClose} showToast={showToast} />
    );
    fireEvent.click(screen.getByText('Print'));
    await waitFor(() => expect(print).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText('Print')).not.toBeDisabled());
    expect(onClose).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
    delete (window as unknown as { electronAPI?: unknown }).electronAPI;
  });

  it('warns about a SKU Code128 cannot encode (non-ASCII) but not about a normal one', () => {
    const mk = (sku: string) => ({ id: 1, name: 'Tee', sku, price: '1' }) as Product;
    const { unmount } = render(
      <LabelPrintModal
        products={[mk('ТЕНИСКА-1')]}
        currencySymbol="$"
        onClose={vi.fn()}
        showToast={vi.fn()}
      />
    );
    expect(screen.getByText(/non-ASCII SKU/)).toBeInTheDocument();
    unmount();
    render(
      <LabelPrintModal
        products={[mk('TEE1')]}
        currencySymbol="$"
        onClose={vi.fn()}
        showToast={vi.fn()}
      />
    );
    expect(screen.queryByText(/non-ASCII SKU/)).not.toBeInTheDocument();
  });
});
