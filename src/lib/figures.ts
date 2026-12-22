import sharp from 'sharp'
import { DIVIDER_HALF } from './divider.ts'
import { BAND_HEIGHT, BAND_WIDTH, CAPTION_CLEAR, GROUND } from './panel.ts'

const REACH_LOW = 45
const REACH_HIGH = 100
const SEAL = 2
const POCKET_AREA = 1500
const POCKET_MEAN = 22
const MIN_SCALE = 0.6
const GROUND_REACH = 3
const MIN_INK = 5
const CELL = 4
const GRID_WIDTH = BAND_WIDTH / CELL
const GRID_HEIGHT = BAND_HEIGHT / CELL
const MAX_THIN = 7
const LINE_SPAN = 0.2
const CREASE_SPAN = 0.4
const STRAIGHT_GAP = 2
const STACK_MIN = 4
const STACK_ROWS = 10
const INK_ALPHA = 40
const MARGIN = 0.12
const MIN_SHARE = 0.01
const EDGE_SHARE = 0.05
/** How far from where the pictures put their ground a detected ground line is believed. */
const MAX_SHIFT = 60
const BELOW_SHARE = 0.15
const BELOW_GAP = 8
/** Where the generated pictures draw their ground, as a share of their height. */
const ART_GROUND = Math.round(BAND_HEIGHT * 0.8)
/** The most a picture is enlarged to fill the band. */
const MAX_GROWTH = 1.35
/** Art this far above the ground is a figure or a building, not scenery, and sets how far a scene is enlarged. */
const FIGURE_HEIGHT = 95
/** A run of art narrower than this is a figure, and a wider one a hill, a room or a sky, which fades to linen beside the trees. */
const FIGURE_WIDTH = 350
/** The most of a figure the join trees may cover before it is cleared whole. */
const SLIVER = 30
const FIGURE_GAP = 6
/** How far a pixel's colour must differ from the scenery beside a cleared figure to be taken as the figure. */
const FIGURE_COLOUR = 60
/** How far below a run its width is checked, to tell a figure from the peak of a hill. */
const FIGURE_DEPTH = 40
const RUN_ALPHA = 16
const SAFE_LEFT = DIVIDER_HALF + 6
/** Anything but a figure fades out over this many pixels beyond each join tree, so scenery ends in linen. */
const FADE = 70
/** The outer edge of every scene dissolves into linen over this many pixels, so no scene ends in a straight cut. */
const SOFT = 40
/** A column with fewer opaque pixels than this is a speck, not part of the scene's extent. */
const MIN_COLUMN = 3
/** The pale paper some pictures leave behind their scene. */
const PAPER = 250
/** Paper counts as background only when it covers this share of the picture, a box behind the scene, so white figures and snow on linen stay solid. */
const PAPER_SHARE = 0.25

interface Keyed {
  rgba: Uint8Array
  groundY: number | undefined
}

const TERM_COUNT = 6
/** Fills `out` with the terms of the quadratic surface at pixel `at`. */
const bump = (list: number[], index: number, by: number): void => {
  list[index] = (list[index] ?? 0) + by
}

function terms(at: number, out: number[]): void {
  const u = (at % BAND_WIDTH) / BAND_WIDTH - 0.5
  const v = Math.floor(at / BAND_WIDTH) / BAND_HEIGHT - 0.5
  out[0] = 1
  out[1] = u
  out[2] = v
  out[3] = u * u
  out[4] = v * v
  out[5] = u * v
}
const SEED_ROWS = 30
const FIT_TOLERANCES = [60, 30, 30]
const FIT_STEP = 3

/** Solves the normal equations `matrix` x = `target` for one colour channel by Gaussian elimination. */
function solve(matrix: number[][], target: number[]): number[] {
  const rows = matrix.map((row, at) => [...row, target[at] ?? 0])
  for (let pivot = 0; pivot < TERM_COUNT; pivot++) {
    const best = rows.reduce((top, row, at) => (at >= pivot && Math.abs(row[pivot] ?? 0) > Math.abs(rows[top]?.[pivot] ?? 0) ? at : top), pivot)
    ;[rows[pivot], rows[best]] = [rows[best] ?? [], rows[pivot] ?? []]
    const lead = rows[pivot]?.[pivot] ?? 1
    for (let at = 0; at < TERM_COUNT; at++) {
      if (at === pivot) {continue}
      const factor = (rows[at]?.[pivot] ?? 0) / lead
      rows[at] = (rows[at] ?? []).map((value, column) => value - factor * (rows[pivot]?.[column] ?? 0))
    }
  }
  return rows.map((row, at) => (row[TERM_COUNT] ?? 0) / (row[at] ?? 1))
}

