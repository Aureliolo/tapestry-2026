import { getSql, locked } from './db.ts'
import { earnedThreads, nextThreadAt, visitorKey, zurichDay } from './day.ts'
import { note } from './log.ts'
import type { Moderate } from './moderate.ts'
import { getSettings } from './settings.ts'

const MIN_TEXT = 3
const MAX_TEXT = 140
const CLOSED = 'The loom is closed for now.'
const COMPLETE = 'The tapestry is complete. Thank you to everyone who added a moment.'
const BUSY = 'The loom is resting for a moment. Please try again shortly.'
const STALE_MINUTES = 20
const MAX_REFUSALS = 3
const SITE_DAY = '1970-01-01'
const MAX_PER_ADDRESS = 3
const MINE = 'You have already added your moment today. Come back after midnight, Zurich time, to add another.'
const SHARED = `${String(MAX_PER_ADDRESS)} moments have already been added from your IP address today. Come back after midnight, Zurich time.`
const CLAIMED = "Today's moment has been claimed. Sorry, no more today."

interface Seats {
  mine: number
  household: number
  today: number
}

interface Refusal {
  message: string
  /** When the next thread opens, for refusals that wait on the clock. */
  reopensAt?: string
}

const refusalFor = (seats: Seats, now: Date, dailyThreads: number): Refusal | null => {
  if (seats.mine > 0) {return { message: MINE }}
  if (seats.household >= MAX_PER_ADDRESS) {return { message: SHARED }}
  return seats.today >= earnedThreads(now, dailyThreads) ? { message: CLAIMED, reopensAt: nextThreadAt(now, dailyThreads, seats.today).toISOString() } : null
}

export interface LoomState {
  open: boolean
  notice: string | null
  threadsLeft: number
  /** When the next thread opens. */
  reopensAt: Date
}

type Attempt =
  | { status: 202; body: { ticket: string; position: number } }
  | { status: 422 | 429 | 503; body: Refusal }

export type Outcome = Extract<Attempt, { status: 202 }> | { status: 422 | 429 | 503; body: Refusal & { threadsLeft: number; loomOpen: boolean } }

export interface Submission {
  text: string
  /** The caller's address, or null for the admin path, which has no daily seat to take. */
  ip: string | null
  /** The caller's first-party browser id, which tells people sharing one address apart. */
  cookie?: string
  seedKey: string | null
}

export interface Deps {
  moderate: Moderate
  /** Starts the background weave of a queued thread. */
  start: (ticket: string) => Promise<void>
  now: Date
}

/** Whether the loom takes threads, and how many seats are left now. The day's threads are earned evenly through the Zurich day. The total counts paid pictures, so a failed thread does not give its place back. */
export async function loomState(now: Date): Promise<LoomState> {
  const settings = await getSettings()
  const [row] = await getSql()<{ total: number; today: number }>`
    select greatest((select count(*) from threads where state <> 'failed'),
                    coalesce((select n from counters where day = ${SITE_DAY} and name = 'images'), 0))::int as total,
           (select count(*) from visits where day = ${zurichDay(now)})::int as today`
  const [total, today] = [row?.total ?? 0, row?.today ?? 0]
  const full = total >= settings.maxPanelsTotal
  const open = settings.loomOpen && !full
  return {
    open,
    notice: settings.notice || (full ? COMPLETE : null),
    threadsLeft: open ? Math.max(0, Math.min(earnedThreads(now, settings.dailyThreads) - today, settings.maxPanelsTotal - total)) : 0,
    reopensAt: nextThreadAt(now, settings.dailyThreads, today),
  }
}

/** Marks a thread failed and gives its visitor the day's seat back. */
export async function failThread(ticket: string, message: string): Promise<void> {
  const sql = getSql()
  await sql`update threads set state = 'failed', message = ${message} where ticket = ${ticket} and state <> 'woven'`
  await sql`delete from visits where ticket = ${ticket}`
}

async function position(ticket: string): Promise<number> {
  const [row] = await getSql()<{ ahead: number }>`
    select count(*)::int as ahead from threads
    where state in ('queued', 'weaving') and created_at <= (select created_at from threads where ticket = ${ticket})`
  return row?.ahead ?? 1
}

/** Deletes hashes, refusal counters and salts older than two full days. */
export async function sweep(day: string): Promise<void> {
  const sql = getSql()
  await sql`delete from visits where day < ${day}::date - 2`
  await sql`delete from salts where day < ${day}::date - 2`
  await sql`delete from counters where day < ${day}::date - 2 and day <> ${SITE_DAY}`
}

/**
 * The thread flow: length, switches and seats are checked before any model call, then one moderation call,
 * then the seat and the queue row are taken under the loom lock. Refused lines leave only a counter.
 */
export async function submitThread(input: Submission, deps: Deps): Promise<Outcome> {
  const outcome = await attempt(input, deps)
  if (outcome.status === 202) {return outcome}
  const { threadsLeft, open: loomOpen } = await loomState(deps.now)
  return { status: outcome.status, body: { ...outcome.body, threadsLeft, loomOpen } }
}

