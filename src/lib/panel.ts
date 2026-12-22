import sharp from 'sharp'

export const BAND_WIDTH = 1024
export const BAND_HEIGHT = 576
/** The one ground line of the whole tapestry, as a row inside the field. */
export const GROUND = Math.round(BAND_HEIGHT * 0.9)
/** Rows above this are the caption's: the figures are scaled down onto the ground rather than reach into them. */
export const CAPTION_CLEAR = 76

export async function finishBand(generated: Buffer): Promise<Buffer> {
  return sharp(generated)
    .removeAlpha()
    .resize(BAND_WIDTH, BAND_HEIGHT, { fit: 'cover' })
    .webp({ quality: 78, effort: 6 })
    .toBuffer()
}
