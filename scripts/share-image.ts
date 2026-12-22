import { writeFile } from 'node:fs/promises'
import { shareImage } from '../src/lib/share-image.ts'

/** Usage: node scripts/share-image.ts https://site.example 3 4 5. Builds public/share.webp from three or four consecutive panels, by seq, using each panel's current picture. Needs no key. */
const [site, ...rest] = process.argv.slice(2)
const seqs = rest.map(Number)
if (site === undefined || ![3, 4].includes(seqs.length) || seqs.some((seq, at) => !Number.isInteger(seq) || (at > 0 && seq <= (seqs[at - 1] ?? 0)))) {
  throw new Error('Give the site address and three or four panel numbers in rising order')
}

const { panels } = (await (await fetch(new URL(`/api/panels?limit=24&before=${String((seqs.at(-1) ?? 0) + 1)}`, site))).json()) as { panels: { seq: number; image: string }[] }
const tiles = await Promise.all(seqs.map(async (seq) => {
  const panel = panels.find((candidate) => candidate.seq === seq)
  if (panel === undefined) {throw new Error(`Panel ${String(seq)} is not among the 24 panels before the last one`)}
  const response = await fetch(new URL(panel.image, site))
  if (!response.ok) {throw new Error(`Panel ${String(seq)} answered ${String(response.status)}`)}
  return Buffer.from(await response.arrayBuffer())
}))
await writeFile(new URL('../public/share.webp', import.meta.url), await shareImage(tiles))
