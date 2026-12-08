import { getAppLocale } from '../utils/dateTime';
import { useEffect, useState } from 'react';
import { formatPrice } from '../utils/currency';
import useCustomerNotes, { getCustomerNote } from '../stores/customerNotesStore';
import useAppSettings from '../stores/appSettingsStore';
import { useStoreConfig } from '../stores';
import WooCommerceService from '../services/woocommerce';
import { useOfflineMutation } from '../hooks/useOfflineMutation';
import {
  customerOrderStats,
  ordersForCustomer,
  profileMeta,
  remoteProfile,
} from '../utils/customerProfile';
import type { Customer, WooCommerceOrder } from '../types';
import { tx } from '../utils/i18n';

interface Props {
  customer: Customer;
  storeId: string;
  orders: WooCommerceOrder[];
}

const BOX = 'bg-gray-50 dark:bg-gray-700 rounded-lg p-3 text-center';
const LABEL = 'text-xs text-gray-500 dark:text-gray-400';

/** Tags, notes and cached-order lifetime stats shown inside the customer detail modal. */
function CustomerProfileExtras({ customer, storeId, orders }: Props): React.ReactElement {
  const note = useCustomerNotes((s) => getCustomerNote(s.byStore, storeId, customer.id));
  const addTag = useCustomerNotes((s) => s.addTag);
  const removeTag = useCustomerNotes((s) => s.removeTag);
  const setNotes = useCustomerNotes((s) => s.setNotes);
  const [tag, setTag] = useState('');
  const sync = useAppSettings((s) => s.syncCustomerProfile);
  const mergeRemote = useCustomerNotes((s) => s.mergeRemote);
  const currentStore = useStoreConfig((s) => s.getCurrentStore());
  const { mutateApi } = useOfflineMutation();

  // Sync ON: adopt the profile stored on the customer unless a newer local edit exists.
  useEffect(() => {
    if (!sync) return;
    const remote = remoteProfile(customer.meta_data);
    if (remote) mergeRemote(storeId, customer.id, remote);
  }, [sync, customer.meta_data, customer.id, storeId, mergeRemote]);

  /** Push the current local profile to meta_data. No-op (nothing leaves the app) when sync is OFF. */
  const push = (): void => {
    if (!sync || !currentStore) return;
    const n = getCustomerNote(useCustomerNotes.getState().byStore, storeId, customer.id);
    const meta_data = profileMeta(n);
    void mutateApi('update_customer', { id: customer.id, meta_data }, storeId, () =>
      new WooCommerceService(currentStore).updateCustomer(customer.id, {
        meta_data: meta_data as Customer['meta_data'], // new keys need no id
      })
    );
  };
  const stats = customerOrderStats(ordersForCustomer(customer, orders));

  return (
    <div className="mb-6 space-y-4" data-testid="customer-profile-extras">
      <div className="grid grid-cols-4 gap-3 text-sm text-gray-900 dark:text-white">
        <div className={BOX}>
          <p className="font-bold" data-testid="profile-orders">
            {stats.count}
          </p>
          <p className={LABEL}>{tx('analytics.cachedOrders')}</p>
        </div>
        <div className={BOX}>
          <p className="font-bold" data-testid="profile-ltv">
            {formatPrice(stats.lifetimeValue.toFixed(2))}
          </p>
          <p className={LABEL}>{tx('analytics.lifetimeValue')}</p>
        </div>
        <div className={BOX}>
          <p className="font-bold">{formatPrice(stats.average.toFixed(2))}</p>
          <p className={LABEL}>{tx('analytics.avgOrder')}</p>
        </div>
        <div className={BOX}>
          <p className="font-bold" data-testid="profile-last">
            {stats.lastOrderDate
              ? new Date(stats.lastOrderDate).toLocaleDateString(getAppLocale())
              : 'N/A'}
          </p>
          <p className={LABEL}>{tx('analytics.lastOrder')}</p>
        </div>
      </div>

      <div>
        <h4 className="font-semibold text-gray-900 dark:text-white mb-2">
          {tx('analytics.tags')}
          {sync ? '' : tx('analytics.local')}
        </h4>
        <div className="flex flex-wrap gap-2 mb-2">
          {note.tags.map((t) => (
            <span
              key={t}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300"
            >
              {t}
              <button
                type="button"
                aria-label={tx('analytics.removeTag', t)}
                onClick={() => {
                  removeTag(storeId, customer.id, t);
                  push();
                }}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addTag(storeId, customer.id, tag);
            setTag('');
            push();
          }}
        >
          <input
            aria-label={tx('analytics.newTag')}
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            placeholder={tx('analytics.addTag')}
            className="input flex-1 input-sm"
          />
          <button type="submit" className="btn btn-sm btn-primary">
            {tx('orders.add')}
          </button>
        </form>
      </div>

      <div>
        <h4 className="font-semibold text-gray-900 dark:text-white mb-2">
          {tx('orders.notes')}
          {sync ? '' : tx('analytics.local')}
        </h4>
        <textarea
          aria-label={tx('analytics.customerNotes')}
          value={note.notes}
          onChange={(e) => setNotes(storeId, customer.id, e.target.value)}
          onBlur={push}
          rows={3}
          className="input w-full input-sm"
        />
      </div>
    </div>
  );
}

export default CustomerProfileExtras;
