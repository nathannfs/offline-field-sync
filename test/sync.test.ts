import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { openStore } from '../server/db.ts'
import { FieldDb } from '../src/db.ts'
import { saveCollection, syncNow, type SyncApi } from '../src/sync.ts'

const input = { producerId: 'p-1', driverId: 'd-1', fruit: 'Laranja', boxes: 10, weightKg: 200, notes: '' }

// The real server app, called in memory. The flags simulate a phone in the field.
function fieldApi(app: ReturnType<typeof createApp>) {
  const net = { offline: false, loseNextPushResponse: false }
  const api: SyncApi = {
    async push(collections) {
      if (net.offline) throw new Error('offline')
      const res = await app.request('/api/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collections }),
      })
      if (net.loseNextPushResponse) {
        net.loseNextPushResponse = false
        throw new Error('connection dropped after the server saved')
      }
      return res.json()
    },
    async pull(since) {
      if (net.offline) throw new Error('offline')
      return (await app.request(`/api/sync/pull?since=${since}`)).json()
    },
  }
  return { api, net }
}

describe('phone sync', () => {
  let phone: FieldDb
  let app: ReturnType<typeof createApp>
  beforeEach(async () => {
    const store = openStore()
    store.seed()
    app = createApp(store)
    phone = new FieldDb(`phone-${crypto.randomUUID()}`)
  })

  it('saving without signal keeps the record pending on the phone', async () => {
    const { api, net } = fieldApi(app)
    net.offline = true
    await saveCollection(phone, input)
    await expect(syncNow(phone, api)).rejects.toThrow('offline')
    expect(await phone.collections.where('status').equals('pending').count()).toBe(1)
  })

  it('when signal returns, pending records go up and are marked as sent', async () => {
    const { api, net } = fieldApi(app)
    net.offline = true
    await saveCollection(phone, input)
    await saveCollection(phone, { ...input, fruit: 'Limão' })
    await syncNow(phone, api).catch(() => {})
    net.offline = false
    const r = await syncNow(phone, api)
    expect(r.pushed).toBe(2)
    expect(await phone.collections.where('status').equals('pending').count()).toBe(0)
  })

  it('if the response is lost after the server saved, the retry does not duplicate', async () => {
    const { api, net } = fieldApi(app)
    await saveCollection(phone, input)
    net.loseNextPushResponse = true
    await expect(syncNow(phone, api)).rejects.toThrow('connection dropped')
    expect(await phone.collections.where('status').equals('pending').count()).toBe(1)

    await syncNow(phone, api)
    const server = await (await app.request('/api/sync/pull?since=0')).json()
    expect(server.collections).toHaveLength(1)
    expect(await phone.collections.where('status').equals('pending').count()).toBe(0)
  })

  it('a second phone receives what the first one sent', async () => {
    const { api } = fieldApi(app)
    await saveCollection(phone, input)
    await syncNow(phone, api)
    const office = new FieldDb(`office-${crypto.randomUUID()}`)
    const r = await syncNow(office, api)
    expect(r.pulled).toBe(1)
    expect((await office.collections.toArray())[0]).toMatchObject({ fruit: 'Laranja', status: 'synced' })
  })
})
