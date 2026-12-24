import { Component, lazy, Suspense, useEffect, useEffectEvent, useState, type ComponentType, type ReactNode } from 'react'
import { HashRouter, Link, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeftRight, BarChart3, CalendarCheck, Home, Layers, Settings } from 'lucide-react'
import { db } from '../db/db'
import { clearAll, readAll } from '../db/repo'
import { Confirm, Notice, PrivacyToggle, UnitToggle } from '../components/ui'
import { startRates } from './rates'
import { DataContext, useAppData, useData } from './data'
import { toast, useToast } from './toast'
import { startSync, useSync } from '../sync/runner'
import { applyUpdate, safeToReload, startUpdates, useUpdates } from './updates'
import { TodayScreen } from '../features/TodayScreen'

const AssetsScreen = lazy(() => import('../features/AssetsScreen'))
const TransactionsScreen = lazy(() => import('../features/TransactionsScreen'))
const MonthsScreen = lazy(() => import('../features/MonthsScreen'))
const MonthEditor = lazy(() => import('../features/MonthEditor'))
const AnalysisScreen = lazy(() => import('../features/AnalysisScreen'))
const ScoreScreen = lazy(() => import('../features/ScoreScreen'))
const RiskScreen = lazy(() => import('../features/RiskScreen'))
const RetirementScreen = lazy(() => import('../features/RetirementScreen'))
const SimulationScreen = lazy(() => import('../features/SimulationScreen'))
const CashScreen = lazy(() => import('../features/CashScreen'))
const HistoryScreen = lazy(() => import('../features/HistoryScreen'))
const BudgetScreen = lazy(() => import('../features/BudgetScreen'))
const HouseScreen = lazy(() => import('../features/HouseScreen'))
const LoansScreen = lazy(() => import('../features/LoansScreen'))
const GoldScreen = lazy(() => import('../features/GoldScreen'))
const ExpensesScreen = lazy(() => import('../features/ExpensesScreen'))
const SettingsScreen = lazy(() => import('../features/SettingsScreen'))

class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  override render() {
    if (!this.state.failed) return this.props.children
    return <div className="empty"><strong>Ekran açılamadı</strong>Verilerin cihazda duruyor.<button className="btn btn-primary" onClick={() => location.reload()}>Yeniden yükle</button></div>
  }
}

const NAV = [
  { to: '/', icon: Home, label: 'Bugün' }, { to: '/varliklar', icon: Layers, label: 'Varlıklar' },
  { to: '/islemler', icon: ArrowLeftRight, label: 'İşlemler' }, { to: '/kapanis', icon: CalendarCheck, label: 'Ay Kapanışı' },
  { to: '/analiz', icon: BarChart3, label: 'Analiz' },
]
const PLANS = [{ to: '/analiz/nakit', label: 'Nakit akışı' }, { to: '/analiz/gecmis', label: 'Geçmiş' }, { to: '/analiz/butce', label: 'Bütçe' }, { to: '/analiz/skor', label: 'Skor' }, { to: '/analiz/risk', label: 'Risk' }, { to: '/analiz/emeklilik', label: 'Emeklilik' }, { to: '/analiz/simulasyon', label: 'Simülasyon' }, { to: '/analiz/ev', label: 'Ev' }, { to: '/analiz/kredi', label: 'Kredi' }, { to: '/analiz/altin', label: 'Altın ve kur' }, { to: '/analiz/harcama', label: 'Harcama' }]

