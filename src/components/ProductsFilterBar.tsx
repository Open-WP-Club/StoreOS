import React, { ChangeEvent, ReactElement } from 'react';
import { RefreshCw, Filter, X, Trash2, Edit, Copy, Tag } from 'lucide-react';
import FilterPresetManager from './FilterPresetManager';
import ExportMenu from './ExportMenu';
import { ColumnsMenu } from './ListViewControls';
import { PRODUCT_COLUMNS } from '../utils/listView';
import type { FilterPreset, SortState } from '../types';
import type { ProductFilters } from '../hooks/useProductFilters';
import { tx, enSuffix, statusLabel } from '../utils/i18n';

interface ProductsFilterBarProps {
  searchTerm: string;
  onSearchTermChange: (term: string) => void;
  onSearchParamsUpdate: (value: string) => void;
  filters: ProductFilters;
  onFiltersChange: (filters: ProductFilters) => void;
  showAdvancedFilters: boolean;
  onToggleAdvancedFilters: () => void;
  hasActiveFilters: boolean;
  filteredProductsCount: number;
  totalProductsCount: number;
  onClearAllFilters: () => void;
  onApplyPreset: (presetFilters: Record<string, unknown>, preset: FilterPreset) => void;
  pageSize?: number;
  sort?: SortState | null;
  hiddenColumns?: string[];
  onHiddenColumnsChange?: (cols: string[]) => void;
  onExportCSV: () => void;
  onExportPDF: () => void;
  onImport?: () => void;
  onRefresh: () => void;
  isLoading: boolean;
  selectedProductIds: number[];
  onBulkEdit: () => void;
  onBulkDelete: () => void;
  onCopyToStore?: () => void;
  onPrintLabels?: () => void;
  onClearSelection: () => void;
  showToast: (message: string, type: 'success' | 'error' | 'info') => void;
}

/**
 * Search bar, advanced filters, bulk action toolbar, and export controls.
 */
