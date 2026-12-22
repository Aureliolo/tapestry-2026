import type { Config, Context } from '@netlify/functions'
import { ticketStatus } from '../../src/lib/threads.ts'

export default async (_req: Request, context: Context): Promise<Response> => {
  const status = await ticketStatus(context.params['ticket'] ?? '')
  return status === null
    ? Response.json({ message: 'No such thread' }, { status: 404 })
    : Response.json(status, { headers: { 'Cache-Control': 'no-store' } })
}

export const config: Config = { path: '/api/thread/:ticket', method: 'GET' }
