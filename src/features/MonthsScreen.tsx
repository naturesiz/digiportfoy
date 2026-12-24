import { Link, useNavigate } from 'react-router-dom'
import { monthName, useData } from '../app/data'
import { readTotals, savedTotals } from './numbersTotals'
import { Card, Empty, Money, Notice, PageHeader, Rate } from '../components/ui'
import { checkNumbers } from '../engine/numbersCheck'
import { shiftMonth } from '../engine/months'

export default function MonthsScreen() {
  const { results, view, today, meta } = useData()
  const navigate = useNavigate()
  const last = results.at(-1)
  const next = last ? shiftMonth(last.month, 1) : shiftMonth(today.slice(0, 7), -1)
  // Eski program tutarları yuvarladığı için küçük farklar uyarı sayılmaz.
  const gaps = results.filter(r => r.gap !== null && Math.abs(r.gap) > 100).map(r => r.month)
  /** Numbers toplamı yazılmış aylar: tuttu mu? */
  const checked = new Map(results.map(r => [r.month, checkNumbers(r, readTotals(savedTotals(meta, r.month))).ok]))
  return <>
    <PageHeader title="Ay Kapanışı" subtitle="Her ay, önceki ayın kapanışından başlar">
      <button className="btn btn-primary" disabled={next > today.slice(0, 7)} onClick={() => navigate('/kapanis/' + next)}>{monthName(next)} ayını kapat</button>
    </PageHeader>
    {gaps.length > 0 && <Notice>{gaps.length} ayda getiri, eski programda yazandan 100 dolardan fazla farklı. Farkı görmek için ayı aç.</Notice>}
    <Card>{results.length ? <div className="table-wrap"><table className="table">
      <thead><tr><th>Ay</th><th className="n">Açılış</th><th className="n">Net katkı</th><th className="n">Getiri</th><th className="n">Oran</th><th className="n">Kapanış</th></tr></thead>
      <tbody>{view.toReversed().map(r => <tr key={r.month}>
        <td><Link className="cell-link" to={'/kapanis/' + r.month}>{monthName(r.month)}{(r.issues.length > 0 || gaps.includes(r.month)) && <small>Kontrol et</small>}{typeof checked.get(r.month) === 'boolean' && <small>{checked.get(r.month) ? 'Numbers ile tutuyor' : 'Numbers’tan farklı'}</small>}</Link></td>
        <td className="n"><Money value={r.open} /></td><td className="n"><Money value={r.contribution - r.withdrawal} /></td>
        <td className="n"><Money value={r.result} signed /></td><td className="n"><Rate value={r.rate} /></td><td className="n"><strong><Money value={r.close} /></strong></td>
      </tr>)}</tbody>
    </table></div> : <Empty title="Henüz kapanış yok">Hesaplarının ay sonu değerini ve o ayki katkını yaz; getiriyi uygulama bulur.</Empty>}</Card>
  </>
}
