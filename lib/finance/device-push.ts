import { financeResponse } from '@/lib/api/client'
import { financeStore } from '@/public/finance-storage.mjs'
import { readDeviceAccount } from './device'

export type DevicePush = { owner: string; installation: string; subscriptionId: string; language: 'en' | 'es' }

export function readDevicePush(): Promise<DevicePush | undefined> {
  return financeStore('session', 'readonly', store => store.get('push'))
}

export async function clearDevicePush() {
  await financeStore('session', 'readwrite', store => store.delete('push'))
  const worker = await navigator.serviceWorker?.getRegistration()
  for (const notification of await worker?.getNotifications() ?? []) {
    if (notification.tag.startsWith('finance-due:')) notification.close()
  }
}

export async function registerDevicePush(owner: string, tag: string, language: 'en' | 'es', subscription: PushSubscription, previous?: DevicePush) {
  const installation = previous?.owner === owner ? previous.installation : crypto.randomUUID()
  const keys = subscription.toJSON().keys
  if (!keys?.p256dh || !keys.auth) throw new Error('Missing Web Push subscription keys')
  const { data } = await financeResponse<{ subscriptionId: string }>({
    method: 'PUT', url: 'push-subscriptions/' + installation,
    headers: { 'x-finance-session': tag },
    data: { endpoint: subscription.endpoint, p256dh: keys.p256dh, auth: keys.auth, language },
  })
  if (!data?.subscriptionId) throw new Error('Missing Web Push subscription ID')
  const active = await readDeviceAccount()
  if (active?.tag !== tag || active.owner !== owner) throw new Error('Finance session changed')
  const record = { owner, installation, language, subscriptionId: data.subscriptionId }
  await financeStore('session', 'readwrite', store => store.put(record, 'push'))
  return record
}

export async function removeDevicePush(record: DevicePush, tag: string) {
  await financeStore('session', 'readwrite', store => store.put({ ...record, tag }, 'pending-push-delete'))
  if ((await readDevicePush())?.subscriptionId === record.subscriptionId) await clearDevicePush()
  if (navigator.onLine) void flushPushRemoval().catch(() => {})
}

export async function flushPushRemoval() {
  const removal: (DevicePush & { tag: string }) | undefined = await financeStore('session', 'readonly', store => store.get('pending-push-delete'))
  if (!removal) return
  const active = await readDeviceAccount()
  const tag = active?.owner === removal.owner ? active.tag : removal.tag
  await financeResponse({ method: 'DELETE', url: 'push-subscriptions/' + removal.installation, headers: { 'x-finance-session': tag } })
  await financeStore('session', 'readwrite', store => store.delete('pending-push-delete'))
  if (await readDevicePush()) return
  const worker = await navigator.serviceWorker?.getRegistration()
  await (await worker?.pushManager.getSubscription())?.unsubscribe()
}
