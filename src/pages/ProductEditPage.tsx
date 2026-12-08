import { statusLabel, enSuffix } from '../utils/i18n';
import { useState, useEffect, useCallback, ReactElement } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useStoreConfig, useCache } from '../stores';
import useOffline from '../stores/offlineStore';
import { opTouchesProduct } from '../utils/offlineCreates';
import { isPlaceholderId, usePlaceholders } from '../utils/offlinePlaceholders';
import PendingBadge from '../components/PendingBadge';
import WooCommerceService from '../services/woocommerce';
import type { WooCommerceProduct } from '../types';
import { formatPrice } from '../utils/currency';
import { Product, ProductImage } from '../types';
import VariationsTab from '../components/VariationsTab';
import ProductEditGeneralTab from '../components/ProductEditGeneralTab';
import ProductEditInventoryTab from '../components/ProductEditInventoryTab';
import ProductEditShippingTab from '../components/ProductEditShippingTab';
import ProductEditAdvancedTab from '../components/ProductEditAdvancedTab';
import ProductEditSeoTab from '../components/ProductEditSeoTab';
import { useProductEditForm } from '../hooks/useProductEditForm';
import { tx } from '../utils/i18n';

type TabId = 'general' | 'inventory' | 'shipping' | 'advanced' | 'seo' | 'variations';

interface Tab {
  id: TabId;
  label: string;
}

const TABS: Tab[] = [
  {
    id: 'general',
    get label() {
      return tx('products.general');
    },
  },
  {
    id: 'inventory',
    get label() {
      return tx('common.inventory');
    },
  },
  {
    id: 'shipping',
    get label() {
      return tx('orders.shipping');
    },
  },
  {
    id: 'advanced',
    get label() {
      return tx('products.advanced');
    },
  },
  {
    id: 'seo',
    get label() {
      return tx('products.seo');
    },
  },
];

const NOT_SYNCED = Symbol('not-synced');

