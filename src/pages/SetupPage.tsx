import React, { useState } from 'react';
import { confirmAction } from '../components/confirmAction';
import { useStoreConfig } from '../stores';
import WooCommerceService from '../services/woocommerce';
import { Store, Trash2, Edit2, Plus, X, ExternalLink, CheckCircle } from 'lucide-react';
import type { WooCommerceStore } from '../types';
import NumberInput from '../components/NumberInput';
import appIcon from '../../assets/icon.svg';
import { tx, enSuffix, wordLabel } from '../utils/i18n';
import { useToast } from '../hooks/useToast';
import ToastContainer from '../components/ToastContainer';
import SettingsBackup from '../components/settings/SettingsBackup';
import useAppSettings from '../stores/appSettingsStore';

interface FormData {
  name: string;
  url: string;
  consumerKey: string;
  consumerSecret: string;
}

function SetupPage(): React.ReactElement {
  const addStore = useStoreConfig((state) => state.addStore);
  const stores = useStoreConfig((state) => state.stores);
  const removeStore = useStoreConfig((state) => state.removeStore);
  const updateStore = useStoreConfig((state) => state.updateStore);

  const [formData, setFormData] = useState<FormData>({
    name: '',
    url: '',
    consumerKey: '',
    consumerSecret: '',
  });

  const [editingStoreId, setEditingStoreId] = useState<string | null>(null);
  const [editFormData, setEditFormData] = useState<FormData>({
    name: '',
    url: '',
    consumerKey: '',
    consumerSecret: '',
  });
  const [editPosInfiniteScroll, setEditPosInfiniteScroll] = useState<boolean>(true);
  const [editRetryDelaySeconds, setEditRetryDelaySeconds] = useState<number>(60);
  const [testing, setTesting] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [success, setSuccess] = useState<string>('');
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const { toasts, showToast, removeToast } = useToast();
  const language = useAppSettings((state) => state.language);

  // First run: nothing to list, so the form is the page.
  const isFirstRun = stores.length === 0;
  const isFormOpen = isFirstRun || showAddForm || editingStoreId !== null;
  const values = editingStoreId ? editFormData : formData;
  const keysUrl = /^https:\/\/[^/\s]+\.[^/\s]+/.test(values.url)
    ? `${values.url.replace(/\/+$/, '')}/wp-admin/admin.php?page=wc-settings&tab=advanced&section=keys`
    : null;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
    setError('');
    setSuccess('');
  };

  const handleEditChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    setEditFormData({
      ...editFormData,
      [e.target.name]: e.target.value,
    });
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setTesting(true);

    try {
      // Test the connection
      const service = new WooCommerceService(formData as unknown as WooCommerceStore);
      const result = await service.testConnection();

      if (result.success) {
        // Add the store with currency info from WooCommerce settings
        addStore({
          ...formData,
          currency: result.data.settings?.currency,
          currencySymbol: result.data.settings?.currency_symbol,
        });
        setSuccess(tx('rest.storeAddedSuccessfully'));
        setFormData({
          name: '',
          url: '',
          consumerKey: '',
          consumerSecret: '',
        });
        setShowAddForm(false);

        // Clear success message after 3 seconds
        setTimeout(() => {
          setSuccess('');
        }, 3000);
      } else {
        setError(tx('manage.connectionFailed2', result.error));
      }
    } catch (err) {
      setError(tx('orders.error', err instanceof Error ? err.message : wordLabel('Unknown error')));
    } finally {
      setTesting(false);
    }
  };

  const handleDeleteStore = async (id: string): Promise<void> => {
    const ok = await confirmAction({
      title: tx('common.remove'),
      message: tx('manage.areYouSureYouWant6'),
      confirmLabel: tx('common.remove'),
    });
    if (ok) {
      removeStore(id);
    }
  };

  const handleEditStore = (store: WooCommerceStore): void => {
    setEditingStoreId(store.id);
    setEditFormData({
      name: store.name,
      url: store.url,
      consumerKey: store.consumerKey,
      consumerSecret: store.consumerSecret,
    });
    setEditPosInfiniteScroll(store.loadingSettings?.posInfiniteScroll !== false);
    setEditRetryDelaySeconds(store.loadingSettings?.retryDelaySeconds ?? 60);
  };

  const handleSaveEdit = async (storeId: string): Promise<void> => {
    setTesting(true);
    setError('');

    try {
      // Test the connection with updated credentials
      const service = new WooCommerceService(editFormData as unknown as WooCommerceStore);
      const result = await service.testConnection();

      if (result.success) {
        // Get current store to preserve existing loadingSettings
        const currentStore = stores.find((s) => s.id === storeId);
        const currentLoadingSettings = currentStore?.loadingSettings || {
          batchSize: 50,
          batchDelay: 500,
        };

        updateStore(storeId, {
          ...editFormData,
          loadingSettings: {
            ...currentLoadingSettings,
            posInfiniteScroll: editPosInfiniteScroll,
            retryDelaySeconds: editRetryDelaySeconds,
          },
          // Update currency info from WooCommerce settings
          currency: result.data.settings?.currency,
          currencySymbol: result.data.settings?.currency_symbol,
        });
        setEditingStoreId(null);
        setSuccess(tx('rest.storeUpdatedSuccessfully'));
        setTimeout(() => {
          setSuccess('');
        }, 3000);
      } else {
        setError(tx('manage.connectionFailed2', result.error));
      }
    } catch (err) {
      setError(tx('orders.error', err instanceof Error ? err.message : wordLabel('Unknown error')));
    } finally {
      setTesting(false);
    }
  };

  const closeForm = (): void => {
    const empty = { name: '', url: '', consumerKey: '', consumerSecret: '' };
    setShowAddForm(false);
    setEditingStoreId(null);
    setFormData(empty);
    setEditFormData(empty);
    setError('');
  };

  const handleFormSubmit = (e: React.FormEvent<HTMLFormElement>): void => {
    if (!editingStoreId) {
      void handleSubmit(e);
      return;
    }
    e.preventDefault();
    void handleSaveEdit(editingStoreId);
  };

  const field = (
    id: string,
    label: string,
    name: keyof FormData,
    type: string,
    placeholder: string
  ): React.ReactElement => (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300"
      >
        {label}
      </label>
      <input
        id={id}
        type={type}
        name={name}
        value={values[name]}
        onChange={editingStoreId ? handleEditChange : handleChange}
        required
        spellCheck={false}
        placeholder={placeholder}
        className={`input w-full ${name.startsWith('consumer') ? 'font-mono' : ''}`}
      />
    </div>
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex items-center gap-3">
        {isFirstRun && <img src={appIcon} alt="" aria-hidden="true" className="h-11 w-11" />}
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
            {isFirstRun ? 'StoreOS' : tx('common.stores')}
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {isFirstRun
              ? tx('manage.connectYourWoocommerceStoreTo')
              : tx(
                  'manage.storeConnected',
                  stores.length,
                  stores.length !== 1 ? enSuffix('s') : ''
                )}
          </p>
        </div>
        {!isFormOpen && (
          <button type="button" onClick={() => setShowAddForm(true)} className="btn btn-primary">
            <Plus className="h-4 w-4" />
            {tx('common.addStore')}
          </button>
        )}
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/30 dark:text-red-400"
        >
          {error}
        </div>
      )}

      {success && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800 dark:border-green-800 dark:bg-green-900/30 dark:text-green-400"
        >
          <CheckCircle className="h-4 w-4" />
          {success}
        </div>
      )}

      {!isFirstRun && (
        <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white dark:divide-gray-700 dark:border-gray-700 dark:bg-gray-800">
          {stores.map((store) => (
            <li key={store.id} className="flex items-center gap-3 p-4">
              <Store className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-gray-900 dark:text-white">{store.name}</p>
                <p className="truncate text-sm text-gray-500 dark:text-gray-400">{store.url}</p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-green-700 dark:text-green-400">
                <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
                {tx('manage.connected')}
              </span>
              <div className="flex items-center">
                <a
                  href={store.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-icon"
                  title={tx('manage.openStore')}
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
                <button
                  type="button"
                  onClick={() => handleEditStore(store)}
                  className="btn-icon"
                  title={tx('manage.editStore')}
                >
                  <Edit2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteStore(store.id)}
                  className="btn-icon hover:text-red-600 dark:hover:text-red-400"
                  title={tx('manage.removeStore')}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {isFormOpen && (
        <section className="grid overflow-hidden rounded-xl border border-gray-200 bg-white md:grid-cols-[3fr_2fr] dark:border-gray-700 dark:bg-gray-800">
          <form onSubmit={handleFormSubmit} className="space-y-4 p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                {editingStoreId ? tx('manage.editStore2') : tx('manage.addNewStore')}
              </h2>
              {!isFirstRun && (
                <button
                  type="button"
                  onClick={closeForm}
                  className="btn-icon"
                  aria-label={tx('pos.close')}
                >
                  <X className="h-5 w-5" />
                </button>
              )}
            </div>

            {field(
              editingStoreId ? 'edit-store-name' : 'store-name',
              'Store Name',
              'name',
              'text',
              'My Store'
            )}
            {field(
              editingStoreId ? 'edit-store-url' : 'store-url',
              'Store URL',
              'url',
              'url',
              'https://yourstore.com'
            )}
            {field(
              editingStoreId ? 'edit-consumer-key' : 'consumer-key',
              'Consumer Key',
              'consumerKey',
              'text',
              'ck_...'
            )}
            {field(
              editingStoreId ? 'edit-consumer-secret' : 'consumer-secret',
              'Consumer Secret',
              'consumerSecret',
              'password',
              'cs_...'
            )}

            {editingStoreId && (
              <div className="space-y-4 border-t border-gray-200 pt-4 dark:border-gray-700">
                <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300">
                  {tx('manage.posSettings')}
                </h4>

                {/* Infinite scroll toggle */}
                {/* eslint-disable-next-line jsx-a11y/label-has-associated-control */}
                <label
                  htmlFor="pos-infinite-scroll"
                  className="flex items-center gap-3 cursor-pointer"
                >
                  <div className="relative">
                    <input
                      id="pos-infinite-scroll"
                      type="checkbox"
                      checked={editPosInfiniteScroll}
                      onChange={(e) => setEditPosInfiniteScroll(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-gray-200 dark:bg-gray-600 rounded-full peer peer-checked:bg-blue-600 transition-colors"></div>
                    <div className="absolute left-1 top-1 w-4 h-4 bg-white rounded-full transition-transform peer-checked:translate-x-5"></div>
                  </div>
                  <div>
                    <span className="text-sm font-medium text-gray-900 dark:text-white">
                      {tx('manage.autoLoad')}
                    </span>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {tx('manage.loadsMoreProductsOnScroll')}
                    </p>
                  </div>
                </label>

                {/* Retry delay setting */}
                <div>
                  <label
                    htmlFor="retry-delay"
                    className="block text-sm font-medium text-gray-900 dark:text-white mb-1"
                  >
                    {tx('manage.retryDelay')}
                  </label>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                    {tx('manage.secondsBeforeRetryingAFailed')}
                  </p>
                  <div className="flex items-center gap-3">
                    <NumberInput
                      id="retry-delay"
                      min={15}
                      max={300}
                      fallback={60}
                      value={editRetryDelaySeconds}
                      onValueChange={setEditRetryDelaySeconds}
                      className="input w-24"
                    />
                    <span className="text-sm text-gray-500 dark:text-gray-400">
                      {tx('manage.seconds')}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="flex gap-3 pt-2">
              <button type="submit" disabled={testing} className="btn btn-primary">
                {editingStoreId
                  ? testing
                    ? tx('products.saving')
                    : tx('products.saveChanges')
                  : testing
                    ? tx('manage.testingConnection')
                    : tx('common.addStore')}
              </button>
              {!isFirstRun && (
                <button type="button" onClick={closeForm} className="btn btn-secondary">
                  {tx('pos.cancel')}
                </button>
              )}
            </div>
          </form>

          <aside className="border-t border-gray-200 bg-gray-50 p-6 text-sm text-gray-600 md:border-t-0 md:border-l dark:border-gray-700 dark:bg-gray-900/40 dark:text-gray-400">
            <h3 className="mb-3 font-semibold text-gray-900 dark:text-white">
              {tx('manage.howToGetApiCredentials')}
            </h3>
            <ol className="list-decimal space-y-2 pl-4">
              <li>{tx('manage.inYourWordpressAdminOpen')}</li>
              <li>{tx('manage.clickAddKey')}</li>
              <li>{tx('manage.addADescriptionAndChoose')}</li>
              <li>{tx('manage.copyTheConsumerKeyAnd')}</li>
            </ol>
            {keysUrl ? (
              <a
                href={keysUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary mt-4"
              >
                <ExternalLink className="h-4 w-4" />
                {tx('manage.openKeySettings')}
              </a>
            ) : (
              <p className="mt-4 text-gray-500">{tx('manage.enterYourStoreUrlTo')}</p>
            )}
          </aside>
        </section>
      )}

      {isFirstRun && <SettingsBackup restoreOnly language={language} showToast={showToast} />}
      <ToastContainer toasts={toasts} removeToast={removeToast} />

      <footer className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
        <span>
          {tx('manage.madeBy')}
          <a
            href="https://openwpclub.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 hover:underline dark:text-blue-400"
          >
            OpenWPClub.com
          </a>
        </span>
        <span className="flex items-center gap-4">
          <a
            href="https://github.com/Open-WP-Club/StoreOS"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:underline"
          >
            GitHub
          </a>
          <span>{tx('manage.version2', __APP_VERSION__)}</span>
        </span>
      </footer>
    </div>
  );
}

export default SetupPage;
