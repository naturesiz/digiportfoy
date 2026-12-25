import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { amount, monthName, useData, useShow } from '../app/data'
import { FoldCard, Money } from '../components/ui'
import { usCpi } from '../engine/cpi'
import { expenseMonths, hasSpending } from '../engine/expenses'
import { goalProgress } from '../engine/goal'
import { housePlan } from '../engine/house'
import { loanResult } from '../engine/loans'
import { trCpi, usdTryRates, usdTryVolatility } from '../engine/market'
import { plain } from '../engine/numbers'
import { retirement } from '../engine/retirement'
import { classWeights, liraWeights, riskModel, startRiskPlan } from '../engine/risk'
import { monthlyScores } from '../engine/score'
import { useBudget } from './useBudget'

/** Her plan ekranının tek satırlık sonucu; yazılmamışsa oraya götürür. */
export function PlansCard() {
  const { results, accounts, plans, loans, expenses, meta, today, unit, usdTry } = useData()
  const { show } = useShow(), last = results.at(-1)!
  const month = today.slice(0, 7), at = <K extends 'goal' | 'retirement' | 'house' | 'risk'>(id: K) => plans.find((p): p is Extract<typeof plans[number], { id: K }> => p.id === id)
  const goalPlan = at('goal'), retire = at('retirement'), house = at('house')
  const goal = goalPlan && goalProgress(results, goalPlan), ratio = retire && retirement(results, retire, usCpi, plans)?.cases[1].ratio
  const salary = results.findLast(r => r.record.salary !== null)?.record.salary ?? null
  const home = house && usdTry ? housePlan(house, { month: last.month, portfolio: last.close, usdTry, salary, until: retire?.retireAt ?? null }) : null
  const debts = loans.map(l => loanResult(l, month, { rates: usdTryRates, usdTry, usCpi, trCpi })), debt = debts.reduce((s, r) => s + r.balance, 0)
  const spent = expenseMonths(expenses.filter(hasSpending), usdTryRates, results).at(-1), spentRate = spent && (usdTryRates[spent.month]?.average ?? usdTry)
  const score = monthlyScores(results).at(-1)
  const weights = classWeights(last, accounts)
  const model = riskModel(at('risk') ?? startRiskPlan(), weights, { risk: usdTryVolatility, share: liraWeights(last, accounts, weights) })
  const { filled, view } = useBudget(), budgetMonth = filled.findLast(m => m <= month && view([m]).actual.expense > 0) ?? filled.findLast(m => m <= month), budget = budgetMonth ? view([budgetMonth]) : null
  const rows: Array<[string, string, ReactNode, string]> = [
    ['Hedef', '', goal ? goal.lead === 0 ? 'Planda' : `${Math.abs(goal.lead)} ay ${goal.lead > 0 ? 'önde' : 'geride'}` : null, goal ? goal.missing > 0 ? `Yıl sonu hedefine ${show(goal.missing)} kaldı` : 'Yıl sonu hedefine ulaştın' : 'Yıllık getiri ve birikim hedefini yaz'],
    ['Emeklilik', '/emeklilik', retire ? ratio == null ? 'Para gerekmiyor' : ratio >= 1 ? 'Para yetiyor' : `%${plain(Math.floor(ratio * 100), 0)} hazır` : null, retire ? `${monthName(retire.retireAt)}, ayda ${show(retire.monthlySpend)} için` : 'Ne zaman ve ayda ne kadarla emekli olmak istediğini yaz'],
    ['Ev', '/ev', house ? !home?.first ? 'Koşullar tutmuyor' : home.first.index === 0 ? 'Bugün alınabilir' : monthName(home.first.month) : null, house ? `${show(house.homeValue)} değerinde ev, peşinat ${show(house.downPayment)}` : 'Evin fiyatını, peşinatı ve krediyi yaz'],
    ['Kredi', '/kredi', loans.length ? debt > 0.5 ? <Money value={unit === 'TRY' ? debt : usdTry ? debt / usdTry : null} /> : 'Borç yok' : null, loans.length ? debt > 0.5 ? 'Kalan borç' : `${loans.length} kredi kapandı` : 'Kredinin tutarını, faizini ve vadesini ekle'],
    ['Bütçe', '/butce', budget ? budget.plan.expense > 0 ? `%${plain(budget.actual.expense / budget.plan.expense * 100, 0)} harcandı` : <Money value={budget.actual.expense} /> : null, budget ? `${monthName(budgetMonth!)}; gider ${amount(budget.actual.expense, unit)}, plan ${amount(budget.plan.expense, unit)}` : 'Aylık planını yaz ya da Excel bütçe dosyanı aç'],
    ['Harcama', '/harcama', spent ? <Money value={unit === 'TRY' ? spent.tl : spentRate ? spent.tl / spentRate : null} /> : null, spent ? `Kartlardan, ${monthName(spent.month)}` : 'Kart dökümünü yükle'],
    ['Risk', '/risk', model && 'risk' in model ? `%${plain(model.risk * 100, 1)}` : null, model && 'risk' in model ? `Yıllık; kötü bir yılda ${show(Math.max(0, model.var95) * last.close)} kayıp` : 'Eksik varsayımları yaz'],
    ['Skor', '/skor', score ? plain(score.score, 1) + ' / 10' : null, score ? `${score.label}, ${monthName(score.month)}` : 'Ay kapanışında maaş ve gideri yaz'],
  ]
  return <FoldCard title="Planların ve göstergelerin" hint={rows.map(r => r[0]).join(', ')}><div className="list">{rows.map(([name, to, value, hint]) => <Link key={name} className="list-row list-row-link" to={'/analiz' + to}>
    <span className="grow"><strong>{name}</strong><span className="subtle small">{hint}</span></span><span className="num amount" style={{ textAlign: 'right' }}>{value === null ? <span className="badge badge-warning">Yazılmamış</span> : <strong>{value}</strong>}</span><ChevronRight size={16} aria-hidden className="subtle" /></Link>)}</div>
    {(!retire || !house || !loans.length || !expenses.length) && meta.get('demo') !== true && <p className="field-hint">Yazılmamış olanları tek tek doldurabilir ya da Numbers aktarım dosyasıyla birlikte getirebilirsin: <Link className="link" to="/ayarlar"><u>Ayarlar, Dosya aç</u></Link>.</p>}</FoldCard>
}
