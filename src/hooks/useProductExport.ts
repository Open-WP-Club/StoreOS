import { useStoreConfig } from '../stores';
import { formatPrice } from '../utils/currency';
import { exportToCSV, CSVColumn } from '../utils/csvExport';
import { exportTableToPDF } from '../utils/pdfExport';
import { useMarginTax } from './useMarginTax';
import type { Product } from '../types';
import { tx } from '../utils/i18n';

type ProductRecord = Product & Record<string, unknown>;

interface UseProductExportResult {
  handleExportCSV: (filteredProducts: Product[]) => void;
  handleExportPDF: (filteredProducts: Product[]) => void;
}

/**
 * Hook for exporting product data to CSV and PDF.
 */
export function useProductExport(): UseProductExportResult {
  const currentStore = useStoreConfig((state) => state.getCurrentStore());
  const { marginOf, marginLabel } = useMarginTax();
  const marginColumn = {
    key: 'margin',
    label: `${marginLabel} %`,
    format: (_: unknown, p: ProductRecord) => marginOf(p)?.toFixed(1) ?? '',
  };

  const handleExportCSV = (filteredProducts: Product[]): void => {
    if (!currentStore) return;

    const columns: CSVColumn<ProductRecord>[] = [
      { key: 'id', label: tx('products.productId') },
      { key: 'name', label: tx('products.productName') },
      { key: 'sku', label: tx('products.sku') },
      {
        key: 'price',
        label: tx('products.price'),
        format: (val: unknown) => formatPrice(val as string),
      },
      {
        key: 'regular_price',
        label: tx('products.regularPrice'),
        format: (val: unknown) => formatPrice(val as string),
      },
      marginColumn,
      { key: 'stock_quantity', label: tx('products.stock2') },
      { key: 'stock_status', label: tx('products.stockStatus') },
      { key: 'status', label: tx('orders.status') },
    ];

    const filename = `products-${currentStore.name}-${new Date().toISOString().split('T')[0]}.csv`;
    exportToCSV(filteredProducts as ProductRecord[], columns, filename, { excelSep: true });
  };

  const handleExportPDF = (filteredProducts: Product[]): void => {
    if (!currentStore) return;

    const columns = [
      { key: 'id', label: tx('products.id3') },
      { key: 'name', label: tx('products.productName') },
      { key: 'sku', label: tx('products.sku') },
      {
        key: 'price',
        label: tx('products.price'),
        format: (val: unknown) => formatPrice(val as string),
      },
      marginColumn,
      { key: 'stock_quantity', label: tx('products.stock2') },
      { key: 'stock_status', label: tx('products.stockStatus') },
      { key: 'status', label: tx('orders.status') },
    ];

    exportTableToPDF(filteredProducts as ProductRecord[], columns, {
      title: tx('products.products3', currentStore.name),
      orientation: 'landscape',
    }).catch((error) =>
      // eslint-disable-next-line no-console
      console.error('PDF export failed', error)
    );
  };

  return { handleExportCSV, handleExportPDF };
}

export default useProductExport;