async function attempt(input: Submission, deps: Deps): Promise<Attempt> {
  const text = input.text.trim()
  if (text.length < MIN_TEXT || text.length > MAX_TEXT) {
    return { status: 422, body: { message: `Tell us one moment of your year in ${String(MIN_TEXT)} to ${String(MAX_TEXT)} characters.` } }
  }
  const day = zurichDay(deps.now)
  const settingsNow = await getSettings()
  const state = await loomState(deps.now)
  if (!state.open) {return { status: 503, body: { message: state.notice ?? CLOSED } }}
  const who = input.ip === null ? null : await visitorKey(input.ip, input.cookie ?? '', day)
  const visitor = who?.visitor ?? null
  if (who !== null) {
    const [seats] = await getSql()<Seats>`
      select (select count(*) from visits where day = ${day} and visitor = ${who.visitor})::int as mine,
             (select count(*) from visits where day = ${day} and visitor like ${`${who.household}:%`})::int as household,
             (select count(*) from visits where day = ${day})::int as today`
    const refusal = seats === undefined ? null : refusalFor(seats, deps.now, settingsNow.dailyThreads)
    if (refusal !== null) {return { status: 429, body: refusal }}
  }
  const spend = async (): Promise<boolean> => {
    const [calls] = await getSql()<{ n: number }>`
      insert into counters (day, name, n) values (${day}, 'moderated', 1)
      on conflict (day, name) do update set n = counters.n + 1 returning n`
    return (calls?.n ?? 0) <= settingsNow.dailyModerations
  }
  if (who !== null) {
    const [refused] = await getSql()<{ n: number }>`select n from counters where day = ${day} and name = ${`refused:${who.household}`}`
    if ((refused?.n ?? 0) >= MAX_REFUSALS) {return { status: 429, body: { message: 'Too many moments were refused today. Come back tomorrow.' } }}
    if (!(await spend())) {return { status: 503, body: { message: BUSY } }}
  }
  let verdict
  try {
    verdict = await deps.moderate(text, spend)
  } catch (error) {
    note('moderation failed', { message: error instanceof Error ? error.message.slice(0, 200) : 'unknown' })
    return { status: 503, body: { message: BUSY } }
  }
  if (!verdict.allowed) {
    note('refused', { reason: verdict.reason })
    const sql = getSql()
    await sql`insert into counters (day, name, n) values (${day}, 'refused', 1) on conflict (day, name) do update set n = counters.n + 1`
    if (who !== null) {await sql`insert into counters (day, name, n) values (${day}, ${`refused:${who.household}`}, 1) on conflict (day, name) do update set n = counters.n + 1`}
    return { status: 422, body: { message: verdict.reason } }
  }
  const settings = await getSettings()
  const seat = await locked(async (query): Promise<{ ticket: string } | { refusal: Refusal }> => {
    const [row] = await query<Seats & { total: number }>(
      `select greatest((select count(*) from threads where state <> 'failed'),
                       coalesce((select n from counters where day = '1970-01-01' and name = 'images'), 0))::int as total,
              (select count(*) from visits where day = $1)::int as today,
              (select count(*) from visits where day = $1 and visitor = $2)::int as mine,
              (select count(*) from visits where day = $1 and visitor like $3)::int as household`,
      [day, visitor, `${who?.household ?? ''}:%`],
    )
    if ((row?.total ?? 0) >= settings.maxPanelsTotal) {return { refusal: { message: COMPLETE } }}
    const refusal = visitor === null || row === undefined ? null : refusalFor(row, deps.now, settings.dailyThreads)
    if (refusal !== null) {return { refusal }}
    const [created] = await query<{ ticket: string }>(
      'insert into threads (caption, scene, seed_key) values ($1, $2, $3) returning ticket',
      [verdict.caption, verdict.scene, input.seedKey],
    )
    if (created === undefined) {return { refusal: { message: BUSY } }}
    if (visitor !== null) {await query('insert into visits (day, visitor, ticket) values ($1, $2, $3)', [day, visitor, created.ticket])}
    return { ticket: created.ticket }
  })
  if ('refusal' in seat) {return { status: 429, body: seat.refusal }}
  const { ticket } = seat
  try {
    await deps.start(ticket)
  } catch (error) {
    note('start failed', { message: error instanceof Error ? error.message.slice(0, 200) : 'unknown' })
    await failThread(ticket, BUSY)
    return { status: 503, body: { message: BUSY } }
  }
  await sweep(day)
  return { status: 202, body: { ticket, position: await position(ticket) } }
}

export interface TicketStatus {
  state: 'queued' | 'weaving' | 'woven' | 'failed'
  seq?: number
  message?: string
}

/** A thread that has sat unfinished for twenty minutes is given up on, so a dead job cannot hold a seat for ever. */
export async function ticketStatus(ticket: string): Promise<TicketStatus | null> {
  const sql = getSql()
  await sql`update threads set state = 'failed', message = 'The loom lost this moment. Please try again.'
    where ticket = ${ticket} and state in ('queued', 'weaving') and created_at < now() - ${STALE_MINUTES} * interval '1 minute'`
  await sql`delete from visits where ticket = ${ticket} and exists (select 1 from threads where ticket = ${ticket} and state = 'failed')`
  const [row] = await sql<{ state: TicketStatus['state']; seq: number | null; message: string | null }>`select state, seq, message from threads where ticket = ${ticket}`
  if (row === undefined) {return null}
  return { state: row.state, ...(row.state === 'woven' && row.seq !== null ? { seq: row.seq } : {}), ...(row.message === null ? {} : { message: row.message }) }
}