/** The panel's own linen at every pixel, as a smooth surface fitted to the pixels near it: the art's linen darkens towards the corners, so one colour would leave the corners looking like figures. */
function linenReference(data: Uint8Array): Float32Array {
  const seed = BAND_WIDTH * SEED_ROWS
  let model = [0, 1, 2].map((channel) => {
    const counts = new Array<number>(256).fill(0)
    for (let at = 0; at < seed; at++) {counts[data[at * 3 + channel] ?? 0] = (counts[data[at * 3 + channel] ?? 0] ?? 0) + 1}
    let seen = 0
    return [counts.findIndex((count) => (seen += count) * 2 >= seed), 0, 0, 0, 0, 0]
  })
  const reference = new Float32Array(BAND_WIDTH * BAND_HEIGHT * 3)
  const row = new Array<number>(TERM_COUNT).fill(0)
  const paint = (): void => {
    for (let at = 0; at < BAND_WIDTH * BAND_HEIGHT; at++) {
      terms(at, row)
      for (const channel of [0, 1, 2]) {reference[at * 3 + channel] = row.reduce((sum, term, index) => sum + term * (model[channel]?.[index] ?? 0), 0)}
    }
  }
  paint()
  for (const tolerance of FIT_TOLERANCES) {
    const matrix = Array.from({ length: TERM_COUNT }, () => new Array<number>(TERM_COUNT).fill(0))
    const target = [0, 1, 2].map(() => new Array<number>(TERM_COUNT).fill(0))
    for (let at = 0; at < BAND_WIDTH * BAND_HEIGHT; at += FIT_STEP) {
      const distance = [0, 1, 2].reduce((sum, channel) => sum + Math.abs((data[at * 3 + channel] ?? 0) - (reference[at * 3 + channel] ?? 0)), 0)
      if (distance >= tolerance) {continue}
      terms(at, row)
      for (const [index, term] of row.entries()) {
        for (const [column, other] of row.entries()) {bump(matrix[index] ?? [], column, term * other)}
        for (const channel of [0, 1, 2]) {bump(target[channel] ?? [], index, term * (data[at * 3 + channel] ?? 0))}
      }
    }
    model = [0, 1, 2].map((channel) => solve(matrix.map((line) => [...line]), target[channel] ?? []))
    paint()
  }
  return reference
}

/** How far each pixel is from the panel's linen or from near-white paper, whichever is closer, summed over the three channels. */
function distancesFrom(data: Uint8Array, linen: Float32Array): Uint16Array {
  const distance = new Uint16Array(BAND_WIDTH * BAND_HEIGHT)
  const paperDistance = (at: number): number => [0, 1, 2].reduce((sum, channel) => sum + Math.abs((data[at * 3 + channel] ?? 0) - PAPER), 0)
  let paper = 0
  for (let at = 0; at < distance.length; at++) {
    if (paperDistance(at) < REACH_LOW) {paper++}
  }
  const boxed = paper >= distance.length * PAPER_SHARE
  for (let at = 0; at < distance.length; at++) {
    const fromLinen = [0, 1, 2].reduce((sum, channel) => sum + Math.abs((data[at * 3 + channel] ?? 0) - (linen[at * 3 + channel] ?? 0)), 0)
    distance[at] = boxed ? Math.min(fromLinen, paperDistance(at)) : fromLinen
  }
  return distance
}

const ramp = (distance: number): number => Math.round(255 * Math.min(1, Math.max(0, (distance - REACH_LOW) / (REACH_HIGH - REACH_LOW))))

