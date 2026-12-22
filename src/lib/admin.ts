import { createHash, timingSafeEqual } from 'node:crypto'
import { purgePanels } from './cache.ts'
import { getSql } from './db.ts'
import { checkCaption } from './moderate.ts'
import { note } from './log.ts'
import { SETTING_KEYS, setSetting } from './settings.ts'
import { rebuildTiles, regenerateTile, type RebuildDeps } from './rebuild.ts'
import { submitThread, ticketStatus, type Deps } from './threads.ts'

const digest = (value: string): Buffer => createHash('sha256').update(value).digest()

/** Compares digests, so the length of the key never shows in the timing. */
export const adminAllowed = (given: string | null, key: string | undefined): boolean =>
  key !== undefined && key !== '' && given !== null && timingSafeEqual(digest(given), digest(key))

const record = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {})

const json = (status: number, body: unknown): Response => Response.json(body, { status })

/** One of: set a switch, hide or show a panel, rebuild one tile from its stored picture, draw a panel's picture again, set a panel's caption and rebuild it, or seed a moment through the normal moderation and queue without a visitor's seat. */
export async function adminAction(raw: unknown, deps: Deps, rebuild: RebuildDeps): Promise<Response> {
  const body = record(raw)
  const { action, key, value, seq, hidden, text } = body
  if (action === 'set' && typeof key === 'string' && SETTING_KEYS.includes(key) && typeof value === 'string') {
    await setSetting(key, value)
    await purgePanels()
    return json(200, { ok: true })
  }
  if (action === 'hide' && typeof seq === 'number' && typeof hidden === 'boolean') {
    const rows = await getSql()<{ seq: number }>`update threads set hidden = ${hidden} where seq = ${seq} returning seq`
    if (rows.length === 0) {return json(404, { message: 'No such panel' })}
    note('hidden', { seq, hidden })
    await purgePanels()
    return json(200, { ok: true })
  }
  if (action === 'rebuild' && Number.isInteger(seq)) {
    return json(200, await rebuildTiles(rebuild, seq as number))
  }
  if (action === 'regenerate' && Number.isInteger(seq)) {
    const result = await regenerateTile(rebuild, seq as number)
    if (result === 'spent') {return json(429, { message: 'Image budget spent' })}
    return result === null ? json(404, { message: 'No such panel' }) : json(200, result)
  }
  if (action === 'caption' && Number.isInteger(seq) && typeof text === 'string') {
    const checked = checkCaption(text)
    if ('reason' in checked) {return json(422, { message: checked.reason })}
    const result = await rebuildTiles(rebuild, seq as number, checked.caption)
    return result.rebuilt.length === 0 && result.missing.length === 0 ? json(404, { message: 'No such panel' }) : json(200, result)
  }
  if (action === 'seed' && typeof key === 'string' && key !== '' && typeof text === 'string') {
    const [existing] = await getSql()<{ ticket: string }>`select ticket from threads where seed_key = ${key} and state <> 'failed'`
    if (existing !== undefined) {return json(200, { ticket: existing.ticket, ...(await ticketStatus(existing.ticket)) })}
    const outcome = await submitThread({ text, ip: null, seedKey: key }, deps)
    return json(outcome.status, outcome.body)
  }
  return json(400, { message: 'Unknown action' })
}
