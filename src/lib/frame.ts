import { captionPath, captionWidth } from './caption.ts'
import { MADDER, WELD, WOAD, WOOL_BROWN } from './palette.ts'
import { BAND_HEIGHT, BAND_WIDTH, GROUND } from './panel.ts'
import { stitchDefs } from './stitch.ts'

export const TOP_HEIGHT = 72
export const STRIP_HEIGHT = 2 * TOP_HEIGHT + BAND_HEIGHT
/** Drawn beyond each side and cropped away, so the hand wobble has pixels to read at the tile's edge. */
export const FRAME_PAD = 16

const MOTIF = 92
const CAPTION_BASELINE = TOP_HEIGHT + 62
/** Every caption is set at one size, and shrinks only when it would not fit the panel. */
const CAPTION_SIZE = 28
const CAPTION_MAX_WIDTH = 860

function vineBand(y: number, from: number): string {
  const rule = (at: number): string => `<path d="M${from} ${at} h${BAND_WIDTH + 2 * FRAME_PAD}" stroke="${WOOL_BROWN}" stroke-width="4" stroke-dasharray="12 4"/>`
  return `<g transform="translate(0 ${y})">${rule(5.5)}${rule(TOP_HEIGHT - 5.5)}<rect x="${from}" y="10" width="${BAND_WIDTH + 2 * FRAME_PAD}" height="${TOP_HEIGHT - 20}" fill="url(#motif)"/></g>`
}

const MOTIF_DEFS = `<pattern id="motif" width="${MOTIF}" height="${TOP_HEIGHT - 20}" patternUnits="userSpaceOnUse">
  <path d="M0 26 C23 2 23 2 46 26 S69 50 92 26" fill="none" stroke="${WOAD}" stroke-width="4" stroke-dasharray="9 3"/>
  <ellipse cx="23" cy="9" rx="10" ry="5" fill="${MADDER}" transform="rotate(-25 23 9)"/>
  <ellipse cx="69" cy="43" rx="10" ry="5" fill="${MADDER}" transform="rotate(-25 69 43)"/>
  <path d="M46 20 l8 6 l-8 6 l-8 -6 z" fill="${WELD}"/>
  <path d="M0 20 l8 6 l-8 6 z M92 20 l-8 6 l8 6 z" fill="${WELD}"/>
  <path d="M0 0 H92 V${TOP_HEIGHT - 20} H0Z" fill="url(#satin)"/>
</pattern>`

/**
 * The borders, the ground line and the caption of the tile that starts `left` pixels into the tapestry.
 * It is drawn in the tapestry's own columns, so the dashes, the vine and the wobble run on across tiles.
 */
export function frameSvg(caption: string, left: number): string {
  const from = left - FRAME_PAD
  const text = caption.toUpperCase()
  const size = Math.min(CAPTION_SIZE, Math.floor((CAPTION_SIZE * CAPTION_MAX_WIDTH) / captionWidth(text, CAPTION_SIZE)))
  const outline = captionPath(text, left + BAND_WIDTH / 2, CAPTION_BASELINE, size)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${BAND_WIDTH + 2 * FRAME_PAD}" height="${STRIP_HEIGHT}" viewBox="${from} 0 ${BAND_WIDTH + 2 * FRAME_PAD} ${STRIP_HEIGHT}">${stitchDefs(5)}<defs>${MOTIF_DEFS}</defs>
<g filter="url(#hand)">${vineBand(0, from)}${vineBand(TOP_HEIGHT + BAND_HEIGHT, from)}
<path d="M${from} ${TOP_HEIGHT + GROUND} h${BAND_WIDTH + 2 * FRAME_PAD}" stroke="${WOOL_BROWN}" stroke-width="3" stroke-dasharray="12 4"/></g>
<path d="${outline}" fill="${WOOL_BROWN}"/><path d="${outline}" fill="url(#satin)"/></svg>`
}
