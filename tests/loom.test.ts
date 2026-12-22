import type { NetlifyDB } from '@netlify/database-dev'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { tileKey, type Store } from '../src/lib/blobs.ts'
import type { Generate } from '../src/lib/gemini.ts'
import type { RebuildDeps } from '../src/lib/rebuild.ts'
import type { Moderate, Verdict } from '../src/lib/moderate.ts'
import type { Deps } from '../src/lib/threads.ts'
import { startEmulator, stopEmulator, trackPools } from './emulator.ts'

const purgeCache = vi.hoisted(() => vi.fn(() => Promise.resolve()))
vi.mock('@netlify/database', async (importOriginal) => trackPools(await importOriginal<typeof import('@netlify/database')>()))
vi.mock('@netlify/cache', async (importOriginal) => ({ ...(await importOriginal<typeof import('@netlify/cache')>()), purgeCache }))

const { getSql } = await import('../src/lib/db.ts')
const { submitThread, ticketStatus, loomState, sweep } = await import('../src/lib/threads.ts')
const { listPanels } = await import('../src/lib/panels.ts')
const { weaveThread } = await import('../src/lib/weaver.ts')
const { adminAction, adminAllowed } = await import('../src/lib/admin.ts')
const { setSetting } = await import('../src/lib/settings.ts')
const { parseVerdict, rewriteCaption } = await import('../src/lib/moderate.ts')
const { zurichDay, nextZurichMidnight } = await import('../src/lib/day.ts')
const { MOMENTS, seedKey } = await import('../scripts/seed-moments.ts')

const NOW = new Date('2026-12-12T10:00:00Z')
const GOOD: Verdict = { allowed: true, reason: '', caption: 'HERE A BAKER RISES EARLY', scene: 'A baker lifts a loaf from an oven.' }
const REFUSED: Verdict = { allowed: false, reason: 'Please leave out private people.', caption: '', scene: '' }

let db: NetlifyDB
let moderated: string[]
let started: string[]

const make = (verdict: Verdict = GOOD): Deps => {
  const moderate: Moderate = (text) => {
    moderated.push(text)
    return Promise.resolve(verdict)
  }
  return { moderate, now: NOW, start: (ticket) => { started.push(ticket); return Promise.resolve() } }
}

const submit = (ip: string | null, verdict?: Verdict, text = 'I baked bread at dawn') => submitThread({ text, ip, seedKey: null }, make(verdict))

const memory = (): Store & { files: Map<string, Buffer> } => {
  const files = new Map<string, Buffer>()
  return { files, get: (key) => Promise.resolve(files.get(key) ?? null), set: (key, data) => { files.set(key, data); return Promise.resolve() } }
}

const tools = (store: Store = memory(), rewrite = (scene: string): Promise<string> => rewriteCaption(scene), generate: RebuildDeps['generate'] = () => Promise.reject(new Error('no image call expected'))): RebuildDeps => ({ store, rewrite, generate, style: Buffer.alloc(0) })

const plain = (): Promise<Buffer> => sharp({ create: { width: 1024, height: 576, channels: 3, background: '#d8ccb0' } }).png().toBuffer()

beforeAll(async () => { db = await startEmulator() })
afterAll(async () => { await stopEmulator(db) })
beforeEach(async () => {
  moderated = []
  started = []
  purgeCache.mockClear()
  const sql = getSql()
  await sql`truncate threads, visits, salts, counters, settings`
  await setSetting('daily_threads', '10')
})

const ticketOf = (outcome: Awaited<ReturnType<typeof submit>>): string => {
  if (outcome.status !== 202) {throw new Error(`Expected 202, got ${String(outcome.status)}`)}
  return outcome.body.ticket
}

