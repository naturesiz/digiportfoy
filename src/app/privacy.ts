import { create } from 'zustand'
import { setMasked } from '../engine/numbers'

const KEY = 'portfoy-gizli'
const saved = () => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }

/** Tutarları gizleme yalnız bu cihazın ayarıdır, eşitlenmez. */
export const usePrivacy = create<{ hidden: boolean }>(() => ({ hidden: saved() }))
setMasked(usePrivacy.getState().hidden)
export function togglePrivacy() {
  const hidden = !usePrivacy.getState().hidden
  setMasked(hidden)
  usePrivacy.setState({ hidden })
  try { localStorage.setItem(KEY, hidden ? '1' : '0') } catch { /* Kaydedilemezse ayar bu açılışta geçerlidir. */ }
}
