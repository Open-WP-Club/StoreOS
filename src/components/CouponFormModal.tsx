import React from 'react';
import Modal from './Modal';
import { X, Shuffle } from 'lucide-react';
import type { Coupon, CouponDiscountType } from '../types';
import type { CouponFormData, CouponFormErrors } from '../hooks/useCouponForm';
import { tx } from '../utils/i18n';

interface CouponFormModalProps {
  editingCoupon: Coupon | null;
  formData: CouponFormData;
  formErrors: CouponFormErrors;
  saving: boolean;
  onUpdate: (updates: Partial<CouponFormData>) => void;
  onBlur: (field: keyof CouponFormErrors) => void;
  onGenerate: () => void;
  onSave: () => void;
  onClose: () => void;
}

function CouponFormModal({
  editingCoupon,
  formData,
  formErrors,
  saving,
  onUpdate,
  onBlur,
  onGenerate,
  onSave,
  onClose,
}: CouponFormModalProps): React.ReactElement {
  const inputClass = (field: keyof CouponFormErrors) =>
    `input w-full ${formErrors[field] ? 'input-error' : ''}`;

  return (
    <Modal
      onClose={onClose}
      className="modal-panel mx-4 max-w-2xl w-full max-h-[90vh] overflow-y-auto"
    >
      <div className="p-6">
        <div className="flex justify-between items-start mb-6">
          <h3 className="modal-title">
            {editingCoupon ? tx('manage.editCoupon2') : tx('manage.createCoupon')}
          </h3>
          <button onClick={onClose} aria-label={tx('pos.close')} className="btn-icon">
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="space-y-4">
          {/* Code */}
          <div>
            <label
              htmlFor="coupon-code"
              className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
            >
              {tx('manage.couponCode')}
            </label>
            <div className="flex gap-2">
              <input
                id="coupon-code"
                type="text"
                value={formData.code}
                onChange={(e) => onUpdate({ code: e.target.value.toUpperCase() })}
                onBlur={() => onBlur('code')}
                placeholder={tx('manage.eGSummer20')}
                className={`input flex-1 ${formErrors.code ? 'input-error' : ''}`}
              />
              <button
                type="button"
                onClick={onGenerate}
                title={tx('manage.generateRandomCode')}
                aria-label={tx('manage.generateRandomCode')}
                className="btn btn-secondary"
              >
                <Shuffle className="w-4 h-4" />
              </button>
            </div>
            {formErrors.code && (
              <p className="text-red-500 dark:text-red-400 text-sm mt-1">{formErrors.code}</p>
            )}
          </div>

          {/* Type and Amount */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="discount-type"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('manage.discountType')}
              </label>
              <select
                id="discount-type"
                value={formData.discount_type}
                onChange={(e) => onUpdate({ discount_type: e.target.value as CouponDiscountType })}
                className="input w-full"
              >
                <option value="percent">{tx('manage.percentageDiscount')}</option>
                <option value="fixed_cart">{tx('manage.fixedCartDiscount')}</option>
                <option value="fixed_product">{tx('manage.fixedProductDiscount')}</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="amount"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('manage.amount')}
              </label>
              <input
                id="amount"
                type="number"
                step="0.01"
                value={formData.amount}
                onChange={(e) => onUpdate({ amount: e.target.value })}
                onBlur={() => onBlur('amount')}
                placeholder={formData.discount_type === 'percent' ? 'e.g., 20' : 'e.g., 10.00'}
                className={inputClass('amount')}
              />
              {formErrors.amount && (
                <p className="text-red-500 dark:text-red-400 text-sm mt-1">{formErrors.amount}</p>
              )}
            </div>
          </div>

          {/* Description */}
          <div>
            <label
              htmlFor="description"
              className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
            >
              {tx('products.description')}
            </label>
            <textarea
              id="description"
              value={formData.description}
              onChange={(e) => onUpdate({ description: e.target.value })}
              placeholder={tx('manage.internalDescriptionForThisCoupon')}
              rows={2}
              className="input w-full"
            />
          </div>

          {/* Expiry Date */}
          <div>
            <label
              htmlFor="date-expires"
              className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
            >
              {tx('manage.expiryDate')}
            </label>
            <input
              id="date-expires"
              type="date"
              value={formData.date_expires}
              onChange={(e) => onUpdate({ date_expires: e.target.value })}
              onBlur={() => onBlur('date_expires')}
              className={inputClass('date_expires')}
            />
            {formErrors.date_expires && (
              <p className="text-red-500 dark:text-red-400 text-sm mt-1">
                {formErrors.date_expires}
              </p>
            )}
          </div>

          {/* Usage Limits */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="usage-limit"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('manage.usageLimitTotal')}
              </label>
              <input
                id="usage-limit"
                type="number"
                value={formData.usage_limit}
                onChange={(e) => onUpdate({ usage_limit: e.target.value })}
                onBlur={() => onBlur('usage_limit')}
                placeholder={tx('manage.unlimited')}
                className={inputClass('usage_limit')}
              />
              {formErrors.usage_limit && (
                <p className="text-red-500 dark:text-red-400 text-sm mt-1">
                  {formErrors.usage_limit}
                </p>
              )}
            </div>
            <div>
              <label
                htmlFor="usage-limit-per-user"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('manage.usageLimitPerUser')}
              </label>
              <input
                id="usage-limit-per-user"
                type="number"
                value={formData.usage_limit_per_user}
                onChange={(e) => onUpdate({ usage_limit_per_user: e.target.value })}
                onBlur={() => onBlur('usage_limit_per_user')}
                placeholder={tx('manage.unlimited')}
                className={inputClass('usage_limit_per_user')}
              />
              {formErrors.usage_limit_per_user && (
                <p className="text-red-500 dark:text-red-400 text-sm mt-1">
                  {formErrors.usage_limit_per_user}
                </p>
              )}
            </div>
          </div>

          {/* Min/Max Amount */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="minimum-amount"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('manage.minimumSpend')}
              </label>
              <input
                id="minimum-amount"
                type="number"
                step="0.01"
                value={formData.minimum_amount}
                onChange={(e) => onUpdate({ minimum_amount: e.target.value })}
                onBlur={() => onBlur('minimum_amount')}
                placeholder={tx('manage.noMinimum')}
                className={inputClass('minimum_amount')}
              />
              {formErrors.minimum_amount && (
                <p className="text-red-500 dark:text-red-400 text-sm mt-1">
                  {formErrors.minimum_amount}
                </p>
              )}
            </div>
            <div>
              <label
                htmlFor="maximum-amount"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('manage.maximumSpend')}
              </label>
              <input
                id="maximum-amount"
                type="number"
                step="0.01"
                value={formData.maximum_amount}
                onChange={(e) => onUpdate({ maximum_amount: e.target.value })}
                onBlur={() => onBlur('maximum_amount')}
                placeholder={tx('manage.noMaximum')}
                className={inputClass('maximum_amount')}
              />
              {formErrors.maximum_amount && (
                <p className="text-red-500 dark:text-red-400 text-sm mt-1">
                  {formErrors.maximum_amount}
                </p>
              )}
            </div>
          </div>

          {/* Checkboxes */}
          <div className="space-y-3">
            {[
              {
                field: 'individual_use' as const,
                label: tx('manage.individualUseOnlyCannotBe'),
              },
              { field: 'free_shipping' as const, label: tx('manage.allowFreeShipping') },
              { field: 'exclude_sale_items' as const, label: tx('manage.excludeSaleItems') },
            ].map(({ field, label }) => (
              <label key={field} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={formData[field] as boolean}
                  onChange={(e) => onUpdate({ [field]: e.target.checked })}
                  className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                />
                <span className="text-sm text-gray-700 dark:text-gray-300">{label}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Actions */}
        <div className="modal-footer mt-6">
          <button onClick={onClose} className="btn btn-secondary">
            {tx('pos.cancel')}
          </button>
          <button
            onClick={onSave}
            disabled={saving || Object.keys(formErrors).length > 0}
            className="btn btn-primary"
          >
            {saving
              ? tx('products.saving')
              : editingCoupon
                ? tx('manage.updateCoupon')
                : tx('manage.createCoupon')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export default React.memo(CouponFormModal);
