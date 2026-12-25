export interface RiskSource { label: string; weight: number; /** 0 rahat, 100 çok riskli; bilinmiyorsa null. */ level: number | null; text: string }
export interface ForwardRisk { total: number | null; sources: RiskSource[]; missing: string[] }
export interface ForwardInput {
  /** Emeklilikte birikecek para ÷ gereken. */
  coverage: number | null
  /** Hazırdaki paranın yettiği ay sayısı. */
  runway: number | null
  /** Zirveden uzaklık, eksi oran. */
  drawdown: number
  /** İlk taksit ÷ maaş ve ev alınca emeklilikteki toplam varlığın eksilen payı; ev planı yoksa null. */
  burden: number | null; divergence: number | null; hasHouse: boolean
  /** Maaşın gideri karşılamadığı arka arkaya son ay sayısı. */
  shortMonths: number
  /** Son üç ayın gider ortalaması, önceki üç aya göre. */
  expenseGrowth: number | null
  volatility: number | null
  /** `signed` artı ve eksiyi de yazar. */
  percent: (v: number, signed?: boolean) => string
}
/** `good` ve altı/üstü 0, `bad` ve ötesi 100; arası düz çizgi. */
const level = (v: number | null, good: number, bad: number) => v === null || !Number.isFinite(v) ? null : Math.min(100, Math.max(0, (v - good) / (bad - good) * 100))

/** Bundan sonrası için risk puanı. Ağırlığı olan bir parça bilinmiyorsa toplam yazılmaz: eksik veri düşük risk sayılmaz. */
export function forwardRisk(d: ForwardInput): ForwardRisk {
  const p = d.percent, home = (v: number | null, good: number, bad: number) => d.hasHouse ? level(v, good, bad) : 0
  const sources: RiskSource[] = [
    { label: 'Emeklilikte paranın yetmemesi', weight: 0.2, level: level(d.coverage, 1.15, 0.6), text: d.coverage === null ? 'Emeklilik planı yok' : `Orta getiriyle gerekenin ${p(d.coverage)} kadarı birikiyor` },
    { label: 'Hazır paranın azlığı', weight: 0.15, level: level(d.runway, 24, 6), text: d.runway === null ? 'Gider yazılmamış' : `${Math.round(d.runway)} aylık gidere yetiyor; 24 ay rahat` },
    { label: 'Zirveden düşüş', weight: 0.15, level: level(-d.drawdown, 0.05, 0.2), text: d.drawdown < -1e-9 ? `Zirveden ${p(d.drawdown, true)}` : 'Zirvede' },
    { label: 'Ev taksitinin yükü', weight: 0.15, level: home(d.burden, 0.18, 0.45), text: !d.hasHouse ? 'Ev planı yok' : d.burden === null ? 'Maaş yazılmamış' : `İlk taksit maaşın ${p(d.burden)} kadarı` },
    { label: 'Maaşın gidere yetmemesi', weight: 0.1, level: level(d.shortMonths, 0, 3), text: d.shortMonths ? `Arka arkaya ${d.shortMonths} ay` : 'Son ay yetti' },
    { label: 'Giderin hızlı artması', weight: 0.1, level: level(d.expenseGrowth, 0.05, 0.25), text: d.expenseGrowth === null ? 'Altı ayın gideri gerekiyor' : `Son üç ay, önceki üç aya göre ${p(d.expenseGrowth, true)}` },
    { label: 'Evin emekliliği geriye çekmesi', weight: 0.1, level: home(d.divergence, 0.05, 0.25), text: !d.hasHouse ? 'Ev planı yok' : d.divergence === null ? 'Hesaplanamıyor' : d.divergence > 0 ? `Toplam varlık ${p(-d.divergence, true)}` : 'Ev alınca toplam varlık azalmıyor' },
    { label: 'Getirinin dalgalanması', weight: 0.05, level: level(d.volatility, 0.12, 0.35), text: d.volatility === null ? 'Geçmiş kısa' : `Son 12 ayın yıllık oynaklığı ${p(d.volatility)}` },
  ]
  const missing = sources.filter(s => s.level === null).map(s => s.label)
  return { sources, missing, total: missing.length ? null : sources.reduce((s, x) => s + x.weight * x.level!, 0) }
}
