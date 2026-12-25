export type NumberFormat = 'tr' | 'en'

const TR = /^-?(\d+|\d{1,3}(\.\d{3})+)(,\d+)?$/
const EN = /^-?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?(e[+-]?\d+)?$/i

/** Para birimi işaretlerini ve boşlukları ayıklar; parantezli tutarı eksi sayar. */
function clean(raw: string) {
  let s = raw.replace(/[\s\u00a0\u202f$€£₺]/g, '').replace(/^(USD|TRY|TL|EUR|GBP)|(USD|TRY|TL|EUR|GBP)$/gi, '').replace(/^[−–]/, '-')
  if (/^\(.+\)$/.test(s)) s = '-' + s.slice(1, -1)
  return s
}

export function parseNumber(raw: string, format: NumberFormat): number | null {
  const s = clean(raw)
  if (!(format === 'tr' ? TR : EN).test(s)) return null
  const value = Number(format === 'tr' ? s.replaceAll('.', '').replace(',', '.') : s.replaceAll(',', ''))
  return Number.isFinite(value) ? value : null
}

/**
 * Elle yazılan sayı. Türkçe biçim esastır; "36.97" gibi Türkçe okunamayan
 * noktalı sayılar ve "0.125" ondalık kabul edilir.
 */
export function parseInput(raw: string): number | null {
  const s = clean(raw)
  if (/^-?0\.\d+$/.test(s)) return parseNumber(s, 'en')
  return parseNumber(s, 'tr') ?? parseNumber(s, 'en')
}

/**
 * Dosyanın sayı biçimini hücrelerden çıkarır. Kanıt yoksa ya da çelişkiliyse
 * 'ambiguous' döner: 1.234 sayısını sessizce yanlış okumak bin katlık hatadır.
 */
export function inferFormat(cells: string[]): NumberFormat | 'ambiguous' {
  let tr = false, en = false, unclear = false
  for (const raw of cells) {
    const s = clean(raw)
    if (!/[.,]/.test(s)) continue
    const asTr = TR.test(s), asEn = EN.test(s)
    if (/^-?0[.]\d+$/.test(s)) en = true
    else if (/^-?0,\d+$/.test(s)) tr = true
    else if (asTr && asEn) unclear = true
    else if (asTr) tr = true
    else if (asEn) en = true
  }
  if (tr !== en) return tr ? 'tr' : 'en'
  return tr || unclear ? 'ambiguous' : 'en'
}

const cache = new Map<string, Intl.NumberFormat>()
function formatter(digits: number, sign: boolean, min = digits) {
  const key = `${digits}|${sign}|${min}`
  let f = cache.get(key)
  if (!f) cache.set(key, f = new Intl.NumberFormat('tr-TR', {
    maximumFractionDigits: digits, minimumFractionDigits: min, signDisplay: sign ? 'exceptZero' : 'negative',
  }))
  return f
}
/** Açıkken tutarlar nokta olarak yazılır; oranlar, adetler ve formlardaki sayılar görünür kalır. */
let masked = false
export const setMasked = (on: boolean) => { masked = on }
const DOTS = '•••'
/** Tutar satır sonunda işaretinden ayrılmasın. */
const NBSP = '\u00a0'
export const usd = (v: number, digits = 0) => (masked ? DOTS : formatter(digits, false).format(v)) + NBSP + '$'
export const signedUsd = (v: number, digits = 0) => (masked ? DOTS : formatter(digits, true).format(v)) + NBSP + '$'
/** Yüzde işareti sayıdan önce, artı ve eksi ondan da önce gelir: +%12,3. */
const signFirst = (text: string) => text.replace(/^[+-]?/, sign => sign + '%')
export const percent = (v: number | null, digits = 1) => v === null ? '–' : signFirst(formatter(digits, true).format(v * 100))
/** Pay ve oran; artı işareti yazılmaz. */
export const share = (v: number | null, digits = 1) => v === null ? '–' : signFirst(formatter(digits, false).format(v * 100))
/** İki oranın farkı yüzde değil, puandır: +3,3 puan. */
export const points = (v: number) => formatter(1, true).format(v * 100) + NBSP + 'puan'
/** Para biriminin işareti; bilinmeyen birim koduyla yazılır. */
export const sign = (currency: string) => currency === 'TRY' ? '₺' : currency === 'USD' ? '$' : currency
export const plain = (v: number, digits = 6) => formatter(digits, false, 0).format(v)
/** Grafik ekseni: 1,2 Mn, 350 B. */
export const compact = (v: number) => masked ? DOTS : Math.abs(v) >= 1e6 ? plain(v / 1e6, 2) + NBSP + 'Mn' : Math.abs(v) >= 1e3 ? plain(v / 1000, 1) + NBSP + 'B' : plain(v, 0)

/** Alanın nasıl okunduğunu gösterir: 1.234 bin iki yüz otuz dört müdür, belli olsun. */
export const readAs = (value: string) => {
  const n = parseInput(value)
  return value.trim() === '' ? undefined : n === null ? 'Sayı okunamadı' : `Okunan: ${plain(n)}`
}

/** Tablodan yapıştırılan "kod  fiyat" satırları. Koddan sonraki son sayı fiyattır; okunamayan satır atlanır. */
export function readPriceList(text: string): Map<string, number> {
  const rows = text.split(/\r?\n/).map(line => (line.includes('\t') ? line.split('\t') : line.split(line.includes(';') ? ';' : /\s+/)).map(c => c.trim()).filter(Boolean)).filter(r => r.length > 1)
  const numeric = (c: string) => /\d/.test(c) && /^[-−\d.,\s$€£₺]+$/.test(c)
  const format = inferFormat(rows.flatMap(r => r.slice(1).filter(numeric)))
  return new Map(rows.flatMap(r => {
    const cell = r.slice(1).findLast(numeric), value = cell === undefined ? null : format === 'ambiguous' ? parseInput(cell) : parseNumber(cell, format)
    return value !== null && value > 0 ? [[r[0]!.toLocaleUpperCase('en-US'), value] as const] : []
  }))
}
