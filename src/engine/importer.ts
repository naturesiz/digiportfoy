import { parseCsv } from './csv'
import { inferFormat, parseNumber, type NumberFormat } from './numbers'
import { sectorName } from './sectors'
import { isIsoDate, monthKey, transactionSchema, type Account, type Asset, type Month, type Transaction, type TxType } from './types'

export type ImportKind = 'months' | 'holdings' | 'transactions'
export interface ImportOptions { format: NumberFormat | 'auto'; asOf: string; now: number }
export interface Existing { accounts: Account[]; assets: Asset[]; transactions: Transaction[]; months: Month[] }
export interface ImportPlan {
  accounts: Account[]
  assets: Asset[]
  transactions: Transaction[]
  months: Month[]
  /** Dosyada olup zaten kayıtlı satır sayısı; bunlara dokunulmaz. */
  skipped: number
  first: string | null
  last: string | null
  errors: string[]
}

export const HISTORY_ACCOUNT = 'Geçmiş toplam'
const key = (s: string) => s.trim().toLocaleLowerCase('tr-TR')

const COLUMNS = {
  months: { required: ['Month', 'SalarySaving', 'InvestmentReturn', 'PortfolioValue'], optional: ['Salary', 'Expenses'], text: ['Month'] },
  holdings: { required: ['Ticker', 'Quantity', 'CostUsd', 'UsdValue'], optional: ['Asset', 'Class'], text: ['Ticker', 'Asset', 'Class'] },
  transactions: {
    required: ['Platform', 'Currency', 'Date', 'Asset Ticker', 'Action', 'Quantity', 'Price/Amount'],
    optional: ['Asset Name', 'Asset Class', 'Sector', 'Fees', 'Exchange Rate', 'Notes'],
    text: ['Platform', 'Currency', 'Date', 'Asset Ticker', 'Asset Name', 'Asset Class', 'Sector', 'Action', 'Notes'],
  },
} satisfies Record<ImportKind, { required: string[]; optional: string[]; text: string[] }>

const ALIASES: Record<string, string[]> = {
  Ticker: ['Asset Ticker'], Asset: ['Asset Name'], Class: ['Asset Class'],
  CostUsd: ['Cost USD'], UsdValue: ['Current Value USD'],
  'Asset Ticker': ['Ticker'], 'Asset Name': ['Asset'], 'Asset Class': ['AssetClass'], 'Price/Amount': ['Price'],
}

const CLASS_NAMES: Record<string, string> = {
  bist100: 'BIST', 'managed fund': 'Fon', crypto: 'Kripto', cash: 'Nakit', mulk: 'Mülk', property: 'Mülk', commodities: 'Emtia', 'money market': 'Para piyasası',
}
function className(raw: string, currency: string) {
  const k = raw.trim().toLowerCase()
  if (k === 'stock') return currency === 'TRY' ? 'BIST' : 'ABD hissesi'
  return CLASS_NAMES[k] ?? (raw.trim() || 'Diğer')
}

const ACTIONS: Record<string, TxType> = {
  buy: 'buy', 'alış': 'buy', sell: 'sell', 'satış': 'sell',
  'cash deposit': 'deposit', deposit: 'deposit', 'cash withdrawal': 'withdraw', withdrawal: 'withdraw',
  dividend: 'income', 'temettü': 'income',
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1, oca: 1, feb: 2, 'şub': 2, mar: 3, apr: 4, nis: 4, may: 5, jun: 6, haz: 6,
  jul: 7, tem: 7, aug: 8, 'ağu': 8, sep: 9, eyl: 9, oct: 10, eki: 10, nov: 11, kas: 11, dec: 12, ara: 12,
}

/** Gün önce gelir (31.12.2026, 31/12/2026, 31 Ara 2026) ya da ISO biçimi. */
export function parseDate(raw: string): string | null {
  const s = raw.trim().replace(/[ T]\d{1,2}:\d{2}.*$/, '')
  let y: number, m: number | undefined, d: number
  let match
  if ((match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) [y, m, d] = [+match[1]!, +match[2]!, +match[3]!]
  else if ((match = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s))) [d, m, y] = [+match[1]!, +match[2]!, +match[3]!]
  else if ((match = /^(\d{1,2})[ -](\p{L}{3,})\.?[ -](\d{4})$/u.exec(s))) {
    // "Kasım" gibi adlar ilk üç harfle eşleşir; "I" harfi Türkçe küçültmede bozulmasın.
    ;[d, m, y] = [+match[1]!, MONTH_NAMES[match[2]!.slice(0, 3).replace('I', 'i').toLowerCase()], +match[3]!]
  } else return null
  if (!m) return null
  const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  return isIsoDate(iso) ? iso : null
}

/** Aynı satır her seferinde aynı kimliği alır; dosyayı ikinci kez almak kayıt çoğaltmaz. */
function hash(s: string) {
  let a = 0x811c9dc5, b = 0x1b873593
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 16777619)
    b = Math.imul(b ^ s.charCodeAt(i), 2246822519) + i | 0
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36)
}

