import { execFile } from 'node:child_process'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { linenCloth } from '../src/lib/cloth.ts'
import { DIVIDER_HALF, DIVIDER_WIDTH, dividerSvg } from '../src/lib/divider.ts'
import { alignedFigures, keyBand } from '../src/lib/figures.ts'
import { frameSvg, STRIP_HEIGHT, TOP_HEIGHT } from '../src/lib/frame.ts'
import { BAND_HEIGHT, BAND_WIDTH, CAPTION_CLEAR, GROUND } from '../src/lib/panel.ts'
import { composeTile } from '../src/lib/tile.ts'

const LINEN = { r: 218, g: 205, b: 185 }

async function band(draw: { left: number; top: number; width: number; height: number; color: string }[]): Promise<Buffer> {
  return sharp({ create: { width: BAND_WIDTH, height: BAND_HEIGHT, channels: 3, background: LINEN } })
    .composite(draw.map(({ left, top, width, height, color }) => ({
      input: { create: { width, height, channels: 3 as const, background: color } },
      left,
      top,
    })))
    .webp()
    .toBuffer()
}

/** A shift that keeps both the dash and the vine pattern in step. */
const SHIFT = 368
const FIGURE = { top: 250, width: 60, height: 200, color: '#703020' }
const GROUND_LINE = { left: 0, top: 458, width: BAND_WIDTH, height: 3, color: '#3a1f14' }

const STROKE = '#4a6a8a'

/** A band with the plain linen, then thin pale-blue stitched lines drawn over it, as water and rain are on the real art. */
async function stitched(paths: string[], draw: Parameters<typeof band>[0] = []): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(BAND_WIDTH)}" height="${String(BAND_HEIGHT)}">${paths.map((d) => `<path d="${d}" fill="none" stroke="${STROKE}" stroke-width="3"/>`).join('')}</svg>`
  return sharp(await sharp(await band(draw)).png().toBuffer()).composite([{ input: Buffer.from(svg) }]).webp().toBuffer()
}

const inkIn = (rgba: Uint8Array, [left, top, right, bottom]: [number, number, number, number]): number => {
  let count = 0
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {count += (rgba[(y * BAND_WIDTH + x) * 4 + 3] ?? 0) > 128 ? 1 : 0}
  }
  return count
}

