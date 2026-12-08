import { describe, it, expect, vi } from 'vitest';
import { createTaxRateOnce } from '../offlineCreates';
import type WooCommerceService from '../../services/woocommerce';

describe('createTaxRateOnce', () => {
  it('matches a queued rate against the 4-decimal form Woo stores', async () => {
    const createTaxRate = vi.fn();
    const service = {
      getTaxRates: vi.fn().mockResolvedValue({ success: true, data: [{ id: 1, rate: '7.0000' }] }),
      createTaxRate,
    } as unknown as WooCommerceService;
    await createTaxRateOnce(service, { rate: '7' });
    expect(createTaxRate).not.toHaveBeenCalled();
  });
});
