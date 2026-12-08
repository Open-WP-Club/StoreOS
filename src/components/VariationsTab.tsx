import { statusLabel, enSuffix } from '../utils/i18n';
import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  ReactElement,
  ChangeEvent,
} from 'react';
import { confirmAction } from './confirmAction';
import { Plus, Trash2, Save, Loader2, ChevronDown, ChevronUp, Layers } from 'lucide-react';
import { useOfflineMutation } from '../hooks/useOfflineMutation';
import ConfirmDialog from './ConfirmDialog';
import WooCommerceService from '../services/woocommerce';
import { formatPrice } from '../utils/currency';
import { usePlaceholders } from '../utils/offlinePlaceholders';
import PendingBadge from './PendingBadge';
import type {
  WooCommerceStore,
  WooCommerceProduct,
  ProductVariation,
  VariationCreateData,
  VariationAttribute,
  ProductAttribute,
} from '../types';
import { tx } from '../utils/i18n';

interface VariationsTabProps {
  product: WooCommerceProduct;
  storeConfig: WooCommerceStore;
}

interface VariationFormData {
  regular_price: string;
  sale_price: string;
  sku: string;
  manage_stock: boolean;
  stock_quantity: string;
  stock_status: 'instock' | 'outofstock' | 'onbackorder';
  status: 'publish' | 'private' | 'draft';
  attributes: VariationAttribute[];
}

const emptyForm = (attrs: ProductAttribute[]): VariationFormData => ({
  regular_price: '',
  sale_price: '',
  sku: '',
  manage_stock: false,
  stock_quantity: '',
  stock_status: 'instock',
  status: 'publish',
  attributes: attrs.filter((a) => a.variation).map((a) => ({ id: a.id, name: a.name, option: '' })),
});