describe('keyBand', () => {
  it('keys a plain band to nothing', async () => {
    const { rgba } = await keyBand(await band([]))
    expect(rgba.filter((_, at) => at % 4 === 3).every((a) => a === 0)).toBe(true)
  })

  it('keeps a figure that touches a side edge and drops specks', async () => {
    const { rgba } = await keyBand(await band([{ ...FIGURE, left: 0 }, { left: 600, top: 300, width: 6, height: 6, color: '#703020' }]))
    expect(rgba[(300 * BAND_WIDTH + 20) * 4 + 3]).toBeGreaterThan(200)
    expect(rgba[(303 * BAND_WIDTH + 603) * 4 + 3]).toBe(0)
  })

  it('drops a small fragment cut by a side edge but keeps the same fragment inside the picture', async () => {
    const fragment = { top: 300, width: 14, height: 30, color: '#703020' }
    const { rgba } = await keyBand(await band([{ ...FIGURE, left: 400 }, { ...fragment, left: 0 }, { ...fragment, left: BAND_WIDTH - 14 }, { ...fragment, left: 700 }]))
    const alphaAt = (x: number): number => rgba[(315 * BAND_WIDTH + x) * 4 + 3] ?? 0
    expect([alphaAt(10), alphaAt(BAND_WIDTH - 10)]).toEqual([0, 0])
    expect(alphaAt(707)).toBeGreaterThan(200)
  })

  it('drops a small stray blob below the ground line but keeps the figure', async () => {
    const { rgba } = await keyBand(await band([GROUND_LINE, { ...FIGURE, left: 400 }, { left: 300, top: 510, width: 30, height: 30, color: '#707070' }]))
    expect(rgba[(525 * BAND_WIDTH + 315) * 4 + 3]).toBe(0)
    expect(rgba[(300 * BAND_WIDTH + 420) * 4 + 3]).toBeGreaterThan(200)
  })

  it('finds the ground line row', async () => {
    const { groundY } = await keyBand(await band([GROUND_LINE, { ...FIGURE, left: 400 }]))
    expect(groundY).toBeGreaterThanOrEqual(458)
    expect(groundY).toBeLessThanOrEqual(461)
  })

  it('ignores a long vertical crease when looking for the ground', async () => {
    const crease = { left: 300, top: 0, width: 3, height: BAND_HEIGHT, color: '#3a1f14' }
    const { groundY } = await keyBand(await band([GROUND_LINE, crease]))
    expect(groundY).toBeGreaterThanOrEqual(458)
    expect(groundY).toBeLessThanOrEqual(461)
  })

  it('keeps pale skin and water inside the stitching but drops linen that reaches the border', async () => {
    const outline = { left: 400, top: 250, width: 100, height: 200, color: '#3a1f14' }
    const skin = { left: 410, top: 260, width: 80, height: 40, color: '#f1dcc6' }
    const { rgba } = await keyBand(await band([GROUND_LINE, outline, { ...outline, left: 410, top: 260, width: 80, height: 180, color: '#4a6a8a' }, skin]))
    const alphaAt = (x: number, y: number): number => rgba[(y * BAND_WIDTH + x) * 4 + 3] ?? 0
    expect(alphaAt(450, 280)).toBe(255)
    expect(alphaAt(450, 400)).toBe(255)
    expect(alphaAt(100, 150)).toBe(0)
  })

  it('drops a large pocket of bare linen enclosed by the stitching', async () => {
    const frame = { left: 300, top: 200, width: 300, height: 260, color: '#3a1f14' }
    const { rgba } = await keyBand(await band([frame, { ...frame, left: 308, top: 208, width: 284, height: 244, color: '#dacdb9' }]))
    expect(rgba[(330 * BAND_WIDTH + 450) * 4 + 3]).toBe(0)
    expect(rgba[(330 * BAND_WIDTH + 303) * 4 + 3]).toBe(255)
  })

  it('keeps stacked wavy water lines', async () => {
    const waves = [380, 400, 420, 440].map((y) => `M 100 ${String(y)} ${Array.from({ length: 16 }, (_, at) => `Q ${String(150 + at * 50)} ${String(y + (at % 2 === 0 ? -10 : 10))} ${String(125 + at * 50 + 50)} ${String(y)}`).join(' ')}`)
    const { rgba } = await keyBand(await stitched(waves, [GROUND_LINE, { ...FIGURE, left: 920 }]))
    expect(inkIn(rgba, [100, 360, 900, 460])).toBeGreaterThan(1500)
  })

  it('keeps a slanting block of rain taller than a crease', async () => {
    const rain = Array.from({ length: 12 }, (_, at) => `M ${String(150 + at * 25)} 120 L ${String(110 + at * 25)} 440`)
    const { rgba } = await keyBand(await stitched(rain, [GROUND_LINE, { ...FIGURE, left: 600 }]))
    expect(inkIn(rgba, [100, 120, 450, 440])).toBeGreaterThan(1500)
  })

  it('still drops a dead straight horizon line and a long vertical crease', async () => {
    const { rgba } = await keyBand(await stitched(['M 0 300 L 1024 300', 'M 300 0 L 300 576'], [GROUND_LINE, { ...FIGURE, left: 600 }]))
    expect(inkIn(rgba, [0, 298, 540, 303])).toBe(0)
    expect(inkIn(rgba, [298, 0, 303, 240])).toBe(0)
  })

  it('drops a horizon line that runs into a roof, and a crease that runs into water', async () => {
    const roof = 'M 650 200 L 720 100 L 790 200'
    const waves = [380, 400, 420].map((y) => `M 100 ${String(y)} ${Array.from({ length: 16 }, (_, at) => `Q ${String(150 + at * 50)} ${String(y + (at % 2 === 0 ? -10 : 10))} ${String(125 + at * 50 + 50)} ${String(y)}`).join(' ')}`)
    const { rgba } = await keyBand(await stitched(['M 0 200 L 1024 200', roof, 'M 300 0 L 300 576', ...waves], [GROUND_LINE, { ...FIGURE, left: 920 }]))
    expect(inkIn(rgba, [0, 198, 640, 203])).toBe(0)
    expect(inkIn(rgba, [298, 0, 303, 240])).toBe(0)
    expect(inkIn(rgba, [100, 360, 900, 450])).toBeGreaterThan(1500)
  })

  it('refuses a band of the wrong size', async () => {
    const small = await sharp({ create: { width: 64, height: 36, channels: 3, background: LINEN } }).png().toBuffer()
    await expect(keyBand(small)).rejects.toThrow('A band is')
  })
})

