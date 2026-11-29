import { financeStorage, financeStore } from './finance-storage.mjs'

export const queueChannel = 'finance-offline-orders'
export const syncEvent = 'finance-offline-upload'

function notify() {
  if (typeof BroadcastChannel !== 'function') return
  const channel = new BroadcastChannel(queueChannel)
  channel.postMessage('changed')
  channel.close()
}

export async function enqueueOrder(order, replace) {
  const database = await financeStorage()
  const sequence = await new Promise((resolve, reject) => {
    const transaction = database.transaction('orders', 'readwrite')
    const store = transaction.objectStore('orders')
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not store the operation'))
    const query = store.index('owner').getAll(order.owner)
    let next
    query.onsuccess = () => {
      const existing = query.result
      const target = id => existing.find(row => 'local:' + row.key === id)?.canonicalId ?? id
      const predecessor = existing.findLast(row => row.group === order.group && target(row.target) === target(order.target) &&
        !row.replacement && ['pending', 'sending', 'rejected'].includes(row.state) && (replace === undefined || row.sequence < replace))
      const request = store.add({ ...order, state: 'pending', nextAttempt: 0, createdAt: Date.now(),
        predecessor: predecessor?.sequence })
      request.onsuccess = () => {
        next = request.result
        const prior = existing.find(row => row.sequence === replace && row.state === 'rejected')
        if (prior) store.put({ ...prior, replacement: next })
      }
    }
    transaction.oncomplete = () => resolve(next)
  })
  notify()
  return sequence
}

export function listOrders(owner) {
  return financeStore('orders', 'readonly', store => store.index('owner').getAll(owner))
}

export async function cancelOrder(owner, sequence, withinUndoWindow = false) {
  const database = await financeStorage()
  const cancelled = await new Promise((resolve, reject) => {
    const transaction = database.transaction('orders', 'readwrite')
    const store = transaction.objectStore('orders')
    const request = store.get(sequence)
    let result = false
    request.onsuccess = () => {
      const order = request.result
      if (order?.owner !== owner || (order.state !== 'rejected' &&
        (order.state !== 'pending' || order.attempts || Date.now() >= order.createdAt + 10_000 || !withinUndoWindow))) return
      store.put({ ...order, state: 'cancelled' })
      result = true
    }
    transaction.oncomplete = () => resolve(result)
    transaction.onabort = () => reject(transaction.error)
  })
  if (cancelled) notify()
  return cancelled
}

export function canUpload(network = navigator) {
  const type = network.connection?.type
  return network.onLine && type !== 'cellular' && type !== 'none'
}

function resolveDependencies(order, orders) {
  const result = { path: order.path, body: order.body, revision: order.revision }
  const equivalent = dependency => {
    let current = dependency
    for (let remaining = orders.length; current?.replacement && remaining-- > 0;) {
      current = orders.find(candidate => candidate.sequence === current.replacement)
    }
    return current
  }
  for (const reference of order.references) {
    const dependency = equivalent(orders.find(item => 'local:' + item.key === reference))
    if (dependency?.state === 'rejected' || dependency?.state === 'cancelled') return { blocked: true }
    if (dependency?.state !== 'confirmed' || !dependency.canonicalId) return
    result.path = result.path.replace(reference, dependency.canonicalId)
    result.body = result.body?.replace('"categoryId":' + JSON.stringify(reference), '"categoryId":' + dependency.canonicalId)
    if (reference === order.target && dependency.canonicalRevision) result.revision = dependency.canonicalRevision
  }
  const predecessor = equivalent(orders.find(item => item.sequence === order.predecessor))
  if (predecessor?.state === 'rejected' || predecessor?.state === 'cancelled' && !predecessor.attempts) {
    if (predecessor.state === 'rejected') return { blocked: true }
  } else if (predecessor && predecessor.state !== 'confirmed' && predecessor.state !== 'cancelled') return
  if (predecessor?.canonicalRevision && order.precondition && (predecessor.precondition || predecessor.intent.action === 'restore')) {
    result.revision = predecessor.canonicalRevision
  }
  return result
}

async function claim() {
  const database = await financeStorage()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(['session', 'orders'], 'readwrite')
    const orders = transaction.objectStore('orders')
    const active = transaction.objectStore('session').get('active')
    let next
    active.onsuccess = () => {
      if (!active.result) return
      const { owner, tag } = active.result
      const query = orders.index('owner').getAll(owner)
      query.onsuccess = () => {
        const rows = query.result
        const now = Date.now()
        if (rows.some(row => row.state === 'sending' && row.lease > now)) return
        for (const row of rows) {
          if ((!['pending', 'sending'].includes(row.state) && !(row.state === 'rejected' && row.status === 424 && !row.replacement))
            || row.nextAttempt > now) continue
          const command = row.resolved ?? resolveDependencies(row, rows)
          if (!command) continue
          if (command.blocked) {
            if (row.state !== 'rejected') orders.put({ ...row, state: 'rejected', status: 424 })
            continue
          }
          const order = { ...row, state: 'sending', resolved: command, attempts: (row.attempts ?? 0) + 1, lease: now + 90_000 }
          orders.put(order)
          next = { order, tag }
          break
        }
      }
    }
    transaction.oncomplete = () => resolve(next)
    transaction.onabort = () => reject(transaction.error)
  })
}

