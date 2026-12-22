import { createHash } from 'node:crypto'
import { getSql } from './db.ts'

/** The Zurich calendar day, as YYYY-MM-DD. */
export const zurichDay = (now: Date): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(now)

/** The first instant of the next Zurich day, found by bisection so daylight saving needs no special case. */
export function nextZurichMidnight(now: Date): Date {
  const today = zurichDay(now)
  let [low, high] = [Math.floor(now.getTime() / 1000), Math.floor(now.getTime() / 1000) + 25 * 3600]
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    if (zurichDay(new Date(middle * 1000)) === today) {low = middle} else {high = middle}
  }
  return new Date(high * 1000)
}

/** The first instant of the current Zurich day. */
function zurichDayStart(now: Date): Date {
  const today = zurichDay(now)
  let [low, high] = [Math.floor(now.getTime() / 1000) - 25 * 3600, Math.floor(now.getTime() / 1000)]
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    if (zurichDay(new Date(middle * 1000)) === today) {high = middle} else {low = middle}
  }
  return new Date(high * 1000)
}

/** The day's threads earned so far: the first opens with the day and the rest follow at even gaps, never above the day's total. */
export function earnedThreads(now: Date, daily: number): number {
  const start = zurichDayStart(now).getTime()
  const length = nextZurichMidnight(now).getTime() - start
  return Math.min(daily, Math.floor((daily * (now.getTime() - start)) / length) + 1)
}

/** When the thread after `taken` threads is earned, or the next midnight once the day's total is taken. */
export function nextThreadAt(now: Date, daily: number, taken: number): Date {
  const midnight = nextZurichMidnight(now)
  if (taken >= daily) {return midnight}
  const start = zurichDayStart(now).getTime()
  return new Date(start + Math.ceil((taken * (midnight.getTime() - start)) / daily))
}

export interface VisitorKey {
  /** Names one browser on one address. */
  visitor: string
  /** Names the address alone, and is the start of every visitor key behind it. */
  household: string
}

/** Digests of the caller's address and browser cookie with the day's own random salt, so neither is stored and the digests mean nothing tomorrow. */
export async function visitorKey(ip: string, cookie: string, day: string): Promise<VisitorKey> {
  const sql = getSql()
  await sql`insert into salts (day, salt) values (${day}, gen_random_uuid()::text) on conflict (day) do nothing`
  const [row] = await sql<{ salt: string }>`select salt from salts where day = ${day}`
  const digest = (value: string): string => createHash('sha256').update(`${row?.salt ?? ''}${value}`).digest('hex')
  const household = digest(ip)
  return { household, visitor: `${household}:${digest(cookie)}` }
}
