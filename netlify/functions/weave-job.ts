import { readFile } from 'node:fs/promises'
import type { Config } from '@netlify/functions'
import { adminAllowed } from '../../src/lib/admin.ts'
import { blobStore } from '../../src/lib/blobs.ts'
import { generateWithGateway } from '../../src/lib/gemini.ts'
import { weaveThread } from '../../src/lib/weaver.ts'

const style = await readFile(new URL('../../assets/style-reference.png', import.meta.url))

export default async (req: Request): Promise<void> => {
  if (!adminAllowed(req.headers.get('x-admin-key'), process.env['TAPESTRY_ADMIN_KEY'])) {return}
  const body: unknown = await req.json().catch(() => null)
  if (typeof body === 'object' && body !== null && 'ticket' in body && typeof body.ticket === 'string') {
    await weaveThread(body.ticket, { generate: generateWithGateway, store: blobStore(), style })
  }
}

/** A background function takes no custom path, so live.ts calls it by name. */
export const config: Config = { background: true }
