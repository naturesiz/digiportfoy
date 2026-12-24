import { create } from 'zustand'

const STALE = 60 * 60 * 1000
/** Gün gün TCMB dolar satış kuru. Uygulamayla aynı adresten gelir; okunamazsa kur elle yazılır. */
export const useRates = create<Record<string, number>>(() => ({}))
let loadedAt = 0

async function load() {
  if (Date.now() - loadedAt < STALE) return
  try {
    const response = await fetch('./kur.json')
    if (!response.ok) return
    useRates.setState(await response.json() as Record<string, number>)
    loadedAt = Date.now()
  } catch { /* İnternet yoksa son okunanla devam edilir. */ }
}

export function startRates() {
  const wake = () => { if (document.visibilityState === 'visible') void load() }
  wake()
  addEventListener('online', wake); document.addEventListener('visibilitychange', wake)
  return () => { removeEventListener('online', wake); document.removeEventListener('visibilitychange', wake) }
}
