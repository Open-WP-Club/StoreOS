import React from 'react';
import Modal from './Modal';
import { X, ChevronRight } from 'lucide-react';
import type {
  WooCommerceProduct,
  StockStatus,
  TaxStatus,
  CatalogVisibility,
  ProductCategory,
} from '../types';
import { tx, enSuffix } from '../utils/i18n';

type PriceAction = 'set' | 'increase' | 'decrease';
type PriceType = 'fixed' | 'percent';

interface EditFields {
  // Price fields
  changePrice: boolean;
  priceAction: PriceAction;
  priceValue: string;
  priceType: PriceType;

  // Sale price fields
  changeSalePrice: boolean;
  salePriceAction: PriceAction;
  salePriceValue: string;
  salePriceType: PriceType;
  saleDateFrom: string;
  saleDateTo: string;

  // Stock fields
  changeStock: boolean;
  stockAction: PriceAction;
  stockValue: string;

  // Stock status
  changeStockStatus: boolean;
  stockStatus: StockStatus;

  // Stock management
  changeManageStock: boolean;
  manageStock: boolean;

  // Tax status
  changeTaxStatus: boolean;
  taxStatus: TaxStatus;

  // Catalog visibility
  changeCatalogVisibility: boolean;
  catalogVisibility: CatalogVisibility;

  // Shipping class
  changeShippingClass: boolean;
  shippingClass: string;

  // Featured
  changeFeatured: boolean;
  featured: boolean;

  // Categories
  changeCategories: boolean;
  categories: string;

  // Tags
  changeTags: boolean;
  tags: string;
}

interface BulkEditFormProps {
  editFields: EditFields;
  onFieldToggle: (field: keyof EditFields) => void;
  onFieldChange: <K extends keyof EditFields>(field: K, value: EditFields[K]) => void;
  filterByCategory: boolean;
  selectedCategoryId: number | '';
  availableCategories: ProductCategory[];
  effectiveProducts: WooCommerceProduct[];
  selectedProducts: WooCommerceProduct[];
  allProducts?: WooCommerceProduct[];
  onCategoryIdChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  onSetFilterByCategory: (value: boolean) => void;
  onClose: () => void;
  onPreview: () => void;
}

const INPUT_CLS = 'input';
const INPUT_DISABLED_CLS = `${INPUT_CLS} disabled:bg-gray-100 dark:disabled:bg-gray-600`;

