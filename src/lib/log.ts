/** One line per event, as JSON. Details never carry the visitor's text. */
export function note(event: string, detail: Record<string, unknown> = {}): void {
  console.warn(JSON.stringify({ event, ...detail }))
}