/** Square growth of a mask by `radius` pixels. */
function spread(mask: Uint8Array, radius: number): Uint8Array {
  const across = new Uint8Array(mask.length)
  for (let at = 0; at < mask.length; at++) {
    if (mask[at] === 0) {continue}
    const x = at % BAND_WIDTH
    for (let dx = Math.max(-radius, -x); dx <= Math.min(radius, BAND_WIDTH - 1 - x); dx++) {across[at + dx] = 1}
  }
  const grown = new Uint8Array(mask.length)
  for (let at = 0; at < mask.length; at++) {
    if (across[at] === 0) {continue}
    const y = Math.floor(at / BAND_WIDTH)
    for (let dy = Math.max(-radius, -y); dy <= Math.min(radius, BAND_HEIGHT - 1 - y); dy++) {grown[at + dy * BAND_WIDTH] = 1}
  }
  return grown
}

/** The linen around the figures: what a flood from the border reaches without crossing stitching, with small gaps in the stitching sealed first. */
function backgroundOf(ink: Uint8Array): Uint8Array {
  const sealed = spread(ink, SEAL)
  const background = new Uint8Array(ink.length)
  const stack: number[] = []
  const reach = (at: number): void => {
    if (sealed[at] === 0 && background[at] === 0) {
      background[at] = 1
      stack.push(at)
    }
  }
  for (let x = 0; x < BAND_WIDTH; x++) {
    reach(x)
    reach((BAND_HEIGHT - 1) * BAND_WIDTH + x)
  }
  for (let y = 0; y < BAND_HEIGHT; y++) {
    reach(y * BAND_WIDTH)
    reach(y * BAND_WIDTH + BAND_WIDTH - 1)
  }
  for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
    const x = at % BAND_WIDTH
    if (x > 0) {reach(at - 1)}
    if (x < BAND_WIDTH - 1) {reach(at + 1)}
    if (at >= BAND_WIDTH) {reach(at - BAND_WIDTH)}
    if (at < ink.length - BAND_WIDTH) {reach(at + BAND_WIDTH)}
  }
  let linen = background
  for (let step = 0; step < SEAL; step++) {linen = spread(linen, 1).map((value, at) => (value === 1 && ink[at] === 0 ? 1 : 0))}
  return linen
}

/** Large stretches of bare linen left inside the stitching, such as a house's open front or the sky behind a gate. */
function pocketsOf(distance: Uint16Array, background: Uint8Array): Uint8Array {
  const pockets = new Uint8Array(distance.length)
  const seen = new Uint8Array(distance.length)
  for (let start = 0; start < distance.length; start++) {
    if (seen[start] === 1 || background[start] === 1 || (distance[start] ?? 0) >= REACH_LOW) {continue}
    const members = [start]
    seen[start] = 1
    let total = 0
    for (const at of members) {
      total += distance[at] ?? 0
      const x = at % BAND_WIDTH
      for (const [near, ok] of [[at - 1, x > 0], [at + 1, x < BAND_WIDTH - 1], [at - BAND_WIDTH, at >= BAND_WIDTH], [at + BAND_WIDTH, at < distance.length - BAND_WIDTH]] as const) {
        if (ok && seen[near] === 0 && background[near] === 0 && (distance[near] ?? 0) < REACH_LOW) {
          seen[near] = 1
          members.push(near)
        }
      }
    }
    if (members.length >= POCKET_AREA && total / members.length <= POCKET_MEAN) {for (const at of members) {pockets[at] = 1}}
  }
  return pockets
}

/** Alpha for the panel's picture: the linen that reaches the border goes, and so do large bare pockets, but pale faces, water and walls inside the stitching stay. */
function keyAlpha(distance: Uint16Array): Uint8Array {
  const background = backgroundOf(Uint8Array.from(distance, (value) => (value >= REACH_LOW ? 1 : 0)))
  const pockets = pocketsOf(distance, background)
  const cleared = background.map((value, at) => (value === 1 || pockets[at] === 1 ? 1 : 0))
  const edge = spread(cleared, 1)
  return Uint8Array.from(distance, (value, at) => {
    if (cleared[at] === 1) {return 0}
    return edge[at] === 1 ? ramp(value) : 255
  })
}

