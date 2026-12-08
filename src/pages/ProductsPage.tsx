import { isLowButInStock, isOutOfStock } from '../utils/stock';
import React, { useCallback, ChangeEvent, KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import DOMPurify from 'dompurify';
import { useStoreConfig, useCache, useSettings } from '../stores';
import { formatPrice } from '../utils/currency';
import MarginCell from '../components/MarginCell';
import { useMarginTax } from '../hooks/useMarginTax';
import Pagination from '../components/Pagination';
import LabelPrintModal from '../components/LabelPrintModal';
import BulkEditModal from '../components/BulkEditModal';
import CopyToStoreModal from '../components/CopyToStoreModal';
import ImportModal from '../components/ImportModal';
import ToastContainer from '../components/ToastContainer';
import LoadingIndicator from '../components/LoadingIndicator';
import ListStatus from '../components/ListStatus';
import ProductsFilterBar from '../components/ProductsFilterBar';
import StatCard from '../components/StatCard';
import PageHeader from '../components/PageHeader';
import EmptyState from '../components/EmptyState';
import { useToast } from '../hooks/useToast';
import { useProgressiveLoading } from '../hooks/useProgressiveLoading';
import { useProductFilters } from '../hooks/useProductFilters';
import { useProductActions } from '../hooks/useProductActions';
import { useProductExport } from '../hooks/useProductExport';
import { Trash2, Edit, Copy, ImageOff, AlertTriangle } from 'lucide-react';
import type { Product, StockStatus, BatchProductUpdate } from '../types';
import Modal from '../components/Modal';
import { SortableTh } from '../components/ListViewControls';
import { useVirtualRows } from '../hooks/useVirtualRows';
import PendingBadge from '../components/PendingBadge';
import { usePlaceholders } from '../utils/offlinePlaceholders';
import { EMPTY_PRODUCTS } from '../constants';
import { tx } from '../utils/i18n';

function ProductsPage(): React.ReactElement {
  const refreshProducts = useSettings((state) => state.refreshProducts);
  const lowStockThreshold = useSettings((state) => state.lowStockThreshold);
  const productsFromCache = useCache((state) => state.cache.products?.data || EMPTY_PRODUCTS);
  const currentStore = useStoreConfig((state) => state.getCurrentStore());
  const { toasts, showToast, removeToast } = useToast();

  const setCachedData = useCache((state) => state.setCachedData);
  const placeholders = usePlaceholders('product', currentStore?.id);
  const products = React.useMemo(
    () => (placeholders.length ? [...placeholders, ...productsFromCache] : productsFromCache),
    [placeholders, productsFromCache]
  );
  const loading = productsFromCache.length === 0 && !currentStore;
  const loadError = useSettings((state) => state.loadErrors.products);

  // Provide a setProducts that updates the cache store
  const setProducts = useCallback(
    (updatedProducts: Product[]) => {
      setCachedData('products', updatedProducts, currentStore?.id);
    },
    [setCachedData, currentStore?.id]
  );

  const { loadingState } = useProgressiveLoading();
  const filtersHook = useProductFilters(products);
  const {
    scrollContainer,
    enabled: virtualized,
    rows: visibleRows,
    padTop,
    padBottom,
  } = useVirtualRows(filtersHook.paginatedProducts);
  const actions = useProductActions(showToast);
  const exportHook = useProductExport();
  const { marginOf, marginLabel } = useMarginTax();
  const [importOpen, setImportOpen] = React.useState(false);
  const [copyOpen, setCopyOpen] = React.useState(false);
  const [labelsOpen, setLabelsOpen] = React.useState(false);
  const show = (k: string): boolean => !filtersHook.hiddenColumns.includes(k);

  if (!currentStore) {
    return (
      <EmptyState
        title={tx('orders.noStoreSelected')}
        message={tx('products.pleaseSelectAStoreTo')}
      />
    );
  }

  return (
    <div>
      <LoadingIndicator loadingState={loadingState} />
      <ListStatus
        loading={loading || loadingState.isLoading}
        count={filtersHook.filteredProducts.length}
        noun="products"
      />
      <ToastContainer toasts={toasts} removeToast={removeToast} />

      <PageHeader title={tx('common.products')} subtitle={tx('products.manageYourStoreProducts')} />
      {importOpen && (
        <ImportModal
          products={products}
          onClose={() => setImportOpen(false)}
          onImported={() => refreshProducts?.()}
          showToast={showToast}
        />
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <StatCard label={tx('products.totalProducts')} value={filtersHook.stats.total} />
        <StatCard label={tx('products.inStock')} value={filtersHook.stats.inStock} color="green" />
        <StatCard
          label={tx('products.lowStock')}
          value={filtersHook.stats.lowStock}
          color="yellow"
        />
        <StatCard
          label={tx('products.outOfStock')}
          value={filtersHook.stats.outOfStock}
          color="red"
        />
      </div>

      <ProductsFilterBar
        searchTerm={filtersHook.searchTerm}
        onSearchTermChange={(value) => {
          filtersHook.setSearchTerm(value);
          if (value.trim() !== '') {
            filtersHook.setSearchParams({ search: value });
          } else {
            filtersHook.setSearchParams({});
          }
        }}
        onSearchParamsUpdate={() => {
          /* handled above */
        }}
        filters={filtersHook.filters}
        onFiltersChange={filtersHook.setFilters}
        showAdvancedFilters={filtersHook.showAdvancedFilters}
        onToggleAdvancedFilters={() =>
          filtersHook.setShowAdvancedFilters(!filtersHook.showAdvancedFilters)
        }
        hasActiveFilters={filtersHook.hasActiveFilters}
        filteredProductsCount={filtersHook.filteredProducts.length}
        totalProductsCount={products.length}
        onClearAllFilters={filtersHook.clearAllFilters}
        pageSize={filtersHook.pageSize}
        sort={filtersHook.sort}
        hiddenColumns={filtersHook.hiddenColumns}
        onHiddenColumnsChange={filtersHook.setHiddenColumns}
        onApplyPreset={(presetFilters, preset) =>
          filtersHook.handleApplyPreset(presetFilters, showToast, preset)
        }
        onExportCSV={() => exportHook.handleExportCSV(filtersHook.filteredProducts)}
        onExportPDF={() => exportHook.handleExportPDF(filtersHook.filteredProducts)}
        onImport={() => setImportOpen(true)}
        onRefresh={() => refreshProducts?.()}
        isLoading={loadingState.isLoading}
        selectedProductIds={actions.selectedProductIds}
        onBulkEdit={() => actions.setBulkEditModalOpen(true)}
        onBulkDelete={() => actions.handleBulkDelete(products, setProducts)}
        onCopyToStore={() => setCopyOpen(true)}
        onPrintLabels={() => setLabelsOpen(true)}
        onClearSelection={() => actions.setSelectedProductIds([])}
        showToast={showToast}
      />

      {productsFromCache === EMPTY_PRODUCTS && loadError?.storeId === currentStore.id ? (
        <EmptyState
          icon={AlertTriangle}
          title={tx('products.couldnTLoadProducts')}
          message={loadError.message}
          actionLabel="Retry"
          onAction={() => refreshProducts?.()}
        />
      ) : loading ? (
        <div className="text-center py-12">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
          <p className="mt-4 text-gray-600">{tx('products.loadingProducts')}</p>
        </div>
      ) : (
        <div className="card overflow-hidden transition-colors">
          <div
            ref={scrollContainer}
            className={virtualized ? 'overflow-auto max-h-[70vh]' : 'overflow-x-auto'}
          >
            <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
              <thead
                className={`bg-gray-50 dark:bg-gray-700${virtualized ? ' sticky top-0 z-10' : ''}`}
              >
                <tr>
                  <th scope="col" className="px-3 py-3 text-left w-10">
                    <input
                      type="checkbox"
                      checked={
                        actions.selectedProductIds.length ===
                          filtersHook.paginatedProducts.length &&
                        filtersHook.paginatedProducts.length > 0
                      }
                      onChange={(e) =>
                        actions.handleSelectAll(filtersHook.paginatedProducts, e.target.checked)
                      }
                      className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                    />
                  </th>
                  <SortableTh
                    label={tx('orders.product')}
                    sortKey="name"
                    sort={filtersHook.sort}
                    onSort={filtersHook.setSort}
                  />
                  {show('sku') && (
                    <th
                      scope="col"
                      className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider"
                    >
                      {tx('products.sku')}
                    </th>
                  )}
                  {show('price') && (
                    <SortableTh
                      label={tx('products.price')}
                      sortKey="price"
                      sort={filtersHook.sort}
                      onSort={filtersHook.setSort}
                    />
                  )}
                  {show('margin') && (
                    <SortableTh
                      label={marginLabel}
                      sortKey="margin"
                      sort={filtersHook.sort}
                      onSort={filtersHook.setSort}
                    />
                  )}
                  {show('stockStatus') && (
                    <th
                      scope="col"
                      className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider"
                    >
                      {tx('products.stockStatus')}
                    </th>
                  )}
                  {show('stockQty') && (
                    <SortableTh
                      label={tx('products.stockQty')}
                      sortKey="stock"
                      sort={filtersHook.sort}
                      onSort={filtersHook.setSort}
                      className="w-24"
                    />
                  )}
                  <th
                    scope="col"
                    className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider"
                  >
                    {tx('orders.actions')}
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                {padTop > 0 && (
                  <tr aria-hidden="true" style={{ height: padTop }}>
                    <td colSpan={99} className="p-0" />
                  </tr>
                )}
                {filtersHook.paginatedProducts.length === 0 ? (
                  <tr>
                    <td
                      colSpan={99}
                      className="px-6 py-8 text-center text-gray-500 dark:text-gray-400"
                    >
                      {tx('products.noProductsFound')}
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((product) => {
                    const isLowStock = isLowButInStock(product.stock_quantity, lowStockThreshold);
                    const isOut = isOutOfStock(product);

                    return (
                      <tr
                        key={product.id}
                        className={`hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors ${
                          isOut
                            ? 'bg-red-50 dark:bg-red-900/10'
                            : isLowStock
                              ? 'bg-yellow-50 dark:bg-yellow-900/10'
                              : ''
                        }`}
                      >
                        <td className="px-3 py-4 whitespace-nowrap">
                          <input
                            type="checkbox"
                            checked={actions.selectedProductIds.includes(product.id)}
                            onChange={() => actions.handleSelectProduct(product.id)}
                            className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                          />
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex items-center">
                            {product.images?.length > 0 ? (
                              <div className="w-10 h-10 rounded mr-3 flex-shrink-0">
                                <img
                                  src={product.images[0]?.src}
                                  alt={product.name}
                                  className="w-10 h-10 object-cover rounded"
                                  onError={(e) => {
                                    const target = e.currentTarget;
                                    target.style.display = 'none';
                                    const placeholder =
                                      target.nextElementSibling as HTMLElement | null;
                                    if (placeholder) placeholder.style.display = 'flex';
                                  }}
                                />
                                <div className="w-10 h-10 bg-gray-200 dark:bg-gray-700 rounded items-center justify-center hidden">
                                  <ImageOff className="w-5 h-5 text-gray-400 dark:text-gray-500" />
                                </div>
                              </div>
                            ) : (
                              <div className="w-10 h-10 bg-gray-200 dark:bg-gray-700 rounded mr-3 flex items-center justify-center">
                                <ImageOff className="w-5 h-5 text-gray-400 dark:text-gray-500" />
                              </div>
                            )}
                            <div>
                              <Link
                                to={`/products/${product.id}`}
                                className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:text-blue-900 dark:hover:text-blue-300"
                              >
                                {product.name}
                              </Link>
                              {product._pending && <PendingBadge />}
                            </div>
                          </div>
                        </td>
                        {show('sku') && (
                          <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                            {product.sku || 'N/A'}
                          </td>
                        )}
                        {show('price') && (
                          <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                            {actions.quickEditId === product.id ? (
                              <div className="flex items-center space-x-2">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={actions.quickEditPrice}
                                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                                    actions.setQuickEditPrice(e.target.value)
                                  }
                                  onKeyPress={(e: KeyboardEvent<HTMLInputElement>) => {
                                    if (e.key === 'Enter') {
                                      actions.handleQuickEditPrice(
                                        product.id,
                                        products,
                                        setProducts
                                      );
                                    }
                                  }}
                                  className="input w-24 text-center py-1"
                                  disabled={actions.updating}
                                />
                                <button
                                  onClick={() =>
                                    actions.handleQuickEditPrice(product.id, products, setProducts)
                                  }
                                  className="btn-link text-xs"
                                  disabled={actions.updating}
                                >
                                  {tx('products.save')}
                                </button>
                                <button
                                  onClick={() => {
                                    actions.setQuickEditId(null);
                                    actions.setQuickEditPrice('');
                                  }}
                                  className="btn-link text-xs text-gray-600 dark:text-gray-400"
                                >
                                  {tx('orders.cancel')}
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => {
                                  actions.setQuickEditId(product.id);
                                  actions.setQuickEditPrice(product.regular_price || product.price);
                                }}
                                className="text-left hover:text-blue-600 dark:hover:text-blue-400"
                              >
                                {formatPrice(product.price)}
                              </button>
                            )}
                          </td>
                        )}
                        {show('margin') && (
                          <MarginCell margin={marginOf(product)} className="px-4 py-4" />
                        )}
                        {show('stockStatus') && (
                          <td className="px-4 py-4 whitespace-nowrap">
                            <span
                              className={`px-2 py-1 text-xs font-semibold rounded-full ${
                                product.stock_status === 'instock'
                                  ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400'
                                  : product.stock_status === 'outofstock'
                                    ? 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400'
                                    : 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400'
                              }`}
                            >
                              {product.stock_status}
                            </span>
                          </td>
                        )}
                        {show('stockQty') && (
                          <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                            {product.manage_stock ? (
                              <span
                                className={
                                  isLowStock
                                    ? 'text-yellow-600 dark:text-yellow-400 font-semibold'
                                    : isOut
                                      ? 'text-red-600 dark:text-red-400 font-semibold'
                                      : ''
                                }
                              >
                                {product.stock_quantity}
                              </span>
                            ) : (
                              tx('products.notManaged')
                            )}
                          </td>
                        )}
                        <td className="px-4 py-4 whitespace-nowrap text-sm space-x-2">
                          <Link
                            to={`/products/${product.id}`}
                            className="btn btn-sm btn-secondary text-xs"
                          >
                            <Edit className="w-3 h-3" />
                            {tx('products.edit')}
                          </Link>
                          <button
                            onClick={() => actions.handleDuplicate(product, products, setProducts)}
                            className="btn btn-sm btn-secondary text-xs"
                          >
                            <Copy className="w-3 h-3" />
                            {tx('products.clone')}
                          </button>
                          <button
                            onClick={() => actions.handleDelete(product.id, products, setProducts)}
                            className="btn btn-sm btn-secondary text-red-600 dark:text-red-400 text-xs"
                          >
                            <Trash2 className="w-3 h-3" />
                            {tx('orders.delete')}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
                {padBottom > 0 && (
                  <tr aria-hidden="true" style={{ height: padBottom }}>
                    <td colSpan={99} className="p-0" />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {filtersHook.filteredProducts.length > 0 && (
            <Pagination
              currentPage={filtersHook.currentPage}
              totalItems={filtersHook.filteredProducts.length}
              pageSize={filtersHook.pageSize}
              onPageChange={filtersHook.handlePageChange}
              onPageSizeChange={filtersHook.handlePageSizeChange}
            />
          )}
        </div>
      )}

      {/* Product Details/Edit Modal */}
      {actions.selectedProduct && (
        <Modal
          onClose={() => {
            actions.setSelectedProduct(null);
            actions.setEditMode(false);
          }}
          aria-label={actions.editMode ? tx('products.editProduct') : tx('products.productDetails')}
          className="modal-panel max-w-3xl w-full mx-4 max-h-[90vh] overflow-y-auto"
        >
          <div className="p-6">
            <div className="flex justify-between items-start mb-6">
              <h3 className="modal-title">
                {actions.editMode ? tx('products.editProduct') : tx('products.productDetails')}
              </h3>
              <button
                onClick={() => {
                  actions.setSelectedProduct(null);
                  actions.setEditMode(false);
                }}
                className="btn-icon"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            {actions.editMode ? (
              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="modal-product-name"
                    className="block text-sm font-medium text-gray-700 mb-1 dark:text-gray-300"
                  >
                    {tx('products.productName')}
                  </label>
                  <input
                    id="modal-product-name"
                    type="text"
                    value={actions.editData.name}
                    onChange={(e: ChangeEvent<HTMLInputElement>) =>
                      actions.setEditData({ ...actions.editData, name: e.target.value })
                    }
                    className="input w-full"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="modal-regular-price"
                      className="block text-sm font-medium text-gray-700 mb-1 dark:text-gray-300"
                    >
                      {tx('products.regularPrice')}
                    </label>
                    <input
                      id="modal-regular-price"
                      type="number"
                      step="0.01"
                      value={actions.editData.regular_price}
                      onChange={(e: ChangeEvent<HTMLInputElement>) =>
                        actions.setEditData({
                          ...actions.editData,
                          regular_price: e.target.value,
                        })
                      }
                      className="input w-full"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="modal-sale-price"
                      className="block text-sm font-medium text-gray-700 mb-1 dark:text-gray-300"
                    >
                      {tx('products.salePrice')}
                    </label>
                    <input
                      id="modal-sale-price"
                      type="number"
                      step="0.01"
                      value={actions.editData.sale_price}
                      onChange={(e: ChangeEvent<HTMLInputElement>) =>
                        actions.setEditData({ ...actions.editData, sale_price: e.target.value })
                      }
                      className="input w-full"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="modal-stock-qty"
                      className="block text-sm font-medium text-gray-700 mb-1 dark:text-gray-300"
                    >
                      {tx('products.stockQuantity')}
                    </label>
                    <input
                      id="modal-stock-qty"
                      type="number"
                      value={actions.editData.stock_quantity}
                      onChange={(e: ChangeEvent<HTMLInputElement>) =>
                        actions.setEditData({
                          ...actions.editData,
                          stock_quantity: parseInt(e.target.value) || 0,
                        })
                      }
                      className="input w-full"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="modal-stock-status"
                      className="block text-sm font-medium text-gray-700 mb-1 dark:text-gray-300"
                    >
                      {tx('products.stockStatus')}
                    </label>
                    <select
                      id="modal-stock-status"
                      value={actions.editData.stock_status}
                      onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                        actions.setEditData({
                          ...actions.editData,
                          stock_status: e.target.value as StockStatus,
                        })
                      }
                      className="input w-full"
                    >
                      <option value="instock">{tx('products.inStock')}</option>
                      <option value="outofstock">{tx('products.outOfStock')}</option>
                      <option value="onbackorder">{tx('products.onBackorder')}</option>
                    </select>
                  </div>
                </div>

                <div className="modal-footer">
                  <button onClick={() => actions.setEditMode(false)} className="btn btn-secondary">
                    {tx('orders.cancel')}
                  </button>
                  <button
                    onClick={() => actions.handleSave(products, setProducts)}
                    className="btn btn-primary"
                  >
                    {tx('products.saveChanges')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                {actions.selectedProduct.images?.length > 0 && (
                  <img
                    src={actions.selectedProduct.images[0]?.src}
                    alt={actions.selectedProduct.name}
                    className="w-full h-64 object-cover rounded-md"
                  />
                )}

                <div>
                  <h4 className="font-semibold text-gray-900 mb-2 dark:text-white">
                    {tx('products.productInformation')}
                  </h4>
                  <div className="bg-gray-50 p-4 rounded-md space-y-2">
                    <p className="text-sm">
                      <span className="font-medium">{tx('products.id')}</span>{' '}
                      {actions.selectedProduct.id}
                    </p>
                    <p className="text-sm">
                      <span className="font-medium">{tx('products.sku2')}</span>{' '}
                      {actions.selectedProduct.sku || 'N/A'}
                    </p>
                    <p className="text-sm">
                      <span className="font-medium">{tx('products.price2')}</span>{' '}
                      {formatPrice(actions.selectedProduct.price)}
                    </p>
                    <p className="text-sm">
                      <span className="font-medium">{tx('products.stock')}</span>{' '}
                      {actions.selectedProduct.stock_quantity ?? 'N/A'} (
                      {actions.selectedProduct.stock_status})
                    </p>
                  </div>
                </div>

                {actions.selectedProduct.description && (
                  <div>
                    <h4 className="font-semibold text-gray-900 mb-2 dark:text-white">
                      {tx('products.description')}
                    </h4>
                    <div
                      className="bg-gray-50 p-4 rounded-md text-sm prose prose-sm max-w-none"
                      dangerouslySetInnerHTML={{
                        __html: DOMPurify.sanitize(actions.selectedProduct.description),
                      }}
                    />
                  </div>
                )}

                <div className="flex gap-3">
                  <button
                    onClick={() => actions.handleEdit(actions.selectedProduct!)}
                    className="btn btn-primary flex-1"
                  >
                    {tx('products.editProduct')}
                  </button>
                  <button
                    onClick={() =>
                      actions.handleDelete(actions.selectedProduct!.id, products, setProducts)
                    }
                    className="btn btn-danger"
                  >
                    {tx('orders.delete')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}

      {copyOpen && (
        <CopyToStoreModal
          kind="products"
          items={actions.getSelectedProducts(products)}
          sourceStore={currentStore}
          onClose={() => setCopyOpen(false)}
        />
      )}

      {labelsOpen && (
        <LabelPrintModal
          products={actions.getSelectedProducts(products)}
          currencySymbol={currentStore?.currencySymbol ?? null}
          onClose={() => setLabelsOpen(false)}
          showToast={showToast}
        />
      )}

      {/* Bulk Edit Modal */}
      <BulkEditModal
        isOpen={actions.bulkEditModalOpen}
        onClose={() => actions.setBulkEditModalOpen(false)}
        selectedProducts={actions.getSelectedProducts(products)}
        allProducts={products}
        onSave={(updates) =>
          actions.handleBulkSave(updates as BatchProductUpdate[], products, setProducts)
        }
        onError={(msg: string) => showToast(msg, 'error')}
      />
    </div>
  );
}

export default ProductsPage;
