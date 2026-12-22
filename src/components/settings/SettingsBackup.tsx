import { getAppLocale } from '../../utils/dateTime';
import { memo, useState, useRef } from 'react';
import { HardDrive, AlertTriangle, Download, Upload, X } from 'lucide-react';
import Modal from '../Modal';
import { t, tx } from '../../utils/i18n';
import useAppSettings from '../../stores/appSettingsStore';
import type { Language } from '../../utils/i18n';
import {
  createBackup,
  downloadBackup,
  unsyncedWork,
  readBackupFile,
  restoreBackup,
  encryptCredentials,
  decryptCredentials,
} from '../../utils/backup';
import type { BackupData } from '../../utils/backup';
import { settled, secureStorageFailed } from '../../utils/secureStorage';
import useOffline from '../../stores/offlineStore';
import useStoreConfig from '../../stores/storeConfigStore';
import type { ToastType } from '../../types/ui';

interface SettingsBackupProps {
  language: Language;
  showToast: (msg: string, type?: ToastType) => void;
  /** First run: only restore, with the note for users coming from the old Electron app. */
  restoreOnly?: boolean;
}

/** Reload after a pause for the toast, but only once the (async) secure-storage writes have landed. */
export const reloadWhenSaved = (ms: number, onFailed?: () => void): void => {
  setTimeout(
    () =>
      void settled().then(() => {
        // A failed write means the restored state is not on disk: reloading would lose it silently.
        if (secureStorageFailed()) onFailed?.();
        else window.location.reload();
      }),
    ms
  );
};

