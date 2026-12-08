import { ChangeEvent, ReactElement, RefObject } from 'react';
import { Code, Eye } from 'lucide-react';
import VisualEditor from './VisualEditor';
import type { ProductFormData, EditorMode } from '../hooks/useProductEditForm';
import { tx } from '../utils/i18n';

interface ProductEditGeneralTabProps {
  formData: ProductFormData;
  descriptionMode: EditorMode;
  shortDescriptionMode: EditorMode;
  descriptionRef: RefObject<HTMLDivElement | null>;
  shortDescriptionRef: RefObject<HTMLDivElement | null>;
  onInputChange: (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => void;
  onVisualEditorBlur: (field: 'description' | 'short_description') => void;
  onModeSwitch: (field: 'description' | 'short_description', newMode: EditorMode) => void;
}

/**
 * General tab: product name, descriptions (visual/code editors), pricing, featured toggle.
 */
export function ProductEditGeneralTab({
  formData,
  descriptionMode,
  shortDescriptionMode,
  descriptionRef,
  shortDescriptionRef,
  onInputChange,
  onVisualEditorBlur,
  onModeSwitch,
}: ProductEditGeneralTabProps): ReactElement {
  return (
    <div className="space-y-6">
      <div>
        <label
          htmlFor="product-name"
          className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
        >
          {tx('products.productName')}
        </label>
        <input
          id="product-name"
          type="text"
          name="name"
          value={formData.name}
          onChange={onInputChange}
          className="input w-full"
          placeholder={tx('products.enterProductName')}
        />
      </div>

      {/* Description Editor */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <label
            htmlFor="product-description"
            className="block text-sm font-medium text-gray-700 dark:text-gray-300"
          >
            {tx('products.description')}
          </label>
          <div className="segmented">
            <button
              type="button"
              onClick={() => onModeSwitch('description', 'visual')}
              className={`segment ${descriptionMode === 'visual' ? 'segment-active' : ''}`}
            >
              <Eye className="w-3 h-3" />
              {tx('products.visual')}
            </button>
            <button
              type="button"
              onClick={() => onModeSwitch('description', 'code')}
              className={`segment ${descriptionMode === 'code' ? 'segment-active' : ''}`}
            >
              <Code className="w-3 h-3" />
              {tx('products.code')}
            </button>
          </div>
        </div>
        {descriptionMode === 'visual' ? (
          <VisualEditor
            editorRef={descriptionRef}
            content={formData.description}
            onBlur={() => onVisualEditorBlur('description')}
            minHeight="200px"
          />
        ) : (
          <textarea
            id="product-description"
            name="description"
            value={formData.description}
            onChange={onInputChange}
            rows={8}
            className="input w-full font-mono"
            placeholder={tx('products.enterProductDescriptionHtml')}
          />
        )}
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          {descriptionMode === 'visual'
            ? tx('products.clickToEditFormattingIs')
            : tx('products.editRawHtmlCode')}
        </p>
      </div>

      {/* Short Description Editor */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <label
            htmlFor="product-short-desc"
            className="block text-sm font-medium text-gray-700 dark:text-gray-300"
          >
            {tx('products.shortDescription')}
          </label>
          <div className="segmented">
            <button
              type="button"
              onClick={() => onModeSwitch('short_description', 'visual')}
              className={`segment ${shortDescriptionMode === 'visual' ? 'segment-active' : ''}`}
            >
              <Eye className="w-3 h-3" />
              {tx('products.visual')}
            </button>
            <button
              type="button"
              onClick={() => onModeSwitch('short_description', 'code')}
              className={`segment ${shortDescriptionMode === 'code' ? 'segment-active' : ''}`}
            >
              <Code className="w-3 h-3" />
              {tx('products.code')}
            </button>
          </div>
        </div>
        {shortDescriptionMode === 'visual' ? (
          <VisualEditor
            editorRef={shortDescriptionRef}
            content={formData.short_description}
            onBlur={() => onVisualEditorBlur('short_description')}
            minHeight="100px"
          />
        ) : (
          <textarea
            id="product-short-desc"
            name="short_description"
            value={formData.short_description}
            onChange={onInputChange}
            rows={4}
            className="input w-full font-mono"
            placeholder={tx('products.enterShortDescriptionHtml')}
          />
        )}
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          {shortDescriptionMode === 'visual'
            ? tx('products.briefExcerptShownInProduct')
            : tx('products.editRawHtmlCode')}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div>
          <label
            htmlFor="regular-price"
            className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
          >
            {tx('products.regularPrice2')}
          </label>
          <input
            id="regular-price"
            type="number"
            name="regular_price"
            value={formData.regular_price}
            onChange={onInputChange}
            step="0.01"
            className="input w-full"
            placeholder="0.00"
          />
        </div>

        <div>
          <label
            htmlFor="sale-price"
            className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
          >
            {tx('products.salePrice2')}
          </label>
          <input
            id="sale-price"
            type="number"
            name="sale_price"
            value={formData.sale_price}
            onChange={onInputChange}
            step="0.01"
            className="input w-full"
            placeholder="0.00"
          />
        </div>
      </div>

      <div>
        <label
          htmlFor="cost-price"
          className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
        >
          {tx('products.costPrice')}
        </label>
        <input
          id="cost-price"
          type="number"
          name="cost"
          min="0"
          value={formData.cost}
          onChange={onInputChange}
          step="0.01"
          className="input w-full"
          placeholder="0.00"
        />
        {Number(formData.cost) > 0 && Number(formData.regular_price) > 0 && (
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            {tx(
              'products.marginAtPrivateStoredIn',
              (
                ((Number(formData.sale_price || formData.regular_price) - Number(formData.cost)) /
                  Number(formData.sale_price || formData.regular_price)) *
                100
              ).toFixed(1)
            )}
          </p>
        )}
      </div>

      <div className="flex items-center space-x-4">
        <label htmlFor="featured-product" className="flex items-center space-x-2">
          <input
            id="featured-product"
            type="checkbox"
            name="featured"
            checked={formData.featured}
            onChange={onInputChange}
            className="rounded-lg border-gray-300 dark:border-gray-600 text-blue-600 focus:ring-blue-500 dark:bg-gray-700"
          />
          <span className="text-sm text-gray-700 dark:text-gray-300">
            {tx('products.featuredProduct2')}
          </span>
        </label>
      </div>
    </div>
  );
}

export default ProductEditGeneralTab;
