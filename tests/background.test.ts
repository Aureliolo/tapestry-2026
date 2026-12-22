import { describe, expect, it, vi } from 'vitest'
import { config } from '../netlify/functions/weave-job.ts'
import { liveDeps } from '../src/lib/live.ts'

describe('background weave', () => {
  it('is called by its function name, since a background function cannot have a custom path', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', (url: string) => {
      calls.push(url)
      return Promise.resolve(new Response(null, { status: 202 }))
    })
    await liveDeps('https://site.test').start('t1')
    vi.unstubAllGlobals()
    expect(calls).toEqual(['https://site.test/.netlify/functions/weave-job'])
    expect(config).toEqual({ background: true })
  })
})
