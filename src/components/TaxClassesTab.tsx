import React from 'react';
import EmptyState from './EmptyState';
import PendingBadge from './PendingBadge';
import { RefreshCw, Plus, Trash2, Save, X, Tag } from 'lucide-react';
import type { WooCommerceTaxRate, WooCommerceTaxClass } from '../types';
import { tx, enSuffix } from '../utils/i18n';

interface TaxClassesTabProps {
  taxClasses: WooCommerceTaxClass[];
  taxRates: WooCommerceTaxRate[];
  loadData: () => void;
  loading: boolean;
  showClassForm: boolean;
  onShowClassForm: (show: boolean) => void;
  newClassName: string;
  onNewClassNameChange: (value: string) => void;
  onCreateClass: () => void;
  onCancelClassForm: () => void;
  saving: boolean;
  onDeleteClass: (slug: string) => void;
}

function TaxClassesTab({
  taxClasses,
  taxRates,
  loadData,
  loading,
  showClassForm,
  onShowClassForm,
  newClassName,
  onNewClassNameChange,
  onCreateClass,
  onCancelClassForm,
  saving,
  onDeleteClass,
}: TaxClassesTabProps): React.ReactElement {
  return (
    <>
      {/* Tax Classes Tab */}
      <div className="flex items-center gap-3">
        <button onClick={loadData} disabled={loading} className="btn btn-secondary">
          <RefreshCw className="w-4 h-4" />
          {tx('pos.refresh')}
        </button>
        <button onClick={() => onShowClassForm(true)} className="btn btn-primary">
          <Plus className="w-4 h-4" />
          {tx('manage.addTaxClass')}
        </button>
      </div>

      {/* Class Form */}
      {showClassForm && (
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 space-y-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
            {tx('manage.newTaxClass')}
          </h3>
          <div>
            <label
              htmlFor="tax-class-name"
              className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
            >
              {tx('products.name')}
            </label>
            <input
              id="tax-class-name"
              type="text"
              value={newClassName}
              onChange={(e) => onNewClassNameChange(e.target.value)}
              className="input w-full max-w-md"
              placeholder={tx('manage.eGReducedRateZero')}
            />
          </div>
          <div className="flex items-center gap-3">
            <button onClick={onCreateClass} disabled={saving} className="btn btn-primary">
              <Save className="w-4 h-4" />
              {saving ? tx('products.saving') : tx('products.create')}
            </button>
            <button onClick={onCancelClassForm} className="btn btn-secondary">
              <X className="w-4 h-4" />
              {tx('pos.cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Classes List */}
      {taxClasses.length === 0 ? (
        <EmptyState
          icon={Tag}
          title={tx('manage.noTaxClassesFound')}
          description={tx('manage.taxClassesAreUsedTo')}
          actionLabel="Add Tax Class"
          onAction={() => onShowClassForm(true)}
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
                  {tx('manage.rates')}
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
              {taxClasses.map((tc) => {
                const rateCount = taxRates.filter(
                  (r) => (r.class || 'standard') === tc.slug
                ).length;
                const isStandard = tc.slug === 'standard';

                return (
                  <tr
                    key={tc.slug}
                    className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                  >
                    <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-white">
                      {tc.name}
                      {tc._pending && <PendingBadge />}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">
                      {tc.slug}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">
                      {tx('manage.rate', rateCount)}
                      {rateCount !== 1 ? enSuffix('s') : ''}
                    </td>
                    <td className="px-4 py-3">
                      {!isStandard && (
                        <button
                          onClick={() => onDeleteClass(tc.slug)}
                          className="btn-icon btn-icon-sm hover:text-red-600 dark:hover:text-red-400"
                          title={tx('manage.deleteClass')}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                      {isStandard && (
                        <span className="text-xs text-gray-500 dark:text-gray-400">
                          {tx('manage.builtIn')}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default TaxClassesTab;
