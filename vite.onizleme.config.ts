import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

const icon = 'data:image/svg+xml;base64,' + readFileSync(new URL('./public/favicon.svg', import.meta.url)).toString('base64')

/** Betiği ve stilleri sayfanın içine yazar: önizleme tek dosyadır. */
const singleFile: Plugin = {
  name: 'portfoy-tek-dosya',
  enforce: 'post',
  generateBundle: { order: 'post', handler(_, bundle) {
    const html = bundle['index.html']
    if (html?.type !== 'asset') return
    let page = String(html.source).replace(/<script type="module"[^>]*><\/script>|<link rel="(?:stylesheet|modulepreload)"[^>]*>/g, '')
    let styles = '', script = ''
    for (const [name, file] of Object.entries(bundle)) {
      if (file.type === 'chunk') script += file.code
      else if (name.endsWith('.css')) styles += file.source
      else continue
      delete bundle[name]
    }
    page = page.replace('</head>', () => `<style>${styles}</style></head>`)
      .replace('</body>', () => `<script type="module">${script.replace(/__VITE_PRELOAD__\w*/g, 'void 0').replaceAll('./favicon.svg', icon).replaceAll('</script', '<\\/script')}</script></body>`)
    html.source = page
  } },
}

export default defineConfig({
  root: 'onizleme',
  mode: 'onizleme',
  publicDir: false,
  define: { __APP_VERSION__: JSON.stringify('Önizleme') },
  plugins: [react(), singleFile],
  build: { outDir: '../dist-onizleme', emptyOutDir: true, assetsInlineLimit: 10_000_000, rollupOptions: { output: { codeSplitting: false } } },
})
