import { expect, it } from 'vitest'
import { canUpload } from '@/public/finance-queue.mjs'
import { prepareOfflineOrder } from './offline-order'

const device = { owner: 'owner', timeZone: 'UTC' }

it.each([
  [false, 'wifi', false],
  [true, 'none', false],
  [true, 'cellular', false],
  [true, 'wifi', true],
  [true, 'ethernet', true],
  [true, undefined, true],
  [true, 'unknown', true],
] as const)('uses the actual transport before upload (online=%s, type=%s)', (onLine, type, allowed) => {
  expect(canUpload({ onLine, connection: { type } })).toBe(allowed)
})

it('keeps temporary references and exact amounts in serialized commands', () => {
  const categoryId = 'local:11111111-1111-4111-8111-111111111111'
  const intent = { resource: 'budgets' as const, action: 'save' as const, value: {
    categoryId, categoryName: 'Groceries', spendingLimit: '99999999999999999.99', color: '#ffffff',
  } }
  const order = prepareOfflineOrder(device, intent, { label: 'Add Budget' })
  expect(order.references).toEqual([categoryId])
  expect(order.body).toBe('{"categoryId":"' + categoryId + '","spendingLimit":99999999999999999.99,"color":"#ffffff"}')
  expect(order.path).toBe('budgets')
  expect(order.precondition).toBe(false)
})
