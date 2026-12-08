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
  Search,
  Plus,
  Edit,
  Trash2,
  FolderTree,
  ChevronRight,
  ChevronDown,
  Save,
  X,
  Package,
} from 'lucide-react';
import type { WooCommerceProductCategory, ProductCategoryUpdateData } from '../types';
import { tx } from '../utils/i18n';

interface CategoryFormData {
  name: string;
  slug: string;
  parent: number;
  description: string;
  display: 'default' | 'products' | 'subcategories' | 'both';
}

const defaultFormData: CategoryFormData = {
  name: '',
  slug: '',
  parent: 0,
  description: '',
  display: 'default',
};

function CategoriesPage(): React.ReactElement {
  const currentStore = useStoreConfig((state) => state.getCurrentStore());
  const { toasts, showToast, removeToast } = useToast();

  const [loadedCategories, setCategories] = useState<WooCommerceProductCategory[]>([]);
  const placeholders = usePlaceholders('category', currentStore?.id);
  const categories = useMemo(
    () => [...loadedCategories, ...placeholders],
    [loadedCategories, placeholders]
  );
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState<CategoryFormData>(defaultFormData);
  const [saving, setSaving] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const [deleteConfirm, setDeleteConfirm] = useState<{ isOpen: boolean; id: number | null }>({
    isOpen: false,
    id: null,
  });
  const [deleting, setDeleting] = useState(false);

  const { mutateApi } = useOfflineMutation();

  const service = useMemo(
    () => (currentStore ? new WooCommerceService(currentStore) : null),
    [currentStore]
  );

  const loadCategories = useCallback(async () => {
    if (!service) return;
    setLoading(true);
    const result = await service.getProductCategories({ per_page: 100, hide_empty: false });
    if (result.success) {
      setCategories(result.data);
    } else {
      showToast(result.error || tx('products.failedToLoadCategories'), 'error');
    }
    setLoading(false);
  }, [service, showToast]);

  const [prevLoadCategories, setPrevLoadCategories] = useState<typeof loadCategories | null>(null);
  if (prevLoadCategories !== loadCategories) {
    setPrevLoadCategories(() => loadCategories);
    loadCategories();
  }

  // Build tree structure
  const categoryTree = useMemo(() => {
    const map = new Map<
      number,
      WooCommerceProductCategory & { children: WooCommerceProductCategory[] }
    >();
    const roots: (WooCommerceProductCategory & { children: WooCommerceProductCategory[] })[] = [];

    // Initialize all categories with children array
    categories.forEach((cat) => {
      map.set(cat.id, { ...cat, children: [] });
    });

    // Build tree
    categories.forEach((cat) => {
      const node = map.get(cat.id)!;
      if (cat.parent === 0) {
        roots.push(node);
      } else {
        const parent = map.get(cat.parent);
        if (parent) {
          parent.children.push(node);
        } else {
          roots.push(node);
        }
      }
    });

    return roots;
  }, [categories]);

  const filteredTree = useMemo(() => {
    if (!searchQuery.trim()) return categoryTree;
    const query = searchQuery.toLowerCase();
    const matchesSearch = (cat: WooCommerceProductCategory): boolean =>
      cat.name.toLowerCase().includes(query) || cat.slug.toLowerCase().includes(query);

    const filterTree = (
      nodes: (WooCommerceProductCategory & { children: WooCommerceProductCategory[] })[]
    ): (WooCommerceProductCategory & { children: WooCommerceProductCategory[] })[] => {
      return nodes
        .map((node) => {
          const filteredChildren = filterTree(
            node.children as (WooCommerceProductCategory & {
              children: WooCommerceProductCategory[];
            })[]
          );
          if (matchesSearch(node) || filteredChildren.length > 0) {
            return { ...node, children: filteredChildren };
          }
          return null;
        })
        .filter(Boolean) as (WooCommerceProductCategory & {
        children: WooCommerceProductCategory[];
      })[];
    };
    return filterTree(categoryTree);
  }, [categoryTree, searchQuery]);

  const toggleExpand = (id: number) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleEdit = (cat: WooCommerceProductCategory) => {
    setEditingId(cat.id);
    setFormData({
      name: cat.name,
      slug: cat.slug,
      parent: cat.parent,
      description: cat.description,
      display: cat.display,
    });
    setShowForm(true);
  };

  const handleCreate = () => {
    setEditingId(null);
    setFormData(defaultFormData);
    setShowForm(true);
  };

  const handleSave = async () => {
    if (!service || !formData.name.trim()) {
      showToast(tx('products.categoryNameIsRequired'), 'error');
      return;
    }

    setSaving(true);
    const data: ProductCategoryUpdateData = {
      name: formData.name,
      slug: formData.slug || undefined,
      parent: formData.parent,
      description: formData.description,
      display: formData.display,
    };

    const res = await mutateApi(
      editingId ? 'update_category' : 'create_category',
      editingId ? { id: editingId, ...data } : { ...data },
      currentStore!.id,
      () =>
        editingId
          ? service.updateProductCategory(editingId, data)
          : service.createProductCategory(data),
      (msg) => showToast(msg, 'error'),
      tx('rest.failedToSaveCategory'),
      loadedCategories as unknown as Record<string, unknown>[]
    );

    if (res.queued || res.success) {
      if (res.success)
        showToast(
          editingId ? tx('products.categoryUpdated') : tx('products.categoryCreated'),
          'success'
        );
      else if (editingId) {
        // optimistic: show the edit locally until the queue replays
        setCategories((prev) =>
          prev.map((c) =>
            c.id === editingId ? { ...c, ...formData, slug: formData.slug || c.slug } : c
          )
        );
      }
      setShowForm(false);
      setEditingId(null);
      setFormData(defaultFormData);
      if (res.success) await loadCategories();
    }
    setSaving(false);
  };

  const handleDelete = async () => {
    if (!service || !deleteConfirm.id) return;
    setDeleting(true);
    const id = deleteConfirm.id;
    const res = await mutateApi(
      'delete_category',
      { id },
      currentStore!.id,
      () => service.deleteProductCategory(id),
      (msg) => showToast(msg, 'error'),
      tx('rest.failedToDeleteCategory')
    );
    if (res.queued) setCategories((prev) => prev.filter((c) => c.id !== id));
    if (res.queued || res.success) {
      if (res.success) {
        showToast(tx('products.categoryDeleted'), 'success');
        await loadCategories();
      }
      setDeleteConfirm({ isOpen: false, id: null });
    }
    setDeleting(false);
  };

  const renderCategoryRow = (
    cat: WooCommerceProductCategory & { children: WooCommerceProductCategory[] },
    depth: number = 0
  ): React.ReactNode => {
    const hasChildren = cat.children && cat.children.length > 0;
    const isExpanded = expandedIds.has(cat.id);

    return (
      <React.Fragment key={cat.id}>
        <tr className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
          <td className="px-4 py-3">
            <div className="flex items-center gap-2" style={{ paddingLeft: `${depth * 24}px` }}>
              {hasChildren ? (
                <button
                  onClick={() => toggleExpand(cat.id)}
                  className="p-0.5 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600"
                >
                  {isExpanded ? (
                    <ChevronDown className="w-4 h-4 text-gray-500" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-gray-500" />
                  )}
                </button>
              ) : (
                <span className="w-5" />
              )}
              <FolderTree className="w-4 h-4 text-blue-500" />
              <span className="font-medium text-gray-900 dark:text-white">{cat.name}</span>
              {cat._pending && <PendingBadge />}
            </div>
          </td>
          <td className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">{cat.slug}</td>
          <td className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">{cat.count}</td>
          <td className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400 capitalize">
            {cat.display}
          </td>
          <td className="px-4 py-3">
            <div className="flex items-center gap-2">
              <button
                onClick={() => handleEdit(cat)}
                className="btn-icon btn-icon-sm"
                title={tx('products.edit')}
              >
                <Edit className="w-4 h-4" />
              </button>
              <button
                onClick={() => setDeleteConfirm({ isOpen: true, id: cat.id })}
                className="btn-icon btn-icon-sm hover:text-red-600 dark:hover:text-red-400"
                title={tx('orders.delete')}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </td>
        </tr>
        {hasChildren &&
          isExpanded &&
          (
            cat.children as (WooCommerceProductCategory & {
              children: WooCommerceProductCategory[];
            })[]
          ).map((child) => renderCategoryRow(child, depth + 1))}
      </React.Fragment>
    );
  };

  if (!currentStore) {
    return <div className="p-6 text-gray-500">{tx('products.pleaseConfigureAStoreFirst')}</div>;
  }

  return (
    <div className="space-y-6">
      <ToastContainer toasts={toasts} removeToast={removeToast} />

      <PageHeader
        title={tx('products.productCategories')}
        description={tx('products.manageYourProductCategoriesAnd')}
      />

      {/* Actions Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            placeholder={tx('products.searchCategories')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="input w-full pl-10"
          />
        </div>
        <button onClick={loadCategories} disabled={loading} className="btn btn-secondary">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          {tx('orders.refresh')}
        </button>
        <button onClick={handleCreate} className="btn btn-primary">
          <Plus className="w-4 h-4" />
          {tx('products.addCategory')}
        </button>
      </div>

      {/* Form Modal */}
      {showForm && (
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 space-y-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
            {editingId ? tx('products.editCategory') : tx('products.newCategory')}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="cat-name"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('products.name')}
              </label>
              <input
                id="cat-name"
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="input w-full"
                placeholder={tx('products.categoryName')}
              />
            </div>
            <div>
              <label
                htmlFor="cat-slug"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('products.slug')}
              </label>
              <input
                id="cat-slug"
                type="text"
                value={formData.slug}
                onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
                className="input w-full"
                placeholder={tx('products.autoGeneratedIfEmpty')}
              />
            </div>
            <div>
              <label
                htmlFor="cat-parent"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('products.parentCategory')}
              </label>
              <select
                id="cat-parent"
                value={formData.parent}
                onChange={(e) => setFormData({ ...formData, parent: Number(e.target.value) })}
                className="input w-full"
              >
                <option value={0}>{tx('products.noneTopLevel')}</option>
                {categories
                  .filter((c) => c.id !== editingId && !isPlaceholderId(c.id))
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="cat-display"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('products.displayType')}
              </label>
              <select
                id="cat-display"
                value={formData.display}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    display: e.target.value as CategoryFormData['display'],
                  })
                }
                className="input w-full"
              >
                <option value="default">{tx('products.default')}</option>
                <option value="products">{tx('common.products')}</option>
                <option value="subcategories">{tx('products.subcategories')}</option>
                <option value="both">{tx('products.both')}</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <label
                htmlFor="cat-description"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('products.description')}
              </label>
              <textarea
                id="cat-description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                rows={3}
                className="input w-full"
                placeholder={tx('products.optionalDescription')}
              />
            </div>
          </div>
          <div className="flex items-center gap-3 pt-2">
            <button onClick={handleSave} disabled={saving} className="btn btn-primary">
              <Save className="w-4 h-4" />
              {saving
                ? tx('products.saving')
                : editingId
                  ? tx('products.update')
                  : tx('products.create')}
            </button>
            <button
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
                setFormData(defaultFormData);
              }}
              className="btn btn-secondary"
            >
              <X className="w-4 h-4" />
              {tx('orders.cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Categories Table */}
      {loading ? (
        <LoadingIndicator message={tx('products.loadingCategories')} />
      ) : categories.length === 0 ? (
        <EmptyState
          icon={Package}
          title={tx('products.noCategoriesFound')}
          description={tx('products.createYourFirstProductCategory')}
          actionLabel="Add Category"
          onAction={handleCreate}
        />
      ) : (
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="bg-gray-50 dark:bg-gray-700/50 border-b border-gray-200 dark:border-gray-700">
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase"
                >
                  {tx('products.name2')}
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase"
                >
                  {tx('products.slug')}
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase"
                >
                  {tx('products.count')}
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase"
                >
                  {tx('products.display')}
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase"
                >
                  {tx('orders.actions')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {filteredTree.map((cat) => renderCategoryRow(cat))}
            </tbody>
          </table>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={deleteConfirm.isOpen}
        title={tx('products.deleteCategory')}
        message={tx('products.areYouSureYouWant2')}
        confirmLabel={tx('orders.delete')}
        variant="danger"
        isLoading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteConfirm({ isOpen: false, id: null })}
      />
    </div>
  );
}

export default CategoriesPage;
