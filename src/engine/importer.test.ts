import { buildImport, parseDate, type Existing } from './importer'
import { computeMonths } from './months'
import { computePositions } from './positions'

const empty: Existing = { accounts: [], assets: [], transactions: [], months: [] }
const options = { format: 'auto' as const, asOf: '2026-08-31', now: 1 }
const MONTHS = 'Month,SalarySaving,InvestmentReturn,Salary,Expenses,PortfolioValue\n2026-01,100,50.5,500,400,1150.5\n2026-02,-20,-10,500,520,1120.5\n'
const TX = `Transactions,,,,,,,,,,,,
Platform,Currency,Date,Asset Ticker,Asset Name,Asset Class,Sector,Action,Quantity,Price/Amount,Fees,Exchange Rate,Notes,Asset Ticker
Banka,USD,1 Jan 2026,Cash,Cash,Cash,,Cash Deposit,1000,1,0,,,Cash
Banka,USD,2 Jan 2026,XX,"Örnek, A.Ş.",Stock,Tech,Buy,10,20.5,1,40.25,not,XX
Banka,TRY,5 Feb 2026,YY.IS,Yerel,Stock,,Buy,100,41.20,0,41.2,,YY.IS
Banka,USD,6 Feb 2026,XX,"Örnek, A.Ş.",Stock,Tech,Sell,4,30.5,0,,,XX
,,,,,,,,,,,,,
`

it('aylık tabloyu alır; ilk açılışı kapanıştan bulur', () => {
  const plan = buildImport('months', MONTHS, options, empty)
  expect(plan.errors).toEqual([])
  const r = computeMonths(plan.months)
  expect(r[0]!.open).toBe(1000)
  expect(r.map(x => x.gap)).toEqual([0, 0])
  expect(r[1]!.withdrawal).toBe(20)
})
it('işlemleri alır, başlık satırını bulur, kuru korur', () => {
  const plan = buildImport('transactions', TX, options, empty)
  expect(plan.errors).toEqual([])
  expect(plan.transactions).toHaveLength(4)
  expect(plan.transactions[1]).toMatchObject({ date: '2026-01-02', usdTry: 40.25, fx: 1, fee: 1 })
  const [x, y] = computePositions(plan.transactions, plan.assets)
  expect(x).toMatchObject({ quantity: 6 })
  expect(x!.average).toBeCloseTo(20.6)
  expect(y!.cost).toBeCloseTo(100)
})
it('aynı dosyayı ikinci kez almak kayıt çoğaltmaz', () => {
  const plan = buildImport('transactions', TX, options, empty)
  const again = buildImport('transactions', TX, options, { ...empty, ...plan })
  expect(again).toMatchObject({ transactions: [], accounts: [], assets: [], skipped: 4 })
})
it('birebir aynı iki işlemi ayrı tutar', () => {
  const lines = TX.split('\n')
  const plan = buildImport('transactions', [...lines.slice(0, 4), lines[3], ...lines.slice(4)].join('\n'), options, empty)
  expect(new Set(plan.transactions.map(t => t.id)).size).toBe(5)
})
it('varlık listesini devir olarak alır, satılmışları atlar', () => {
  const plan = buildImport('holdings', 'Asset,Ticker,Class,Quantity,CostUsd,UsdValue\nA,AA,Stock,4,100.5,200\nB,BB,Stock,SOLD ALL,1,SOLD ALL\n', options, empty)
  expect(plan.errors).toEqual([])
  expect(computePositions(plan.transactions, plan.assets)[0]).toMatchObject({ quantity: 4, cost: 100.5, value: 200 })
})
it('hatayı satırıyla söyler', () => {
  const errors = (text: string, kind: 'months' | 'transactions' | 'holdings' = 'transactions') => buildImport(kind, text, options, empty).errors
  expect(errors(TX.replace('2 Jan 2026', '2 Jan 0024'))[0]).toContain('Satır 4, Date')
  expect(errors(TX.replace(',41.2,,YY', ',,,YY'))[0]).toContain('Exchange Rate')
  expect(errors('Date,Asset,Action,Amount\n2026-01-01,X,Buy,5')[0]).toContain('Eksik kolon')
  expect(errors(MONTHS + '2026-02,1,1,1,1,1', 'months')[0]).toContain('iki kez')
  expect(errors('Month;SalarySaving;InvestmentReturn;PortfolioValue\n2026-01;1.500;2.000;9.000', 'months')[0]).toContain('biçimi')
})
it('noktalı virgüllü Türkçe dosyayı okur', () => {
  const plan = buildImport('months', 'Month;SalarySaving;InvestmentReturn;PortfolioValue\n2026-01;1.500;2.000,5;9.000,5', options, empty)
  expect(plan.months[0]!.rows[0]).toMatchObject({ contribution: 1500, close: 9000.5, open: 5500 })
})
it('tarihleri okur', () => {
  expect(['31.12.2026', '3/2/2026', '5 Ağu 2026', '1 Kasım 2026', '2026-02-29', '2026-01-05 00:00:00', '13/13/2026'].map(parseDate))
    .toEqual(['2026-12-31', '2026-02-03', '2026-08-05', '2026-11-01', null, '2026-01-05', null])
})