async function settle(order, fields) {
  const database = await financeStorage()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('orders', 'readwrite')
    const store = transaction.objectStore('orders')
    const request = store.get(order.sequence)
    request.onsuccess = () => {
      if (request.result?.state === 'sending' && request.result.attempts === order.attempts) {
        store.put({ ...request.result, ...fields, lease: 0 })
      }
    }
    transaction.oncomplete = resolve
    transaction.onabort = () => reject(transaction.error)
  })
}

async function revokeSession(tag) {
  const database = await financeStorage()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('session', 'readwrite')
    const store = transaction.objectStore('session')
    const active = store.get('active')
    active.onsuccess = () => { if (active.result?.tag === tag) store.delete('active') }
    transaction.oncomplete = resolve
    transaction.onabort = () => reject(transaction.error)
  })
}

export async function acknowledgeOrder(owner, sequence) {
  const database = await financeStorage()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('orders', 'readwrite')
    const store = transaction.objectStore('orders')
    const request = store.get(sequence)
    request.onsuccess = () => {
      if (request.result?.owner === owner && request.result.state === 'confirmed') {
        store.put({ ...request.result, reconciled: true })
      }
    }
    transaction.oncomplete = resolve
    transaction.onabort = () => reject(transaction.error)
  })
}

export async function synchroniseOrders(network = () => canUpload()) {
  try {
    while (await network()) {
      const next = await claim()
      if (!next) break
      const { order, tag } = next
      const sessionHeaders = { 'x-finance-session': tag }
      const retry = { state: 'pending', nextAttempt: Date.now() + Math.min(60_000, 1000 * 2 ** Math.min(6, order.attempts)) }
      try {
        const csrf = await fetch('/api/auth/csrf', { headers: sessionHeaders, cache: 'no-store', signal: AbortSignal.timeout(40_000) })
        if (!csrf.ok) {
          await settle(order, csrf.status === 401 ? { ...retry, status: 401, failedTag: tag } : retry)
          if (csrf.status === 401) await revokeSession(tag)
          break
        }
        const challenge = await csrf.json()
        if (challenge.headerName !== 'X-CSRF-TOKEN' || typeof challenge.token !== 'string') throw new Error('Invalid CSRF response')
        if (!await network()) {
          await settle(order, { state: 'pending', nextAttempt: 0 })
          break
        }
        const active = await financeStore('session', 'readonly', store => store.get('active'))
        if (active?.tag !== tag || active.owner !== order.owner) {
          await settle(order, retry)
          break
        }
        const { path, body, revision } = order.resolved
        const headers = { ...sessionHeaders, 'X-CSRF-TOKEN': challenge.token, 'Content-Type': 'application/json', 'Idempotency-Key': order.key }
        if (order.precondition && revision) headers['If-Match'] = JSON.stringify(revision)
        if (order.effectiveDate) headers['X-Finance-Effective-Date'] = order.effectiveDate
        const response = await fetch('/api/finance/' + path, { method: order.method, headers, body, signal: AbortSignal.timeout(40_000) })
        const status = response.status
        if (status === 401 || status === 403 || status === 429 || status >= 500) {
          const requestedDelay = response.headers.get('Retry-After')
          if (requestedDelay) {
            const retryAfter = /^\d+$/.test(requestedDelay)
              ? Date.now() + Math.min(86_400, Number(requestedDelay)) * 1000 : Date.parse(requestedDelay)
            if (Number.isFinite(retryAfter)) retry.nextAttempt = Math.max(retry.nextAttempt, retryAfter)
          }
          await settle(order, { ...retry, status, failedTag: tag })
          if (status === 401) await revokeSession(tag)
          break
        }
        const payload = await response.text()
        if (!response.ok) {
          await settle(order, { state: 'rejected', status, payload })
          continue
        }
        const location = response.headers.get('Location')
        const canonicalId = location?.match(/\/([1-9][0-9]*)$/)?.[1]
        const canonicalRevision = payload ? JSON.parse(payload).revision : undefined
        if (order.creates && !canonicalId) throw new Error('Missing canonical record identifier')
        await settle(order, { state: 'confirmed', status, payload, canonicalId, canonicalRevision,
          serverDate: response.headers.get('Date'), receivedAt: Date.now() })
      } catch {
        await settle(order, retry)
        break
      } finally {
        notify()
      }
    }
  } finally {
    notify()
  }
}
