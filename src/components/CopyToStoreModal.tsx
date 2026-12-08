import { useState, type ReactElement } from 'react';
import Modal from './Modal';
import WooCommerceService from '../services/woocommerce';
import { useStoreConfig } from '../stores';
import {
  executeCouponCopy,
  executeProductCopy,
  fetchAllCategories,
  loadProductTargetContext,
  planCategories,
  previewProductCopy,
  summarizeCopy,
  type CollisionMode,
  type CopyResult,
  type ProductCopyPreview,
} from '../utils/crossStoreCopy';
import type { Coupon, Product, Store } from '../types';
import { tx, enSuffix } from '../utils/i18n';

type Props =
  | { kind: 'products'; items: Product[]; sourceStore: Store; onClose: () => void }
  | { kind: 'coupons'; items: Coupon[]; sourceStore: Store; onClose: () => void };

export default function CopyToStoreModal(props: Props): ReactElement {
  const { kind, sourceStore, onClose } = props;
  const stores = useStoreConfig((s) => s.stores).filter((s) => s.id !== sourceStore.id);
  const [targetId, setTargetId] = useState<string>(stores[0]?.id ?? '');
  const [collision, setCollision] = useState<CollisionMode>('skip');
  const [createCats, setCreateCats] = useState(true);
  const [preview, setPreview] = useState<ProductCopyPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<CopyResult | null>(null);

  const target = stores.find((s) => s.id === targetId);
  const noun = kind === 'products' ? 'product' : 'coupon';

  const loadPreview = async (): Promise<void> => {
    if (!target || props.kind !== 'products') return;
    setBusy(true);
    setError('');
    const loaded = await loadProductTargetContext(new WooCommerceService(target));
    const src = await fetchAllCategories(new WooCommerceService(sourceStore));
    if (loaded.ok) {
      const plan = planCategories(
        src.ok ? src.data : [],
        loaded.categories,
        props.items.flatMap((p) => p.categories ?? [])
      );
      setPreview(previewProductCopy(props.items, loaded.ctx, plan));
    } else setError(tx('products.couldNotReadTheTarget', loaded.error));
    setBusy(false);
  };

  const run = async (): Promise<void> => {
    if (!target) return;
    setBusy(true);
    setError('');
    try {
      const source = new WooCommerceService(sourceStore);
      const tgt = new WooCommerceService(target);
      setResult(
        props.kind === 'products'
          ? await executeProductCopy({
              source,
              target: tgt,
              products: props.items,
              collision,
              createMissingCategories: createCats,
              onProgress: setProgress,
            })
          : await executeCouponCopy({
              source,
              target: tgt,
              coupons: props.items,
              collision,
              createMissingCategories: createCats,
            })
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : tx('products.copyFailed'));
    } finally {
      setBusy(false);
    }
  };

  const label = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1';

  return (
    <Modal
      onClose={onClose}
      closeOnEscape={!busy}
      closeOnBackdrop={!busy}
      aria-label={tx('products.copyToAnotherStore', kind)}
      className="modal-panel w-full max-w-lg max-h-[85vh] overflow-y-auto p-6"
    >
      <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
        {tx('products.copy', props.items.length, noun)}
        {props.items.length !== 1 ? enSuffix('s') : ''}
        {tx('products.toAnotherStore')}
      </h3>

      {stores.length === 0 ? (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {tx('products.addAnotherStoreInSetup')}
        </p>
      ) : result ? (
        <div className="space-y-2 text-sm text-gray-800 dark:text-gray-200">
          <p
            className={
              result.failed
                ? 'text-red-600 dark:text-red-400'
                : 'text-green-600 dark:text-green-400'
            }
          >
            {summarizeCopy(result)}
          </p>
          {result.messages.length > 0 && (
            <ul className="list-disc pl-5 max-h-48 overflow-y-auto text-gray-600 dark:text-gray-400">
              {result.messages.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <label className={label} htmlFor="copy-target">
              {tx('products.targetStore')}
            </label>
            <select
              id="copy-target"
              value={targetId}
              onChange={(e) => {
                setTargetId(e.target.value);
                setPreview(null);
              }}
              className="input w-full"
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className={label}>
              {tx('products.ifA')}
              {kind === 'products' ? tx('products.sku') : 'code'}
              {tx('products.alreadyExistsInTheTarget')}
            </span>
            {(['skip', 'update'] as const).map((m) => (
              <label
                key={m}
                className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200"
              >
                <input type="radio" checked={collision === m} onChange={() => setCollision(m)} />
                {m === 'skip' ? tx('products.skipIt') : tx('products.updateTheExistingOne')}
              </label>
            ))}
          </div>

          {
            <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
              <input
                type="checkbox"
                checked={createCats}
                onChange={(e) => setCreateCats(e.target.checked)}
              />
              {tx('products.createMissingCategoriesOtherwiseThey')}
            </label>
          }

          {kind === 'products' && (
            <div>
              <button
                onClick={() => void loadPreview()}
                disabled={busy || !target}
                className="btn btn-sm btn-secondary"
              >
                {tx('products.preview')}
              </button>
              {preview && (
                <ul className="mt-3 text-sm text-gray-700 dark:text-gray-300 space-y-1">
                  <li>{tx('products.willBeCreated', preview.willCreate.length)}</li>
                  <li>
                    {tx('products.skuCollisionS', preview.collisions.length)}
                    {collision === 'skip'
                      ? tx('products.willBeSkipped')
                      : tx('products.willBeUpdated2')}
                  </li>
                  {preview.missingCategories.length > 0 && (
                    <li>
                      {tx('products.newCategories', preview.missingCategories.length)}
                      {createCats ? tx('products.willBeCreated2') : tx('products.willBeSkipped')}):
                      <ul className="mt-1 font-mono text-xs">
                        {preview.newCategories.map((c) => (
                          <li key={c.slug} style={{ paddingLeft: `${c.depth * 16}px` }}>
                            {c.depth > 0 ? '└ ' : ''}
                            {c.name}
                          </li>
                        ))}
                      </ul>
                    </li>
                  )}
                  {preview.categoryWarnings.map((w) => (
                    <li key={w} className="text-yellow-700 dark:text-yellow-400">
                      {w}
                    </li>
                  ))}
                  {preview.unmatchedAttributes.length > 0 && (
                    <li className="text-yellow-700 dark:text-yellow-400">
                      {tx(
                        'products.attributesNotInTargetCopied',
                        preview.unmatchedAttributes.join(', ')
                      )}
                    </li>
                  )}
                  {preview.variableCount > 0 && (
                    <li className="text-yellow-700 dark:text-yellow-400">
                      {tx('products.variableProductSVariationsCopied', preview.variableCount)}
                    </li>
                  )}
                </ul>
              )}
            </div>
          )}
          {kind === 'coupons' && (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {tx('products.categoryRestrictionsAreRemappedBy')}
            </p>
          )}
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          {busy && progress && (
            <p className="text-sm text-gray-500 dark:text-gray-400">{progress}</p>
          )}
        </div>
      )}

      <div className="flex justify-end gap-2 mt-6">
        <button onClick={onClose} disabled={busy} className="btn btn-secondary">
          {result ? tx('common.close2') : tx('orders.cancel')}
        </button>
        {!result && stores.length > 0 && (
          <button onClick={() => void run()} disabled={busy || !target} className="btn btn-primary">
            {busy ? tx('products.copying') : tx('products.copy2')}
          </button>
        )}
      </div>
    </Modal>
  );
}