export function buildImport(kind: ImportKind, text: string, options: ImportOptions, existing: Existing): ImportPlan {
  const plan: ImportPlan = { accounts: [], assets: [], transactions: [], months: [], skipped: 0, first: null, last: null, errors: [] }
  const fail = (message: string) => { plan.errors.push(message); return plan }
  let records: string[][]
  try { records = parseCsv(text) } catch (e) { return fail((e as Error).message) }

  const { required, optional, text: textColumns } = COLUMNS[kind]
  const find = (header: string[], name: string) => {
    for (const n of [name, ...ALIASES[name] ?? []]) {
      const i = header.indexOf(n)
      if (i >= 0) return i
    }
    return -1
  }
  // Numbers dışa aktarımında tablo başlığı ilk satıra yazılabilir; kolon satırı aranır.
  const at = records.slice(0, 10).findIndex(r => required.every(c => find(r, c) >= 0))
  if (at < 0) {
    const best = records.slice(0, 10).map(r => required.filter(c => find(r, c) < 0)).sort((a, b) => a.length - b.length)[0] ?? required
    return fail(`Eksik kolon: ${best.join(', ')}`)
  }
  const columns = new Map([...required, ...optional].map(c => [c, find(records[at]!, c)]))
  const body = records.slice(at + 1).map((cells, i) => ({
    line: at + i + 2, cells, get: (c: string) => cells[columns.get(c) ?? -1] ?? '',
  })).filter(r => {
    // Sayfanın yanındaki yardımcı tablolar yüzünden boş görünen satırlar.
    if (kind === 'transactions') return r.get('Date') || r.get('Action')
    return required.some(c => r.get(c))
  })
  if (!body.length) return fail('Dosyada kayıt yok.')

  const numeric = [...columns.keys()].filter(c => !(textColumns as string[]).includes(c))
  const inferred = options.format === 'auto' ? inferFormat(body.flatMap(r => numeric.map(r.get))) : options.format
  if (inferred === 'ambiguous') return fail('Sayı biçimi anlaşılamadı. Yukarıdan 1.234,56 ya da 1,234.56 seç.')
  const read = (r: (typeof body)[number], column: string, fallback?: number): number => {
    const raw = r.get(column)
    if (!raw && fallback !== undefined) return fallback
    const value = parseNumber(raw, inferred)
    if (value === null) { plan.errors.push(`Satır ${r.line}, ${column}: ${raw ? `"${raw}" sayı değil` : 'boş'}`); return NaN }
    return value
  }

  const accounts = new Map(existing.accounts.map(a => [key(a.name), a]))
  const account = (name: string) => {
    const k = key(name)
    let a = accounts.get(k)
    if (!a) {
      a = { id: 'hesap-' + hash(k), name: name.trim(), assetClass: name === HISTORY_ACCOUNT ? 'Karma' : 'Diğer', tlShare: null, updatedAt: options.now }
      accounts.set(k, a); plan.accounts.push(a)
    }
    return a.id
  }
  const assets = new Map(existing.assets.map(a => [key(a.ticker), a]))
  const asset = (ticker: string, name: string, assetClass: string, currency: string, sector = '') => {
    const k = key(ticker)
    let a = assets.get(k)
    if (!a) {
      a = { id: 'varlik-' + hash(k), ticker: ticker.trim(), name: name || ticker, assetClass: className(assetClass, currency), currency, price: null, priceFx: 1, priceDate: null, ...sector.trim() ? { sector: sectorName(sector) } : {}, updatedAt: options.now }
      assets.set(k, a); plan.assets.push(a)
    }
    return a
  }
  const seen = (date: string) => {
    if (!plan.first || date < plan.first) plan.first = date
    if (!plan.last || date > plan.last) plan.last = date
  }

  if (kind === 'months') {
    const known = new Set(existing.months.map(m => m.month))
    const inFile = new Set<string>()
    const sorted = [...body].sort((a, b) => a.get('Month').localeCompare(b.get('Month')))
    sorted.forEach((r, i) => {
      const month = r.get('Month')
      if (!monthKey.safeParse(month).success) { plan.errors.push(`Satır ${r.line}, Month: "${month}" ay değil (2026-01 gibi olmalı)`); return }
      if (inFile.has(month)) { plan.errors.push(`Satır ${r.line}: ${month} iki kez yazılmış`); return }
      inFile.add(month); seen(month)
      const saving = read(r, 'SalarySaving'), result = read(r, 'InvestmentReturn'), close = read(r, 'PortfolioValue')
      const salary = r.get('Salary') ? read(r, 'Salary') : null
      const expenses = r.get('Expenses') ? read(r, 'Expenses') : null
      if (salary !== null && salary < 0 || expenses !== null && expenses < 0) plan.errors.push(`Satır ${r.line}: maaş ve gider eksi olamaz`)
      if (known.has(month)) { plan.skipped++; return }
      plan.months.push({
        month, usdTry: null, prices: [], salary, expenses, statedReturn: result, note: '', updatedAt: options.now,
        rows: [{
          accountId: account(HISTORY_ACCOUNT),
          open: i === 0 ? close - saving - result : null,
          contribution: Math.max(saving, 0), withdrawal: Math.max(-saving, 0), transfer: 0, close,
        }],
      })
    })
  }

  if (kind === 'holdings') {
    if (!isIsoDate(options.asOf)) return fail('Varlıkların hangi güne ait olduğunu seç.')
    const known = new Set(existing.transactions.map(t => t.id))
    const inFile = new Set<string>()
    seen(options.asOf)
    body.forEach((r, i) => {
      const ticker = r.get('Ticker')
      if (!ticker) { plan.errors.push(`Satır ${r.line}, Ticker: boş`); return }
      if (inFile.has(key(ticker))) { plan.errors.push(`Satır ${r.line}: ${ticker} iki kez yazılmış`); return }
      inFile.add(key(ticker))
      if ([r.get('Quantity'), r.get('UsdValue')].some(v => v.toUpperCase() === 'SOLD ALL')) return
      const quantity = read(r, 'Quantity'), cost = read(r, 'CostUsd'), value = read(r, 'UsdValue')
      if (![quantity, cost, value].every(Number.isFinite)) return
      if (quantity <= 0 || cost < 0 || value < 0) { plan.errors.push(`Satır ${r.line}: adet, maliyet ve değer artı olmalı`); return }
      const a = asset(ticker, r.get('Asset'), r.get('Class'), 'USD')
      // Aynı varlığın aynı güne ait devri tektir.
      const id = `devir-${options.asOf}-${a.id}`
      if (known.has(id)) { plan.skipped++; return }
      // Dosyadaki değer USD'dir. Daha yeni bir fiyat varsa ona dokunulmaz.
      if (!a.priceDate || a.priceDate <= options.asOf) {
        const priced = { ...a, currency: 'USD', price: value / quantity, priceFx: 1, priceDate: options.asOf, updatedAt: options.now }
        const index = plan.assets.findIndex(x => x.id === a.id)
        if (index >= 0) plan.assets[index] = priced
        else plan.assets.push(priced)
      }
      plan.transactions.push({
        id, date: options.asOf, type: 'snapshot', accountId: account(HISTORY_ACCOUNT), toAccountId: null, assetId: a.id,
        quantity, price: cost / quantity, fee: 0, currency: 'USD', fx: 1, usdTry: null, note: 'Devir', seq: options.now + i, updatedAt: options.now,
      })
    })
  }

  if (kind === 'transactions') {
    const known = new Set(existing.transactions.map(t => t.id))
    const repeats = new Map<string, number>()
    body.forEach((r, i) => {
      const before = plan.errors.length
      const date = parseDate(r.get('Date'))
      if (!date) plan.errors.push(`Satır ${r.line}, Date: "${r.get('Date')}" geçerli bir tarih değil`)
      const type = ACTIONS[key(r.get('Action'))] ?? ACTIONS[r.get('Action').trim().toLowerCase()]
      if (!type) plan.errors.push(`Satır ${r.line}, Action: "${r.get('Action')}" tanınmıyor`)
      const currency = (r.get('Currency') || 'USD').toUpperCase().replace(/^TL$/, 'TRY')
      const quantity = read(r, 'Quantity'), price = read(r, 'Price/Amount'), fee = read(r, 'Fees', 0)
      const fx = currency === 'USD' ? 1 : read(r, 'Exchange Rate')
      // USD satırında bu kolon doluysa o günün USD/TL kurudur; yalnız TL hesabında kullanılır.
      const usdTry = currency === 'TRY' ? fx : currency === 'USD' && r.get('Exchange Rate') ? read(r, 'Exchange Rate') : null
      if (!r.get('Platform')) plan.errors.push(`Satır ${r.line}, Platform: boş`)
      const cash = type === 'deposit' || type === 'withdraw'
      if (!cash && !r.get('Asset Ticker')) plan.errors.push(`Satır ${r.line}, Asset Ticker: boş`)
      if (plan.errors.length > before || !date || !type) return
      seen(date)
      const row = hash([date, type, r.get('Platform'), r.get('Asset Ticker'), currency, quantity, price, fee, fx].join('|'))
      const n = (repeats.get(row) ?? 0) + 1
      repeats.set(row, n)
      const id = `islem-${row}-${n}`
      if (known.has(id)) { plan.skipped++; return }
      const t: Transaction = {
        id, date, type, accountId: account(r.get('Platform')), toAccountId: null,
        assetId: cash ? null : asset(r.get('Asset Ticker'), r.get('Asset Name'), r.get('Asset Class'), currency, r.get('Sector')).id,
        quantity, price, fee, currency, fx, usdTry: usdTry !== null && usdTry > 1 ? usdTry : null, note: r.get('Notes').slice(0, 500), seq: options.now + i, updatedAt: options.now,
      }
      const checked = transactionSchema.safeParse(t)
      if (checked.success) plan.transactions.push(t)
      else plan.errors.push(`Satır ${r.line}: ${checked.error.issues[0]?.message ?? 'geçersiz kayıt'}`)
    })
  }
  return plan
}
