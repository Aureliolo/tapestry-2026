import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@netlify/edge-functions'
import share from '../netlify/edge-functions/share.ts'
import { defaultShareMeta, panelSeqFromPath, shareMeta } from '../src/web/share.ts'

const page = `<title>The 2026 Tapestry</title>
<meta property="og:title" content="The 2026 Tapestry" />
<meta property="og:description" content="old" />
<meta property="og:image" content="/share.webp" />
<meta name="twitter:title" content="The 2026 Tapestry" />
<meta name="twitter:description" content="old" />
<meta name="twitter:image" content="/share.webp" />`

describe('share links', () => {
  it('reads the panel number from /p/<seq>', () => {
    expect(panelSeqFromPath('/p/42')).toBe(42)
    expect(panelSeqFromPath('/p/42/')).toBe(42)
    expect(panelSeqFromPath('/p/0')).toBeNull()
    expect(panelSeqFromPath('/p/abc')).toBeNull()
    expect(panelSeqFromPath('/')).toBeNull()
  })

  it('gives the home page an absolute share image from the request origin', () => {
    const html = defaultShareMeta(page, 'https://example.test')
    expect(html).toContain('<meta property="og:image" content="https://example.test/share.webp" />')
    expect(html).toContain('<meta name="twitter:image" content="https://example.test/share.webp" />')
  })

  it('gives the panel tile as the Open Graph and Twitter image', () => {
    const html = shareMeta(page, { seq: 9, caption: 'Said "yes" <twice>', image: '/img/9.webp' }, 'https://example.test')
    expect(html).toContain('<meta property="og:image" content="https://example.test/img/9.webp" />')
    expect(html).toContain('<meta name="twitter:image" content="https://example.test/img/9.webp" />')
    expect(html).toContain('<title>Panel 9 of the 2026 Tapestry</title>')
    expect(html).toContain('Said &quot;yes&quot; &lt;twice&gt;')
    expect(html).not.toContain('/share.webp')
  })
})

describe('the share edge function', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const ask = async (path: string): Promise<number> => {
    vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ panels: [{ seq: 10, caption: 'HERE A BAKER RISES', image: '/img/10.webp' }] })))
    const context = { next: () => Promise.resolve(new Response(page, { status: 200 })) } as unknown as Context
    return (await share(new Request(`https://example.test${path}`), context)).status
  }

  it('answers 404 for a panel that is not on the cloth and for an address that is no panel', async () => {
    expect(await ask('/p/9999')).toBe(404)
    expect(await ask('/p/abc')).toBe(404)
  })

  it('answers 200 for a panel on the cloth and for the home page', async () => {
    expect(await ask('/p/10')).toBe(200)
    expect(await ask('/')).toBe(200)
  })
})
