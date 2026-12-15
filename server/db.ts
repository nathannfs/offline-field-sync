import { DatabaseSync } from 'node:sqlite'
import type { Collection, StoredCollection } from './schema.ts'

export type Store = ReturnType<typeof openStore>

export function openStore(path = ':memory:') {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS producers (id TEXT PRIMARY KEY, name TEXT NOT NULL, city TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS drivers   (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    -- seq is the server's own order of arrival. It is the cursor phones use to pull
    -- what they have not seen yet. id is the phone's UUID and the idempotency key.
    CREATE TABLE IF NOT EXISTS collections (
      seq          INTEGER PRIMARY KEY AUTOINCREMENT,
      id           TEXT NOT NULL UNIQUE,
      producer_id  TEXT NOT NULL REFERENCES producers(id),
      driver_id    TEXT NOT NULL REFERENCES drivers(id),
      fruit        TEXT NOT NULL,
      boxes        INTEGER NOT NULL,
      weight_kg    REAL NOT NULL,
      notes        TEXT NOT NULL DEFAULT '',
      collected_at TEXT NOT NULL,
      received_at  TEXT NOT NULL
    );
  `)

  const insert = db.prepare(`
    INSERT INTO collections (id, producer_id, driver_id, fruit, boxes, weight_kg, notes, collected_at, received_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO NOTHING
  `)

  const toCollection = (r: Record<string, unknown>): StoredCollection => ({
    seq: Number(r.seq),
    id: String(r.id),
    producerId: String(r.producer_id),
    driverId: String(r.driver_id),
    fruit: String(r.fruit),
    boxes: Number(r.boxes),
    weightKg: Number(r.weight_kg),
    notes: String(r.notes),
    collectedAt: String(r.collected_at),
    receivedAt: String(r.received_at),
  })

  return {
    seed() {
      const p = db.prepare('INSERT OR IGNORE INTO producers (id, name, city) VALUES (?, ?, ?)')
      p.run('p-1', 'Sítio Boa Vista', 'Pontal')
      p.run('p-2', 'Fazenda Santa Rita', 'Sertãozinho')
      p.run('p-3', 'Chácara Três Irmãos', 'Barrinha')
      const d = db.prepare('INSERT OR IGNORE INTO drivers (id, name) VALUES (?, ?)')
      d.run('d-1', 'Carlos')
      d.run('d-2', 'Marta')
    },

    producers: () => db.prepare('SELECT id, name, city FROM producers ORDER BY name').all(),
    drivers: () => db.prepare('SELECT id, name FROM drivers ORDER BY name').all(),

    // All or nothing: a batch either lands whole or not at all, so the phone never
    // has to guess which half of a failed request made it.
    pushCollections(items: Collection[], now = new Date().toISOString()) {
      let inserted = 0
      db.exec('BEGIN')
      try {
        for (const c of items) {
          const r = insert.run(c.id, c.producerId, c.driverId, c.fruit, c.boxes, c.weightKg, c.notes, c.collectedAt, now)
          inserted += Number(r.changes)
        }
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
      return { inserted, duplicates: items.length - inserted }
    },

    pullSince(cursor: number, limit = 500) {
      const rows = db
        .prepare('SELECT * FROM collections WHERE seq > ? ORDER BY seq LIMIT ?')
        .all(cursor, limit) as Record<string, unknown>[]
      const collections = rows.map(toCollection)
      return { collections, cursor: collections.at(-1)?.seq ?? cursor }
    },

    exportRows() {
      return db
        .prepare(`
          SELECT c.collected_at, d.name AS driver, p.name AS producer, p.city, c.fruit, c.boxes, c.weight_kg, c.notes, c.id
          FROM collections c
          JOIN producers p ON p.id = c.producer_id
          JOIN drivers d ON d.id = c.driver_id
          ORDER BY c.collected_at
        `)
        .all() as Record<string, string | number>[]
    },
  }
}