describe('thread flow', () => {
  it('queues an allowed line and starts the job', async () => {
    const outcome = await submit('1.1.1.1')
    expect(outcome.status).toBe(202)
    expect(started).toEqual([ticketOf(outcome)])
    expect(await ticketStatus(ticketOf(outcome))).toEqual({ state: 'queued' })
  })

  it('refuses a bad line kindly, counts it, and never starts the image job', async () => {
    const outcome = await submit('1.1.1.1', REFUSED)
    expect(outcome).toEqual({ status: 422, body: { message: REFUSED.reason, threadsLeft: expect.any(Number) as number, loomOpen: true } })
    expect(started).toEqual([])
    const [counter] = await getSql()<{ n: number }>`select n from counters where name = 'refused'`
    expect(counter?.n).toBe(1)
    expect(await getSql()`select 1 from threads`).toHaveLength(0)
  })

  it('keeps the visitor text out of the database', async () => {
    await submit('1.1.1.1', GOOD, 'A very particular sentence')
    const dump = JSON.stringify(await getSql()`select * from threads`) + JSON.stringify(await getSql()`select * from visits`)
    expect(dump).not.toContain('particular')
    expect(dump).not.toContain('1.1.1.1')
  })

  it('answers 429 to a visitor second thread without asking the model', async () => {
    await submit('2.2.2.2')
    moderated = []
    const outcome = await submit('2.2.2.2')
    expect(outcome.status).toBe(429)
    expect(moderated).toEqual([])
  })

  it('answers 429 to the 11th thread of the day without asking the model', async () => {
    const late = { ...make(), now: new Date('2026-12-12T22:30:00Z') }
    const send = (ip: string): ReturnType<typeof submitThread> => submitThread({ text: 'I baked bread at dawn', ip, seedKey: null }, late)
    for (let visitor = 0; visitor < 10; visitor += 1) {expect((await send(`10.0.0.${String(visitor)}`)).status).toBe(202)}
    moderated = []
    const outcome = await send('10.0.1.1')
    expect(outcome.status).toBe(429)
    expect(moderated).toEqual([])
  })

  it('closes the loom at max_panels_total with the complete notice', async () => {
    await setSetting('max_panels_total', '2')
    await submit('3.0.0.1')
    await submit('3.0.0.2')
    expect((await submit('3.0.0.3')).status).toBe(503)
    const state = await loomState(NOW)
    expect(state.open).toBe(false)
    expect(state.notice).toContain('complete')
    expect((await listPanels(null, 24, NOW)).loomOpen).toBe(false)
  })

  it('takes one moment a day from everyone by default, and tells the next visitor it has been claimed', async () => {
    await getSql()`truncate settings`
    expect((await loomState(NOW)).threadsLeft).toBe(1)
    expect((await submit('3.1.0.1')).status).toBe(202)
    expect(await submit('3.1.0.2')).toEqual({ status: 429, body: { message: "Today's moment has been claimed. Sorry, no more today.", reopensAt: '2026-12-12T23:00:00.000Z', threadsLeft: 0, loomOpen: true } })
  })

  it('says the tapestry is complete, not claimed for today, when the last place goes while a moment is read', async () => {
    await setSetting('max_panels_total', '1')
    const racing: Deps = { ...make(), moderate: async () => { await submit('3.2.0.1'); return GOOD } }
    const outcome = await submitThread({ text: 'I baked bread at dawn', ip: '3.2.0.2', seedKey: null }, racing)
    expect(outcome).toEqual({ status: 429, body: { message: expect.stringContaining('The tapestry is complete') as string, threadsLeft: 0, loomOpen: false } })
  })

  it('answers 503 with the notice when the loom switch is off', async () => {
    await setSetting('loom_open', 'false')
    await setSetting('notice', 'Back after lunch.')
    const outcome = await submit('4.0.0.1')
    expect(outcome).toEqual({ status: 503, body: { message: 'Back after lunch.', threadsLeft: 0, loomOpen: false } })
    expect(moderated).toEqual([])
  })

  it('sweeps hashes, refusal counters and salts older than two full days, with no thread woven', async () => {
    const sql = getSql()
    await sql`insert into salts (day, salt) values ('2026-12-09', 'old'), ('2026-12-10', 'kept')`
    await sql`insert into counters (day, name, n) values ('2026-12-09', 'refused:x', 2), ('2026-12-10', 'refused:y', 1)`
    const [made] = await sql<{ ticket: string }>`insert into threads (caption, scene) values ('c', 's') returning ticket`
    await sql`insert into visits (day, visitor, ticket) values ('2026-12-09', 'old', ${made?.ticket ?? ''})`
    await sweep('2026-12-12')
    expect((await sql<{ salt: string }>`select salt from salts`).map((row) => row.salt)).toEqual(['kept'])
    expect((await sql<{ name: string }>`select name from counters`).map((row) => row.name)).toEqual(['refused:y'])
    expect(await sql`select 1 from visits`).toHaveLength(0)
  })

  it('runs the sweep daily from a scheduled function', async () => {
    const { config } = await import('../netlify/functions/sweep.ts')
    expect(config.schedule).toBe('@daily')
  })

  it('refuses a too short or too long line before anything else', async () => {
    expect((await submit('5.0.0.1', GOOD, 'hi')).status).toBe(422)
    expect((await submit('5.0.0.1', GOOD, 'x'.repeat(141))).status).toBe(422)
    expect(moderated).toEqual([])
  })

  it('tells people sharing an address apart by browser, and says why a refusal happened', async () => {
    const as = (cookie: string): ReturnType<typeof submitThread> => submitThread({ text: 'I baked bread at dawn', ip: '12.0.0.1', cookie, seedKey: null }, make())
    expect((await as('a')).status).toBe(202)
    expect(await as('a')).toEqual({ status: 429, body: { message: expect.stringContaining('You have already added your moment') as string, threadsLeft: expect.any(Number) as number, loomOpen: true } })
    expect((await as('b')).status).toBe(202)
    expect((await as('c')).status).toBe(202)
    expect(await as('d')).toEqual({ status: 429, body: { message: expect.stringContaining('from your IP address') as string, threadsLeft: expect.any(Number) as number, loomOpen: true } })
    expect((await submit('12.0.0.2')).status).toBe(202)
  })

  it('names the next Zurich midnight across winter, summer and the clock change', () => {
    const next = (iso: string): string => nextZurichMidnight(new Date(iso)).toISOString()
    expect(next('2026-12-12T10:00:00Z')).toBe('2026-12-12T23:00:00.000Z')
    expect(next('2026-07-01T10:00:00Z')).toBe('2026-07-01T22:00:00.000Z')
    expect(next('2026-03-29T12:00:00Z')).toBe('2026-03-29T22:00:00.000Z')
  })

  it('lists only the visible panels', async () => {
    const sql = getSql()
    for (const seq of [1, 2, 6]) {
      await sql`insert into threads (caption, scene, state, seq, woven_at) values ('HERE A BAKER RISES', 'scene', 'woven', ${seq}, now())`
    }
    await sql`insert into threads (caption, scene, state, seq, hidden, woven_at) values ('HERE', 'scene', 'woven', 7, true, now())`
    const list = await listPanels(null, 24, NOW)
    expect(list.panels).toHaveLength(3)
    expect(list.panels.map((panel) => panel.seq)).toEqual([1, 2, 6])
  })

  it('counts panels by position and gives the total', async () => {
    const sql = getSql()
    for (const seq of [1, 2, 6]) {
      await sql`insert into threads (caption, scene, state, seq, woven_at) values ('HERE A BAKER RISES', 'scene', 'woven', ${seq}, now())`
    }
    const list = await listPanels(null, 24, NOW)
    expect(list.panels.map((panel) => panel.position)).toEqual([1, 2, 3])
    expect(list.total).toBe(3)
  })

  it('uses the Zurich day', () => {
    expect(zurichDay(new Date('2026-12-12T23:30:00Z'))).toBe('2026-12-13')
  })
})

