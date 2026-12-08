import { getAppLocale } from '../utils/dateTime';
import { ChangeEvent, ReactElement, useState, useCallback } from 'react';
import { Copy, Check } from 'lucide-react';
import type { Order, OrderStatus } from '../types';
import { tx, statusLabel } from '../utils/i18n';

interface OrderSidebarProps {
  order: Order;
  updatingStatus: boolean;
  onStatusUpdate: (newStatus: OrderStatus) => Promise<void>;
}

/**
 * Order sidebar: status actions, billing/shipping addresses, payment details, order meta.
 */
function buildAddress(addr: Order['billing'] | Order['shipping']): string {
  if (!addr) return '';
  return [
    [addr.first_name, addr.last_name].filter(Boolean).join(' '),
    'company' in addr ? addr.company : '',
    addr.address_1,
    addr.address_2,
    [addr.city, addr.state, addr.postcode].filter(Boolean).join(', '),
    addr.country,
  ]
    .filter(Boolean)
    .join('\n');
}

function CopyButton({ text }: { text: string }): ReactElement {
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [text]);

  return (
    <button
      onClick={handleCopy}
      title={tx('orders.copyToClipboard')}
      className="btn-icon btn-icon-sm"
    >
      {copied ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}

export function OrderSidebar({
  order,
  updatingStatus,
  onStatusUpdate,
}: OrderSidebarProps): ReactElement {
  return (
    <div className="space-y-6">
      {/* Order Actions */}
      <div className="card overflow-hidden transition-colors">
        <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            {tx('orders.orderActions')}
          </h2>
        </div>
        <div className="px-6 py-4">
          <label
            htmlFor="order-status-update"
            className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
          >
            {tx('orders.updateStatus')}
          </label>
          <select
            id="order-status-update"
            value={order.status || 'pending'}
            onChange={(e: ChangeEvent<HTMLSelectElement>) =>
              onStatusUpdate(e.target.value as OrderStatus)
            }
            disabled={updatingStatus}
            className="input block w-full"
          >
            <option value="pending">{statusLabel('pending')}</option>
            <option value="processing">{statusLabel('processing')}</option>
            <option value="on-hold">{tx('orders.onHold')}</option>
            <option value="completed">{statusLabel('completed')}</option>
            <option value="cancelled">{tx('orders.cancelled')}</option>
            <option value="refunded">{tx('orders.refunded')}</option>
            <option value="failed">{tx('orders.failed')}</option>
          </select>
          {updatingStatus && (
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">{tx('orders.updating')}</p>
          )}
        </div>
      </div>

      {/* Customer Details */}
      <div className="card overflow-hidden transition-colors">
        <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            {tx('orders.customerDetails')}
          </h2>
        </div>
        <div className="px-6 py-4 space-y-4">
          {order.billing && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                  {tx('orders.billingAddress')}
                </h3>
                <CopyButton text={buildAddress(order.billing)} />
              </div>
              <div className="text-sm text-gray-700 dark:text-gray-300 space-y-1">
                {(order.billing.first_name || order.billing.last_name) && (
                  <p className="font-medium">
                    {order.billing.first_name || ''} {order.billing.last_name || ''}
                  </p>
                )}
                {order.billing.company && <p>{order.billing.company}</p>}
                {order.billing.address_1 && <p>{order.billing.address_1}</p>}
                {order.billing.address_2 && <p>{order.billing.address_2}</p>}
                {(order.billing.city || order.billing.state || order.billing.postcode) && (
                  <p>
                    {[order.billing.city, order.billing.state, order.billing.postcode]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                )}
                {order.billing.country && <p>{order.billing.country}</p>}
                {order.billing.email && (
                  <p className="pt-2 flex items-center gap-1">
                    <a
                      href={`mailto:${order.billing.email}`}
                      className="text-blue-600 hover:underline"
                    >
                      {order.billing.email}
                    </a>
                    <CopyButton text={order.billing.email} />
                  </p>
                )}
                {order.billing.phone && (
                  <p className="flex items-center gap-1">
                    <a
                      href={`tel:${order.billing.phone}`}
                      className="text-blue-600 hover:underline"
                    >
                      {order.billing.phone}
                    </a>
                    <CopyButton text={order.billing.phone} />
                  </p>
                )}
              </div>
            </div>
          )}

          {order.shipping &&
            (order.shipping.address_1 || order.shipping.first_name || order.shipping.last_name) && (
              <div className="pt-4 border-t border-gray-200 dark:border-gray-700">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                    {tx('orders.shippingAddress')}
                  </h3>
                  <CopyButton text={buildAddress(order.shipping)} />
                </div>
                <div className="text-sm text-gray-700 dark:text-gray-300 space-y-1">
                  {(order.shipping.first_name || order.shipping.last_name) && (
                    <p className="font-medium">
                      {order.shipping.first_name || ''} {order.shipping.last_name || ''}
                    </p>
                  )}
                  {order.shipping.company && <p>{order.shipping.company}</p>}
                  {order.shipping.address_1 && <p>{order.shipping.address_1}</p>}
                  {order.shipping.address_2 && <p>{order.shipping.address_2}</p>}
                  {(order.shipping.city || order.shipping.state || order.shipping.postcode) && (
                    <p>
                      {[order.shipping.city, order.shipping.state, order.shipping.postcode]
                        .filter(Boolean)
                        .join(', ')}
                    </p>
                  )}
                  {order.shipping.country && <p>{order.shipping.country}</p>}
                </div>
              </div>
            )}
        </div>
      </div>

      {/* Payment Details */}
      <div className="card overflow-hidden transition-colors">
        <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            {tx('orders.paymentDetails')}
          </h2>
        </div>
        <div className="px-6 py-4 space-y-2">
          {order.payment_method_title && (
            <div>
              <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
                {tx('orders.paymentMethod2')}
              </span>
              <span className="text-sm text-gray-900 dark:text-white">
                {order.payment_method_title}
              </span>
            </div>
          )}
          {order.transaction_id && (
            <div className="flex items-center gap-1">
              <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
                {tx('orders.transactionId')}
              </span>
              <span className="text-sm text-gray-900 dark:text-white font-mono">
                {order.transaction_id}
              </span>
              <CopyButton text={order.transaction_id} />
            </div>
          )}
          <div>
            <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('orders.paymentStatus')}
            </span>
            <span
              className={`text-sm font-semibold ${
                order.date_paid
                  ? 'text-green-600 dark:text-green-400'
                  : 'text-yellow-600 dark:text-yellow-400'
              }`}
            >
              {order.date_paid ? tx('orders.paid') : tx('orders.unpaid')}
            </span>
          </div>
          {order.date_paid && (
            <div>
              <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
                {tx('orders.datePaid')}
              </span>
              <span className="text-sm text-gray-900 dark:text-white">
                {new Date(order.date_paid).toLocaleString(getAppLocale())}
              </span>
            </div>
          )}
          {order.date_completed && (
            <div>
              <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
                {tx('orders.dateCompleted')}
              </span>
              <span className="text-sm text-gray-900 dark:text-white">
                {new Date(order.date_completed).toLocaleString(getAppLocale())}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Order Meta */}
      <div className="card overflow-hidden transition-colors">
        <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            {tx('orders.orderInformation')}
          </h2>
        </div>
        <div className="px-6 py-4 space-y-2">
          <div>
            <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('orders.orderNumber')}
            </span>
            <span className="text-sm text-gray-900 dark:text-white">
              #{order.number || order.id}
            </span>
          </div>
          <div>
            <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('orders.created')}
            </span>
            <span className="text-sm text-gray-900 dark:text-white">
              {new Date(order.date_created).toLocaleString(getAppLocale())}
            </span>
          </div>
          <div>
            <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tx('orders.lastModified')}
            </span>
            <span className="text-sm text-gray-900 dark:text-white">
              {new Date(order.date_modified).toLocaleString(getAppLocale())}
            </span>
          </div>
          {order.customer_id > 0 && (
            <div>
              <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
                {tx('orders.customerId')}
              </span>
              <span className="text-sm text-gray-900 dark:text-white">{order.customer_id}</span>
            </div>
          )}
          {order.customer_ip_address && (
            <div>
              <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
                {tx('orders.customerIp')}
              </span>
              <span className="text-sm text-gray-900 dark:text-white font-mono">
                {order.customer_ip_address}
              </span>
            </div>
          )}
          {order.customer_user_agent && (
            <div>
              <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
                {tx('orders.userAgent')}
              </span>
              <span className="text-xs text-gray-900 dark:text-white break-all">
                {order.customer_user_agent}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default OrderSidebar;
