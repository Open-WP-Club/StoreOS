import React, { ReactElement } from 'react';
import {
  ShoppingCart,
  X,
  Plus,
  Minus,
  Trash2,
  CreditCard,
  Banknote,
  QrCode,
  Package,
  User,
  Percent,
  Check,
  Loader2,
  Keyboard,
  StickyNote,
} from 'lucide-react';
import { formatPrice } from '../utils/currency';
import useAppSettings from '../stores/appSettingsStore';
import type { WooCommerceCustomer } from '../types';
import type { CartItem } from '../stores/posStore';
import type { Discount } from '../utils/posPricing';
import { PAY_LABEL, type Payment, type PaymentSummary, type PayMethod } from '../utils/payments';
import { tx } from '../utils/i18n';

const QUICK_AMOUNTS = [5, 10, 20, 50, 100];

interface POSCartProps {
  cart: CartItem[];
  removeFromCart: (productId: number) => void;
  updateQuantity: (productId: number, quantity: number) => void;
  clearCart: () => void;
  paymentMethod: 'cash' | 'card' | 'other';
  setPaymentMethod: (method: 'cash' | 'card' | 'other') => void;
  amountTendered: number;
  setAmountTendered: (amount: number) => void;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  setDiscount: (type: 'percent' | 'fixed', value: number) => void;
  getSubtotal: () => number;
  getDiscountAmount: () => number;
  getTotal: () => number;
  getChange: () => number;
  setLineDiscount: (productId: number, discount: Discount | null) => void;
  getLineDiscountAmount: () => number;
  splitPayments: Payment[] | null;
  setSplitPayments: (payments: Payment[] | null) => void;
  getPaymentSummary: () => PaymentSummary;
  getItemCount: () => number;
  showCheckout: boolean;
  setShowCheckout: (show: boolean) => void;
  processingOrder: boolean;
  onCheckout: () => void;
  selectedCustomer: WooCommerceCustomer | null;
  onClearCustomer: () => void;
  onShowCustomerSearch: () => void;
  orderNote: string;
  onOrderNoteChange: (note: string) => void;
  currencySymbol: string;
  onOpenQuantityNumpad: (productId: number, currentQty: number) => void;
  onOpenAmountNumpad: () => void;
  /** Last scanned item: announced politely and its row briefly highlighted. */
  scanNotice?: { id: number; name: string; seq?: number } | null;
}

/**
 * POS cart panel with items, discount, totals, and payment controls.
 */
