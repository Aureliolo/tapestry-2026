import sharp from 'sharp'
import { linenCloth } from './cloth.ts'

export const SHARE_WIDTH = 1200
export const SHARE_HEIGHT = 630

/** Joins consecutive tiles into one strip of the cloth, scaled to the image's width and centred on the cloth's own linen. */
export async function shareImage(tiles: readonly Buffer[]): Promise<Buffer> {
  const joined = await Promise.all(tiles.map(async (tile) => {
    const { data, info } = await sharp(tile).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    return { data, width: info.width, height: info.height }
  }))
  const height = joined[0]?.height ?? 0
  const strip = sharp({ create: { width: joined.reduce((sum, tile) => sum + tile.width, 0), height, channels: 3, background: '#000' } })
    .composite(joined.map((tile, at) => ({ input: tile.data, raw: { width: tile.width, height: tile.height, channels: 3 as const }, left: joined.slice(0, at).reduce((sum, earlier) => sum + earlier.width, 0), top: 0 })))
  const scaled = await sharp(await strip.png().toBuffer()).resize({ width: SHARE_WIDTH }).png().toBuffer()
  const { height: scaledHeight } = await sharp(scaled).metadata()
  return sharp(await linenCloth(0, SHARE_WIDTH, SHARE_HEIGHT))
    .composite([{ input: scaled, left: 0, top: Math.round((SHARE_HEIGHT - scaledHeight) / 2) }])
    .webp({ quality: 90 })
    .toBuffer()
}
