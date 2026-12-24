type Row = { updatedAt: number; id?: string; month?: string }
type Tables = Record<string, Row[]>
const keyOf = (r: Row) => r.id ?? r.month!
/** Kaydın içinde geçen kimlikler; tür adı aranmaz, elde aynı kimlikte hesap, ürün ya da kalem varsa o kullanılıyordur. */
const references = (value: unknown): string[] => typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(references) : []

const DAY = 86_400_000
/** Dosyadan gelen kaydın damgası gece yarısıdır; ileri tarihli olsa da elle yazılmış sayılmaz. */
const typedAfter = (r: Row, at: number) => r.updatedAt > at && r.updatedAt % DAY !== 0

/**
 * Bir yüklemeyi geri alır: yüklemeden önceki kayıtlar döner, yüklemeden sonra yazılan ya da düzeltilenler kalır.
 * Kalan bir kaydın kullandığı hesap, ürün ve bütçe kalemi, yüklemeyle gelmiş olsa da silinmez.
 */
export function undoLoad<T extends object>(before: T, now: T, at: number): T {
  const old = before as unknown as Tables, current = now as unknown as Tables, out: Tables = {}
  const used = new Set(Object.values(current).flatMap(rows => rows.filter(r => typedAfter(r, at)).flatMap(references)))
  for (const [table, rows] of Object.entries(current)) {
    const result = new Map((old[table] ?? []).map(r => [keyOf(r), r]))
    for (const r of rows) if (typedAfter(r, at) || (table === 'accounts' || table === 'assets' || table === 'budgetItems') && used.has(r.id!) && !result.has(r.id!)) result.set(keyOf(r), r)
    out[table] = [...result.values()]
  }
  return out as unknown as T
}
