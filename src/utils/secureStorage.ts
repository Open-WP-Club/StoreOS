import type { StateStorage } from 'zustand/middleware';

const PREFIX = 'enc:v1:';

/** Decrypted values (Wails only: its keychain calls are async, persist hydration is not). */
const cache = new Map<string, string>();
/** Keys whose stored value could not be decrypted. It is never overwritten or removed. */
const unreadable = new Set<string>();
/** Keys with a write that has not started encrypting; it will take the latest value. */
const waiting = new Set<string>();
/** Last write per key, so encryptions that finish out of order cannot store a stale value. */
const queue = new Map<string, Promise<void>>();

let failed = false;
const listeners = new Set<() => void>();
const fail = (name: string, error: unknown): void => {
  // eslint-disable-next-line no-console
  console.error(`Secure storage failed for "${name}"`, error);
  failed = true;
  listeners.forEach((l) => l());
};

/**
 * Resolves when every encryption started so far has been written to localStorage. Under Wails the
 * writes are async; reloading before this settles would lose the latest state (e.g. a restore).
 */
export const settled = async (): Promise<void> => {
  await Promise.all([...queue.values()]);
};

/** For useSyncExternalStore: has anything failed to decrypt or to be saved? */
export const secureStorageFailed = (): boolean => failed;
export const onSecureStorageFailure = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const bridge = () => (typeof window === 'undefined' ? undefined : window.electronAPI);

/** Under Wails, await this before any store is created. Does nothing in a browser. */
export async function initSecureStorage(): Promise<void> {
  cache.clear();
  unreadable.clear();
  queue.clear();
  waiting.clear();
  failed = false;
  const api = bridge()?.secureStorageAsync;
  if (!api) return;
  const names = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!);
  for (const name of names) {
    const raw = localStorage.getItem(name);
    if (!raw?.startsWith(PREFIX)) continue;
    try {
      cache.set(name, await api.decrypt(raw.slice(PREFIX.length)));
    } catch (e) {
      unreadable.add(name);
      fail(name, e);
      return; // the app will not start; don't prompt for the keychain once per value
    }
  }
}

/**
 * localStorage-backed Zustand storage that encrypts values with the OS keychain. getItem is always
 * synchronous, so persist hydration is too, and decrypted secrets live only in memory.
 *
 * - Wails reads what initSecureStorage() decrypted. A bridge with a synchronous `secureStorage` (the old
 *   Electron app's) is still honoured.
 * - Legacy plaintext values are read as-is and transparently re-written encrypted.
 * - In a browser/tests, or when the bridge has no keychain, it falls back to plaintext. Wails has no
 *   fallback: a failed encryption leaves the stored value as it was.
 */
export function createSecureStorage(): StateStorage {
  const write = (name: string, value: string): void => {
    const async = bridge()?.secureStorageAsync;
    if (async) cache.set(name, value);
    if (unreadable.has(name)) return;
    if (async) {
      // Activity tracking writes on every mouse move: at most one encryption runs and one waits.
      if (waiting.has(name)) return;
      waiting.add(name);
      const next = (queue.get(name) ?? Promise.resolve())
        .then(async () => {
          waiting.delete(name);
          const latest = cache.get(name);
          if (latest === undefined) return; // removed meanwhile
          localStorage.setItem(name, PREFIX + (await async.encrypt(latest)));
        })
        .catch((e) => fail(name, e));
      queue.set(name, next);
      return;
    }
    const encrypted = bridge()?.secureStorage?.encrypt(value);
    localStorage.setItem(name, encrypted ? PREFIX + encrypted : value);
  };

  return {
    getItem: (name) => {
      const cached = cache.get(name);
      if (cached !== undefined) return cached;
      const raw = localStorage.getItem(name);
      if (raw === null) return null;
      const api = bridge();
      if (raw.startsWith(PREFIX)) {
        const plain = api?.secureStorage?.decrypt(raw.slice(PREFIX.length)) ?? null;
        // null => keychain unavailable/changed; treat as no data, but keep what is stored.
        if (plain === null) {
          unreadable.add(name);
          fail(name, 'could not decrypt');
        }
        return plain;
      }
      // Legacy plaintext: migrate now.
      if (api?.secureStorage || api?.secureStorageAsync) write(name, raw);
      return raw;
    },
    setItem: write,
    removeItem: (name) => {
      cache.delete(name);
      waiting.delete(name); // a later setItem must queue after the removal
      if (unreadable.has(name)) return;
      // After any pending write, or it would bring the value back.
      const remove = (): void => localStorage.removeItem(name);
      const pending = queue.get(name);
      if (pending) queue.set(name, pending.then(remove));
      else remove();
    },
  };
}
