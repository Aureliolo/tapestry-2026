import sharp from 'sharp'
import { BAND_HEIGHT, GROUND } from './panel.ts'
import { MADDER, SAGE, WELD, WOAD, WOOL_BROWN } from './palette.ts'
import { stitchDefs, strand, threadDefs, wool } from './stitch.ts'

export const DIVIDER_WIDTH = 200
export const DIVIDER_HALF = DIVIDER_WIDTH / 2
const MID = DIVIDER_HALF
const G = GROUND
const LEAF = 'M0 0 C-19 -15 -19 -48 0 -70 C19 -48 19 -15 0 0Z'
const BUD = 'M0 0 C-12 -10 -12 -28 0 -42 C12 -28 12 -10 0 0Z'

const leaf = (x: number, y: number, angle: number, colour: string, path = LEAF): string =>
  wool(path, colour, `transform="translate(${x} ${y}) rotate(${angle})"`)

/** A branch tip: one leaf with a bud to each side. */
const sprig = (x: number, y: number, angle: number, centre: string, sides: string): string =>
  leaf(x, y, angle - 48, sides, BUD) + leaf(x, y, angle + 48, sides, BUD) + leaf(x, y, angle, centre)

/** Two strands that cross each other on the way up, as a braided trunk of the given height. */
function braid(height: number, first: string, second: string): string {
  const [low, high] = [G - height * 0.25, G - height * 0.75]
  const side = (sign: number): string =>
    `M${MID - 14 * sign} ${G} C${MID - 14 * sign} ${low} ${MID + 14 * sign} ${low} ${MID + 14 * sign} ${G - height / 2} S${MID - 14 * sign} ${high} ${MID - 14 * sign} ${G - height}`
  return strand(side(1), first, 8) + strand(side(-1), second, 8)
}

const tip = (angle: number, length: number, x: number, y: number): [number, number] => [x + Math.sin((angle * Math.PI) / 180) * length, y - Math.cos((angle * Math.PI) / 180) * length]

function palmette(): string {
  const top = G - 140
  return [
    braid(140, WOOL_BROWN, SAGE),
    strand(`M${MID - 14} ${top} C${MID - 14} ${top - 50} ${MID + 24} ${top - 50} ${MID + 30} ${top - 100}`, SAGE),
    strand(`M${MID + 14} ${top} C${MID + 14} ${top - 50} ${MID - 24} ${top - 50} ${MID - 30} ${top - 100}`, WOOL_BROWN),
    strand(`M${MID - 14} ${top} C${MID - 38} ${top - 16} ${MID - 46} ${top - 40} ${MID - 40} ${top - 70}`, WELD, 6),
    strand(`M${MID + 14} ${top} C${MID + 38} ${top - 16} ${MID + 46} ${top - 40} ${MID + 40} ${top - 70}`, WELD, 6),
    sprig(MID - 40, top - 70, -10, WOAD, MADDER),
    sprig(MID + 40, top - 70, 10, MADDER, WOAD),
    sprig(MID - 26, top - 100, -4, MADDER, WELD),
    sprig(MID + 26, top - 100, 4, WOAD, WELD),
    leaf(MID, top - 100, 0, WELD),
  ].join('')
}

function scrolls(): string {
  const top = G - 120
  const curl = (sign: number): string =>
    strand(`M${MID + 14 * sign} ${top} C${MID + 62 * sign} ${top - 10} ${MID + 64 * sign} ${top - 86} ${MID + 40 * sign} ${top - 90} C${MID + 16 * sign} ${top - 92} ${MID + 18 * sign} ${top - 62} ${MID + 36 * sign} ${top - 62}`, sign > 0 ? MADDER : WOAD, 6)
  return [
    braid(120, SAGE, WOOL_BROWN),
    curl(-1),
    curl(1),
    strand(`M${MID} ${top - 8} V${top - 90}`, SAGE, 6),
    leaf(MID - 60, top - 52, -35, WELD, BUD),
    leaf(MID + 60, top - 52, 35, WELD, BUD),
    sprig(MID, top - 92, 0, MADDER, WOAD),
  ].join('')
}

