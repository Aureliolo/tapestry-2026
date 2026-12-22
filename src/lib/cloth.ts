import sharp from 'sharp'
import { LINEN } from './palette.ts'

const BASE = [1, 3, 5].map((at) => Number.parseInt(LINEN.slice(at, at + 2), 16))
const SEGMENT = 48

/** A repeatable value in -1..1 for a lattice point, so any stretch of cloth can be drawn alone and still match its neighbours. */
function noise(a: number, b: number, salt: number): number {
  const modulus = 2_147_483_647
  const mixed = (a * 374_761_393 + b * 668_265_263 + salt * 1_274_126_177) % modulus
  return (((mixed * 48_271) % modulus) * 16_807 % modulus) / modulus * 2 - 1
}

/** The strip's linen from column `left` on: two-pixel warp and weft threads with slubs, plus a slow drift, all keyed to the strip's own columns. */
export async function linenCloth(left: number, width: number, height: number): Promise<Buffer> {
  const pixels = new Uint8ClampedArray(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let column = 0; column < width; column++) {
      const x = left + column
      const thread = noise(Math.floor(y / 2), Math.floor(x / SEGMENT), 1) * 6 + noise(Math.floor(x / 2), Math.floor(y / SEGMENT), 2) * 6
      const shade = thread + noise(x, y, 3) * 3 + Math.sin(x / 530) * 2 + Math.sin(y / 170) * 2
      for (let channel = 0; channel < 3; channel++) {
        pixels[(y * width + column) * 3 + channel] = (BASE[channel] ?? 0) + shade
      }
    }
  }
  return sharp(Buffer.from(pixels.buffer), { raw: { width, height, channels: 3 } }).png().toBuffer()
}
