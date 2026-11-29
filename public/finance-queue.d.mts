import type { PendingFinanceOrder, StoredFinanceOrder } from '../lib/finance/offline-order'

export declare const queueChannel: string
export declare const syncEvent: string
export function enqueueOrder(order: PendingFinanceOrder, replace?: number): Promise<number>
export function listOrders(owner: string): Promise<StoredFinanceOrder[]>
export function acknowledgeOrder(owner: string, sequence: number): Promise<void>
export function cancelOrder(owner: string, sequence: number, withinUndoWindow?: boolean): Promise<boolean>
export function canUpload(network?: { onLine: boolean; connection?: { type?: string } }): boolean
export function synchroniseOrders(network?: () => boolean | Promise<boolean>): Promise<void>
