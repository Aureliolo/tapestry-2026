import type { Config } from '@netlify/functions'
import { liveDeps } from '../../src/lib/live.ts'
import { submitThread } from '../../src/lib/threads.ts'

const COOKIE = 'tapestry_visitor'
const YEAR = 365 * 24 * 3600

const cookieOf = (req: Request): string | undefined =>
  req.headers.get('cookie')?.split(';').map((part) => part.trim().split('=')).find(([name]) => name === COOKIE)?.[1]

export default async (req: Request): Promise<Response> => {
  const body: unknown = await req.json().catch(() => null)
  const text = typeof body === 'object' && body !== null && 'text' in body && typeof body.text === 'string' ? body.text : ''
  const ip = req.headers.get('x-nf-client-connection-ip') ?? 'unknown'
  const known = cookieOf(req)
  const cookie = known ?? crypto.randomUUID()
  const outcome = await submitThread({ text, ip, cookie, seedKey: null }, liveDeps(new URL(req.url).origin))
  const headers = known === undefined ? { 'set-cookie': `${COOKIE}=${cookie}; Max-Age=${String(YEAR)}; Path=/; HttpOnly; Secure; SameSite=Lax` } : undefined
  return Response.json(outcome.body, { status: outcome.status, ...(headers === undefined ? {} : { headers }) })
}

export const config: Config = {
  path: '/api/thread',
  method: 'POST',
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] },
}
