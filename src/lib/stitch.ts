import { LINEN, MADDER, SAGE, WELD, WOAD, WOOL_BROWN, mix } from './palette.ts'

const STITCH = 'stroke-dasharray="9 3" stroke-linecap="round"'

const THREADS = [MADDER, WOAD, WELD, SAGE, WOOL_BROWN]
const threadId = (colour: string): string => `thread-${colour.slice(1)}`

/** The `satin` hatching and the `hand` wobble make code-drawn shapes read as thread. */
export function stitchDefs(seed: number): string {
  return `<defs><pattern id="satin" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(60)"><path d="M0 2.5 H5" stroke="${WOOL_BROWN}" stroke-opacity="0.35" stroke-width="1.4"/></pattern>
<filter id="hand" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="${seed}"/><feDisplacementMap in="SourceGraphic" scale="4"/></filter></defs>`
}

/** Fills that read as rows of long and short stitches: a light and a dark thread row over the dyed ground. */
export function threadDefs(): string {
  const row = (y: number, colour: string, dash: string): string => `<path d="M0 ${y} H7" stroke="${colour}" stroke-width="1.8" stroke-dasharray="${dash}"/>`
  return `<defs>${THREADS.map((colour) => `<pattern id="${threadId(colour)}" width="7" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-38)"><rect width="7" height="6" fill="${colour}"/>${row(1.5, mix(colour, LINEN, 0.35), '5 2')}${row(4.5, mix(colour, WOOL_BROWN, 0.35), '4 3')}</pattern>`).join('')}</defs>`
}

/** A filled shape in wool: stitched fill, dashed outline, satin hatching over the top. */
export function wool(d: string, colour: string, placement = ''): string {
  return `<g ${placement}><path d="${d}" fill="url(#${threadId(colour)})" stroke="${WOOL_BROWN}" stroke-width="2.5" ${STITCH}/><path d="${d}" fill="url(#satin)"/></g>`
}

/** A branch as a band of thread with a stitched outline. Later strands lie over earlier ones, so crossings interlace. */
export function strand(d: string, colour: string, width = 6): string {
  return `<path d="${d}" fill="none" stroke="${WOOL_BROWN}" stroke-width="${width + 4}" ${STITCH}/><path d="${d}" fill="none" stroke="url(#${threadId(colour)})" stroke-width="${width}" stroke-linecap="round"/>`
}
