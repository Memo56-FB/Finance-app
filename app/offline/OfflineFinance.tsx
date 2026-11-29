'use client'

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AccountScope } from '@/lib/finance/AccountScope'
import { readDeviceAccount, restoreSnapshots, type DeviceAccount } from '@/lib/finance/device'
import { financeRoutes } from '@/lib/auth/types'
import { PreferencesProvider, Text } from '@/lib/i18n/client'
import { en, es } from '@/lib/i18n'
import { cookieNames, defaults, validatePreferences, validateTheme } from '@/lib/i18n/preferences'
import { FinanceShell } from '@/app/ui/finance/FinanceShell'
import { FinanceView } from '@/app/ui/finance/FinanceView'
import { SaveOperations } from '@/app/ui/finance/common'

function cookie(name: string) {
  return document.cookie.split('; ').find(part => part.startsWith(name + '='))?.slice(name.length + 1)
}

function subscribePreferences(update: () => void) {
  window.addEventListener('finance-offline-language', update)
  return () => window.removeEventListener('finance-offline-language', update)
}

export function OfflineFinance() {
  const language = useSyncExternalStore(subscribePreferences, () => validatePreferences(cookie(cookieNames.language)).language,
    () => defaults.language)
  const preferences = useMemo(() => ({ language }), [language])
  useEffect(() => {
    document.documentElement.lang = language
  }, [language])
  useEffect(() => {
    document.documentElement.dataset.theme = validateTheme(cookie(cookieNames.theme))
  }, [])
  return <PreferencesProvider preferences={preferences} messages={preferences.language === 'es' ? es : en}
    changeLocalLanguage={() => window.dispatchEvent(new Event('finance-offline-language'))}>
    <OfflineAccount />
  </PreferencesProvider>
}

function OfflineAccount() {
  const client = useQueryClient()
  const [device, setDevice] = useState<DeviceAccount>()
  useEffect(() => {
    let active = true
    async function restore() {
      const account = await readDeviceAccount()
      if (!account || account.rememberedUntil <= Date.now() || !active) return
      await restoreSnapshots(client, account)
      if (!active || (await readDeviceAccount())?.tag !== account.tag) return
      if (!financeRoutes.includes(location.pathname)) history.replaceState(null, '', '/finance')
      setDevice(account)
    }
    void restore().catch(() => {})
    const reconnect = () => window.location.reload()
    window.addEventListener('online', reconnect)
    return () => {
      active = false
      window.removeEventListener('online', reconnect)
    }
  }, [client])

  if (device) return <FinanceShell kind="account" sessionTag={device.tag}>
    <AccountScope key={device.tag} account={device.tag} sessionTag={device.tag} sync={device} offline>
      <SaveOperations><FinanceView guest={false} /></SaveOperations>
    </AccountScope>
  </FinanceShell>

  return <main className="m-auto grid max-w-md gap-300 p-400">
    <h1 className="text-preset-1"><Text id="You are offline" /></h1>
    <p><Text id="Connect to the internet to access Finance on this device." /></p>
    <a href="/finance" className="underline"><Text id="Try again" /></a>
  </main>
}
