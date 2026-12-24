// TCMB döviz satış kurunu (ay ortalaması ve ay sonu) ve TÜFE aylık değişimini yeniler: node scripts/update-tcmb.mjs
// Günlük kurlar public/kur.json dosyasına yazılır; uygulama bunu açılışta okur, yeni sürüm gerekmez.
// Yalnız eksik ve bitmiş aylar istenir; değer inandırıcı değilse dosyaya dokunulmaz.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const FIRST = '2020-01'
const file = new URL('../src/data/tcmb.json', import.meta.url)
const known = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { usdTry: {}, tufe: {} }
const pad = n => String(n).padStart(2, '0')
const get = async url => {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) })
      if (response.ok || response.status === 404) return response
      throw new Error('TCMB yanıtı: ' + response.status)
    } catch (e) { if (attempt === 3) throw e }
  }
}

/** Bülten yayınlanmayan (tatil) günde null. */
async function daily(year, month, day) {
  const response = await get(`https://www.tcmb.gov.tr/kurlar/${year}${pad(month)}/${pad(day)}${pad(month)}${year}.xml`)
  if (response.status === 404) return null
  const usd = (await response.text()).match(/CurrencyCode="USD">[\s\S]*?<ForexSelling>([\d.]+)</)
  if (!usd) throw new Error(`${year}-${pad(month)}-${pad(day)} bülteninde dolar satış kuru yok`)
  return Number(usd[1])
}

const now = new Date()
const current = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}`
const dailyFile = new URL('../public/kur.json', import.meta.url)
/** Yayınlanmış her iş günü; yalnız son bilinenden sonraki günler istenir. */
const days = existsSync(dailyFile) ? JSON.parse(readFileSync(dailyFile, 'utf8')) : {}
const wanted = []
for (let t = Date.parse(Object.keys(days).at(-1) ?? '2019-12-31') + 864e5; t <= now.getTime(); t += 864e5) {
  if (new Date(t).getUTCDay() % 6 !== 0) wanted.push(new Date(t).toISOString().slice(0, 10))
}
for (let i = 0; i < wanted.length; i += 25) {
  const part = wanted.slice(i, i + 25)
  const rates = await Promise.all(part.map(d => daily(...d.split('-').map(Number))))
  part.forEach((d, j) => { if (rates[j] !== null) days[d] = rates[j] })
}
let last = null
for (const [day, rate] of Object.entries(days)) {
  if (!(rate > 0) || last && Math.abs(rate / last - 1) > 0.3) throw new Error('İnandırıcı olmayan kur: ' + day)
  last = rate
}

const usdTry = { ...known.usdTry }
for (let y = 2020, m = 1; `${y}-${pad(m)}` < current; m === 12 ? (y++, m = 1) : m++) {
  const key = `${y}-${pad(m)}`
  if (usdTry[key]) continue
  const rates = Object.keys(days).filter(d => d.startsWith(key)).map(d => days[d])
  if (rates.length < 10) throw new Error(`${key} için yalnız ${rates.length} kur bulundu`)
  usdTry[key] = { average: Number((rates.reduce((a, b) => a + b, 0) / rates.length).toFixed(6)), end: rates.at(-1) }
}
let previous = null
for (const key of Object.keys(usdTry).sort()) {
  const { average, end } = usdTry[key]
  if (!(average > 0) || Math.abs(end / average - 1) > 0.6 || previous && Math.abs(average / previous - 1) > 0.6) throw new Error('İnandırıcı olmayan kur: ' + key)
  previous = average
}

writeFileSync(dailyFile, JSON.stringify(days) + '\n')

const page = (await (await get('https://www.tcmb.gov.tr/wps/wcm/connect/tr/tcmb+tr/main+menu/istatistikler/enflasyon+verileri/tuketici+fiyatlari')).text())
  .replace(/<[^>]+>/g, ' ')
const tufe = {}
for (const [, month, year, , change] of page.matchAll(/(\d{2})-(\d{4})\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)/g)) {
  const key = `${year}-${month}`
  if (key < FIRST) continue
  if (Math.abs(Number(change)) > 25) throw new Error('İnandırıcı olmayan enflasyon: ' + key)
  tufe[key] = Number(change)
}
for (const [key, change] of Object.entries(known.tufe)) if (tufe[key] !== change) throw new Error(`${key} TÜFE değişmiş: ${change} yerine ${tufe[key]}`)

const sorted = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a < b ? -1 : 1))
writeFileSync(file, JSON.stringify({
  source: 'TCMB: günlük döviz satış kuru bültenleri ve TÜFE aylık % değişim tablosu', usdTry: sorted(usdTry), tufe: sorted(tufe),
}, null, 1) + '\n')
console.log(`Son kur: ${Object.keys(sorted(usdTry)).at(-1)}, son TÜFE: ${Object.keys(sorted(tufe)).at(-1)}`)
