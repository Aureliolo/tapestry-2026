import type { Config } from '@netlify/functions'
import { panelsCacheHeaders } from '../../src/lib/cache.ts'
import { listPanels, MAX_PANELS } from '../../src/lib/panels.ts'

const whole = (value: string | null): number | null => (value !== null && /^\d{1,9}$/.test(value) ? Number(value) : null)

export default async (req: Request): Promise<Response> => {
  const query = new URL(req.url).searchParams
  const body = await listPanels(whole(query.get('before')), whole(query.get('limit')) ?? MAX_PANELS, new Date())
  return Response.json(body, { headers: panelsCacheHeaders() })
}

export const config: Config = { path: '/api/panels', method: 'GET' }