const raw = async (image: Buffer): Promise<{ data: Buffer; width: number }> => {
  const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width }
}


const mean = (values: number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length

/** Three tiles of one plain band with a figure, joined side by side the way the page lays them. */
const joined = (async (): Promise<{ data: Buffer; width: number; tiles: Buffer[] }> => {
  const plain = await band([GROUND_LINE, { ...FIGURE, left: 400 }])
  const tiles = await Promise.all([1, 2, 3].map((seq) => composeTile(plain, 'HERE A WOMAN LEARNS SOURDOUGH', seq)))
  const strip = await sharp({ create: { width: 3 * BAND_WIDTH, height: STRIP_HEIGHT, channels: 3, background: '#000' } })
    .composite(await Promise.all(tiles.map(async (tile, at) => ({ input: await sharp(tile).png().toBuffer(), left: at * BAND_WIDTH, top: 0 }))))
    .png()
    .toBuffer()
  return { ...(await raw(strip)), tiles }
})()

describe('alignedFigures', () => {
  const alphaGrid = async (draw: Parameters<typeof band>[0]): Promise<(x: number, y: number) => number> => {
    const { data, info } = await sharp(await alignedFigures(await band(draw))).raw().toBuffer({ resolveWithObject: true })
    return (x, y) => data[(y * info.width + x) * info.channels + 3] ?? 0
  }

  it('clears the whole of a figure the tree cuts in front of a room, not just its head', async () => {
    const room = { left: 0, top: 250, width: BAND_WIDTH, height: 208, color: '#d8a830' }
    const alpha = await alphaGrid([GROUND_LINE, room, { ...FIGURE, left: 20, top: 150, width: 140, height: 308, color: '#203070' }, { ...FIGURE, left: 450 }])
    for (const x of [DIVIDER_HALF + 10, DIVIDER_HALF + 55]) {expect(alpha(x, GROUND - 60)).toBe(0)}
    expect(alpha(250, GROUND - 60)).toBeGreaterThan(0)
  })

  it('fades a hill under a small cloud like any other hill', async () => {
    const alpha = await alphaGrid([GROUND_LINE, { left: 0, top: 20, width: 300, height: 30, color: '#e0e8f0' }, { left: 0, top: 380, width: BAND_WIDTH, height: 78, color: '#4a6a2a' }, { ...FIGURE, left: 450 }])
    expect(alpha(DIVIDER_HALF + 10, GROUND - 10)).toBeLessThan(100)
  })

  it('fades a hill under a broken sky band', async () => {
    const alpha = await alphaGrid([GROUND_LINE, { left: 0, top: 20, width: 320, height: 40, color: '#90b0d0' }, { left: 340, top: 20, width: 684, height: 40, color: '#90b0d0' }, { left: 0, top: 400, width: BAND_WIDTH, height: 58, color: '#4a6a2a' }, { ...FIGURE, left: 450 }])
    expect(alpha(DIVIDER_HALF + 10, GROUND - 10)).toBeLessThan(100)
  })

  it('keeps a figure at full strength where low scenery would fade', async () => {
    const alpha = await alphaGrid([GROUND_LINE, { ...FIGURE, left: 130 }])
    expect(Math.max(...Array.from({ length: 200 }, (_, at) => alpha(DIVIDER_HALF + at, GROUND - 60)))).toBe(255)
  })

  it('moves a figure that stood under a join tree to the clear side of it', async () => {
    const alpha = await alphaGrid([GROUND_LINE, { ...FIGURE, left: 0 }, { ...FIGURE, left: 400 }])
    expect(alpha(DIVIDER_HALF - 1, GROUND - 60)).toBe(0)
    expect(Math.max(...Array.from({ length: 100 }, (_, at) => alpha(DIVIDER_HALF + at, GROUND - 60)))).toBe(255)
  })

  it('dissolves the outer edge of every scene into linen and keeps the figures inside solid', async () => {
    const alpha = await alphaGrid([GROUND_LINE, { ...FIGURE, left: 150, width: 700 }])
    const row = Array.from({ length: BAND_WIDTH }, (_, at) => alpha(at, GROUND - 60))
    const first = row.findIndex((value) => value > 0)
    const last = row.findLastIndex((value) => value > 0)
    expect(row[first + 2]).toBeLessThan(40)
    expect(row[last - 2]).toBeLessThan(40)
    expect(row[Math.round((first + last) / 2)]).toBe(255)
  })

  it('turns a pale paper box behind a scene into linen', async () => {
    const alpha = await alphaGrid([GROUND_LINE, { left: 100, top: 40, width: 800, height: 418, color: '#fcfcfa' }, { ...FIGURE, left: 450 }])
    expect(alpha(300, 200)).toBe(0)
    expect(alpha(480, GROUND - 60)).toBe(255)
  })

  it('keeps a near-white figure and a snow ground solid on linen', async () => {
    const { rgba } = await keyBand(await band([GROUND_LINE, { left: 100, top: 400, width: 800, height: 58, color: '#f8f8f8' }, { left: 300, top: 250, width: 60, height: 150, color: '#f4f4f2' }, { ...FIGURE, left: 600 }]))
    expect(rgba[(320 * BAND_WIDTH + 330) * 4 + 3]).toBe(255)
    expect(rgba[(430 * BAND_WIDTH + 200) * 4 + 3]).toBe(255)
  })

  it('never shrinks a scene that spans the field', async () => {
    const alpha = await alphaGrid([GROUND_LINE, { ...FIGURE, left: 20 }, { ...FIGURE, left: 400 }, { ...FIGURE, left: BAND_WIDTH - 80 }])
    const tallest = Math.max(...Array.from({ length: BAND_WIDTH }, (_, x) => Array.from({ length: BAND_HEIGHT }, (_, y) => y).filter((y) => alpha(x, y) === 255).length))
    expect(tallest).toBeGreaterThanOrEqual(FIGURE.height - 4)
  })

  it('centres a scene wider than the field so the overflow splits evenly', async () => {
    const alpha = await alphaGrid([GROUND_LINE, { ...FIGURE, left: 0 }, { ...FIGURE, left: 400 }, { ...FIGURE, left: BAND_WIDTH - 60 }])
    const visible = (from: number, to: number): number => Array.from({ length: to - from }, (_, at) => from + at).filter((x) => alpha(x, GROUND - 60) === 255).length
    expect(Math.abs(visible(0, 200) - visible(BAND_WIDTH - 200, BAND_WIDTH))).toBeLessThanOrEqual(2)
  })

  it('fades a filled background that stands taller than a figure before the join trees', async () => {
    const room = { left: 0, top: 250, width: BAND_WIDTH, height: 208, color: '#d8a830' }
    const alpha = await alphaGrid([GROUND_LINE, room, { ...FIGURE, left: 450 }])
    expect(alpha(DIVIDER_HALF + 20, GROUND - 100)).toBeLessThan(200)
    expect(alpha(BAND_WIDTH / 2 - 100, GROUND - 100)).toBe(255)
  })

  it('fades low scenery narrower than a room before the join trees', async () => {
    const bush = { left: 0, top: 418, width: 260, height: 40, color: '#4a7a3a' }
    const alpha = await alphaGrid([GROUND_LINE, bush, { ...FIGURE, left: 450 }])
    expect(alpha(DIVIDER_HALF + 10, GROUND - 20)).toBeLessThan(120)
  })

  it('keeps a figure that stands in front of a room at full strength beside the tree', async () => {
    const room = { left: 0, top: 250, width: BAND_WIDTH, height: 208, color: '#d8a830' }
    const alpha = await alphaGrid([GROUND_LINE, room, { ...FIGURE, left: 105, top: 150, height: 308 }, { ...FIGURE, left: 450 }])
    expect(Math.max(...Array.from({ length: 60 }, (_, at) => alpha(DIVIDER_HALF + at, GROUND - 60)))).toBe(255)
  })

  it('clears a figure whole when the trees would cut more than a sliver of it', async () => {
    const wide = { ...FIGURE, width: 140 }
    const alpha = await alphaGrid([GROUND_LINE, { ...wide, left: 20 }, { ...FIGURE, left: 450 }, { ...wide, left: BAND_WIDTH - 160 }])
    const edges = [...Array.from({ length: 140 }, (_, at) => alpha(DIVIDER_HALF + at, GROUND - 60)), ...Array.from({ length: 140 }, (_, at) => alpha(BAND_WIDTH - DIVIDER_HALF - 140 + at, GROUND - 60))]
    expect(Math.max(...edges)).toBe(0)
  })

  it('stands figures on the ground line and enlarges them to fill more of the band', async () => {
    const alpha = await alphaGrid([GROUND_LINE, { ...FIGURE, left: 400 }])
    const rows = Array.from({ length: BAND_HEIGHT }, (_, y) => y).filter((y) => alpha(440, y) === 255)
    expect(Math.max(...rows)).toBeGreaterThan(GROUND - 16)
    expect(Math.max(...rows) - Math.min(...rows)).toBeGreaterThan(FIGURE.height * 1.25)
  })

  it('shrinks figures that would reach the caption towards the ground line', async () => {
    const { data, info } = await sharp(await alignedFigures(await band([GROUND_LINE, { ...FIGURE, left: 400, top: 20, height: 438 }]))).raw().toBuffer({ resolveWithObject: true })
    const rows = Array.from({ length: BAND_HEIGHT }, (_, y) => y).filter((y) => data[(y * info.width + 420) * info.channels + 3] === 255)
    expect(Math.min(...rows)).toBeGreaterThanOrEqual(CAPTION_CLEAR - 2)
    expect(Math.max(...rows)).toBeGreaterThan(GROUND - 6)
  })
})

/** Mean colour difference over the tree band between two half-width windows, one starting at `left` in each image. */
function meanGap(first: { data: Buffer; width: number }, firstLeft: number, second: { data: Buffer; width: number }, secondLeft: number): number {
  let sum = 0
  let count = 0
  for (let y = TOP_HEIGHT + 20; y < TOP_HEIGHT + GROUND - 10; y++) {
    for (let x = 0; x < DIVIDER_HALF * 3; x++) {
      sum += Math.abs((first.data[y * first.width * 3 + firstLeft * 3 + x] ?? 0) - (second.data[y * second.width * 3 + secondLeft * 3 + x] ?? 0))
      count += 1
    }
  }
  return sum / count
}

describe('joins', () => {
  const HILL = { left: 0, top: 380, width: BAND_WIDTH, height: 78, color: '#7a8a5e' }
  const alphaAt = (data: Buffer, channels: number, x: number, y: number): number => data[(y * BAND_WIDTH + x) * channels + 3] ?? 0

  it('fades hills to nothing before the join trees and drops what hangs below the ground', async () => {
    const hanging = { left: 450, top: 440, width: 40, height: 100, color: '#703020' }
    const { data, info } = await sharp(await alignedFigures(await band([GROUND_LINE, HILL, { ...FIGURE, left: 450 }, hanging]))).raw().toBuffer({ resolveWithObject: true })
    const alpha = (x: number, y: number): number => alphaAt(data, info.channels, x, y)
    expect([alpha(0, 420), alpha(DIVIDER_HALF - 1, 420), alpha(BAND_WIDTH - DIVIDER_HALF, 420), alpha(BAND_WIDTH - 1, 420)]).toEqual([0, 0, 0, 0])
    expect(alpha(DIVIDER_HALF + 30, 420)).toBeLessThan(235)
    expect(alpha(BAND_WIDTH / 2 + 100, 420)).toBe(255)
    expect(alpha(460, 430)).toBe(255)
    expect(alpha(460, GROUND + 30)).toBe(0)
  })

  it('shows the same whole tree at every join whatever art reaches the edges', async () => {
    const crossing = await band([GROUND_LINE, HILL, { ...FIGURE, left: 0 }, { ...FIGURE, left: BAND_WIDTH - 60 }, { ...FIGURE, left: 400 }])
    const [second, third] = await Promise.all([composeTile(crossing, 'HERE A MAN BUILDS', 2), composeTile(crossing, 'HERE A MAN BUILDS', 3)])
    const reference = await raw(await sharp(await linenCloth(2 * BAND_WIDTH - DIVIDER_HALF, DIVIDER_WIDTH, STRIP_HEIGHT)).composite([{ input: Buffer.from(dividerSvg(2)), left: 0, top: TOP_HEIGHT }]).png().toBuffer())
    const [left, right] = await Promise.all([raw(second), raw(third)])
    expect(Math.max(meanGap(left, BAND_WIDTH - DIVIDER_HALF, reference, 0), meanGap(right, 0, reference, DIVIDER_HALF))).toBeLessThan(3)
  })
})

describe('joins across hidden panels', () => {
  it('meets the right half of the tree of the previous visible panel on the left edge', async () => {
    const plain = await band([GROUND_LINE])
    const tile = await raw(await composeTile(plain, 'HERE A MAN BUILDS', 6, 2))
    const reference = await raw(await sharp(await linenCloth(5 * BAND_WIDTH - DIVIDER_HALF, DIVIDER_WIDTH, STRIP_HEIGHT)).composite([{ input: Buffer.from(dividerSvg(2)), left: 0, top: TOP_HEIGHT }]).png().toBuffer())
    expect(meanGap(tile, 0, reference, DIVIDER_HALF)).toBeLessThan(3)
  })
})

describe('composeTile', () => {
  
  it('is a webp of the same height for every tile', async () => {
    const { tiles } = await joined
    for (const tile of tiles) {
      const meta = await sharp(tile).metadata()
      expect([meta.format, meta.width, meta.height]).toEqual(['webp', BAND_WIDTH, STRIP_HEIGHT])
    }
  })

  it('lays the one cloth across the joins, so a tile made later matches a cloth woven in one piece', async () => {
    const strip = await joined
    const whole = await raw(await linenCloth(0, 3 * BAND_WIDTH, STRIP_HEIGHT))
    let sum = 0
    let count = 0
    for (let y = TOP_HEIGHT + GROUND + 8; y < TOP_HEIGHT + BAND_HEIGHT - 8; y++) {
      for (let x = 0; x < 3 * BAND_WIDTH; x++) {
        sum += Math.abs((strip.data[(y * strip.width + x) * 3 + 1] ?? 0) - (whole.data[(y * whole.width + x) * 3 + 1] ?? 0))
        count++
      }
    }
    expect(sum / count).toBeLessThan(2)
  })

  it('cuts the two halves of a tree from one drawing so they line up on the neighbouring tiles', async () => {
    const strip = await joined
    const seam = BAND_WIDTH
    const cloth = await linenCloth(seam - DIVIDER_HALF, DIVIDER_WIDTH, STRIP_HEIGHT)
    const reference = await raw(
      await sharp(cloth).composite([{ input: Buffer.from(dividerSvg(1)), left: 0, top: TOP_HEIGHT }]).png().toBuffer(),
    )
    let sum = 0
    let count = 0
    for (let y = TOP_HEIGHT + 20; y < TOP_HEIGHT + GROUND - 10; y++) {
      for (let x = 0; x < DIVIDER_WIDTH; x++) {
        for (let channel = 0; channel < 3; channel++) {
          sum += Math.abs((strip.data[(y * strip.width + seam - DIVIDER_HALF + x) * 3 + channel] ?? 0) - (reference.data[(y * reference.width + x) * 3 + channel] ?? 0))
          count++
        }
      }
    }
    expect(sum / count).toBeLessThan(3)
  })

  it('shows one shared cloth through tinted flat panels, with its texture and no tone step', async () => {
    const tinted = (r: number, g: number, b: number): Promise<Buffer> =>
      sharp({ create: { width: BAND_WIDTH, height: BAND_HEIGHT, channels: 3, background: { r, g, b } } }).webp().toBuffer()
    const tiles = [await composeTile(await tinted(228, 215, 195), 'a', 1), await composeTile(await tinted(208, 195, 175), 'b', 2), await composeTile(await tinted(228, 215, 195), 'c', 3)]
    const stats = async (tile: Buffer, from: number): Promise<{ mean: number; std: number }> => {
      const { data, info } = await sharp(tile).greyscale().raw().toBuffer({ resolveWithObject: true })
      const values: number[] = []
      for (let y = TOP_HEIGHT + GROUND + 20; y < TOP_HEIGHT + BAND_HEIGHT - 20; y++) {
        for (let x = from; x < from + 80; x++) {values.push(data[y * info.width + x] ?? 0)}
      }
      const average = mean(values)
      return { mean: average, std: Math.sqrt(mean(values.map((v) => (v - average) ** 2))) }
    }
    const ends = await Promise.all(tiles.flatMap((tile) => [stats(tile, 0), stats(tile, BAND_WIDTH - 80)]))
    for (const [right, left] of [[1, 2], [3, 4]] as const) {
      expect(Math.abs((ends[right]?.mean ?? 0) - (ends[left]?.mean ?? 0))).toBeLessThan(2)
      expect(Math.abs((ends[right]?.std ?? 0) - (ends[left]?.std ?? 0))).toBeLessThan(1.5)
    }
    expect(ends[2]?.std ?? 0).toBeGreaterThan(2)
  })

  it('is the same tile every time, whatever is woven after it', async () => {
    const plain = await band([GROUND_LINE, { ...FIGURE, left: 400 }])
    const { tiles } = await joined
    expect((await composeTile(plain, 'HERE A WOMAN LEARNS SOURDOUGH', 1)).equals(tiles[0] ?? Buffer.alloc(0))).toBe(true)
  })
})

describe('frame and dividers', () => {
  it('draws the borders in the tapestry\'s own columns, so they run on across tiles', async () => {
    const border = async (left: number): Promise<{ data: Buffer; width: number }> =>
      raw(await sharp(Buffer.from(frameSvg('x', left))).png().toBuffer())
    const [far, near] = await Promise.all([border(5 * BAND_WIDTH), border(5 * BAND_WIDTH - SHIFT)])
    let sum = 0
    for (let y = 0; y < TOP_HEIGHT; y++) {
      for (let x = 20; x < BAND_WIDTH - SHIFT - 20; x++) {
        for (let channel = 0; channel < 3; channel++) {
          sum += Math.abs((far.data[(y * far.width + x) * 3 + channel] ?? 0) - (near.data[(y * near.width + x + SHIFT) * 3 + channel] ?? 0))
        }
      }
    }
    expect(sum / (TOP_HEIGHT * (BAND_WIDTH - SHIFT - 40) * 3)).toBeLessThan(1)
  })

  it('draws the caption as outlines that need no font on the machine', async () => {
    const script = `
      import sharp from 'sharp'
      import { frameSvg, TOP_HEIGHT } from ${JSON.stringify(pathToFileURL(fileURLToPath(new URL('../src/lib/frame.ts', import.meta.url))).href)}
      const raw = async (caption) => (await sharp(Buffer.from(frameSvg(caption, 0))).extract({ left: 0, top: TOP_HEIGHT + 20, width: 1024, height: 120 }).raw().toBuffer())
      const [blank, written] = await Promise.all([raw(''), raw('here a woman learns sourdough')])
      let ink = 0
      for (let at = 0; at < blank.length; at += 1) { if (blank[at] !== written[at]) { ink += 1 } }
      console.log(ink)`
    const config = join(await mkdtemp(join(tmpdir(), 'fonts-')), 'fonts.conf')
    await writeFile(config, '<?xml version="1.0"?><fontconfig></fontconfig>')
    const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, FONTCONFIG_FILE: config }, cwd: fileURLToPath(new URL('..', import.meta.url)) })
    expect(Number(stdout)).toBeGreaterThan(5000)
    expect(frameSvg('here a woman learns sourdough', 0)).not.toContain('<text')
  })

  it('sets every caption at one height, whatever its length', async () => {
    const rows = async (caption: string): Promise<number[]> => {
      const { data, info } = await sharp(Buffer.from(frameSvg(caption, 0))).extract({ left: 100, top: TOP_HEIGHT + 20, width: 800, height: 60 }).raw().toBuffer({ resolveWithObject: true })
      return Array.from({ length: info.height }, (_, y) => y).filter((y) => Array.from({ length: info.width }, (_, x) => data[(y * info.width + x) * info.channels + 3] ?? 0).some((a) => a > 200))
    }
    const [short, long] = await Promise.all([rows('HERE A MAN BUILDS'), rows('HERE A GRANDMOTHER TEACHES HER GRANDSON')])
    expect(Math.max(...short) - Math.min(...short)).toBeGreaterThan(10)
    expect(Math.max(...short) - Math.min(...short)).toBe(Math.max(...long) - Math.min(...long))
  })

  it('draws a different tree at each seam', () => {
    const trees = new Set([0, 1, 2, 3, 4].map((seam) => dividerSvg(seam).replace(/seed="\d+"/, '')))
    expect(trees.size).toBe(5)
  })

  it('draws every tree as stitched wool inside its own box, with no flat colour', async () => {
    for (const seam of [0, 1, 2, 3, 4]) {
      const { data, info } = await sharp(Buffer.from(dividerSvg(seam))).raw().toBuffer({ resolveWithObject: true })
      const alpha = (x: number, y: number): number => data[(y * info.width + x) * 4 + 3] ?? 0
      for (let y = 0; y < info.height; y++) {
        expect([alpha(0, y), alpha(1, y), alpha(info.width - 2, y), alpha(info.width - 1, y)]).toEqual([0, 0, 0, 0])
      }
      let opaque = 0
      let flat = 0
      for (let y = 2; y < info.height - 2; y += 3) {
        for (let x = 2; x < info.width - 2; x += 3) {
          if (alpha(x, y) < 255) {continue}
          opaque++
          const grey = (dx: number, dy: number): number => data[((y + dy) * info.width + x + dx) * 4 + 1] ?? 0
          const around = [grey(0, 0), grey(2, 0), grey(-2, 0), grey(0, 2), grey(0, -2)]
          if (Math.max(...around) - Math.min(...around) < 4) {flat++}
        }
      }
      expect(opaque).toBeGreaterThan(300)
      expect(flat / opaque).toBeLessThan(0.15)
    }
  })
})
