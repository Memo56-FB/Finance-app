import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium, expect } from '@playwright/test'

const origin = process.env.FINANCE_SMOKE_ORIGIN ?? 'http://localhost:3221'
const browser = await chromium.launch()
const context = await browser.newContext({ baseURL: origin })
try {
  const fresh = await browser.newContext({ baseURL: origin })
  try {
    const first = await fresh.newPage()
    await first.addInitScript(() => {
      const request = indexedDB.open('finance-device', 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore('session')
        request.result.createObjectStore('snapshots').put({ marker: 'previous-version' }, 'migration-test')
      }
      request.onsuccess = () => request.result.close()
    })
    await first.goto('/login')
    await first.waitForFunction(() => navigator.serviceWorker.controller)
    assert.equal(await first.evaluate(async () => {
      const { financeStorage, financeStore } = await import('/finance-storage.mjs')
      if ((await financeStorage()).version !== 2) return undefined
      return (await financeStore('snapshots', 'readonly', store => store.get('migration-test')))?.marker
    }), 'previous-version')
    await fresh.setOffline(true)
    await first.goto('/finance/pots')
    await expect(first.getByRole('heading', { name: 'You are offline' })).toBeVisible()
  } finally { await fresh.close() }
  const username = 'pwa-' + randomUUID()
  const password = randomUUID()
  const csrf = await (await context.request.get('/api/auth/csrf')).json()
  const registered = await context.request.post('/api/auth/register', {
    headers: { Origin: origin, [csrf.headerName]: csrf.token },
    data: { username, password },
  })
  assert.equal(registered.status(), 201)
  const page = await context.newPage()
  await page.addInitScript(() => {
    const connection = new EventTarget()
    Object.defineProperty(connection, 'type', { get: () => sessionStorage.getItem('finance-test-network') ?? undefined })
    Object.defineProperty(navigator, 'connection', { value: connection, configurable: true })
    window.setFinanceTestNetwork = value => {
      if (value) sessionStorage.setItem('finance-test-network', value)
      else sessionStorage.removeItem('finance-test-network')
      connection.dispatchEvent(new Event('change'))
    }
  })
  const identityReads = []
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/auth/me') identityReads.push(request.url())
  })
  await page.goto('/login?next=/finance/categories')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Remember me').check()
  await page.getByRole('button', { name: 'Login', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible({ timeout: 30_000 })
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  const beforeNavigation = identityReads.length
  await page.getByRole('link', { name: 'Pots', exact: true }).click()
  await expect(page.getByText('No pots yet.')).toBeVisible()
  await page.getByRole('link', { name: 'Categories', exact: true }).click()
  await expect(page.getByText('No categories yet.')).toBeVisible()
  assert.equal(identityReads.length, beforeNavigation)
  const manifest = await (await context.request.get('/manifest.webmanifest')).json()
  assert.equal(manifest.id, '/')
  assert.equal(manifest.display, 'standalone')
  const entries = await page.evaluate(async () => {
    const keys = await caches.keys()
    return (await Promise.all(keys.filter(key => key.startsWith('finance-public-')).map(async key =>
      (await (await caches.open(key)).keys()).map(request => new URL(request.url).pathname)))).flat()
  })
  assert.ok(entries.includes('/offline'))
  assert.ok(entries.every(entry => entry === '/offline' || entry === '/manifest.webmanifest' ||
    entry.startsWith('/_next/static/') || entry.startsWith('/icons/') || entry.startsWith('/flags/')))

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible()
  await expect(page.getByText('No categories yet.')).toBeVisible()
  await context.addCookies([{ name: 'finance-language', value: 'es', url: origin }])
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Categorías' })).toBeVisible()
  await expect(page.getByText('Aún no hay categorías.')).toBeVisible()
  await page.getByRole('combobox', { name: 'Idioma' }).click()
  await page.getByRole('option', { name: 'English', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible()
  await page.getByRole('link', { name: 'Pots', exact: true }).click()
  await expect(page.getByText('No pots yet.')).toBeVisible()
  await page.getByRole('link', { name: 'Transactions', exact: true }).click()
  await expect(page.getByText('This data is not available offline.').first()).toBeVisible()
  await page.getByRole('link', { name: 'Categories', exact: true }).click()
  await page.getByRole('button', { name: 'Add category' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Ahorro offline')
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (...args) {
      if (this.name === 'orders') {
        IDBObjectStore.prototype.add = add
        throw new DOMException('Storage full', 'QuotaExceededError')
      }
      return add.apply(this, args)
    }
  })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Could not save on this device. Free up space and try again.')).toBeVisible()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Ahorro offline')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Ahorro offline', { exact: true })).toBeVisible()
  await expect(page.getByText(/Saved on this device/)).toBeVisible()
  await page.reload()
  await expect(page.getByText('Ahorro offline', { exact: true })).toBeVisible()
  await context.setOffline(false)
  await expect.poll(async () => {
    const response = await context.request.get('/api/finance/categories')
    return (await response.json()).items.map(item => item.name)
  }, { timeout: 30_000 }).toEqual(['Ahorro offline'])
  await expect(page.getByText('Ahorro offline', { exact: true })).toBeVisible()
  await page.evaluate(() => window.setFinanceTestNetwork('cellular'))
  const selectCategory = async name => {
    const dialog = page.getByRole('dialog').last()
    await dialog.getByRole('button', { name: 'Category', exact: true })
      .or(dialog.getByRole('combobox', { name: 'Category', exact: true })).click()
    await page.getByRole('menuitemradio', { name, exact: true })
      .or(page.getByRole('option', { name, exact: true })).click()
  }
  await page.getByRole('button', { name: 'Add category' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Categoría en cola')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Categoría en cola', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Budgets', exact: true }).click()
  await page.getByRole('button', { name: '+ Add New Budget', exact: true }).click()
  await selectCategory('Categoría en cola')
  await page.getByLabel('Maximum Spending', { exact: true }).fill('40.25')
  await page.getByRole('button', { name: 'Add Budget', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Categoría en cola', level: 2 })).toBeVisible()
  await page.getByRole('link', { name: 'Transactions', exact: true }).click()
  await page.getByRole('button', { name: '+ Add transaction', exact: true }).click()
  await page.getByLabel('Name', { exact: true }).fill('Gasto en cola')
  await selectCategory('Categoría en cola')
  await page.getByLabel('Amount', { exact: true }).fill('12.75')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Gasto en cola', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Pots', exact: true }).click()
  await page.getByRole('button', { name: '+ Add New Pot', exact: true }).click()
  await page.getByLabel('Pot Name', { exact: true }).fill('Apartado en cola')
  await page.getByLabel('Target', { exact: true }).fill('100')
  await page.getByRole('dialog').locator('button[type="submit"]').click()
  const pot = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Apartado en cola', exact: true }) })
  await pot.getByRole('button', { name: '+Add Money', exact: true }).click()
  await page.getByLabel('Amount to Add', { exact: true }).fill('32.50')
  await page.getByRole('dialog').locator('button[type="submit"]').click()
  await expect(pot).toContainText('$32.50')
  await pot.getByRole('button', { name: 'Withdraw', exact: true }).click()
  await page.getByLabel('Amount to Withdraw', { exact: true }).fill('2.25')
  await page.getByRole('dialog').locator('button[type="submit"]').click()
  await expect(pot).toContainText('$30.25')
  await pot.getByRole('button', { name: /^Actions:/ }).click()
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await page.getByRole('dialog').locator('button[type="submit"]').click()
  await expect(pot).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(pot).toContainText('$30.25')
  await page.getByRole('link', { name: 'Overview', exact: true }).click()
  await page.getByRole('button', { name: 'Configure period', exact: true }).click()
  await page.getByLabel('Start day', { exact: true }).fill('4')
  await page.getByRole('dialog').locator('button[type="submit"]').click()
  await page.getByRole('link', { name: 'Recurring bills', exact: true }).click()
  await page.getByRole('button', { name: '+ Add recurring payment', exact: true }).click()
  await page.getByLabel('Name', { exact: true }).fill('Pago en cola')
  await selectCategory('Categoría en cola')
  await page.getByLabel('Per payment', { exact: true }).fill('7.25')
  const captureDate = new Date().toISOString().slice(0, 10)
  await page.getByLabel('First due date', { exact: true }).fill(captureDate)
  await page.getByRole('dialog').locator('button[type="submit"]').click()
  const payment = page.getByRole('row').filter({ hasText: 'Pago en cola' })
  await payment.getByRole('button', { name: /^Actions:/ }).click()
  await page.getByRole('menuitem', { name: 'Mark paid', exact: true }).click()
  await page.getByRole('dialog').locator('button[type="submit"]').click()
  await page.getByRole('link', { name: 'Transactions', exact: true }).click()
  const categories = async () => (await (await context.request.get('/api/finance/categories')).json()).items
  assert.deepEqual((await categories()).map(row => row.name), ['Ahorro offline'])
  await page.reload()
  await expect(page.getByText('Gasto en cola', { exact: true })).toBeVisible()
  let dropped = false
  await page.route('**/api/finance/categories', async route => {
    if (dropped || route.request().method() !== 'POST') { await route.continue(); return }
    assert.equal((await route.fetch()).status(), 201)
    await route.abort()
    dropped = true
  })
  await page.evaluate(() => window.setFinanceTestNetwork('wifi'))
  await expect.poll(() => dropped, { timeout: 15_000 }).toBe(true)
  await page.evaluate(() => window.setFinanceTestNetwork('cellular'))
  await page.reload()
  await expect(page.getByText('Gasto en cola', { exact: true })).toBeVisible()
  assert.equal((await (await context.request.get('/api/finance/transactions')).json()).items.length, 0)
  await page.evaluate(() => window.setFinanceTestNetwork('wifi'))
  await expect.poll(async () => {
    const categoriesRows = await categories()
    const item = categoriesRows.find(row => row.name === 'Categoría en cola')
    if (!item) return false
    assert.equal(categoriesRows.filter(row => row.name === item.name).length, 1)
    const budget = (await (await context.request.get('/api/finance/budgets')).json()).items.find(row => row.categoryId === item.id)
    const ledger = (await (await context.request.get('/api/finance/transactions')).json()).items
    const pots = (await (await context.request.get('/api/finance/savings-pots')).json()).items
    const settings = await (await context.request.get('/api/finance/financial-summary/settings')).json()
    const recurring = await (await context.request.get('/api/finance/recurring-payments')).json()
    const rows = ledger.filter(row => row.categoryId === item.id && row.name === 'Gasto en cola')
    return budget?.spendingLimit === 40.25 && rows.length === 1 && rows[0].amount === -12.75 &&
      rows[0].transactionDate === captureDate &&
      pots.some(pot => pot.name === 'Apartado en cola' && pot.balance === 30.25) && settings.startDay === 4 &&
      recurring.items.filter(row => row.categoryId === item.id && row.name === 'Pago en cola' && row.status === 'PAID').length === 1
  }, { timeout: 45_000 }).toBe(true)
  assert.equal(dropped, true, 'The retry replays a write whose first browser response was lost')
  await page.evaluate(() => window.setFinanceTestNetwork(undefined))
  await page.evaluate(async () => {
    const { financeStore } = await import('/finance-storage.mjs')
    const account = await financeStore('session', 'readonly', store => store.get('active'))
    await financeStore('session', 'readwrite', store => store.put({ ...account, rememberedUntil: 1 }, 'active'))
  })
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible()
  await expect(page.getByText('Ahorro offline', { exact: true })).toHaveCount(0)
  await context.setOffline(false)
  await expect(page.getByRole('heading', { name: 'Transactions', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Categories', exact: true }).click()
  await expect(page.getByText('Ahorro offline', { exact: true })).toBeVisible()
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Add category' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Solo para la cuenta original')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Solo para la cuenta original', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Logout', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible()
  await expect(page.getByText('Solo para la cuenta original', { exact: true })).toHaveCount(0)
  await context.setOffline(false)
  const other = 'pwa-' + randomUUID()
  const nextCsrf = await (await context.request.get('/api/auth/csrf')).json()
  assert.equal((await context.request.post('/api/auth/register', {
    headers: { Origin: origin, [nextCsrf.headerName]: nextCsrf.token },
    data: { username: other, password },
  })).status(), 201)
  async function loginAs(name) {
    await page.goto('/login?next=/finance/categories')
    await page.getByLabel('Username').fill(name)
    await page.getByLabel('Password', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Login', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible()
  }
  await loginAs(other)
  await expect(page.getByText('No categories yet.')).toBeVisible()
  await expect(page.getByText('Solo para la cuenta original', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Logout', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Continue as guest', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Continue as guest', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Overview', exact: true })).toBeVisible()
  await expect(page.getByText('Solo para la cuenta original', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Logout', exact: true }).click()
  await page.waitForURL(/\/login(?:\?|$)/)
  await loginAs(username)
  await expect.poll(async () => (await categories()).filter(item => item.name === 'Solo para la cuenta original').length,
    { timeout: 30_000 }).toBe(1)
  if (process.env.FINANCE_TEST_UPGRADE === '1') {
    await page.goto('/finance/categories')
    await page.evaluate(() => window.setFinanceTestNetwork('cellular'))
    await page.getByRole('button', { name: 'Add category' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Pendiente durante actualización')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Pendiente durante actualización', { exact: true })).toBeVisible()
    const upgrade = 'integration-' + randomUUID()
    await page.evaluate(async build => {
      await navigator.serviceWorker.register('/finance-sw.js?build=' + build, {
        scope: '/', updateViaCache: 'none', type: 'module',
      })
    }, upgrade)
    await page.waitForFunction(async build => {
      const registration = await navigator.serviceWorker.getRegistration()
      return registration?.waiting?.scriptURL.endsWith(build) || registration?.active?.scriptURL.endsWith(build)
    }, upgrade)
    const replacement = context.serviceWorkers().find(worker => worker.url().endsWith(upgrade))
    assert.ok(replacement)
    await page.goto('about:blank')
    await expect.poll(() => replacement.evaluate(() => self.registration.active?.scriptURL)).toMatch(new RegExp(upgrade + '$'))
    await page.goto('/finance/categories')
    await expect(page.getByText('Pendiente durante actualización', { exact: true })).toBeVisible()
    assert.ok((await categories()).every(item => item.name !== 'Pendiente durante actualización'))

    let paused = true
    let pausedWrites = 0
    await page.unroute('**/api/finance/categories')
    await page.route('**/api/finance/categories', async route => {
      if (paused && route.request().method() === 'POST' && route.request().headers()['idempotency-key']) {
        pausedWrites++
        await route.fulfill({ status: 503 })
      } else await route.continue()
    })
    await page.evaluate(() => window.setFinanceTestNetwork('ethernet'))
    await expect.poll(() => pausedWrites).toBeGreaterThan(0)
    assert.ok((await categories()).every(item => item.name !== 'Pendiente durante actualización'))
    const token = await (await context.request.get('/api/auth/csrf')).json()
    assert.equal((await context.request.post('/api/finance/categories', {
      headers: { Origin: origin, [token.headerName]: token.token }, data: { name: 'Cliente anterior' },
    })).status(), 201)
    paused = false
    await expect.poll(async () => (await categories()).map(item => item.name).filter(name => name === 'Pendiente durante actualización'),
      { timeout: 30_000 }).toEqual(['Pendiente durante actualización'])

    await page.reload()
    await page.evaluate(() => {
      Object.defineProperty(ServiceWorkerRegistration.prototype, 'sync', { configurable: true, value: undefined })
      window.setFinanceTestNetwork('cellular')
    })
    const original = (await categories()).find(item => item.name === 'Ahorro offline')
    const row = page.getByRole('row').filter({ hasText: 'Ahorro offline' })
    await row.getByRole('button', { name: /^Actions:/ }).click()
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
    await page.getByLabel('Name', { exact: true }).fill('Edición local pendiente')
    await page.getByRole('dialog').locator('button[type="submit"]').click()
    const updateToken = await (await context.request.get('/api/auth/csrf')).json()
    const changed = await context.request.put('/api/finance/categories/' + original.id, {
      headers: { Origin: origin, [updateToken.headerName]: updateToken.token }, data: { name: 'Edición confirmada en otro lugar' },
    })
    assert.equal(changed.status(), 200)
    await page.evaluate(() => window.setFinanceTestNetwork(undefined))
    await page.getByRole('button', { name: 'Review draft', exact: true }).click()
    const review = page.getByRole('dialog')
    await expect(review.getByText('Current value on the server')).toBeVisible()
    await expect(review.getByText('Edición confirmada en otro lugar')).toBeVisible()
    await expect(review.getByLabel('Name', { exact: true })).toHaveValue('Edición local pendiente')
    await review.getByLabel('Name', { exact: true }).fill('Edición revisada')
    await review.locator('button[type="submit"]').click()
    await expect.poll(async () => (await categories()).find(item => item.id === original.id)?.name).toBe('Edición revisada')

    await page.goto('/finance/pots')
    await page.evaluate(() => window.setFinanceTestNetwork('cellular'))
    const competing = await context.newPage()
    try {
      await competing.addInitScript(() => {
        let transport = 'cellular'
        const connection = new EventTarget()
        Object.defineProperty(connection, 'type', { get: () => transport })
        Object.defineProperty(navigator, 'connection', { value: connection, configurable: true })
        window.setFinanceTestNetwork = value => {
          transport = value
          connection.dispatchEvent(new Event('change'))
        }
      })
      await competing.goto('/finance/pots')
      await expect(competing.getByRole('heading', { name: 'Apartado en cola' })).toBeVisible()
      await page.locator('article').filter({ has: page.getByRole('heading', { name: 'Apartado en cola' }) })
        .getByRole('button', { name: '+Add Money', exact: true }).click()
      await page.getByLabel('Amount to Add', { exact: true }).fill('11.55')
      await page.getByRole('dialog').locator('button[type="submit"]').click()
      await expect(page.getByText(/Saved on this device/).first()).toBeVisible()
      let blockRefresh = true
      await page.route('**/api/finance/savings-pots', async route => {
        if (blockRefresh && route.request().method() === 'GET') await route.fulfill({ status: 503 })
        else await route.continue()
      })
      const cdp = await context.newCDPSession(page)
      let registrationId
      cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
        const current = registrations.find(row => row.scopeURL === origin + '/' && !row.isDeleted)
        if (current) registrationId = current.registrationId
      })
      await cdp.send('ServiceWorker.enable')
      await expect.poll(() => registrationId).toEqual(expect.any(String))
      await Promise.all([
        page.evaluate(() => window.setFinanceTestNetwork('wifi')),
        competing.evaluate(() => window.setFinanceTestNetwork('wifi')),
        cdp.send('ServiceWorker.dispatchSyncEvent', { origin, registrationId, tag: 'finance-offline-upload', lastChance: false }),
      ])
      await expect.poll(async () => (await (await context.request.get('/api/finance/savings-pots')).json()).items
        .find(item => item.name === 'Apartado en cola')?.balance).toBe(41.8)
      const movements = (await (await context.request.get('/api/finance/transactions')).json()).items
      assert.equal(movements.filter(item => item.name === 'Apartado en cola' && item.amount === 11.55).length, 1)
      await expect(competing.locator('main')).toContainText('$41.80')
      const retryRefresh = page.getByRole('button', { name: 'Reload data', exact: true })
      await expect(retryRefresh).toBeVisible()
      blockRefresh = false
      await retryRefresh.click()
      await expect(page.locator('main')).toContainText('$41.80')
      await page.unroute('**/api/finance/savings-pots')
      await cdp.detach()
    } finally {
      await competing.close()
    }
  }
  if (process.env.FINANCE_TEST_PUSH === '1') {
    await page.addInitScript(nonce => {
      let permission = 'default'
      let subscribed = false
      let decline = sessionStorage.getItem('finance-push-decline') === '1'
      const point = '046b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c2964fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5'
      const p256dh = btoa(String.fromCharCode(...point.match(/../g).map(value => parseInt(value, 16))))
        .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
      const subscription = {
        endpoint: 'https://fcm.googleapis.com/wp/finance-test-' + nonce,
        toJSON: () => ({ keys: { p256dh, auth: 'AAAAAAAAAAAAAAAAAAAAAA' } }),
        unsubscribe: async () => { subscribed = false; return true },
      }
      Object.defineProperty(Notification, 'permission', { configurable: true, get: () => permission })
      Notification.requestPermission = async () => {
        permission = decline ? 'denied' : 'granted'
        decline = false
        return permission
      }
      PushManager.prototype.getSubscription = async () => subscribed ? subscription : null
      PushManager.prototype.subscribe = async () => { subscribed = true; return subscription }
    }, randomUUID())
    const endpoint = '/api/finance/push-subscriptions/'
    await page.evaluate(() => sessionStorage.setItem('finance-push-decline', '1'))
    await page.goto('/finance/recurring-bills')
    await page.getByRole('button', { name: 'Enable reminders' }).click()
    await expect(page.getByText('Notifications are blocked in your device settings.')).toBeVisible()
    await page.evaluate(() => sessionStorage.removeItem('finance-push-decline'))
    await page.reload()
    const saved = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().includes(endpoint))
    await page.getByRole('button', { name: 'Enable reminders' }).click()
    const subscription = await saved
    assert.equal(subscription.status(), 200)
    await expect(page.getByRole('button', { name: 'Disable reminders' })).toBeVisible()
    const removed = page.waitForResponse(response => response.request().method() === 'DELETE' && response.url() === subscription.url())
    await page.getByRole('button', { name: 'Disable reminders' }).click()
    assert.equal((await removed).status(), 204)
    await expect(page.getByRole('button', { name: 'Enable reminders' })).toBeVisible()
    assert.equal((await context.request.get(subscription.url())).status(), 404)
  }
  console.log('PASS: installation shell, isolated offline cache, remembered account, durable category, reconnection.')
} finally {
  await context.close()
  await browser.close()
}
