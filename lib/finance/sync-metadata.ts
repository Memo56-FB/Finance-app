export type FinanceSyncMetadata = { owner: string; timeZone: string }

export function financeSyncMetadata(headers: Headers): FinanceSyncMetadata | undefined {
  const owner = headers.get('X-Finance-Account')
  const timeZone = headers.get('X-Finance-Time-Zone')
  if (headers.get('X-Finance-Sync') !== '1' || !owner || !/^[a-z0-9._-]{1,254}$/.test(owner) || !timeZone) return
  try {
    new Intl.DateTimeFormat('en', { timeZone })
    return { owner, timeZone }
  } catch {
    return
  }
}