export function POSCart({
  cart,
  removeFromCart,
  updateQuantity,
  clearCart,
  paymentMethod,
  setPaymentMethod,
  amountTendered,
  setAmountTendered,
  discountType,
  discountValue,
  setDiscount,
  getSubtotal,
  getDiscountAmount,
  getTotal,
  getChange,
  setLineDiscount,
  getLineDiscountAmount,
  splitPayments,
  setSplitPayments,
  getPaymentSummary,
  getItemCount,
  showCheckout,
  setShowCheckout,
  processingOrder,
  onCheckout,
  selectedCustomer,
  onClearCustomer,
  onShowCustomerSearch,
  orderNote,
  onOrderNoteChange,
  currencySymbol,
  onOpenQuantityNumpad,
  onOpenAmountNumpad,
  scanNotice = null,
}: POSCartProps): ReactElement {
  const payment = getPaymentSummary();
  const lineDiscountTotal = getLineDiscountAmount();
  const maxDiscountPercent = useAppSettings((s) => s.maxDiscountPercent);
  const lineDiscountCapped = (i: CartItem): boolean => {
    const d = i.discount;
    if (!d) return false;
    const base = i.price * i.quantity;
    const entered = d.type === 'percent' ? (base * d.value) / 100 : d.value;
    return entered - (base * maxDiscountPercent) / 100 > 0.005;
  };
  const saleBase = cart.reduce((sum, i) => sum + i.price * i.quantity, 0) - lineDiscountTotal;
  const enteredSale = discountType === 'percent' ? (saleBase * discountValue) / 100 : discountValue;
  const saleDiscountCapped = enteredSale - getDiscountAmount() > 0.005;
  const updateSplit = (i: number, patch: Partial<Payment>): void =>
    setSplitPayments((splitPayments ?? []).map((p, idx) => (idx === i ? { ...p, ...patch } : p)));
  return (
    <div className="w-96 bg-white dark:bg-gray-800 border-l border-gray-200 dark:border-gray-700 flex flex-col">
      <div role="status" aria-live="polite" className="sr-only">
        {/* the zero-width suffix alternates so a repeat scan of the same item is announced again */}
        {scanNotice
          ? tx('pos.scannedAdded', scanNotice.name) + ((scanNotice.seq ?? 0) % 2 ? '\u200b' : '')
          : ''}
      </div>
      {/* Cart Header */}
      <div className="p-4 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
            <ShoppingCart className="w-5 h-5" />
            {tx('pos.cart')}
          </h2>
          <div className="flex items-center gap-2">
            <span className="px-2 py-1 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-full text-sm font-medium">
              {tx('pos.items', getItemCount())}
            </span>
            {cart.length > 0 && (
              <button
                onClick={clearCart}
                className="btn btn-sm px-2 py-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30"
              >
                {tx('pos.clear')}
              </button>
            )}
          </div>
        </div>

        {/* Customer Section */}
        <div className="mt-3">
          {selectedCustomer ? (
            <div className="flex items-center justify-between bg-green-50 dark:bg-green-900/30 rounded-lg p-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-green-200 dark:bg-green-800 flex items-center justify-center">
                  <User className="w-4 h-4 text-green-600 dark:text-green-400" />
                </div>
                <div>
                  <p className="text-sm font-medium text-green-800 dark:text-green-200">
                    {selectedCustomer.first_name} {selectedCustomer.last_name}
                  </p>
                  <p className="text-xs text-green-600 dark:text-green-400">
                    {selectedCustomer.email}
                  </p>
                </div>
              </div>
              <button
                onClick={onClearCustomer}
                aria-label={tx('pos.removeCustomer')}
                className="p-1 text-green-600 hover:text-green-800 dark:text-green-400 dark:hover:text-green-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              onClick={onShowCustomerSearch}
              className="w-full flex items-center justify-center gap-2 py-2 text-sm text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg border border-dashed border-gray-300 dark:border-gray-600 transition-colors"
            >
              <User className="w-4 h-4" />
              {tx('pos.addCustomer')}
            </button>
          )}
        </div>

        {/* Employee Note */}
        <div className="mt-3">
          <div className="relative">
            <StickyNote className="absolute left-3 top-3 w-4 h-4 text-gray-400 dark:text-gray-300" />
            <textarea
              value={orderNote}
              onChange={(e) => onOrderNoteChange(e.target.value)}
              placeholder={tx('pos.orderNote')}
              rows={2}
              className="input w-full pl-9 resize-none"
            />
          </div>
        </div>
      </div>

      {/* Cart Items */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {cart.length === 0 ? (
          <div className="text-center py-12 text-gray-500 dark:text-gray-400">
            <ShoppingCart className="w-12 h-12 mx-auto mb-3 opacity-50" />
            <p>{tx('pos.cartIsEmpty')}</p>
            <p className="text-sm mt-1">{tx('pos.addProductsFromTheLeft')}</p>
          </div>
        ) : (
          cart.map((item) => (
            <div
              key={item.product.id}
              className={`rounded-lg p-3 transition-colors ${
                scanNotice?.id === item.product.id
                  ? 'bg-green-100 dark:bg-green-900/40'
                  : 'bg-gray-50 dark:bg-gray-700/50'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="w-12 h-12 rounded-lg bg-gray-200 dark:bg-gray-600 overflow-hidden flex-shrink-0">
                  {item.product.images?.[0]?.src ? (
                    <img
                      src={item.product.images[0].src}
                      alt={item.product.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Package className="w-5 h-5 text-gray-400" />
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <h4 className="text-sm font-medium text-gray-900 dark:text-white truncate">
                    {item.product.name}
                  </h4>
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    {formatPrice(item.price)} × {item.quantity}
                  </p>
                </div>

                <button
                  onClick={() => removeFromCart(item.product.id)}
                  aria-label={tx('pos.remove', item.product.name)}
                  className="btn-icon btn-icon-sm hover:text-red-600 dark:hover:text-red-400"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center justify-between mt-3">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => updateQuantity(item.product.id, item.quantity - 1)}
                    aria-label={tx('pos.decreaseQuantityOf', item.product.name)}
                    className="w-8 h-8 rounded-lg bg-white dark:bg-gray-600 border border-gray-200 dark:border-gray-500 flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-500 transition-colors"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onOpenQuantityNumpad(item.product.id, item.quantity)}
                    className="w-12 h-8 rounded-lg bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-700 text-center font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                    title={tx('pos.clickForNumpad')}
                    aria-label={tx('pos.quantityOf', item.product.name, item.quantity)}
                  >
                    {item.quantity}
                  </button>
                  <button
                    onClick={() => updateQuantity(item.product.id, item.quantity + 1)}
                    aria-label={tx('pos.increaseQuantityOf', item.product.name)}
                    className="w-8 h-8 rounded-lg bg-white dark:bg-gray-600 border border-gray-200 dark:border-gray-500 flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-500 transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
                <span className="font-semibold text-gray-900 dark:text-white">
                  {formatPrice(item.price * item.quantity)}
                </span>
              </div>
              <div className="flex items-center gap-2 mt-2">
                <Percent className="w-3 h-3 text-gray-400" />
                <input
                  type="number"
                  min="0"
                  aria-label={tx('pos.itemDiscount')}
                  value={item.discount?.value || ''}
                  onChange={(e) =>
                    setLineDiscount(item.product.id, {
                      type: item.discount?.type ?? 'percent',
                      value: parseFloat(e.target.value) || 0,
                    })
                  }
                  placeholder={tx('pos.itemDisc')}
                  className="input flex-1 min-w-0 text-xs input-sm"
                />
                <select
                  aria-label={tx('pos.itemDiscountType')}
                  value={item.discount?.type ?? 'percent'}
                  onChange={(e) =>
                    setLineDiscount(item.product.id, {
                      type: e.target.value as 'percent' | 'fixed',
                      value: item.discount?.value ?? 0,
                    })
                  }
                  className="input text-xs input-sm"
                >
                  <option value="percent">%</option>
                  <option value="fixed">{currencySymbol || 'fixed'}</option>
                </select>
              </div>
              {item.discount && lineDiscountCapped(item) && (
                <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                  {tx('pos.discountIsLimitedToOf', maxDiscountPercent)}
                </p>
              )}
            </div>
          ))
        )}
      </div>

      {/* Discount Section */}
      {cart.length > 0 && (
        <div className="px-4 py-3 border-t border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-2">
            <Percent className="w-4 h-4 text-gray-500 dark:text-gray-400" />
            <input
              type="number"
              value={discountValue || ''}
              onChange={(e) => setDiscount(discountType, parseFloat(e.target.value) || 0)}
              placeholder={tx('pos.discount')}
              className="input flex-1"
            />
            <select
              value={discountType}
              onChange={(e) => setDiscount(e.target.value as 'percent' | 'fixed', discountValue)}
              className="input"
            >
              <option value="percent">%</option>
              <option value="fixed">{currencySymbol || 'fixed'}</option>
            </select>
          </div>
          <p
            className={`mt-1 text-xs ${saleDiscountCapped ? 'text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`}
          >
            {saleDiscountCapped
              ? tx('pos.discountIsLimitedToOf2', maxDiscountPercent)
              : tx('pos.maxDiscount', maxDiscountPercent)}
          </p>
        </div>
      )}

      {/* Totals */}
      <div className="p-4 border-t border-gray-200 dark:border-gray-700 space-y-2">
        <div className="flex justify-between text-sm">
          <span className="text-gray-500 dark:text-gray-400">{tx('pos.subtotal')}</span>
          <span className="text-gray-900 dark:text-white">{formatPrice(getSubtotal())}</span>
        </div>
        {lineDiscountTotal > 0 && (
          <div className="flex justify-between text-sm text-green-600 dark:text-green-400">
            <span>{tx('pos.itemDiscounts')}</span>
            <span>-{formatPrice(lineDiscountTotal)}</span>
          </div>
        )}
        {getDiscountAmount() > 0 && (
          <div className="flex justify-between text-sm text-green-600 dark:text-green-400">
            <span>{tx('pos.discount')}</span>
            <span>-{formatPrice(getDiscountAmount())}</span>
          </div>
        )}
        <div className="flex justify-between text-lg font-bold pt-2 border-t border-gray-200 dark:border-gray-700">
          <span className="text-gray-900 dark:text-white">{tx('pos.total')}</span>
          <span className="text-blue-600">{formatPrice(getTotal())}</span>
        </div>
      </div>

      {/* Payment Buttons */}
      <div className="p-4 border-t border-gray-200 dark:border-gray-700">
        {!showCheckout ? (
          <button
            onClick={() => setShowCheckout(true)}
            disabled={cart.length === 0}
            className="btn btn-primary w-full py-4 text-base font-semibold"
          >
            <CreditCard className="w-5 h-5" />
            {tx('pos.payment')}
          </button>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={() => setPaymentMethod('cash')}
                className={`btn flex-col gap-1 py-3 text-base ${paymentMethod === 'cash' ? 'btn-success' : 'btn-secondary'}`}
              >
                <Banknote className="w-5 h-5" />
                <span className="text-xs">{tx('pos.cash')}</span>
              </button>
              <button
                onClick={() => setPaymentMethod('card')}
                className={`btn flex-col gap-1 py-3 text-base ${paymentMethod === 'card' ? 'btn-primary' : 'btn-secondary'}`}
              >
                <CreditCard className="w-5 h-5" />
                <span className="text-xs">{tx('pos.card')}</span>
              </button>
              <button
                onClick={() => setPaymentMethod('other')}
                className={`btn flex-col gap-1 py-3 text-base ${paymentMethod === 'other' ? 'bg-purple-600 text-white' : 'btn-secondary'}`}
              >
                <QrCode className="w-5 h-5" />
                <span className="text-xs">{tx('pos.other')}</span>
              </button>
            </div>

            <button
              onClick={() =>
                setSplitPayments(
                  splitPayments
                    ? null
                    : [
                        { method: 'cash', amount: 0 },
                        { method: 'card', amount: 0 },
                      ]
                )
              }
              className="btn-link w-full justify-center text-xs"
            >
              {splitPayments ? tx('pos.singlePayment') : tx('pos.splitPayment')}
            </button>

            {splitPayments && (
              <div className="space-y-2">
                {splitPayments.map((p, i) => (
                  <div key={i} className="flex gap-2">
                    <select
                      aria-label={tx('pos.paymentMethod')}
                      value={p.method}
                      onChange={(e) => updateSplit(i, { method: e.target.value as PayMethod })}
                      className="input"
                    >
                      {(Object.keys(PAY_LABEL) as PayMethod[]).map((m) => (
                        <option key={m} value={m}>
                          {PAY_LABEL[m]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="0"
                      aria-label={tx('pos.amount')}
                      value={p.amount || ''}
                      onChange={(e) => updateSplit(i, { amount: parseFloat(e.target.value) || 0 })}
                      className="input flex-1 min-w-0"
                    />
                    {splitPayments.length > 1 && (
                      <button
                        onClick={() => setSplitPayments(splitPayments.filter((_, k) => k !== i))}
                        aria-label={tx('pos.removePayment')}
                        className="btn-icon hover:text-red-600 dark:hover:text-red-400"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
                <button
                  onClick={() =>
                    setSplitPayments([...splitPayments, { method: 'card', amount: 0 }])
                  }
                  className="btn-link text-xs"
                >
                  {tx('pos.addPayment')}
                </button>
                <div className="text-center py-2 bg-gray-50 dark:bg-gray-700 rounded-lg text-sm">
                  {payment.remaining > 0 ? (
                    <span className="text-amber-600 dark:text-amber-400">
                      {tx('pos.remaining', formatPrice(payment.remaining))}
                    </span>
                  ) : payment.change > 0 ? (
                    <span className="text-green-600 dark:text-green-400">
                      {tx('pos.change', formatPrice(payment.change))}
                    </span>
                  ) : null}
                </div>
              </div>
            )}

            {!splitPayments && paymentMethod === 'cash' && (
              <div className="space-y-2">
                <div className="flex gap-2">
                  <input
                    type="number"
                    value={amountTendered || ''}
                    onChange={(e) => setAmountTendered(parseFloat(e.target.value) || 0)}
                    placeholder={tx('pos.amountTendered')}
                    className="input h-auto flex-1 text-lg text-center"
                  />
                  <button
                    onClick={onOpenAmountNumpad}
                    className="btn btn-secondary px-4 py-3"
                    title={tx('pos.openNumpad')}
                    aria-label={tx('pos.openNumpad')}
                  >
                    <Keyboard className="w-5 h-5" />
                  </button>
                </div>
                <div className="flex gap-2">
                  {QUICK_AMOUNTS.map((amount) => (
                    <button
                      key={amount}
                      onClick={() => setAmountTendered(amount)}
                      className="btn btn-secondary flex-1"
                    >
                      {amount} {currencySymbol}
                    </button>
                  ))}
                </div>
                {amountTendered >= getTotal() && (
                  <div className="text-center py-2 bg-green-50 dark:bg-green-900/30 rounded-lg">
                    <span className="text-green-600 dark:text-green-400 font-medium">
                      {tx('pos.change', formatPrice(getChange()))}
                    </span>
                  </div>
                )}
              </div>
            )}

            <div className="flex gap-2">
              <button
                onClick={() => setShowCheckout(false)}
                className="btn btn-secondary text-base flex-1 py-3"
              >
                {tx('pos.cancel')}
              </button>
              <button
                onClick={onCheckout}
                disabled={processingOrder || !payment.valid}
                className="btn btn-success flex-1 py-3 text-base font-semibold"
              >
                {processingOrder ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Check className="w-5 h-5" />
                )}
                {tx('pos.complete')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default POSCart;
