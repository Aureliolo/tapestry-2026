import { createReadStream } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import sharp from 'sharp'
import { build } from 'vite'
import type { ThreadStatus } from '../../src/web/api.ts'

const TILES = join(import.meta.dirname, '..', 'fixtures', 'tiles')
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.webp': 'image/webp' }

export interface Behaviour {
  total: number
  loomOpen?: boolean
  /** Answers POST /api/thread. The default queues the thread and weaves it on the second poll. */
  /** Panels woven by others ahead of the visitor's thread. */
  woveAhead?: number
  /** Sequence numbers with no visible panel. */
  missing?: number[]
  threadsLeft?: number
  /** Makes the panel list fail, as when the API is down. */
  failPanels?: boolean
  post?: { status: number; body: object }
}

export interface Site {
  url: string
  /** Every API and image path asked for, in order. */
  requests: string[]
  close: () => Promise<void>
}

export const buildSite = async (): Promise<string> => {
  const outDir = await mkdtemp(join(tmpdir(), 'tapestry-site-'))
  await build({ root: join(import.meta.dirname, '..', '..'), logLevel: 'silent', build: { outDir, emptyOutDir: true } })
  return outDir
}

export const removeSite = (dir: string): Promise<void> => rm(dir, { recursive: true, force: true })

function json(response: ServerResponse, status: number, body: object): void {
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
}

export async function startSite(dist: string, behaviour: Behaviour): Promise<Site> {
  let total = behaviour.total
  let polls = 0
  const requests: string[] = []
  const sizes = await Promise.all([1, 2, 3, 4, 5, 6].map((tile) => sharp(join(TILES, `${tile}.webp`)).metadata()))

  const panel = (seq: number): object => ({ seq, caption: `Moment ${seq}`, image: `/img/${seq}.webp`, alt: `Panel ${seq}`, width: sizes[(seq - 1) % 6]?.width, height: sizes[(seq - 1) % 6]?.height, createdAt: new Date(Date.UTC(2026, 5, seq, 10)).toISOString(), position: visible().indexOf(seq) + 1 })

  const visible = (): number[] => Array.from({ length: total }, (_unused, index) => index + 1).filter((seq) => !(behaviour.missing ?? []).includes(seq))

  function panels(query: URLSearchParams): object {
    const before = Number(query.get('before') ?? total + 1)
    const limit = Math.min(Number(query.get('limit')), 24)
    const seqs = visible().filter((seq) => seq < before).slice(-limit)
    return { panels: seqs.map(panel), newest: total, total: visible().length, threadsLeft: behaviour.threadsLeft ?? 7, reopensAt: '2026-12-12T23:00:00.000Z', loomOpen: behaviour.loomOpen ?? true, notice: behaviour.loomOpen === false ? 'The loom is closed for the night.' : null }
  }

  function ticket(): ThreadStatus {
    polls += 1
    if (polls < 2) {return { state: 'weaving' }}
    total += 1 + (behaviour.woveAhead ?? 0)
    return { state: 'woven', seq: total }
  }

  async function serveFile(path: string, response: ServerResponse): Promise<void> {
    const tile = /^\/img\/(?<seq>\d+)\.webp$/u.exec(path)?.groups?.['seq']
    const file = tile === undefined ? join(dist, normalize(path).replace(/^[/\\]+/u, '')) : join(TILES, `${(Number(tile) - 1) % 6 + 1}.webp`)
    const known = await readFile(file).then(() => true, () => false)
    if (!known) {
      // As on Netlify: share links get the app, any other unknown path gets the 404 page.
      const shared = path.startsWith('/p/')
      response.writeHead(shared ? 200 : 404, { 'content-type': 'text/html' })
      createReadStream(join(dist, shared ? 'index.html' : '404.html')).pipe(response)
      return
    }
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
    createReadStream(file).pipe(response)
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://localhost')
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/img/')) {
      requests.push(request.url ?? '')
    }
    if (url.pathname === '/api/panels') {
      json(response, behaviour.failPanels === true ? 503 : 200, behaviour.failPanels === true ? { message: 'down' } : panels(url.searchParams))
    }
    else if (url.pathname === '/api/thread' && request.method === 'POST') {
      const answer = behaviour.post ?? { status: 202, body: { ticket: 't1', position: 2 } }
      json(response, answer.status, answer.body)
    } else if (url.pathname === '/api/thread/t1') {
      json(response, 200, ticket())
    }
    else {
      await serveFile(url.pathname === '/' ? '/index.html' : url.pathname, response)
    }
  }

  const server: Server = createServer((request, response) => {
    handle(request, response).catch(() => response.writeHead(500).end())
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  const { port } = server.address() as AddressInfo
  return { url: `http://127.0.0.1:${port}`, requests, close: () => new Promise((resolve) => {
      server.close(() => {
        resolve()
      })
    }),
  }
}
