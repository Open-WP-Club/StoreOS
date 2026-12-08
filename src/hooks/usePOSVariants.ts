import { useState, useCallback, useRef } from 'react';
import { useStoreConfig } from '../stores';
import { useToast } from '../contexts/ToastContext';
import WooCommerceService from '../services/woocommerce';
import type { WooCommerceProduct, ProductVariation } from '../types';

interface UsePOSVariantsResult {
  showVariantPicker: boolean;
  setShowVariantPicker: (show: boolean) => void;
  selectedVariableProduct: WooCommerceProduct | null;
  productVariations: ProductVariation[];
  loadingVariations: boolean;
  handleProductClick: (product: WooCommerceProduct) => Promise<void>;
  handleAddVariation: (variation: ProductVariation) => void;
  getVariationName: (variation: ProductVariation) => string;
  closeVariantPicker: () => void;
}

/**
 * Hook for POS variant picker: loading variations for variable products.
 */
export function usePOSVariants(
  addToCart: (product: WooCommerceProduct) => void
): UsePOSVariantsResult {
  const getCurrentStore = useStoreConfig((state) => state.getCurrentStore);
  const currentStore = getCurrentStore();
  const toast = useToast();

  const requestId = useRef(0);
  const [showVariantPicker, setShowVariantPicker] = useState(false);
  const [selectedVariableProduct, setSelectedVariableProduct] = useState<WooCommerceProduct | null>(
    null
  );
  const [productVariations, setProductVariations] = useState<ProductVariation[]>([]);
  const [loadingVariations, setLoadingVariations] = useState(false);

  const getVariationName = (variation: ProductVariation): string => {
    if (variation.attributes && variation.attributes.length > 0) {
      return variation.attributes.map((attr) => attr.option || attr.name).join(' / ');
    }
    return `#${variation.id}`;
  };

  const handleProductClick = useCallback(
    async (product: WooCommerceProduct): Promise<void> => {
      if (product.type === 'variable' && product.variations && product.variations.length > 0) {
        const id = ++requestId.current;
        setSelectedVariableProduct(product);
        setProductVariations([]);
        setShowVariantPicker(true);
        setLoadingVariations(true);

        try {
          if (currentStore) {
            const service = new WooCommerceService(currentStore);
            const result = await service.getProductVariations(product.id);
            if (id === requestId.current && result.success && result.data) {
              setProductVariations(result.data);
            } else if (id === requestId.current && !result.success) {
              toast.error('Грешка при зареждане на вариантите: ' + result.error);
            }
          }
        } catch {
          if (id === requestId.current) toast.error('Грешка при зареждане на вариантите');
        } finally {
          if (id === requestId.current) setLoadingVariations(false);
        }
      } else {
        addToCart(product);
      }
    },
    [currentStore, addToCart, toast]
  );

  const handleAddVariation = (variation: ProductVariation): void => {
    const variationProduct = {
      ...(selectedVariableProduct || {}),
      id: variation.id,
      sku: variation.sku,
      price: variation.price,
      regular_price: variation.regular_price,
      sale_price: variation.sale_price,
      stock_status: variation.stock_status,
      stock_quantity: variation.stock_quantity,
      manage_stock: variation.manage_stock,
      ...(variation.tax_class !== undefined && { tax_class: variation.tax_class }),
      ...(variation.tax_status && { tax_status: variation.tax_status }),
      name: selectedVariableProduct
        ? `${selectedVariableProduct.name} - ${getVariationName(variation)}`
        : `Variation #${variation.id}`,
      images: variation.image ? [variation.image] : (selectedVariableProduct?.images ?? []),
    } as WooCommerceProduct;
    addToCart(variationProduct);
    setShowVariantPicker(false);
    setSelectedVariableProduct(null);
    setProductVariations([]);
  };

  const closeVariantPicker = (): void => {
    requestId.current++;
    setLoadingVariations(false);
    setShowVariantPicker(false);
    setSelectedVariableProduct(null);
    setProductVariations([]);
  };

  return {
    showVariantPicker,
    setShowVariantPicker,
    selectedVariableProduct,
    productVariations,
    loadingVariations,
    handleProductClick,
    handleAddVariation,
    getVariationName,
    closeVariantPicker,
  };
}

export default usePOSVariants;
