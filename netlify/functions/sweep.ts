import type { Config } from '@netlify/functions'
import { zurichDay } from '../../src/lib/day.ts'
import { sweep } from '../../src/lib/threads.ts'

/** The privacy line promises deletion within three days, so it cannot wait for a visitor to weave. */
export default async (): Promise<void> => {
  await sweep(zurichDay(new Date()))
}

export const config: Config = { schedule: '@daily' }
