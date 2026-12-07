import { saveCollection, applyCollectionDelta, getCollection } from '../../utils/indexedDBCache';

type Item = { id: string | number };
type CollectionStore = Parameters<typeof saveCollection>[0];

/** Above this fraction of changed items a full rewrite is cheaper than a delta. */
const DELTA_MAX_RATIO = 0.25;

/**
 * What IndexedDB currently holds, per collection. This is the only valid diff baseline: the
 * in-memory cache can be ahead of disk (progressive loading fills it before anything is saved).
 */
const persisted = new Map<string, readonly Item[]>();

/** Call whenever IndexedDB is cleared. */
export const forgetPersisted = (): void => persisted.clear();

/** getCollection that remembers what it read, so the next write can be a delta. */
export const loadCollection = async <T extends Item>(
  store: CollectionStore,
  scope: string,
  maxAge: number
): Promise<T[] | null> => {
  const items = await getCollection<T>(store, scope, maxAge);
  if (items) persisted.set(`${store}/${scope}`, items);
  return items;
};

/**
 * Persist `next` for a collection. Callers typically build `next` by mapping the previous
 * array and replacing one item, so unchanged items keep their object identity; we diff by
 * reference against what is already persisted and write only the changed items.
 * Falls back to a full chunked save when there is no usable baseline or many items changed.
 */
export const persistCollection = async <T extends Item>(
  store: CollectionStore,
  scope: string,
  next: readonly T[]
): Promise<void> => {
  const key = `${store}/${scope}`;
  const prev = persisted.get(key) as readonly T[] | undefined;
  if (prev === next) return;
  // Set before awaiting: writes are queued in call order, so the next diff builds on this one.
  persisted.set(key, next);

  const prevById = new Map<string | number, T>();
  for (const p of prev ?? []) prevById.set(p.id, p);

  const puts: { item: T; index: number }[] = [];
  const seen = new Set<string | number>();
  next.forEach((item, index) => {
    seen.add(item.id);
    if (prevById.get(item.id) !== item) puts.push({ item, index });
  });
  const deletes: (string | number)[] = [];
  for (const id of prevById.keys()) if (!seen.has(id)) deletes.push(id);

  const changed = puts.length + deletes.length;
  let ok: boolean | undefined = true;
  if (!prev?.length || changed / Math.max(next.length, prev.length) > DELTA_MAX_RATIO) {
    ok = await saveCollection(store, scope, next);
  } else if (changed > 0) {
    ok = await applyCollectionDelta(store, scope, puts, deletes);
  }
  if (ok === false) persisted.delete(key); // unknown disk state: next write is a full save
};
