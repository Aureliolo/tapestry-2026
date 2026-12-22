import { NetlifyDB } from '@netlify/database-dev'

const MIGRATIONS = new URL('../netlify/database/migrations', import.meta.url).pathname.replace(/^\/(?<drive>\w:)/, '$<drive>')

const pools: { pool: { end: () => Promise<void> } }[] = []

/** For vi.mock('@netlify/database'): remembers every pool so stopEmulator can close them. */
export const trackPools = <T extends { getDatabase: (options?: never) => { pool: { end: () => Promise<void> } } }>(real: T): T => ({
  ...real,
  getDatabase: (options?: never) => {
    const database = real.getDatabase(options)
    pools.push(database)
    return database
  },
})

/** A migrated in-memory database, reachable from getDatabase() through NETLIFY_DB_URL. */
export async function startEmulator(): Promise<NetlifyDB> {
  const db = new NetlifyDB({ logger: () => undefined })
  process.env['NETLIFY_DB_URL'] = await db.start()
  await db.applyMigrations(MIGRATIONS)
  return db
}

export async function stopEmulator(db: NetlifyDB): Promise<void> {
  await Promise.all(pools.map((database) => database.pool.end()))
  await db.stop()
}
