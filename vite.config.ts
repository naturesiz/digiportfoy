/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }
const build = process.env.GITHUB_SHA?.slice(0, 7)
const version = build ? pkg.version + ' · ' + build : pkg.version

// Uygulama yalnız kendi dosyalarını yükler; veri gidebilecek tek dış adres eşitleme sunucusudur.
const sync = process.env.VITE_SYNC_URL ? new URL(process.env.VITE_SYNC_URL).origin : ''
const connect = ["'self'", ...(sync ? [sync, sync.replace(/^http/, 'ws')] : [])].join(' ')
const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src " + connect + "; object-src 'none'; base-uri 'none'; form-action 'none'"

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    react(),
    VitePWA({
      // Yeni sürüm kullanıcı onaylayana kadar bekler. Veriler IndexedDB'dedir, güncelleme dokunmaz.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: './', name: 'Portföy', short_name: 'Portföy', description: 'Cihazında çalışan kişisel portföy defteri.',
        lang: 'tr', start_url: './', scope: './', display: 'standalone', orientation: 'any',
        background_color: '#F7F6F3', theme_color: '#F7F6F3', categories: ['finance'],
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], navigateFallback: 'index.html', cleanupOutdatedCaches: true,
        // Günlük kurlar sürümden bağımsız yenilenir; internet yoksa son okunan kullanılır.
        runtimeCaching: [{ urlPattern: /\/kur\.json$/, handler: 'NetworkFirst', options: { cacheName: 'kur', networkTimeoutSeconds: 5 } }] },
    }),
    {
      name: 'portfoy-csp',
      apply: 'build',
      transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
    },
    {
      name: 'portfoy-worker-version',
      apply: 'build',
      closeBundle: {
        order: 'post',
        sequential: true,
        handler(error) {
          if (error) return
          const { root, build } = this.environment.config
          const worker = resolve(root, build.outDir, 'sw.js')
          writeFileSync(worker, readFileSync(worker, 'utf8') + `
self.addEventListener('message', e => {
  if (e.data === 'PORTFOY_VERSION') e.ports[0]?.postMessage(${JSON.stringify(version)})
})
`)
        },
      },
    },
  ],
  test: { environment: 'jsdom', globals: true, setupFiles: ['./src/test/setup.ts'], css: false, include: ['src/**/*.test.{ts,tsx}'] },
})
