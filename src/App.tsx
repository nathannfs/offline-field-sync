import { useEffect, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { db } from './db.ts'
import { httpApi, saveCollection, syncNow } from './sync.ts'

const api = httpApi()

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}

async function loadCatalog() {
  const [producers, drivers] = await Promise.all([
    fetch('/api/producers').then((r) => r.json()),
    fetch('/api/drivers').then((r) => r.json()),
  ])
  await db.producers.bulkPut(producers)
  await db.drivers.bulkPut(drivers)
}

export function App() {
  const online = useOnline()
  const [syncing, setSyncing] = useState(false)
  const [message, setMessage] = useState('')
  const { offlineReady: [offlineReady] } = useRegisterSW()

  const producers = useLiveQuery(() => db.producers.orderBy('id').toArray(), [], [])
  const drivers = useLiveQuery(() => db.drivers.orderBy('id').toArray(), [], [])
  const collections = useLiveQuery(() => db.collections.orderBy('collectedAt').reverse().limit(50).toArray(), [], [])
  const pendingCount = collections.filter((c) => c.status === 'pending').length

  async function sync() {
    if (!navigator.onLine) return
    setSyncing(true)
    try {
      const r = await syncNow(db, api)
      if (r.pushed || r.pulled) setMessage(`Enviadas ${r.pushed}, recebidas ${r.pulled}.`)
    } catch {
      setMessage('Sem conexão com o servidor. As coletas continuam salvas no celular.')
    } finally {
      setSyncing(false)
    }
  }

  useEffect(() => {
    if (online) loadCatalog().catch(() => {}).then(sync)
    const t = setInterval(sync, 30_000)
    return () => clearInterval(t)
  }, [online])

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    // React clears e.currentTarget once the handler awaits, so keep the form first.
    const form = e.currentTarget
    const f = new FormData(form)
    await saveCollection(db, {
      producerId: String(f.get('producerId')),
      driverId: String(f.get('driverId')),
      fruit: String(f.get('fruit')),
      boxes: Number(f.get('boxes')),
      weightKg: Number(String(f.get('weightKg')).replace(',', '.')),
      notes: String(f.get('notes') ?? ''),
    })
    form.reset()
    setMessage(online ? 'Coleta salva.' : 'Coleta salva no celular. Vai subir quando o sinal voltar.')
    sync()
  }

  const producerName = (id: string) => producers.find((p) => p.id === id)?.name ?? id

  return (
    <main>
      <header>
        <h1>Coletas</h1>
        <span className={online ? 'badge on' : 'badge off'}>{online ? 'Online' : 'Sem sinal'}</span>
      </header>

      {offlineReady && <p className="hint">App pronto para funcionar sem internet.</p>}

      <form onSubmit={onSubmit}>
        <label>Motorista
          <select name="driverId" required>{drivers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        </label>
        <label>Produtor
          <select name="producerId" required>{producers.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.city})</option>)}</select>
        </label>
        <label>Fruta<input name="fruit" required defaultValue="Laranja" /></label>
        <div className="row">
          <label>Caixas<input name="boxes" type="number" min="0" inputMode="numeric" required /></label>
          <label>Peso (kg)<input name="weightKg" inputMode="decimal" required /></label>
        </div>
        <label>Observações<textarea name="notes" rows={2} /></label>
        <button type="submit">Salvar coleta</button>
      </form>

      <section className="status">
        <span>{pendingCount ? `${pendingCount} aguardando envio` : 'Tudo enviado'}</span>
        <button type="button" onClick={sync} disabled={!online || syncing}>{syncing ? 'Enviando...' : 'Sincronizar'}</button>
      </section>
      {message && <p className="hint">{message}</p>}

      <ul>
        {collections.map((c) => (
          <li key={c.id}>
            <div>
              <strong>{producerName(c.producerId)}</strong>
              <small>{new Date(c.collectedAt).toLocaleString('pt-BR')} · {c.fruit} · {c.boxes} cx · {c.weightKg.toLocaleString('pt-BR')} kg</small>
            </div>
            <span className={c.status === 'pending' ? 'badge off' : 'badge on'}>{c.status === 'pending' ? 'Pendente' : 'Enviada'}</span>
          </li>
        ))}
      </ul>

      <footer><a href="/api/export.csv">Baixar planilha (Excel)</a></footer>
    </main>
  )
}
