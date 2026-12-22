import { rawKey, tileKey, type Store } from './blobs.ts'
import { purgePanels } from './cache.ts'
import { getSql } from './db.ts'
import type { Generate } from './gemini.ts'
import { captionBroken, namesAction } from './moderate.ts'
import { finishBand } from './panel.ts'
import { composeTile } from './tile.ts'
import { previousVisible } from './panels.ts'
import { drawPicture } from './weaver.ts'

export interface RebuildDeps {
  store: Store
  rewrite: (scene: string) => Promise<string>
  generate: Generate
  style: Buffer
}

export interface RebuildResult {
  rebuilt: number[]
  /** Panels with no stored picture. Nothing is drawn for them. */
  missing: number[]
  rewritten: number[]
  /** Panels whose caption breaks the rule and could not be rewritten. */
  stillBroken: number[]
}

/** What a regenerate did. */
export interface RegenerateResult {
  regenerated: number
  rev: number
}

interface Row {
  ticket: string
  seq: number
  caption: string
  scene: string
  rev: number
}

/**
 * Redraws one woven tile, a hidden one too, from its stored picture with no image call. One panel per call: a tile takes seconds of CPU, so all of them cannot finish inside one request. A caption is rewritten
 * from its scene only where it breaks the caption rule, and only to one that names an action. A `chosen` caption replaces the stored one without a rewrite. Each tile goes to a new revision, so the old URL keeps its old tile.
 */
export async function rebuildTiles(deps: RebuildDeps, only: number, chosen?: string): Promise<RebuildResult> {
  const [row] = await getSql()<Row>`
    select ticket, seq, caption, scene, rev from threads
    where state = 'woven' and seq = ${only}`
  const result: RebuildResult = { rebuilt: [], missing: [], rewritten: [], stillBroken: [] }
  if (row === undefined) {return result}
  const raw = await deps.store.get(rawKey(row.ticket))
  if (raw === null) {
    result.missing.push(row.seq)
    return result
  }
  let caption = chosen ?? row.caption
  if (chosen !== undefined) {result.rewritten.push(row.seq)} else if (captionBroken(caption)) {
    const better = await deps.rewrite(row.scene).catch(() => null)
    if (better === null || captionBroken(better) || !namesAction(better)) {result.stillBroken.push(row.seq)} else {
      caption = better
      result.rewritten.push(row.seq)
    }
  }
  if (await storeRevision(deps.store, row, raw, caption)) {result.rebuilt.push(row.seq)}
  return result
}

/** Stitches `raw` into the next revision of the panel and points the panel at it. False when another change got there first. */
async function storeRevision(store: Store, row: Row, raw: Buffer, caption: string): Promise<boolean> {
  const rev = row.rev + 1
  await store.set(tileKey(row.seq, rev), await composeTile(await finishBand(raw), caption, row.seq, await previousVisible(row.seq)))
  const moved = await getSql()<{ seq: number }>`update threads set caption = ${caption}, rev = ${rev} where ticket = ${row.ticket} and rev = ${row.rev} returning seq`
  await purgePanels()
  return moved.length === 1
}

/** Draws one woven panel's picture again from its stored scene with one new image call that counts against the image budget, then stitches it into a new revision. Null when no such panel, 'spent' when the budget is. */
export async function regenerateTile(deps: RebuildDeps, seq: number): Promise<RegenerateResult | 'spent' | null> {
  const [row] = await getSql()<Row>`select ticket, seq, caption, scene, rev from threads where state = 'woven' and seq = ${seq}`
  if (row === undefined) {return null}
  const raw = await drawPicture(deps, row.ticket, row.scene)
  if (raw === null) {return 'spent'}
  return (await storeRevision(deps.store, row, raw, row.caption)) ? { regenerated: row.seq, rev: row.rev + 1 } : null
}
