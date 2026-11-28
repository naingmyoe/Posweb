const DB_NAME = 'UNMobilePosDB_v3';
const DB_VERSION = 2;

export const IDB_STORES = [
  'meta',
  'products',
  'orders',
  'expenses',
  'expense_categories',
  'stock_adjustments',
  'groups',
  'units',
  'payments',
  'customers',
  'suppliers',
  'branches',
] as const;

export type IdbStoreName = (typeof IDB_STORES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;

export function openIdb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    try {
      // Clean legacy DB silently if present
      try {
        indexedDB.deleteDatabase('UNMobilePosDB');
      } catch {
        // Ignore legacy cleanup error
      }

      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = () => {
        const db = req.result;
        const keyPaths: Record<IdbStoreName, string> = {
          meta: 'key',
          products: 'productKey',
          orders: 'clientOrderId',
          expenses: 'expenseId',
          expense_categories: 'id',
          stock_adjustments: 'id',
          groups: 'id',
          units: 'id',
          payments: 'id',
          customers: 'id',
          suppliers: 'id',
          branches: 'id',
        };

        (Object.keys(keyPaths) as IdbStoreName[]).forEach((store) => {
          if (!db.objectStoreNames.contains(store)) {
            db.createObjectStore(store, { keyPath: keyPaths[store] });
          }
        });
      };

      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error || new Error('IndexedDB open failed'));
      };
    } catch (err) {
      dbPromise = null;
      reject(err);
    }
  });

  return dbPromise;
}

export async function idbGet<T = unknown>(store: IdbStoreName, key: string): Promise<T | undefined> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function idbPut<T = unknown>(store: IdbStoreName, value: T): Promise<void> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbPutMany<T = unknown>(store: IdbStoreName, values: T[]): Promise<void> {
  if (!values.length) return;
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    values.forEach((v) => os.put(v));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbDelete(store: IdbStoreName, key: string): Promise<void> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbGetAll<T = unknown>(store: IdbStoreName): Promise<T[]> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve((req.result || []) as T[]);
    req.onerror = () => reject(req.error);
  });
}

export async function idbClear(store: IdbStoreName): Promise<void> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
