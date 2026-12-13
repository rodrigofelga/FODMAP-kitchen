import type { LogEntry, ProductRecord } from './types';

/**
 * Scanner database. Deliberately separate from the profile database
 * ("fodmap-kitchen"): opening it never upgrades or blocks the database that
 * holds recipes, plans and preferences. Everything stays on this device.
 *
 * v1: products (keyPath id), log (keyPath id).
 */
const DB_NAME = 'fodmap-kitchen-scanner';
const VERSION = 1;
const PRODUCTS = 'products';
const LOG = 'log';
/** History is capped so storage stays small; favourites are never evicted. */
export const HISTORY_LIMIT = 300;

let dbPromise: Promise<IDBDatabase | null> | null = null;
const memory = { [PRODUCTS]: new Map<string, unknown>(), [LOG]: new Map<string, unknown>() };

function open(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PRODUCTS)) db.createObjectStore(PRODUCTS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(LOG)) db.createObjectStore(LOG, { keyPath: 'id' });
      };
      req.onsuccess = () => {
        const db = req.result;
        // Let a future version upgrade proceed instead of blocking it.
        db.onversionchange = () => db.close();
        resolve(db);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function all<T>(store: typeof PRODUCTS | typeof LOG): Promise<T[]> {
  const db = await open();
  if (!db) return [...memory[store].values()] as T[];
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function get<T>(store: typeof PRODUCTS | typeof LOG, id: string): Promise<T | undefined> {
  const db = await open();
  if (!db) return memory[store].get(id) as T | undefined;
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).get(id);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function write(store: typeof PRODUCTS | typeof LOG, fn: (s: IDBObjectStore) => void, mem: () => void): Promise<void> {
  const db = await open();
  if (!db) return mem();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    fn(tx.objectStore(store));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const productDb = {
  all: () => all<ProductRecord>(PRODUCTS),
  get: (id: string) => get<ProductRecord>(PRODUCTS, id),
  async put(p: ProductRecord): Promise<void> {
    await write(PRODUCTS, (s) => s.put(p), () => memory[PRODUCTS].set(p.id, p));
    await this.prune();
  },
  remove: (id: string) => write(PRODUCTS, (s) => s.delete(id), () => memory[PRODUCTS].delete(id)),
  /** Removes products that are neither favourites nor in history, and caps history length. */
  async prune(): Promise<void> {
    const list = await this.all();
    const history = list.filter((p) => p.inHistory).sort((a, b) => b.scannedAt - a.scannedAt);
    const drop = [...list.filter((p) => !p.inHistory && !p.favourite), ...history.slice(HISTORY_LIMIT).filter((p) => !p.favourite)];
    for (const p of drop) await this.remove(p.id);
  },
  async clearHistory(): Promise<void> {
    for (const p of await this.all()) {
      if (p.favourite) await write(PRODUCTS, (s) => s.put({ ...p, inHistory: false }), () => memory[PRODUCTS].set(p.id, { ...p, inHistory: false }));
      else await this.remove(p.id);
    }
  },
};

export const logDb = {
  all: async () => (await all<LogEntry>(LOG)).sort((a, b) => b.at - a.at),
  put: (e: LogEntry) => write(LOG, (s) => s.put(e), () => memory[LOG].set(e.id, e)),
  remove: (id: string) => write(LOG, (s) => s.delete(id), () => memory[LOG].delete(id)),
};

export function _resetScannerDbForTests() {
  dbPromise = null;
  memory[PRODUCTS].clear();
  memory[LOG].clear();
}
