import { useShow } from '../app/data'
import { Card, Money, Rate } from '../components/ui'
import { plain, share } from '../engine/numbers'
import { outlook, type Outlook, type RiskModel } from '../engine/risk'

const ROWS: Array<[keyof Outlook, string, string]> = [
  ['expected', 'Beklenen', 'Sınıf beklentilerinin ağırlıklı ortalaması'],
  ['good', 'İyi giderse', 'Yirmide bir bundan da iyisi olur'],
  ['bad', 'Kötü giderse', 'Yirmide bir bundan da kötüsü olur'],
  ['worst', 'Çok kötü giderse', 'O en kötülerin ortalaması'],
]
/** Önümüzdeki ay ve yıl ne kadar kazanç, ne kadar kayıp beklenir? `total` dolardır. */
export function OutlookCard({ model, total, riskFree }: { model: RiskModel; total: number; riskFree: number }) {
  const { show, convert } = useShow(), o = outlook(model), both = [o.month, o.year]
  const range = (x: Outlook) => <>{show(x.low * total)}<br />ile {show(x.high * total)}</>
  return <Card title="Ne kadar kazanç, ne kadar kayıp beklenir?"><div className="table-wrap"><table className="table" aria-label="Aylık ve yıllık tahmin">
    <thead><tr><th>Tahmin</th><th className="n">Bir ayda</th><th className="n">Bir yılda</th></tr></thead>
    <tbody>
      {ROWS.map(([key, label, hint]) => <tr key={key}><td><strong>{label}</strong><small>{hint}</small></td>{both.map((x, i) => <td key={i} className="n"><Money value={convert(x[key]! * total)} signed /><small><Rate value={x[key]} /></small></td>)}</tr>)}
      <tr><td><strong>Olağan aralık</strong><small>Üç seferin ikisinde sonuç bu iki tutar arasında kalır</small></td>{both.map((x, i) => <td key={i} className="n">{range(x)}</td>)}</tr>
      <tr><td><strong>Zararla bitme olasılığı</strong></td>{both.map((x, i) => <td key={i} className="n">{share(x.lossChance, 0)}</td>)}</tr>
      <tr><td><strong>Risk</strong><small>Sonucun beklenenden ne kadar oynadığı</small></td>{both.map((x, i) => <td key={i} className="n">{share(x.risk)}</td>)}</tr>
      <tr><td><strong>Riskin karşılığı (Sharpe)</strong><small>Yıllıkta 0,5 orta, 1 ve üstü iyi; risksiz oran %{plain(riskFree * 100, 1)}</small></td>{both.map((x, i) => <td key={i} className="n">{x.sharpe === null ? '–' : plain(x.sharpe, 2)}</td>)}</tr>
    </tbody></table></div>
    <p className="field-hint">Bugünkü dağılımın ve “Varsayımlar”daki beklentilerin sonucudur, garanti değildir. Oranlar dolar bazındadır; yeni eklenecek para sayılmaz.</p></Card>
}