function flame(): string {
  const height = 300
  const sway = (sign: number): string =>
    `M${MID} ${G} C${MID - 44 * sign} ${G - height * 0.25} ${MID + 44 * sign} ${G - height * 0.5} ${MID} ${G - height * 0.75} S${MID - 18 * sign} ${G - height + 20} ${MID} ${G - height}`
  return [
    strand(sway(1), SAGE, 9),
    strand(sway(-1), WOAD, 9),
    leaf(MID - 28, G - 60, -55, WELD, BUD),
    leaf(MID + 28, G - 60, 55, MADDER, BUD),
    leaf(MID - 34, G - 130, -50, MADDER, BUD),
    leaf(MID + 34, G - 130, 50, WELD, BUD),
    leaf(MID - 30, G - 205, -50, WELD, BUD),
    leaf(MID + 30, G - 205, 50, MADDER, BUD),
    sprig(MID, G - height + 4, 0, WOAD, MADDER),
  ].join('')
}

function lobed(): string {
  const top = G - 130
  const arm = (sign: number, up: number, colours: [string, string]): string => {
    const [x, y] = [MID + 40 * sign, top - up]
    return strand(`M${MID - 14 * sign} ${top + 16 - up / 2} C${MID + 20 * sign} ${y + 40} ${x - 16 * sign} ${y + 30} ${x} ${y}`, SAGE, 6) + sprig(x, y, 36 * sign, colours[0], colours[1])
  }
  return [braid(130, WOOL_BROWN, WELD), arm(-1, 0, [MADDER, WELD]), arm(1, 50, [WOAD, MADDER]), arm(-1, 100, [WOAD, WELD]), arm(1, 150, [MADDER, WELD]), sprig(MID, G - 270, 0, WOAD, MADDER)].join('')
}

function fan(): string {
  const top = G - 100
  const spoke = (angle: number, colour: string, centre: string, sides: string): string => {
    const [x, y] = tip(angle, 62, MID, top)
    const [bx, by] = tip(angle, 32, MID, top)
    return strand(`M${MID} ${top} Q${bx} ${by} ${x} ${y}`, colour, 6) + sprig(x, y, angle, centre, sides)
  }
  return [
    braid(100, SAGE, WOOL_BROWN),
    spoke(-42, WELD, MADDER, WOAD),
    spoke(-21, WOOL_BROWN, WOAD, WELD),
    spoke(0, SAGE, WELD, MADDER),
    spoke(21, WOOL_BROWN, MADDER, WELD),
    spoke(42, WELD, WOAD, MADDER),
  ].join('')
}

const SHAPES = [palmette, scrolls, flame, lobed, fan]

/** One tree per seam: the shapes take turns, so neighbouring seams differ. Nothing is drawn within 12 pixels of its sides. */
export function dividerSvg(seam: number): string {
  const shape = SHAPES[seam % SHAPES.length] ?? palmette
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${DIVIDER_WIDTH}" height="${BAND_HEIGHT}">${stitchDefs(seam + 3)}${threadDefs()}<g filter="url(#hand)">${shape()}</g></svg>`
}

/** The two sides of one seam's tree, cut from one drawing so they meet exactly on the neighbouring tiles. */
export async function dividerHalves(seam: number): Promise<{ left: Buffer; right: Buffer }> {
  const drawing = await sharp(Buffer.from(dividerSvg(seam))).png().toBuffer()
  const half = (left: number): Promise<Buffer> => sharp(drawing).extract({ left, top: 0, width: DIVIDER_HALF, height: BAND_HEIGHT }).png().toBuffer()
  return { left: await half(0), right: await half(DIVIDER_HALF) }
}
