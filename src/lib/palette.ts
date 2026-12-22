export const LINEN = '#dacdb9'
export const WOOL_BROWN = '#3a1f14'
export const MADDER = '#8c3b30'
export const WOAD = '#3d5873'
export const WELD = '#b38d3d'
export const SAGE = '#7a8a5e'

/** The colour a fraction `share` of the way from `from` to `to`, both as #rrggbb. */
export function mix(from: string, to: string, share: number): string {
  const at = (colour: string, offset: number): number => Number.parseInt(colour.slice(offset, offset + 2), 16)
  return `#${[1, 3, 5].map((offset) => Math.round(at(from, offset) * (1 - share) + at(to, offset) * share).toString(16).padStart(2, '0')).join('')}`
}
