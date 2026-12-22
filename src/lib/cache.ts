import { cacheHeaders, purgeCache } from '@netlify/cache'

const PANELS_TAG = 'panels'

/** A short life keeps the thread counter honest. A weave or a hide purges it sooner by tag. */
export const panelsCacheHeaders = (): Record<string, string> => ({
  ...cacheHeaders({ durable: true, ttl: 30, tags: [PANELS_TAG], vary: { query: ['before', 'limit'] } }),
  'Cache-Control': 'public, max-age=0, must-revalidate',
})

export const purgePanels = (): Promise<void> => purgeCache({ tags: [PANELS_TAG] })
