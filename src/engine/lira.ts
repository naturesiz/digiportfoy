import type { MonthRate } from './market'
import { shiftMonth } from './months'
import type { Month } from './types'

export interface LiraRates {
  /** Ay sonu ve ay ortalaması; kaydı olmayan ay için null. */
  end: (month: string) => number | null
  average: (month: string) => number | null
}

/**
 * Ay kapanışlarının TL hâli. Ay sonu değerleri ay sonu kuruyla, ay içindeki katkı, maaş ve gider ayın ortalama
 * kuruyla, hesaplar arası transfer ay başının kuruyla çevrilir; böylece boşaltılan hesapta kur farkı kalmaz. TL getirisine kurun etkisi de girer. Kuru bilinmeyen ay varsa null.
 */
export function liraMonths(months: Month[], official: Readonly<Record<string, MonthRate>>): { months: Month[]; rates: LiraRates } | null {
  const own = new Map(months.map(m => [m.month, m.usdTry]))
  const end = (m: string) => own.get(m) ?? official[m]?.end ?? null
  const average = (m: string) => {
    const bank = official[m], last = end(m)
    // Kapanışa yazılan kur bankanınkinden farklıysa ortalama da aynı oranda kayar.
    return bank && last ? bank.average * last / bank.end : last
  }
  if (months.some(m => !end(m.month))) return null
  return {
    rates: { end, average },
    months: months.map(m => {
      const close = end(m.month)!, flow = average(m.month)!, open = end(shiftMonth(m.month, -1)) ?? close
      return {
        ...m, statedReturn: null,
        salary: m.salary === null ? null : m.salary * flow, expenses: m.expenses === null ? null : m.expenses * flow,
        rows: m.rows.map(r => ({
          ...r, open: r.open === null ? null : r.open * open, close: r.close * close,
          contribution: r.contribution * flow, withdrawal: r.withdrawal * flow, transfer: r.transfer * open,
        })),
      }
    }),
  }
}
