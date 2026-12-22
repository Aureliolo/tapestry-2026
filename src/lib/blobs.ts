import { getStore } from '@netlify/blobs'

/** The loom's files: raw pictures kept until their tile is sealed, and the tiles themselves. */
export interface Store {
  get: (key: string) => Promise<Buffer | null>
  set: (key: string, data: Buffer) => Promise<void>
}

export const rawKey = (ticket: string): string => `raw/${ticket}`
/** Revision 0 is the tile as first woven. A rebuilt tile gets a new revision, so its URL is new and the old immutable one still works. */
export const tileKey = (seq: number, rev = 0): string => (rev === 0 ? `tiles/${String(seq)}` : `tiles/${String(seq)}-${String(rev)}`)
export const tilePath = (seq: number, rev = 0): string => (rev === 0 ? `/img/${String(seq)}.webp` : `/img/${String(seq)}.${String(rev)}.webp`)

export function blobStore(): Store {
  const store = getStore('tapestry')
  return {
    get: async (key) => {
      // The typings omit null, but a missing key does give null.
      const data = (await store.get(key, { type: 'arrayBuffer' })) as ArrayBuffer | null
      return data === null ? null : Buffer.from(data)
    },
    set: async (key, data) => {
      await store.set(key, new Uint8Array(data).buffer)
    },
  }
}