describe('a day paced evenly', () => {
  const at = (iso: string, ip: string): ReturnType<typeof submitThread> => submitThread({ text: 'I baked bread at dawn', ip, seedKey: null }, { ...make(), now: new Date(iso) })

  it('gives one thread at the start of the day and says when the next one opens', async () => {
    const early = '2026-12-11T23:30:00Z'
    expect((await loomState(new Date(early))).threadsLeft).toBe(1)
    expect((await at(early, '12.0.0.1')).status).toBe(202)
    const refused = await at(early, '12.0.0.2')
    expect(refused).toMatchObject({ status: 429, body: { reopensAt: '2026-12-12T01:24:00.000Z' } })
    expect((await loomState(new Date(early))).threadsLeft).toBe(0)
  })

  it('still has threads for someone arriving in the evening after a busy morning', async () => {
    for (const [n, hour] of [1, 2, 3, 4].entries()) {expect((await at(`2026-12-12T0${String(hour + 4)}:00:00Z`, `12.1.0.${String(n)}`)).status).toBe(202)}
    const evening = new Date('2026-12-12T19:00:00Z')
    expect((await loomState(evening)).threadsLeft).toBe(5)
    expect((await at('2026-12-12T19:00:00Z', '12.1.1.1')).status).toBe(202)
  })

  it('never earns more than the day total, and the next opening is midnight once it is taken', async () => {
    await setSetting('daily_threads', '2')
    const late = '2026-12-12T22:30:00Z'
    expect((await at(late, '12.2.0.1')).status).toBe(202)
    expect((await at(late, '12.2.0.2')).status).toBe(202)
    expect(await at(late, '12.2.0.3')).toMatchObject({ status: 429, body: { reopensAt: '2026-12-12T23:00:00.000Z' } })
  })

  it('follows a settings change with no deploy', async () => {
    const evening = new Date('2026-12-12T19:00:00Z')
    await setSetting('daily_threads', '24')
    expect((await loomState(evening)).threadsLeft).toBe(21)
  })
})

