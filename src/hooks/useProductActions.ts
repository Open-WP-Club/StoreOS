import { useState, useCallback } from 'react';
import { confirmAction } from '../components/confirmAction';
import { useStoreConfig, useCache, useSettings, useActivityLog } from '../stores';
import WooCommerceService from '../services/woocommerce';
import { batchErrorIds } from '../utils/batchResult';
import { useOfflineMutation } from './useOfflineMutation';
import type { Product, StockStatus, ProductUpdateData, BatchProductUpdate } from '../types';
import { isStaleStore } from '../stores/cache/staleStore';

interface EditData {
  name: string;
  price: string;
  regular_price: string;
  sale_price: string;
  stock_quantity: number | string;
  stock_status: StockStatus;
  description: string;
  short_description: string;
}

interface UseProductActionsResult {
  selectedProduct: Product | null;
  editMode: boolean;
  editData: EditData;
  quickEditId: number | null;
  quickEditPrice: string;
  updating: boolean;
  selectedProductIds: number[];
  bulkEditModalOpen: boolean;
  setSelectedProduct: (product: Product | null) => void;
  setEditMode: (mode: boolean) => void;
  setEditData: (data: EditData) => void;
  setQuickEditId: (id: number | null) => void;
  setQuickEditPrice: (price: string) => void;
  setSelectedProductIds: (ids: number[]) => void;
  setBulkEditModalOpen: (open: boolean) => void;
  handleEdit: (product: Product) => void;
  handleSave: (products: Product[], setProducts: (p: Product[]) => void) => Promise<void>;
  handleDelete: (
    productId: number,
    products: Product[],
    setProducts: (p: Product[]) => void
  ) => Promise<void>;
  handleDuplicate: (
    product: Product,
    products: Product[],
    setProducts: (p: Product[]) => void
  ) => Promise<void>;
  handleQuickEditPrice: (
    productId: number,
    products: Product[],
    setProducts: (p: Product[]) => void
  ) => Promise<void>;
  handleBulkDelete: (products: Product[], setProducts: (p: Product[]) => void) => Promise<void>;
  handleBulkSave: (
    updates: BatchProductUpdate[],
    products: Product[],
    setProducts: (p: Product[]) => void
  ) => Promise<void>;
  handleSelectProduct: (productId: number) => void;
  handleSelectAll: (paginatedProducts: Product[], checked: boolean) => void;
  getSelectedProducts: (products: Product[]) => Product[];
  showToast: (message: string, type: 'success' | 'error' | 'info' | 'warning') => void;
}

/**
 * Hook encapsulating product CRUD operations: edit, save, delete, duplicate,
 * quick-edit price, bulk edit, bulk delete, and selection management.
 */
