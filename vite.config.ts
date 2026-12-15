import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png'],
      manifest: {
        name: 'Coletas de campo',
        short_name: 'Coletas',
        description: 'Registro de coletas que funciona sem internet.',
        lang: 'pt-BR',
        display: 'standalone',
        theme_color: '#2f6b3a',
        background_color: '#f4f6f1',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      // The app shell is cached at install. API calls are never cached:
      // offline data lives in IndexedDB, not in the service worker.
      workbox: { navigateFallbackDenylist: [/^\/api\//] },
    }),
  ],
  server: { proxy: { '/api': 'http://localhost:8787' } },
})
