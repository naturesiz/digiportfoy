import { Component, lazy, Suspense, useEffect, useEffectEvent, useState, type ComponentType, type ReactNode } from 'react'
import { HashRouter, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeftRight, BarChart3, CalendarCheck, Home, Layers, Settings } from 'lucide-react'
import { db } from '../db/db'
import { clearAll, readAll } from '../db/repo'
import { Confirm } from '../components/ui'
import { DataContext, useAppData, useData } from './data'
import { toast, useToast } from './toast'
import { applyUpdate, safeToReload, startUpdates, useUpdates } from './updates'
import { TodayScreen } from '../features/TodayScreen'

const AssetsScreen = lazy(() => import('../features/AssetsScreen'))
const TransactionsScreen = lazy(() => import('../features/TransactionsScreen'))
const MonthsScreen = lazy(() => import('../features/MonthsScreen'))
const MonthEditor = lazy(() => import('../features/MonthEditor'))
const AnalysisScreen = lazy(() => import('../features/AnalysisScreen'))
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

function Shell() {
  const { meta } = useData()
  const [clearing, setClearing] = useState(false)
  return (
    <div className="shell">
      <aside className="sidebar" aria-label="Kenar çubuğu">
        <div className="brand"><img src="./favicon.svg" className="brand-mark" alt="" /> PORTFÖY</div>
        <nav className="nav" aria-label="Ana menü">
          {NAV.map(({ to, icon: Icon, label }) => <NavLink key={to} to={to} end={to === '/'} className="nav-item"><Icon /> {label}</NavLink>)}
        </nav>
        <div className="sidebar-footer"><NavLink to="/ayarlar" className="nav-item"><Settings /> Ayarlar</NavLink></div>
      </aside>
      <main className="main" id="main">
        <NavLink to="/ayarlar" className="icon-btn main-settings" aria-label="Ayarlar"><Settings /></NavLink>
        <div className="page">
          {meta.get('demo') === true && <div className="notice info">
            <span className="grow"><strong>Örnek veri.</strong> Bu ekrandaki bütün tutarlar uydurmadır.</span>
            <button className="btn btn-secondary btn-sm" onClick={() => setClearing(true)}>Örneği sil</button>
          </div>}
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
