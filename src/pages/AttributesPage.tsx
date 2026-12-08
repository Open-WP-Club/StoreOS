import React, { useState, useMemo, useCallback } from 'react';
import { useStoreConfig } from '../stores';
import WooCommerceService from '../services/woocommerce';
import LoadingIndicator from '../components/LoadingIndicator';
import ConfirmDialog from '../components/ConfirmDialog';
import PageHeader from '../components/PageHeader';
import EmptyState from '../components/EmptyState';
import { useToast } from '../hooks/useToast';
import { useOfflineMutation } from '../hooks/useOfflineMutation';
import PendingBadge from '../components/PendingBadge';
import { isPlaceholderId, usePlaceholders } from '../utils/offlinePlaceholders';
import ToastContainer from '../components/ToastContainer';
import {
  RefreshCw,
  Plus,
  Edit,
  Trash2,
  Save,
  X,
  Layers,
  Tag,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import type {
  WooCommerceProductAttribute,
  WooCommerceAttributeTerm,
  ProductAttributeUpdateData,
  AttributeTermUpdateData,
} from '../types';
import { tx } from '../utils/i18n';

interface AttributeFormData {
  name: string;
  slug: string;
  order_by: 'menu_order' | 'name' | 'name_num' | 'id';
  has_archives: boolean;
}

interface TermFormData {
  name: string;
  slug: string;
  description: string;
}

const defaultAttrForm: AttributeFormData = {
  name: '',
  slug: '',
  order_by: 'menu_order',
  has_archives: false,
};

const defaultTermForm: TermFormData = {
  name: '',
  slug: '',
  description: '',
};

function AttributesPage(): React.ReactElement {
  const currentStore = useStoreConfig((state) => state.getCurrentStore());
  const { toasts, showToast, removeToast } = useToast();

  const [loadedAttributes, setAttributes] = useState<WooCommerceProductAttribute[]>([]);
  const pendingAttrs = usePlaceholders('attribute', currentStore?.id);
  const pendingTerms = usePlaceholders('term', currentStore?.id);
  const attributes = useMemo(
    () => [...loadedAttributes, ...pendingAttrs],
    [loadedAttributes, pendingAttrs]
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Attribute form
  const [showAttrForm, setShowAttrForm] = useState(false);
  const [editingAttrId, setEditingAttrId] = useState<number | null>(null);
  const [attrForm, setAttrForm] = useState<AttributeFormData>(defaultAttrForm);

  // Term management
  const [expandedAttrId, setExpandedAttrId] = useState<number | null>(null);
  const [termsMap, setTermsMap] = useState<Record<number, WooCommerceAttributeTerm[]>>({});
  const [loadingTerms, setLoadingTerms] = useState<number | null>(null);

  // Term form
  const [showTermForm, setShowTermForm] = useState(false);
  const [editingTermId, setEditingTermId] = useState<number | null>(null);
  const [termForm, setTermForm] = useState<TermFormData>(defaultTermForm);
  const [termAttrId, setTermAttrId] = useState<number | null>(null);

  // Delete
  const [deleteConfirm, setDeleteConfirm] = useState<{
    isOpen: boolean;
    type: 'attribute' | 'term';
    attrId: number | null;
    termId: number | null;
  }>({ isOpen: false, type: 'attribute', attrId: null, termId: null });
  const [deleting, setDeleting] = useState(false);

  const { mutateApi } = useOfflineMutation();

  const service = useMemo(
    () => (currentStore ? new WooCommerceService(currentStore) : null),
    [currentStore]
  );

  const loadAttributes = useCallback(async () => {
    if (!service) return;
    setLoading(true);
    const result = await service.getProductAttributes();
    if (result.success) {
      setAttributes(result.data);
    } else {
      showToast(result.error || tx('products.failedToLoadAttributes'), 'error');
    }
    setLoading(false);
  }, [service, showToast]);

  const [prevLoadAttributes, setPrevLoadAttributes] = useState<typeof loadAttributes | null>(null);
  if (prevLoadAttributes !== loadAttributes) {
    setPrevLoadAttributes(() => loadAttributes);
    loadAttributes();
  }

  const loadTerms = useCallback(
    async (attrId: number) => {
      if (!service) return;
      setLoadingTerms(attrId);
      const result = await service.getAttributeTerms(attrId);
      if (result.success) {
        setTermsMap((prev) => ({ ...prev, [attrId]: result.data }));
      } else {
        showToast(result.error || tx('products.failedToLoadTerms'), 'error');
      }
      setLoadingTerms(null);
    },
    [service, showToast]
  );

  const toggleExpand = async (attrId: number) => {
    if (expandedAttrId === attrId) {
      setExpandedAttrId(null);
    } else {
      setExpandedAttrId(attrId);
      // A pending attribute has no server id yet, so there is nothing to fetch.
      if (!termsMap[attrId] && !isPlaceholderId(attrId)) {
        await loadTerms(attrId);
      }
    }
  };

  // Attribute CRUD
  const handleCreateAttr = () => {
    setEditingAttrId(null);
    setAttrForm(defaultAttrForm);
    setShowAttrForm(true);
  };

  const handleEditAttr = (attr: WooCommerceProductAttribute) => {
    setEditingAttrId(attr.id);
    setAttrForm({
      name: attr.name,
      slug: attr.slug,
      order_by: attr.order_by,
      has_archives: attr.has_archives,
    });
    setShowAttrForm(true);
  };

  const handleSaveAttr = async () => {
    if (!service || !attrForm.name.trim()) {
      showToast(tx('products.attributeNameIsRequired'), 'error');
      return;
    }
    setSaving(true);
    const data: ProductAttributeUpdateData = {
      name: attrForm.name,
      slug: attrForm.slug || undefined,
      order_by: attrForm.order_by,
      has_archives: attrForm.has_archives,
    };

    const res = await mutateApi(
      editingAttrId ? 'update_attribute' : 'create_attribute',
      editingAttrId ? { id: editingAttrId, ...data } : { ...data },
      currentStore!.id,
      () =>
        editingAttrId
          ? service.updateProductAttribute(editingAttrId, data)
          : service.createProductAttribute(data),
      (msg) => showToast(msg, 'error'),
      tx('rest.failedToSaveAttribute'),
      loadedAttributes as unknown as Record<string, unknown>[]
    );
    if (res.queued || res.success) {
      if (res.success)
        showToast(
          editingAttrId ? tx('products.attributeUpdated') : tx('products.attributeCreated'),
          'success'
        );
      else if (editingAttrId) {
        setAttributes((prev) =>
          prev.map((a) => (a.id === editingAttrId ? { ...a, ...attrForm, slug: a.slug } : a))
        );
      }
      setShowAttrForm(false);
      setEditingAttrId(null);
      setAttrForm(defaultAttrForm);
      if (res.success) await loadAttributes();
    }
    setSaving(false);
  };

  // Term CRUD
  const handleCreateTerm = (attrId: number) => {
    setTermAttrId(attrId);
    setEditingTermId(null);
    setTermForm(defaultTermForm);
    setShowTermForm(true);
  };

  const handleEditTerm = (attrId: number, term: WooCommerceAttributeTerm) => {
    setTermAttrId(attrId);
    setEditingTermId(term.id);
    setTermForm({
      name: term.name,
      slug: term.slug,
      description: term.description,
    });
    setShowTermForm(true);
  };

  const handleSaveTerm = async () => {
    if (!service || !termAttrId || !termForm.name.trim()) {
      showToast(tx('products.termNameIsRequired'), 'error');
      return;
    }
    setSaving(true);
    const data: AttributeTermUpdateData = {
      name: termForm.name,
      slug: termForm.slug || undefined,
      description: termForm.description || undefined,
    };

    const res = await mutateApi(
      editingTermId ? 'update_attribute_term' : 'create_attribute_term',
      editingTermId
        ? { attributeId: termAttrId, id: editingTermId, ...data }
        : { attributeId: termAttrId, ...data },
      currentStore!.id,
      () =>
        editingTermId
          ? service.updateAttributeTerm(termAttrId, editingTermId, data)
          : service.createAttributeTerm(termAttrId, data),
      (msg) => showToast(msg, 'error'),
      tx('rest.failedToSaveTerm'),
      (termsMap[termAttrId] ?? []) as unknown as Record<string, unknown>[]
    );
    if (res.queued || res.success) {
      if (res.success)
        showToast(
          editingTermId ? tx('products.termUpdated') : tx('products.termCreated'),
          'success'
        );
      else if (editingTermId) {
        setTermsMap((prev) => ({
          ...prev,
          [termAttrId]: (prev[termAttrId] ?? []).map((t) =>
            t.id === editingTermId ? { ...t, ...termForm, slug: termForm.slug || t.slug } : t
          ),
        }));
      }
      setShowTermForm(false);
      setEditingTermId(null);
      setTermForm(defaultTermForm);
      if (res.success) await loadTerms(termAttrId);
    }
    setSaving(false);
  };

  // Delete
  const handleDelete = async () => {
    if (!service) return;
    setDeleting(true);

    const { attrId, termId } = deleteConfirm;
    if (deleteConfirm.type === 'attribute' && attrId) {
      const res = await mutateApi(
        'delete_attribute',
        { id: attrId },
        currentStore!.id,
        () => service.deleteProductAttribute(attrId),
        (msg) => showToast(msg, 'error'),
        tx('rest.failedToDelete')
      );
      if (res.queued) setAttributes((prev) => prev.filter((a) => a.id !== attrId));
      if (res.success) {
        showToast(tx('products.attributeDeleted'), 'success');
        await loadAttributes();
      }
    } else if (deleteConfirm.type === 'term' && attrId && termId) {
      const res = await mutateApi(
        'delete_attribute_term',
        { attributeId: attrId, id: termId },
        currentStore!.id,
        () => service.deleteAttributeTerm(attrId, termId),
        (msg) => showToast(msg, 'error'),
        tx('rest.failedToDelete')
      );
      if (res.queued) {
        setTermsMap((prev) => ({
          ...prev,
          [attrId]: (prev[attrId] ?? []).filter((t) => t.id !== termId),
        }));
      }
      if (res.success) {
        showToast(tx('products.termDeleted'), 'success');
        await loadTerms(attrId);
      }
    }

    setDeleteConfirm({ isOpen: false, type: 'attribute', attrId: null, termId: null });
    setDeleting(false);
  };

  if (!currentStore) {
    return <div className="p-6 text-gray-500">{tx('products.pleaseConfigureAStoreFirst')}</div>;
  }

  return (
    <div className="space-y-6">
      <ToastContainer toasts={toasts} removeToast={removeToast} />

      <PageHeader
        title={tx('products.productAttributes')}
        description={tx('products.manageGlobalProductAttributesAnd')}
      />

      {/* Actions */}
      <div className="flex items-center gap-3">
        <button onClick={loadAttributes} disabled={loading} className="btn btn-secondary">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          {tx('orders.refresh')}
        </button>
        <button onClick={handleCreateAttr} className="btn btn-primary">
          <Plus className="w-4 h-4" />
          {tx('products.addAttribute')}
        </button>
      </div>

      {/* Attribute Form */}
      {showAttrForm && (
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 space-y-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
            {editingAttrId ? tx('products.editAttribute') : tx('products.newAttribute')}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="attr-name"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('products.name')}
              </label>
              <input
                id="attr-name"
                type="text"
                value={attrForm.name}
                onChange={(e) => setAttrForm({ ...attrForm, name: e.target.value })}
                className="input w-full"
                placeholder={tx('products.eGColorSize')}
              />
            </div>
            <div>
              <label
                htmlFor="attr-slug"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('products.slug')}
              </label>
              <input
                id="attr-slug"
                type="text"
                value={attrForm.slug}
                onChange={(e) => setAttrForm({ ...attrForm, slug: e.target.value })}
                className="input w-full"
                placeholder={tx('products.autoGeneratedIfEmpty')}
              />
            </div>
            <div>
              <label
                htmlFor="attr-order-by"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('products.sortBy')}
              </label>
              <select
                id="attr-order-by"
                value={attrForm.order_by}
                onChange={(e) =>
                  setAttrForm({
                    ...attrForm,
                    order_by: e.target.value as AttributeFormData['order_by'],
                  })
                }
                className="input w-full"
              >
                <option value="menu_order">{tx('products.customOrdering')}</option>
                <option value="name">{tx('products.name2')}</option>
                <option value="name_num">{tx('products.nameNumeric')}</option>
                <option value="id">{tx('products.termId')}</option>
              </select>
            </div>
            <div className="flex items-center gap-2 pt-6">
              <input
                type="checkbox"
                id="has_archives"
                checked={attrForm.has_archives}
                onChange={(e) => setAttrForm({ ...attrForm, has_archives: e.target.checked })}
                className="rounded-lg border-gray-300 dark:border-gray-600 text-blue-600 focus:ring-blue-500"
              />
              <label htmlFor="has_archives" className="text-sm text-gray-700 dark:text-gray-300">
                {tx('products.enableArchives')}
              </label>
            </div>
          </div>
          <div className="flex items-center gap-3 pt-2">
            <button onClick={handleSaveAttr} disabled={saving} className="btn btn-primary">
              <Save className="w-4 h-4" />
              {saving
                ? tx('products.saving')
                : editingAttrId
                  ? tx('products.update')
                  : tx('products.create')}
            </button>
            <button
              onClick={() => {
                setShowAttrForm(false);
                setEditingAttrId(null);
              }}
              className="btn btn-secondary"
            >
              <X className="w-4 h-4" />
              {tx('orders.cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Term Form (inline) */}
      {showTermForm && termAttrId && (
        <div className="bg-blue-50 dark:bg-blue-900/20 rounded-lg border border-blue-200 dark:border-blue-800 p-6 space-y-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
            {editingTermId ? tx('products.editTerm') : tx('products.newTerm')}
            {tx('products.for', attributes.find((a) => a.id === termAttrId)?.name)}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="term-name"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('products.name')}
              </label>
              <input
                id="term-name"
                type="text"
                value={termForm.name}
                onChange={(e) => setTermForm({ ...termForm, name: e.target.value })}
                className="input w-full"
                placeholder={tx('products.eGRedLarge')}
              />
            </div>
            <div>
              <label
                htmlFor="term-slug"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('products.slug')}
              </label>
              <input
                id="term-slug"
                type="text"
                value={termForm.slug}
                onChange={(e) => setTermForm({ ...termForm, slug: e.target.value })}
                className="input w-full"
                placeholder={tx('products.autoGenerated')}
              />
            </div>
            <div>
              <label
                htmlFor="term-description"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('products.description')}
              </label>
              <input
                id="term-description"
                type="text"
                value={termForm.description}
                onChange={(e) => setTermForm({ ...termForm, description: e.target.value })}
                className="input w-full"
                placeholder={tx('products.optional')}
              />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={handleSaveTerm} disabled={saving} className="btn btn-primary">
              <Save className="w-4 h-4" />
              {saving
                ? tx('products.saving')
                : editingTermId
                  ? tx('products.update')
                  : tx('products.addTerm')}
            </button>
            <button
              onClick={() => {
                setShowTermForm(false);
                setEditingTermId(null);
                setTermAttrId(null);
              }}
              className="btn btn-secondary"
            >
              <X className="w-4 h-4" />
              {tx('orders.cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Attributes List */}
      {loading ? (
        <LoadingIndicator message={tx('products.loadingAttributes')} />
      ) : attributes.length === 0 ? (
        <EmptyState
          icon={Layers}
          title={tx('products.noAttributesFound')}
          description={tx('products.createGlobalProductAttributesLike')}
          actionLabel="Add Attribute"
          onAction={handleCreateAttr}
        />
      ) : (
        <div className="space-y-3">
          {attributes.map((attr) => {
            const isExpanded = expandedAttrId === attr.id;
            const attrPending = isPlaceholderId(attr.id);
            const terms = [
              ...(termsMap[attr.id] || []),
              ...pendingTerms.filter(
                (t) => (t as unknown as { attributeId?: number }).attributeId === attr.id
              ),
            ];
            const isLoadingTerms = loadingTerms === attr.id;

            return (
              <div
                key={attr.id}
                className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden"
              >
                {/* Attribute Header */}
                <div className="flex items-center justify-between px-4 py-3">
                  <button
                    onClick={() => toggleExpand(attr.id)}
                    className="flex items-center gap-3 flex-1 text-left"
                  >
                    {isExpanded ? (
                      <ChevronDown className="w-4 h-4 text-gray-500" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-gray-500" />
                    )}
                    <Layers className="w-5 h-5 text-purple-500" />
                    <div>
                      <span className="font-medium text-gray-900 dark:text-white">{attr.name}</span>
                      {attr._pending && <PendingBadge />}
                      <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">
                        {tx('products.sort', attr.slug, attr.order_by)}
                      </span>
                    </div>
                  </button>
                  <div className="flex items-center gap-2">
                    {!attrPending && (
                      <button
                        onClick={() => handleCreateTerm(attr.id)}
                        className="btn btn-secondary btn-sm text-xs"
                      >
                        <Plus className="w-3 h-3" />
                        {tx('products.term')}
                      </button>
                    )}
                    <button
                      onClick={() => handleEditAttr(attr)}
                      aria-label={tx('products.editAttribute2', attr.name)}
                      className="btn-icon btn-icon-sm"
                    >
                      <Edit className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() =>
                        setDeleteConfirm({
                          isOpen: true,
                          type: 'attribute',
                          attrId: attr.id,
                          termId: null,
                        })
                      }
                      aria-label={tx('products.deleteAttribute', attr.name)}
                      className="btn-icon btn-icon-sm hover:text-red-600 dark:hover:text-red-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Terms Section */}
                {isExpanded && (
                  <div className="border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50">
                    {isLoadingTerms ? (
                      <div className="px-4 py-3 text-sm text-gray-500">
                        {tx('products.loadingTerms')}
                      </div>
                    ) : terms.length === 0 ? (
                      <div className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">
                        {attrPending
                          ? tx('products.termsCanBeAddedOnce')
                          : tx('products.noTermsYetClickTerm')}
                      </div>
                    ) : (
                      <div className="divide-y divide-gray-200 dark:divide-gray-700">
                        {terms.map((term) => (
                          <div
                            key={term.id}
                            className="flex items-center justify-between px-4 py-2 pl-12"
                          >
                            <div className="flex items-center gap-2">
                              <Tag className="w-3.5 h-3.5 text-gray-400" />
                              <span className="text-sm text-gray-900 dark:text-white">
                                {term.name}
                              </span>
                              {term._pending && <PendingBadge />}
                              <span className="text-xs text-gray-500">({term.slug})</span>
                              {term.count > 0 && (
                                <span className="text-xs bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-400 px-1.5 py-0.5 rounded-full">
                                  {tx('products.products', term.count)}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => handleEditTerm(attr.id, term)}
                                aria-label={tx('products.editTerm2', term.name)}
                                className="btn-icon btn-icon-sm"
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() =>
                                  setDeleteConfirm({
                                    isOpen: true,
                                    type: 'term',
                                    attrId: attr.id,
                                    termId: term.id,
                                  })
                                }
                                aria-label={tx('products.deleteTerm', term.name)}
                                className="btn-icon btn-icon-sm hover:text-red-600 dark:hover:text-red-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={deleteConfirm.isOpen}
        title={
          deleteConfirm.type === 'attribute'
            ? tx('products.deleteAttribute2')
            : tx('products.deleteTerm2')
        }
        message={
          deleteConfirm.type === 'attribute'
            ? tx('products.areYouSureThisWill')
            : tx('products.areYouSureYouWant3')
        }
        confirmLabel={tx('orders.delete')}
        variant="danger"
        isLoading={deleting}
        onConfirm={handleDelete}
        onCancel={() =>
          setDeleteConfirm({ isOpen: false, type: 'attribute', attrId: null, termId: null })
        }
      />
    </div>
  );
}

export default AttributesPage;
