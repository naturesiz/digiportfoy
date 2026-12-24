import { useState } from 'react'

/** Bir işi çalıştırır; hatasını ekranda gösterilecek metne çevirir. */
export function useAction() {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = (work: () => Promise<unknown>) => {
    setError(null); setBusy(true)
    work().catch((e: unknown) => setError(message(e))).finally(() => setBusy(false))
  }
  return { error, setError, busy, run }
}
function message(e: unknown) {
  if (e && typeof e === 'object' && 'issues' in e && Array.isArray(e.issues)) return (e.issues[0] as { message?: string })?.message ?? 'Kayıt geçersiz.'
  if (e instanceof Error) return e.name === 'QuotaExceededError' ? 'Cihazda yer kalmadı; kayıt yazılamadı.' : e.message
  return 'Beklenmeyen bir hata oldu.'
}
