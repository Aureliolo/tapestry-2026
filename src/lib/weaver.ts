import { rawKey, tileKey, type Store } from './blobs.ts'
import { purgePanels } from './cache.ts'
import { locked, getSql } from './db.ts'
import { getSettings } from './settings.ts'
import type { Generate } from './gemini.ts'
import { note } from './log.ts'
import { finishBand } from './panel.ts'
import { previousVisible } from './panels.ts'
import { scenePrompt } from './prompt.ts'
import { composeTile } from './tile.ts'
import { failThread } from './threads.ts'

export interface WeaveDeps {
  generate: Generate
  store: Store
  style: Buffer
}

/** Takes one slot of the image budget, then draws and stores the panel's picture. Null when the budget is spent, with no image call made. */
export async function drawPicture(deps: WeaveDeps, ticket: string, scene: string): Promise<Buffer | null> {
  const [attempt] = await getSql()<{ n: number }>`
    insert into counters (day, name, n) values ('1970-01-01', 'images', 1)
    on conflict (day, name) do update set n = counters.n + 1 where counters.n < ${(await getSettings()).maxPanelsTotal} returning n`
  if (attempt === undefined) {return null}
  const raw = (await deps.generate(scenePrompt(scene), [deps.style])).image
  await deps.store.set(rawKey(ticket), raw)
  return raw
}

const FAILED = "The loom could not weave this one. Today's moment is free again, so please try once more."

/**
 * Weaves one queued thread. A failed picture frees the visitor's seat for good. A failed seal puts the
 * thread back in the queue and throws, so Netlify retries and the paid picture is reused from the store.
 */
export async function weaveThread(ticket: string, deps: WeaveDeps): Promise<void> {
  const [claimed] = await getSql()<{ caption: string; scene: string }>`
    update threads set state = 'weaving' where ticket = ${ticket} and state = 'queued' returning caption, scene`
  if (claimed === undefined) {return}
  let band: Buffer
  try {
    const raw = (await deps.store.get(rawKey(ticket))) ?? (await drawPicture(deps, ticket, claimed.scene))
    if (raw === null) {throw new Error('image budget spent')}
    band = await finishBand(raw)
  } catch (error) {
    note('weave failed', { message: error instanceof Error ? error.message.slice(0, 200) : 'unknown' })
    await failThread(ticket, FAILED)
    return
  }
  try {
    const sealed = await locked(async (query) => {
      const [open] = await query<{ ticket: string }>("select ticket from threads where ticket = $1 and state = 'weaving'", [ticket])
      if (open === undefined) {return false}
      const [next] = await query<{ seq: number }>('select coalesce(max(seq), 0)::int + 1 as seq from threads')
      const seq = next?.seq ?? 1
      await deps.store.set(tileKey(seq), await composeTile(band, claimed.caption, seq, await previousVisible(seq)))
      await query("update threads set state = 'woven', seq = $2, woven_at = now() where ticket = $1", [ticket, seq])
      return true
    })
    if (sealed) {await purgePanels()}
  } catch (error) {
    await getSql()`update threads set state = 'queued' where ticket = ${ticket} and state = 'weaving'`
    throw error
  }
}
