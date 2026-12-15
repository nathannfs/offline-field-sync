import Dexie, { type EntityTable } from 'dexie'

export type SyncStatus = 'pending' | 'synced'

export interface LocalCollection {
  id: string
  producerId: string
  driverId: string
  fruit: string
  boxes: number
  weightKg: number
  notes: string
  collectedAt: string
  status: SyncStatus
  seq?: number
}

export interface Producer { id: string; name: string; city: string }
export interface Driver { id: string; name: string }
interface Meta { key: string; value: number }

// IndexedDB lives on the phone and survives closing the app, rebooting and
// days without signal. It is the app's real database; the server is the copy.
export class FieldDb extends Dexie {
  collections!: EntityTable<LocalCollection, 'id'>
  producers!: EntityTable<Producer, 'id'>
  drivers!: EntityTable<Driver, 'id'>
  meta!: EntityTable<Meta, 'key'>

  constructor(name = 'field-sync') {
    super(name)
    this.version(1).stores({
      collections: 'id, status, collectedAt',
      producers: 'id',
      drivers: 'id',
      meta: 'key',
    })
  }
}

export const db = new FieldDb()
