import { ChangeEvent, ReactElement } from 'react';
import type { ProductFormData } from '../hooks/useProductEditForm';
import { tx } from '../utils/i18n';

interface ProductEditShippingTabProps {
  formData: ProductFormData;
  onInputChange: (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => void;
}

/**
 * Shipping tab: weight, dimensions, shipping class, virtual/downloadable toggles.
 */
export function ProductEditShippingTab({
  formData,
  onInputChange,
}: ProductEditShippingTabProps): ReactElement {
  return (
    <div className="space-y-6">
      <div>
        <label
          htmlFor="product-weight"
          className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
        >
          {tx('products.weightKg')}
        </label>
        <input
          id="product-weight"
          type="text"
          name="weight"
          value={formData.weight}
          onChange={onInputChange}
          className="input w-full"
          placeholder="0"
        />
      </div>

      <div>
        <span className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-4">
          {tx('products.dimensionsCm')}
        </span>
        <div className="grid grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="product-length"
              className="block text-xs text-gray-600 dark:text-gray-400 mb-1"
            >
              {tx('products.length')}
            </label>
            <input
              id="product-length"
              type="text"
              name="length"
              value={formData.length}
              onChange={onInputChange}
              className="input w-full"
              placeholder="0"
            />
          </div>
          <div>
            <label
              htmlFor="product-width"
              className="block text-xs text-gray-600 dark:text-gray-400 mb-1"
            >
              {tx('products.width')}
            </label>
            <input
              id="product-width"
              type="text"
              name="width"
              value={formData.width}
              onChange={onInputChange}
              className="input w-full"
              placeholder="0"
            />
          </div>
          <div>
            <label
              htmlFor="product-height"
              className="block text-xs text-gray-600 dark:text-gray-400 mb-1"
            >
              {tx('products.height')}
            </label>
            <input
              id="product-height"
              type="text"
              name="height"
              value={formData.height}
              onChange={onInputChange}
              className="input w-full"
              placeholder="0"
            />
          </div>
        </div>
      </div>

      <div>
        <label
          htmlFor="shipping-class"
          className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
        >
          {tx('products.shippingClass')}
        </label>
        <input
          id="shipping-class"
          type="text"
          name="shipping_class"
          value={formData.shipping_class}
          onChange={onInputChange}
          className="input w-full"
          placeholder={tx('products.shippingClassSlug')}
        />
      </div>

      <div className="flex items-center space-x-6">
        <label htmlFor="virtual-product" className="flex items-center space-x-2">
          <input
            id="virtual-product"
            type="checkbox"
            name="virtual"
            checked={formData.virtual}
            onChange={onInputChange}
            className="rounded-lg border-gray-300 dark:border-gray-600 text-blue-600 focus:ring-blue-500 dark:bg-gray-700"
          />
          <span className="text-sm text-gray-700 dark:text-gray-300">
            {tx('products.virtualProduct')}
          </span>
        </label>
        <label htmlFor="downloadable-product" className="flex items-center space-x-2">
          <input
            id="downloadable-product"
            type="checkbox"
            name="downloadable"
            checked={formData.downloadable}
            onChange={onInputChange}
            className="rounded-lg border-gray-300 dark:border-gray-600 text-blue-600 focus:ring-blue-500 dark:bg-gray-700"
          />
          <span className="text-sm text-gray-700 dark:text-gray-300">
            {tx('products.downloadableProduct')}
          </span>
        </label>
      </div>
    </div>
  );
}

export default ProductEditShippingTab;