describe('spend guards', () => {
  it('stops a visitor whose lines keep being refused before the model is asked', async () => {
    for (let n = 0; n < 3; n += 1) {expect((await submit('11.0.0.1', REFUSED)).status).toBe(422)}
    expect((await submit('11.0.0.1', REFUSED)).status).toBe(429)
    expect(moderated).toHaveLength(3)
  })

  it('stops an address whose lines keep being refused, whatever the cookie', async () => {
    const as = (cookie: string): ReturnType<typeof submitThread> => submitThread({ text: 'I baked bread at dawn', ip: '11.0.0.9', cookie, seedKey: null }, make(REFUSED))
    for (let n = 0; n < 6; n += 1) {await as(crypto.randomUUID())}
    expect(moderated.length).toBeLessThanOrEqual(3 * 3)
    expect((await as(crypto.randomUUID())).status).toBe(429)
  })

  it('stops asking the model once the day moderation cap is spent', async () => {
    await setSetting('daily_moderations', '2')
    await submit('11.1.0.1', REFUSED)
    await submit('11.1.0.2', REFUSED)
    expect((await submit('11.1.0.3', REFUSED)).status).toBe(503)
    expect(moderated).toHaveLength(2)
  })

  it('counts the caption retry against the day moderation cap and lets it fall back once spent', async () => {
    await setSetting('daily_moderations', '2')
    const spent: boolean[] = []
    const retrying = (): Deps => ({
      ...make(),
      moderate: async (_text, spend) => { spent.push((await spend?.()) ?? true); return GOOD },
    })
    const send = (ip: string): ReturnType<typeof submitThread> => submitThread({ text: 'I baked bread at dawn', ip, seedKey: null }, retrying())
    expect((await send('11.1.1.1')).status).toBe(202)
    expect((await send('11.1.1.2')).status).toBe(503)
    expect(spent).toEqual([true])
    const [row] = await getSql()<{ n: number }>`select n from counters where name = 'moderated'`
    expect(row?.n).toBe(3)
  })

  it('keeps a paid picture counted when its thread fails afterwards', async () => {
    await setSetting('max_panels_total', '1')
    const ticket = ticketOf(await submit('11.2.0.1'))
    const generate = vi.fn(async () => ({ image: await plain(), usage: '{}' }))
    const store = memory()
    const broken: Store = { ...store, set: (key, data) => (key.startsWith('raw/') ? Promise.reject(new Error('blobs down')) : store.set(key, data)) }
    await weaveThread(ticket, { generate, store: broken, style: await plain() })
    expect(await ticketStatus(ticket)).toMatchObject({ state: 'failed' })
    expect((await loomState(NOW)).open).toBe(false)
    expect((await submit('11.2.0.2')).status).toBe(503)
    expect(generate).toHaveBeenCalledTimes(1)
  })
})