/** Inked pixels whose run along one axis is only a few pixels deep: stitched lines, not filled figure. */
function thinInk(alpha: Uint8Array, vertical: boolean): Uint8Array {
  const thin = new Uint8Array(alpha.length)
  const [outer, inner] = vertical ? [BAND_WIDTH, BAND_HEIGHT] : [BAND_HEIGHT, BAND_WIDTH]
  const index = (a: number, b: number): number => (vertical ? b * BAND_WIDTH + a : a * BAND_WIDTH + b)
  for (let a = 0; a < outer; a++) {
    let start = -1
    for (let b = 0; b <= inner; b++) {
      if (b < inner && (alpha[index(a, b)] ?? 0) > 128) {
        if (start < 0) {start = b}
        continue
      }
      if (start >= 0 && b - start <= MAX_THIN) {for (let at = start; at < b; at++) {thin[index(a, at)] = 1}}
      start = -1
    }
  }
  return thin
}

const cellOf = (x: number, y: number): number => Math.floor(y / CELL) * GRID_WIDTH + Math.floor(x / CELL)

function grow(cells: Uint8Array): Uint8Array {
  const grown = new Uint8Array(cells.length)
  for (let at = 0; at < cells.length; at++) {
    if (cells[at] === 0) {continue}
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const gx = (at % GRID_WIDTH) + dx
        const gy = Math.floor(at / GRID_WIDTH) + dy
        if (gx >= 0 && gx < GRID_WIDTH && gy >= 0 && gy < GRID_HEIGHT) {grown[gy * GRID_WIDTH + gx] = 1}
      }
    }
  }
  return grown
}

/** Pixels of the thin ink in one direction whose connected run spans a fifth of the width, or of the height, or more. A pixel is 2 when its run is also dead straight, such as a ground or horizon line, and 1 when it wanders or is stacked with others, such as water. */
function longInk(alpha: Uint8Array, vertical: boolean): Uint8Array {
  const thin = thinInk(alpha, vertical)
  const cells = new Uint8Array(GRID_WIDTH * GRID_HEIGHT)
  for (const [at, flag] of thin.entries()) {
    if (flag === 1) {cells[cellOf(at % BAND_WIDTH, Math.floor(at / BAND_WIDTH))] = 1}
  }
  const labels = label(grow(cells))
  const low = new Map<number, number>()
  const high = new Map<number, number>()
  for (const [at, id] of labels.entries()) {
    if (id === 0) {continue}
    const position = vertical ? at % GRID_WIDTH : Math.floor(at / GRID_WIDTH)
    low.set(id, Math.min(low.get(id) ?? position, position))
    high.set(id, Math.max(high.get(id) ?? position, position))
  }
  const reach = vertical ? GRID_WIDTH * LINE_SPAN : GRID_HEIGHT * CREASE_SPAN
  const long = new Set([...low.keys()].filter((id) => (high.get(id) ?? 0) - (low.get(id) ?? 0) >= reach))
  const straight = straightCells(cells, vertical, reach)
  for (const [at, flag] of thin.entries()) {
    if (flag === 0) {continue}
    const cell = cellOf(at % BAND_WIDTH, Math.floor(at / BAND_WIDTH))
    if (straight[cell] === 1) {thin[at] = 2} else if (!long.has(labels[cell] ?? 0)) {thin[at] = 0}
  }
  return thin
}

/** Cells in a run at least `reach` long that stays within two neighbouring rows (or columns) and is not stacked with other such runs, whatever it touches. A horizon or ground line stands alone, while water and rain are layers of lines that wander. */
function straightCells(cells: Uint8Array, vertical: boolean, reach: number): Uint8Array {
  const [outer, inner] = vertical ? [GRID_HEIGHT, GRID_WIDTH] : [GRID_WIDTH, GRID_HEIGHT]
  const index = (a: number, b: number): number => (vertical ? a * GRID_WIDTH + b : b * GRID_WIDTH + a)
  const runs: Run[] = []
  for (let a = 0; a < outer; a++) {
    const has = (b: number): boolean => cells[index(a, b)] === 1 || (a + 1 < outer && cells[index(a + 1, b)] === 1)
    let start = -1
    let last = -1
    const close = (): void => {
      if (start >= 0 && last - start >= reach) {runs.push({ a, from: start, to: last })}
      start = -1
    }
    for (let b = 0; b < inner; b++) {
      if (!has(b)) {continue}
      if (start >= 0 && b - last > STRAIGHT_GAP + 1) {close()}
      if (start < 0) {start = b}
      last = b
    }
    close()
  }
  const marked = new Uint8Array(cells.length)
  for (const run of runs) {
    const stacked = runs.filter((other) => Math.abs(other.a - run.a) >= STACK_MIN && Math.abs(other.a - run.a) <= STACK_ROWS && Math.min(other.to, run.to) - Math.max(other.from, run.from) >= (Math.min(other.to - other.from, run.to - run.from)) / 2)
    if (stacked.length >= 1) {continue}
    for (let b = run.from; b <= run.to; b++) {
      marked[index(run.a, b)] = 1
      if (run.a + 1 < outer) {marked[index(run.a + 1, b)] = 1}
    }
  }
  return marked
}

