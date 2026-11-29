import { NextRequest, NextResponse } from 'next/server'
import { appOrigin, upstreamPath } from '@/lib/api/upstream'
import { matchesSession, sessionTag } from '@/lib/auth/session-tag'
import { financePath } from '@/lib/api/finance-path'
import { bodyText } from '@/lib/api/request'

export const runtime = 'nodejs'
const cacheHeaders = { 'Cache-Control': 'private, no-store' }
function reply(status: number) { return new NextResponse(null, { status, headers: cacheHeaders }) }
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
const revision = /^"(?:default|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})"$/i

async function handle(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params
  const target = financePath(path, request.nextUrl.searchParams, request.method)
  if (target.status !== 200) return reply(target.status)
  const session = request.cookies.get('JSESSIONID')?.value
  if (!session || !matchesSession(request, session) || request.cookies.get('finance-guest')?.value === '1') return reply(401)
  if (request.cookies.get('finance-signing-out')?.value === sessionTag(session)) return reply(401)
  try {
    const headers = new Headers({ Cookie: 'JSESSIONID=' + encodeURIComponent(session) })
    let body: string | undefined
    if (request.method !== 'GET') {
      const token = request.headers.get('x-csrf-token')
      if (request.headers.get('origin') !== appOrigin() || !token) return reply(403)
      headers.set('X-CSRF-TOKEN', token)
      headers.set('Origin', appOrigin())
      const key = request.headers.get('Idempotency-Key')
      const expected = request.headers.get('If-Match')
      const effectiveDate = request.headers.get('X-Finance-Effective-Date')
      if (key !== null) {
        if (!uuid.test(key)) return reply(400)
        if (!request.headers.get('x-finance-session')) return reply(401)
        if (process.env.FINANCE_SYNC_PAUSED === '1') return reply(503)
        headers.set('Idempotency-Key', key)
      }
      if (expected !== null) {
        if (!key || !revision.test(expected)) return reply(400)
        headers.set('If-Match', expected)
      }
      if (effectiveDate !== null) {
        if (!key || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) return reply(400)
        headers.set('X-Finance-Effective-Date', effectiveDate)
      }
      try { body = await bodyText(request) } catch { return reply(400) }
      if (body) {
        if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return reply(415)
        headers.set('Content-Type', 'application/json')
      }
    }
    const result = await upstreamPath(target.path, {
      method: request.method, headers, body,
      signal: request.method === 'GET' ? request.signal : undefined,
    })
    if (result.status >= 300 && result.status < 400 || result.status >= 500) return reply(502)
    const responseHeaders = new Headers(cacheHeaders)
    responseHeaders.set('Content-Type', result.headers.get('Content-Type') ?? 'application/json')
    for (const name of ['Date', 'Retry-After', 'X-Finance-Sync', 'X-Finance-Account', 'X-Finance-Time-Zone']) {
      const value = result.headers.get(name)
      if (value !== null) responseHeaders.set(name, value)
    }
    const location = result.headers.get('Location')
    if (location && /^\/api\/(categories|budgets|savings-pots|recurring-payments|transactions)\/[1-9]\d*$/.test(location)) {
      responseHeaders.set('Location', '/api/finance/' + location.slice('/api/'.length))
    }
    const response = new NextResponse(result.status === 204 ? null : await result.arrayBuffer(), { status: result.status, headers: responseHeaders })
    for (const cookie of result.headers.getSetCookie()) if (cookie.startsWith('JSESSIONID=')) response.headers.append('Set-Cookie', cookie)
    return response
  } catch { return reply(503) }
}
export { handle as GET, handle as POST, handle as PUT, handle as DELETE }
