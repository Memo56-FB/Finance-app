import { QueryClient } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { restoreSnapshots } from './device'

const storage = vi.hoisted(() => ({ rows: [] as Array<{ owner: string; snapshot: unknown }> }))
vi.mock('@/public/finance-storage.mjs', () => ({
  financeStorage: vi.fn(),
  financeStore: (_name: string, _mode: string, run: (store: object) => unknown) => Promise.resolve(run({
    getAll: ([owner]: string[]) => storage.rows.filter(row => row.owner === owner).map(row => row.snapshot),
  })),
}))

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it('restores saved, empty, and historical data without mixing accounts or months', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2027-03-01T12:00:00Z'))
  vi.stubGlobal('IDBKeyRange', { bound: (lower: unknown) => lower })
  const value = { items: [] }
  const old = (key: unknown[], owner = 'a') => ({ owner, snapshot: { key, value, month: '2027-02', savedAt: 123 } })
  storage.rows = [
    old(['budgets', 'current']), old(['budgets', '2027-02']),
    old(['pots', 'current']), old(['categories'], 'another-owner'),
  ]
  const client = new QueryClient()
  await restoreSnapshots(client, { owner: 'a', tag: 'tag-a', timeZone: 'UTC', rememberedUntil: 0 })
  expect(client.getQueryData(['finance', 'tag-a', 'pots', 'current'])).toEqual(value)
  expect(client.getQueryData(['finance', 'tag-a', 'budgets', '2027-02'])).toEqual(value)
  expect(client.getQueryData(['finance', 'tag-a', 'budgets', 'current'])).toBeUndefined()
  expect(client.getQueryData(['finance', 'tag-a', 'categories'])).toBeUndefined()
  client.clear()
})
