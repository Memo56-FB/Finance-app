import { financeStorage, financeStore } from '@/public/finance-storage.mjs'
import type { FinanceSyncMetadata } from './sync-metadata'
import type { QueryClient } from '@tanstack/react-query'

export type DeviceAccount = FinanceSyncMetadata & { tag: string; rememberedUntil: number }

export async function readDeviceAccount(): Promise<DeviceAccount | undefined> {
  return financeStore('session', 'readonly', store => store.get('active'))
}

export async function saveDeviceAccount(account: DeviceAccount) {
  await updateDeviceSession<{ tag: string }>('signing-out', (store, blocked) => {
    if (blocked?.tag !== account.tag) store.put(account, 'active')
  })
}

export async function clearDeviceAccount(tag?: string) {
  await updateDeviceSession<DeviceAccount>('active', (store, account) => {
    if (!tag || account?.tag === tag) store.delete('active')
  })
}

async function updateDeviceSession<T>(key: 'active' | 'signing-out', update: (store: IDBObjectStore, value: T | undefined) => void) {
  const database = await financeStorage()
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction('session', 'readwrite')
    const store = transaction.objectStore('session')
    const request = store.get(key)
    request.onsuccess = () => update(store, request.result)
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
  })
}

export async function deferDeviceLogout(tag: string, installation?: string) {
  const account = await readDeviceAccount()
  if (!account || account.tag !== tag) return false
  document.cookie = 'finance-signing-out=' + account.tag + '; Path=/; SameSite=Lax'
    + (location.protocol === 'https:' ? '; Secure' : '')
  await financeStore('session', 'readwrite', store => store.put({ tag: account.tag, installation }, 'signing-out'))
  await clearDeviceAccount(account.tag)
  return true
}

export async function completeDeviceLogout() {
  const pending: { tag: string; installation?: string } | undefined = await financeStore('session', 'readonly', store => store.get('signing-out'))
  if (!pending) return
  const { tag, installation } = pending
  const sessionHeaders = { 'x-finance-session': tag }
  const challenge = await fetch('/api/auth/csrf', { headers: sessionHeaders, cache: 'no-store' })
  if (!challenge.ok && challenge.status !== 401) return
  if (challenge.ok) {
    const { token, headerName } = await challenge.json()
    if (typeof token !== 'string' || headerName !== 'X-CSRF-TOKEN') return
    const logout = await fetch('/api/auth/logout', { method: 'POST', headers: { ...sessionHeaders, [headerName]: token,
      'X-Finance-Deferred-Logout': '1',
      ...(installation ? { 'X-Finance-Installation': installation } : {}) } })
    if (!logout.ok && logout.status !== 401) return
  }
  await updateDeviceSession<typeof pending>('signing-out', (store, current) => {
    if (current?.tag === tag) store.delete('signing-out')
  })
  if (document.cookie.includes('finance-signing-out=' + tag)) document.cookie = 'finance-signing-out=; Path=/; Max-Age=0; SameSite=Lax'
}

type Snapshot = { key: unknown[]; value: unknown; savedAt: number; month: string }

export function businessDate(timeZone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const field = (type: 'year' | 'month' | 'day') => parts.find(part => part.type === type)?.value
  return `${field('year')}-${field('month')}-${field('day')}`
}

export async function restoreSnapshots(client: QueryClient, account: DeviceAccount) {
  const rows: Snapshot[] = await financeStore('snapshots', 'readonly', store =>
    store.getAll(IDBKeyRange.bound([account.owner], [account.owner, []])))
  const month = businessDate(account.timeZone).slice(0, 7)
  for (const row of rows) {
    const key = ['finance', account.tag, ...row.key]
    if (row.key[1] === 'current' && row.key[0] !== 'pots' && row.month !== month) continue
    if (row.key[0] === 'recurring' && !((row.key[1] as { month?: string })?.month) && row.month !== month) continue
    if ((client.getQueryState(key)?.dataUpdatedAt ?? 0) >= row.savedAt) continue
    client.setQueryData(key, row.value, { updatedAt: row.savedAt })
  }
}

export function persistSnapshots(client: QueryClient, account: DeviceAccount) {
  const save = (key: readonly unknown[], value: unknown, savedAt: number) => {
    if (key[0] !== 'finance' || key[1] !== account.tag || value === undefined) return
    const resource = key.slice(2)
    const snapshot: Snapshot = { key: resource, value, savedAt, month: businessDate(account.timeZone, new Date(savedAt)).slice(0, 7) }
    const put = async (row: Snapshot) => {
      const database = await financeStorage()
      const transaction = database.transaction('snapshots', 'readwrite')
      const store = transaction.objectStore('snapshots')
      const id = [account.owner, JSON.stringify(row.key)]
      const previous = store.get(id)
      previous.onsuccess = () => {
        if (!previous.result || previous.result.savedAt <= row.savedAt) store.put(row, id)
      }
    }
    void put(snapshot).catch(() => {})
    if ((resource[0] === 'budgets' || resource[0] === 'payment-summary') && resource[1] === 'current') {
      void put({ ...snapshot, key: [resource[0], snapshot.month] }).catch(() => {})
    }
  }
  const cache = client.getQueryCache()
  for (const query of cache.getAll()) save(query.queryKey, query.state.data, query.state.dataUpdatedAt)
  return cache.subscribe(event => {
    if (event.type === 'updated' && event.action.type === 'success' && !event.action.manual) {
      save(event.query.queryKey, event.query.state.data, event.query.state.dataUpdatedAt)
    }
  })
}