interface Run {
  a: number
  from: number
  to: number
}

/** Connected figure regions on a coarse grid, joined across the thin stitching gaps. */
function label(grown: Uint8Array): Int32Array {
  const labels = new Int32Array(grown.length)
  let next = 0
  for (let start = 0; start < grown.length; start++) {
    if (grown[start] === 0 || labels[start] !== 0) {continue}
    next++
    labels[start] = next
    const stack = [start]
    for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
      const x = at % GRID_WIDTH
      for (const [near, ok] of [[at - 1, x > 0], [at + 1, x < GRID_WIDTH - 1], [at - GRID_WIDTH, true], [at + GRID_WIDTH, true], [at - GRID_WIDTH - 1, x > 0], [at - GRID_WIDTH + 1, x < GRID_WIDTH - 1], [at + GRID_WIDTH - 1, x > 0], [at + GRID_WIDTH + 1, x < GRID_WIDTH - 1]] as const) {
        if (near < 0 || near >= grown.length) {continue}
        if (ok && grown[near] === 1 && labels[near] === 0) {
          labels[near] = next
          stack.push(near)
        }
      }
    }
  }
  return labels
}

/** Keys the linen out, finds the panel's ground line, drops specks under one percent of the figure pixels, small pieces wholly below the ground line, and fragments under five percent that touch a side edge. */
export async function keyBand(band: Buffer): Promise<Keyed> {
  const { data, info } = await sharp(band).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  if (info.width !== BAND_WIDTH || info.height !== BAND_HEIGHT || info.channels !== 3) {
    throw new Error(`A band is ${String(BAND_WIDTH)} by ${String(BAND_HEIGHT)} in three channels, not ${String(info.width)} by ${String(info.height)} in ${String(info.channels)}`)
  }
  const linen = linenReference(data)
  const distance = distancesFrom(data, linen)
  const alpha = keyAlpha(distance)
  const stitching = Uint8Array.from(distance, ramp)
  const lines = longInk(stitching, true)
  const creases = longInk(stitching, false)
  const thin = thinInk(stitching, true)
  const ink = new Uint8Array(GRID_WIDTH * GRID_HEIGHT)
  let figurePixels = 0
  const groundRows: number[] = []
  for (const [at, value] of alpha.entries()) {
    if (value <= INK_ALPHA) {continue}
    const y = Math.floor(at / BAND_WIDTH)
    const x = at % BAND_WIDTH
    const margin = x < BAND_WIDTH * MARGIN || x >= BAND_WIDTH * (1 - MARGIN)
    if (lines[at] !== 0) {
      if (y > BAND_HEIGHT / 2) {groundRows.push(y)}
      if (lines[at] === 2) {continue}
    }
    if (creases[at] === 2 || (margin && thin[at] === 1)) {continue}
    const cell = cellOf(at % BAND_WIDTH, y)
    ink[cell] = (ink[cell] ?? 0) + 1
    figurePixels++
  }
  const perRow = new Array<number>(BAND_HEIGHT).fill(0)
  for (const y of groundRows) {perRow[y] = (perRow[y] ?? 0) + 1}
  const votes = perRow.map((_, y) => perRow.slice(Math.max(0, y - GROUND_REACH), y + GROUND_REACH + 1).reduce((sum, count) => sum + count, 0))
  const best = Math.max(...votes)
  // A line several pixels thick ties across its rows, so the middle of the tie is the line.
  const tied = best === 0 ? [] : votes.flatMap((count, y) => (count === best ? [y] : []))
  const groundY = tied.length === 0 ? undefined : Math.round(((tied[0] ?? 0) + (tied.at(-1) ?? 0)) / 2)
  const labels = label(ink.map((count) => (count >= MIN_INK ? 1 : 0)))
  const size = new Map<number, number>()
  const top = new Map<number, number>()
  for (const [at, id] of labels.entries()) {
    if (id === 0) {continue}
    size.set(id, (size.get(id) ?? 0) + (ink[at] ?? 0))
    top.set(id, Math.min(top.get(id) ?? GRID_HEIGHT, Math.floor(at / GRID_WIDTH)))
  }
  /** A small piece that starts below the ground line is a stray, since figures stand on it. */
  const below = (id: number): boolean => groundY !== undefined && (top.get(id) ?? 0) * CELL > groundY + BELOW_GAP && (size.get(id) ?? 0) < figurePixels * BELOW_SHARE
  const cut = new Set<number>()
  for (let row = 0; row < GRID_HEIGHT; row++) {
    cut.add(labels[row * GRID_WIDTH] ?? 0)
    cut.add(labels[(row + 1) * GRID_WIDTH - 1] ?? 0)
  }
  const kept = (id: number): boolean => id > 0 && !below(id) && (size.get(id) ?? 0) >= figurePixels * (cut.has(id) ? EDGE_SHARE : MIN_SHARE)
  const rgba = new Uint8Array(BAND_WIDTH * BAND_HEIGHT * 4)
  for (let at = 0; at < alpha.length; at++) {
    const id = labels[cellOf(at % BAND_WIDTH, Math.floor(at / BAND_WIDTH))] ?? 0
    const strayBelow = groundY !== undefined && Math.floor(at / BAND_WIDTH) > groundY + BELOW_GAP && (stitching[at] ?? 0) < 255
    const a = kept(id) && !strayBelow ? (alpha[at] ?? 0) : 0
    const fraction = a / 255
    for (let channel = 0; channel < 3; channel++) {
      const value = fraction === 0 ? 0 : ((data[at * 3 + channel] ?? 0) - (1 - fraction) * (linen[at * 3 + channel] ?? 0)) / fraction
      rgba[at * 4 + channel] = Math.min(255, Math.max(0, Math.round(value)))
    }
    rgba[at * 4 + 3] = a
  }
  return { rgba, groundY }
}

