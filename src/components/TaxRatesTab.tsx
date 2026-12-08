import React from 'react';
import EmptyState from './EmptyState';
import PendingBadge from './PendingBadge';
import { RefreshCw, Plus, Edit, Trash2, Save, X, Receipt } from 'lucide-react';
import type { WooCommerceTaxRate, WooCommerceTaxClass } from '../types';
import type { TaxRateFormData } from '../pages/TaxPage';
import { tx } from '../utils/i18n';

interface TaxRatesTabProps {
  taxRates: WooCommerceTaxRate[];
  filteredRates: WooCommerceTaxRate[];
  taxClasses: WooCommerceTaxClass[];
  filterClass: string;
  onFilterClassChange: (value: string) => void;
  loadData: () => void;
  loading: boolean;
  showRateForm: boolean;
  editingRateId: number | null;
  rateForm: TaxRateFormData;
  onRateFormChange: (form: TaxRateFormData) => void;
  onCreateRate: () => void;
  onSaveRate: () => void;
  onCancelRateForm: () => void;
  saving: boolean;
  onEditRate: (rate: WooCommerceTaxRate) => void;
  onDeleteRate: (id: number) => void;
}

function TaxRatesTab({
  filteredRates,
  taxClasses,
  filterClass,
  onFilterClassChange,
  loadData,
  loading,
  showRateForm,
  editingRateId,
  rateForm,
  onRateFormChange,
  onCreateRate,
  onSaveRate,
  onCancelRateForm,
  saving,
  onEditRate,
  onDeleteRate,
}: TaxRatesTabProps): React.ReactElement {
  return (
    <>
      {/* Rate Actions */}
      <div className="flex flex-wrap items-center gap-3">
        <select
          value={filterClass}
          onChange={(e) => onFilterClassChange(e.target.value)}
          className="input"
        >
          <option value="all">{tx('manage.allClasses')}</option>
          {taxClasses.map((tc) => (
            <option key={tc.slug} value={tc.slug}>
              {tc.name}
            </option>
          ))}
        </select>
        <button onClick={loadData} disabled={loading} className="btn btn-secondary">
          <RefreshCw className="w-4 h-4" />
          {tx('pos.refresh')}
        </button>
        <button onClick={onCreateRate} className="btn btn-primary">
          <Plus className="w-4 h-4" />
          {tx('manage.addTaxRate')}
        </button>
      </div>

      {/* Rate Form */}
      {showRateForm && (
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 space-y-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
            {editingRateId ? tx('manage.editTaxRate') : tx('manage.newTaxRate')}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="tax-country"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('manage.countryCode')}
              </label>
              <input
                id="tax-country"
                type="text"
                value={rateForm.country}
                onChange={(e) =>
                  onRateFormChange({ ...rateForm, country: e.target.value.toUpperCase() })
                }
                className="input w-full"
                placeholder={tx('manage.eGBgUsDe')}
                maxLength={2}
              />
            </div>
            <div>
              <label
                htmlFor="tax-state"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('manage.stateCode')}
              </label>
              <input
                id="tax-state"
                type="text"
                value={rateForm.state}
                onChange={(e) => onRateFormChange({ ...rateForm, state: e.target.value })}
                className="input w-full"
                placeholder={tx('manage.forAll')}
              />
            </div>
            <div>
              <label
                htmlFor="tax-rate"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('manage.rate2')}
              </label>
              <input
                id="tax-rate"
                type="text"
                value={rateForm.rate}
                onChange={(e) => onRateFormChange({ ...rateForm, rate: e.target.value })}
                className="input w-full"
                placeholder="e.g., 20.0000"
              />
            </div>
            <div>
              <label
                htmlFor="tax-name"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('manage.taxName')}
              </label>
              <input
                id="tax-name"
                type="text"
                value={rateForm.name}
                onChange={(e) => onRateFormChange({ ...rateForm, name: e.target.value })}
                className="input w-full"
                placeholder={tx('manage.eGVatGst')}
              />
            </div>
            <div>
              <label
                htmlFor="tax-postcode"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('manage.postcode')}
              </label>
              <input
                id="tax-postcode"
                type="text"
                value={rateForm.postcode}
                onChange={(e) => onRateFormChange({ ...rateForm, postcode: e.target.value })}
                className="input w-full"
                placeholder={tx('manage.forAll')}
              />
            </div>
            <div>
              <label
                htmlFor="tax-city"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('products.city')}
              </label>
              <input
                id="tax-city"
                type="text"
                value={rateForm.city}
                onChange={(e) => onRateFormChange({ ...rateForm, city: e.target.value })}
                className="input w-full"
                placeholder={tx('manage.forAll')}
              />
            </div>
            <div>
              <label
                htmlFor="tax-class"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('products.taxClass')}
              </label>
              <select
                id="tax-class"
                value={rateForm.class}
                onChange={(e) => onRateFormChange({ ...rateForm, class: e.target.value })}
                className="input w-full"
              >
                {taxClasses.map((tc) => (
                  <option key={tc.slug} value={tc.slug}>
                    {tc.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="tax-priority"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
              >
                {tx('manage.priority')}
              </label>
              <input
                id="tax-priority"
                type="number"
                value={rateForm.priority}
                onChange={(e) =>
                  onRateFormChange({
                    ...rateForm,
                    priority: e.target.value === '' ? '' : parseInt(e.target.value),
                  })
                }
                className="input w-full"
                onBlur={() =>
                  rateForm.priority === '' && onRateFormChange({ ...rateForm, priority: 1 })
                }
                min={1}
              />
            </div>
            <div className="flex items-center gap-6 pt-6">
              <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={rateForm.compound}
                  onChange={(e) => onRateFormChange({ ...rateForm, compound: e.target.checked })}
                  className="rounded-lg border-gray-300 dark:border-gray-600 text-blue-600 focus:ring-blue-500"
                />
                {tx('manage.compound')}
              </label>
              <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={rateForm.shipping}
                  onChange={(e) => onRateFormChange({ ...rateForm, shipping: e.target.checked })}
                  className="rounded-lg border-gray-300 dark:border-gray-600 text-blue-600 focus:ring-blue-500"
                />
                {tx('manage.applyToShipping')}
              </label>
            </div>
          </div>
          <div className="flex items-center gap-3 pt-2">
            <button onClick={onSaveRate} disabled={saving} className="btn btn-primary">
              <Save className="w-4 h-4" />
              {saving
                ? tx('products.saving')
                : editingRateId
                  ? tx('products.update')
                  : tx('products.create')}
            </button>
            <button onClick={onCancelRateForm} className="btn btn-secondary">
              <X className="w-4 h-4" />
              {tx('pos.cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Rates Table */}
      {filteredRates.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title={tx('manage.noTaxRatesFound')}
          description={tx('manage.createTaxRatesForYour')}
          actionLabel="Add Tax Rate"
          onAction={onCreateRate}
        />
      ) : (
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="bg-gray-50 dark:bg-gray-700/50 border-b border-gray-200 dark:border-gray-700">
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase"
                >
                  {tx('analytics.country')}
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase"
                >
                  {tx('manage.state')}
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase"
                >
                  {tx('manage.rate3')}
                </th>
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
                  {tx('manage.class')}
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase"
                >
                  {tx('manage.priority')}
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase"
                >
                  {tx('manage.options')}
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
              {filteredRates.map((rate) => (
                <tr
                  key={rate.id}
                  className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                >
                  <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-white">
                    {rate.country || '*'}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">
                    {rate.state || '*'}
                  </td>
                  <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-white">
                    {parseFloat(rate.rate).toFixed(4)}%
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-900 dark:text-white">
                    {rate.name}
                    {rate._pending && <PendingBadge />}
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-300">
                      {rate.class || 'standard'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">
                    {rate.priority}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {rate.compound && (
                        <span className="text-xs bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-400 px-1.5 py-0.5 rounded-full">
                          {tx('manage.compound')}
                        </span>
                      )}
                      {rate.shipping && (
                        <span className="text-xs bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 px-1.5 py-0.5 rounded-full">
                          {tx('orders.shipping')}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <button onClick={() => onEditRate(rate)} className="btn-icon btn-icon-sm">
                        <Edit className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => onDeleteRate(rate.id)}
                        className="btn-icon btn-icon-sm hover:text-red-600 dark:hover:text-red-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default TaxRatesTab;
