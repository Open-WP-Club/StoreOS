import { isLowButInStock, isOutOfStock } from '../utils/stock';
import { useState, useCallback, useMemo, useDeferredValue } from 'react';
import { useSearchParams } from 'react-router-dom';
import { searchProducts, applyProductFilters } from '../utils/searchService';
import useSettings from '../stores/settingsStore';
import { useMarginTax } from './useMarginTax';
import { useApplySavedView } from './useApplySavedView';
import {
  PRODUCT_COLUMNS,
  PRODUCT_SORT,
  normalizeHidden,
  normalizeSort,
  sortItems,
} from '../utils/listView';
import type { FilterPreset, Product, SortState } from '../types';
import { tx } from '../utils/i18n';

export interface ProductFilters {
  stockStatus: string;
  status: string;
  priceMin: string;
  priceMax: string;
  stockMin: string;
  stockMax: string;
}

export interface ProductStats {
  total: number;
  inStock: number;
  lowStock: number;
  outOfStock: number;
}

interface UseProductFiltersResult {
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  filters: ProductFilters;
  setFilters: (filters: ProductFilters) => void;
  showAdvancedFilters: boolean;
  setShowAdvancedFilters: (show: boolean) => void;
  hasActiveFilters: boolean;
  filteredProducts: Product[];
  paginatedProducts: Product[];
  stats: ProductStats;
  currentPage: number;
  pageSize: number;
  handlePageChange: (page: number) => void;
  handlePageSizeChange: (size: number) => void;
  clearAllFilters: () => void;
  sort: SortState | null;
  setSort: (s: SortState | null) => void;
  hiddenColumns: string[];
  setHiddenColumns: (cols: string[]) => void;
  handleApplyPreset: (
    presetFilters: Record<string, unknown>,
    showToast: (msg: string, type: 'success' | 'error' | 'info') => void,
    preset?: FilterPreset
  ) => void;
  searchParams: URLSearchParams;
  setSearchParams: ReturnType<typeof useSearchParams>[1];
}

/**
 * Hook for search, filters, pagination, and stats on the Products page.
 */
export function useProductFilters(products: Product[]): UseProductFiltersResult {
  const lowStockThreshold = useSettings((state) => state.lowStockThreshold);
  const [searchParams, setSearchParams] = useSearchParams();
  // Derive searchTerm directly from URL params (no separate state needed)
  const searchTerm = searchParams.get('search') || '';
  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [sort, setSortState] = useState<SortState | null>(null);
  const [hiddenColumns, setHiddenColumns] = useState<string[]>([]);
  const setSort = useCallback((s: SortState | null) => {
    setSortState(s);
    setCurrentPage(1);
  }, []);

  const [filters, setFilters] = useState<ProductFilters>({
    stockStatus: 'all',
    status: 'all',
    priceMin: '',
    priceMax: '',
    stockMin: '',
    stockMax: '',
  });

  const setSearchTerm = useCallback(
    (term: string) => {
      setSearchParams(term ? { search: term } : {});
      setCurrentPage(1);
    },
    [setSearchParams]
  );

  const stats = useMemo<ProductStats>(() => {
    const total = products.length;
    const inStock = products.filter((p) => p.stock_status === 'instock').length;
    const lowStock = products.filter((p) =>
      isLowButInStock(p.stock_quantity, lowStockThreshold)
    ).length;
    const outOfStock = products.filter(isOutOfStock).length;
    return { total, inStock, lowStock, outOfStock };
  }, [products, lowStockThreshold]);

  const deferredSearch = useDeferredValue(searchTerm);
  const searchedProducts = useMemo(() => {
    if (deferredSearch.trim() === '') return products;
    return searchProducts(products, deferredSearch, { minScore: 0.3 });
  }, [products, deferredSearch]);

  const { marginOf } = useMarginTax();
  const matching = useMemo(
    () => applyProductFilters(searchedProducts, filters),
    [searchedProducts, filters]
  );
  const filteredProducts = sortItems(matching, sort, {
    ...PRODUCT_SORT,
    margin: (p) => marginOf(p) ?? NaN,
  });

  const hasActiveFilters = useMemo(() => {
    return Object.values(filters).some((value) => value !== '' && value !== 'all');
  }, [filters]);

  const paginatedProducts = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return filteredProducts.slice(startIndex, startIndex + pageSize);
  }, [filteredProducts, currentPage, pageSize]);

  const handlePageChange = (page: number): void => {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePageSizeChange = (newPageSize: number): void => {
    setPageSize(newPageSize);
    setCurrentPage(1);
  };

  const clearAllFilters = (): void => {
    setFilters({
      stockStatus: 'all',
      status: 'all',
      priceMin: '',
      priceMax: '',
      stockMin: '',
      stockMax: '',
    });
    setSearchTerm('');
  };

  const applyViewExtras = (preset: FilterPreset): void => {
    setSortState(normalizeSort(preset.sort, Object.keys(PRODUCT_SORT)));
    setHiddenColumns(
      normalizeHidden(
        preset.hiddenColumns,
        PRODUCT_COLUMNS.map((c) => c.key)
      )
    );
  };

  useApplySavedView((preset) => {
    setFilters(preset.filters as unknown as ProductFilters);
    if (preset.pageSize) handlePageSizeChange(preset.pageSize);
    applyViewExtras(preset);
  });

  const handleApplyPreset = (
    presetFilters: Record<string, unknown>,
    showToast: (msg: string, type: 'success' | 'error' | 'info') => void,
    preset?: FilterPreset
  ): void => {
    setFilters(presetFilters as unknown as ProductFilters);
    if (preset?.pageSize) handlePageSizeChange(preset.pageSize);
    if (preset) applyViewExtras(preset);
    if (preset?.search !== undefined) setSearchTerm(preset.search);
    showToast(tx('orders.filterPresetApplied'), 'success');
  };

  return {
    searchTerm,
    setSearchTerm,
    filters,
    setFilters,
    showAdvancedFilters,
    setShowAdvancedFilters,
    hasActiveFilters,
    filteredProducts,
    paginatedProducts,
    stats,
    currentPage,
    pageSize,
    handlePageChange,
    handlePageSizeChange,
    clearAllFilters,
    sort,
    setSort,
    hiddenColumns,
    setHiddenColumns,
    handleApplyPreset,
    searchParams,
    setSearchParams,
  };
}

export default useProductFilters;
