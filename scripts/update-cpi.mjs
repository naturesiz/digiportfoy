// ABD tüketici fiyat endeksini (CPI-U, CUUR0000SA0) FRED'den yeniler: node scripts/update-cpi.mjs
// Yayınlanmamış ay dosyada yer almaz. Bilinen bir ay değişmişse ya da yeni değer inandırıcı değilse dosyaya dokunulmaz.
import { readFileSync, writeFileSync } from 'node:fs'

const file = new URL('../src/data/cpi.json', import.meta.url)
const known = JSON.parse(readFileSync(file, 'utf8'))
const response = await fetch('https://fred.stlouisfed.org/graph/fredgraph.csv?id=CPIAUCNS&cosd=2015-01-01', { headers: { 'User-Agent': 'data-updater/1.0' }, signal: AbortSignal.timeout(60_000) })
if (!response.ok) throw new Error('FRED yanıtı: ' + response.status)

const months = {}
let previous = null
for (const line of (await response.text()).trim().split('\n').slice(1)) {
  const [date, raw] = line.trim().split(',')
  if (!/^\d{4}-\d{2}-01$/.test(date)) throw new Error('Beklenmeyen satır: ' + line)
  if (!raw || raw === '.') continue
  const value = Number(raw)
  if (!(value > 0) || previous && Math.abs(value / previous - 1) > 0.05) throw new Error('İnandırıcı olmayan değer: ' + line)
  months[date.slice(0, 7)] = previous = value
}
for (const [month, value] of Object.entries(known.months)) {
  if (months[month] !== value) throw new Error(`${month} değişmiş: ${value} yerine ${months[month]}`)
}
writeFileSync(file, JSON.stringify({ ...known, months }, null, 1) + '\n')
console.log('Son ay: ' + Object.keys(months).at(-1))