function VariationsTab({ product, storeConfig }: VariationsTabProps): ReactElement {
  const [loadedVariations, setVariations] = useState<ProductVariation[]>([]);
  const pendingVariations = usePlaceholders('variation', storeConfig.id);
  const variations = useMemo(
    () => [
      ...loadedVariations,
      ...pendingVariations.filter(
        (v) => (v as unknown as { productId?: number }).productId === product.id
      ),
    ],
    [loadedVariations, pendingVariations, product.id]
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [confirmGenerate, setConfirmGenerate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Inline edit state
  const [editData, setEditData] = useState<Record<number, Partial<VariationFormData>>>({});

  // Add form state
  const variationAttrs = useMemo(
    () => product.attributes.filter((a) => a.variation),
    [product.attributes]
  );
  const [addForm, setAddForm] = useState<VariationFormData>(emptyForm(product.attributes));

  const { mutate, mutateApi, isOnline } = useOfflineMutation();

  const service = useMemo(() => new WooCommerceService(storeConfig), [storeConfig]);

  const showMessage = useCallback((msg: string, type: 'success' | 'error'): void => {
    if (type === 'success') {
      setSuccessMsg(msg);
      setError(null);
    } else {
      setError(msg);
      setSuccessMsg(null);
    }
    setTimeout(() => {
      setSuccessMsg(null);
      setError(null);
    }, 3000);
  }, []);

  const fetchVariations = useCallback(async (): Promise<void> => {
    setLoading(true);
    const result = await service.getProductVariations(product.id);
    if (result.success) {
      setVariations(result.data);
    } else {
      setError(result.error || tx('products.failedToLoadVariations'));
    }
    setLoading(false);
  }, [product.id, service]);

  const fetchedProductIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (fetchedProductIdRef.current !== product.id) {
      fetchedProductIdRef.current = product.id;
      fetchVariations();
    }
  }, [product.id, fetchVariations]);

  // Handle inline field change for an existing variation
  const handleEditField = useCallback(
    (variationId: number, field: keyof VariationFormData, value: string | boolean): void => {
      setEditData((prev) => ({
        ...prev,
        [variationId]: {
          ...prev[variationId],
          [field]: value,
        },
      }));
    },
    []
  );

  // Save inline edits for a variation
  const handleSaveVariation = useCallback(
    async (variation: ProductVariation): Promise<void> => {
      const changes = editData[variation.id];
      if (!changes) return;

      setSaving(true);
      const updatePayload: Record<string, unknown> = { ...changes };
      if ('stock_quantity' in changes) {
        updatePayload.stock_quantity =
          changes.stock_quantity === '' ? null : parseInt(changes.stock_quantity as string);
      }

      let updated: ProductVariation | null = null;
      const res = await mutate({
        operationType: 'update_variation',
        queueData: { productId: product.id, id: variation.id, ...updatePayload },
        current: variation as unknown as Record<string, unknown>,
        storeId: storeConfig.id,
        execute: async () => {
          const result = await service.updateProductVariation(
            product.id,
            variation.id,
            updatePayload
          );
          if (!result.success) throw new Error(result.error || tx('products.updateFailed'));
          updated = result.data;
        },
        onError: (msg) => showMessage(msg, 'error'),
      });
      if (res.queued || res.success) {
        setVariations((prev) =>
          prev.map((v) =>
            v.id === variation.id
              ? (updated ?? ({ ...v, ...updatePayload } as ProductVariation))
              : v
          )
        );
        setEditData((prev) => {
          const next = { ...prev };
          delete next[variation.id];
          return next;
        });
        if (res.success) showMessage(tx('rest.variationUpdated'), 'success');
      }
      setSaving(false);
    },
    [editData, service, product.id, showMessage, mutate, storeConfig.id]
  );

  // Delete a variation
  const handleDelete = useCallback(
    async (variationId: number): Promise<void> => {
      const ok = await confirmAction({
        title: tx('common.delete2'),
        message: tx('products.deleteThisVariationThisCannot'),
        confirmLabel: tx('common.delete2'),
      });
      if (!ok) return;

      setDeletingId(variationId);
      const res = await mutateApi(
        'delete_variation',
        { productId: product.id, id: variationId },
        storeConfig.id,
        () => service.deleteProductVariation(product.id, variationId),
        (msg) => showMessage(msg, 'error'),
        tx('rest.deleteFailed')
      );
      if (res.queued || res.success) {
        setVariations((prev) => prev.filter((v) => v.id !== variationId));
        if (res.success) showMessage(tx('rest.variationDeleted'), 'success');
      }
      setDeletingId(null);
    },
    [service, product.id, showMessage, mutateApi, storeConfig.id]
  );

  // Create a new variation
  const handleCreate = useCallback(async (): Promise<void> => {
    // Validate at least one attribute selected
    const hasAttrs = addForm.attributes.some((a) => a.option !== '');
    if (!hasAttrs) {
      showMessage(tx('rest.selectAtLeastOneAttribute'), 'error');
      return;
    }

    setSaving(true);
    const payload: VariationCreateData = {
      regular_price: addForm.regular_price,
      sale_price: addForm.sale_price || undefined,
      sku: addForm.sku || undefined,
      manage_stock: addForm.manage_stock,
      stock_quantity: addForm.manage_stock ? parseInt(addForm.stock_quantity) || 0 : undefined,
      stock_status: addForm.stock_status,
      status: addForm.status,
      attributes: addForm.attributes.filter((a) => a.option !== ''),
    };

    let created: ProductVariation | null = null;
    const res = await mutate({
      operationType: 'create_variation',
      queueData: { productId: product.id, ...payload },
      storeId: storeConfig.id,
      execute: async () => {
        const result = await service.createProductVariation(product.id, payload);
        if (!result.success) throw new Error(result.error || tx('products.createFailed'));
        created = result.data;
      },
      onError: (msg) => showMessage(msg, 'error'),
    });
    if (res.queued || res.success) {
      // queued creates have no server id yet: they appear after the next sync
      if (created) setVariations((prev) => [...prev, created as ProductVariation]);
      setAddForm(emptyForm(product.attributes));
      setShowAddForm(false);
      if (res.success) showMessage(tx('rest.variationCreated'), 'success');
    }
    setSaving(false);
  }, [addForm, service, product.id, product.attributes, showMessage, mutate, storeConfig.id]);

  // Generate all missing attribute combinations
  const handleGenerateAll = useCallback(async (): Promise<void> => {
    if (variationAttrs.length === 0) return;
    // Batch creates have no idempotency key, so they are not queued offline.
    if (!isOnline) {
      showMessage(tx('rest.generatingVariationsRequiresAConnection'), 'error');
      return;
    }

    // Build all possible combinations
    const optionSets = variationAttrs.map((attr) =>
      attr.options.map((opt) => ({ id: attr.id, name: attr.name, option: opt }))
    );

    const combinations: VariationAttribute[][] = optionSets.reduce<VariationAttribute[][]>(
      (acc, options) => {
        if (acc.length === 0) return options.map((o) => [o]);
        return acc.flatMap((combo) => options.map((o) => [...combo, o]));
      },
      []
    );

    // Filter out combinations that already exist
    const existingKeys = new Set(
      variations.map((v) =>
        v.attributes
          .map((a) => `${a.name}:${a.option}`)
          .sort()
          .join('|')
      )
    );

    const missing = combinations.filter((combo) => {
      const key = combo
        .map((a) => `${a.name}:${a.option}`)
        .sort()
        .join('|');
      return !existingKeys.has(key);
    });

    if (missing.length === 0) {
      showMessage(tx('rest.allCombinationsAlreadyExist'), 'success');
      return;
    }

    setGenerating(true);
    const batchData: VariationCreateData[] = missing.map((attrs) => ({
      attributes: attrs,
      status: 'publish' as const,
    }));

    const result = await service.batchProductVariations(product.id, { create: batchData });
    if (result.success && result.data.create) {
      setVariations((prev) => [...prev, ...result.data.create!]);
      showMessage(tx('rest.variationsGenerated', result.data.create.length), 'success');
    } else {
      showMessage(('error' in result && result.error) || tx('rest.batchCreateFailed'), 'error');
    }
    setGenerating(false);
  }, [variationAttrs, variations, service, product.id, showMessage, isOnline]);

  // Get display value for a field (edited or original)
  const getFieldValue = useCallback(
    (variation: ProductVariation, field: keyof ProductVariation): string => {
      const edited = editData[variation.id];
      if (edited && field in edited) {
        return String(edited[field as keyof VariationFormData] ?? '');
      }
      const val = variation[field];
      return val === null || val === undefined ? '' : String(val);
    },
    [editData]
  );

  const hasEdits = useCallback(
    (variationId: number): boolean => {
      return !!editData[variationId] && Object.keys(editData[variationId]).length > 0;
    },
    [editData]
  );

  const handleToggleAddForm = useCallback((): void => {
    setShowAddForm((prev) => !prev);
  }, []);

  const handleCancelAddForm = useCallback((): void => {
    setShowAddForm(false);
    setAddForm(emptyForm(product.attributes));
  }, [product.attributes]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
        <span className="ml-2 text-gray-500 dark:text-gray-400">
          {tx('products.loadingVariations')}
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Bulk-creates every missing combination (can be many), so confirm first. */}
      <ConfirmDialog
        isOpen={confirmGenerate}
        title={tx('products.generateAllVariations')}
        message={tx('products.thisCreatesAVariationFor')}
        confirmLabel={tx('products.generate')}
        variant="info"
        onCancel={() => setConfirmGenerate(false)}
        onConfirm={() => {
          setConfirmGenerate(false);
          void handleGenerateAll();
        }}
      />
      {/* Messages */}
      {error && (
        <div className="px-4 py-2 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="px-4 py-2 bg-green-50 dark:bg-green-900/30 border border-green-200 dark:border-green-800 rounded-lg text-sm text-green-700 dark:text-green-300">
          {successMsg}
        </div>
      )}

      {/* Action bar */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {tx('products.variation', variations.length)}
          {variations.length !== 1 ? enSuffix('s') : ''}
        </p>
        <div className="flex gap-2">
          {variationAttrs.length > 0 && (
            <button
              onClick={() => setConfirmGenerate(true)}
              disabled={generating}
              className="btn btn-sm btn-secondary"
            >
              {generating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Layers className="w-4 h-4" />
              )}
              {tx('products.generateAll')}
            </button>
          )}
          <button onClick={handleToggleAddForm} className="btn btn-sm btn-primary">
            <Plus className="w-4 h-4" />
            {tx('products.addVariation')}
          </button>
        </div>
      </div>

      {/* Add Variation Form */}
      {showAddForm && (
        <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4 space-y-4">
          <h4 className="font-medium text-gray-900 dark:text-white">
            {tx('products.newVariation')}
          </h4>

          {/* Attribute selectors */}
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {variationAttrs.map((attr, idx) => (
              <div key={attr.id}>
                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                  {attr.name}
                </label>
                <select
                  value={addForm.attributes[idx]?.option || ''}
                  onChange={(e: ChangeEvent<HTMLSelectElement>) => {
                    const newAttrs = [...addForm.attributes];
                    if (newAttrs[idx]) {
                      newAttrs[idx] = { ...newAttrs[idx], option: e.target.value };
                    }
                    setAddForm({ ...addForm, attributes: newAttrs });
                  }}
                  className="input w-full"
                >
                  <option value="">{tx('products.select')}</option>
                  {attr.options.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {/* Price & SKU */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor="add-var-regular-price"
                className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1"
              >
                {tx('products.regularPrice')}
              </label>
              <input
                id="add-var-regular-price"
                type="text"
                value={addForm.regular_price}
                onChange={(e) => setAddForm({ ...addForm, regular_price: e.target.value })}
                className="input w-full"
                placeholder="0.00"
              />
            </div>
            <div>
              <label
                htmlFor="add-var-sale-price"
                className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1"
              >
                {tx('products.salePrice')}
              </label>
              <input
                id="add-var-sale-price"
                type="text"
                value={addForm.sale_price}
                onChange={(e) => setAddForm({ ...addForm, sale_price: e.target.value })}
                className="input w-full"
                placeholder="0.00"
              />
            </div>
            <div>
              <label
                htmlFor="add-var-sku"
                className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1"
              >
                {tx('products.sku')}
              </label>
              <input
                id="add-var-sku"
                type="text"
                value={addForm.sku}
                onChange={(e) => setAddForm({ ...addForm, sku: e.target.value })}
                className="input w-full"
              />
            </div>
            <div>
              <label
                htmlFor="add-var-stock"
                className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1"
              >
                {tx('products.stock2')}
              </label>
              <input
                id="add-var-stock"
                type="number"
                value={addForm.stock_quantity}
                onChange={(e) =>
                  setAddForm({ ...addForm, stock_quantity: e.target.value, manage_stock: true })
                }
                className="input w-full"
                placeholder="0"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button onClick={handleCancelAddForm} className="btn btn-secondary btn-sm">
              {tx('orders.cancel')}
            </button>
            <button onClick={handleCreate} disabled={saving} className="btn btn-sm btn-primary">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              {tx('products.create')}
            </button>
          </div>
        </div>
      )}

      {/* Variations Table */}
      {variations.length === 0 ? (
        <div className="text-center py-12 text-gray-500 dark:text-gray-400">
          <Layers className="w-10 h-10 mx-auto mb-3 opacity-40" />
          <p className="font-medium">{tx('products.noVariationsYet')}</p>
          <p className="text-sm mt-1">{tx('products.addVariationsOrClickGenerate')}</p>
        </div>
      ) : (
        <div className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
          <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
            <thead className="bg-gray-50 dark:bg-gray-700">
              <tr>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase w-8"
                />
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase"
                >
                  {tx('common.attributes')}
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase"
                >
                  {tx('products.price')}
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase"
                >
                  {tx('products.sku')}
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase"
                >
                  {tx('products.stock2')}
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase"
                >
                  {tx('orders.status')}
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-300 uppercase"
                >
                  {tx('orders.actions')}
                </th>
              </tr>
            </thead>
            <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
              {variations.map((variation) => (
                <VariationRow
                  key={variation.id}
                  variation={variation}
                  product={product}
                  expanded={expandedId === variation.id}
                  onToggle={() => setExpandedId(expandedId === variation.id ? null : variation.id)}
                  getFieldValue={getFieldValue}
                  hasEdits={hasEdits(variation.id)}
                  onEditField={(field, value) => handleEditField(variation.id, field, value)}
                  onSave={() => handleSaveVariation(variation)}
                  onDelete={() => handleDelete(variation.id)}
                  saving={saving}
                  deleting={deletingId === variation.id}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ============================================
// Variation Row sub-component
// ============================================

interface VariationRowProps {
  variation: ProductVariation;
  product: WooCommerceProduct;
  expanded: boolean;
  onToggle: () => void;
  getFieldValue: (v: ProductVariation, field: keyof ProductVariation) => string;
  hasEdits: boolean;
  onEditField: (field: keyof VariationFormData, value: string | boolean) => void;
  onSave: () => void;
  onDelete: () => void;
  saving: boolean;
  deleting: boolean;
}

const VariationRow = React.memo(function VariationRow({
  variation,
  product,
  expanded,
  onToggle,
  getFieldValue,
  hasEdits,
  onEditField,
  onSave,
  onDelete,
  saving,
  deleting,
}: VariationRowProps): ReactElement {
  const attrLabel = useMemo(
    () => variation.attributes.map((a) => `${a.name}: ${a.option}`).join(' | '),
    [variation.attributes]
  );

  const stockDisplay = useMemo(
    () =>
      variation.manage_stock && variation.stock_quantity !== null
        ? String(variation.stock_quantity)
        : variation.stock_status,
    [variation.manage_stock, variation.stock_quantity, variation.stock_status]
  );

  return (
    <>
      <tr className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
        <td className="px-4 py-3">
          <button
            onClick={onToggle}
            aria-label={
              expanded ? tx('products.collapseVariation') : tx('products.expandVariation')
            }
            aria-expanded={expanded}
            className="btn-icon btn-icon-sm"
          >
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </td>
        <td className="px-4 py-3 text-sm text-gray-900 dark:text-white">
          {attrLabel || `#${variation.id}`}
          {variation._pending && <PendingBadge />}
        </td>
        <td className="px-4 py-3 text-sm text-gray-900 dark:text-white">
          {variation.sale_price ? (
            <span>
              <span className="line-through text-gray-500 dark:text-gray-400 mr-1">
                {formatPrice(variation.regular_price, product.categories?.[0] ? undefined : null)}
              </span>
              {formatPrice(variation.sale_price)}
            </span>
          ) : (
            formatPrice(variation.regular_price || variation.price)
          )}
        </td>
        <td className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400 font-mono">
          {variation.sku || '-'}
        </td>
        <td className="px-4 py-3 text-sm">
          <span
            className={`${
              variation.stock_status === 'outofstock'
                ? 'text-red-600 dark:text-red-400'
                : variation.stock_status === 'onbackorder'
                  ? 'text-yellow-600 dark:text-yellow-400'
                  : 'text-green-600 dark:text-green-400'
            }`}
          >
            {stockDisplay}
          </span>
        </td>
        <td className="px-4 py-3 text-sm">
          <span
            className={`px-2 py-0.5 rounded-full text-xs font-medium ${
              variation.status === 'publish'
                ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400'
            }`}
          >
            {statusLabel(variation.status)}
          </span>
        </td>
        <td className="px-4 py-3 text-right">
          <div className="flex items-center justify-end gap-1">
            {hasEdits && (
              <button
                onClick={onSave}
                disabled={saving}
                className="btn-icon btn-icon-sm"
                title={tx('products.saveChanges2')}
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
              </button>
            )}
            <button
              onClick={onDelete}
              disabled={deleting}
              className="btn-icon btn-icon-sm hover:text-red-600 dark:hover:text-red-400"
              title={tx('products.deleteVariation')}
            >
              {deleting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Trash2 className="w-4 h-4" />
              )}
            </button>
          </div>
        </td>
      </tr>

      {/* Expanded inline edit row */}
      {expanded && (
        <tr className="bg-gray-50 dark:bg-gray-700/30">
          <td colSpan={7} className="px-8 py-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <label
                  htmlFor={`var-${variation.id}-price`}
                  className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1"
                >
                  {tx('products.regularPrice')}
                </label>
                <input
                  id={`var-${variation.id}-price`}
                  type="text"
                  value={getFieldValue(variation, 'regular_price')}
                  onChange={(e) => onEditField('regular_price', e.target.value)}
                  className="input w-full"
                />
              </div>
              <div>
                <label
                  htmlFor={`var-${variation.id}-sale`}
                  className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1"
                >
                  {tx('products.salePrice')}
                </label>
                <input
                  id={`var-${variation.id}-sale`}
                  type="text"
                  value={getFieldValue(variation, 'sale_price')}
                  onChange={(e) => onEditField('sale_price', e.target.value)}
                  className="input w-full"
                />
              </div>
              <div>
                <label
                  htmlFor={`var-${variation.id}-sku`}
                  className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1"
                >
                  {tx('products.sku')}
                </label>
                <input
                  id={`var-${variation.id}-sku`}
                  type="text"
                  value={getFieldValue(variation, 'sku')}
                  onChange={(e) => onEditField('sku', e.target.value)}
                  className="input w-full"
                />
              </div>
              <div>
                <label
                  htmlFor={`var-${variation.id}-qty`}
                  className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1"
                >
                  {tx('products.stockQuantity')}
                </label>
                <input
                  id={`var-${variation.id}-qty`}
                  type="number"
                  value={getFieldValue(variation, 'stock_quantity')}
                  onChange={(e) => {
                    onEditField('stock_quantity', e.target.value);
                    onEditField('manage_stock', true);
                  }}
                  className="input w-full"
                />
              </div>
              <div>
                <label
                  htmlFor={`var-${variation.id}-stock-status`}
                  className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1"
                >
                  {tx('products.stockStatus')}
                </label>
                <select
                  id={`var-${variation.id}-stock-status`}
                  value={getFieldValue(variation, 'stock_status')}
                  onChange={(e) => onEditField('stock_status', e.target.value)}
                  className="input w-full"
                >
                  <option value="instock">{tx('products.inStock')}</option>
                  <option value="outofstock">{tx('products.outOfStock')}</option>
                  <option value="onbackorder">{tx('products.onBackorder')}</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor={`var-${variation.id}-status`}
                  className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1"
                >
                  {tx('orders.status')}
                </label>
                <select
                  id={`var-${variation.id}-status`}
                  value={getFieldValue(variation, 'status')}
                  onChange={(e) => onEditField('status', e.target.value)}
                  className="input w-full"
                >
                  <option value="publish">{tx('status.publish')}</option>
                  <option value="private">{tx('status.private')}</option>
                  <option value="draft">{tx('status.draft')}</option>
                </select>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
});

export default React.memo(VariationsTab);
