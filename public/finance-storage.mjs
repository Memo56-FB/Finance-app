let connection

export function financeStorage() {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('finance-device', 2)
    request.onupgradeneeded = event => {
      const database = request.result
      if (event.oldVersion < 1) {
        database.createObjectStore('session')
        database.createObjectStore('snapshots')
      }
      if (event.oldVersion < 2) {
        const orders = database.createObjectStore('orders', { keyPath: 'sequence', autoIncrement: true })
        orders.createIndex('owner', 'owner')
      }
    }
    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => {
        database.close()
        connection = undefined
      }
      resolve(database)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Finance storage is open in another version'))
  }).catch(error => {
    connection = undefined
    throw error
  })
  return connection
}

export async function financeStore(name, mode, run) {
  const database = await financeStorage()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(name, mode)
    transaction.onabort = () => reject(transaction.error ?? new Error('Finance storage transaction aborted'))
    const request = run(transaction.objectStore(name))
    transaction.oncomplete = () => resolve(request?.result)
  })
}
