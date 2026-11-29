'use client'

import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { validId } from '@/lib/api/finance-json'
import { useFinance } from '@/lib/finance/AccountScope'
import type { StoredFinanceOrder } from '@/lib/finance/offline-order'
import { finance, getRecord } from '@/lib/finance/services'
import type { Budget, Category, CutSettings, Pot, RecurringPayment, Transaction } from '@/lib/finance/types'
import { Money, Text } from '@/lib/i18n/client'
import { BudgetForm } from './Budgets'
import { CategoryForm } from './Categories'
import { DeleteForm } from './DeleteForm'
import { CutForm } from './Overview'
import { PotForm, PotMoneyForm } from './PotForms'
import { PaymentForm, RecurringForm } from './RecurringForms'
import { TransactionForm } from './Transactions'

export function OfflineOrderReview({ order, target }: { order: StoredFinanceOrder; target: string }) {
  const { account, offline } = useFinance()
  const { group, intent } = order
  const canRead = !offline && (group === 'settings' || validId(target))
  const record = useQuery<Category | Budget | CutSettings>({
    queryKey: ['finance', account, 'offline-review', order.sequence, target],
    queryFn: () => group === 'settings' ? finance.settings()
      : group === 'recurring-payments' && intent.resource === group && intent.action === 'pay'
        ? getRecord(group, target, intent.before.month)
        : getRecord(group, target),
    enabled: canRead,
    retry: false,
  })
  if (canRead && record.isPending) return <p role="status"><Text id="Please wait…" /></p>
  if (canRead && record.isError) return <p role="alert"><Text id="This record is no longer available. Reload the list." /></p>
  const saved = record.data ?? ('before' in intent ? intent.before : undefined)
  if (order.status === 412 && offline) return <p role="status"><Text id="Connect to the internet to review this change." /></p>
  const review = (form: ReactNode) => order.status === 412 && saved ? <>
    <dl className="grid gap-50 border-b border-line pb-150">
      <dt className="text-preset-5 text-ink-muted"><Text id="Current value on the server" /></dt>
      {'name' in saved && <dd>{saved.name}</dd>}
      {'spendingLimit' in saved && <dd><Money value={saved.spendingLimit} /></dd>}
      {'targetAmount' in saved && typeof saved.targetAmount === 'string' && <dd><Money value={saved.targetAmount} /></dd>}
      {'amount' in saved && typeof saved.amount === 'string' && <dd><Money value={saved.amount} /></dd>}
      {'startDay' in saved && <dd><Text id={saved.frequency === 'MONTHLY' ? 'Monthly' : 'Semimonthly'} /> · {saved.startDay}</dd>}
    </dl>{form}
  </> : form
  if (intent.action === 'delete' && group !== 'settings') {
    return review(<DeleteForm resource={group} id={target} name={order.name} revision={saved?.revision}
      before={group === 'transactions' ? saved as Transaction : undefined}
      recurring={group === 'recurring-payments' ? saved as RecurringPayment : undefined} />)
  }
  switch (intent.resource) {
    case 'transactions': return review(<TransactionForm record={saved as Transaction | undefined} />)
    case 'categories': return review(<CategoryForm record={saved as Category | undefined} />)
    case 'budgets': return review(<BudgetForm record={saved as Budget | undefined} />)
    case 'savings-pots':
      if (intent.action === 'move') return <PotMoneyForm record={(saved ?? intent.before) as Pot}
        action={intent.delta < 0n ? 'withdrawals' : 'deposits'} />
      if (intent.action === 'save') return review(<PotForm record={saved as Pot | undefined} />)
      break
    case 'recurring-payments':
      if (intent.action === 'pay') return <PaymentForm record={(saved ?? intent.before) as RecurringPayment} />
      return review(<RecurringForm record={saved as RecurringPayment | undefined} />)
    case 'settings': return review(<CutForm record={(saved ?? intent.value) as CutSettings} />)
  }
  return <p role="status"><Text id="The undo window has expired." /></p>
}