/** Opacity of the art at column `x`: none under the join trees, rising to full over `FADE` pixels. */
const edgeOpacity = (x: number): number => Math.min(1, Math.max(0, (Math.min(x, BAND_WIDTH - 1 - x) - DIVIDER_HALF) / FADE))

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** The topmost row of each column with art in it, or the band's height for a column with none. */
function columnTops(rgba: Uint8Array): Int16Array {
  const tops = new Int16Array(BAND_WIDTH).fill(BAND_HEIGHT)
  for (let x = 0; x < BAND_WIDTH; x++) {
    for (let y = 0; y < BAND_HEIGHT; y++) {
      if ((rgba[(y * BAND_WIDTH + x) * 4 + 3] ?? 0) > 128) {
        tops[x] = y
        break
      }
    }
  }
  return tops
}

/** Columns where art rises far enough above `ground` to be a person, a house or a tree, not a hill. */
const tallColumns = (tops: Int16Array, ground: number): number[] => Array.from(tops, (top, x) => (ground - top >= FIGURE_HEIGHT ? x : -1)).filter((x) => x >= 0)

/** The runs of art in row `y`, as [start, end) pairs. */
function runsIn(placed: Uint8Array, y: number): [number, number][] {
  const runs: [number, number][] = []
  let start = -1
  for (let x = 0; x <= BAND_WIDTH; x++) {
    if (x < BAND_WIDTH && (placed[(y * BAND_WIDTH + x) * 4 + 3] ?? 0) > RUN_ALPHA) {
      if (start < 0) {start = x}
      continue
    }
    if (start >= 0) {runs.push([start, x])}
    start = -1
  }
  return runs
}

