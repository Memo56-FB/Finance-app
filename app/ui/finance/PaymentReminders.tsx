'use client'

import { useEffect, useState } from 'react'
import { ApiError, financeRequest } from '@/lib/api/client'
import { Button } from '@/components/ui/button'
import { useFinance } from '@/lib/finance/AccountScope'
import { useI18n, Text } from '@/lib/i18n/client'
import { clearDevicePush, readDevicePush, registerDevicePush, removeDevicePush, type DevicePush } from '@/lib/finance/device-push'

type Status = 'loading' | 'unsupported' | 'install' | 'denied' | 'ready' | 'unavailable'

function decodeKey(key: string) {
  const base64 = key.replaceAll('-', '+').replaceAll('_', '/')
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), value => value.charCodeAt(0))
}

export function PaymentReminders() {
  const { sync, offline, phase, sessionTag } = useFinance()
  const { language } = useI18n()
  const owner = process.env.NODE_ENV === 'production' ? sync?.owner : undefined
  const [status, setStatus] = useState<Status>('loading')
  const [key, setKey] = useState('')
  const [saved, setSaved] = useState<DevicePush>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (owner && offline) {
      let active = true
      void readDevicePush().then(record => {
        if (active && record?.owner === owner) { setSaved(record); setStatus('ready') }
      }).catch(() => {})
      return () => { active = false }
    }
    if (!owner || offline || phase !== 'active') return
    const currentOwner = owner
    let active = true
    async function prepare(renew = false) {
      const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
        /Mac/i.test(navigator.platform) && navigator.maxTouchPoints > 1
      if (ios && !matchMedia('(display-mode: standalone)').matches &&
          !(navigator as Navigator & { standalone?: boolean }).standalone) {
        setStatus('install')
        return
      }
      if (!('Notification' in window) || !('PushManager' in window) || !('serviceWorker' in navigator)) {
        setStatus('unsupported')
        return
      }
      if (Notification.permission === 'denied') {
        setStatus('denied')
        return
      }
      const [config, record] = await Promise.all([
        financeRequest<{ publicKey: string }>({ method: 'GET', url: 'push-subscriptions/key' }),
        readDevicePush(),
      ])
      if (!active) return
      if (!config.publicKey) { setStatus('unavailable'); return }
      setKey(config.publicKey)
      if (record?.owner === currentOwner && Notification.permission === 'granted') {
        const worker = await navigator.serviceWorker.getRegistration()
        const current = await worker?.pushManager.getSubscription()
        const remote = await financeRequest<{ subscriptionId: string }>({
          method: 'GET', url: 'push-subscriptions/' + record.installation,
        }).catch(error => {
          if (error instanceof ApiError && error.status === 404) return undefined
          throw error
        })
        if (!active) return
        if (current && remote?.subscriptionId === record.subscriptionId && (renew || record.language !== language)) {
          const updated = await registerDevicePush(currentOwner, sessionTag, language, current, record)
          if (active) setSaved(updated)
        } else if (current && remote?.subscriptionId === record.subscriptionId) {
          setSaved(record)
        } else {
          await clearDevicePush()
          await current?.unsubscribe().catch(() => false)
          if (active) setSaved(undefined)
        }
      }
      if (active) setStatus('ready')
    }
    const load = (renew = false) => { void prepare(renew).catch(() => { if (active) setStatus('unavailable') }) }
    load()
    const onMessage = (event: MessageEvent) => { if (event.data?.type === 'finance-push-renew') load(true) }
    navigator.serviceWorker?.addEventListener('message', onMessage)
    return () => { active = false; navigator.serviceWorker?.removeEventListener('message', onMessage) }
  }, [owner, offline, phase, language, sessionTag])

  async function change() {
    if (!owner || busy || (!saved && (!key || offline))) return
    setBusy(true)
    setFailed(false)
    try {
      if (saved) {
        await removeDevicePush(saved, sessionTag)
        setSaved(undefined)
        return
      }
      if (Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') {
        if (Notification.permission === 'denied') setStatus('denied')
        return
      }
      const worker = await navigator.serviceWorker.ready
      const subscription = await worker.pushManager.getSubscription() ??
        await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(key) })
      setSaved(await registerDevicePush(owner, sessionTag, language, subscription))
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  if (!owner || status === 'loading') return null
  return <div className="flex flex-wrap items-center gap-100" aria-live="polite">
    {status === 'install' && <Text id="Add Finance to your Home Screen to activate reminders." />}
    {status === 'unsupported' && <Text id="This browser does not support payment reminders." />}
    {status === 'denied' && <Text id="Notifications are blocked in your device settings." />}
    {status === 'unavailable' && <Text id="Payment reminders are currently unavailable." />}
    {status === 'ready' && <Button type="button" variant="secondary" disabled={busy || offline && !saved} onClick={() => void change()}>
      <Text id={saved ? 'Disable reminders' : 'Enable reminders'} />
    </Button>}
    {failed && <p role="alert"><Text id="Could not update payment reminders. Please try again." /></p>}
  </div>
}
