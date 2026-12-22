import { useState, ReactElement } from 'react';
import { X, Upload } from 'lucide-react';
import { useStoreConfig, useCache } from '../stores';
import useActivityLog from '../stores/activityLogStore';
import useOnlineStatus from '../hooks/useOnlineStatus';
import WooCommerceService from '../services/woocommerce';
import { autoMapHeaders, chunk, detectDelimiter, parseCSV } from '../utils/csvImport';
import {
  CUSTOMER_IMPORT_FIELDS,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  computeCustomerImportDiff,
  type CustomerColumnMapping,
  type CustomerImportAction,
} from '../utils/customerImport';
import type { WooCommerceCustomer } from '../types';
import Modal from './Modal';
import { tx } from '../utils/i18n';

interface Props {
  onClose: () => void;
  /** Called after a write that changed something (refresh the list). */
  onImported: () => void;
  showToast: (message: string, type: 'success' | 'error' | 'info' | 'warning') => void;
}

const BADGE: Record<CustomerImportAction, string> = {
  create: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  update: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
  unchanged: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
  skipped: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300',
  invalid: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
};

interface BatchItem {
  error?: { code?: string; message?: string } | string;
}
const errText = (e: BatchItem['error']): string =>
  typeof e === 'string' ? e : [e?.code, e?.message].filter(Boolean).join(': ');

