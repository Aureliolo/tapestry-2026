export interface Panel {
  seq: number
  caption: string
  image: string
  alt: string
  width: number
  height: number
  createdAt: string
  position: number
}

export interface PanelsPage {
  panels: Panel[]
  newest: number | null
  total: number
  threadsLeft: number
  loomOpen: boolean
  notice: string | null
  reopensAt: string
}

export type ThreadStatus =
  | { state: 'queued' }
  | { state: 'weaving' }
  | { state: 'woven'; seq: number }
  | { state: 'failed'; message: string }
  | { state: 'refused'; message: string }

export type Submission = { ok: true; ticket: string; position: number } | { ok: false; message: string; reopensAt?: string; threadsLeft?: number; loomOpen?: boolean }

const UNREACHABLE = 'The loom could not be reached. Please try again in a moment.'

export async function getPanels(query: { before?: number; limit: number }): Promise<PanelsPage> {
  const params = new URLSearchParams({ limit: String(query.limit) })
  if (query.before !== undefined) {
    params.set('before', String(query.before))
  }
  const response = await fetch(`/api/panels?${params.toString()}`)
  if (!response.ok) {throw new Error(`panels answered ${response.status}`)}
  return (await response.json()) as PanelsPage
}

export async function postThread(text: string): Promise<Submission> {
  try {
    const response = await fetch('/api/thread', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
    })
    const body = (await response.json().catch(() => ({}))) as Partial<{ ticket: string; position: number; message: string; reopensAt: string; threadsLeft: number; loomOpen: boolean }>
    if (response.status === 202 && body.ticket !== undefined) {return { ok: true, ticket: body.ticket, position: body.position ?? 1 }}
    return { ok: false, message: body.message ?? UNREACHABLE, ...(body.reopensAt === undefined ? {} : { reopensAt: body.reopensAt }), ...(body.threadsLeft === undefined ? {} : { threadsLeft: body.threadsLeft }), ...(body.loomOpen === undefined ? {} : { loomOpen: body.loomOpen }) }
  } catch {
    return { ok: false, message: UNREACHABLE }
  }
}

export async function getTicket(ticket: string): Promise<ThreadStatus> {
  const response = await fetch(`/api/thread/${encodeURIComponent(ticket)}`)
  if (!response.ok) {throw new Error(`ticket answered ${response.status}`)}
  return (await response.json()) as ThreadStatus
}