function Shell() {
  const { meta, unit, lira } = useData()
  const { pathname } = useLocation()
  const [clearing, setClearing] = useState(false)
  const sync = useSync(s => s.status)
  return (
    <div className="shell">
      <aside className="sidebar" aria-label="Kenar çubuğu">
        <div className="brand"><img src="./favicon.svg" className="brand-mark" alt="" /> PORTFÖY</div>
        <nav className="nav" aria-label="Ana menü">
          {NAV.map(({ to, icon: Icon, label }) => <NavLink key={to} to={to} end={to === '/' || PLANS.some(p => p.to === pathname)} className="nav-item"><Icon /> {label}</NavLink>)}
        </nav>
        <nav className="nav nav-sub" aria-label="Planlar">
          {PLANS.map(({ to, label }) => <NavLink key={to} to={to} className="nav-item">{label}</NavLink>)}
        </nav>
        <div className="sidebar-footer"><UnitToggle /><PrivacyToggle label /><NavLink to="/ayarlar" className="nav-item"><Settings /> Ayarlar</NavLink></div>
      </aside>
      <main className="main" id="main">
        <div className="main-settings"><UnitToggle short /><PrivacyToggle /><NavLink to="/ayarlar" className="icon-btn" aria-label="Ayarlar"><Settings /></NavLink></div>
        <div className="page">
          {meta.get('demo') === true && <div className="notice info">
            <span className="grow"><strong>Örnek veri.</strong> Bu ekrandaki bütün tutarlar uydurmadır.</span>
            <button className="btn btn-secondary btn-sm" onClick={() => setClearing(true)}>Örneği sil</button>
          </div>}
          {(sync === 'missing' || sync === 'failed') && pathname !== '/ayarlar' && <div className="notice"><span>Cihazlar eşitlenemiyor. <Link className="link" to="/ayarlar"><u>Ayarlar’da bak</u></Link></span></div>}
          {unit === 'TRY' && !lira && <Notice>Bir ayın dolar kuru bilinmediği için ay kapanışları TL’ye çevrilemedi; o tutarlar yanlış görünebilir. Kuru, ayı açıp yaz.</Notice>}
          <Suspense fallback={null}><Outlet /></Suspense>
        </div>
      </main>
      <nav className="tabbar" aria-label="Ana menü">
        {NAV.map(({ to, icon: Icon, label }) => <NavLink key={to} to={to} end={to === '/'} className="tab"><Icon />{label}</NavLink>)}
      </nav>
      {clearing && <Confirm title="Örnek veri silinsin mi?" action="Sil ve boş başla" onClose={() => setClearing(false)} onConfirm={clearAll}>
        Örnek verinin üstüne eklediğin kayıtlar da silinir.
      </Confirm>}
    </div>
  )
}

function Toasts() {
  const text = useToast(s => s.text)
  const status = useUpdates(s => s.status)
  const { pathname } = useLocation()
  const onReady = useEffectEvent(() => toast('Uygulama artık internetsiz de açılır.'))
  useEffect(() => startUpdates(onReady), [])
  const update = (status === 'available' || status === 'reloadNeeded') && pathname !== '/ayarlar' && safeToReload(pathname)
  return <div className="toast-wrap" role="status">
    {text && <div className="toast">{text}</div>}
    {update && <div className="toast">Yeni sürüm hazır <button onClick={applyUpdate}>Güncelle</button></div>}
  </div>
}

/** Önizleme, adres çubuğu olmadığı için kendi yönlendiricisini verir. */
export function App({ router: Router = HashRouter }: { router?: ComponentType<{ children?: ReactNode }> }) {
  const data = useAppData(useLiveQuery(readAll), useLiveQuery(() => db.meta.toArray()))
  const theme = data?.meta.get('theme')
  useEffect(startSync, [])
  useEffect(startRates, [])
  useEffect(() => { void navigator.storage?.persist?.().catch(() => false) }, [])
  useEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => { document.documentElement.dataset.theme = theme === 'dark' || theme !== 'light' && dark.matches ? 'dark' : 'light' }
    apply()
    dark.addEventListener('change', apply)
    return () => dark.removeEventListener('change', apply)
  }, [theme])
  if (!data) return null
  return (
    <ErrorBoundary>
      <DataContext.Provider value={data}>
        <Router>
          <Routes>
            <Route element={<Shell />}>
              <Route index element={<TodayScreen />} />
              <Route path="/varliklar" element={<AssetsScreen />} />
              <Route path="/islemler" element={<TransactionsScreen />} />
              <Route path="/kapanis" element={<MonthsScreen />} />
              <Route path="/kapanis/:month" element={<MonthEditor />} />
              <Route path="/analiz" element={<AnalysisScreen />} />
              <Route path="/analiz/nakit" element={<CashScreen />} />
              <Route path="/analiz/gecmis" element={<HistoryScreen />} />
              <Route path="/analiz/skor" element={<ScoreScreen />} />
              <Route path="/analiz/risk" element={<RiskScreen />} />
              <Route path="/analiz/emeklilik" element={<RetirementScreen />} />
              <Route path="/analiz/simulasyon" element={<SimulationScreen />} />
              <Route path="/analiz/ev" element={<HouseScreen />} />
              <Route path="/analiz/kredi" element={<LoansScreen />} />
              <Route path="/analiz/butce" element={<BudgetScreen />} />
              <Route path="/analiz/altin" element={<GoldScreen />} />
              <Route path="/analiz/harcama" element={<ExpensesScreen />} />
              <Route path="/ayarlar" element={<SettingsScreen />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
          <Toasts />
        </Router>
      </DataContext.Provider>
    </ErrorBoundary>
  )
}