const SettingsBackup = memo(function SettingsBackup({
  language,
  showToast,
  restoreOnly = false,
}: SettingsBackupProps) {
  const bg = language === 'bg';
  const csvSep = useAppSettings((s) => s.csvExcelSepLine);
  const setCsvSep = useAppSettings((s) => s.setCsvExcelSepLine);
  // Queued operations include POS sales; this also re-reads the POS list when the queue changes.
  const queued = useOffline((st) => st.pendingOperations.length);
  const unsynced = queued > 0 ? unsyncedWork() : { operations: 0, posSales: 0 };
  const unsyncedText = bg
    ? `${unsynced.operations} несинхронизирани операции (${unsynced.posSales} POS продажби). Синхронизирай ги преди преминаване към друг компютър или версия.`
    : `${unsynced.operations} operations are not synced yet (${unsynced.posSales} POS sales). Sync them before moving to another computer or version.`;
  const [includeProducts, setIncludeProducts] = useState(false);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [showRestoreConfirm, setShowRestoreConfirm] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<BackupData | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const saveFailed = (): void =>
    showToast(
      bg
        ? 'Данните не можаха да се запишат сигурно (ключодържател). Не презареждам: опитай отново.'
        : 'The restored data could not be saved securely (keychain). Not reloading: try again.',
      'error'
    );

  const handleCreateBackup = async (): Promise<void> => {
    setIsBackingUp(true);
    try {
      let backup = createBackup({ includeProducts });
      if (passphrase) backup = await encryptCredentials(backup, passphrase);
      downloadBackup(backup);
      const left = unsyncedWork();
      if (left.operations > 0) {
        showToast(
          `${t('backupSuccess', language)} ${
            bg
              ? `Внимание: ${left.operations} операции (${left.posSales} POS продажби) още не са синхронизирани.`
              : `Warning: ${left.operations} operations (${left.posSales} POS sales) are not synced yet.`
          }`,
          'warning'
        );
      } else {
        showToast(t('backupSuccess', language), 'success');
      }
    } catch {
      showToast(t('error', language), 'error');
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const backup = await readBackupFile(file);
      setPendingRestore(backup);
      setRestorePassphrase('');
      setShowRestoreConfirm(true);
    } catch {
      showToast(t('invalidBackupFile', language), 'error');
    }
  };

  const handleConfirmRestore = async (): Promise<void> => {
    if (!pendingRestore) return;

    let toRestore = pendingRestore;
    if (pendingRestore.data.encryptedCredentials) {
      try {
        toRestore = await decryptCredentials(pendingRestore, restorePassphrase);
      } catch {
        showToast(language === 'bg' ? 'Грешна парола' : 'Wrong passphrase', 'error');
        return; // keep the dialog open to retry
      }
    }

    setIsRestoring(true);
    setShowRestoreConfirm(false);

    try {
      const result = restoreBackup(toRestore);
      const keyless = useStoreConfig.getState().stores.filter((st) => !st.consumerKey).length;

      if (result.success && keyless > 0) {
        // The file had no API keys (made without a passphrase): never leave the stores silently broken.
        showToast(
          bg
            ? `${keyless} магазина нямат API ключове (backup без парола). Въведи ги отново в Магазини.`
            : `${keyless} store(s) have no API keys (backup made without a passphrase). Enter them again under Stores.`,
          'warning'
        );
        reloadWhenSaved(4000, saveFailed);
      } else if (result.success) {
        showToast(t('restoreSuccess', language), 'success');
        reloadWhenSaved(1500, saveFailed);
      } else if (result.restored.length > 0) {
        showToast(
          `${t('restorePartialSuccess', language)}: ${result.errors.join(', ')}`,
          'warning'
        );
        reloadWhenSaved(2500, saveFailed);
      } else {
        showToast(t('restoreError', language), 'error');
      }
    } catch {
      showToast(t('restoreError', language), 'error');
    } finally {
      setIsRestoring(false);
      setPendingRestore(null);
    }
  };

  return (
    <>
      <section className="bg-white dark:bg-gray-800 rounded-xl p-6 border border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-3 mb-2">
          <HardDrive className="w-5 h-5 text-gray-500" />
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            {t('backupRestore', language)}
          </h2>
        </div>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-4 ml-8">
          {t('backupRestoreDescription', language)}
        </p>

        {!restoreOnly && (
          <label className="flex items-start gap-3 mb-4 ml-8 text-sm text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              className="mt-1"
              checked={csvSep}
              onChange={(e) => setCsvSep(e.target.checked)}
            />
            <span>{tx('settings.csvExcelSepLine')}</span>
          </label>
        )}

        <div className="flex items-start gap-2 p-3 mb-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
          <p className="text-sm text-amber-700 dark:text-amber-300">
            {restoreOnly
              ? bg
                ? 'Идваш от старата (Electron) версия? Запазените магазини и API ключове не могат да се прочетат от това приложение: пазени са криптирани с ключ на старото. Възстанови ги от backup, направен със старата версия (с парола, за да включва API ключовете).'
                : "Coming from the old (Electron) version? Its saved stores and API keys cannot be read by this app: they were encrypted with the old app's own key. Restore them from a backup made with the old version (with a passphrase, so it includes the API keys)."
              : t('backupWarningCredentials', language)}
          </p>
        </div>

        {unsynced.operations > 0 && !restoreOnly && (
          <div
            role="alert"
            className="flex items-start gap-2 p-3 mb-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg"
          >
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
            <p className="text-sm text-amber-700 dark:text-amber-300">{unsyncedText}</p>
          </div>
        )}

        <div className="space-y-4">
          {!restoreOnly && (
            <>
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-medium text-gray-900 dark:text-white">
                    {t('createBackup', language)}
                  </p>
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    {t('createBackupDescription', language)}
                  </p>
                </div>
                <button
                  onClick={handleCreateBackup}
                  disabled={isBackingUp}
                  className="btn btn-primary"
                >
                  <Download className="w-4 h-4" />
                  {t('createBackup', language)}
                </button>
              </div>

              <label htmlFor="settings-backup-passphrase" className="flex flex-col gap-1 ml-4">
                <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                  {language === 'bg'
                    ? 'Парола за криптиране на API ключовете (по избор)'
                    : 'Passphrase to encrypt API keys (optional)'}
                </span>
                <input
                  id="settings-backup-passphrase"
                  type="password"
                  autoComplete="new-password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  className="input"
                />
              </label>

              <label
                htmlFor="settings-include-products"
                className="flex items-center gap-3 ml-4 cursor-pointer"
              >
                <input
                  id="settings-include-products"
                  type="checkbox"
                  aria-label={t('includeProducts', language)}
                  checked={includeProducts}
                  onChange={(e) => setIncludeProducts(e.target.checked)}
                  className="w-4 h-4 rounded-lg border-gray-300 text-blue-600 focus:ring-blue-500"
                />
                <div>
                  <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                    {t('includeProducts', language)}
                  </span>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {t('includeProductsDescription', language)}
                  </p>
                </div>
              </label>
            </>
          )}

          <div className={restoreOnly ? '' : 'border-t border-gray-200 dark:border-gray-700 pt-4'}>
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium text-gray-900 dark:text-white">
                  {t('restoreFromBackup', language)}
                </p>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {t('restoreFromBackupDescription', language)}
                </p>
              </div>
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={isRestoring}
                className="btn btn-secondary"
              >
                <Upload className="w-4 h-4" />
                {t('restoreFromBackup', language)}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                onChange={handleFileSelect}
                className="hidden"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Restore Confirmation Modal */}
      {showRestoreConfirm && pendingRestore && (
        <Modal
          onClose={() => {
            setShowRestoreConfirm(false);
            setPendingRestore(null);
          }}
          className="modal-panel p-6 w-full max-w-md"
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              {t('restoreConfirmTitle', language)}
            </h3>
            <button
              onClick={() => {
                setShowRestoreConfirm(false);
                setPendingRestore(null);
              }}
              className="btn-icon"
            >
              <X className="w-5 h-5 text-gray-400" />
            </button>
          </div>

          <p className="text-gray-600 dark:text-gray-400 mb-4">
            {t('restoreConfirmMessage', language)}
          </p>

          {pendingRestore.data.encryptedCredentials && (
            <label htmlFor="settings-restore-passphrase" className="flex flex-col gap-1 mb-4">
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {language === 'bg' ? 'Парола на backup-а' : 'Backup passphrase'}
              </span>
              <input
                id="settings-restore-passphrase"
                type="password"
                autoComplete="off"
                value={restorePassphrase}
                onChange={(e) => setRestorePassphrase(e.target.value)}
                className="input"
              />
            </label>
          )}

          <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3 mb-4 text-sm space-y-1">
            <p className="text-gray-600 dark:text-gray-400">
              <span className="font-medium text-gray-900 dark:text-white">
                {language === 'bg' ? 'Дата' : 'Date'}:
              </span>{' '}
              {new Date(pendingRestore.createdAt).toLocaleString(getAppLocale())}
            </p>
            <p className="text-gray-600 dark:text-gray-400">
              <span className="font-medium text-gray-900 dark:text-white">
                {language === 'bg' ? 'Магазини' : 'Stores'}:
              </span>{' '}
              {pendingRestore.storesCount}
            </p>
            <p className="text-gray-600 dark:text-gray-400">
              <span className="font-medium text-gray-900 dark:text-white">
                {language === 'bg' ? 'Включва продукти' : 'Includes products'}:
              </span>{' '}
              {pendingRestore.includesProducts
                ? language === 'bg'
                  ? 'Да'
                  : 'Yes'
                : language === 'bg'
                  ? 'Не'
                  : 'No'}
            </p>
          </div>

          <div className="flex gap-3">
            <button
              onClick={() => {
                setShowRestoreConfirm(false);
                setPendingRestore(null);
              }}
              className="btn btn-secondary flex-1"
            >
              {t('cancel', language)}
            </button>
            <button
              onClick={handleConfirmRestore}
              className="btn flex-1 bg-amber-600 text-white hover:bg-amber-700"
            >
              {t('confirm', language)}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
});

export default SettingsBackup;
