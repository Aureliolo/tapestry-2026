import { getDatabase } from '@netlify/database'

export type Sql = ReturnType<typeof getDatabase>['sql']
export type Query = <Row>(text: string, params?: unknown[]) => Promise<Row[]>

interface Client {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
  release: () => void
}

interface Pool {
  connect: () => Promise<Client>
}

const LOCK = 2026

let database: ReturnType<typeof getDatabase> | undefined

export const getSql = (): Sql => (database ??= getDatabase()).sql

/** Runs `work` in a transaction that holds the loom lock, so seats, caps and sequence numbers are handed out one at a time. */
export async function locked<T>(work: (query: Query) => Promise<T>): Promise<T> {
  const pool = (database ??= getDatabase()).pool as unknown as Pool
  const client = await pool.connect()
  try {
    await client.query('begin')
    await client.query('select pg_advisory_xact_lock($1)', [LOCK])
    const result = await work(async <Row>(text: string, params?: unknown[]) => (await client.query(text, params)).rows as Row[])
    await client.query('commit')
    return result
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}
