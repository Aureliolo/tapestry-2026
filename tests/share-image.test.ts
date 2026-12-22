import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { SHARE_HEIGHT, SHARE_WIDTH, shareImage } from '../src/lib/share-image.ts'

describe('shareImage', () => {
  it('builds a 1200 by 630 webp from three tiles that shows every tile', async () => {
    const tile = (color: string): Promise<Buffer> => sharp({ create: { width: 1024, height: 720, channels: 3, background: color } }).webp().toBuffer()
    const image = await shareImage(await Promise.all(['#ff0000', '#00ff00', '#0000ff'].map(tile)))
    const meta = await sharp(image).metadata()
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', SHARE_WIDTH, SHARE_HEIGHT])
    const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true })
    const at = (x: number): number[] => [...data.subarray(((SHARE_HEIGHT / 2) * info.width + x) * info.channels, ((SHARE_HEIGHT / 2) * info.width + x) * info.channels + 3)]
    expect(at(200)[0]).toBeGreaterThan(200)
    expect(at(600)[1]).toBeGreaterThan(200)
    expect(at(1000)[2]).toBeGreaterThan(200)
  })
})