export function ProductsFilterBar({
  searchTerm,
  onSearchTermChange,
  onSearchParamsUpdate,
  filters,
  onFiltersChange,
  showAdvancedFilters,
  onToggleAdvancedFilters,
  hasActiveFilters,
  filteredProductsCount,
  totalProductsCount,
  onClearAllFilters,
  onApplyPreset,
  pageSize,
  sort,
  hiddenColumns = [],
  onHiddenColumnsChange,
  onExportCSV,
  onExportPDF,
  onImport,
  onRefresh,
  isLoading,
  selectedProductIds,
  onBulkEdit,
  onBulkDelete,
  onCopyToStore,
  onPrintLabels,
  onClearSelection,
  showToast,
}: ProductsFilterBarProps): ReactElement {
  return (
    <div className="card p-4 mb-6 transition-colors">
      <div className="flex flex-col gap-4">
        {/* Search Bar and Actions */}
        <div className="toolbar">
          <div className="toolbar-search">
            <input
              type="text"
              placeholder={tx('products.searchByProductNameSku')}
              value={searchTerm}
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                const value = e.target.value;
                onSearchTermChange(value);
                onSearchParamsUpdate(value);
              }}
              className="input w-full"
            />
          </div>
          <button
            onClick={onToggleAdvancedFilters}
            className={`btn ${hasActiveFilters ? 'btn-primary' : 'btn-secondary'}`}
            title={tx('orders.toggleAdvancedFilters')}
          >
            <Filter className="w-4 h-4" />
            {tx('orders.filters')}
            {hasActiveFilters && (
              <span className="bg-blue-500 text-white px-1.5 py-0.5 rounded-full text-xs">
                {tx('status.active')}
              </span>
            )}
          </button>
          <FilterPresetManager
            type="products"
            currentFilters={filters as unknown as Record<string, unknown>}
            currentSearch={searchTerm}
            currentPageSize={pageSize}
            currentSort={sort}
            currentHiddenColumns={hiddenColumns}
            onApplyPreset={onApplyPreset}
            onSaveSuccess={(preset: FilterPreset) =>
              showToast(tx('orders.presetSaved', preset.name), 'success')
            }
          />
          {onHiddenColumnsChange && (
            <ColumnsMenu
              columns={PRODUCT_COLUMNS}
              hidden={hiddenColumns}
              onChange={onHiddenColumnsChange}
            />
          )}
          <ExportMenu onExportCSV={onExportCSV} onExportPDF={onExportPDF} onImport={onImport} />
          <button
            onClick={onRefresh}
            className="btn btn-secondary"
            title={tx('products.refreshProducts')}
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            {tx('orders.refresh')}
          </button>
        </div>

        {/* Advanced Filters */}
        {showAdvancedFilters && (
          <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4 space-y-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                {tx('orders.advancedFilters')}
              </h3>
              {(hasActiveFilters || searchTerm) && (
                <button
                  onClick={onClearAllFilters}
                  className="btn-link text-sm text-red-600 dark:text-red-400"
                >
                  <X className="w-4 h-4" />
                  {tx('orders.clearAll')}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="stock-status-filter"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                >
                  {tx('products.stockStatus')}
                </label>
                <select
                  id="stock-status-filter"
                  value={filters.stockStatus}
                  onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                    onFiltersChange({ ...filters, stockStatus: e.target.value })
                  }
                  className="input w-full"
                >
                  <option value="all">{tx('products.allStockStatus')}</option>
                  <option value="instock">{tx('products.inStock')}</option>
                  <option value="outofstock">{tx('products.outOfStock')}</option>
                  <option value="onbackorder">{tx('products.onBackorder')}</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="product-status-filter"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                >
                  {tx('products.productStatus')}
                </label>
                <select
                  id="product-status-filter"
                  value={filters.status}
                  onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                    onFiltersChange({ ...filters, status: e.target.value })
                  }
                  className="input w-full"
                >
                  <option value="all">{tx('orders.allStatus')}</option>
                  <option value="publish">{tx('status.publish')}</option>
                  <option value="draft">{tx('status.draft')}</option>
                  <option value="pending">{statusLabel('pending')}</option>
                  <option value="private">{tx('status.private')}</option>
                </select>
              </div>

              <div>
                <span className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  {tx('products.priceRange')}
                </span>
                <div className="flex gap-2">
                  <input
                    id="price-min"
                    type="number"
                    placeholder={tx('orders.min')}
                    aria-label={tx('products.minimumPrice')}
                    value={filters.priceMin}
                    onChange={(e: ChangeEvent<HTMLInputElement>) =>
                      onFiltersChange({ ...filters, priceMin: e.target.value })
                    }
                    className="input w-1/2"
                  />
                  <input
                    id="price-max"
                    type="number"
                    placeholder={tx('orders.max')}
                    aria-label={tx('products.maximumPrice')}
                    value={filters.priceMax}
                    onChange={(e: ChangeEvent<HTMLInputElement>) =>
                      onFiltersChange({ ...filters, priceMax: e.target.value })
                    }
                    className="input w-1/2"
                  />
                </div>
              </div>

              <div>
                <span className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  {tx('products.stockQuantity')}
                </span>
                <div className="flex gap-2">
                  <input
                    id="stock-min"
                    type="number"
                    placeholder={tx('orders.min')}
                    aria-label={tx('products.minimumStockQuantity')}
                    value={filters.stockMin}
                    onChange={(e: ChangeEvent<HTMLInputElement>) =>
                      onFiltersChange({ ...filters, stockMin: e.target.value })
                    }
                    className="input w-1/2"
                  />
                  <input
                    id="stock-max"
                    type="number"
                    placeholder={tx('orders.max')}
                    aria-label={tx('products.maximumStockQuantity')}
                    value={filters.stockMax}
                    onChange={(e: ChangeEvent<HTMLInputElement>) =>
                      onFiltersChange({ ...filters, stockMax: e.target.value })
                    }
                    className="input w-1/2"
                  />
                </div>
              </div>
            </div>

            <div className="text-sm text-gray-600 dark:text-gray-400">
              {tx('orders.showing')}
              <span className="font-semibold text-gray-900 dark:text-white">
                {filteredProductsCount}
              </span>
              {tx('products.of')}
              <span className="font-semibold text-gray-900 dark:text-white">
                {totalProductsCount}
              </span>
              {tx('products.products2')}
            </div>
          </div>
        )}
      </div>

      {/* Bulk Actions Toolbar */}
      {selectedProductIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg">
          <span className="text-sm font-medium text-blue-900 dark:text-blue-200">
            {tx('products.product', selectedProductIds.length)}
            {selectedProductIds.length !== 1 ? enSuffix('s') : ''}
            {tx('misc.selected')}
          </span>
          <div className="flex flex-wrap gap-2">
            <button onClick={onBulkEdit} className="btn btn-sm btn-primary">
              <Edit className="w-4 h-4" />
              {tx('products.bulkEdit')}
            </button>
            {onCopyToStore && (
              <button onClick={onCopyToStore} className="btn btn-secondary btn-sm">
                <Copy className="w-4 h-4" />
                {tx('products.copyToStore')}
              </button>
            )}
            {onPrintLabels && (
              <button onClick={onPrintLabels} className="btn btn-secondary btn-sm">
                <Tag className="w-4 h-4" />
                {tx('orders.printLabels')}
              </button>
            )}
            <button onClick={onBulkDelete} className="btn btn-sm btn-danger">
              <Trash2 className="w-4 h-4" />
              {tx('products.deleteSelected')}
            </button>
            <button onClick={onClearSelection} className="btn btn-sm btn-secondary">
              {tx('products.clearSelection')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default ProductsFilterBar;
