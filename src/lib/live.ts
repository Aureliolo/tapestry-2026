import { askModerator } from './moderate.ts'
import type { Deps } from './threads.ts'

const WEAVE_PATH = '/.netlify/functions/weave-job'

/** The real moderator, and a start that calls the background weave function on the same site. */
export const liveDeps = (origin: string): Deps => ({
  moderate: askModerator,
  now: new Date(),
  start: async (ticket) => {
    const response = await fetch(`${origin}${WEAVE_PATH}`, {
      method: 'POST',
      headers: { 'x-admin-key': process.env['TAPESTRY_ADMIN_KEY'] ?? '', 'content-type': 'application/json' },
      body: JSON.stringify({ ticket }),
    })
    if (!response.ok) {throw new Error(`The weave job answered ${String(response.status)}`)}
  },
})
