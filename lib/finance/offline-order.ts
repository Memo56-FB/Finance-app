import { LosslessNumber, stringify } from 'lossless-json'
import { validId } from '@/lib/api/finance-json'
import { businessDate } from './device'
import { decimal } from './money'
import type { SaveIntent } from './optimistic'
import type { Messages } from '@/lib/i18n'
import type { FinanceSyncMetadata } from './sync-metadata'

type Draft = Record<string, string>
export type PendingFinanceOrder = {
  key: string
  owner: string
  group: SaveIntent['resource']
  path: string
  target: string
  references: string[]
  method: 'POST' | 'PUT' | 'DELETE'
  creates: boolean
  effectiveDate?: string
  body?: string
  precondition: boolean
  revision?: string
  intent: SaveIntent
  label: keyof Messages
  name?: string
  draft?: Draft
}
export type StoredFinanceOrder = PendingFinanceOrder & {
  sequence: number
  createdAt: number
  state: 'pending' | 'sending' | 'confirmed' | 'rejected' | 'cancelled'
  attempts?: number
  replacement?: number
  status?: number
  failedTag?: string
  payload?: string
  receivedAt?: number
  serverDate?: string
  reconciled?: boolean
  canonicalId?: string
  canonicalRevision?: string
}

export function temporaryFinanceId(id: string) {
  return /^local:[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)
}

export function editableFinanceId(id: string) { return validId(id) || temporaryFinanceId(id) }

export function prepareOfflineOrder(
  device: FinanceSyncMetadata, intent: SaveIntent,
  details: Pick<PendingFinanceOrder, 'label' | 'name' | 'draft' | 'revision'>, id?: string,
): PendingFinanceOrder {
  const group = intent.resource
  const key = crypto.randomUUID()
  const creates = intent.action === 'save' && group !== 'settings' && !id
  const target = id ?? (group === 'settings' ? 'settings' : 'local:' + key)
  const references = id && temporaryFinanceId(id) ? [id] : []
  let path: string = group === 'settings' ? 'financial-summary/settings' : group + (id ? '/' + id : '')
  let method: PendingFinanceOrder['method'] = id ? 'PUT' : 'POST'
  let data: Record<string, unknown> | undefined
  let effectiveDate: string | undefined

  switch (intent.action) {
    case 'delete': method = 'DELETE'; break
    case 'restore': method = 'POST'; path += '/restore'; break
    case 'pay':
      path += '/payments/' + intent.before.month
      effectiveDate = businessDate(device.timeZone)
      break
    case 'move':
      method = 'POST'
      path += intent.delta < 0n ? '/withdrawals' : '/deposits'
      data = { amount: decimal(intent.delta < 0n ? -intent.delta : intent.delta) }
      effectiveDate = businessDate(device.timeZone)
      break
    case 'save': {
      const fields = {
        categories: ['name'],
        transactions: ['name', 'categoryId', 'transactionDate', 'amount'],
        budgets: ['categoryId', 'spendingLimit', 'color'],
        'savings-pots': ['name', 'targetAmount', 'color'],
        'recurring-payments': ['name', 'categoryId', 'type', 'amount', 'firstDueDate', 'totalInstallments', 'intervalMonths'],
        settings: ['frequency', 'startDay'],
      }[group]
      data = Object.fromEntries(Object.entries(intent.value).filter(([field]) => fields.includes(field)))
      if (typeof data.categoryId === 'string' && temporaryFinanceId(data.categoryId)) references.push(data.categoryId)
      if (group === 'settings') method = 'PUT'
      break
    }
  }

  const numeric = ['categoryId', 'amount', 'targetAmount', 'spendingLimit']
  const body = data && stringify(data, (field, value) => {
    if (value === null || !numeric.includes(field) || references.includes(String(value))) return value
    return new LosslessNumber(String(value))
  })
  const revision = details.revision ?? ('before' in intent ? intent.before?.revision : undefined)
  return {
    label: details.label, name: details.name, draft: details.draft,
    owner: device.owner, key, group, creates, target, path, references, method, body, revision,
    precondition: intent.action === 'delete' || intent.action === 'save' && !creates,
    effectiveDate, intent,
  }
}
