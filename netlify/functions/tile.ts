import type { Config, Context } from '@netlify/functions'
import { blobStore, tileKey } from '../../src/lib/blobs.ts'
import { visibleRev } from '../../src/lib/panels.ts'
import { cacheHeaders } from '@netlify/cache'

export default async (_req: Request, context: Context): Promise<Response> => {
  const match = /^(?<seq>\d{1,9})(?:\.(?<rev>\d{1,6}))?\.webp$/.exec(context.params['file'] ?? '')
  const seq = match?.groups?.['seq'] === undefined ? null : Number(match.groups['seq'])
  const rev = Number(match?.groups?.['rev'] ?? 0)
  const current = seq === null ? null : await visibleRev(seq)
  const tile = seq !== null && current !== null && rev <= current ? await blobStore().get(tileKey(seq, rev)) : null
  if (tile === null) {return new Response('Not found', { status: 404 })}
  return new Response(new Uint8Array(tile), {
    headers: { ...cacheHeaders({ durable: true, ttl: 31_536_000, tags: ['panels'] }), 'content-type': 'image/webp', 'Cache-Control': 'public, max-age=31536000, immutable' },
  })
}

export const config: Config = { path: '/img/:file', method: 'GET' }
