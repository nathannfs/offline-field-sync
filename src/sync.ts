import type { FieldDb, LocalCollection } from './db.ts'

export interface SyncApi {
  push(collections: Omit<LocalCollection, 'status' | 'seq'>[]): Promise<{ accepted: string[] }>
  pull(since: number): Promise<{ collections: (Omit<LocalCollection, 'status'> & { seq: number })[]; cursor: number }>
}

export function httpApi(base = '/api'): SyncApi {
  const ok = async (r: Response) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return r.json()
  }
  return {
    push: (collections) =>
      fetch(`${base}/sync/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collections }),
      }).then(ok),
    pull: (since) => fetch(`${base}/sync/pull?since=${since}`).then(ok),
  }
}

export async function saveCollection(db: FieldDb, input: Omit<LocalCollection, 'id' | 'status' | 'collectedAt'>) {
  // The id is born here, on the phone, before any network call. That is what
  // makes a retry safe: the server sees the same id and ignores the copy.
  const record: LocalCollection = {
    ...input,
    id: crypto.randomUUID(),
    collectedAt: new Date().toISOString(),
    status: 'pending',
  }
  await db.collections.add(record)
  return record
}

let running: Promise<SyncResult> | null = null

export type SyncResult = { pushed: number; pulled: number }

// One sync at a time: the "online" event, the timer and the button can all fire
// together, and two pushes of the same batch would only waste bandwidth.
export function syncNow(db: FieldDb, api: SyncApi): Promise<SyncResult> {
  running ??= runSync(db, api).finally(() => (running = null))
  return running
}

async function runSync(db: FieldDb, api: SyncApi): Promise<SyncResult> {
  const pending = await db.collections.where('status').equals('pending').toArray()
  let pushed = 0
  if (pending.length) {
    const { accepted } = await api.push(pending.map(({ status, seq, ...c }) => c))
    await db.collections.where('id').anyOf(accepted).modify({ status: 'synced' })
    pushed = accepted.length
  }

  // Pull what other drivers sent, so the office tablet and every phone see the
  // same history. The cursor is the server's seq, not a clock: phone clocks lie.
  const since = (await db.meta.get('cursor'))?.value ?? 0
  const { collections, cursor } = await api.pull(since)
  await db.transaction('rw', db.collections, db.meta, async () => {
    await db.collections.bulkPut(collections.map((c) => ({ ...c, status: 'synced' as const })))
    await db.meta.put({ key: 'cursor', value: cursor })
  })
  return { pushed, pulled: collections.length }
}