const BulkEditForm: React.FC<BulkEditFormProps> = ({
  editFields,
  onFieldToggle,
  onFieldChange,
  filterByCategory,
  selectedCategoryId,
  availableCategories,
  effectiveProducts,
  selectedProducts,
  allProducts,
  onCategoryIdChange,
  onSetFilterByCategory,
  onClose,
  onPreview,
}) => {
  return (
    <Modal
      onClose={onClose}
      className="modal-panel mx-4 w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col"
    >
      {/* Header */}
      <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-700">
        <h2 className="modal-title">{tx('products.bulkEditProducts')}</h2>
        <button onClick={onClose} className="btn-icon" aria-label={tx('products.closeModal')}>
          <X className="w-6 h-6" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {/* Instructions */}
        <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
          <p className="text-sm text-blue-900 dark:text-blue-300">
            <strong>{tx('products.instructions')}</strong>
            {tx('products.checkTheFieldsYouWant')}
          </p>
        </div>

        {/* ── Category Filter Section ─────────────────────────────────────── */}
        <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-3">
            {tx('products.scope')}
          </h3>

          <div className="flex items-center gap-3 mb-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="scope"
                checked={!filterByCategory}
                onChange={() => onSetFilterByCategory(false)}
                className="w-4 h-4 text-blue-600"
              />
              <span className="text-sm text-gray-700 dark:text-gray-300">
                {tx('products.selectedProducts', selectedProducts.length)}
              </span>
            </label>
            {allProducts && availableCategories.length > 0 && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="scope"
                  checked={filterByCategory}
                  onChange={() => onSetFilterByCategory(true)}
                  className="w-4 h-4 text-blue-600"
                />
                <span className="text-sm text-gray-700 dark:text-gray-300">
                  {tx('products.allProductsInCategory')}
                </span>
              </label>
            )}
          </div>

          {filterByCategory && (
            <div className="flex items-center gap-3 ml-6">
              <select
                value={selectedCategoryId}
                onChange={onCategoryIdChange}
                className={INPUT_CLS}
              >
                <option value="">{tx('products.chooseCategory')}</option>
                {availableCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
              {selectedCategoryId !== '' && (
                <span className="text-sm text-gray-500 dark:text-gray-400">
                  {tx('products.products', effectiveProducts.length)}
                </span>
              )}
            </div>
          )}
        </div>

        {/* ── Price Section ───────────────────────────────────────────────── */}
        <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            {tx('products.pricing')}
          </h3>

          {/* Regular Price */}
          <div className="mb-4">
            <div className="flex items-center mb-2">
              <input
                type="checkbox"
                id="changePrice"
                checked={editFields.changePrice}
                onChange={() => onFieldToggle('changePrice')}
                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
              />
              <label
                htmlFor="changePrice"
                className="ml-2 text-sm font-medium text-gray-700 dark:text-gray-300"
              >
                {tx('products.regularPrice')}
              </label>
            </div>
            {editFields.changePrice && (
              <div className="ml-6 grid grid-cols-3 gap-2">
                <select
                  value={editFields.priceAction}
                  onChange={(e) => onFieldChange('priceAction', e.target.value as PriceAction)}
                  className={INPUT_CLS}
                >
                  <option value="set">{tx('products.setTo')}</option>
                  <option value="increase">{tx('products.increaseBy')}</option>
                  <option value="decrease">{tx('products.decreaseBy')}</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  value={editFields.priceValue}
                  onChange={(e) => onFieldChange('priceValue', e.target.value)}
                  placeholder={tx('products.value')}
                  className={INPUT_CLS}
                />
                <select
                  value={editFields.priceType}
                  onChange={(e) => onFieldChange('priceType', e.target.value as PriceType)}
                  disabled={editFields.priceAction === 'set'}
                  className={INPUT_DISABLED_CLS}
                >
                  <option value="fixed">{tx('products.fixedAmount')}</option>
                  <option value="percent">{tx('products.percentage')}</option>
                </select>
              </div>
            )}
          </div>

          {/* Sale Price */}
          <div>
            <div className="flex items-center mb-2">
              <input
                type="checkbox"
                id="changeSalePrice"
                checked={editFields.changeSalePrice}
                onChange={() => onFieldToggle('changeSalePrice')}
                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
              />
              <label
                htmlFor="changeSalePrice"
                className="ml-2 text-sm font-medium text-gray-700 dark:text-gray-300"
              >
                {tx('products.salePrice')}
              </label>
            </div>
            {editFields.changeSalePrice && (
              <div className="ml-6 space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={editFields.salePriceAction}
                    onChange={(e) =>
                      onFieldChange('salePriceAction', e.target.value as PriceAction)
                    }
                    className={INPUT_CLS}
                  >
                    <option value="set">{tx('products.setTo')}</option>
                    <option value="increase">{tx('products.increaseBy')}</option>
                    <option value="decrease">{tx('products.decreaseBy')}</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    value={editFields.salePriceValue}
                    onChange={(e) => onFieldChange('salePriceValue', e.target.value)}
                    placeholder={tx('products.value')}
                    className={INPUT_CLS}
                  />
                  <select
                    value={editFields.salePriceType}
                    onChange={(e) => onFieldChange('salePriceType', e.target.value as PriceType)}
                    disabled={editFields.salePriceAction === 'set'}
                    className={INPUT_DISABLED_CLS}
                  >
                    <option value="fixed">{tx('products.fixedAmount')}</option>
                    <option value="percent">{tx('products.percentage')}</option>
                  </select>
                </div>

                {/* Sale date range */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="bulk-sale-date-from"
                      className="block text-xs text-gray-500 dark:text-gray-400 mb-1"
                    >
                      {tx('products.saleStartDateOptional')}
                    </label>
                    <input
                      id="bulk-sale-date-from"
                      type="date"
                      value={editFields.saleDateFrom}
                      onChange={(e) => onFieldChange('saleDateFrom', e.target.value)}
                      className={INPUT_CLS + ' w-full'}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="bulk-sale-date-to"
                      className="block text-xs text-gray-500 dark:text-gray-400 mb-1"
                    >
                      {tx('products.saleEndDateOptional')}
                    </label>
                    <input
                      id="bulk-sale-date-to"
                      type="date"
                      value={editFields.saleDateTo}
                      min={editFields.saleDateFrom || undefined}
                      onChange={(e) => onFieldChange('saleDateTo', e.target.value)}
                      className={INPUT_CLS + ' w-full'}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ── Stock Section ───────────────────────────────────────────────── */}
        <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            {tx('common.inventory')}
          </h3>

          {/* Stock Quantity */}
          <div className="mb-4">
            <div className="flex items-center mb-2">
              <input
                type="checkbox"
                id="changeStock"
                checked={editFields.changeStock}
                onChange={() => onFieldToggle('changeStock')}
                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
              />
              <label
                htmlFor="changeStock"
                className="ml-2 text-sm font-medium text-gray-700 dark:text-gray-300"
              >
                {tx('products.stockQuantity')}
              </label>
            </div>
            {editFields.changeStock && (
              <div className="ml-6 grid grid-cols-2 gap-2">
                <select
                  value={editFields.stockAction}
                  onChange={(e) => onFieldChange('stockAction', e.target.value as PriceAction)}
                  className={INPUT_CLS}
                >
                  <option value="set">{tx('products.setTo')}</option>
                  <option value="increase">{tx('products.increaseBy')}</option>
                  <option value="decrease">{tx('products.decreaseBy')}</option>
                </select>
                <input
                  type="number"
                  value={editFields.stockValue}
                  onChange={(e) => onFieldChange('stockValue', e.target.value)}
                  placeholder={tx('products.quantity2')}
                  className={INPUT_CLS}
                />
              </div>
            )}
          </div>

          {/* Stock Status */}
          <div className="mb-4">
            <div className="flex items-center mb-2">
              <input
                type="checkbox"
                id="changeStockStatus"
                checked={editFields.changeStockStatus}
                onChange={() => onFieldToggle('changeStockStatus')}
                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
              />
              <label
                htmlFor="changeStockStatus"
                className="ml-2 text-sm font-medium text-gray-700 dark:text-gray-300"
              >
                {tx('products.stockStatus')}
              </label>
            </div>
            {editFields.changeStockStatus && (
              <div className="ml-6">
                <select
                  value={editFields.stockStatus}
                  onChange={(e) => onFieldChange('stockStatus', e.target.value as StockStatus)}
                  className={`w-full ${INPUT_CLS}`}
                >
                  <option value="instock">{tx('status.instock')}</option>
                  <option value="outofstock">{tx('status.outofstock')}</option>
                  <option value="onbackorder">{tx('status.onbackorder')}</option>
                </select>
              </div>
            )}
          </div>

          {/* Manage Stock */}
          <div>
            <div className="flex items-center mb-2">
              <input
                type="checkbox"
                id="changeManageStock"
                checked={editFields.changeManageStock}
                onChange={() => onFieldToggle('changeManageStock')}
                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
              />
              <label
                htmlFor="changeManageStock"
                className="ml-2 text-sm font-medium text-gray-700 dark:text-gray-300"
              >
                {tx('products.enableStockManagement')}
              </label>
            </div>
            {editFields.changeManageStock && (
              <div className="ml-6">
                <select
                  value={String(editFields.manageStock)}
                  onChange={(e) => onFieldChange('manageStock', e.target.value === 'true')}
                  className={`w-full ${INPUT_CLS}`}
                >
                  <option value="true">{tx('products.yes')}</option>
                  <option value="false">{tx('products.no')}</option>
                </select>
              </div>
            )}
          </div>
        </div>

        {/* ── Product Data Section ────────────────────────────────────────── */}
        <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            {tx('products.productData')}
          </h3>

          {/* Tax Status */}
          <div className="mb-4">
            <div className="flex items-center mb-2">
              <input
                type="checkbox"
                id="changeTaxStatus"
                checked={editFields.changeTaxStatus}
                onChange={() => onFieldToggle('changeTaxStatus')}
                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
              />
              <label
                htmlFor="changeTaxStatus"
                className="ml-2 text-sm font-medium text-gray-700 dark:text-gray-300"
              >
                {tx('products.taxStatus')}
              </label>
            </div>
            {editFields.changeTaxStatus && (
              <div className="ml-6">
                <select
                  value={editFields.taxStatus}
                  onChange={(e) => onFieldChange('taxStatus', e.target.value as TaxStatus)}
                  className={`w-full ${INPUT_CLS}`}
                >
                  <option value="taxable">{tx('products.taxable')}</option>
                  <option value="shipping">{tx('products.shippingOnly')}</option>
                  <option value="none">{tx('products.none')}</option>
                </select>
              </div>
            )}
          </div>

          {/* Catalog Visibility */}
          <div className="mb-4">
            <div className="flex items-center mb-2">
              <input
                type="checkbox"
                id="changeCatalogVisibility"
                checked={editFields.changeCatalogVisibility}
                onChange={() => onFieldToggle('changeCatalogVisibility')}
                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
              />
              <label
                htmlFor="changeCatalogVisibility"
                className="ml-2 text-sm font-medium text-gray-700 dark:text-gray-300"
              >
                {tx('products.catalogVisibility')}
              </label>
            </div>
            {editFields.changeCatalogVisibility && (
              <div className="ml-6">
                <select
                  value={editFields.catalogVisibility}
                  onChange={(e) =>
                    onFieldChange('catalogVisibility', e.target.value as CatalogVisibility)
                  }
                  className={`w-full ${INPUT_CLS}`}
                >
                  <option value="visible">{tx('products.shopAndSearchResults')}</option>
                  <option value="catalog">{tx('products.shopOnly')}</option>
                  <option value="search">{tx('products.searchResultsOnly')}</option>
                  <option value="hidden">{tx('products.hidden')}</option>
                </select>
              </div>
            )}
          </div>

          {/* Featured */}
          <div>
            <div className="flex items-center mb-2">
              <input
                type="checkbox"
                id="changeFeatured"
                checked={editFields.changeFeatured}
                onChange={() => onFieldToggle('changeFeatured')}
                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
              />
              <label
                htmlFor="changeFeatured"
                className="ml-2 text-sm font-medium text-gray-700 dark:text-gray-300"
              >
                {tx('products.featuredProduct')}
              </label>
            </div>
            {editFields.changeFeatured && (
              <div className="ml-6">
                <select
                  value={String(editFields.featured)}
                  onChange={(e) => onFieldChange('featured', e.target.value === 'true')}
                  className={`w-full ${INPUT_CLS}`}
                >
                  <option value="true">{tx('products.yes')}</option>
                  <option value="false">{tx('products.no')}</option>
                </select>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between p-6 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50">
        <span className="text-sm text-gray-500 dark:text-gray-400">
          {tx('products.product', effectiveProducts.length)}
          {effectiveProducts.length !== 1 ? enSuffix('s') : ''}
          {tx('products.willBeUpdated')}
        </span>
        <div className="flex items-center gap-3">
          <button onClick={onClose} className="btn btn-secondary">
            {tx('orders.cancel')}
          </button>
          <button
            onClick={onPreview}
            disabled={effectiveProducts.length === 0}
            className="btn btn-primary"
          >
            {tx('products.previewChanges')}
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default BulkEditForm;
