export function financeStorage(): Promise<IDBDatabase>
export function financeStore<T>(name: string, mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T>
