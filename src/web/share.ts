export interface SharePanel {
  seq: number
  caption: string
  image: string
}

/** The panel number in a /p/<seq> path, or null for any other path. */
export function panelSeqFromPath(pathname: string): number | null {
  const match = /^\/p\/(?<seq>[1-9]\d{0,8})\/?$/u.exec(pathname)
  return match?.groups?.['seq'] === undefined ? null : Number(match.groups['seq'])
}

const escapeAttribute = (value: string): string =>
  value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

function setMeta(html: string, key: string, value: string): string {
  const tag = new RegExp(`(<meta (?:property|name)="${key}" content=")[^"]*(")`, 'u')
  return html.replace(tag, (_all, open: string, close: string) => `${open}${escapeAttribute(value)}${close}`)
}

const DEFAULT_IMAGE = '/share.webp'

/** Gives the share tags of the cloth page the absolute image address crawlers need. */
export function defaultShareMeta(html: string, origin: string): string {
  const image = new URL(DEFAULT_IMAGE, origin).href
  return setMeta(setMeta(html, 'og:image', image), 'twitter:image', image)
}

/** Points the share tags of the cloth page at one panel. */
export function shareMeta(html: string, panel: SharePanel, origin: string): string {
  const title = `Panel ${panel.seq} of the 2026 Tapestry`
  const description = `"${panel.caption}" on the shared cloth woven from everyone's 2026.`
  const image = new URL(panel.image, origin).href
  const values: [string, string][] = [
    ['og:title', title],
    ['og:description', description],
    ['og:image', image],
    ['twitter:title', title],
    ['twitter:description', description],
    ['twitter:image', image],
  ]
  const tagged = values.reduce((page, [key, value]) => setMeta(page, key, value), html)
  return tagged.replace(/<title>[^<]*<\/title>/u, `<title>${escapeAttribute(title)}</title>`)
}
