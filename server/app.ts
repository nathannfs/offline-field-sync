import { Hono } from 'hono'
import type { Store } from './db.ts'
import { pushSchema } from './schema.ts'
import { toExcelCsv } from './csv.ts'

export function createApp(store: Store) {
  const app = new Hono().basePath('/api')

  app.get('/health', (c) => c.json({ ok: true }))
  app.get('/producers', (c) => c.json(store.producers()))
  app.get('/drivers', (c) => c.json(store.drivers()))

  // Phones send whatever is still pending. Sending the same record twice is safe:
  // the second insert hits ON CONFLICT DO NOTHING. Every id in the batch comes back
  // as accepted, duplicates included, so a phone that lost the first response can
  // still mark its records as synced.
  app.post('/sync/push', async (c) => {
    const parsed = pushSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'invalid_payload', issues: parsed.error.issues }, 400)
    const { collections } = parsed.data
    const result = store.pushCollections(collections)
    return c.json({ accepted: collections.map((x) => x.id), ...result })
  })

  app.get('/sync/pull', (c) => {
    const since = Number(c.req.query('since') ?? 0)
    if (!Number.isInteger(since) || since < 0) return c.json({ error: 'invalid_cursor' }, 400)
    return c.json(store.pullSince(since))
  })

  app.get('/export.csv', (c) => {
    // Excel shows the date as the office reads it, in Brasília time.
    const rows = store.exportRows().map((r) => ({
      ...r,
      collected_at: new Date(String(r.collected_at)).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }).replace(',', ''),
    }))
    const csv = toExcelCsv(rows, {
      collected_at: 'Data da coleta',
      driver: 'Motorista',
      producer: 'Produtor',
      city: 'Cidade',
      fruit: 'Fruta',
      boxes: 'Caixas',
      weight_kg: 'Peso (kg)',
      notes: 'Observações',
      id: 'ID',
    })
    c.header('Content-Type', 'text/csv; charset=utf-8')
    c.header('Content-Disposition', 'attachment; filename="coletas.csv"')
    return c.body(csv)
  })

  return app
}