describe('weaving', () => {
  it('a failed weave frees the slot and marks the thread failed', async () => {
    const ticket = ticketOf(await submit('6.0.0.1'))
    const store = memory()
    await weaveThread(ticket, { generate: () => Promise.reject(new Error('gateway down')), store, style: await plain() })
    expect(await ticketStatus(ticket)).toMatchObject({ state: 'failed' })
    expect((await submit('6.0.0.1')).status).toBe(202)
  })

  it('weaves a tile, gives it the next seq and purges the cache', async () => {
    const ticket = ticketOf(await submit('7.0.0.1'))
    const store = memory()
    const generate = vi.fn(async () => ({ image: await plain(), usage: '{}' }))
    await weaveThread(ticket, { generate, store, style: await plain() })
    expect(await ticketStatus(ticket)).toEqual({ state: 'woven', seq: 1 })
    expect(store.files.has('tiles/1')).toBe(true)
    expect(store.files.has(`raw/${ticket}`)).toBe(true)
    expect(purgeCache).toHaveBeenCalledWith({ tags: ['panels'] })
    const list = await listPanels(null, 24, NOW)
    expect(list.panels).toMatchObject([{ seq: 1, caption: GOOD.caption, image: '/img/1.webp', alt: GOOD.scene, width: 1024, height: 720 }])
    expect(list.newest).toBe(1)
  })

  it('reuses the stored picture when a sealed retry follows a failed seal', async () => {
    const ticket = ticketOf(await submit('8.0.0.1'))
    const store = memory()
    const generate = vi.fn(async () => ({ image: await plain(), usage: '{}' }))
    const failing: Store = { ...store, set: (key, data) => (key.startsWith('tiles/') ? Promise.reject(new Error('blobs down')) : store.set(key, data)) }
    await expect(weaveThread(ticket, { generate, store: failing, style: await plain() })).rejects.toThrow('blobs down')
    expect(await ticketStatus(ticket)).toEqual({ state: 'queued' })
    await weaveThread(ticket, { generate, store, style: await plain() })
    expect(generate).toHaveBeenCalledTimes(1)
    expect(await ticketStatus(ticket)).toEqual({ state: 'woven', seq: 1 })
  })
})

