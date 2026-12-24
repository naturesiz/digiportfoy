import { useMemo, useState } from 'react'
import { amount, dateName, monthName, useData } from '../app/data'
import { Card, Stat } from '../components/ui'
import { BUDGET_KINDS, byNewest, runningBalance, type BudgetEntry, type BudgetKind } from '../engine/budget'
import { plain } from '../engine/numbers'
import { KINDS, yearMonths } from './budgetText'
import { useBudget } from './useBudget'

/** Excel'deki takip sayfası: bütün kayıtlar, süzgeçler ve kayıttan sonra kalan. */
export function BudgetLedger({ year, month, onOpen }: { year: string; month: string | null; onOpen: (entry: BudgetEntry) => void }) {
  const { budgetItems, budgetEntries, unit, today } = useData(), { convert } = useBudget()
  const [kind, setKind] = useState<BudgetKind | ''>(''), [itemId, setItemId] = useState(''), [query, setQuery] = useState(''), [limit, setLimit] = useState(40)
  const totals = useMemo(() => runningBalance(budgetEntries, budgetItems, convert), [budgetEntries, budgetItems, convert])
  const byId = new Map(budgetItems.map(i => [i.id, i])), text = (x: number) => amount(x, unit), months = new Set(month ? [month] : yearMonths(year)), needle = query.trim().toLocaleLowerCase('tr-TR')
  const list = budgetEntries.filter(e => { const item = byId.get(e.itemId); return months.has(e.month) && (!kind || item?.kind === kind) && (!itemId || e.itemId === itemId) && (!needle || `${item?.name ?? ''} ${e.note}`.toLocaleLowerCase('tr-TR').includes(needle)) }).toSorted(byNewest)
  const last = budgetEntries.toSorted(byNewest)[0], days = last ? Math.round((Date.parse(today) - Date.parse(last.date)) / 864e5) : 0
  const value = (e: BudgetEntry) => convert(e.amount, byId.get(e.itemId)?.currency ?? 'TRY', e.month), total = list.reduce((s, e) => s + value(e), 0)
  return <>
    <div className="grid grid-tiles">
      <Stat label="Son kayıt" hint={last ? days > 0 ? `${plain(days)} gün önce` : 'Bugün' : 'Henüz kayıt yok'}>{last ? dateName(last.date) : '–'}</Stat>
      <Stat label="Kayıt sayısı" hint={`${plain(budgetEntries.filter(e => e.date.startsWith(today.slice(0, 4))).length)} tanesi bu yıl`}>{plain(budgetEntries.length)}</Stat>
      <Stat label="Toplam bakiye" hint={totals.balance < 0 ? 'Gelirle karşılanmayan tutar, ilk kayıttan beri' : 'İlk kayıttan beri gelirden kalan'}>{text(totals.balance)}</Stat>
    </div>
    <Card title={`Kayıtlar: ${month ? monthName(month) : year}`}>
      <div className="controls spaced">
        <select className="select" style={{ width: 'auto' }} aria-label="Tür" value={kind} onChange={e => { setKind(e.target.value as BudgetKind | ''); setItemId('') }}><option value="">Bütün türler</option>{BUDGET_KINDS.map(k => <option key={k} value={k}>{KINDS[k]}</option>)}</select>
        <select className="select" style={{ width: 'auto', maxWidth: '100%' }} aria-label="Kalem" value={itemId} onChange={e => setItemId(e.target.value)}><option value="">Bütün kalemler</option>{budgetItems.filter(i => !kind || i.kind === kind).toSorted((a, b) => a.order - b.order).map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
        <input className="input" type="search" style={{ maxWidth: 220 }} aria-label="Kayıtlarda ara" placeholder="Not ya da kalem ara" value={query} onChange={e => setQuery(e.target.value)} />
      </div>
      {list.length ? <><p className="field-hint" role="status">{plain(list.length)} kayıt{(kind || itemId) && `, toplam ${text(total)}`}. Düzeltmek için kayda dokun.</p>
        <div className="table-wrap"><table className="table stack-rows ledger-table" aria-label="Bütçe kayıtları"><thead><tr><th>Kalem ve tarih</th><th>Tür</th><th>Ayrıntı</th><th className="n">Tutar</th><th className="n">Kalan bakiye</th></tr></thead>
          <tbody>{list.slice(0, limit).map(e => { const item = byId.get(e.itemId)
            return <tr key={e.id}><td className="head"><button type="button" className="cell-link" onClick={() => onOpen(e)}>{item?.name ?? 'Silinmiş kalem'}<small>{dateName(e.date)}{e.date.slice(0, 7) !== e.month && `, ${monthName(e.month)} bütçesi`}</small></button></td>
              <td data-label="Tür">{item ? KINDS[item.kind] : '–'}</td><td className={e.note ? '' : 'blank'} data-label="Ayrıntı">{e.note}</td>
              <td className="n sumcell" data-label="Tutar">{item?.kind === 'income' ? '+' : ''}{text(value(e))}</td><td className="n" data-label="Kalan bakiye">{text(totals.after.get(e.id) ?? 0)}</td></tr> })}</tbody></table></div>
        {list.length > limit && <button className="btn btn-sm btn-secondary" onClick={() => setLimit(n => n + 80)}>{plain(list.length - limit)} kayıt daha</button>}</> : <p className="muted">Bu seçimde kayıt yok.</p>}
    </Card>
  </>
}
