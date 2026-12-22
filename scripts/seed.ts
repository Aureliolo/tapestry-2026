import { MOMENTS, seedKey } from './seed-moments.ts'

/** Usage: TAPESTRY_ADMIN_KEY=... node scripts/seed.ts https://site.example. Weaves each moment in turn, skips those done (the key comes from the text), retries a busy loom, stops at the first failure. */
const [site] = process.argv.slice(2)
const key = process.env['TAPESTRY_ADMIN_KEY']
if (site === undefined || key === undefined || key === '') {throw new Error('Give the site address and set TAPESTRY_ADMIN_KEY')}

const call = async (path: string, body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> => {
  const response = await fetch(new URL(path, site), {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'x-admin-key': key, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, ms)
})

const RETRIES = 5

const send = async (key: string, text: string): ReturnType<typeof call> => {
  for (let attempt = 1; ; attempt += 1) {
    const sent = await call('/api/admin', { action: 'seed', key, text })
    if (sent.status !== 503 || attempt === RETRIES) {return sent}
    await pause(20_000)
  }
}

for (const text of MOMENTS) {
  const label = seedKey(text)
  const sent = await send(label, text)
  const ticket = sent.body['ticket']
  if (typeof ticket !== 'string') {throw new Error(`${label}: ${JSON.stringify(sent.body)}`)}
  for (;;) {
    const { body } = await call(`/api/thread/${ticket}`)
    if (body['state'] === 'woven') {break}
    if (body['state'] === 'failed') {throw new Error(`${label} failed: ${JSON.stringify(body['message'])}`)}
    await pause(5000)
  }
  console.log(`${label} woven`)
}
