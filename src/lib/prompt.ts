const STYLE_ANCHOR = [
  'Style: a medieval embroidered wool tapestry in the manner of the Bayeux Tapestry.',
  'Flat figures in profile, crewel-stitch outlines, visible linen weave, muted madder red, woad blue, weld yellow, sage green and bone on an undyed linen ground.',
  'No modern objects.',
].join(' ')

const REFERENCE = 'The attached image is the style reference: match its stitching, palette, linen and figure drawing, but never copy its scene.'

const RULES = [
  'Rules for this one self-contained scene:',
  'one single thin ground line runs straight across the picture at exactly four fifths of its height, every figure stands on it, and there is no second line, no horizon and no line in the sky;',
  'standing adults are about 40 percent of the picture height;',
  'keep the top sixth of the picture empty plain linen, and keep the far left and far right tenth empty plain linen, with no part of any figure or object in them;',
  'no lettering of any kind: no words, letters, numbers, runes or marks that look like writing, and any scroll, book, sign, banner or slate is left blank;',
  'no inner borders, no margin animals, no frames;',
  'keep every concrete detail of the episode in view, such as its place, season, objects and number of people, and never swap them for a generic setting;',
  'show ordinary people in simple dress and never any religious imagery: no halo, no star, no moon, no saints, and a family event shows an everyday family.',
].join(' ')

export function scenePrompt(line: string): string {
  return `${STYLE_ANCHOR} ${REFERENCE} ${RULES} Illustrate this episode of someone's year: "${line}". Fill the 16:9 image edge to edge.`
}