describe('admin', () => {
  it('hides a panel from the list and shows it again', async () => {
    const ticket = ticketOf(await submit('9.0.0.1'))
    await weaveThread(ticket, { generate: async () => ({ image: await plain(), usage: '{}' }), store: memory(), style: await plain() })
    expect((await adminAction({ action: 'hide', seq: 1, hidden: true }, make(), tools())).status).toBe(200)
    expect((await listPanels(null, 24, NOW)).panels).toEqual([])
    expect((await listPanels(null, 24, NOW)).newest).toBeNull()
    await adminAction({ action: 'hide', seq: 1, hidden: false }, make(), tools())
    expect((await listPanels(null, 24, NOW)).panels).toHaveLength(1)
  })

  it('changes a setting and rejects unknown ones', async () => {
    expect((await adminAction({ action: 'set', key: 'daily_threads', value: '1' }, make(), tools())).status).toBe(200)
    await submit('9.1.0.1')
    expect((await submit('9.1.0.2')).status).toBe(429)
    expect((await adminAction({ action: 'set', key: 'drop_table', value: '1' }, make(), tools())).status).toBe(400)
  })

  it('seeds once per key and takes no visitor seat', async () => {
    const first = await adminAction({ action: 'seed', key: 'seed-01', text: 'I baked bread at dawn' }, make(), tools())
    const again = await adminAction({ action: 'seed', key: 'seed-01', text: 'I baked bread at dawn' }, make(), tools())
    expect(first.status).toBe(202)
    expect((await again.json() as { ticket: string }).ticket).toBe((await first.json() as { ticket: string }).ticket)
    expect(await getSql()`select 1 from visits`).toHaveLength(0)
  })

  describe('rebuild', () => {
    const weave = async (store: Store, ip: string, caption: string): Promise<string> => {
      const ticket = ticketOf(await submit(ip, { ...GOOD, caption }))
      await weaveThread(ticket, { generate: async () => ({ image: await plain(), usage: '{}' }), store, style: await plain() })
      return ticket
    }
    const rebuild = async (store: Store, rewrite: RebuildDeps['rewrite'], seq?: number): Promise<unknown> =>
      (await adminAction({ action: 'rebuild', ...(seq === undefined ? {} : { seq }) }, make(), tools(store, rewrite))).json()
    const rebuildAll = async (store: Store, rewrite: RebuildDeps['rewrite'], seqs: number[]): Promise<unknown[]> => {
      const out: unknown[] = []
      for (const seq of seqs) {out.push(await rebuild(store, rewrite, seq))}
      return out
    }

    it('redraws every tile under a new URL, rewrites only broken captions and reports a missing picture', async () => {
      const store = memory()
      await weave(store, '5.0.0.1', 'HERE I BAKED MY BREAD')
      await weave(store, '5.0.0.2', 'HERE A BAKER RISES EARLY')
      store.files.delete(`raw/${await weave(store, '5.0.0.3', 'HERE A PERSON BAKES')}`)
      const rewrite = vi.fn(() => Promise.resolve('HERE A BAKER LIFTS A LOAF'))
      expect(await rebuildAll(store, rewrite, [1, 2, 3])).toEqual([
        { rebuilt: [1], missing: [], rewritten: [1], stillBroken: [] },
        { rebuilt: [2], missing: [], rewritten: [], stillBroken: [] },
        { rebuilt: [], missing: [3], rewritten: [], stillBroken: [] },
      ])
      expect(rewrite).toHaveBeenCalledTimes(1)
      expect([...store.files.keys()].filter((key) => key.startsWith('tiles/')).sort()).toEqual(['tiles/1', 'tiles/1-1', 'tiles/2', 'tiles/2-1', 'tiles/3'])
      const { panels } = await listPanels(null, 24, NOW)
      expect(panels.map((panel) => [panel.image, panel.caption])).toEqual([
        ['/img/1.1.webp', 'HERE A BAKER LIFTS A LOAF'],
        ['/img/2.1.webp', 'HERE A BAKER RISES EARLY'],
        ['/img/3.webp', 'HERE A PERSON BAKES'],
      ])
      expect(purgeCache).toHaveBeenCalledWith({ tags: ['panels'] })
    })

    it('joins a panel to the previous visible one when panels between are hidden', async () => {
      const store = memory()
      for (const [index, ip] of ['5.8.0.1', '5.8.0.2', '5.8.0.3'].entries()) {await weave(store, ip, `HERE A BAKER RISES ${String(index)}`)}
      await adminAction({ action: 'hide', seq: 2, hidden: true }, make(), tools(store))
      await rebuild(store, () => Promise.reject(new Error('unused')), 3)
      const [{ finishBand }, { composeTile }] = await Promise.all([import('../src/lib/panel.ts'), import('../src/lib/tile.ts')])
      const band = await finishBand(await plain())
      const caption = 'HERE A BAKER RISES 2'
      expect(store.files.get('tiles/3-1')?.equals(await composeTile(band, caption, 3, 1))).toBe(true)
      expect(store.files.get('tiles/3-1')?.equals(await composeTile(band, caption, 3, 2))).toBe(false)
    })

    it('keeps a broken caption and says so when no rewrite is clean, and rebuilds the tile anyway', async () => {
      const store = memory()
      await weave(store, '5.1.0.1', 'HERE I BAKED MY BREAD')
      expect(await rebuild(store, () => Promise.reject(new Error('down')), 1)).toEqual({ rebuilt: [1], missing: [], rewritten: [], stillBroken: [1] })
      expect((await listPanels(null, 24, NOW)).panels[0]).toMatchObject({ caption: 'HERE I BAKED MY BREAD', image: '/img/1.1.webp' })
    })

    it('keeps a broken caption when the rewrite names no action', async () => {
      const store = memory()
      await weave(store, '5.4.0.1', 'HERE I BAKED MY BREAD')
      expect(await rebuild(store, () => Promise.resolve('HERE AN ELDERLY MAN'), 1)).toEqual({ rebuilt: [1], missing: [], rewritten: [], stillBroken: [1] })
      expect((await listPanels(null, 24, NOW)).panels[0]).toMatchObject({ caption: 'HERE I BAKED MY BREAD' })
    })

    it('accepts a plural rewrite and refuses a verbless plural one', async () => {
      const store = memory()
      await weave(store, '5.7.0.1', 'HERE I BAKED MY BREAD')
      expect(await rebuild(store, () => Promise.resolve('HERE TWO ELDERLY BROTHERS'), 1)).toEqual({ rebuilt: [1], missing: [], rewritten: [], stillBroken: [1] })
      expect(await rebuild(store, () => Promise.resolve('HERE TWO SISTERS ROW ACROSS THE BAY'), 1)).toEqual({ rebuilt: [1], missing: [], rewritten: [1], stillBroken: [] })
    })

    it('sets a caption that passes the rule and rebuilds under a new revision', async () => {
      const store = memory()
      await weave(store, '5.5.0.1', 'HERE I BAKED MY BREAD')
      const set = (seq: number, text: string): Promise<Response> => adminAction({ action: 'caption', seq, text }, make(), tools(store, () => Promise.reject(new Error('unused'))))
      expect((await set(1, 'here a choir of teachers sings')).status).toBe(200)
      expect((await listPanels(null, 24, NOW)).panels[0]).toMatchObject({ caption: 'HERE A CHOIR OF TEACHERS SINGS', image: '/img/1.1.webp' })
      expect(store.files.has('tiles/1')).toBe(true)
      expect((await set(9, 'HERE A BAKER RISES')).status).toBe(404)
    })

    it('refuses a caption that breaks the rule with 422 and changes nothing', async () => {
      const store = memory()
      await weave(store, '5.6.0.1', 'HERE A BAKER RISES EARLY')
      for (const text of ['HERE I BAKE MY BREAD', 'HERE A PERSON BAKES', 'HERE A BAKER RISES VERY EARLY IN THE DAY', 'HERE A BAKER BAKED']) {
        const response = await adminAction({ action: 'caption', seq: 1, text }, make(), tools(store, () => Promise.resolve('x')))
        expect(response.status).toBe(422)
        expect(await response.json()).toHaveProperty('message')
      }
      expect((await listPanels(null, 24, NOW)).panels[0]).toMatchObject({ caption: 'HERE A BAKER RISES EARLY', image: '/img/1.webp' })
    })

    it('regenerates one panel with one image call, keeps the old tile URL and stores a new revision', async () => {
      const store = memory()
      await weave(store, '5.8.0.1', 'HERE A BAKER RISES EARLY')
      const old = store.files.get(tileKey(1))
      const generate = vi.fn<Generate>(async () => ({ image: await sharp({ create: { width: 1024, height: 576, channels: 3, background: '#203040' } }).png().toBuffer(), usage: '{}' }))
      const response = await adminAction({ action: 'regenerate', seq: 1 }, make(), tools(store, () => Promise.reject(new Error('unused')), generate))
      expect([response.status, await response.json()]).toEqual([200, { regenerated: 1, rev: 1 }])
      expect(generate).toHaveBeenCalledTimes(1)
      expect(String(generate.mock.calls[0]?.[0])).toContain(GOOD.scene)
      expect(store.files.get(tileKey(1))).toBe(old)
      expect(store.files.has(tileKey(1, 1))).toBe(true)
      expect((await listPanels(null, 24, NOW)).panels[0]).toMatchObject({ image: '/img/1.1.webp', caption: 'HERE A BAKER RISES EARLY' })
    })

    it('refuses to regenerate once the image budget is spent and counts a regenerate against it', async () => {
      const store = memory()
      await weave(store, '5.9.0.1', 'HERE A BAKER RISES EARLY')
      await adminAction({ action: 'set', key: 'max_panels_total', value: '2' }, make(), tools())
      const generate = vi.fn<Generate>(async () => ({ image: await plain(), usage: '{}' }))
      const statuses: number[] = []
      for (let i = 0; i < 3; i++) {statuses.push((await adminAction({ action: 'regenerate', seq: 1 }, make(), tools(store, () => Promise.resolve('x'), generate))).status)}
      const [after] = await getSql()<{ n: number }>`select n from counters where name = 'images'`
      expect({ statuses, calls: generate.mock.calls.length, after: after?.n }).toEqual({ statuses: [200, 429, 429], calls: 1, after: 2 })
    })

    it('gives an unknown panel 404 and makes no image call', async () => {
      const generate = vi.fn(() => Promise.reject(new Error('unused')))
      const response = await adminAction({ action: 'regenerate', seq: 7 }, make(), tools(memory(), () => Promise.resolve('x'), generate))
      expect(response.status).toBe(404)
      expect(generate).not.toHaveBeenCalled()
    })

    it('refuses a rebuild without a whole-number seq', async () => {
      const store = memory()
      await weave(store, '5.3.0.1', 'HERE A BAKER RISES EARLY')
      for (const body of [{ action: 'rebuild' }, { action: 'rebuild', seq: 1.5 }]) {
        expect((await adminAction(body, make(), tools(store, () => Promise.resolve('x')))).status).toBe(400)
      }
      expect([...store.files.keys()].some((key) => key.startsWith('tiles/1-'))).toBe(false)
    })

    it('rebuilds a single panel and counts a second rebuild as the next revision', async () => {
      const store = memory()
      await weave(store, '5.2.0.1', 'HERE A BAKER RISES EARLY')
      await weave(store, '5.2.0.2', 'HERE A BAKER RISES EARLY')
      expect(await rebuild(store, () => Promise.resolve('x'), 2)).toMatchObject({ rebuilt: [2] })
      await rebuild(store, () => Promise.resolve('x'), 2)
      expect((await listPanels(null, 24, NOW)).panels.map((panel) => panel.image)).toEqual(['/img/1.webp', '/img/2.2.webp'])
      expect(store.files.has(tileKey(2, 2))).toBe(true)
    })
  })

  it('checks the admin key', () => {
    expect(adminAllowed('secret', 'secret')).toBe(true)
    expect(adminAllowed('wrong', 'secret')).toBe(false)
    expect(adminAllowed(null, 'secret')).toBe(false)
    expect(adminAllowed('', '')).toBe(false)
    expect(adminAllowed('x', undefined)).toBe(false)
  })
})

describe('moderation answers', () => {
  it('treats an allowed answer without a scene as unusable and a refusal as a refusal', () => {
    expect(parseVerdict({ allowed: true, reason: '', caption: 'HERE A BAKER', scene: '' })).toBeNull()
    expect(parseVerdict('nonsense')).toBeNull()
    expect(parseVerdict({ allowed: false })).toMatchObject({ allowed: false })
  })
})

describe('seed moments', () => {
  it('are unique lines of 3 to 140 characters with a key from each text', () => {
    expect(new Set(MOMENTS).size).toBe(MOMENTS.length)
    expect(MOMENTS.every((line) => line.length >= 3 && line.length <= 140)).toBe(true)
    expect(new Set(MOMENTS.map(seedKey)).size).toBe(MOMENTS.length)
    expect(seedKey(MOMENTS[0] ?? '')).toBe(seedKey(MOMENTS[0] ?? ''))
  })

  it('leave out the themes already on the cloth and leave 19 to weave', () => {
    expect(MOMENTS).toHaveLength(19)
    expect(MOMENTS.filter((line) => /sourdough|swim|\bcoat\b|neighbour|\bbook\b|\bbread\b/i.test(line))).toEqual([])
  })
})
