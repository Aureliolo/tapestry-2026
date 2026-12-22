import { readFileSync } from 'node:fs'
import opentype, { type Font } from 'opentype.js'

const SPACING = 3
let loaded: Font | undefined

/** Read on first use. The caption is drawn as outlines because Netlify Functions have no system fonts. */
function face(): Font {
  if (loaded === undefined) {
    const bytes = readFileSync(new URL('../../assets/cormorant-garamond-700.woff', import.meta.url))
    loaded = opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  }
  return loaded
}

/** Width in pixels of `text` set at `size`, as `captionPath` lays it out. */
export function captionWidth(text: string, size: number): number {
  const font = face()
  return font.stringToGlyphs(text).reduce((sum, glyph) => sum + ((glyph.advanceWidth ?? 0) * size) / font.unitsPerEm + SPACING, 0)
}

/** SVG path data for `text`, centred on `centre`, standing on `baseline`, letters `SPACING` apart. */
export function captionPath(text: string, centre: number, baseline: number, size: number): string {
  const font = face()
  const glyphs = font.stringToGlyphs(text)
  const advance = (glyph: (typeof glyphs)[number]): number => ((glyph.advanceWidth ?? 0) * size) / font.unitsPerEm + SPACING
  let x = centre - glyphs.reduce((sum, glyph) => sum + advance(glyph), 0) / 2
  return glyphs
    .map((glyph) => {
      const outline = glyph.getPath(x, baseline, size).toPathData(2)
      x += advance(glyph)
      return outline
    })
    .join('')
}
