import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { openStore } from '../server/db.ts'

const collection = (over: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  producerId: 'p-1',
  driverId: 'd-1',
  fruit: 'Laranja',
  boxes: 40,
  weightKg: 812.5,
  notes: '',
  collectedAt: '2026-12-15T09:30:00.000Z',
  ...over,
})

const post = (app: ReturnType<typeof createApp>, body: unknown) =>
  app.request('/api/sync/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

describe('sync API', () => {
  let app: ReturnType<typeof createApp>
  beforeEach(() => {
    const store = openStore()
    store.seed()
    app = createApp(store)
  })

  it('stores a batch and returns every id as accepted', async () => {
    const batch = [collection(), collection()]
    const res = await post(app, { collections: batch })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ accepted: batch.map((c) => c.id), inserted: 2, duplicates: 0 })
  })

  it('sending the same batch twice does not duplicate anything', async () => {
    const batch = [collection(), collection()]
    await post(app, { collections: batch })
    const second = await (await post(app, { collections: batch })).json()
    expect(second).toMatchObject({ inserted: 0, duplicates: 2 })
    const pulled = await (await app.request('/api/sync/pull?since=0')).json()
    expect(pulled.collections).toHaveLength(2)
  })

  it('pull returns only what came after the cursor', async () => {
    await post(app, { collections: [collection(), collection()] })
    const first = await (await app.request('/api/sync/pull?since=0')).json()
    await post(app, { collections: [collection({ fruit: 'Limão' })] })
    const next = await (await app.request(`/api/sync/pull?since=${first.cursor}`)).json()
    expect(next.collections.map((c: { fruit: string }) => c.fruit)).toEqual(['Limão'])
  })

  it('a bad record rejects the whole batch', async () => {
    const res = await post(app, { collections: [collection(), collection({ boxes: -1 })] })
    expect(res.status).toBe(400)
    const pulled = await (await app.request('/api/sync/pull?since=0')).json()
    expect(pulled.collections).toHaveLength(0)
  })

  it('exports a CSV that Brazilian Excel opens correctly', async () => {
    await post(app, { collections: [collection({ notes: 'portão; fundos' })] })
    const res = await app.request('/api/export.csv')
    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]) // UTF-8 BOM
    const text = new TextDecoder().decode(bytes)
    expect(text).toContain('Sítio Boa Vista;Pontal;Laranja;40;812,5;"portão; fundos"')
  })
})
