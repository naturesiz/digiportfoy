import { create } from 'zustand'

type Status = 'idle' | 'checking' | 'current' | 'offline' | 'failed' | 'available' | 'applying' | 'reloadNeeded' | 'unsupported'
interface UpdateState {
  status: Status
  ready: boolean
  version?: string
  checked?: number
}

const lastCheck = 'portfoy.lastUpdateCheck'
function previousCheck() {
  try {
    const value = Number(localStorage.getItem(lastCheck))
    return value > 0 && Number.isFinite(new Date(value).getTime()) ? value : undefined
  } catch { return undefined }
}

export const useUpdates = create<UpdateState>(() => ({ status: 'idle', ready: false, checked: previousCheck() }))
const set = useUpdates.setState

// Restrict reloads to idle screens. Another tab activating a worker must never discard a half-filled form.
export function safeToReload(path: string) {
  return (['/', '/varliklar', '/islemler', '/kapanis', '/ayarlar'].includes(path) || path.startsWith('/analiz')) && !document.querySelector('dialog[open]')
}

export function startUpdates(onReady: () => void) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) {
    set({ status: 'unsupported' })
    return
  }
  const events = new AbortController()
  const { signal } = events
  let registration: ServiceWorkerRegistration | undefined
  let watched: ServiceWorker | undefined
  let accepted: ServiceWorker | undefined
  let timer: number | undefined
  let channel: MessageChannel | undefined
  let checking = false
  const markChecked = () => {
    const checked = Date.now()
    set({ checked })
    try { localStorage.setItem(lastCheck, String(checked)) } catch { /* Storage may be unavailable. */ }
  }
  const available = (worker: ServiceWorker) => {
    if (accepted === worker) return
    set({ status: 'available', version: undefined })
    // Ask this waiting worker, not the network, which build was downloaded.
    channel?.port1.close()
    channel = new MessageChannel()
    const port = channel.port1
    port.onmessage = ({ data }) => {
      if (typeof data === 'string' && watched === worker) set({ version: data })
      port.close()
    }
    worker.postMessage('PORTFOY_VERSION', [channel.port2])
  }
  function watch(worker: ServiceWorker) {
    if (watched === worker) return
    watched = worker
    const upgrade = !!registration?.active
    const changed = () => {
      if (watched !== worker) return
      if (worker.state === 'installed' && upgrade) {
        markChecked()
        available(worker)
      }
      if (worker.state === 'redundant') {
        clearTimeout(timer)
        accepted = undefined
        set({ status: 'failed' })
      }
      if (worker.state !== 'activated') return
      clearTimeout(timer)
      set({ ready: true })
      if (!upgrade) {
        set({ status: 'idle' })
        onReady()
      } else if (!accepted && !navigator.serviceWorker.controller) {
        // With no controlled clients a browser can activate before the user
        // presses Update. Keep that same action available on the first visit.
        set({ status: 'available' })
      } else if (accepted === worker && safeToReload(location.hash.slice(1).split('?')[0] || '/')) {
        location.reload()
      } else {
        set({ status: 'reloadNeeded' })
      }
    }
    worker.addEventListener('statechange', changed, { signal })
    changed()
  }
  async function check() {
    const reg = registration
    if (checking || accepted || useUpdates.getState().status === 'reloadNeeded') return
    if (useUpdates.getState().status === 'available') return
    if (reg?.waiting) { watch(reg.waiting); return }
    if (reg && !navigator.onLine) { set({ status: 'offline' }); return }
    checking = true
    set({ status: 'checking' })
    try {
      if (!reg) {
        const result = navigator.onLine
          ? await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
          : await navigator.serviceWorker.getRegistration('./')
        if (signal.aborted) return
        if (!result) {
          set({ status: 'offline' })
          return
        }
        registration = result
        result.addEventListener('updatefound', () => {
          if (result.installing) watch(result.installing)
        }, { signal })
        set({ ready: result.active?.state === 'activated' })
      } else if (!reg.installing) await reg.update()
      if (signal.aborted || !registration) return
      const next = registration.waiting ?? registration.installing
      if (next) watch(next)
      else if (useUpdates.getState().status === 'checking') {
        set({ status: !navigator.onLine ? 'offline' : reg ? 'current' : 'idle' })
        if (reg && navigator.onLine) markChecked()
      }
    } catch {
      if (!signal.aborted) set({ status: navigator.onLine ? 'failed' : 'offline' })
    } finally { checking = false }
  }
  function apply() {
    const waiting = registration?.waiting
    if (!safeToReload(location.hash.slice(1).split('?')[0] || '/')) return
    if (useUpdates.getState().status === 'reloadNeeded') { location.reload(); return }
    if (accepted) return
    if (!waiting && watched?.state === 'activated') { location.reload(); return }
    const target = waiting ?? watched
    if (!target || target.state === 'redundant') { set({ status: 'failed' }); return }
    accepted = target
    set({ status: 'applying' })
    timer = window.setTimeout(() => {
      accepted = undefined
      set({ status: registration?.waiting ? 'available' : 'reloadNeeded' })
    }, 15000)
    if (!waiting) return // Activation is already in progress.
    try { waiting.postMessage({ type: 'SKIP_WAITING' }) }
    catch {
      clearTimeout(timer)
      accepted = undefined
      set({ status: 'reloadNeeded' })
    }
  }
  actions = { check, apply }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && navigator.onLine) void check()
  }, { signal })
  window.addEventListener('online', () => {
    if (useUpdates.getState().status === 'offline') set({ status: 'idle' })
  }, { signal })
  const interval = window.setInterval(() => { if (navigator.onLine) void check() }, 3600000)
  void check()
  return () => {
    events.abort()
    clearInterval(interval)
    clearTimeout(timer)
    channel?.port1.close()
    actions = undefined
  }
}

let actions: { check: () => Promise<void>, apply: () => void } | undefined
export const checkUpdates = () => { void actions?.check() }
export const applyUpdate = () => actions?.apply()
