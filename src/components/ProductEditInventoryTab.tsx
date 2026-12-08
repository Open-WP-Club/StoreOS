import { ChangeEvent, ReactElement } from 'react';
import type { ProductFormData } from '../hooks/useProductEditForm';
import { tx } from '../utils/i18n';

interface ProductEditInventoryTabProps {
  formData: ProductFormData;
  onInputChange: (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => void;
}

/**
 * Inventory tab: SKU, stock management toggle, stock quantity, stock status.
 */
export function ProductEditInventoryTab({
  formData,
  onInputChange,
}: ProductEditInventoryTabProps): ReactElement {
  return (
    <div className="space-y-6">
      <div>
        <label
          htmlFor="product-sku"
          className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
        >
          {tx('products.skuStockKeepingUnit')}
        </label>
        <input
          id="product-sku"
          type="text"
          name="sku"
          value={formData.sku}
          onChange={onInputChange}
          className="input w-full"
          placeholder={tx('products.enterSku')}
        />
      </div>

      <div>
        <label htmlFor="manage-stock" className="flex items-center space-x-2 mb-4">
          <input
            id="manage-stock"
            type="checkbox"
            name="manage_stock"
            checked={formData.manage_stock}
            onChange={onInputChange}
            className="rounded-lg border-gray-300 dark:border-gray-600 text-blue-600 focus:ring-blue-500 dark:bg-gray-700"
          />
          <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
            {tx('products.manageStock')}
          </span>
        </label>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {tx('products.enableStockManagementAtProduct')}
        </p>
      </div>

      {formData.manage_stock && (
        <div>
          <label
            htmlFor="stock-quantity"
            className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
          >
            {tx('products.stockQuantity')}
          </label>
          <input
            id="stock-quantity"
            type="number"
            name="stock_quantity"
            value={formData.stock_quantity}
            onChange={onInputChange}
            className="input w-full"
            placeholder="0"
          />
        </div>
      )}

      <div>
        <label
          htmlFor="stock-status"
          className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
        >
          {tx('products.stockStatus')}
        </label>
        <select
          id="stock-status"
          name="stock_status"
          value={formData.stock_status}
          onChange={onInputChange}
          className="input w-full"
        >
          <option value="instock">{tx('products.inStock')}</option>
          <option value="outofstock">{tx('products.outOfStock')}</option>
          <option value="onbackorder">{tx('products.onBackorder')}</option>
        </select>
      </div>
    </div>
  );
}

export default ProductEditInventoryTab;
