// Excel bütçe dosyasını uygulamanın kendi okuyucusuyla JSON'a çevirir: node scripts/read-budget.mjs <dosya.xlsx> <YYYY-AA-GG> <çıktı.json>
// Çıktı kişisel veridir; depoya konmaz.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'

const [, , file, day, out] = process.argv
if (!file || !/^\d{4}-\d{2}-\d{2}$/.test(day ?? '') || !out) throw new Error('Dosya, gün ve çıktı yolu gerekli.')
globalThis.DOMParser = new JSDOM().window.DOMParser
const server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' })
try {
  const { readXlsx } = await server.ssrLoadModule('/src/engine/xlsx.ts'), { readBudgetSheets } = await server.ssrLoadModule('/src/engine/budget.ts')
  const bytes = readFileSync(file), b = readBudgetSheets(await readXlsx(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), day)
  writeFileSync(out, JSON.stringify({ budgetItems: b.budgetItems, budgetMonths: b.budgetMonths, budgetEntries: b.budgetEntries }))
  console.log(`bütçe: ${b.budgetItems.length} kalem, ${b.budgetMonths.length} aylık plan, ${b.budgetEntries.length} kayıt, ${b.first} – ${b.last}; tutarsız ${b.skipped} satır, alınmayan aylar ${b.dropped.join(', ') || 'yok'}`)
} finally { await server.close() }
