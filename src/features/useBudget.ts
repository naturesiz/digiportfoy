import { useMemo } from 'react'
import { useData } from '../app/data'
import { budgetView, linkedTo, type BudgetItem, type BudgetSources, type Convert } from '../engine/budget'
import { instalmentAt } from '../engine/loans'
import { usdTryRates } from '../engine/market'
import type { Unit } from '../engine/positions'

/** Bütçenin seçilen para birimindeki toplamları. Her ay kendi ortalama kuruyla çevrilir; ortalaması yayınlanmamış ay bugünün kuruyla. */
export function useBudget() {
  const { budgetItems, budgetMonths, budgetEntries, expenses, loans, usdTry, unit, today } = useData()
  return useMemo(() => {
    const now = today.slice(0, 7)
    const sources: BudgetSources = { items: budgetItems, months: budgetMonths, entries: budgetEntries, expenses, loans, instalment: (loan, month) => month <= now ? instalmentAt(loan, month) : 0 }
    const convert = (to: Unit): Convert => (amount, currency, month) => {
      if (currency === to) return amount
      const rate = usdTryRates[month]?.average ?? usdTry
      return rate ? to === 'TRY' ? amount * rate : amount / rate : 0
    }
    const filled = [...new Set([...budgetMonths.filter(m => m.lines.length).map(m => m.month), ...budgetEntries.map(e => e.month)])].sort()
    return {
      filled, convert: convert(unit),
      view: (months: string[], to: Unit = unit) => budgetView(sources, months, convert(to)),
      linked: (item: BudgetItem, month: string) => linkedTo(item, month, sources),
    }
  }, [budgetItems, budgetMonths, budgetEntries, expenses, loans, usdTry, unit, today])
}
