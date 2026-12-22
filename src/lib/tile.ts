import sharp from 'sharp'
import { linenCloth } from './cloth.ts'
import { DIVIDER_HALF, dividerHalves } from './divider.ts'
import { alignedFigures } from './figures.ts'
import { FRAME_PAD, frameSvg, STRIP_HEIGHT, TOP_HEIGHT } from './frame.ts'
import { BAND_WIDTH } from './panel.ts'

/**
 * Tile `seq` (from 1) of the tapestry. Cloth, borders and the two half trees depend only on the tile's own
 * position and on the seam numbers beside it, so tiles made one at a time join with no seam.
 * `beforeSeam` is the seam of the previous visible panel, which differs from `seq - 1` across hidden panels.
 */
export async function composeTile(band: Buffer, caption: string, seq: number, beforeSeam = seq - 1): Promise<Buffer> {
  const left = (seq - 1) * BAND_WIDTH
  const [cloth, frame, figures, before, after] = await Promise.all([
    linenCloth(left, BAND_WIDTH, STRIP_HEIGHT),
    sharp(Buffer.from(frameSvg(caption, left))).extract({ left: FRAME_PAD, top: 0, width: BAND_WIDTH, height: STRIP_HEIGHT }).png().toBuffer(),
    alignedFigures(band),
    dividerHalves(beforeSeam),
    dividerHalves(seq),
  ])
  return sharp(cloth)
    .composite([
      { input: frame, left: 0, top: 0 },
      { input: figures, left: 0, top: TOP_HEIGHT },
      { input: before.right, left: 0, top: TOP_HEIGHT },
      { input: after.left, left: BAND_WIDTH - DIVIDER_HALF, top: TOP_HEIGHT },
    ])
    .webp({ quality: 90, effort: 4 })
    .toBuffer()
}