/** Pick file -> map columns -> dry-run preview -> apply in batches of 100. All cell text is rendered as plain text. */
export default function CustomerImportModal({
  onClose,
  onImported,
  showToast,
}: Props): ReactElement {
  const getCurrentStore = useStoreConfig((s) => s.getCurrentStore);
  const logActivity = useActivityLog((s) => s.logActivity);
  const { isOnline } = useOnlineStatus();
  const [rows, setRows] = useState<string[][] | null>(null);
  const [mapping, setMapping] = useState<CustomerColumnMapping | null>(null);
  const [step, setStep] = useState<'map' | 'preview'>('map');
  const [existing, setExisting] = useState<WooCommerceCustomer[] | null>(null);
  const [allowCreate, setAllowCreate] = useState(false);
  const [loadingPct, setLoadingPct] = useState<number | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  // rows already written: a retry after a partial failure resends only the rest
  const [doneRows, setDoneRows] = useState<Set<number>>(new Set());
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const [error, setError] = useState('');

  const handleFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setRows(null);
    setStep('map');
    setRowErrors({});
    setDoneRows(new Set());
    setExisting(null);
    if (file.size > MAX_IMPORT_BYTES) {
      setError(tx('manage.ciTooBig', MAX_IMPORT_BYTES / 1024 / 1024));
      return;
    }
    try {
      const text = await file.text();
      if (text.length > MAX_IMPORT_BYTES) {
        setError(tx('manage.ciTooBig', MAX_IMPORT_BYTES / 1024 / 1024));
        return;
      }
      const parsed = parseCSV(text, detectDelimiter(text));
      if (parsed.length - 1 > MAX_IMPORT_ROWS) {
        setError(tx('manage.ciTooManyRows', MAX_IMPORT_ROWS));
        return;
      }
      if (parsed.length < 2) {
        setError(tx('manage.ciNoData'));
        return;
      }
      setError('');
      setRows(parsed);
      setMapping(autoMapHeaders(parsed[0] ?? [], CUSTOMER_IMPORT_FIELDS));
    } catch {
      setError(tx('manage.ciReadFailed'));
    }
  };

  const goPreview = async (): Promise<void> => {
    const store = getCurrentStore();
    if (!store || loadingPct !== null) return;
    if (!isOnline) {
      setError(tx('manage.ciOffline'));
      return;
    }
    if (!existing) {
      setLoadingPct(0);
      try {
        const res = await new WooCommerceService(store).getAllCustomers({}, (p) =>
          setLoadingPct(Math.round(p.progress))
        );
        if (!res.success) {
          setError(tx('manage.ciLoadFailed', res.error));
          return;
        }
        setExisting(res.data);
      } finally {
        setLoadingPct(null);
      }
    }
    setError('');
    setStep('preview');
  };

  const diff =
    rows && mapping && existing && step === 'preview'
      ? computeCustomerImportDiff(rows, mapping, existing, { allowCreate })
      : [];
  const toRun = diff.filter(
    (d) => (d.action === 'create' || d.action === 'update') && !doneRows.has(d.line)
  );
  const count = (a: CustomerImportAction): number => diff.filter((d) => d.action === a).length;

  const run = async (): Promise<void> => {
    const store = getCurrentStore();
    if (!store || progress || toRun.length === 0) return;
    const service = new WooCommerceService(store);
    const total = toRun.length;
    const errs: Record<number, string> = {};
    const done = new Set(doneRows);
    let failed = 0;
    let created = 0;
    let updated = 0;
    setProgress({ done: 0, total });
    for (const part of chunk(toRun, 100)) {
      const creates = part.filter((r) => r.action === 'create');
      const updates = part.filter((r) => r.action === 'update');
      const res = await service.batchCustomers({
        create: creates.map((r) => r.payload),
        update: updates.map((r) => ({ id: r.id as number, ...r.payload })),
      });
      const settle = (
        list: typeof part,
        items: BatchItem[] | undefined,
        isCreate: boolean
      ): void => {
        list.forEach((r, i) => {
          const item = res.success ? items?.[i] : undefined;
          const msg = !res.success
            ? res.error
            : !item
              ? tx('manage.ciNoResult')
              : item.error
                ? errText(item.error)
                : '';
          if (msg) {
            failed++;
            errs[r.line] = msg;
          } else {
            done.add(r.line);
            if (isCreate) created++;
            else updated++;
          }
        });
      };
      settle(creates, res.success ? (res.data.create as BatchItem[] | undefined) : undefined, true);
      settle(
        updates,
        res.success ? (res.data.update as BatchItem[] | undefined) : undefined,
        false
      );
      setProgress((p) => ({ done: Math.min((p?.done ?? 0) + part.length, total), total }));
    }
    setProgress(null);
    setRowErrors(errs);
    setDoneRows(done);
    if (created + updated > 0) {
      void useCache.getState().clearCacheForType('customers');
      logActivity({
        action: 'customers_imported',
        entityType: 'system',
        storeId: store.id,
        storeName: store.name,
        details: tx('manage.ciLog', created, updated),
      });
      onImported();
    }
    if (failed > 0) {
      showToast(tx('manage.ciFailed', failed, total), 'error');
    } else {
      showToast(tx('manage.ciDone', total), 'success');
      onClose();
    }
  };

  const cls = 'input input-sm';
  const emailMapped = !!mapping && mapping.email >= 0;

  return (
    <Modal
      onClose={onClose}
      closeOnBackdrop={false}
      closeOnEscape={!progress}
      aria-label={tx('manage.ciTitle')}
      className="modal-panel w-full max-w-4xl max-h-[90vh] mx-4 overflow-hidden flex flex-col"
    >
      <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-700">
        <h2 className="modal-title">{tx('manage.ciTitle')}</h2>
        <button onClick={onClose} disabled={!!progress} aria-label="×" className="btn-icon">
          <X className="w-6 h-6" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-4 text-sm text-gray-700 dark:text-gray-300">
        <label className="flex items-center gap-2">
          <Upload className="w-4 h-4" />
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => void handleFile(e.target.files?.[0])}
            aria-label={tx('manage.ciFile')}
          />
        </label>
        {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
        {loadingPct !== null && <p>{tx('manage.ciLoading', loadingPct)}</p>}

        {rows && mapping && step === 'map' && (
          <div className="space-y-2">
            <p>{tx('manage.ciMatch')}</p>
            {CUSTOMER_IMPORT_FIELDS.map(({ field, label }) => (
              <div key={field} className="flex items-center gap-3">
                <span className="w-36">
                  {label}
                  {field === 'email' ? ' *' : ''}
                </span>
                <select
                  aria-label={label}
                  className={cls}
                  value={mapping[field]}
                  onChange={(e) => setMapping({ ...mapping, [field]: Number(e.target.value) })}
                >
                  <option value={-1}>{tx('manage.ciNotImported')}</option>
                  {(rows[0] ?? []).map((h, i) => (
                    <option key={i} value={i}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}

        {step === 'preview' && (
          <>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={allowCreate}
                disabled={!!progress}
                onChange={(e) => setAllowCreate(e.target.checked)}
              />
              {tx('manage.ciCreate')}
            </label>
            <p className="text-yellow-700 dark:text-yellow-400">{tx('manage.ciCreateWarning')}</p>
            <p>
              {tx(
                'manage.ciSummary',
                count('create'),
                count('update'),
                count('unchanged'),
                count('skipped'),
                count('invalid')
              )}
            </p>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-700 text-left text-gray-500 dark:text-gray-400">
                  <th scope="col" className="py-2 pr-3">
                    {tx('manage.ciLine')}
                  </th>
                  <th scope="col" className="pr-3">
                    {tx('manage.ciEmail')}
                  </th>
                  <th scope="col" className="pr-3">
                    {tx('manage.ciAction')}
                  </th>
                  <th scope="col">{tx('manage.ciChanges')}</th>
                </tr>
              </thead>
              <tbody>
                {diff
                  .filter((d) => d.action !== 'unchanged')
                  .map((d) => (
                    <tr
                      key={d.line}
                      className="border-b border-gray-100 dark:border-gray-700 align-top"
                    >
                      <td className="py-2 pr-3">{d.line}</td>
                      <td className="pr-3 break-all">{d.email}</td>
                      <td className="pr-3">
                        <span className={`px-2 py-0.5 rounded-full text-xs ${BADGE[d.action]}`}>
                          {d.action}
                        </span>
                      </td>
                      <td className="break-all">
                        {d.errors.map((e, i) => (
                          <div key={i} className="text-red-600 dark:text-red-400">
                            {e}
                          </div>
                        ))}
                        {rowErrors[d.line] && (
                          <div className="text-red-600 dark:text-red-400">{rowErrors[d.line]}</div>
                        )}
                        {(d.action === 'update' || d.action === 'create') &&
                          d.changes.map((c) => (
                            <div key={c.field}>
                              {c.field}:{' '}
                              {d.action === 'update' && (
                                <>
                                  <span className="line-through opacity-60">{c.from || '—'}</span>{' '}
                                  →{' '}
                                </>
                              )}
                              {c.to}
                            </div>
                          ))}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </>
        )}

        {progress && (
          <div>
            <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded-lg">
              <div
                className="h-2 bg-blue-600 rounded-lg"
                style={{ width: `${(progress.done / Math.max(progress.total, 1)) * 100}%` }}
              />
            </div>
            <p className="mt-1">
              {progress.done} / {progress.total}
            </p>
          </div>
        )}
      </div>

      <div className="flex justify-end gap-3 p-6 border-t border-gray-200 dark:border-gray-700">
        {step === 'preview' && (
          <button
            onClick={() => setStep('map')}
            disabled={!!progress}
            className="btn btn-secondary"
          >
            {tx('manage.ciBack')}
          </button>
        )}
        {rows && step === 'map' && (
          <button
            onClick={() => void goPreview()}
            disabled={!emailMapped || loadingPct !== null}
            className="btn btn-primary"
          >
            {tx('manage.ciPreview')}
          </button>
        )}
        {step === 'preview' && (
          <button
            onClick={() => void run()}
            disabled={!!progress || toRun.length === 0}
            className="btn btn-primary"
          >
            {tx('manage.ciApply', toRun.length)}
          </button>
        )}
      </div>
    </Modal>
  );
}
