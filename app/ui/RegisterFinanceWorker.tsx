'use client'

import { useEffect } from 'react'

export function RegisterFinanceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !window.isSecureContext || !('serviceWorker' in navigator)) return
    const url = '/finance-sw.js?build=' + encodeURIComponent(process.env.NEXT_PUBLIC_FINANCE_PWA_BUILD ?? '')
    void navigator.serviceWorker.register(url, { scope: '/', updateViaCache: 'none', type: 'module' }).catch(() => {})
    const reconnect = () => {
      void import('@/lib/finance/device').then(({ completeDeviceLogout }) => completeDeviceLogout()).catch(() => {})
      void import('@/lib/finance/device-push').then(({ flushPushRemoval }) => flushPushRemoval()).catch(() => {})
    }
    if (navigator.onLine) reconnect()
    window.addEventListener('online', reconnect)
    return () => window.removeEventListener('online', reconnect)
  }, [])
  return null
}
