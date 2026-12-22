import type { Config, Context } from '@netlify/edge-functions'
import { defaultShareMeta, panelSeqFromPath, shareMeta, type SharePanel } from '../../src/web/share.ts'

async function findPanel(origin: URL, seq: number): Promise<SharePanel | undefined> {
  const response = await fetch(new URL(`/api/panels?before=${seq + 1}&limit=1`, origin))
  if (!response.ok) {
    return undefined
  }
  const body = (await response.json()) as { panels: SharePanel[] }
  return body.panels.find((panel) => panel.seq === seq)
}

export default async function share(request: Request, context: Context): Promise<Response> {
  const url = new URL(request.url)
  const seq = panelSeqFromPath(url.pathname)
  const page = await context.next()
  const panel = seq === null ? undefined : await findPanel(url, seq).catch(() => undefined)
  const headers = new Headers(page.headers)
  headers.delete('content-length')
  const html = await page.text()
  return new Response(panel === undefined ? defaultShareMeta(html, url.origin) : shareMeta(html, panel, url.origin), { status: panel === undefined && url.pathname.startsWith('/p/') ? 404 : page.status, headers })
}

export const config: Config = { path: ['/', '/p/*'] }
