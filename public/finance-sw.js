import { canUpload, syncEvent, synchroniseOrders } from './finance-queue.mjs'
import { financeStore } from './finance-storage.mjs'

const build = new URL(self.location.href).searchParams.get('build')
const prefix = 'finance-public-'
const cacheName = prefix + (build || 'local')
const offline = '/offline'
const financePaths = new Set([
  '/', '/login', '/finance', '/finance/transactions', '/finance/categories',
  '/finance/budgets', '/finance/pots', '/finance/recurring-bills',
])

async function prepareOfflinePage() {
  const cache = await caches.open(cacheName)
  const html = await fetch(offline, { credentials: 'omit', cache: 'reload', redirect: 'error' })
  if (!html.ok || !html.headers.get('Content-Type')?.startsWith('text/html')) {
    throw new Error('The public offline page is unavailable')
  }
  const markup = await html.clone().text()
  const assets = new Set(['/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/flags/us.svg', '/flags/mx.svg'])
  for (const [, path] of markup.matchAll(/(?:href|src)="(\/_next\/static\/[^"]+)"/g)) assets.add(path)
  const files = await Promise.all([...assets].map(async path => {
    const response = await fetch(path, { credentials: 'omit', cache: 'reload', redirect: 'error' })
    if (!response.ok) throw new Error('An offline asset is unavailable')
    return [path, response]
  }))

  // CSS can reference subset fonts that Next did not mark for preload.
  const fonts = new Set()
  for (const [path, response] of files) {
    if (!path.endsWith('.css')) continue
    const css = await response.clone().text()
    for (const [, value] of css.matchAll(/url\(["']?([^)"']+\.woff2?)["']?\)/g)) {
      const url = new URL(value, new URL(path, self.location.origin))
      if (url.origin === self.location.origin && url.pathname.startsWith('/_next/static/')) fonts.add(url.pathname)
    }
  }
  await Promise.all([
    ...files.map(([path, response]) => cache.put(path, response)),
    ...[...fonts].filter(path => !assets.has(path)).map(async path => {
      const response = await fetch(path, { credentials: 'omit', cache: 'reload', redirect: 'error' })
      if (!response.ok) throw new Error('An offline font is unavailable')
      return cache.put(path, response)
    }),
  ])
  await cache.put(offline, html)
}

self.addEventListener('install', event => event.waitUntil(prepareOfflinePage()))
self.addEventListener('activate', event => event.waitUntil((async () => {
  const keys = await caches.keys()
  await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)))
  await self.clients.claim()
})()))

self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (request.mode === 'navigate' && financePaths.has(url.pathname)) {
    event.respondWith(fetch(request).catch(async () => {
      const response = await (await caches.open(cacheName)).match(offline)
      return response ?? Response.error()
    }))
  } else if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') ||
      url.pathname.startsWith('/flags/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith((async () => {
      const response = await (await caches.open(cacheName)).match(request, { ignoreSearch: true })
      return response ?? fetch(request)
    })())
  }
})


const networkByClient = new Map()
self.addEventListener('message', event => {
  if (event.data?.type !== 'finance-network' || !event.source?.id) return
  networkByClient.set(event.source.id, event.data.cellular === true)
  const key = 'network:' + event.source.id
  event.waitUntil(financeStore('session', 'readwrite', store => event.data.cellular
    ? store.put(true, key) : store.delete(key)))
})

self.addEventListener('sync', event => {
  if (event.tag !== syncEvent) return
  event.waitUntil(synchroniseOrders(async () => {
    if (!canUpload()) return false
    const clients = await self.clients.matchAll({ type: 'window' })
    const flags = await Promise.all(clients.map(client => networkByClient.get(client.id) ??
      financeStore('session', 'readonly', store => store.get('network:' + client.id))))
    return !flags.includes(true)
  }))
})

async function activePush(subscriptionId) {
  const [push, account] = await Promise.all([
    financeStore('session', 'readonly', store => store.get('push')),
    financeStore('session', 'readonly', store => store.get('active')),
  ])
  return push?.subscriptionId === subscriptionId && account?.owner === push.owner
}

const displaying = new Set()
self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let payload
    try { payload = event.data?.json() } catch { return }
    if (!payload || typeof payload.id !== 'string' || typeof payload.subscriptionId !== 'string' ||
        !/^(?!0000)\d{4}-(?:0[1-9]|1[0-2])$/.test(payload.month) ||
        !Number.isFinite(Date.parse(payload.expiresAt)) || Date.parse(payload.expiresAt) <= Date.now() ||
        !await activePush(payload.subscriptionId)) return
    if (displaying.has(payload.id)) return
    displaying.add(payload.id)
    try {
      const tag = 'finance-due:' + payload.id
      if ((await self.registration.getNotifications({ tag })).length) return
      const marker = 'shown:' + payload.id
      if (await financeStore('session', 'readonly', store => store.get(marker))) return
      if (!await activePush(payload.subscriptionId)) return
      await self.registration.showNotification('finance', {
        body: payload.language === 'es' ? 'Tienes un pago que vence mañana.' : 'You have a payment due tomorrow.',
        icon: '/icons/icon-192.png', tag,
        data: { month: payload.month, subscriptionId: payload.subscriptionId, expiresAt: payload.expiresAt },
      })
      await financeStore('session', 'readwrite', store => store.put(Date.parse(payload.expiresAt), marker))
    } finally {
      displaying.delete(payload.id)
    }
  })())
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil((async () => {
    const data = event.notification.data
    if (!data || !/^(?!0000)\d{4}-(?:0[1-9]|1[0-2])$/.test(data.month) ||
        !Number.isFinite(Date.parse(data.expiresAt)) || Date.parse(data.expiresAt) <= Date.now() ||
        !await activePush(data.subscriptionId)) return
    const target = '/finance/recurring-bills?month=' + data.month
    const clients = await self.clients.matchAll({ type: 'window' })
    const existing = clients.find(client => new URL(client.url).origin === self.location.origin)
    if (existing) {
      await existing.navigate(target)
      await existing.focus()
    } else await self.clients.openWindow(target)
  })())
})

self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil((async () => {
    for (const client of await self.clients.matchAll({ type: 'window' })) {
      client.postMessage({ type: 'finance-push-renew' })
    }
  })())
})
