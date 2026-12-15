import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { createApp } from './app.ts'
import { openStore } from './db.ts'

const store = openStore(process.env.DB_PATH ?? 'data.db')
store.seed()

const root = new Hono()
root.route('/', createApp(store))

// In production the same process serves the built PWA, so there is one thing to deploy.
if (process.env.NODE_ENV === 'production') {
  root.use('/*', serveStatic({ root: './dist' }))
  root.get('*', serveStatic({ path: './dist/index.html' }))
}

const port = Number(process.env.PORT ?? 8787)
serve({ fetch: root.fetch, port }, () => console.log(`API on http://localhost:${port}`))