export function useProductActions(
  showToast: (message: string, type: 'success' | 'error' | 'info' | 'warning') => void
): UseProductActionsResult {
  const refreshProducts = useSettings((state) => state.refreshProducts);
  const setCachedData = useCache((state) => state.setCachedData);
  const logActivity = useActivityLog((state) => state.logActivity);
  const currentStore = useStoreConfig((state) => state.getCurrentStore());
  const { mutate } = useOfflineMutation();

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [editMode, setEditMode] = useState<boolean>(false);
  const [editData, setEditData] = useState<EditData>({
    name: '',
    price: '',
    regular_price: '',
    sale_price: '',
    stock_quantity: '',
    stock_status: 'instock',
    description: '',
    short_description: '',
  });
  const [quickEditId, setQuickEditId] = useState<number | null>(null);
  const [quickEditPrice, setQuickEditPrice] = useState<string>('');
  const [updating, setUpdating] = useState<boolean>(false);
  const [selectedProductIds, setSelectedProductIds] = useState<number[]>([]);
  const [bulkEditModalOpen, setBulkEditModalOpen] = useState<boolean>(false);

  const handleEdit = (product: Product): void => {
    setSelectedProduct(product);
    setEditMode(true);
    setEditData({
      name: product.name || '',
      price: product.price || '',
      regular_price: product.regular_price || '',
      sale_price: product.sale_price || '',
      stock_quantity: product.stock_quantity ?? '',
      stock_status: product.stock_status || 'instock',
      description: product.description || '',
      short_description: product.short_description || '',
    });
  };

  const handleSave = async (
    products: Product[],
    setProducts: (p: Product[]) => void
  ): Promise<void> => {
    if (!selectedProduct || !currentStore) return;

    const service = new WooCommerceService(currentStore);
    const updateData: ProductUpdateData = {
      name: editData.name,
      regular_price: editData.regular_price,
      sale_price: editData.sale_price,
      stock_quantity:
        typeof editData.stock_quantity === 'string'
          ? parseInt(editData.stock_quantity) || null
          : editData.stock_quantity,
      stock_status: editData.stock_status,
      description: editData.description,
      short_description: editData.short_description,
    };
    await mutate({
      operationType: 'update_product',
      queueData: { id: selectedProduct.id, ...updateData },
      storeId: currentStore.id,
      execute: async () => {
        const result = await service.updateProduct(selectedProduct.id, updateData);
        if (!result.success) throw new Error(result.error);
        return result.data;
      },
      onSuccess: async (data) => {
        const updatedProducts = products.map((product) =>
          product.id === selectedProduct.id ? data : product
        ) as Product[];
        setProducts(updatedProducts);
        await setCachedData('products', updatedProducts, currentStore?.id);

        const latestModified = data.date_modified_gmt || data.date_modified;
        if (!isStaleStore(currentStore!.id)) {
          useCache.setState((state) => ({
            cache: {
              ...state.cache,
              products: {
                ...state.cache.products,
                data: updatedProducts,
                lastSync: latestModified,
              },
            },
          }));
        }

        setEditMode(false);
        setSelectedProduct(null);
        logActivity({
          action: 'product_updated',
          entityType: 'product',
          entityId: selectedProduct.id,
          entityName: editData.name,
          storeId: currentStore?.id ?? null,
          storeName: currentStore?.name,
          details: 'Product details updated',
        });
        showToast('Product updated successfully', 'success');
      },
      onError: (msg) => showToast(`Failed to update product: ${msg}`, 'error'),
    });
  };

  const handleDelete = async (
    productId: number,
    products: Product[],
    setProducts: (p: Product[]) => void
  ): Promise<void> => {
    if (
      !currentStore ||
      !(await confirmAction({
        title: 'Delete product',
        message: 'Are you sure you want to delete this product?',
        confirmLabel: 'Delete',
      }))
    )
      return;

    const service = new WooCommerceService(currentStore);
    const deletedProduct = products.find((p) => p.id === productId);
    const applyLocal = async (): Promise<void> => {
      const updatedProducts = products.filter((product) => product.id !== productId);
      setProducts(updatedProducts);
      await setCachedData('products', updatedProducts, currentStore?.id);
      setSelectedProduct(null);
      setEditMode(false);
      logActivity({
        action: 'product_deleted',
        entityType: 'product',
        entityId: productId,
        entityName: deletedProduct?.name,
        storeId: currentStore?.id ?? null,
        storeName: currentStore?.name,
      });
    };
    const res = await mutate({
      operationType: 'delete_product',
      queueData: { id: productId },
      storeId: currentStore.id,
      execute: async () => {
        const result = await service.deleteProduct(productId);
        if (!result.success) throw new Error(result.error);
        return result.data;
      },
      onSuccess: async () => {
        await applyLocal();
        showToast('Product deleted successfully', 'success');
      },
      onError: (msg) => showToast(`Failed to delete product: ${msg}`, 'error'),
    });
    if (res.queued) await applyLocal();
  };

  const handleDuplicate = async (
    product: Product,
    products: Product[],
    setProducts: (p: Product[]) => void
  ): Promise<void> => {
    if (
      !currentStore ||
      !(await confirmAction({
        title: 'Duplicate product',
        message: `Duplicate "${product.name}"?`,
        confirmLabel: 'Duplicate',
        variant: 'info',
      }))
    )
      return;

    const service = new WooCommerceService(currentStore);
    const duplicateData = {
      name: `${product.name} (Copy)`,
      type: product.type,
      status: 'draft' as const,
      description: product.description,
      short_description: product.short_description,
      sku: '',
      regular_price: product.regular_price,
      sale_price: product.sale_price,
      categories: product.categories,
      images: product.images,
      attributes: product.attributes,
      stock_quantity: product.stock_quantity,
      stock_status: product.stock_status,
      manage_stock: product.manage_stock,
    };
    await mutate({
      operationType: 'create_product',
      queueData: duplicateData,
      storeId: currentStore.id,
      execute: async () => {
        const result = await service.createProduct(duplicateData);
        if (!result.success) throw new Error(result.error);
        return result.data as Product;
      },
      onSuccess: async (created) => {
        const updatedProducts = [created, ...products];
        setProducts(updatedProducts);
        await setCachedData('products', updatedProducts, currentStore?.id);
        logActivity({
          action: 'product_created',
          entityType: 'product',
          entityId: created.id,
          entityName: created.name,
          storeId: currentStore?.id ?? null,
          storeName: currentStore?.name,
          details: `Duplicated from "${product.name}"`,
        });
        showToast('Product duplicated successfully! Edit the duplicate to publish.', 'success');
        refreshProducts?.();
      },
      onError: (msg) => showToast(`Failed to duplicate product: ${msg}`, 'error'),
    });
  };

  const handleQuickEditPrice = async (
    productId: number,
    products: Product[],
    setProducts: (p: Product[]) => void
  ): Promise<void> => {
    if (!quickEditPrice || !currentStore) return;

    setUpdating(true);
    const service = new WooCommerceService(currentStore);
    try {
      await mutate({
        operationType: 'update_product',
        queueData: { id: productId, regular_price: quickEditPrice },
        storeId: currentStore.id,
        execute: async () => {
          const result = await service.updateProduct(productId, { regular_price: quickEditPrice });
          if (!result.success) throw new Error(result.error);
          return result.data;
        },
        onSuccess: async (data) => {
          const updatedProducts = products.map((product) =>
            product.id === productId ? data : product
          ) as Product[];
          setProducts(updatedProducts);
          await setCachedData('products', updatedProducts, currentStore?.id);

          const latestModified = data.date_modified_gmt || data.date_modified;
          if (!isStaleStore(currentStore!.id)) {
            useCache.setState((state) => ({
              cache: {
                ...state.cache,
                products: {
                  ...state.cache.products,
                  data: updatedProducts,
                  lastSync: latestModified,
                },
              },
            }));
          }

          setQuickEditId(null);
          setQuickEditPrice('');
          logActivity({
            action: 'product_updated',
            entityType: 'product',
            entityId: productId,
            entityName: data.name,
            storeId: currentStore?.id ?? null,
            storeName: currentStore?.name,
            details: 'Price updated',
            changes: {
              regular_price: {
                from: products.find((p) => p.id === productId)?.regular_price,
                to: quickEditPrice,
              },
            },
          });
          showToast('Price updated successfully', 'success');
        },
        onError: (msg) => showToast(`Failed to update price: ${msg}`, 'error'),
      });
    } finally {
      setUpdating(false);
    }
  };

  const handleBulkDelete = async (
    products: Product[],
    setProducts: (p: Product[]) => void
  ): Promise<void> => {
    if (
      !currentStore ||
      !(await confirmAction({
        title: 'Delete products',
        message: `Are you sure you want to delete ${selectedProductIds.length} products?`,
        confirmLabel: 'Delete',
      }))
    ) {
      return;
    }

    const service = new WooCommerceService(currentStore);
    const ids = selectedProductIds;
    const applyDeleted = async (deletedIds: number[]): Promise<void> => {
      const deletedSet = new Set(deletedIds);
      const updatedProducts = products.filter((p) => !deletedSet.has(p.id));
      setProducts(updatedProducts);
      await setCachedData('products', updatedProducts, currentStore?.id);
      logActivity({
        action: 'product_deleted',
        entityType: 'product',
        storeId: currentStore?.id ?? null,
        storeName: currentStore?.name,
        details: `Bulk deleted ${deletedIds.length} products`,
      });
    };
    const res = await mutate({
      operationType: 'batch_products',
      queueData: { delete: ids },
      storeId: currentStore.id,
      execute: async (d) => {
        const deleteResult = await service.batchProducts({ delete: d.delete as number[] });
        if (!deleteResult.success) throw new Error(deleteResult.error);
        return deleteResult.data;
      },
      onSuccess: async (data) => {
        const failedIds = batchErrorIds(data, 'delete');
        const deletedIds = ids.filter((id) => !failedIds.includes(id));
        if (deletedIds.length === 0) {
          showToast(
            `Error deleting products: ${failedIds.length} of ${ids.length} failed`,
            'error'
          );
          return;
        }
        await applyDeleted(deletedIds);
        setSelectedProductIds(ids.filter((id) => !deletedIds.includes(id)));
        if (failedIds.length > 0) {
          showToast(`${failedIds.length} of ${ids.length} products failed to delete`, 'warning');
        } else {
          showToast(`Successfully deleted ${deletedIds.length} products`, 'success');
        }
      },
      onError: (msg) => showToast(`Error deleting products: ${msg}`, 'error'),
    });
    if (res.queued) {
      await applyDeleted(ids);
      setSelectedProductIds([]);
    }
  };

  const handleBulkSave = async (
    updates: BatchProductUpdate[],
    products: Product[],
    setProducts: (p: Product[]) => void
  ): Promise<void> => {
    if (!currentStore) return;

    const service = new WooCommerceService(currentStore);
    const res = await mutate({
      operationType: 'batch_products',
      queueData: { update: updates },
      storeId: currentStore.id,
      execute: async (d) => {
        const result = await service.batchUpdateProducts(d.update as typeof updates);
        if (!result.success) throw new Error(result.error);
        return result.data;
      },
      onSuccess: async (data) => {
        const failedIds = batchErrorIds(data, 'update');
        if (data?.update) {
          const updatedProducts = [...products];
          data.update.forEach((updatedProduct: Product) => {
            if (failedIds.includes(updatedProduct.id)) return;
            const index = updatedProducts.findIndex((p) => p.id === updatedProduct.id);
            if (index !== -1) {
              updatedProducts[index] = updatedProduct;
            }
          });

          setProducts(updatedProducts);
          await setCachedData('products', updatedProducts, currentStore?.id);
        }
        logActivity({
          action: 'product_bulk_updated',
          entityType: 'product',
          storeId: currentStore?.id ?? null,
          storeName: currentStore?.name,
          details: `Bulk updated ${updates.length} products`,
        });
        setSelectedProductIds([]);
        if (failedIds.length > 0) {
          showToast(
            `${failedIds.length} of ${updates.length} products failed to update`,
            'warning'
          );
        } else {
          showToast(`Successfully updated ${updates.length} products`, 'success');
        }
      },
      onError: (msg) => showToast(`Error updating products: ${msg}`, 'error'),
    });
    if (res.queued) setSelectedProductIds([]);
  };

  const handleSelectProduct = useCallback((productId: number): void => {
    setSelectedProductIds((prev) => {
      if (prev.includes(productId)) {
        return prev.filter((id) => id !== productId);
      } else {
        return [...prev, productId];
      }
    });
  }, []);

  const handleSelectAll = (paginatedProducts: Product[], checked: boolean): void => {
    if (checked) {
      setSelectedProductIds(paginatedProducts.map((p) => p.id));
    } else {
      setSelectedProductIds([]);
    }
  };

  const getSelectedProducts = (products: Product[]): Product[] => {
    const sel = new Set(selectedProductIds);
    return products.filter((p) => sel.has(p.id));
  };

  return {
    selectedProduct,
    editMode,
    editData,
    quickEditId,
    quickEditPrice,
    updating,
    selectedProductIds,
    bulkEditModalOpen,
    setSelectedProduct,
    setEditMode,
    setEditData,
    setQuickEditId,
    setQuickEditPrice,
    setSelectedProductIds,
    setBulkEditModalOpen,
    handleEdit,
    handleSave,
    handleDelete,
    handleDuplicate,
    handleQuickEditPrice,
    handleBulkDelete,
    handleBulkSave,
    handleSelectProduct,
    handleSelectAll,
    getSelectedProducts,
    showToast,
  };
}

export default useProductActions;
