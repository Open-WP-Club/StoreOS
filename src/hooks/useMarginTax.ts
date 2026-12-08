import { useEffect, useState } from 'react';
import { useStoreConfig } from '../stores';
import useAppSettings from '../stores/appSettingsStore';
import { loadMarginTax } from '../utils/marginTax';
import { productMargin, type MarginTax } from '../utils/costPrice';
import { t } from '../utils/i18n';
import type { Product } from '../types';

/** Tax-aware margin for the current store, plus the column label that matches it. */
export function useMarginTax(): {
  marginOf: (product: Product) => number | null;
  marginLabel: string;
} {
  const store = useStoreConfig((state) => state.getCurrentStore());
  const language = useAppSettings((state) => state.language);
  const [loaded, setLoaded] = useState<{ id: string; tax: MarginTax | null } | null>(null);

  useEffect(() => {
    if (!store) return;
    let active = true;
    void loadMarginTax(store).then((tax) => {
      if (active) setLoaded({ id: store.id, tax });
    });
    return () => {
      active = false;
    };
  }, [store]);

  const tax = loaded && loaded.id === store?.id ? loaded.tax : null;
  return {
    marginOf: (product) => productMargin(product, tax),
    marginLabel: t(tax ? 'margin' : 'marginTaxUnknown', language),
  };
}
