import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const test = vi.hoisted(() => ({ device: new Map<string, unknown>() }))
vi.mock('@/public/finance-storage.mjs', () => ({
  financeStore: (_name: string, _mode: string, run: (store: object) => unknown) => Promise.resolve(run({
    get: (key: string) => test.device.get(key),
    put: (value: unknown, key: string) => test.device.set(key, value),
  })),
}))

const handlers = new Map<string, (event: object) => void>()
const showNotification = vi.fn()
const getNotifications = vi.fn(async () => [])
const openWindow = vi.fn()
const subscriptionId = '11111111-1111-4111-8111-111111111111'
const payload = {
  id: '22222222-2222-4222-8222-222222222222', subscriptionId, month: '2027-02',
  language: 'es', expiresAt: '2027-02-01T06:00:00Z',
}

async function deliver(type: string, event: object) {
  let complete: Promise<unknown> | undefined
  handlers.get(type)?.({ ...event, waitUntil: (work: Promise<unknown>) => { complete = work } })
  await complete
}

beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2027-01-31T20:00:00Z'))
  handlers.clear()
  test.device.clear()
  test.device.set('push', { owner: 'owner', subscriptionId })
  test.device.set('active', { owner: 'owner' })
  vi.stubGlobal('self', {
    location: { href: 'https://finance.test/finance-sw.js', origin: 'https://finance.test' },
    addEventListener: (type: string, listener: (event: object) => void) => handlers.set(type, listener),
    registration: { showNotification, getNotifications },
    clients: { openWindow, matchAll: vi.fn(async () => []) },
  })
  await import('@/public/finance-sw.js')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('displays one generic reminder and opens its protected month', async () => {
  await Promise.all([deliver('push', { data: { json: () => payload } }), deliver('push', { data: { json: () => payload } })])
  expect(showNotification).toHaveBeenCalledOnce()
  expect(showNotification).toHaveBeenCalledWith('finance', expect.objectContaining({
    body: 'Tienes un pago que vence mañana.',
    data: { month: payload.month, subscriptionId, expiresAt: payload.expiresAt },
  }))
  const close = vi.fn()
  await deliver('notificationclick', { notification: { close, data: showNotification.mock.calls[0][1].data } })
  expect(close).toHaveBeenCalledOnce()
  expect(openWindow).toHaveBeenCalledWith('/finance/recurring-bills?month=2027-02')
})

it('drops expired reminders and blocks delivery or opening under another account', async () => {
  await deliver('push', { data: { json: () => ({ ...payload, expiresAt: '2027-01-31T19:59:00Z' }) } })
  test.device.set('active', { owner: 'another-account' })
  await deliver('push', { data: { json: () => payload } })
  await deliver('notificationclick', { notification: { close: vi.fn(), data: payload } })
  test.device.delete('active')
  await deliver('push', { data: { json: () => payload } })
  expect(showNotification).not.toHaveBeenCalled()
  expect(openWindow).not.toHaveBeenCalled()
})