export default function ProductEditPage(): ReactElement {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const productsFromCache = useCache(
    (state) => state.cache.products?.data as WooCommerceProduct[] | undefined
  );
  const currentStore = useStoreConfig((state) => state.getCurrentStore());

  // `/products/-123`: a product created offline that is still only in the queue.
  const isPending = isPlaceholderId(Number(id));
  const placeholder = usePlaceholders('product', currentStore?.id).find(
    (p) => p.id === Number(id)
  ) as Product | undefined;

  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('general');

  const form = useProductEditForm();

  // Try to find product in cache first
  const getProductFromCache = useCallback((): Product | null => {
    if (!productsFromCache || !id) return null;
    const productId = parseInt(id);
    return (productsFromCache.find((p) => p.id === productId) as Product) || null;
  }, [productsFromCache, id]);

  // Fetch fresh product data from API
  const fetchProductFromApi = useCallback(
    async (showLoadingState: boolean = true): Promise<void> => {
      if (!currentStore || !id || isPending) return;

      try {
        if (showLoadingState) {
          setLoading(true);
        } else {
          setRefreshing(true);
        }
        setError(null);

        const service = new WooCommerceService(currentStore);
        const response = await service.getProduct(parseInt(id));

        if (response.success) {
          setProduct(response.data);
          form.populateFormData(response.data);
        } else {
          if (!product) {
            setError(response.error || tx('products.failedToLoadProduct'));
          }
        }
      } catch (err) {
        if (!product) {
          setError((err as Error).message || tx('products.failedToLoadProduct'));
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [currentStore, id, isPending, product, form]
  );

  useEffect(() => {
    if (!currentStore) {
      navigate('/setup');
    }
  }, [currentStore, navigate]);

  const [prevSyncKey, setPrevSyncKey] = useState<
    typeof NOT_SYNCED | { id: string | undefined; storeId: string | undefined }
  >(NOT_SYNCED);
  const pendingForProduct = useOffline(
    (s) =>
      s.pendingOperations.filter((op) =>
        opTouchesProduct(op, currentStore?.id ?? '', parseInt(id ?? '', 10))
      ).length
  );
  const syncKey = { id, storeId: currentStore?.id };
  if (
    currentStore &&
    (prevSyncKey === NOT_SYNCED ||
      prevSyncKey.id !== syncKey.id ||
      prevSyncKey.storeId !== syncKey.storeId)
  ) {
    setPrevSyncKey(syncKey);

    const cachedProduct = getProductFromCache();

    if (isPending) {
      if (placeholder) {
        setProduct(placeholder);
        form.populateFormData(placeholder);
      } else {
        setError(tx('products.thisProductHasAlreadySynced'));
      }
      setLoading(false);
    } else if (cachedProduct) {
      setProduct(cachedProduct);
      form.populateFormData(cachedProduct);
      setLoading(false);
      fetchProductFromApi(false);
    } else {
      fetchProductFromApi(true);
    }
  }

  const handleSave = async (): Promise<void> => {
    try {
      setError(null);
      const updated = await form.handleSave(parseInt(id!));
      if (isPending) return; // the placeholder re-derives from the queue
      if (updated) {
        setProduct(updated);
      }
    } catch (err) {
      setError((err as Error).message || tx('products.failedToUpdateProduct'));
    }
  };

  // Pending products always show what is in the queue (edits merge into the queued create).
  const shown = isPending ? (placeholder ?? product) : product;

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 dark:border-blue-400 mx-auto"></div>
          <p className="mt-4 text-gray-600 dark:text-gray-400">{tx('products.loadingProduct')}</p>
        </div>
      </div>
    );
  }

  if (error && !product) {
    return (
      <div className="p-6">
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
          <p className="text-red-800 dark:text-red-300">{error}</p>
          <button onClick={() => navigate('/products')} className="btn btn-secondary mt-4">
            {tx('products.backToProducts')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center space-x-4">
            <button onClick={() => navigate('/products')} className="btn-link text-sm">
              {tx('products.backToProducts2')}
            </button>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
                {tx('products.editProduct')}
              </h1>
              {refreshing && (
                <span className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1">
                  <span className="animate-spin h-3 w-3 border-2 border-blue-500 dark:border-blue-400 border-t-transparent rounded-full"></span>
                  {tx('common.syncing')}
                </span>
              )}
            </div>
          </div>
          <div className="flex space-x-3">
            <button onClick={handleSave} disabled={form.saving} className="btn btn-primary">
              {form.saving && (
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
              )}
              <span>{form.saving ? tx('products.saving') : tx('products.saveChanges')}</span>
            </button>
          </div>
        </div>

        {isPending && (
          <div
            role="status"
            className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-3 mb-4 text-sm text-amber-800 dark:text-amber-300"
          >
            {tx('products.thisProductWasCreatedOffline')}
          </div>
        )}

        {pendingForProduct > 0 && (
          <div
            role="status"
            className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-3 mb-4 text-sm text-amber-800 dark:text-amber-300"
          >
            {tx('products.change', pendingForProduct)}
            {pendingForProduct === 1 ? '' : enSuffix('s')}
            {tx('products.queuedForThisProductAnd')}
          </div>
        )}

        {/* Success/Error Messages */}
        {form.successMessage && (
          <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg p-4 mb-4">
            <p className="text-green-800 dark:text-green-300">{form.successMessage}</p>
          </div>
        )}
        {error && (
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4 mb-4">
            <p className="text-red-800 dark:text-red-300">{error}</p>
          </div>
        )}

        {/* Product Info Bar */}
        {shown && (
          <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-4 mb-6">
            <div className="flex items-center space-x-6">
              {shown.images?.[0]?.src && (
                <img
                  src={shown.images[0].src}
                  alt={shown.name}
                  className="w-20 h-20 object-cover rounded-lg"
                />
              )}
              <div className="flex-1">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                  {shown.name}
                  {isPending && <PendingBadge />}
                </h2>
                <div className="flex items-center space-x-4 mt-1 text-sm text-gray-600 dark:text-gray-400">
                  <span>
                    {tx('products.id2')}
                    {isPending ? 'pending' : shown.id}
                  </span>
                  {shown.sku && <span>{tx('orders.sku', shown.sku)}</span>}
                  <span className="capitalize">
                    {tx('products.status', statusLabel(shown.status))}
                  </span>
                  <span>
                    {tx('products.price3', formatPrice(shown.price || shown.regular_price))}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-200 dark:border-gray-700 mb-6">
        <nav className="flex flex-wrap">
          {[
            ...TABS,
            ...(!isPending && product?.type === 'variable'
              ? [{ id: 'variations' as TabId, label: tx('products.variations') }]
              : []),
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`tab ${activeTab === tab.id ? 'tab-active' : ''}`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Tab Content */}
      <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-6">
        {activeTab === 'general' && (
          <ProductEditGeneralTab
            formData={form.formData}
            descriptionMode={form.descriptionMode}
            shortDescriptionMode={form.shortDescriptionMode}
            descriptionRef={form.descriptionRef}
            shortDescriptionRef={form.shortDescriptionRef}
            onInputChange={form.handleInputChange}
            onVisualEditorBlur={form.handleVisualEditorBlur}
            onModeSwitch={form.handleModeSwitch}
          />
        )}

        {activeTab === 'inventory' && (
          <ProductEditInventoryTab
            formData={form.formData}
            onInputChange={form.handleInputChange}
          />
        )}

        {activeTab === 'shipping' && (
          <ProductEditShippingTab formData={form.formData} onInputChange={form.handleInputChange} />
        )}

        {activeTab === 'advanced' && (
          <ProductEditAdvancedTab formData={form.formData} onInputChange={form.handleInputChange} />
        )}

        {activeTab === 'seo' && (
          <ProductEditSeoTab
            formData={form.formData}
            storeUrl={currentStore?.url}
            onInputChange={form.handleInputChange}
          />
        )}
      </div>

      {/* Product Images Section */}
      {product?.images && product.images.length > 0 && (
        <div className="mt-6 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            {tx('products.productImages')}
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {product.images.map((image: ProductImage, index: number) => (
              <div key={index} className="relative">
                <img
                  src={image.src}
                  alt={image.alt || tx('products.productImage', index + 1)}
                  className="w-full h-32 object-cover rounded-lg border border-gray-200 dark:border-gray-600"
                />
                {index === 0 && (
                  <span className="absolute top-2 left-2 bg-blue-600 text-white text-xs px-2 py-1 rounded-lg">
                    {tx('products.main')}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Variations Tab (variable products only) */}
      {activeTab === 'variations' && !isPending && product?.type === 'variable' && currentStore && (
        <VariationsTab product={product} storeConfig={currentStore} />
      )}
    </div>
  );
}
