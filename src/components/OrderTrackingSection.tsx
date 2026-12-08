import { ReactElement, FormEvent, useState } from 'react';
import { Truck, Loader2 } from 'lucide-react';
import { useStoreConfig } from '../stores';
import WooCommerceService from '../services/woocommerce';
import { buildTrackingMeta, trackingNote, TRACKING_META_KEY } from '../utils/tracking';
import type { Order } from '../types';
import { tx } from '../utils/i18n';

interface Props {
  order: Order;
  showToast: (message: string, type: 'success' | 'error' | 'info') => void;
  /** Called after tracking + note were saved (refresh order / notes). */
  onSaved: () => void;
}

const inputCls = 'input w-full';

/** Save tracking number + carrier as order meta and post it as a customer note. */
export default function OrderTrackingSection({ order, showToast, onSaved }: Props): ReactElement {
  const activeStore = useStoreConfig((s) => s.getCurrentStore());
  const existing = order.meta_data?.find((m) => m.key === TRACKING_META_KEY)?.value as
    { number?: string; carrier?: string } | undefined;
  const [number, setNumber] = useState(existing?.number ?? '');
  const [carrier, setCarrier] = useState(existing?.carrier ?? '');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    const n = number.trim();
    const c = carrier.trim();
    if (!activeStore || !n || saving) return;
    setSaving(true);
    try {
      const wc = new WooCommerceService(activeStore);
      const res = await wc.updateOrder(order.id, {
        meta_data: buildTrackingMeta(order.meta_data ?? [], n, c) as never,
      });
      if (!res.success) {
        showToast(
          tx('orders.failedToSaveTracking') + (res.error || tx('orders.unknownError')),
          'error'
        );
        return;
      }
      const note = await wc.addOrderNote(order.id, trackingNote(n, c), true);
      showToast(
        note.success ? tx('orders.trackingSaved') : tx('orders.savedButTheNoteWas'),
        note.success ? 'success' : 'error'
      );
      onSaved();
    } catch (err) {
      showToast(tx('orders.error2') + (err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card overflow-hidden transition-colors">
      <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
          <Truck className="w-5 h-5" />
          {tx('orders.tracking')}
        </h2>
      </div>
      <form onSubmit={handleSubmit} className="px-6 py-4 space-y-3">
        <input
          aria-label={tx('orders.trackingNumber')}
          className={inputCls}
          placeholder={tx('orders.trackingNumber')}
          value={number}
          onChange={(e) => setNumber(e.target.value)}
        />
        <input
          aria-label={tx('orders.carrier')}
          className={inputCls}
          placeholder={tx('orders.carrierEGSpeedy')}
          value={carrier}
          onChange={(e) => setCarrier(e.target.value)}
        />
        <button
          type="submit"
          disabled={!number.trim() || saving}
          className="btn btn-sm btn-primary"
        >
          {saving && <Loader2 className="w-4 h-4 animate-spin" />}
          {tx('orders.saveAndNotifyCustomer')}
        </button>
      </form>
    </div>
  );
}
