// Nasdaq Composite'in ay sonundan ay sonuna % değişimini FRED'den (NASDAQCOM) yeniler: node scripts/update-nasdaq.mjs
import { writeFileSync } from 'node:fs'

const response = await fetch('https://fred.stlouisfed.org/graph/fredgraph.csv?id=NASDAQCOM&cosd=2019-12-01', { headers: { 'User-Agent': 'data-updater/1.0' }, signal: AbortSignal.timeout(60_000) })
if (!response.ok) throw new Error('FRED yanıtı: ' + response.status)
const closes = new Map()
for (const line of (await response.text()).trim().split('\n').slice(1)) {
  const [date, raw] = line.trim().split(',')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Beklenmeyen satır: ' + line)
  if (raw && raw !== '.') closes.set(date.slice(0, 7), Number(raw))
}
closes.delete(new Date().toISOString().slice(0, 7))
const list = [...closes], months = {}
for (let i = 1; i < list.length; i++) {
  const change = Number(((list[i][1] / list[i - 1][1] - 1) * 100).toFixed(2))
  if (!(Math.abs(change) < 40)) throw new Error('İnandırıcı olmayan değer: ' + list[i][0])
  months[list[i][0]] = change
}
if (Object.keys(months).length < 80) throw new Error('Veri eksik geldi')
writeFileSync(new URL('../src/data/nasdaq.json', import.meta.url), JSON.stringify({ source: 'FRED, NASDAQCOM; ay sonu kapanışlarının % değişimi', months }, null, 1) + '\n')
console.log('Son ay: ' + Object.keys(months).at(-1))
