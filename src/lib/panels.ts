import { tilePath } from './blobs.ts'
import { getSql } from './db.ts'
import { STRIP_HEIGHT } from './frame.ts'
import { BAND_WIDTH } from './panel.ts'
import { loomState } from './threads.ts'

export const MAX_PANELS = 24

interface Panel {
  seq: number
  caption: string
  image: string
  alt: string
  width: number
  height: number
  createdAt: string
  /** Its place among the visible panels, from 1. The seq has gaps where panels were taken down. */
  position: number
}

export interface PanelsBody {
  panels: Panel[]
  newest: number | null
  /** How many panels are visible. */
  total: number
  threadsLeft: number
  loomOpen: boolean
  notice: string | null
  /** When the next thread opens. */
  reopensAt: string
}

/** Visible panels in ascending order: the newest ones, or the ones just before `before`. Hidden panels never appear. */
export async function listPanels(before: number | null, limit: number, now: Date): Promise<PanelsBody> {
  const sql = getSql()
  const rows = await sql<{ seq: number; caption: string; scene: string; woven_at: Date; rev: number; position: number }>`
    select seq, caption, scene, woven_at, rev,
           (select count(*) from threads earlier where earlier.state = 'woven' and not earlier.hidden and earlier.seq <= threads.seq)::int as position
    from threads
    where state = 'woven' and not hidden and (${before}::int is null or seq < ${before}::int)
    order by seq desc limit ${Math.min(Math.max(limit, 1), MAX_PANELS)}`
  const [top] = await sql<{ seq: number | null; total: number }>`select max(seq)::int as seq, count(*)::int as total from threads where state = 'woven' and not hidden`
  const state = await loomState(now)
  return {
    panels: rows.reverse().map((row) => ({
      seq: row.seq,
      caption: row.caption,
      image: tilePath(row.seq, row.rev),
      alt: row.scene,
      width: BAND_WIDTH,
      height: STRIP_HEIGHT,
      createdAt: new Date(row.woven_at).toISOString(),
      position: row.position,
    })),
    newest: top?.seq ?? null,
    total: top?.total ?? 0,
    threadsLeft: state.threadsLeft,
    loomOpen: state.open,
    notice: state.notice,
    reopensAt: state.reopensAt.toISOString(),
  }
}

/** The seq of the nearest visible panel before `seq`, or 0 when there is none. Its right tree is what `seq` must meet on its left. */
export async function previousVisible(seq: number): Promise<number> {
  const [row] = await getSql()<{ seq: number }>`select coalesce(max(seq), 0)::int as seq from threads where state = 'woven' and not hidden and seq < ${seq}`
  return row?.seq ?? 0
}

/** The newest revision of a visible panel's tile, or null when there is no such visible panel. */
export async function visibleRev(seq: number): Promise<number | null> {
  const [row] = await getSql()<{ rev: number }>`select rev from threads where seq = ${seq} and state = 'woven' and not hidden`
  return row?.rev ?? null
}
