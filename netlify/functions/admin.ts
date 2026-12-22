import { readFile } from 'node:fs/promises'
import type { Config } from '@netlify/functions'
import { adminAction, adminAllowed } from '../../src/lib/admin.ts'
import { blobStore } from '../../src/lib/blobs.ts'
import { generateWithGateway } from '../../src/lib/gemini.ts'
import { liveDeps } from '../../src/lib/live.ts'
import { rewriteCaption } from '../../src/lib/moderate.ts'

const style = await readFile(new URL('../../assets/style-reference.png', import.meta.url))

export default async (req: Request): Promise<Response> => {
  if (!adminAllowed(req.headers.get('x-admin-key'), process.env['TAPESTRY_ADMIN_KEY'])) {return new Response('Forbidden', { status: 403 })}
  return adminAction(await req.json().catch(() => null), liveDeps(new URL(req.url).origin), { store: blobStore(), rewrite: rewriteCaption, generate: generateWithGateway, style })
}

export const config: Config = { path: '/api/admin', method: 'POST' }
