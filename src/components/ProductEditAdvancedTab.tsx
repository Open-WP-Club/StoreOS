import { ChangeEvent, ReactElement } from 'react';
import type { ProductFormData } from '../hooks/useProductEditForm';
import { tx } from '../utils/i18n';

interface ProductEditAdvancedTabProps {
  formData: ProductFormData;
  onInputChange: (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => void;
}

/**
 * Advanced tab: purchase note, menu order, tax settings, catalog visibility.
 */
export function ProductEditAdvancedTab({
  formData,
  onInputChange,
}: ProductEditAdvancedTabProps): ReactElement {
  return (
    <div className="space-y-6">
      <div>
        <label
          htmlFor="purchase-note"
          className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
        >
          {tx('products.purchaseNote')}
        </label>
        <textarea
          id="purchase-note"
          name="purchase_note"
          value={formData.purchase_note}
          onChange={onInputChange}
          rows={4}
          className="input w-full"
          placeholder={tx('products.enterNotesThatWillBe')}
        />
      </div>

      <div>
        <label
          htmlFor="menu-order"
          className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
        >
          {tx('products.menuOrder')}
        </label>
        <input
          id="menu-order"
          type="number"
          name="menu_order"
          value={formData.menu_order}
          onChange={onInputChange}
          className="input w-full"
          placeholder="0"
        />
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          {tx('products.customOrderingPosition')}
        </p>
      </div>

      <div>
        <label
          htmlFor="tax-status"
          className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
        >
          {tx('products.taxStatus')}
        </label>
        <select
          id="tax-status"
          name="tax_status"
          value={formData.tax_status}
          onChange={onInputChange}
          className="input w-full"
        >
          <option value="taxable">{tx('products.taxable')}</option>
          <option value="shipping">{tx('products.shippingOnly')}</option>
          <option value="none">{tx('products.none')}</option>
        </select>
      </div>

      <div>
        <label
          htmlFor="tax-class"
          className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
        >
          {tx('products.taxClass')}
        </label>
        <input
          id="tax-class"
          type="text"
          name="tax_class"
          value={formData.tax_class}
          onChange={onInputChange}
          className="input w-full"
          placeholder={tx('products.standardReducedRateZeroRate')}
        />
      </div>

      <div>
        <label
          htmlFor="catalog-visibility"
          className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
        >
          {tx('products.catalogVisibility')}
        </label>
        <select
          id="catalog-visibility"
          name="catalog_visibility"
          value={formData.catalog_visibility}
          onChange={onInputChange}
          className="input w-full"
        >
          <option value="visible">{tx('products.shopAndSearchResults')}</option>
          <option value="catalog">{tx('products.shopOnly')}</option>
          <option value="search">{tx('products.searchResultsOnly')}</option>
          <option value="hidden">{tx('products.hidden')}</option>
        </select>
      </div>
    </div>
  );
}

export default ProductEditAdvancedTab;