/** Pixels in a horizontal run of art narrower than `FIGURE_WIDTH`, as opposed to a hill, a room or a sky band. */
function narrowPixels(placed: Uint8Array): Uint8Array {
  const narrow = new Uint8Array(BAND_WIDTH * BAND_HEIGHT)
  for (let y = 0; y < BAND_HEIGHT; y++) {
    for (const [start, end] of runsIn(placed, y)) {
      if (end - start < FIGURE_WIDTH) {narrow.fill(1, y * BAND_WIDTH + start, y * BAND_WIDTH + end)}
    }
  }
  return narrow
}

/** Columns holding a figure: a narrow run of art high above the ground that stays about as narrow further down, which a hill's peak or a room's wide rows never do. Figure groups that the join trees would cut beyond a sliver are cleared whole. */
function figureColumns(placed: Uint8Array): { figure: Uint8Array; cut: [number, number][] } {
  const figure = new Uint8Array(BAND_WIDTH)
  const rows = Array.from({ length: GROUND - FIGURE_HEIGHT + 1 + FIGURE_DEPTH }, (_, y) => runsIn(placed, y))
  for (let y = 0; y <= GROUND - FIGURE_HEIGHT; y++) {
    for (const [start, end] of rows[y] ?? []) {
      if (end - start >= FIGURE_WIDTH) {continue}
      const below = (rows[y + FIGURE_DEPTH] ?? []).filter(([from, to]) => from < end && to > start)
      if (below.length === 0) {continue}
      const reach = Math.max(end, ...below.map(([, to]) => to)) - Math.min(start, ...below.map(([from]) => from))
      if (reach <= (end - start) * 1.5 + 20) {figure.fill(1, start, end)}
    }
  }
  const cut: [number, number][] = []
  let start = -1
  let last = -1
  const close = (): void => {
    if (start >= 0 && last + 1 - start <= FIGURE_WIDTH && (DIVIDER_HALF - start > SLIVER || last + 1 - (BAND_WIDTH - DIVIDER_HALF) > SLIVER)) {cut.push([start, last + 1])}
    start = -1
  }
  for (let x = 0; x < BAND_WIDTH; x++) {
    if (figure[x] === 0) {continue}
    if (start >= 0 && x - last > FIGURE_GAP) {close()}
    if (start < 0) {start = x}
    last = x
  }
  close()
  return { figure, cut }
}

/** Clears the art from the join trees, drops anything below the ground line, and fades everything but figures beside the trees. A figure keeps full opacity, so none is ever thinned. */
function trimmed(placed: Uint8Array): Promise<Buffer> {
  const narrow = narrowPixels(placed)
  const { figure, cut } = figureColumns(placed)
  const out = Uint8Array.from(placed)
  const dropped = new Uint8Array(BAND_WIDTH)
  const beside = new Int16Array(BAND_WIDTH).fill(-1)
  for (const [from, to] of cut) {
    dropped.fill(1, from, to)
    beside.fill(from >= BAND_WIDTH - to ? from - FIGURE_GAP : to + FIGURE_GAP, from, to)
  }
  /** Whether a pixel of a cut figure's columns differs from the room or hill beside it, so is the figure and not the scenery it stands on. */
  const unlike = (x: number, y: number): boolean => {
    const at = (y * BAND_WIDTH + x) * 4
    const ref = (y * BAND_WIDTH + (beside[x] ?? 0)) * 4
    if ((placed[ref + 3] ?? 0) <= RUN_ALPHA) {return false}
    return [0, 1, 2].reduce((sum, channel) => sum + Math.abs((placed[at + channel] ?? 0) - (placed[ref + channel] ?? 0)), 0) > FIGURE_COLOUR
  }
  for (let y = 0; y < BAND_HEIGHT; y++) {
    for (let x = 0; x < BAND_WIDTH; x++) {
      const at = (y * BAND_WIDTH + x) * 4 + 3
      const inTree = x < DIVIDER_HALF || x >= BAND_WIDTH - DIVIDER_HALF
      const opacity = figure[x] === 1 ? 1 : edgeOpacity(x)
      const cutFigure = dropped[x] === 1 && (narrow[y * BAND_WIDTH + x] === 1 || unlike(x, y))
      out[at] = y > GROUND + BELOW_GAP || inTree || cutFigure ? 0 : Math.round((placed[at] ?? 0) * opacity)
    }
  }
  dissolveEnds(out)
  return sharp(out, { raw: { width: BAND_WIDTH, height: BAND_HEIGHT, channels: 4 } }).png().toBuffer()
}

