// Altın, S&P 500, euro ve 1993'ten beri kur, fiyat endeksleri ve ev fiyatlarını yeniler: node scripts/update-market.mjs
// Bitmemiş ay alınmaz. Bir kaynak eksik ya da inandırıcı olmayan değer verirse dosyaya dokunulmaz.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const FIRST = '1993-01', file = new URL('../src/data/market.json', import.meta.url)
const known = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
const current = new Date().toISOString().slice(0, 7)
const get = async url => {
  const response = await fetch(url, { headers: { 'User-Agent': 'data-updater/1.0' }, signal: AbortSignal.timeout(60_000) })
  if (!response.ok) throw new Error(`${new URL(url).host} yanıtı: ${response.status}`)
  return response
}
/** Tarih ve sayıdan oluşan satırlar; boş günler atlanır. */
const rows = async (url, date, first = FIRST) => (await (await get(url)).text()).trim().split('\n').slice(1).flatMap(line => {
  const [day, raw] = line.trim().split(',')
  if (!date.test(day)) throw new Error('Beklenmeyen satır: ' + line)
  const value = Number(raw)
  return !raw || raw === '.' || day.slice(0, 7) < first || day.slice(0, 7) >= current ? [] : [[day, value]]
})
const fred = (id, first) => rows(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`, /^\d{4}-\d{2}-\d{2}$/, first)
/** Ay atlanamaz; arka arkaya iki ayın farkı `limit`i geçemez. */
function check(name, months, limit, least) {
  const keys = Object.keys(months).sort()
  if (keys.length < least) throw new Error(name + ' eksik geldi')
  keys.forEach((m, i) => { if (!(months[m] > 0) || i && Math.abs(months[m] / months[keys[i - 1]] - 1) > limit) throw new Error(`${name}, inandırıcı olmayan değer: ${m}`) })
  return Object.fromEntries(keys.map(k => [k, months[k]]))
}
const byMonth = (list, digits) => Object.fromEntries(list.map(([day, v]) => [day.slice(0, 7), Number(v.toFixed(digits))]))
/** Çeyrek, son ayıyla yazılır. */
const quarters = list => Object.fromEntries(list.map(([day, v]) => [day.slice(0, 5) + String(Number(day.slice(5, 7)) + 2).padStart(2, '0'), Number(v.toFixed(3))]))

const [goldRows, spRows, euroRows, rateRows, usRows, trRows, balance, trHomes, trHomesReal, usHomes, bitcoin] = await Promise.all([
  rows('https://raw.githubusercontent.com/datasets/gold-prices/main/data/monthly.csv', /^\d{4}-\d{2}$/), fred('SP500'), fred('DEXUSEU'), fred('CCUSMA02TRM618N'), fred('CPIAUCNS', '1913-01'), fred('TURCPIALLMINMEI'),
  get('https://api.worldbank.org/v2/country/TUR/indicator/BN.CAB.XOKA.GD.ZS?format=json&per_page=100&date=1993:2100').then(r => r.json())
    .then(body => Object.fromEntries(body[1].filter(r => r.value !== null).map(r => [r.date, Number(r.value.toFixed(1))]).sort()))
    // Yılda bir değişir; Dünya Bankası yanıt vermezse eldeki yıllar kalır.
    .catch(e => { if (!known.currentAccount) throw e; console.warn('Cari denge alınamadı: ' + e.message); return known.currentAccount }),
  fred('QTRN628BIS'), fred('QTRR628BIS'), fred('QUSN628BIS'),
  // Bitmemiş ayın günü de geçerlidir; gelmezse eski fiyat günüyle birlikte kalır.
  get('https://fred.stlouisfed.org/graph/fredgraph.csv?id=CBBTCUSD').then(r => r.text()).then(text => {
    const [date, usd] = text.trim().split('\n').slice(1).map(l => l.trim().split(',')).findLast(([, v]) => Number(v) > 0)
    return { date, usd: Number(usd) }
  }).catch(e => { if (!known.bitcoin) throw e; console.warn('Bitcoin alınamadı: ' + e.message); return known.bitcoin }),
])
// FRED yalnız son on yılın S&P 500 değerlerini verir; eskiler dosyada kalır.
const sp500 = check('S&P 500', { ...known.sp500, ...byMonth(spRows, 2) }, 0.4, 100)
// 2020'den sonrası TCMB'den, 2015'ten sonraki ABD endeksi cpi.json'dan okunur.
const until = (list, end) => list.filter(([day]) => day.slice(0, 7) <= end)
const data = {
  source: 'Altın: Dünya Bankası aylık ortalama, ons/dolar (datasets/gold-prices). S&P 500, EUR/USD, eski USD/TL ve fiyat endeksleri: FRED. Ev fiyatları: BIS (FRED). Bitcoin: Coinbase (FRED). Cari denge, GSYH %: Dünya Bankası',
  gold: check('Altın', byMonth(goldRows, 2), 0.4, 390), sp500, eurUsd: check('Euro', byMonth(euroRows, 4), 0.2, 270),
  usdTry: check('USD/TL', byMonth(until(rateRows, '2019-12'), 7), 0.7, 324),
  usCpi: check('ABD endeksi', byMonth(until(usRows, '2015-01'), 3), 0.07, 1225), trCpi: check('Türkiye endeksi', byMonth(until(trRows, '2019-12'), 7), 0.3, 324),
  homes: {
    turkey: check('Türkiye ev fiyatları', quarters(trHomes), 0.4, 60), turkeyReal: check('Türkiye reel ev fiyatları', quarters(trHomesReal), 0.3, 60), america: check('ABD ev fiyatları', quarters(usHomes), 0.1, 130),
  },
  currentAccount: balance, bitcoin,
}
writeFileSync(file, JSON.stringify(data, null, 1) + '\n')
console.log('Son altın ayı: ' + Object.keys(data.gold).at(-1))