/** Fades the art's leftmost and rightmost `SOFT` pixels to nothing, whatever they hold. */
function dissolveEnds(rgba: Uint8Array): void {
  const solid = new Int16Array(BAND_WIDTH)
  for (let at = 3; at < rgba.length; at += 4) {
    const column = Math.floor(at / 4) % BAND_WIDTH
    if ((rgba[at] ?? 0) > 128) {
      solid[column] = (solid[column] ?? 0) + 1
    }
  }
  const first = solid.findIndex((count) => count >= MIN_COLUMN)
  const last = solid.findLastIndex((count) => count >= MIN_COLUMN)
  if (first < 0) {return}
  // A lone narrow figure keeps most of its body: the edge never takes more than a quarter of the scene each side.
  const soft = Math.max(1, Math.min(SOFT, Math.floor((last - first) / 4)))
  for (let x = 0; x < BAND_WIDTH; x++) {
    const inside = Math.min(x - first, last - x)
    const share = clamp(inside / soft, 0, 1)
    if (share === 1) {continue}
    for (let y = 0; y < BAND_HEIGHT; y++) {
      const at = (y * BAND_WIDTH + x) * 4 + 3
      rgba[at] = Math.round((rgba[at] ?? 0) * share * share * (3 - 2 * share))
    }
  }
}

/**
 * The keyed art as a transparent PNG, scaled about the panel's own ground line so its figures stand on the strip's ground line
 * and fill the band, up to the caption, and moved sideways to sit wholly between the join trees. Nothing reaches the trees
 * or hangs below the ground.
 */
export async function alignedFigures(band: Buffer): Promise<Buffer> {
  const { rgba, groundY } = await keyBand(band)
  const ground = clamp(groundY ?? ART_GROUND, ART_GROUND - MAX_SHIFT, ART_GROUND + MAX_SHIFT)
  const tops = columnTops(rgba)
  const tall = tallColumns(tops, ground)
  const [first, last] = [tall[0], tall.at(-1)]
  const height = ground - Math.min(...tops)
  let scale = height > 0 ? Math.min(MAX_GROWTH, (GROUND - CAPTION_CLEAR) / height) : 1
  // Growth stops where the scene fills the field. Stored scenes span it, so a wide one is never shrunk.
  if (first !== undefined && last !== undefined) {scale = Math.min(scale, Math.max(1, (BAND_WIDTH - 2 * SAFE_LEFT) / (last + 1 - first)))}
  scale = Math.max(MIN_SCALE, scale)
  const span = scale * ((last ?? 0) + 1 - (first ?? 0))
  const farthest = BAND_WIDTH - SAFE_LEFT - span
  // A scene wider than the field is centred, so its overflow splits evenly.
  const offsetX =
    first === undefined || last === undefined
      ? (BAND_WIDTH * (1 - scale)) / 2
      : (farthest < SAFE_LEFT ? (BAND_WIDTH - span) / 2 : clamp((first + last + 1) / 2 - span / 2, SAFE_LEFT, farthest)) - scale * first
  const left = Math.round(offsetX)
  const top = Math.round(GROUND - scale * ground)
  const size = { width: Math.round(BAND_WIDTH * scale), height: Math.round(BAND_HEIGHT * scale) }
  const scaled = await sharp(rgba, { raw: { width: BAND_WIDTH, height: BAND_HEIGHT, channels: 4 } }).resize(size).png().toBuffer()
  // A scaled picture can be larger than the band, so only the part inside it is placed.
  const cut = { left: Math.max(0, -left), top: Math.max(0, -top) }
  const visible = await sharp(scaled)
    .extract({ ...cut, width: Math.min(size.width, BAND_WIDTH - left) - cut.left, height: Math.min(size.height, BAND_HEIGHT - top) - cut.top })
    .toBuffer()
  const placed = await sharp({ create: { width: BAND_WIDTH, height: BAND_HEIGHT, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: visible, left: Math.max(0, left), top: Math.max(0, top) }])
    .raw()
    .toBuffer()
  return trimmed(placed)
}
